import { app, shell } from 'electron'
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, normalize } from 'node:path'
import {
  buildBusinessRootCandidates,
  buildPayrollInstanceSummary,
  resolvePayrollInstanceId,
  type PayrollInstanceId
} from '../../shared/payrollInstance'
import { decideDataRoot, type DataRootReason } from '../../shared/dataRootDecision'
import { readFileSync } from 'node:fs'

// 目录口径固定：开发版、重装、覆盖安装都使用同一套业务目录。
// 唯一的变数是最前面的盘符——学校机器可能没有 D 盘，见 resolveDataRoot。
export const isDevelopmentDataMode = !app.isPackaged

const payrollInstanceId = resolvePayrollInstanceId({
  env: process.env,
  argv: process.argv,
  execPath: process.execPath,
  appName: app.getName()
})

export type DataRootResolution = {
  root: string
  candidates: string[]
  /** pinned：沿用上次钉住的落点；existing：候选里已有数据目录；created：全新建立；failed：不可用 */
  reason: DataRootReason
  /** 没落在首选（D 盘）上 */
  usedFallback: boolean
  failureMessage?: string
}

function businessRootDataDir(id: PayrollInstanceId, root: string): string {
  return buildPayrollInstanceSummary({
    id,
    isDevelopment: isDevelopmentDataMode,
    env: process.env,
    baseRootOverride: root
  }).dataRoot
}

function canCreateAndWrite(root: string): boolean {
  try {
    mkdirSync(root, { recursive: true })
    const probe = join(root, '.write-probe')
    writeFileSync(probe, '')
    unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

/**
 * 记录实际落点的钉子文件。
 *
 * **必须放在业务盘之外**：下面会把 userData 重定向进业务数据目录，钉子要是也跟着搬，
 * 盘不可用时就读不到了，等于没钉。这里取的是重定向**之前**的默认 userData
 * （%APPDATA%\<应用名>），它和 D 盘、C 盘业务目录都无关。
 */
function dataRootPinFile(id: PayrollInstanceId): string | undefined {
  try {
    return join(app.getPath('userData'), `data-root-${id}.json`)
  } catch {
    return undefined
  }
}

function readPinnedDataRoot(id: PayrollInstanceId): string | undefined {
  const file = dataRootPinFile(id)
  if (!file || !existsSync(file)) return undefined
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { root?: unknown }
    const root = typeof parsed.root === 'string' ? parsed.root.trim() : ''
    return root || undefined
  } catch {
    // 钉子文件坏了就当没钉过，退回原来的两轮判断；不能因为它读不出来就启动不了。
    return undefined
  }
}

function writePinnedDataRoot(id: PayrollInstanceId, root: string): void {
  const file = dataRootPinFile(id)
  if (!file) return
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ root, pinnedAt: new Date().toISOString() }, null, 2), 'utf8')
  } catch {
    // 钉不上不影响本次运行，下次启动会再试一遍。
  }
}

function resolveDataRoot(id: PayrollInstanceId): DataRootResolution {
  let home: string | undefined
  try {
    home = homedir()
  } catch {
    home = undefined
  }
  const candidates = buildBusinessRootCandidates(id, home)
  const decision = decideDataRoot({
    candidates,
    pinnedRoot: readPinnedDataRoot(id),
    hasDataDir: (root) => existsSync(businessRootDataDir(id, root)),
    canCreateAndWrite
  })
  if (decision.shouldPin) writePinnedDataRoot(id, decision.root)
  return {
    root: decision.root,
    candidates: decision.candidates,
    reason: decision.reason,
    usedFallback: decision.usedFallback,
    failureMessage: decision.failureMessage
  }
}

const resolution = resolveDataRoot(payrollInstanceId)

export const payrollInstance = buildPayrollInstanceSummary({
  id: payrollInstanceId,
  isDevelopment: isDevelopmentDataMode,
  env: process.env,
  baseRootOverride: resolution.root
})

