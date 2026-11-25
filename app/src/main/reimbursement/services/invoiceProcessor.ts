// 后台发票处理服务（主进程）。
//
// 解决批量识别时 UI 卡死的问题：渲染端只投递路径，所有 OCR+查重+归档+入库 全在
// 主进程异步完成，结果通过 IPC 事件推回去。渲染端不参与重活，UI 永远响应。
//
// 串行（concurrency=1）：跟 OCR worker 配合，一次只处理一张。
// 出错或重复时记一笔 "manual-needed" / "duplicate"，留在 pending 列表里给用户处理。

import path from 'node:path'
import { EventEmitter } from 'node:events'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import {
  completeParsedInvoiceFile,
  lookupCachedInvoiceResult,
} from './invoiceProcessingCore'
import type { InvoiceParseBundle } from './invoiceParsingWorkerCore'
import { processInvoiceWithCache } from './invoiceProcessorFlow'

export type ItemStatus =
  | 'queued'        // 等待处理
  | 'processing'    // 正在 OCR
  | 'auto-saved'    // 已自动入库
  | 'manual-needed' // 字段缺失/有冲突，等用户开表单
  | 'duplicate'     // 命中硬挡，已在导入目录内追加 duplicate 标记
  | 'error'         // 异常

export interface ItemResult {
  filePath: string
  status: ItemStatus
  reason?: string                            // 给用户看的简短说明
  detail?: string                            // 详细 HTML（识别详情用）
  invoiceId?: number                         // 自动入库时给前端，方便刷新单条
  invoiceData?: any                          // 自动入库后回读的新行，渲染端可增量插入
  parsedData?: any                           // manual-needed 时把已识别的字段带回去，省得用户开表单再识别一次
  duplicateOf?: { id: number; invoiceNo?: string; layer: string }
  mismatchFields?: string[]
}

export interface ProcessorProgress {
  queued: number
  inflight: number
  done: number
  total: number
  currentName?: string
}

class InvoiceProcessor extends EventEmitter {
  private queue: string[] = []
  private inflight: string | null = null
  private knownPaths = new Set<string>()  // 队列内 + 处理中，防重复提交
  private done = 0
  private total = 0
  private running = false
  private progressTimer: ReturnType<typeof setTimeout> | null = null
  private latestProgress: ProcessorProgress | null = null
  private worker = new InvoiceProcessorWorkerClient()

  // 投递一张图。同路径已在队列里就跳过。
  enqueue(filePath: string): { accepted: boolean; reason?: string } {
    if (!filePath) return { accepted: false, reason: 'filePath 为空' }
    if (this.knownPaths.has(filePath)) return { accepted: false, reason: '已在队列' }
    this.knownPaths.add(filePath)
    this.queue.push(filePath)
    this.total += 1
    this.emitProgress()
    this.pump()
    return { accepted: true }
  }

  // 当前进度（同步快照）
  getProgress(): ProcessorProgress {
    return {
      queued: this.queue.length,
      inflight: this.inflight ? 1 : 0,
      done: this.done,
      total: this.total,
      currentName: this.inflight ? path.basename(this.inflight) : undefined,
    }
  }

  private emitProgress(immediate = false) {
    this.latestProgress = this.getProgress()
    if (immediate) {
      this.flushProgress()
      return
    }
    if (this.progressTimer) return
    this.progressTimer = setTimeout(() => this.flushProgress(), 200)
  }

  private flushProgress() {
    if (this.progressTimer) {
      clearTimeout(this.progressTimer)
      this.progressTimer = null
    }
    const progress = this.latestProgress || this.getProgress()
    this.latestProgress = progress
    this.emit('progress', progress)
  }

  private async pump() {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length > 0) {
        const filePath = this.queue.shift()!
        this.inflight = filePath
        this.emitProgress()
        let outcome: ItemResult
        try {
          outcome = await this.processOne(filePath)
        } catch (err: any) {
          outcome = { filePath, status: 'error', reason: err?.message || String(err) }
        }
        this.inflight = null
        this.done += 1
        this.knownPaths.delete(filePath)
        this.emit('itemDone', outcome)
        this.emitProgress(this.queue.length === 0)
        if (this.queue.length > 0) await sleep(500)
      }
    } finally {
      this.running = false
      // 队列空闲后过 2 秒重置计数器，下一波导入是新一轮进度
      setTimeout(() => {
        if (!this.inflight && this.queue.length === 0) {
          this.done = 0
          this.total = 0
          this.emitProgress(true)
        }
      }, 2000)
    }
  }

  // 单张处理完整流程
  private async processOne(filePath: string): Promise<ItemResult> {
    return processInvoiceWithCache(filePath, {
      lookupCached: lookupCachedInvoiceResult,
      parse: (targetPath) => this.worker.process(targetPath),
      complete: completeParsedInvoiceFile,
    })
  }
}

