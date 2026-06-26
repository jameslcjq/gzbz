import { app, BrowserWindow, ipcMain, protocol, net } from 'electron'
import path from 'path'
import fs from 'fs'
import { fileURLToPath, pathToFileURL } from 'url'
import { runMigrations } from './db/migrate'
import { runSeed } from './db/seed'
import { setupExportIpc } from './ipc/export'
import { setupImportIpc } from './ipc/import'
import { setupPrintIpc } from './ipc/print'
import { setupReportIpc } from './ipc/report'
import { setupCrudIpc } from './ipc/crud'
import { setupInvoiceIpc } from './ipc/invoice'
import { setupSettingsIpc } from './ipc/settings'
import { setupReimbursementIpc } from './ipc/reimbursement'
import { setupLicenseIpc } from './ipc/license'
import { setupMobileSyncIpc } from './ipc/mobileSync'
import { setupIntegrationIpc, wireWebviewWindowOpen } from './ipc/integration'
import { getDataRootDir, getInvoiceArchiveDir, getWatchDir } from './paths'
import { getSafeFileRoots, isUnderAnyRoot, normalizePath } from './security/paths'
import { runAutoDatabaseBackup } from './services/globalBackupService'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL

protocol.registerSchemesAsPrivileged([
  { scheme: 'safe-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } },
])

function isUnderAllowedRoot(absPath: string): boolean {
  return isUnderAnyRoot(absPath, getSafeFileRoots())
}

let mainWindow: BrowserWindow | null = null

function getWindowIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app-icon.ico')
    : path.join(process.cwd(), 'installer', 'assets', 'app-icon.ico')
}

function createWindow() {
  console.log('[boot]', Date.now(), 'createWindow start')
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false, // 等渲染进程首帧绘制完（ready-to-show）再显示，避免空白窗口闪屏
    backgroundColor: '#f5f7fb',
    icon: getWindowIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      plugins: true, // 启用 Chromium 内置 PDF 阅读器插件
      webviewTag: true, // 一体化对接：用 <webview> 装载内网门户
    },
  })

  // 一体化对接：门户 webview 弹窗 → 转事件给渲染端
  wireWebviewWindowOpen(mainWindow)

  // index.html 内置了纯 CSS 加载占位，首帧（占位）绘制完即触发 ready-to-show，
  // 此时窗口已有内容可显示，不会出现白屏。
  mainWindow.once('ready-to-show', () => {
    console.log('[boot]', Date.now(), 'ready-to-show')
    mainWindow?.show()
  })
  // 兜底：极端情况下 ready-to-show 未触发也要把窗口显示出来，避免「点了图标没反应」。
  const showFallback = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      console.log('[boot]', Date.now(), 'show via fallback timer')
      mainWindow.show()
    }
  }, 8000)
  mainWindow.on('show', () => clearTimeout(showFallback))
  mainWindow.on('closed', () => clearTimeout(showFallback))

  mainWindow.webContents.on('did-start-loading', () => console.log('[boot]', Date.now(), 'did-start-loading'))
  mainWindow.webContents.on('did-finish-load', () => console.log('[boot]', Date.now(), 'did-finish-load'))
  mainWindow.webContents.on('dom-ready', () => console.log('[boot]', Date.now(), 'dom-ready'))
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => console.log('[boot]', Date.now(), 'did-fail-load', code, desc, url))
  mainWindow.webContents.on('render-process-gone', (_e, details) => console.log('[boot]', Date.now(), 'render-process-gone', JSON.stringify(details)))
  mainWindow.webContents.on('unresponsive', () => console.log('[boot]', Date.now(), 'unresponsive'))
  mainWindow.webContents.on('responsive', () => console.log('[boot]', Date.now(), 'responsive'))
  mainWindow.webContents.on('did-navigate', (_e, url) => console.log('[boot]', Date.now(), 'did-navigate', url))
  mainWindow.webContents.on('did-navigate-in-page', (_e, url) => console.log('[boot]', Date.now(), 'did-navigate-in-page', url))

  if (VITE_DEV_SERVER_URL) {
    console.log('[boot]', Date.now(), 'loadURL', VITE_DEV_SERVER_URL)
    mainWindow.loadURL(VITE_DEV_SERVER_URL)
    if (process.env.OPEN_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools()
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'))
  }
}

function initializeDatabase() {
  runMigrations()
  runSeed()
  console.log('Migrations executed successfully.')
}

app.whenReady().then(() => {
  const dataRoot = getDataRootDir()
  process.env.APP_DATA_DIR = dataRoot
  process.env.APP_USER_DATA_PATH = dataRoot

  // 先创建窗口：渲染进程随即开始加载 bundle 并绘制启动占位，与下面的同步 DB 初始化并行，
  // 缩短首次启动（空库要跑迁移+seed）时的可见等待。窗口在 ready-to-show 时才显示；
  // IPC handler 在稍后的 setupIpc() 里注册，渲染端首批 IPC 调用会排队，等主线程跑完这些
  // 同步初始化、回到事件循环后再处理，时序安全。
  createWindow()

  initializeDatabase()
  void runAutoDatabaseBackup()
    .then((result) => {
      if (result) console.log('[backup] 自动数据库备份完成:', result.filePath)
    })
    .catch((error: any) => {
      console.error('[backup] 自动数据库备份失败:', error?.message || error)
    })

  // 注册 safe-file:// 协议处理器
  protocol.handle('safe-file', async (request) => {
    try {
      // request.url 形如: safe-file://local/file?p=<encoded_path>
      const u = new URL(request.url)
      const rawPath = u.searchParams.get('p') || ''
      const abs = normalizePath(rawPath)
      console.log('[safe-file] req:', abs)
      if (!isUnderAllowedRoot(abs) || !fs.existsSync(abs)) {
        console.warn('[safe-file] blocked:', abs)
        return new Response('Forbidden', { status: 403 })
      }
      const ext = path.extname(abs).toLowerCase()
      const mimeMap: Record<string, string> = {
        '.pdf': 'application/pdf',
        '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.png': 'image/png', '.gif': 'image/gif',
        '.bmp': 'image/bmp', '.webp': 'image/webp',
        '.tif': 'image/tiff', '.tiff': 'image/tiff',
      }
      const contentType = mimeMap[ext] || 'application/octet-stream'
      const buf = fs.readFileSync(abs)
      return new Response(buf, {
        status: 200,
        headers: { 'Content-Type': contentType, 'Content-Length': String(buf.length) },
      })
    } catch (err: any) {
      console.error('[safe-file] err:', err.message)
      return new Response('Bad request: ' + err.message, { status: 400 })
    }
  })

  setupIpc()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

function setupIpc() {
  ipcMain.handle('db:runMigrations', async () => {
    try {
      runMigrations()
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  setupExportIpc()
  setupImportIpc()
  setupPrintIpc()
  setupReportIpc()
  setupCrudIpc()
  setupInvoiceIpc()
  setupSettingsIpc()
  setupReimbursementIpc()
  setupLicenseIpc()
  setupMobileSyncIpc()
  setupIntegrationIpc()
}