if (payrollInstance.userDataRoot && resolution.reason !== 'failed') {
  try {
    mkdirSync(payrollInstance.userDataRoot, { recursive: true })
    app.setPath('userData', payrollInstance.userDataRoot)
  } catch (error) {
    // 数据目录存在但不可写（权限被改、只读介质）也走同一条兜底路径。
    resolution.reason = 'failed'
    resolution.failureMessage =
      `数据目录不可写：${payrollInstance.userDataRoot}（${(error as Error)?.message ?? error}）`
  }
}

export const dataRootResolution: DataRootResolution = resolution
export const appDisplayName = payrollInstance.displayName
export const dataRoot = payrollInstance.dataRoot
export const desktopInstallRoot = payrollInstance.installRoot
export const businessImportRoot = payrollInstance.businessImportRoot
export const importFolder = payrollInstance.importFolder
export const importSucceededFolder = join(importFolder, '已导入')
export const importFailedFolder = join(importFolder, '导入失败')
// 一体化下载先落在这里，完成内容识别后才会分流到正式导入路径。
// 导入监听器只监控 importFolder 根目录（depth: 0），不会抢先读取该子目录。
export const portalDownloadStagingFolder = join(importFolder, '下载待识别')
export const portalDownloadPendingFolder = join(importFolder, '待确认')
// 顶层「工资数据」：只放每月工资报账月结归档（YYYY-MM）。与「数据导入」平级。
export const salaryOutputRoot = payrollInstance.salaryOutputRoot
// 顶层「数据输出」：除工资报账外的一切输出，平铺不建子目录。
export const dataOutputRoot = payrollInstance.dataOutputRoot
// 旧输出位置 gzbzdata\工资数据：只读回退，历史文件不迁移。
export const legacySalaryOutputRoot = payrollInstance.legacySalaryOutputRoot
export const tempRoot = payrollInstance.tempRoot
export const portalPartitionPrefix = payrollInstance.portalPartitionPrefix
export const automationDebugRoot = join(dataRoot, 'debug', 'automation')

// 文件读取类 IPC 的路径白名单：只允许读业务目录树内的文件，
// 防止任意盘符路径经渲染层（或未来被误暴露的通道）外带文件内容。
const businessReadRoots = [
  dataRoot,
  businessImportRoot,
  importFolder,
  salaryOutputRoot,
  dataOutputRoot,
  legacySalaryOutputRoot,
  tempRoot
]

export function assertInsideBusinessRoots(filePath: string, label = '文件'): void {
  const normalized = normalize(filePath || '').toLowerCase()
  const ok = businessReadRoots.some((root) => {
    const prefix = normalize(root).toLowerCase()
    return normalized === prefix || normalized.startsWith(prefix + '\\') || normalized.startsWith(prefix + '/')
  })
  if (!ok) {
    throw new Error(
      `${label}路径不在业务目录内，已拒绝读取：${filePath}。允许的根目录：数据目录、数据导入、工资数据、数据输出、temp`
    )
  }
}

export function getDataPath(...segments: string[]): string {
  return join(dataRoot, ...segments)
}

export function getImportPath(...segments: string[]): string {
  return join(importFolder, ...segments)
}

export function getBusinessImportPath(...segments: string[]): string {
  return join(businessImportRoot, ...segments)
}

export function outputMonthKey(year = new Date().getFullYear(), month = new Date().getMonth() + 1): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

// 「数据输出」根：平铺放置。调用方应只传文件名，不传子目录。
export function getDataOutputPath(...segments: string[]): string {
  return join(dataOutputRoot, ...segments)
}

// 「数据输出」防撞：同名已存在时自动加 (2)/(3)… 序号，绝不覆盖。
export function getUniqueDataOutputPath(fileName: string): string {
  return uniquePath(join(dataOutputRoot, fileName))
}

function uniquePath(fullPath: string): string {
  if (!existsSync(fullPath)) return fullPath
  const dir = dirname(fullPath)
  const ext = extname(fullPath)
  const stem = basename(fullPath, ext)
  let index = 2
  let candidate = join(dir, `${stem}(${index})${ext}`)
  while (existsSync(candidate)) {
    index += 1
    candidate = join(dir, `${stem}(${index})${ext}`)
  }
  return candidate
}

