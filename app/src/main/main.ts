import {
  app,
  BrowserWindow,
  dialog,
  session,
  webFrameMain,
  type Session,
  type DownloadItem
} from 'electron'
import { mkdirSync, existsSync, renameSync, unlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { getDatabase } from './db/connection'
import { registerAppIpc } from './ipc/appApi'
import { registerLicenseIpc } from './ipc/licenseApi'
import { registerMailIpc } from './ipc/mailApi'
import { registerFundingReportIpc } from './ipc/fundingReportApi'
import { registerTravelReimbursementIpc } from './ipc/travelReimbursementApi'
import { initializeReimbursementModule } from './reimbursement/register'
import { registerSafeFileProtocol } from './reimbursement/safeFileProtocol'
import { startAutoCheck } from './services/mail/mailImapService'
import { getCachedLicenseStatus } from './services/licenseService'
import {
  appDisplayName,
  budgetExportFolder,
  dataOutputRoot,
  ensureBusinessFolders,
  ensureImportFolderDesktopShortcut,
  portalDownloadPendingFolder,
  portalDownloadStagingFolder
} from './config/paths'
import {
  getCachedImportFolder,
  startExcelImportWatcher
} from './services/excelImportWatcher'
import {
  getExpectedFundingUnitName,
  getFundingSourceDir
} from './services/funding-annual-report/fundingPortalImport'
import {
  inspectPreviousFundingReportFile,
  isOwnFundingUnit
} from './services/funding-annual-report/fundingReportSources'
import { applyAnnualTownshipYearIncreaseIfNeeded } from './services/township-allowance/townshipAllowance'
import { appendMainLog, installMainProcessLogging } from './services/mainLog'
import { runDailyAutoBackup } from './services/backup'
import { ensureSyncTableRegistry } from './services/sync/syncRegistryStore'
import { ensureSyncSchema } from './services/sync/syncSchema'
import { initializeUnifiedSyncRuntime } from './services/sync/syncEngine'
import { classifyPortalDownloadWorkbook } from './services/portalDownloadClassifier'
import { EXTERNAL_SITE_KEYS, externalSitePartition, type ExternalSiteKey } from '../shared/externalSites'
import { readExternalSiteCredentialSecret } from './services/externalSiteCredentials'
import { buildExternalSiteAutofillScript } from './services/externalSiteAutofill'
import { resolvePortalHost } from '../shared/portalHost'
import { isRunnerFlavor } from '../shared/appFlavor'
import { moduleFeatures } from '../shared/moduleFeatures'
import {
  startMobileSyncServer,
  stopMobileSyncServer
} from './reimbursement/services/mobileSyncServer'

const isDev = process.env.NODE_ENV === 'development'

function getWindowIconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app-icon.ico')
    : join(process.cwd(), 'installer', 'assets', 'app-icon.ico')
}

// 单实例锁：同一安装实例双开会导致同一 SQLite 双进程写、导入监听把同一文件导两遍、
// 一体化自动化重复执行。锁按 userData 目录生效——实例2/内网执行端各有独立 userData
// （见 config/paths 的 payrollInstance），相互不受影响；这里只挡“同一实例开第二次”。
const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.quit()
}

let mainWindowRef: BrowserWindow | null = null

app.on('second-instance', () => {
  if (mainWindowRef && !mainWindowRef.isDestroyed()) {
    if (mainWindowRef.isMinimized()) mainWindowRef.restore()
    mainWindowRef.focus()
  }
})

// 防止给同一个 session 重复挂 will-download 监听
const hookedSessions = new WeakSet<Session>()
// 外部政务站点（人社/公积金）的独立分区 session → 站点 key，
// 用于把其下载与一体化区分处理，并在页面就绪时按站点注入账号密码自动填充。
const externalSiteSessions = new Map<Session, ExternalSiteKey>()

function normalizeDownloadName(filename: string): string {
  return filename.trim().replace(/\s+/g, '')
}

