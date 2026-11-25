import readline from 'node:readline'
import { parseInvoiceFile } from '../services/invoiceParser'
import { parseInvoiceFileInWorker } from '../services/invoiceParsingWorkerCore'

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })

function send(payload: any) {
  try {
    process.stdout.write(JSON.stringify(payload) + '\n')
  } catch {
    // 父进程可能已关闭 stdin，忽略写入错误
  }
}

function logStderr(msg: string) {
  try {
    process.stderr.write(`[InvoiceProcessorWorker] ${msg}\n`)
  } catch {
    // stderr 写入失败也忽略，不因为这个崩溃
  }
}

let activeJobId = ''

rl.on('close', () => {
  _originalExit(0)
})

rl.on('line', async (line) => {
  const text = line.trim()
  if (!text) return
  let message: any
  try {
    message = JSON.parse(text)
  } catch {
    send({ ok: false, error: 'invalid json' })
    return
  }

  if (message.command === 'shutdown') {
    process.exit(0)
    return
  }

  const id = String(message.id || '')
  activeJobId = id
  try {
    const filePath = String(message.filePath || '')
    const result = message.command === 'parse-only'
      ? await parseInvoiceFile(filePath)
      : await parseInvoiceFileInWorker(filePath)
    if (activeJobId === id) activeJobId = ''
    send({ id, ok: true, result })
  } catch (error: any) {
    if (activeJobId === id) activeJobId = ''
    send({ id, ok: false, error: error?.message || String(error) })
  }
})

// 彻底防止 worker 以 code=1 退出：
//   1. 拦截 process.exit，非 0 的退出改为记录日志 (某些依赖库可能直接调用 process.exit(1))
//   2. uncaughtException / unhandledRejection 记录日志且不退出
const _originalExit = process.exit.bind(process)
process.exit = function (code?: number) {
  if (code !== 0) {
    logStderr(`process.exit(${code}) 被拦截，worker 继续运行`)
    return
  }
  _originalExit(code)
} as any

process.on('uncaughtException', (err) => {
  try {
    logStderr(`uncaughtException: ${String(err?.message || err)}\n${String(err?.stack || '')}`)
    if (activeJobId) {
      const failedId = activeJobId
      activeJobId = ''
      send({ id: failedId, ok: false, error: `后台识别异常：${String(err?.message || err)}` })
    }
  } catch {
    // 即使 logStderr 抛错也不能让 handler 崩溃（极端情况）
  }
})

process.on('unhandledRejection', (reason: any) => {
  try {
    logStderr(`unhandledRejection: ${String(reason?.message || reason)}`)
    if (activeJobId) {
      const failedId = activeJobId
      activeJobId = ''
      send({ id: failedId, ok: false, error: `后台识别异步异常：${String(reason?.message || reason)}` })
    }
  } catch {
    // 同上
  }
})

send({ event: 'ready' })
