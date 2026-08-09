import { ipcMain, shell, webContents, BrowserWindow } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getDataRootDir } from '../paths'
import { appendPushLog, ensurePushLogDir } from '../services/pushLog'
import {
  saveIntegratedDirectPaymentSync,
  type IntegratedDirectPaymentSyncPayload,
} from '../services/integratedDirectPaymentSyncService'
import {
  executeInAllPortalFrames,
  selectInjectablePortalFrames
} from '../../integration/portalFrameExecution'
import type { PortalFrameExecutionResult } from '../../../shared/portalAutomationInstall'
import { isAllowedPortalUrl } from '../../../shared/portalHost'

// 一体化对接：把脚本注入到门户 webview 的各 frame、取门户 token、外开链接、录制落盘。
// 注入核心来自工资系统 appApi.ts 的同名 handler，逻辑不变。

function recorderRoot(): string {
  return join(getDataRootDir(), '一体化采集')
}

function sanitizeSeg(value: string): string {
  return String(value || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80) || '一体化录制'
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function stamp(d = new Date()): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  )
}

export function setupIntegrationIpc(): void {
  // ── 外开链接（只放行 http/https） ──
  ipcMain.handle('integration:open-external', async (_event, url: string): Promise<void> => {
    let protocol = ''
    try {
      protocol = new URL(String(url)).protocol.toLowerCase()
    } catch {
      throw new Error(`无法打开外部链接：URL 非法（${String(url).slice(0, 200)}）`)
    }
    if (protocol !== 'http:' && protocol !== 'https:') {
      throw new Error(`已拒绝打开非 http/https 链接：${protocol}`)
    }
    await shell.openExternal(url)
  })

  // ── 往门户所有 frame 注入脚本（不取返回值） ──
  ipcMain.handle(
    'integration:exec-in-all-frames',
    async (
      _event,
      payload: { webContentsId: number; code: string }
    ): Promise<PortalFrameExecutionResult> => {
      try {
        const wc = webContents.fromId(payload.webContentsId)
        if (!wc) {
          return {
            ok: false,
            count: 0,
            totalCount: 0,
            failedCount: 0,
            mainFrameOk: false,
            reason: '找不到 webContents'
          }
        }
        if (!isAllowedPortalUrl(wc.getURL(), process.env)) {
          return {
            ok: false,
            count: 0,
            totalCount: 0,
            failedCount: 0,
            mainFrameOk: false,
            reason: '当前页面不是允许的一体化门户，已拒绝执行脚本'
          }
        }
        return executeInAllPortalFrames(wc, payload.code, process.env)
      } catch (error) {
        return {
          ok: false,
          count: 0,
          totalCount: 0,
          failedCount: 0,
          mainFrameOk: false,
          reason: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  // ── 往门户所有 frame 注入并收集返回值 ──
  ipcMain.handle(
    'integration:drain-all-frames',
    async (
      _event,
      payload: { webContentsId: number; code: string }
    ): Promise<
      | { ok: true; results: Array<{ frameUrl: string; value: unknown }> }
      | { ok: false; reason: string }
    > => {
      try {
        const wc = webContents.fromId(payload.webContentsId)
        if (!wc) return { ok: false, reason: '找不到 webContents' }
        if (!isAllowedPortalUrl(wc.getURL(), process.env)) {
          return { ok: false, reason: '当前页面不是允许的一体化门户，已拒绝执行脚本' }
        }
        // 顶层通过还不够：门户页里若嵌了跨站 iframe，脚本同样不能进。
        const frames = selectInjectablePortalFrames(wc.mainFrame.framesInSubtree, process.env)
        const results: Array<{ frameUrl: string; value: unknown }> = []
        await Promise.all(
          frames.map(async (frame) => {
            try {
              const v = await frame.executeJavaScript(payload.code, false)
              results.push({ frameUrl: frame.url, value: v })
            } catch (error) {
              results.push({ frameUrl: frame.url, value: { __error: String(error) } })
            }
          })
        )
        return { ok: true, results }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  // ── 从门户登录态提取 HWACCESSTOKEN（预算/BIM 模块用） ──
  ipcMain.handle(
    'integration:get-portal-token',
    async (
      _event,
      payload: { webContentsId: number }
    ): Promise<{ ok: true; token: string; source: string } | { ok: false; reason: string }> => {
      try {
        const wc = webContents.fromId(payload.webContentsId)
        if (!wc) return { ok: false, reason: '找不到 webContents' }
        const urls: string[] = []
        try {
          urls.push(wc.getURL())
          for (const f of wc.mainFrame.framesInSubtree) {
            if (f.url) urls.push(f.url)
          }
        } catch {
          /* 忽略取 URL 失败 */
        }
        for (const u of urls) {
          const m = /[?&]tokenid=(HWACCESSTOKEN[^&#]+)/i.exec(u)
          if (m && m[1]) return { ok: true, token: decodeURIComponent(m[1]), source: 'url' }
        }
        const cookies = await wc.session.cookies.get({})
        for (const c of cookies) {
          if (!c.value) continue
          const m = /HWACCESSTOKEN-[A-Za-z0-9]+/.exec(c.value)
          if (m) return { ok: true, token: m[0], source: 'cookie' }
        }
        return {
          ok: false,
          reason:
            'HWACCESSTOKEN 还未生成。请在一体化系统里手动进一次相关模块页面（让系统完成授权 + 颁 token）后再试。'
        }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  // ── 录制 JSON 落盘（无对话框，直接写数据根目录） ──
  ipcMain.handle(
    'integration:save-recording',
    async (
      _event,
      payload: { json: string; defaultFileName?: string }
    ): Promise<{ ok: true; path: string } | { ok: false; reason: string }> => {
      try {
        const folder = join(recorderRoot(), '录制')
        await mkdir(folder, { recursive: true })
        const name = sanitizeSeg(payload.defaultFileName?.replace(/\.json$/i, '') || `一体化录制_${stamp()}`)
        const filePath = join(folder, `${name}.json`)
        await writeFile(filePath, payload.json, 'utf-8')
        return { ok: true, path: filePath }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  // ── 门户 DOM 结构采集落盘 ──
  ipcMain.handle(
    'portal-recorder:save',
    async (_event, payload: unknown): Promise<{ ok: true; filePath: string } | { ok: false; reason: string }> => {
      try {
        const folder = join(recorderRoot(), '页面采集')
        await mkdir(folder, { recursive: true })
        const filePath = join(folder, `一体化页面采集-${stamp()}.json`)
        await writeFile(filePath, JSON.stringify(payload, null, 2) + '\n', 'utf-8')
        return { ok: true, filePath }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  // ── 录制截图（capturePage → 数据根目录） ──
  ipcMain.handle(
    'integration:capture-recording-screenshot',
    async (
      _event,
      payload: { webContentsId: number; sessionId: string; sequence: number; kind?: string }
    ): Promise<{ ok: true; path: string; fileName: string; folder: string } | { ok: false; reason: string }> => {
      try {
        const wc = webContents.fromId(payload.webContentsId)
        if (!wc || wc.isDestroyed()) return { ok: false, reason: '找不到 webContents' }
        const sessionId = sanitizeSeg(payload.sessionId)
        const kind = sanitizeSeg(payload.kind || 'step')
        const folder = join(recorderRoot(), '页面采集', `${sessionId}-screenshots`)
        await mkdir(folder, { recursive: true })
        const sequence = Number.isFinite(payload.sequence) && payload.sequence > 0 ? Math.floor(payload.sequence) : 1
        const fileName = `${String(sequence).padStart(4, '0')}-${kind}.png`
        const filePath = join(folder, fileName)
        const image = await wc.capturePage()
        if (image.isEmpty()) return { ok: false, reason: '截图为空' }
        await writeFile(filePath, image.toPNG())
        return { ok: true, path: filePath, fileName, folder }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  // ── 一体化直接支付两张同步表入库 ──
  ipcMain.handle(
    'integration:save-direct-payment-sync',
    async (
      _event,
      payload: IntegratedDirectPaymentSyncPayload
    ): Promise<
      | {
          success: true
          data: ReturnType<typeof saveIntegratedDirectPaymentSync>
        }
      | { success: false; error: string }
    > => {
      try {
        const result = saveIntegratedDirectPaymentSync(payload || {})
        return { success: true, data: result }
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  // ── 推送日志 ──
  ipcMain.handle('push-log:append', async (_event, line: string): Promise<void> => {
    await appendPushLog(String(line ?? ''))
  })

  ipcMain.handle('push-log:open-folder', async (): Promise<string> => {
    const dir = await ensurePushLogDir()
    await shell.openPath(dir)
    return dir
  })
}

// 主窗口附着 webview 后，把弹窗请求转成事件给渲染端（让渲染端在同一 webview 内打开标签）。
export function wireWebviewWindowOpen(mainWindow: BrowserWindow): void {
  mainWindow.webContents.on('did-attach-webview', (_event, guestWebContents) => {
    guestWebContents.setWindowOpenHandler(({ url, disposition }) => {
      mainWindow.webContents.send('integration:webview-open-tab', {
        sourceWebContentsId: guestWebContents.id,
        url,
        disposition
      })
      return { action: 'deny' }
    })
  })
}