export function getTempPath(...segments: string[]): string {
  return join(tempRoot, ...segments)
}

// 「工资数据」根：每月工资报账归档，保留 YYYY-MM 结构。
export function getSalaryOutputPath(...segments: string[]): string {
  return join(salaryOutputRoot, ...segments)
}

export function getSalaryPeriodOutputPath(
  year: number,
  month: number,
  ...segments: string[]
): string {
  return join(salaryOutputRoot, outputMonthKey(year, month), ...segments)
}

// 按期间读取当月工资数据目录：新根不存在但旧根存在时回退到 legacy（历史文件不迁移）。
export function resolveSalaryPeriodOutputDirForRead(year: number, month: number): string {
  const preferred = getSalaryPeriodOutputPath(year, month)
  if (existsSync(preferred)) return preferred
  const legacy = join(legacySalaryOutputRoot, outputMonthKey(year, month))
  if (existsSync(legacy)) return legacy
  return preferred
}

export function getMonthlyPayrollTempPath(
  year: number,
  month: number,
  ...segments: string[]
): string {
  return join(tempRoot, '工资报账', outputMonthKey(year, month), ...segments)
}

export function ensureBusinessFolders(): void {
  for (const folder of [
    dataRoot,
    desktopInstallRoot,
    businessImportRoot,
    importFolder,
    importSucceededFolder,
    importFailedFolder,
    portalDownloadStagingFolder,
    portalDownloadPendingFolder,
    salaryOutputRoot,
    dataOutputRoot,
    tempRoot,
    automationDebugRoot
  ]) {
    mkdirSync(folder, { recursive: true })
  }
}

export function ensureImportFolderDesktopShortcut(): void {
  ensureBusinessFolders()
  const desktop = app.getPath('desktop')
  mkdirSync(desktop, { recursive: true })
  const importSuffix = payrollInstance.shortcutSuffix
  cleanupLegacyDesktopShortcuts(desktop, importSuffix)
  ensureDesktopShortcut(
    join(desktop, `数据导入${importSuffix}.lnk`),
    businessImportRoot,
    `打开${appDisplayName}数据导入文件夹`
  )
  // 「数据输出」与「数据导入」并排，作为“出”的入口；「工资数据」不加桌面快捷方式。
  ensureDesktopShortcut(
    join(desktop, `数据输出${importSuffix}.lnk`),
    dataOutputRoot,
    `打开${appDisplayName}数据输出文件夹`
  )
}

function cleanupLegacyDesktopShortcuts(desktop: string, suffix: string): void {
  unlinkIfExists(join(desktop, `工资数据${suffix}.lnk`))

  let entries: string[]
  try {
    entries = readdirSync(desktop)
  } catch {
    return
  }

  const duplicatePrefixes = [`数据导入${suffix}`, `工资数据${suffix}`]
  for (const entry of entries) {
    if (!entry.endsWith('.lnk')) continue
    for (const prefix of duplicatePrefixes) {
      if (entry === `${prefix}.lnk`) continue
      if (entry.startsWith(`${prefix} (`) || entry.startsWith(`${prefix} - `)) {
        unlinkIfExists(join(desktop, entry))
      }
    }
  }
}

function unlinkIfExists(filePath: string): void {
  if (!existsSync(filePath)) return
  try {
    unlinkSync(filePath)
  } catch {
    // Desktop shortcuts are convenience links only; a locked shortcut should not block startup.
  }
}

function ensureDesktopShortcut(shortcutPath: string, target: string, description: string): void {
  if (shortcutTargetMatches(shortcutPath, target)) return

  if (existsSync(shortcutPath)) {
    try {
      unlinkSync(shortcutPath)
    } catch {
      return
    }
  }

  shell.writeShortcutLink(shortcutPath, {
    target,
    cwd: dirname(target),
    description
  })
}

function shortcutTargetMatches(shortcutPath: string, target: string): boolean {
  if (!existsSync(shortcutPath)) return false

  try {
    return normalize(shell.readShortcutLink(shortcutPath).target).toLowerCase() === normalize(target).toLowerCase()
  } catch {
    return false
  }
}