interface WorkerJob {
  resolve: (result: any) => void
  reject: (error: Error) => void
}

class InvoiceProcessorWorkerClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private ready = false
  private starting: Promise<void> | null = null
  private nextId = 1
  private pending = new Map<string, WorkerJob>()

  process(filePath: string): Promise<InvoiceParseBundle>
  process(filePath: string, command: 'parse-only'): Promise<Awaited<ReturnType<typeof import('./invoiceParser').parseInvoiceFile>>>
  async process(filePath: string, command = 'process'): Promise<any> {
    await this.start()
    const id = String(this.nextId++)
    return new Promise<InvoiceParseBundle>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.restartAfterTimeout()
        reject(new Error('后台识别超时：单张发票超过 5 分钟没有返回，已跳过并继续下一张'))
      }, 5 * 60 * 1000)
      this.pending.set(id, {
        resolve: (result) => {
          clearTimeout(timer)
          resolve(result)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      try {
        this.child!.stdin.write(JSON.stringify({ id, filePath, command }) + '\n')
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error as Error)
      }
    })
  }

  private async start(): Promise<void> {
    if (this.ready && this.child && !this.child.killed) return
    if (this.starting) return this.starting
    this.starting = new Promise<void>((resolve, reject) => {
      let settled = false
      const settleResolve = () => {
        if (settled) return
        settled = true
        clearTimeout(startTimer)
        resolve()
      }
      const settleReject = (error: Error) => {
        if (settled) return
        settled = true
        clearTimeout(startTimer)
        this.ready = false
        this.starting = null
        reject(error)
      }
      const startTimer = setTimeout(() => {
        try { child.kill() } catch {}
        settleReject(new Error('后台识别 worker 启动超时'))
      }, 30 * 1000)
      const workerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'invoiceProcessorWorker.js')
      const child = spawn(process.execPath, [workerPath], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
        },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      this.child = child
      this.registerQuitCleanup()
      lowerProcessPriority(child.pid, 'BelowNormal')

      const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
      rl.on('line', (line) => {
        const text = line.trim()
        if (!text) return
        let payload: any
        try { payload = JSON.parse(text) } catch {
          console.log('[InvoiceProcessorWorker] non-json:', text.slice(0, 200))
          return
        }
        if (payload.event === 'ready') {
          this.ready = true
          this.starting = null
          settleResolve()
          return
        }
        const id = String(payload.id || '')
        const job = this.pending.get(id)
        if (!job) return
        this.pending.delete(id)
        if (payload.ok) job.resolve(payload.result)
        else job.reject(new Error(payload.error || '发票处理 worker 执行失败'))
      })

      child.stderr.on('data', (chunk) => {
        const text = String(chunk).trim()
        if (text) console.log('[InvoiceProcessorWorker stderr]', text.slice(0, 500))
      })

      child.on('exit', (code, signal) => {
        if (this.child !== child) return
        const wasReady = this.ready
        this.ready = false
        this.starting = null
        this.child = null
        const err = new Error(`发票处理 worker 退出 code=${code} signal=${signal}`)
        for (const job of this.pending.values()) job.reject(err)
        this.pending.clear()
        if (!wasReady) settleReject(err)
      })

      child.on('error', (error) => {
        settleReject(error)
      })
    })
    return this.starting
  }

  private quitHooked = false

  private registerQuitCleanup() {
    if (this.quitHooked) return
    this.quitHooked = true
    process.once('exit', () => {
      try { this.child?.kill() } catch {}
    })
  }

  private restartAfterTimeout() {
    const child = this.child
    this.ready = false
    this.starting = null
    this.child = null
    try { child?.kill() } catch {}
  }
}

function lowerProcessPriority(pid?: number, priority: 'BelowNormal' | 'Idle' = 'BelowNormal') {
  if (!pid || process.platform !== 'win32') return
  const command = `try { (Get-Process -Id ${pid}).PriorityClass = '${priority}' } catch {}`
  try {
    const ps = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
      windowsHide: true,
      stdio: 'ignore',
    })
    ps.unref()
  } catch {
    // 降优先级失败不影响识别，只是可用性收益少一点。
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ============ 单例 ============
let singleton: InvoiceProcessor | null = null
export function getInvoiceProcessor(): InvoiceProcessor {
  if (!singleton) singleton = new InvoiceProcessor()
  return singleton
}

const previewWorker = new InvoiceProcessorWorkerClient()
export function parseInvoiceFileInBackground(filePath: string) {
  return previewWorker.process(filePath, 'parse-only')
}
