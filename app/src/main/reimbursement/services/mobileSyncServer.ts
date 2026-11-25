import { assertDevelopmentExternalAction } from '../../config/developmentIsolation'
import { remoteSyncToken } from './mobileSyncSecrets'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { getDatabasePath } from '../paths'
import { getSetting, setSetting } from './settingsService'

export type MobileSyncServerStatus = {
  running: boolean
  pid?: number
  url: string
  host: string
  port: number
  dbPath: string
  serverPath: string
  nodePath: string
  lastOutput?: string
  error?: string
}

const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 8787

const DEFAULT_TENANT_ID = 'unt_demo'

let serverProcess: ChildProcessWithoutNullStreams | null = null
let lastOutput = ''
let lastError = ''

function appendOutput(chunk: unknown): void {
  const text = String(chunk || '').trim()
  if (!text) return
  lastOutput = `${lastOutput}\n${text}`.trim().split(/\r?\n/).slice(-30).join('\n')
}

function getServerRoot(): string {
  const packagedRoot = path.join(process.resourcesPath || '', 'reimbursement', 'server')
  if (process.resourcesPath && fs.existsSync(path.join(packagedRoot, 'sync-server.cjs'))) return packagedRoot
  return path.join(process.cwd(), 'reimbursement', 'server')
}

function getServerPath(): string {
  return path.join(getServerRoot(), 'sync-server.cjs')
}

function getHost(): string {
  return getSetting('mobile.sync.host') || process.env.FPGL_SYNC_HOST || DEFAULT_HOST
}

function getPort(): number {
  const raw = getSetting('mobile.sync.port') || process.env.FPGL_SYNC_PORT || String(DEFAULT_PORT)
  const port = Number(raw)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT
}

function getNodePath(): string {
  return getSetting('mobile.sync.nodePath') || process.env.FPGL_SYNC_NODE || 'node'
}

function getDbPath(): string {
  return getDatabasePath()
}

function buildUrl(host = getHost(), port = getPort()): string {
  const connectableHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
  return `http://${connectableHost}:${port}`
}

function normalizeStatus(error = lastError): MobileSyncServerStatus {
  const host = getHost()
  const port = getPort()
  return {
    running: Boolean(serverProcess && !serverProcess.killed && serverProcess.exitCode === null),
    pid: serverProcess?.pid,
    url: buildUrl(host, port),
    host,
    port,
    dbPath: getDbPath(),
    serverPath: getServerPath(),
    nodePath: getNodePath(),
    lastOutput,
    error: error || undefined
  }
}

function waitForHealth(url: string, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const retry = () => {
      if (Date.now() >= deadline) {
        reject(new Error('手机同步服务启动后未通过健康检查'))
        return
      }
      setTimeout(probe, 300)
    }
    const probe = () => {
      const req = http.get(`${url}/health`, (res) => {
        res.resume()
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          resolve()
          return
        }
        retry()
      })
      req.on('error', retry)
      req.setTimeout(1000, () => {
        req.destroy()
        retry()
      })
    }
    probe()
  })
}

export async function startMobileSyncServer(): Promise<MobileSyncServerStatus> {
  assertDevelopmentExternalAction('手机同步服务')
  if (serverProcess && !serverProcess.killed && serverProcess.exitCode === null) return normalizeStatus()

  const serverPath = getServerPath()
  if (!fs.existsSync(serverPath)) throw new Error(`手机同步服务文件不存在：${serverPath}`)

  const host = getHost()
  const port = getPort()
  const url = buildUrl(host, port)
  const dbPath = getDbPath()
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })

  lastError = ''
  lastOutput = ''
  const child = spawn(getNodePath(), [serverPath], {
    cwd: path.dirname(serverPath),
    env: {
      ...process.env,
      HOST: host,
      PORT: String(port),
      INVOICE_SYNC_DB: dbPath,
      DESKTOP_SYNC_TOKEN: remoteSyncToken(),
      DESKTOP_TENANT_ID: getSetting('mobile.sync.tenantId') || process.env.FPGL_DESKTOP_TENANT_ID || DEFAULT_TENANT_ID
    },
    windowsHide: true
  })

  serverProcess = child
  child.stdout.on('data', appendOutput)
  child.stderr.on('data', appendOutput)
  child.on('error', (error) => {
    lastError = error.message
    if (serverProcess === child) serverProcess = null
  })
  child.on('exit', (code, signal) => {
    if (code !== 0 && signal !== 'SIGTERM') {
      lastError = `手机同步服务已退出：code=${code ?? '-'} signal=${signal ?? '-'}`
    }
    if (serverProcess === child) serverProcess = null
  })

  try {
    await waitForHealth(url)
    setSetting('mobile.sync.serverUrl', url)
    return normalizeStatus()
  } catch (error) {
    stopMobileSyncServer()
    throw error
  }
}

export function stopMobileSyncServer(): MobileSyncServerStatus {
  if (serverProcess && !serverProcess.killed) serverProcess.kill()
  serverProcess = null
  return normalizeStatus('')
}

/** 同步写入前必须等独立进程真正退出，不能只发 kill 就开始改同一个数据库。 */
export async function pauseMobileSyncServerForDatabaseWork(): Promise<() => Promise<void>> {
  const child = serverProcess
  if (!child || child.exitCode !== null) return async () => {}
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.off('exit', exited)
      reject(new Error('手机接收服务未停止，已取消同步以保护数据'))
    }, 5000)
    const exited = () => { clearTimeout(timer); resolve() }
    child.once('exit', exited)
    if (!child.kill()) { clearTimeout(timer); child.off('exit', exited); reject(new Error('无法停止手机接收服务，已取消同步')) }
  })
  if (serverProcess === child) serverProcess = null
  return async () => { await startMobileSyncServer() }
}