function isEducationFundingReportDownload(url: string, filename: string): boolean {
  if (!/\.(xls|xlsx)$/i.test(filename)) return false
  const normalizedName = normalizeDownloadName(filename)
  if (/^blob:/i.test(url) && /上年经费年报|基表/.test(normalizedName)) return true

  let host = ''
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'blob:') {
      try {
        host = new URL(parsed.pathname).hostname.toLowerCase()
      } catch {
        host = ''
      }
    } else {
      host = parsed.hostname.toLowerCase()
    }
  } catch {
    return false
  }
  if (host !== 'jyjjxx.moe.edu.cn') return false
  return /excelFileDownload/i.test(url) || /基表|年报|经费/.test(normalizedName)
}

function uniqueDownloadPath(dir: string, fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.')
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : ''
  let serial = 1
  let target = join(dir, fileName)
  while (existsSync(target)) {
    serial += 1
    target = join(dir, `${stem}_${serial}${ext}`)
  }
  return target
}

function saveEducationFundingReportDownload(
  item: DownloadItem,
  filename: string,
  url: string,
  hostWindow: BrowserWindow
): void {
  try {
    const dir = getFundingSourceDir()
    const safe = filename.replace(/[\\/:*?"<>|]/g, '_')
    const dotIdx = safe.lastIndexOf('.')
    const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe
    const ext = dotIdx > 0 ? safe.slice(dotIdx) : '.xlsx'
    const finalName = `${stem.includes('上年经费年报') ? stem : `上年经费年报_${stem}`}${ext}`
    const fullPath = uniqueDownloadPath(dir, finalName)

    item.setSavePath(fullPath)
    item.once('done', (_e, state) => {
      void (async () => {
        let ok = state === 'completed'
        let reason = ''
        let unitName = ''
        let savedPath = fullPath
        if (ok) {
          // 拦下来的文件按内容复核：导错页面/空模板/非本单位（按系统单位设置判定）的
          // 一律删除舍弃，不入库、不留在源目录。
          const check = inspectPreviousFundingReportFile(fullPath)
          ok = check.ok
          reason = check.reason || ''
          unitName = check.unitName || ''
          if (ok) {
            const expectedUnit = await getExpectedFundingUnitName().catch(() => '')
            if (!isOwnFundingUnit(expectedUnit, unitName)) {
              ok = false
              reason = `基表单位是「${unitName}」，不是本单位（系统单位设置：${expectedUnit}），已舍弃`
            }
          }
          if (!ok) {
            try {
              unlinkSync(fullPath)
            } catch (error) {
              console.warn('[will-download] 舍弃异常基表失败', error)
            }
          } else if (unitName) {
            // 站点导出名多半是「基表信息.xlsx」这类流水名，统一改成带单位名的稳定名字。
            const dotIdx = fullPath.lastIndexOf('.')
            const ext = dotIdx > 0 ? fullPath.slice(dotIdx) : '.xlsx'
            const desired = `上年经费年报_${unitName.replace(/[\\/:*?"<>|]/g, '_')}${ext}`
            if (basename(fullPath) !== desired) {
              try {
                const target = uniqueDownloadPath(dirname(fullPath), desired)
                renameSync(fullPath, target)
                savedPath = target
              } catch (error) {
                console.warn('[will-download] 基表重命名失败，保留原名', error)
              }
            }
          }
        } else {
          reason = `下载状态：${state}`
        }
        if (!hostWindow.isDestroyed()) {
          hostWindow.webContents.send('integration:webview-download-done', {
            ok,
            state,
            reason,
            unitName,
            originalName: filename,
            savedPath,
            url,
            kind: 'funding-previous-report'
          })
        }
      })()
    })
  } catch (error) {
    console.warn('[will-download] 教育经费年报保存异常', error)
  }
}

// 凭证合并脚本（voucherMergeScript）产出的合并 PDF，文件名形如
// “财政凭证合并版_20260625_(总15张).pdf”。脚本在 webview 内用 blob 的
// <a download> 触发下载，Electron 默认会弹“另存为”对话框，而内网 webview 里这个
// blob 下载经常落不了盘——表现就是“每个凭证都点过了但没有合并文件”。
function isMergedVoucherPdf(filename: string): boolean {
  return /^财政凭证合并版.*\.pdf$/i.test(normalizeDownloadName(filename))
}

// 静默存盘到“数据输出”，绕开“另存为”对话框（项目全程无弹窗约定）。不自动打开。
function saveMergedVoucherPdf(item: DownloadItem, filename: string): void {
  try {
    const dir = dataOutputRoot
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })

    const safe = filename.replace(/[\\/:*?"<>|]/g, '_')
    const ts = new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/[T.]/g, '_')
      .slice(0, 17)
    const dotIdx = safe.lastIndexOf('.')
    const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe
    const ext = dotIdx > 0 ? safe.slice(dotIdx) : '.pdf'
    const fullPath = join(dir, `${stem}_${ts}${ext}`)

    // setSavePath 必须同步调用，否则 Electron 会先弹出另存为对话框
    item.setSavePath(fullPath)
    item.once('done', (_e, state) => {
      if (state === 'completed') {
        console.info('[will-download] 凭证合并 PDF 已保存：', fullPath)
      } else {
        console.warn('[will-download] 凭证合并 PDF 下载未完成：', state)
      }
    })
  } catch (error) {
    console.warn('[will-download] 凭证合并 PDF 保存异常', error)
  }
}

// 公积金个人信息表落地时保证文件名以 grxxlist 开头：年度调整靠该前缀发现它、监控器靠它跳过。
// 原名已是 grxxlist* 就不再加前缀，避免 grxxlist_grxxlist… 叠加。
function grxxlistNamePrefix(filePath: string): string {
  return /^grxxlist/i.test(basename(filePath)) ? '' : 'grxxlist_'
}

function movePortalWorkbook(filePath: string, targetFolder: string, prefix = ''): string {
  if (!existsSync(targetFolder)) mkdirSync(targetFolder, { recursive: true })
  const targetPath = uniqueDownloadPath(targetFolder, `${prefix}${basename(filePath)}`)
  renameSync(filePath, targetPath)
  return targetPath
}

function routeCompletedPortalWorkbook(
  filePath: string,
  originalName: string,
  url: string,
  hostWindow: BrowserWindow
): void {
  try {
    const classified = classifyPortalDownloadWorkbook(filePath)
    let savedPath = filePath
    let isBudget = false
    if (classified.kind === 'budget-personnel') {
      savedPath = movePortalWorkbook(filePath, budgetExportFolder, '预算_')
      isBudget = true
    } else if (classified.kind === 'salary-current' || classified.kind === 'worksheet-import') {
      // 只有已通过内容识别的日常表才释放到监控根目录；历史工资始终留在下载待识别。
      savedPath = movePortalWorkbook(filePath, getCachedImportFolder(), '一体化_')
    } else if (classified.kind === 'housing-account') {
      savedPath = movePortalWorkbook(filePath, getCachedImportFolder(), grxxlistNamePrefix(filePath))
    } else if (classified.kind === 'unknown') {
      savedPath = movePortalWorkbook(filePath, portalDownloadPendingFolder, '待确认_')
    }
    if (!hostWindow.isDestroyed()) {
      hostWindow.webContents.send('integration:webview-download-done', {
        ok: true,
        state: 'completed',
        originalName,
        savedPath,
        url,
        isBudget,
        kind: classified.kind,
        period: classified.period,
        reason: classified.reason
      })
    }
  } catch (error) {
    console.warn('[will-download] 工作簿内容识别/分流失败', error)
    if (!hostWindow.isDestroyed()) {
      hostWindow.webContents.send('integration:webview-download-done', {
        ok: false,
        state: 'classification-failed',
        originalName,
        savedPath: filePath,
        url,
        reason: error instanceof Error ? error.message : String(error)
      })
    }
  }
}

// 外部站点下载：先落「下载待识别」，再尝试内容识别。识别为可导入日常表则释放到监控根目录交
// watcher 入库；识别不出（人社/公积金源表格式规则尚未补齐）则留在待识别并通知，等待人工/补规则。
function routeCompletedExternalSiteDownload(
  filePath: string,
  originalName: string,
  url: string,
  hostWindow: BrowserWindow
): void {
  try {
    const classified = classifyPortalDownloadWorkbook(filePath)
    let savedPath = filePath
    let released = false
    if (classified.kind === 'budget-personnel') {
      savedPath = movePortalWorkbook(filePath, budgetExportFolder, '预算_')
      released = true
    } else if (classified.kind === 'salary-current' || classified.kind === 'worksheet-import') {
      savedPath = movePortalWorkbook(filePath, getCachedImportFolder(), '外部站点_')
      released = true
    } else if (classified.kind === 'housing-account') {
      // 公积金个人信息表（grxxlist）：放行到数据导入根目录并保证文件名以 grxxlist 开头，
      // 监控器按“专项处理文件”跳过、年度调整按 grxxlist 前缀自动拾取生成公积金导入表。
      savedPath = movePortalWorkbook(filePath, getCachedImportFolder(), grxxlistNamePrefix(filePath))
      released = true
    }
    // kind === 'unknown'：暂不识别，保留在「下载待识别」原地，只通知。
    if (!hostWindow.isDestroyed()) {
      hostWindow.webContents.send('integration:webview-download-done', {
        ok: true,
        state: 'completed',
        originalName,
        savedPath,
        url,
        kind: classified.kind,
        externalSite: true,
        staged: !released,
        reason: released ? classified.reason : '已保存到「数据导入\\下载待识别」，暂未匹配到识别规则'
      })
    }
  } catch (error) {
    console.warn('[will-download] 外部站点工作簿识别/分流失败', error)
    if (!hostWindow.isDestroyed()) {
      hostWindow.webContents.send('integration:webview-download-done', {
        ok: false,
        state: 'classification-failed',
        originalName,
        savedPath: filePath,
        url,
        externalSite: true,
        reason: error instanceof Error ? error.message : String(error)
      })
    }
  }
}

function stageExternalSiteDownload(item: DownloadItem, hostWindow: BrowserWindow): boolean {
  const url = item.getURL()
  const filename = item.getFilename() || 'download.bin'
  const isImportable = /\.(xls|xlsx|csv)$/i.test(filename)
  if (!isImportable) return false // 非表格（页面/图片等）不接管，走默认下载
  try {
    if (!existsSync(portalDownloadStagingFolder)) mkdirSync(portalDownloadStagingFolder, { recursive: true })
  } catch (e) {
    console.warn('[will-download] 建下载待识别目录失败', e)
  }
  const safe = filename.replace(/[\\/:*?"<>|]/g, '_')
  const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/[T.]/g, '_').slice(0, 17)
  const dotIdx = safe.lastIndexOf('.')
  const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe
  const ext = dotIdx > 0 ? safe.slice(dotIdx) : '.xls'
  const fullPath = uniqueDownloadPath(portalDownloadStagingFolder, `${stem}_${ts}${ext}`)
  item.setSavePath(fullPath)
  item.once('done', (_e, state) => {
    if (state === 'completed') routeCompletedExternalSiteDownload(fullPath, filename, url, hostWindow)
    else if (!hostWindow.isDestroyed())
      hostWindow.webContents.send('integration:webview-download-done', {
        ok: false,
        state,
        originalName: filename,
        savedPath: fullPath,
        url,
        externalSite: true
      })
  })
  return true
}

function installDownloadInterception(targetSession: Session, hostWindow: BrowserWindow): void {
  if (hookedSessions.has(targetSession)) return
  hookedSessions.add(targetSession)

  targetSession.on('will-download', (_event, item: DownloadItem) => {
    try {
      const url = item.getURL()
      const filename = item.getFilename() || 'download.bin'

      // 外部政务站点：按分区 session 识别，所有表格下载先落「下载待识别」。
      if (externalSiteSessions.has(targetSession)) {
        stageExternalSiteDownload(item, hostWindow)
        return
      }

      // 凭证合并 PDF：webview 内 blob 下载落不了盘，这里识别后静默存盘（不自动打开）。
      if (isMergedVoucherPdf(filename)) {
        saveMergedVoucherPdf(item, filename)
        return
      }

      if (isEducationFundingReportDownload(url, filename)) {
        saveEducationFundingReportDownload(item, filename, url, hostWindow)
        return
      }

      // 一体化工作簿一律先进入“下载待识别”，下载完成后只按内容（而非文件名）分流。
      const portalHostPattern = resolvePortalHost(process.env).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const isPortalSource = new RegExp(`${portalHostPattern}|portal|sal-|bim\\/`, 'i').test(url)
      const isImportable = /\.(xls|xlsx|csv)$/i.test(filename)
      if (!isPortalSource || !isImportable) {
        return // 让它正常走默认下载行为（操作系统的另存为对话框）
      }

      try {
        if (!existsSync(portalDownloadStagingFolder)) mkdirSync(portalDownloadStagingFolder, { recursive: true })
      } catch (e) {
        console.warn('[will-download] 建目录失败', e)
      }

      const safe = filename.replace(/[\\/:*?"<>|]/g, '_')
      const ts = new Date()
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/[T.]/g, '_')
        .slice(0, 17)
      const dotIdx = safe.lastIndexOf('.')
      const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe
      const ext = dotIdx > 0 ? safe.slice(dotIdx) : '.xls'
      const fullPath = uniqueDownloadPath(portalDownloadStagingFolder, `${stem}_${ts}${ext}`)

      // setSavePath 必须同步调用。内容识别只能在下载完成、文件实际落盘后执行。
      item.setSavePath(fullPath)

      item.once('done', (_e, state) => {
        if (state === 'completed') routeCompletedPortalWorkbook(fullPath, filename, url, hostWindow)
        else if (!hostWindow.isDestroyed()) hostWindow.webContents.send('integration:webview-download-done', {
          ok: false,
          state,
          originalName: filename,
          savedPath: fullPath,
          url
        })
      })
    } catch (error) {
      console.warn('[will-download] 处理异常', error)
    }
  })
}

function hostWindowFor(wc: Electron.WebContents): BrowserWindow | null {
  const owner = BrowserWindow.fromWebContents(wc)
  if (owner) return owner
  return BrowserWindow.getAllWindows()[0] || null
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1100,
    minHeight: 720,
    title: appDisplayName,
    autoHideMenuBar: true,
    icon: getWindowIconPath(),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })

  mainWindowRef = mainWindow
  mainWindow.maximize()

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../dist/index.html'))
  }

  if (isDev && process.env.PAYROLL_OPEN_DEVTOOLS === '1') {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  // 拦截 webview 内的弹窗（window.open / target=_blank），转成宿主侧 "新标签" 请求
  mainWindow.webContents.on('did-attach-webview', (_event, guestWebContents) => {
    guestWebContents.setWindowOpenHandler(({ url, disposition }) => {
      // 通知宿主开新标签
      mainWindow.webContents.send('integration:webview-open-tab', {
        sourceWebContentsId: guestWebContents.id,
        url,
        disposition
      })
      return { action: 'deny' }
    })

    // 给该 webview 的 session 装下载拦截（同一 partition 多次挂载会被 WeakSet 去重）
    const host = hostWindowFor(mainWindow.webContents) || mainWindow
    installDownloadInterception(guestWebContents.session, host)

    // 外部站点 webview：每个 frame 加载完成时自动填充已保存的账号密码（只填不点）。
    // 按 frame 注入而非只在顶层跑 window.frames 遍历——公积金登录框在 iframe 里，且在 webview 中
    // 可能跨域，顶层 JS 读不到；主进程按 frame 注入是特权操作，同域/跨域都能填到。
    const siteKey = externalSiteSessions.get(guestWebContents.session)
    if (siteKey) {
      guestWebContents.on(
        'did-frame-finish-load',
        (_event, _isMainFrame, frameProcessId, frameRoutingId) => {
          const frame = webFrameMain.fromId(frameProcessId, frameRoutingId)
          if (frame) void autofillExternalSiteCredential(guestWebContents, frame, siteKey)
        }
      )
    }
  })

  // 下载拦截在每个 webview attach 后按其独立 partition 安装。
}

// 预建外部站点分区 session 并挂下载拦截：即便用户尚未打开对应页签，
// externalSiteSessions 也已登记，之后该分区 webview 的下载会走「下载待识别」分支。
function registerExternalSiteSessions(hostWindow: BrowserWindow): void {
  for (const key of EXTERNAL_SITE_KEYS) {
    const siteSession = session.fromPartition(externalSitePartition(key))
    externalSiteSessions.set(siteSession, key)
    installDownloadInterception(siteSession, hostWindow)
  }
}

function safeHost(url: string | undefined): string {
  try {
    return new URL(url || '').host.toLowerCase()
  } catch {
    return ''
  }
}

// 可注册域（registrable domain）：用于判定某 frame 是否属于“本站自己”。
// 处理 gov.cn / com.cn 等二级公共后缀：rs.jshrss.jiangsu.gov.cn → jiangsu.gov.cn；
// wt.sqzfgjj.cn → sqzfgjj.cn。第三方（如验证码 gtimg.com）落在不同可注册域，会被排除。
function registrableDomain(host: string): string {
  const parts = host.split('.').filter(Boolean)
  if (parts.length <= 2) return parts.join('.')
  const twoLevelTlds = new Set([
    'gov.cn',
    'com.cn',
    'org.cn',
    'net.cn',
    'edu.cn',
    'ac.cn',
    'mil.cn'
  ])
  const lastTwo = parts.slice(-2).join('.')
  return twoLevelTlds.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo
}

// 外部站点某 frame 加载完成时，用主进程解密出的账号密码填充其登录框（只填不点）。
// 明文只在主进程与目标 frame 之间流转，不经过渲染进程；且只注入“与顶层同一可注册域”的
// frame——绝不把密码注入第三方（验证码/统计等）跨域 iframe。
async function autofillExternalSiteCredential(
  guest: Electron.WebContents,
  frame: Electron.WebFrameMain,
  siteKey: ExternalSiteKey
): Promise<void> {
  try {
    if (guest.isDestroyed() || !frame) return
    const topReg = registrableDomain(safeHost(guest.mainFrame.url))
    const frameReg = registrableDomain(safeHost(frame.url))
    if (!topReg || !frameReg || frameReg !== topReg) return
    const secret = await readExternalSiteCredentialSecret(siteKey)
    if (!secret || (!secret.code && !secret.username && !secret.password)) return
    await frame.executeJavaScript(
      buildExternalSiteAutofillScript(secret.username, secret.password, secret.code),
      true
    )
  } catch (error) {
    console.warn('[autofill] 外部站点填充失败', error)
  }
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return
  installMainProcessLogging()
  appendMainLog('info', 'startup', `应用启动 ${appDisplayName} v${app.getVersion()}`)
  ensureBusinessFolders()
  ensureImportFolderDesktopShortcut()
  registerSafeFileProtocol()

  // DB 初始化在后台启动，不阻塞建窗：渲染层加载本就要数秒，DB 在这期间并行初始化即可。
  // getDatabase 已做在途 Promise 记忆化，后续 IPC handler 再 await 同一个 Promise，不会重复初始化。
  const dbReady = getDatabase()

  // 立刻建窗，消除“等 DB 初始化才出现窗口”的等待（IPC handler 在渲染层数秒后才会被调用，
  // 这里 await dbReady 之后再注册 IPC，时间上仍远早于首个调用）。
  createWindow()
  if (mainWindowRef) registerExternalSiteSessions(mainWindowRef)

  try {
    await dbReady
  } catch (error) {
    // 数据库打不开继续跑只会让后续每个操作散点报错——明示并退出（R-07 fail-fast）。
    appendMainLog('fatal', 'startup', '数据库初始化失败', error)
    dialog.showErrorBox(
      '数据库初始化失败',
      `工资数据库无法打开，程序无法继续运行。\n\n${error instanceof Error ? error.message : String(error)}\n\n请检查数据目录是否可写、磁盘是否已满，或从备份恢复后重试。`
    )
    app.quit()
    return
  }
  try {
    const townshipAnnualIncrease = await applyAnnualTownshipYearIncreaseIfNeeded()
    if (townshipAnnualIncrease.applied) {
      console.info(
        `乡镇补贴年度递增已执行：${townshipAnnualIncrease.year}，影响 ${townshipAnnualIncrease.affectedRows} 行`
      )
      for (const warning of townshipAnnualIncrease.warnings) {
        console.warn(`乡镇补贴年度递增提醒：${warning}`)
      }
    }
  } catch (error) {
    console.error('乡镇补贴年度递增检查失败', error)
  }
  // 每日自动备份（保留最近 14 份），失败只记日志不打扰启动
  runDailyAutoBackup().catch((error) => {
    console.error('每日自动备份失败', error)
  })
  // IPC 注册依赖 DB 已就绪（reimbursement 的 runMigrations/runSeed 在注册时同步执行）。
  registerAppIpc()
  registerLicenseIpc()
  registerMailIpc()
  registerFundingReportIpc()
  registerTravelReimbursementIpc()
  initializeReimbursementModule()

  // 同步表分类登记与校验（方案阶段 A）。放在报账迁移之后，确保系统表、工作表业务表、
  // 服务表与报账表都已建好，校验可覆盖全部实际存在的表。任何未登记业务表都属于
  // 发布阻断问题，不能带着“只告警”的未知同步边界继续运行。
  const database = await dbReady
  try {
    const registry = await ensureSyncTableRegistry(database, { strict: true })
    appendMainLog(
      registry.unclassified.length > 0 ? 'warn' : 'info',
      'sync-registry',
      `同步表登记校验完成：同步 ${registry.counts.sync}、本地 ${registry.counts.local}、派生 ${registry.counts.derived}` +
        (registry.unclassified.length > 0 ? `；未登记 ${registry.unclassified.length} 张：${registry.unclassified.join('、')}` : '')
    )
  } catch (error) {
    appendMainLog('fatal', 'sync-registry', '同步表登记校验失败，程序已停止', error)
    dialog.showErrorBox(
      '数据同步登记不完整',
      `发现数据库中有尚未明确同步规则的数据表，程序已停止，避免两台电脑的数据出现遗漏。\n\n${error instanceof Error ? error.message : String(error)}\n\n请升级到修复版本后重试。`
    )
    app.quit()
    return
  }

  try {
    // 同步基础表 + sync_uid 列（全部新增，不改业务行为）。
    const schema = await ensureSyncSchema(database)
    if (schema.addedSyncUidTables.length > 0) {
      appendMainLog(
        'info',
        'sync-schema',
        `已为 ${schema.addedSyncUidTables.length} 张同步表补建 sync_uid 列`
      )
    }
    await initializeUnifiedSyncRuntime(database)
  } catch (error) {
    appendMainLog('error', 'sync-runtime', '同步基础设施初始化失败', error)
    console.error('同步基础设施初始化失败', error)
  }

  // 手机扫码同步是报账(发票)功能，仅在完整版+报账启用时启动；内网执行端不需要、不应占端口（审查 F4）。
  if (!isRunnerFlavor && moduleFeatures.reimbursement) {
    startMobileSyncServer().catch((error) => {
      appendMainLog('warn', 'mobile-sync', '手机扫码同步服务启动失败', error)
      console.error('手机扫码同步服务启动失败', error)
    })
  } else {
    appendMainLog('info', 'mobile-sync', `跳过手机扫码同步服务（flavor=${isRunnerFlavor ? 'runner' : 'full'}, 报账=${moduleFeatures.reimbursement}）`)
  }

  startExcelImportWatcher().catch((error) => {
    console.error('Excel 导入监听启动失败', error)
  })

  // 启动后 5 秒自动检测邮件附件
  setTimeout(() => {
    ;(async () => {
      const licenseStatus = await getCachedLicenseStatus()
      if (!licenseStatus.valid) {
        console.info('邮件自动检测已跳过：授权未通过')
        return
      }
      await startAutoCheck(30)
    })().catch((error) => {
      console.error('邮件自动检测失败', error)
    })
  }, 5000)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  stopMobileSyncServer()
})
