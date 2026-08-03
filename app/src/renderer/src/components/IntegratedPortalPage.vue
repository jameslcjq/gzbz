<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Close,
  Download,
  Link,
  Plus,
  Refresh
} from '@element-plus/icons-vue'
import { buildVoucherMergeScript } from '../reimbursement/modules/integration/scripts/voucherMergeScript'
import { buildVoucherCheckScript } from '../integration/voucherCheckScript'
import { createDefaultVoucherCheckRuleLibrary } from '@shared/voucherCheckRules'
import { createDefaultAutoVoucherGenerateRuleLibrary } from '@shared/autoVoucherGenerateRules'
import {
  buildSalaryExportScript,
  buildSalaryExportFeedbackScript
} from '../integration/salaryExportScript'
import {
  buildFundingReportExportScript,
  buildFundingReportYearSwitchScript,
  type FundingReportExportResult,
  type FundingReportYearSwitchResult
} from '../integration/fundingReportExportScript'
import {
  buildOpenSalaryPlanInputScript,
  buildSalaryPlanInputScript
} from '../integration/salaryPlanInputScript'
import { buildAutoVoucherEntryScript } from '../integration/autoVoucherEntryScript'
import {
  buildBudgetProjectCodeScript,
  type BudgetProjectCodeResult,
  type BudgetProjectCodeTargetUnit
} from '../integration/budgetProjectCodeScript'
import { buildSalaryQuotaMatchScript } from '../integration/salaryQuotaMatchScript'
import { buildSalarySendReviewScript } from '../integration/salarySendReviewScript'
import { buildSalarySystemImportScript } from '../integration/salarySystemImportScript'
// 预算 xls 改成被动模式：用户在内网手动点导出，文件按"人员信息"名字拦截 → 预览确认后入库
import { buildPushInsuranceScript, buildTemplateslistPath } from '../integration/pushInsuranceScript'
import { buildPushVoucherScript } from '../integration/pushVoucherScript'
import { buildAutoVoucherGenerateScript } from '../reimbursement/modules/integration/scripts/autoVoucherGenerateScript'
import { buildPushDirectPayExternalDataScript } from '../reimbursement/modules/integration/scripts/pushDirectPayExternalDataScript'
import {
  buildSyncDirectPaymentExportsScript,
  type SyncDirectPaymentExportsResult
} from '../reimbursement/modules/integration/scripts/syncDirectPaymentExportsScript'
import {
  pendingPushAutomation,
  pendingPushQueue,
  pushInProgress,
  runnerActiveQuotaSummary,
  setSalaryExportBack,
  type DirectPayPushStep,
  type PushQueueAutomation,
  type PushStep,
  type SalaryExportBackResult
} from '../integration/insurancePushQueue'
import { appendPushLogLine, openPushLogFolder } from '../integration/pushLogger'
import { internalToolsEnabled } from '../internalToolsMode'
import { buildPortalDiagnosticsScript } from '../integration/portalDiagnosticsScript'
import {
  buildIntegrationPushPreflightScript,
  type IntegrationPushPreflightResult,
  type IntegrationPushPreflightUnit
} from '../integration/integrationPushPreflightScript'
import {
  buildOpenIntegrationModuleScript,
  type IntegrationModuleNavigationResult,
  type IntegrationModuleTarget
} from '../integration/integrationModuleNavigationScript'
import type {
  BudgetImportResult,
  IntegratedSalaryInitializationResult,
  MonthlyPayrollPushStatus,
  SalaryQuotaMatchLocalSummary,
  UnitSettings
} from '@shared/types'
import type { FundingSourceClassifyResult } from '@shared/fundingReport'
import { isRunnerFlavor } from '@shared/appFlavor'
import {
  EXTERNAL_SITE_DEFS,
  defaultExternalSiteUrls,
  externalSitePartition,
  type ExternalSiteDef,
  type ExternalSiteUrls
} from '@shared/externalSites'
import { PORTAL_HOST } from '@shared/portalHost'
import {
  boundedPortalAutomationDelay,
  decidePortalAutomationRecovery,
  PORTAL_AUTOMATION_RETRY_DELAYS_MS,
  PORTAL_AUTOMATION_SAFETY_DELAY_MS
} from '@shared/portalAutomationInstall'
import {
  businessPortalKeySuffix,
  buildPortalPartition,
  normalizePortalUnitCode,
  reviewPortalKeySuffix,
  type PortalKeySuffix
} from '../integration/portalSession'

const portalUrl = `http://${PORTAL_HOST}/portal/login`
const fundingEducationPortalUrl = 'https://jyjjxx.moe.edu.cn/index/login_toIndex'
const fundingEducationPartition = 'persist:funding-education-report'
const fundingEducationTabPurpose = 'funding-education' as const
const showInternalTools = internalToolsEnabled

// 内网执行端的导入/选任务/推送/月结逻辑已迁至独立的 RunnerCockpit.vue（执行台页）。
// 本页在 runner 下只作门户 webview 宿主 + 推送队列消费方 + 导出回传信号实现。
const directPaymentSyncing = ref(false)
// 半成品·暂时搁置（2026-06）·勿删 —— 直接支付导出（余额表/入账通知书）。
// 入口隐藏，脚本 syncDirectPaymentExportsScript 与服务保留备用。
// 详见 docs/runner-executor-redesign-2026-06.md §1.3 / §5.4
const directPaymentExportEnabled = false

onMounted(() => {
  // 内网执行端：注册"导出工资表并回传"实现，供 RunnerCockpit 通过信号触发（导出需在本页 webview 内执行）。
  if (isRunnerFlavor) setSalaryExportBack(exportSalaryBack)
  // 外部站点导航按钮在完整客户端可见（runner 内网端打不开互联网站点，隐藏）。
  if (!isRunnerFlavor) void loadExternalSiteUrls()
})

onBeforeUnmount(() => {
  if (isRunnerFlavor) setSalaryExportBack(null)
})

type SalaryExportFile = {
  filename: string
  base64: string
  size: number
  agency: string
  saltype: string
  salbatch: string
}
type SalaryExportSkip = { agency: string; saltype: string; salbatch: string; reason: string }
type SalaryExportFail = { agency: string; saltype: string; salbatch: string; reason: string }
type SalaryExportScriptResult =
  | {
      ok: true
      files: SalaryExportFile[]
      skipped: SalaryExportSkip[]
      failed: SalaryExportFail[]
    }
  | { ok: false; error: string }

type SalaryPlanInputOpenResult = {
  ok: boolean
  message?: string
}

type FundingPortalSessionProbeResult = {
  ok: boolean
  href?: string
  title?: string
  reason?: string
  source?: string
  session?: {
    userId?: string
    acctSetName?: string
  }
  newSession?: {
    ok: boolean
    status?: number
    statusCode?: string
    error?: string
  }
  oldSession?: {
    ok: boolean
    status?: number
    statusCode?: string
    error?: string
  }
}

type PortalWebview = HTMLElement & {
  executeJavaScript: (code: string) => Promise<unknown>
  getURL: () => string
  getTitle?: () => string
  getWebContentsId: () => number
  reload: () => void
  loadURL: (url: string) => Promise<void>
  src: string
}

type WebviewNewWindowEvent = {
  url: string
  frameName?: string
  disposition?: string
  preventDefault?: () => void
}

type Tab = {
  id: string
  title: string
  url: string
  loading: boolean
  partition: string
  keySuffix?: PortalKeySuffix
  keyRole?: string
  keySerial?: string
  fixedKey?: boolean
  /** 非持久化分区：关闭标签后，下一次新开不会复用此登录态。 */
  temporaryBudgetKey?: boolean
  purpose?: typeof fundingEducationTabPurpose
  keepTitle?: boolean
}

const businessKeySuffix = businessPortalKeySuffix
const reviewKeySuffix = reviewPortalKeySuffix
const portalPartitionPrefix = window.salaryApi.appInstance.portalPartitionPrefix
const portalUnitCode = ref('')

function portalKeySerial(suffix: PortalKeySuffix): string {
  return portalUnitCode.value ? `${portalUnitCode.value}-${suffix}` : suffix
}

function portalPartition(suffix: PortalKeySuffix): string {
  return buildPortalPartition(portalPartitionPrefix, portalUnitCode.value, suffix)
}

function portalKeyRole(suffix: PortalKeySuffix): string {
  return suffix === businessKeySuffix ? '业务操作' : '审核'
}

function portalKeyTitle(suffix: PortalKeySuffix): string {
  return `${portalKeyRole(suffix)} ${portalKeySerial(suffix)}`
}

const webviewMap = new Map<string, PortalWebview>()
type PortalAutomationScript = { name: string; code: string }
type PortalAutomationInstallState = {
  timer?: number
  firstQueuedAt?: number
  retryAttempt: number
  safetyPassPending: boolean
  running: boolean
  rerun: boolean
  task?: Promise<boolean>
  payloadToken: number
  payload?: { token: number; scripts: PortalAutomationScript[] }
}
const portalAutomationInstallStates = new Map<string, PortalAutomationInstallState>()

function portalAutomationInstallState(tabId: string): PortalAutomationInstallState {
  let state = portalAutomationInstallStates.get(tabId)
  if (!state) {
    state = { retryAttempt: 0, safetyPassPending: false, running: false, rerun: false, payloadToken: 0 }
    portalAutomationInstallStates.set(tabId, state)
  }
  return state
}

function clearPortalAutomationInstallState(tabId: string): void {
  const state = portalAutomationInstallStates.get(tabId)
  if (state?.timer !== undefined) window.clearTimeout(state.timer)
  portalAutomationInstallStates.delete(tabId)
}

function bindWebview(id: string) {
  return (el: unknown): void => {
    if (el) webviewMap.set(id, el as PortalWebview)
    else webviewMap.delete(id)
  }
}

let tabSeq = 0
function nextTabId(): string {
  tabSeq += 1
  return `tab-${Date.now().toString(36)}-${tabSeq}`
}

function buildPortalKeyTab(suffix: PortalKeySuffix): Tab {
  return {
    id: nextTabId(),
    title: portalKeyTitle(suffix),
    url: portalUrl,
    loading: true,
    partition: portalPartition(suffix),
    keySuffix: suffix,
    keyRole: portalKeyRole(suffix),
    keySerial: portalKeySerial(suffix),
    fixedKey: true
  }
}

function buildPortalKeyTabs(activeSuffix: PortalKeySuffix = businessKeySuffix): Tab[] {
  const suffixes: PortalKeySuffix[] =
    activeSuffix === reviewKeySuffix ? [businessKeySuffix, reviewKeySuffix] : [businessKeySuffix]
  return suffixes.map((suffix) => buildPortalKeyTab(suffix))
}

const tabs = ref<Tab[]>(buildPortalKeyTabs())
const activeTabId = ref<string>(tabs.value[0].id)
const salaryExporting = ref(false)
const reportExporting = ref(false)
// 预算 xls 改成被动模式：不再有 toolbar 按钮、不模拟点击、不自动跳转。
// 用户在内网手动点系统的导出按钮 → main 进程 will-download 按文件名 "人员信息"
// 判定为预算文件 → 落入 预算导出/ 子目录 → 立即调 budgetExcelImport 入库。

const activeTab = computed<Tab | undefined>(() =>
  tabs.value.find((t) => t.id === activeTabId.value)
)
function activeWebview(): PortalWebview | undefined {
  return webviewMap.get(activeTabId.value)
}

function isBusinessPartition(partition?: string): boolean {
  return partition === portalPartition(businessKeySuffix)
}

function isBusinessAutomationTab(tab: Tab | undefined, liveUrl?: string): boolean {
  if (!tab) return false
  if (tab.purpose === fundingEducationTabPurpose) return false
  if (!isBusinessPartition(tab.partition)) return false
  if (tab.fixedKey && tab.keySuffix === businessKeySuffix) return true
  if (tab.temporaryBudgetKey) return false
  // 2026-07-21 门户升级（江苏财政统一门户 apaas 壳）后，点应用卡片会 window.open 弹出业务首页
  // businessHome_JS.html，弹窗被主进程转成无 fixedKey 的普通页签，工资/凭证/用款计划等业务页
  // 全部住在这些弹窗页签的 iframe 里。同业务分区且仍在门户站点内的页签必须一并注入，
  // 否则所有注入按钮都到不了业务页面。
  const url = liveUrl || tab.url || ''
  try {
    return new URL(url).host === PORTAL_HOST
  } catch {
    return false
  }
}

function findPortalKeyTabId(suffix: PortalKeySuffix): string | null {
  return tabs.value.find((tab) => tab.keySuffix === suffix)?.id || null
}

function openPortalKeyTab(suffix: PortalKeySuffix, makeActive = true): string {
  const existing = findPortalKeyTabId(suffix)
  if (existing) {
    if (makeActive) activeTabId.value = existing
    return existing
  }
  const tab = buildPortalKeyTab(suffix)
  tabs.value.push(tab)
  if (makeActive) activeTabId.value = tab.id
  return tab.id
}

async function ensurePortalKeyWebview(
  suffix: PortalKeySuffix,
  maxWait = 30000
): Promise<PortalWebview | undefined> {
  let tabId = findPortalKeyTabId(suffix)
  if (!tabId) {
    tabId = openPortalKeyTab(suffix, true)
  }
  if (!tabId) return undefined
  activateTab(tabId)
  return waitForWebview(tabId, maxWait)
}

async function ensureBusinessWebview(maxWait = 30000): Promise<PortalWebview | undefined> {
  return ensurePortalKeyWebview(businessKeySuffix, maxWait)
}

async function preferredBusinessWebview(maxWait = 30000): Promise<PortalWebview | undefined> {
  // 自动化永远回到固定的 0101 业务操作页，不能随当前激活标签运行。
  // 普通新页和临时预算 Key 页即使同域名，也绝不作为自动化目标。
  return ensureBusinessWebview(maxWait)
}

async function waitForWebview(tabId: string, maxWait = 30000): Promise<PortalWebview | undefined> {
  const deadline = Date.now() + maxWait
  while (Date.now() < deadline) {
    const wv = webviewMap.get(tabId)
    if (wv) {
      try {
        wv.getWebContentsId()
        return wv
      } catch {}
    }
    await new Promise((resolve) => window.setTimeout(resolve, 250))
  }
  return webviewMap.get(tabId)
}

async function waitForActiveWebview(maxWait = 15000): Promise<PortalWebview | undefined> {
  const deadline = Date.now() + maxWait
  while (Date.now() < deadline) {
    const wv = activeWebview()
    if (wv) {
      try {
        wv.getWebContentsId()
        return wv
      } catch {}
    }
    await new Promise((resolve) => window.setTimeout(resolve, 250))
  }
  return activeWebview()
}

function findTabById(id: string): Tab | undefined {
  return tabs.value.find((t) => t.id === id)
}

function findTabByWebContentsId(webContentsId: number): Tab | undefined {
  for (const [id, wv] of webviewMap.entries()) {
    try {
      if (wv.getWebContentsId() === webContentsId) return findTabById(id)
    } catch {}
  }
  return undefined
}

function activateTab(id: string): void {
  if (!findTabById(id)) return
  activeTabId.value = id
  schedulePortalAutomationInstall(id, 250)
}

function openNewTab(
  url: string,
  makeActive = true,
  options: {
    partition?: string
    title?: string
    fixedKey?: boolean
    temporaryBudgetKey?: boolean
    purpose?: Tab['purpose']
    keepTitle?: boolean
  } = {}
): string {
  const id = nextTabId()
  tabs.value.push({
    id,
    title: options.title || '新页签',
    url,
    loading: true,
    partition: options.partition || activeTab.value?.partition || portalPartition('0101'),
    fixedKey: options.fixedKey,
    temporaryBudgetKey: options.temporaryBudgetKey,
    purpose: options.purpose,
    keepTitle: options.keepTitle
  })
  if (makeActive) activeTabId.value = id
  return id
}

function findFundingEducationTabId(): string | null {
  return tabs.value.find((tab) => tab.purpose === fundingEducationTabPurpose)?.id || null
}

// 教育经费站点走「用户手动导出 + 主进程拦截入库」：用户在基表页面点站点自带的「导出Excel」，
// will-download 按域名/接口特征拦下、校验内容后静默存入经费年报源目录（见 main.ts）。
// 不再注入自动下载按钮——仿造导出请求要从页面抓单位/地区代码，抓错字段会导出乱码空模板，不稳定。
function showFundingEducationGuide(): void {
  ElMessage({
    type: 'info',
    duration: 12000,
    showClose: true,
    message: '登录后进入「基表录入与查询」，切换到上一年度，点击「导出Excel」按钮'
  })
}

function openFundingEducationTab(): void {
  showFundingEducationGuide()
  const existing = findFundingEducationTabId()
  if (existing) {
    activateTab(existing)
    const tab = findTabById(existing)
    const wv = webviewMap.get(existing)
    if (tab && !/jyjjxx\.moe\.edu\.cn/i.test(tab.url)) {
      tab.url = fundingEducationPortalUrl
      void wv?.loadURL(fundingEducationPortalUrl).catch(() => {})
    }
    return
  }

  openNewTab(fundingEducationPortalUrl, true, {
    partition: fundingEducationPartition,
    title: '经费年报',
    purpose: fundingEducationTabPurpose,
    keepTitle: true
  })
}

// 外部政务站点（人社/公积金）：各自独立 persist 分区，重复点击复用已有页签。
// 站点内手动导出的 Excel 由主进程 will-download 拦截，落「数据导入\下载待识别」。
const externalSiteDefs = EXTERNAL_SITE_DEFS
const externalSiteUrls = ref<ExternalSiteUrls>(defaultExternalSiteUrls())

function findExternalSiteTabId(def: ExternalSiteDef): string | null {
  const partition = externalSitePartition(def.key)
  return tabs.value.find((tab) => tab.partition === partition)?.id || null
}

function openExternalSiteTab(def: ExternalSiteDef): void {
  const existing = findExternalSiteTabId(def)
  if (existing) {
    activateTab(existing)
    return
  }
  const url = externalSiteUrls.value[def.key] || def.defaultUrl
  openNewTab(url, true, {
    partition: externalSitePartition(def.key),
    title: def.name,
    keepTitle: true
  })
}

async function loadExternalSiteUrls(): Promise<void> {
  try {
    externalSiteUrls.value = await window.salaryApi.getExternalSiteUrls()
  } catch (error) {
    console.warn('读取外部站点网址失败，使用默认网址', error)
  }
}

function resetToPortalKeyTabs(activeSuffix: PortalKeySuffix = '0101'): void {
  webviewMap.clear()
  tabs.value = buildPortalKeyTabs(activeSuffix)
  const active = tabs.value.find((tab) => tab.keySuffix === activeSuffix) || tabs.value[0]
  activeTabId.value = active.id
}

function closeTab(id: string): void {
  const idx = tabs.value.findIndex((t) => t.id === id)
  if (idx < 0) return
  if (tabs.value[idx].fixedKey) return
  clearPortalAutomationInstallState(id)
  webviewMap.delete(id)
  for (const target of ['budget', 'accounting'] as const) {
    if (pushTabIds[target] === id) delete pushTabIds[target]
  }
  if (tabs.value.length === 1) {
    // 不能没有标签，回到默认 0101 业务操作登录页。
    resetToPortalKeyTabs()
    return
  }
  tabs.value.splice(idx, 1)
  if (activeTabId.value === id) {
    const fallback = tabs.value[Math.max(0, idx - 1)] || tabs.value[0]
    activeTabId.value = fallback.id
  }
}

function temporaryBudgetPartition(tabId: string): string {
  const unit = portalUnitCode.value || 'unit'
  // 不使用 persist: 前缀。每次都生成新名称，因此 Cookie、localStorage、IndexedDB、Token
  // 与任何既有页签完全隔离；关闭后也不会被下次新开的预算页复用。
  return `budget-key-${unit}-${tabId}`
}

function openTemporaryBudgetKeyTab(): void {
  const id = nextTabId()
  tabs.value.push({
    id,
    title: '预算 Key（临时）',
    url: portalUrl,
    loading: true,
    partition: temporaryBudgetPartition(id),
    temporaryBudgetKey: true,
    keepTitle: true
  })
  activeTabId.value = id
  ElMessage.info('已新开独立预算页，请使用预算 Key 登录；关闭该页后，下次打开需要重新登录')
}

async function loadPortalUnitSettings(): Promise<void> {
  let settings: UnitSettings | null = null
  try {
    settings = await window.salaryApi.getUnitSettings()
  } catch (error) {
    console.warn('读取单位设置失败，继续使用通用 Key 标签', error)
  }
  const nextCode = normalizePortalUnitCode(settings?.unitImportCode)
  if (!nextCode || nextCode === portalUnitCode.value) {
    refreshFixedKeyTabTitles()
    return
  }

  const activeSuffix = activeTab.value?.keySuffix || '0101'
  const onlyFixedKeyTabs = tabs.value.every((tab) => tab.fixedKey)
  portalUnitCode.value = nextCode
  if (onlyFixedKeyTabs) {
    resetToPortalKeyTabs(activeSuffix)
  } else {
    refreshFixedKeyTabTitles()
  }
}

function refreshFixedKeyTabTitles(): void {
  for (const tab of tabs.value) {
    if (!tab.fixedKey || !tab.keySuffix) continue
    tab.keySerial = portalKeySerial(tab.keySuffix)
    tab.keyRole = portalKeyRole(tab.keySuffix)
    tab.title = portalKeyTitle(tab.keySuffix)
    tab.partition = portalPartition(tab.keySuffix)
  }
}

// ---------------------------------------------------------------------------
// webview 事件
// ---------------------------------------------------------------------------
// 注：webview 标签的 @new-window 在带 allowpopups 时只是通知用，无法真正阻止默认弹窗。
// 我们改在主进程 setWindowOpenHandler 拦截、通过 IPC 推给宿主开新标签 —— 见 onMounted。

// 兼容：万一某些版本/路径还是触发了 @new-window，也把它接住
function onNewWindow(tabId: string, event: WebviewNewWindowEvent): void {
  event.preventDefault?.()
  let sourceWebContentsId: number | null = null
  try {
    sourceWebContentsId = webviewMap.get(tabId)?.getWebContentsId() ?? null
  } catch {}
  if (routeAutoEntryMenuPopup(sourceWebContentsId, event.url, tabId)) return
  if (shouldSuppressPopupTab()) {
    if (event.url && event.url !== 'about:blank') {
      logPush(currentPushRunId, 'info', '准备', `已拦截推送中弹出的新窗口（避免开一堆标签）：${String(event.url).slice(0, 100)}`)
    }
    return
  }
  if (event.url && event.url !== 'about:blank') {
    openNewTab(event.url, true, { partition: findTabById(tabId)?.partition })
  }
}

// 主进程通过 IPC 通知"webview 内有弹窗请求"
let stopOpenTabListener: (() => void) | null = null
let stopDownloadDoneListener: (() => void) | null = null
let stopRecorderDevTools: (() => void) | null = null
// 保险/凭证推送队列：MonthlyPayrollPage 把多步任务塞进 pendingPushQueue。
// 这里按目标模块复用专用 webview 页签，避免工资报账/历史报表当前页影响推送定位。
const processingPushQueue = ref(false)
const pushTabIds: Partial<Record<IntegrationModuleTarget, string>> = {}

// ---------------------------------------------------------------------------
// 推送过程日志：把"切模块 / 等页面 / 上传 / 回写状态"每一步显式记录下来，
// 让"点了推送没跳转"从黑盒变成可定位。注意：这里只做可观察性，不改导航逻辑。
// ---------------------------------------------------------------------------
type PushLogLevel = 'info' | 'ok' | 'warn' | 'err'
type PushLogEntry = {
  id: number
  runId: number
  ts: number
  level: PushLogLevel
  phase: string
  target?: string
  message: string
}
const pushRunLog = ref<PushLogEntry[]>([])
const pushPanelOpen = ref(false)
// 推送进度（面板顶部进度条用）：让用户点完按钮一跳过来就能看到"已经开始、第几步"
const pushTotalSteps = ref(0)
const pushCompletedSteps = ref(0)
const pushCurrentLabel = ref('')
const pushProgressPct = computed(() =>
  pushTotalSteps.value > 0
    ? Math.min(100, Math.round((pushCompletedSteps.value / pushTotalSteps.value) * 100))
    : 0
)
let pushRunSeq = 0
let pushLogSeq = 0
let currentPushRunId = 0
// 实时 console 流已为某个阶段落过脚本日志时，该阶段结束时就不再重复 dump trace
const liveTraceKeys = new Set<string>()
// 推送期间（及结束后短暂宽限）抑制"弹窗转新标签"：自动化点门户菜单会被当成新窗口弹出，
// 而推送本身用页内 iframe 完成、并不需要这些弹窗，否则会开出一堆无用标签页。
let suppressPopupsUntil = 0
let autoEntryMenuPopupRoute:
  | {
      sourceWebContentsId: number
      wv: PortalWebview
      runId: number
      until: number
      routedCount: number
      lastUrl: string
      lastRouteAt: number
    }
  | null = null

function shouldSuppressPopupTab(): boolean {
  return pushInProgress.value || Date.now() < suppressPopupsUntil
}

function isBudgetFrameworkPopupUrl(url: string): boolean {
  return /\/framework-web2\/businessHome_JS\/businessHome_JS\.html(?:[?#].*)?$/i.test(url)
}

function isDirectPayExternalDataUrl(url: string): boolean {
  const value = String(url || '')
  if (!/\/pay-voucher-web\/record\/templateslist\.html/i.test(value)) return false
  return (
    value.includes('1a4a2a50831b467088f25dbbf13d5453') ||
    /[?&]viewCode=zfm621198001(?:&|$)/i.test(value) ||
    /[?&]myMenuId=2020120616061(?:&|$)/i.test(value) ||
    /[?&]myMenuid=2020120616061(?:&|$)/i.test(value)
  )
}

function autoEntryRouteTargetName(url: string | undefined): string {
  if (!url || url === 'about:blank') return ''
  if (isBudgetFrameworkPopupUrl(url)) return '预算执行模块弹窗'
  if (isDirectPayExternalDataUrl(url)) return '直接支付外部数据页面'
  return ''
}

function armAutoEntryMenuPopupRoute(
  wv: PortalWebview,
  runId: number,
  durationMs = 180000
): () => void {
  const sourceWebContentsId = wv.getWebContentsId()
  const state = {
    sourceWebContentsId,
    wv,
    runId,
    until: Date.now() + durationMs,
    routedCount: 0,
    lastUrl: '',
    lastRouteAt: 0
  }
  autoEntryMenuPopupRoute = state
  return () => {
    if (autoEntryMenuPopupRoute === state) autoEntryMenuPopupRoute = null
  }
}

function routeAutoEntryMenuPopup(
  sourceWebContentsId: number | null | undefined,
  url: string | undefined,
  sourceTabId?: string
): boolean {
  const state = autoEntryMenuPopupRoute
  if (!state) return false
  if (Date.now() > state.until) {
    autoEntryMenuPopupRoute = null
    return false
  }
  const routeUrl = String(url || '')
  const targetName = autoEntryRouteTargetName(routeUrl)
  if (!targetName) return false
  if (sourceWebContentsId !== state.sourceWebContentsId) return false

  const now = Date.now()
  const isDuplicate = state.lastUrl === routeUrl && now - state.lastRouteAt < 12000
  if (!isDuplicate) {
    state.routedCount += 1
    state.lastUrl = routeUrl
    state.lastRouteAt = now
    const tab = sourceTabId ? findTabById(sourceTabId) : findTabByWebContentsId(sourceWebContentsId)
    if (tab) {
      tab.url = routeUrl
      tab.loading = true
      tab.title = targetName === '直接支付外部数据页面' ? '直接支付外部数据' : moduleTabTitle('budget')
    }
    logPush(state.runId, 'info', '自动录入准备', `已接管${targetName}，转入当前推送页：${routeUrl.slice(0, 100)}`)
    void state.wv.loadURL(routeUrl).catch((error) => {
      const message = error instanceof Error ? error.message : String(error)
      if (/ERR_ABORTED/i.test(message)) {
        logPush(state.runId, 'info', '自动录入准备', `${targetName}正在切换中，继续等待页面就绪`)
      } else {
        logPush(state.runId, 'warn', '自动录入准备', `接管${targetName}失败：${message}`)
      }
    })
  }
  return true
}

function logPush(
  runId: number,
  level: PushLogLevel,
  phase: string,
  message: string,
  target?: string
): void {
  pushLogSeq += 1
  pushRunLog.value.push({ id: pushLogSeq, runId, ts: Date.now(), level, phase, target, message })
  // 只保留最近 200 条，避免长时间运行后越积越多
  if (pushRunLog.value.length > 200) {
    pushRunLog.value.splice(0, pushRunLog.value.length - 200)
  }
  // 出问题或新一轮开始时自动展开，其余 info 不打扰已收起面板的用户
  if (level === 'err' || level === 'warn' || phase === '准备') pushPanelOpen.value = true
  const tag = `[push#${runId}][${phase}]${target ? '[' + target + ']' : ''}`
  if (level === 'err') console.error(tag, message)
  else if (level === 'warn') console.warn(tag, message)
  else console.log(tag, message)
  // 落盘到持久日志文件（全程留痕，供内网排查）
  appendPushLogLine(`#${runId} [${phase}]${target ? '[' + target + ']' : ''} ${level.toUpperCase()} ${message}`)
}

// 把推送脚本（保险/凭证/工资）内部的导航/上传 trace 也写进面板和日志文件，
// 这样"卡在哪一步菜单/哪一次上传"都能在文件里看到。
function logStepTrace(runId: number, kindLabel: string, trace: unknown, traceText?: unknown): void {
  // 兼容两种回传：数组 trace 或字符串 traceText（字符串通道对 executeJavaScript 序列化最稳）
  let lines: string[] = []
  if (Array.isArray(trace)) lines = trace.map((x) => String(x ?? ''))
  else if (typeof traceText === 'string') lines = traceText.split('\n')
  let any = false
  for (const raw of lines) {
    const line = raw.trim()
    if (line) {
      logPush(runId, 'info', '脚本', `${kindLabel}｜${line}`)
      any = true
    }
  }
  // 脚本应有 trace 却一条没取到 → 留线索（便于发现"返回值里 trace 丢了"这类问题）
  if (!any && trace === undefined && traceText === undefined) {
    logPush(runId, 'warn', '脚本', `${kindLabel}｜未取到脚本内部 trace（返回值缺少 trace 字段）`)
  }
}

// 实时流（onConsoleMessage）已覆盖本轮脚本日志时跳过结束 dump，避免重复；否则用返回值兜底
function maybeLogStepTrace(runId: number, kindLabel: string, trace: unknown, traceText?: unknown): void {
  if (liveTraceKeys.has(`${runId}:${kindLabel}`)) return
  logStepTrace(runId, kindLabel, trace, traceText)
}

async function revealPushLogFolder(): Promise<void> {
  try {
    await openPushLogFolder()
  } catch (error) {
    ElMessage.error(`打开日志文件夹失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

function clearPushLog(): void {
  pushRunLog.value = []
}

function pushLogTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
}

async function copyPushLog(): Promise<void> {
  const text = pushRunLog.value
    .map(
      (e) =>
        `#${e.runId} ${pushLogTime(e.ts)} [${e.phase}]${e.target ? '[' + e.target + ']' : ''} ${e.level.toUpperCase()} ${e.message}`
    )
    .join('\n')
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('推送调试信息已复制到剪贴板')
  } catch (error) {
    console.warn('复制推送日志失败', error)
    ElMessage.warning('复制失败，请手动选择面板内容复制')
  }
}

function moduleDisplayName(target: IntegrationModuleTarget): string {
  return target === 'accounting' ? '中科单位核算' : '预算执行'
}

function describeWebviewState(
  wv: PortalWebview
): { url: string; title: string; looksLikeLogin: boolean; looksLikeError: boolean } {
  let url = ''
  let title = ''
  try {
    url = wv.getURL()
  } catch {}
  try {
    title = typeof wv.getTitle === 'function' ? wv.getTitle() : ''
  } catch {}
  const looksLikeError = /^chrome-error:|^about:blank$/i.test(url)
  const looksLikeLogin = /\/login|\/sso|passport|signin/i.test(url)
  return { url, title, looksLikeLogin, looksLikeError }
}

function stepKindLabel(step: PushStep): string {
  if (step.kind === 'insurance') return '保险'
  if (step.kind === 'voucher') return '凭证'
  if (step.kind === 'direct-pay') return '报账'
  return step.mode === 'backpay' ? '补发工资' : '工资'
}

function stepDetail(step: PushStep): string {
  if (step.kind === 'insurance') return `${step.records.length} 条`
  if (step.kind === 'direct-pay') return `${step.recordCount || step.records.length} 条`
  return step.fileName
}

// 单步注入脚本的最长执行时间。超时即判失败并抛出，确保 processingPushQueue 能在 finally 里复位，
// 避免页面跳转导致 executeJavaScript 永不 resolve 而把整条推送队列（含后续保险/工资）永久卡死。
const PUSH_SCRIPT_TIMEOUT_MS = 180000
const DIRECT_PAYMENT_SYNC_TIMEOUT_MS = 120000

// 切模块（buildOpenIntegrationModuleScript）同样可能因页面跳转而卡住 executeJavaScript（曾导致保险推送整条队列冻结、后续无任何日志）。
// 给它单独一个较短超时；超时则记一条并继续交给页面脚本自己导航，绝不拖垮队列。
const MODULE_TARGET_TIMEOUT_MS = 90000

// 单步失败后自动重试前的等待，给页面/iframe 一点"焐热"时间，把"第一遍常失败、第二遍就行"的冷启动自动化掉。
// 最多尝试 3 次（即首次 + 自动重试 2 次）。
const RETRY_DELAY_MS = 5000
const MAX_STEP_ATTEMPTS = 3

// 临时跳过推送后的自动录入。原调用保留在 runFullAutomationAfterPush 里，稳定后再恢复。
const SKIP_AUTO_ENTRY_AFTER_PUSH = true

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([p, timeout]).finally(() => {
    if (timer !== undefined) window.clearTimeout(timer)
  })
}

function escapeDiagnosticHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildFundingReportDiagnostic(
  result: Pick<FundingReportExportResult, 'error' | 'logs'> | null | undefined,
  wv?: PortalWebview
): string {
  let webContentsId = ''
  const webviewState = wv ? describeWebviewState(wv) : null
  try {
    webContentsId = wv ? String(wv.getWebContentsId()) : ''
  } catch {
    webContentsId = '(读取失败)'
  }
  const tab = activeTab.value
  const lines = [
    '导出报表诊断日志',
    '',
    '宿主页面：',
    `- 当前页签：${tab?.title || '(无)'}`,
    `- 页签 URL：${tab?.url || '(无)'}`,
    `- 页签分区：${tab?.partition || '(无)'}`,
    `- WebView URL：${webviewState?.url || '(无)'}`,
    `- WebView 标题：${webviewState?.title || '(无)'}`,
    `- webContentsId：${webContentsId || '(无)'}`,
    '',
    `错误：${result?.error || '未知错误'}`,
    '',
    '脚本日志：'
  ]
  const logs = result?.logs ?? []
  if (!logs.length) {
    lines.push('(没有收到脚本日志，可能脚本未开始执行或 webview 上下文已销毁)')
  } else {
    logs.forEach((entry, index) => {
      lines.push(`${String(index + 1).padStart(2, '0')}. [${entry.type || 'log'}] ${entry.message}`)
    })
  }
  const text = lines.join('\n')
  return text.length > 20000 ? text.slice(0, 20000) + '\n\n...(日志过长，已截断)' : text
}

async function showFundingReportFailureDiagnostic(
  result: Pick<FundingReportExportResult, 'error' | 'logs'> | null | undefined,
  wv?: PortalWebview
): Promise<void> {
  const diagnostic = buildFundingReportDiagnostic(result, wv)
  console.warn('[funding-report-export] diagnostic\n' + diagnostic)
  await ElMessageBox.alert(
    `<pre style="white-space:pre-wrap;max-height:62vh;overflow:auto;margin:0;font-size:12px;line-height:1.45;font-family:Consolas, 'Microsoft YaHei', monospace;">${escapeDiagnosticHtml(diagnostic)}</pre>`,
    '导出报表诊断日志',
    {
      dangerouslyUseHTMLString: true,
      confirmButtonText: '关闭'
    }
  ).catch(() => {})
}

async function ensureFundingReportPortalYear(
  wv: PortalWebview,
  targetYear: number
): Promise<FundingReportYearSwitchResult> {
  let last: FundingReportYearSwitchResult | null = null
  let logs: NonNullable<FundingReportYearSwitchResult['logs']> = []
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = (await withTimeout(
        wv.executeJavaScript(buildFundingReportYearSwitchScript({ year: targetYear })),
        20000,
        `切换门户年度到 ${targetYear} 年超时`
      )) as FundingReportYearSwitchResult
      logs = [
        ...logs,
        { message: `年度切换检查第 ${attempt} 次`, type: 'log' },
        ...(result.logs ?? [])
      ]
      last = {
        ...result,
        logs
      }
      if (result.ok) return last
      if (result.reloadRequired || result.switched) {
        await sleep(2500)
        await waitForWebviewReady(wv, 45000)
        await sleep(1500)
        continue
      }
      return last
    } catch (error) {
      logs = [
        ...logs,
        {
          message: `年度切换第 ${attempt} 次执行异常：${error instanceof Error ? error.message : String(error)}`,
          type: 'warn'
        }
      ]
      last = {
        ok: false,
        targetYear,
        switched: true,
        reloadRequired: true,
        error: error instanceof Error ? error.message : String(error),
        logs
      }
      await sleep(2500)
      await waitForWebviewReady(wv, 45000)
      await sleep(1500)
    }
  }
  return (
    last ?? {
      ok: false,
      targetYear,
      error: `未能确认门户年度已切换到 ${targetYear} 年`,
      logs: []
    }
  )
}

function buildFundingPortalSessionProbeScript(): string {
  return `;(async function () {
    var href = String(location.href || '');
    var title = String(document.title || '');
    var loginLike = /\\/login|\\/sso|passport|signin/i.test(href) || !!document.querySelector('input[type="password"]');
    if (/^chrome-error:/i.test(href) || /^about:blank$/i.test(href)) {
      return { ok: false, reason: 'error-page', href: href, title: title };
    }
    if (loginLike) {
      return { ok: false, reason: 'login-page', href: href, title: title };
    }
    async function readSession(base) {
      try {
        var resp = await fetch(base + '/userSession/user?time=' + Date.now(), { credentials: 'include' });
        var text = await resp.text();
        var json = null;
        try { json = JSON.parse(text); } catch (e) {}
        var data = json && String(json.status_code) === '0000' ? json.data : null;
        return {
          ok: !!(data && data.userId),
          status: resp.status,
          statusCode: json && json.status_code ? String(json.status_code) : '',
          userId: data && data.userId ? String(data.userId) : '',
          acctSetName: data && data.acctSetName ? String(data.acctSetName) : ''
        };
      } catch (e) {
        return { ok: false, error: e && e.message ? String(e.message) : String(e) };
      }
    }
    var newSession = await readSession('/new-framework-engin2');
    if (newSession.ok) return { ok: true, href: href, title: title, source: 'new', session: newSession };
    var oldSession = await readSession('/framework-engin2');
    if (oldSession.ok) return { ok: true, href: href, title: title, source: 'old', session: oldSession };
    return {
      ok: false,
      reason: 'no-session',
      href: href,
      title: title,
      newSession: newSession,
      oldSession: oldSession
    };
  })()`
}

async function showFundingPortalLoginPrompt(
  title: string,
  detailLines: string[]
): Promise<void> {
  await ElMessageBox.alert(
    detailLines.filter(Boolean).join('\n'),
    title,
    { type: 'warning', confirmButtonText: '知道了' }
  ).catch(() => {})
}

async function ensureFundingPortalReadyForExport(wv: PortalWebview): Promise<boolean> {
  const state = describeWebviewState(wv)
  if (state.looksLikeError) {
    await showFundingPortalLoginPrompt('一体化系统未就绪', [
      '当前一体化页面未正常打开，不能从一体化载入经费年报数据。',
      '请先确认内网一体化地址可以访问，并在“一体化系统”页签完成登录后再重试。',
      `当前 WebView：${state.url || '(未知)'}`
    ])
    return false
  }
  if (state.looksLikeLogin) {
    await showFundingPortalLoginPrompt('请先登录一体化系统', [
      '当前页面疑似一体化登录页，尚未读取到业务会话。',
      '请先登录一体化系统，进入 0101 业务操作页面后再点“从一体化载入”。',
      `当前 WebView：${state.url || '(未知)'}`
    ])
    return false
  }

  try {
    const probe = (await withTimeout(
      wv.executeJavaScript(buildFundingPortalSessionProbeScript()),
      12000,
      '读取一体化登录会话超时'
    )) as FundingPortalSessionProbeResult
    if (probe?.ok) return true

    const sessionErrors = [
      probe?.newSession?.error ? `new：${probe.newSession.error}` : '',
      probe?.oldSession?.error ? `old：${probe.oldSession.error}` : ''
    ].filter(Boolean)
    await showFundingPortalLoginPrompt('请先登录一体化系统', [
      probe?.reason === 'error-page'
        ? '当前一体化页面停在错误页，不能从一体化载入经费年报数据。'
        : '未读取到有效的一体化登录会话，不能从一体化载入经费年报数据。',
      '请先打开“一体化系统”页签，确认内网地址可访问并完成登录后再重试。',
      `当前页面：${probe?.href || state.url || '(未知)'}`,
      sessionErrors.length ? `会话探测：${sessionErrors.join('；')}` : ''
    ])
    return false
  } catch (error) {
    await showFundingPortalLoginPrompt('请先登录一体化系统', [
      `读取一体化登录会话失败：${error instanceof Error ? error.message : String(error)}`,
      '请先打开“一体化系统”页签，确认内网地址可访问并完成登录后再重试。',
      `当前 WebView：${state.url || '(未知)'}`
    ])
    return false
  }
}

// 轮询一句无害脚本，直到 webview 真正挂载且 dom-ready，注入才不会报
// "The WebView must be attached to the DOM and the dom-ready event emitted..."。
// 页面跳转/重定向期间 executeJavaScript 会抛错或卡住，这里逐次重试直到就绪或超时。
async function waitForWebviewReady(wv: PortalWebview, timeoutMs = 60000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      await withTimeout(wv.executeJavaScript('1'), 3000, 'probe')
      return true
    } catch {
      await sleep(800)
    }
  }
  return false
}

async function execStepScript(
  wv: PortalWebview,
  code: string,
  label: string,
  timeoutMs = PUSH_SCRIPT_TIMEOUT_MS
): Promise<unknown> {
  // 先确保页面就绪，避免在页面跳转/重载途中注入而直接失败
  if (!(await waitForWebviewReady(wv, 60000))) {
    throw new Error(`${label}：一体化页面未就绪（webview 仍在加载/跳转），已停止本步`)
  }
  return withTimeout(
    wv.executeJavaScript(code),
    timeoutMs,
    `${label}脚本执行超时（${Math.round(timeoutMs / 1000)}s，可能页面发生跳转导致上下文丢失），已停止本步`
  )
}

async function markDirectPaymentPushResult(
  step: DirectPayPushStep,
  success: boolean,
  message: string,
  result: unknown
): Promise<void> {
  try {
    const res = await window.api.reimbursement.markBatchImportPushResult({
      batchNo: step.batchNo,
      success,
      message,
      result
    })
    if (!res.success) {
      logPush(
        currentPushRunId,
        'warn',
        '状态回写',
        `报账批次 ${step.batchNo} 推送状态回写失败：${res.error || '未知错误'}`
      )
    }
    // 内网执行端：同时回写收件表状态（外网无该行则静默无影响）。审查 F9。
    await window.api.reimbursement.markPushInboxResult({ batchNo: step.batchNo, success }).catch(() => undefined)
  } catch (error) {
    logPush(
      currentPushRunId,
      'warn',
      '状态回写',
      `报账批次 ${step.batchNo} 推送状态回写异常：${error instanceof Error ? error.message : String(error)}`
    )
  }
}

async function runOneStep(
  wv: PortalWebview,
  step: PushStep,
  runId = currentPushRunId
): Promise<void> {
  if (step.kind === 'insurance') {
    ElMessage.info(`【保险】开始：${step.label}（${step.records.length} 条）`)
    const r = (await execStepScript(wv, buildPushInsuranceScript(step.records), '保险')) as {
      ok: boolean
      reason?: string
      recordCount?: number
      trace?: string[]
      traceText?: string
    }
    maybeLogStepTrace(runId, '保险', r?.trace, r?.traceText)
    if (r?.ok) {
      ElMessage.success(`✅ 保险已推送 ${r.recordCount} 条 / ${step.label}`)
    } else {
      throw new Error(`保险推送失败：${r?.reason || '未知错误'}`)
    }
  } else if (step.kind === 'voucher') {
    ElMessage.info(`【凭证】开始：${step.label}（${step.fileName}）`)
    const r = (await execStepScript(
      wv,
      buildPushVoucherScript(step.fileName, step.fileBase64, step.label, {
        unitFullName: step.targetUnitFullName,
        unitImportCode: step.targetUnitImportCode
      }),
      '凭证'
    )) as { ok: boolean; reason?: string; trace?: string[]; traceText?: string }
    maybeLogStepTrace(runId, '凭证', r?.trace, r?.traceText)
    if (r?.ok) {
      ElMessage.success(`✅ 凭证已导入 / ${step.label}`)
    } else {
      throw new Error(`凭证推送失败：${r?.reason || '未知错误'}`)
    }
  } else if (step.kind === 'direct-pay') {
    if (!step.records.length) {
      const message = '当前批次没有可推送的导入数据'
      await markDirectPaymentPushResult(step, false, message, { ok: false, reason: message })
      throw new Error(message)
    }

    ElMessage.info(`【报账】开始：${step.label}（${step.records.length} 条）`)
    let resultMarked = false
    try {
      const r = (await execStepScript(
        wv,
        buildPushDirectPayExternalDataScript(step.records, { batchNo: step.batchNo }),
        '报账'
      )) as {
        ok: boolean
        reason?: string
        recordCount?: number
        batchNo?: string
        trace?: string[]
        traceText?: string
      }
      maybeLogStepTrace(runId, '报账', r?.trace, r?.traceText)
      if (r?.ok) {
        const count = Number(r.recordCount || step.records.length || 0)
        const message = `已推送 ${count} 条到直接支付外部数据`
        await markDirectPaymentPushResult(step, true, message, r)
        resultMarked = true
        ElMessage.success(`✅ 报账已推送 ${count} 条 / ${step.label}`)
      } else {
        const reason = r?.reason || '推送失败，未返回成功结果'
        await markDirectPaymentPushResult(step, false, reason, r || { ok: false, reason })
        resultMarked = true
        throw new Error(`报账推送失败：${reason}`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!resultMarked) {
        await markDirectPaymentPushResult(step, false, message, { ok: false, reason: message })
      }
      throw error
    }
  } else if (step.kind === 'salary-system-import') {
    const name = step.mode === 'backpay' ? '补发工资' : '工资导入'
    // 工资走后台接口推送（不跳转页面），明确告知用户，避免被当成"没反应"。
    ElMessage.info(`【${name}】后台接口推送（无需跳转页面）：${step.label}（${step.fileName}）`)
    let filterUnitName = ''
    let filterUnitCode = ''
    try {
      const unit = await window.salaryApi.getUnitSettings()
      filterUnitName = (unit.unitFullName || '').trim()
      filterUnitCode = (unit.unitImportCode || '').trim()
      const r = (await execStepScript(
        wv,
        buildSalarySystemImportScript({
          mode: step.mode,
          file: {
            fileName: step.fileName,
            base64: step.fileBase64,
            size: step.fileSize
          },
          filterUnitName,
          filterUnitCode,
          month: step.month
        }),
        name
      )) as SalarySystemImportResult | undefined
      maybeLogStepTrace(runId, name, r?.trace, r?.traceText)
      if (r?.ok) {
        ElMessage.success(`✅ ${name}已导入 / ${step.label}`)
      } else {
        throw new Error(`${name}失败：${r?.message || '未知错误'}`)
      }
      return
    } catch (error) {
      if (filterUnitName || filterUnitCode) throw error
      console.warn('读取单位设置失败，继续由一体化单位列表判断', error)
    }
    const r = (await execStepScript(
      wv,
      buildSalarySystemImportScript({
        mode: step.mode,
        file: {
          fileName: step.fileName,
          base64: step.fileBase64,
          size: step.fileSize
        },
        filterUnitName,
        month: step.month
      }),
      name
    )) as SalarySystemImportResult | undefined
    maybeLogStepTrace(runId, name, r?.trace, r?.traceText)
    if (r?.ok) ElMessage.success(`✅ ${name}已导入 / ${step.label}`)
    else throw new Error(`${name}失败：${r?.message || '未知错误'}`)
  }
}

async function markPushStatus(step: PushStep, status: MonthlyPayrollPushStatus): Promise<void> {
  if (!('runId' in step) || !('pushTarget' in step) || !step.runId || !step.pushTarget) return
  const targetText =
    step.pushTarget === 'voucher' ? '凭证' : step.pushTarget === 'salary' ? '工资' : '保险'
  try {
    await window.salaryApi.updateMonthlyPayrollPushStatus(step.runId, step.pushTarget, status)
    // 回写留痕：内网排查"推送成功但状态仍是待推送"，必须能在推送日志里看到每次状态写入。
    logPush(currentPushRunId, 'info', '状态回写', `${targetText} → ${status}（记录 ${step.runId}）`)
  } catch (error) {
    // 回写失败绝不中断推送，但必须落推送日志可见（console.warn 在内网机器上看不到）。
    logPush(
      currentPushRunId,
      'warn',
      '状态回写',
      `${targetText} 状态(${status})回写失败：${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function moduleTargetForStep(step: PushStep): IntegrationModuleTarget | null {
  if (step.kind === 'voucher') return 'accounting'
  if (step.kind === 'insurance') return 'budget'
  // 工资/补发工资是后台接口导入（discoverAgency → 上传），不依赖打开"预算执行"页面，
  // 因此不强制模块跳转，避免被当成"没反应"或误判失败。
  return null
}

function moduleTabTitle(target: IntegrationModuleTarget): string {
  return target === 'accounting' ? '核算凭证推送' : '预算执行推送'
}

function tabLooksLikeModule(tab: Tab, target: IntegrationModuleTarget): boolean {
  return isBusinessPartition(tab.partition) && (tab.title || '') === moduleTabTitle(target)
}

function findModuleTabId(target: IntegrationModuleTarget): string | null {
  const remembered = pushTabIds[target]
  if (remembered && findTabById(remembered)) return remembered
  const matched = tabs.value.find((tab) => tabLooksLikeModule(tab, target))
  return matched?.id || null
}

async function ensureModuleTarget(
  wv: PortalWebview,
  target: IntegrationModuleTarget,
  runId = currentPushRunId
): Promise<void> {
  const name = moduleDisplayName(target)
  let result: IntegrationModuleNavigationResult | undefined
  try {
    if (!(await waitForWebviewReady(wv, 30000))) {
      logPush(runId, 'warn', '切换模块', `「${name}」跳过：页面未就绪（webview 仍在加载/跳转），交给页面脚本自动导航`, name)
      return
    }
    result = (await withTimeout(
      wv.executeJavaScript(buildOpenIntegrationModuleScript(target)),
      MODULE_TARGET_TIMEOUT_MS,
      `「${name}」切换超时（${Math.round(MODULE_TARGET_TIMEOUT_MS / 1000)}s，可能页面正在跳转导致上下文丢失）`
    )) as IntegrationModuleNavigationResult | undefined
  } catch (error) {
    // 关键：切模块卡住绝不能拖垮整条队列（曾导致保险推送后续无任何日志）。超时/异常即记录并继续，交给页面脚本自己导航。
    logPush(
      runId,
      'warn',
      '切换模块',
      `「${name}」切换未完成：${error instanceof Error ? error.message : String(error)}（继续交给页面脚本自动导航）`,
      name
    )
    return
  }
  if (!result?.ok) {
    // 仍按原逻辑"继续交给页面脚本自动导航"，只是把失败显式记录，
    // 方便区分"没找到入口 / 页面未登录 / 页面未加载完成"。
    logPush(
      runId,
      'warn',
      '切换模块',
      `「${name}」未确认打开：${result?.message || '未知原因'}（继续交给页面脚本自动导航）`,
      name
    )
    console.warn('一体化模块切换未完成，继续交由页面脚本自动导航', result?.message)
    return
  }
  if (result.changed) {
    logPush(runId, 'info', '切换模块', result.message, name)
    ElMessage.info(result.message)
  } else {
    logPush(runId, 'info', '切换模块', `已在「${name}」模块`, name)
  }
}

async function webviewForPushStep(step: PushStep): Promise<PortalWebview | undefined> {
  const target = moduleTargetForStep(step)
  if (!target) return ensureBusinessWebview(45000)

  let tabId = findModuleTabId(target)
  if (!tabId) {
    tabId = openNewTab(portalUrl, true, { partition: portalPartition(businessKeySuffix), title: moduleTabTitle(target) })
    pushTabIds[target] = tabId
  } else {
    pushTabIds[target] = tabId
    activateTab(tabId)
  }

  const tab = findTabById(tabId)
  if (tab) tab.title = moduleTabTitle(target)

  const wv = await waitForWebview(tabId, 45000)
  if (!wv) return undefined
  await ensureModuleTarget(wv, target)
  return wv
}

function collectInsuranceUnits(steps: PushStep[]): IntegrationPushPreflightUnit[] {
  const map = new Map<string, IntegrationPushPreflightUnit>()
  for (const step of steps) {
    if (step.kind !== 'insurance') continue
    for (const record of step.records) {
      const code = String(record.agency_code || '').trim()
      const name = String(record.agency_code_name || '').trim()
      const key = `${code}|${name}`
      if (code || name) map.set(key, { code, name })
    }
  }
  return Array.from(map.values())
}

async function markStepsStatus(steps: PushStep[], status: MonthlyPayrollPushStatus): Promise<void> {
  const seen = new Set<string>()
  for (const step of steps) {
    if (!('runId' in step) || !('pushTarget' in step)) continue
    const key = `${step.runId || ''}|${step.pushTarget || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    await markPushStatus(step, status)
  }
}

async function runPushPreflight(wv: PortalWebview, steps: PushStep[]): Promise<boolean> {
  // 真正注入前先在一体化页面核对单位和目标模块，防止把文件推到错误单位或错误页面。
  const needsSalary = steps.some((step) => step.kind === 'salary-system-import')
  const needsInsurance = steps.some((step) => step.kind === 'insurance')
  const needsVoucher = steps.some((step) => step.kind === 'voucher')
  let unitFullName = ''
  let unitImportCode = ''

  try {
    const unit = await window.salaryApi.getUnitSettings()
    unitFullName = (unit.unitFullName || '').trim()
    unitImportCode = (unit.unitImportCode || '').trim()
  } catch (error) {
    ElMessage.error(`读取单位设置失败：${error instanceof Error ? error.message : String(error)}`)
    return false
  }

  const result = (await wv.executeJavaScript(
    buildIntegrationPushPreflightScript({
      unitFullName,
      unitImportCode,
      needsSalary,
      needsInsurance,
      needsVoucher,
      insuranceUnits: collectInsuranceUnits(steps)
    })
  )) as IntegrationPushPreflightResult | undefined

  if (result?.ok) {
    const agency = result.matchedAgency
    ElMessage.success(
      agency
        ? `推送前检测通过：${agency.agency_code} ${agency.agency_name}`
        : result.message || '推送前检测通过'
    )
    return true
  }

  const details = result?.details?.filter(Boolean) ?? []
  await ElMessageBox.alert(
    [result?.message || '一体化推送前检测未通过', ...details].join('\n'),
    '推送前检测',
    { type: 'error', confirmButtonText: '知道了' }
  )
  return false
}

async function readAutomationUnit(): Promise<{ code: string; name: string }> {
  const unit = await window.salaryApi.getUnitSettings()
  return {
    code: (unit.unitImportCode || '').trim(),
    name: (unit.unitFullName || '').trim()
  }
}

type BudgetFrameworkProbeResult = {
  ok?: boolean
  url?: string
  readyState?: string
  textHit?: boolean
}

type BudgetModuleClickResult = {
  ok?: boolean
  message?: string
  clicked?: boolean
  traceText?: string
}

type RecordedDirectPayOpenResult = {
  ok?: boolean
  message?: string
  trace?: string[]
  traceText?: string
}

type DirectPayPageProbeResult = {
  ok?: boolean
  url?: string
  frameUrls?: string[]
}

function buildBudgetFrameworkProbeScript(): string {
  return `
;(function probeBudgetFramework() {
  function normalize(value) { return String(value || '').replace(/\\s+/g, '') }
  function textExists(win, text, depth) {
    if (!win || depth > 4) return false
    try {
      var body = win.document && win.document.body
      if (body && normalize(body.innerText || body.textContent || '').indexOf(normalize(text)) >= 0) return true
      for (var i = 0; i < win.frames.length; i++) {
        if (textExists(win.frames[i], text, depth + 1)) return true
      }
    } catch (error) {}
    return false
  }
  var url = ''
  var readyState = ''
  try { url = String(location.href || '') } catch (error) {}
  try { readyState = document.readyState || '' } catch (error) {}
  var isFramework = /\\/framework-web2\\/businessHome_JS\\/businessHome_JS\\.html/i.test(url)
  var textHit = textExists(window.top || window, '集中支付', 0) ||
    textExists(window.top || window, '支付管理', 0)
  return { ok: !!(isFramework || textHit), url: url, readyState: readyState, textHit: !!textHit }
})()
`
}

function buildForceOpenBudgetModuleScript(): string {
  return `
;(async function forceOpenBudgetModule() {
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  function normalize(value) { return String(value || '').replace(/\\s+/g, '') }
  function isVisible(el) {
    try {
      var style = el.ownerDocument.defaultView.getComputedStyle(el)
      var rect = el.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
    } catch (error) {
      return true
    }
  }
  function textExists(win, text, depth) {
    if (!win || depth > 4) return false
    try {
      var body = win.document && win.document.body
      if (body && normalize(body.innerText || body.textContent || '').indexOf(normalize(text)) >= 0) return true
      for (var i = 0; i < win.frames.length; i++) {
        if (textExists(win.frames[i], text, depth + 1)) return true
      }
    } catch (error) {}
    return false
  }
  function alreadyInBudgetFramework() {
    try {
      if (/\\/framework-web2\\/businessHome_JS\\/businessHome_JS\\.html/i.test(String(location.href || ''))) return true
    } catch (error) {}
    return textExists(window.top || window, '集中支付', 0) || textExists(window.top || window, '支付管理', 0)
  }
  function clickableTarget(el) {
    try {
      return el.closest('a,button,li,[role="button"],.menu-item,.app-item,.module-item,.portal-menu-item,.el-menu-item,[class*="menu"],[class*="module"],[class*="app"]') || el
    } catch (error) {
      return el
    }
  }
  function clickElement(el) {
    var target = clickableTarget(el)
    try { target.scrollIntoView({ block: 'center', inline: 'center' }) } catch (error) {}
    try {
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
    } catch (error) {}
    try { target.click() } catch (error) {}
  }
  function findBudgetEntry(win, depth) {
    if (!win || depth > 3) return null
    try {
      var recorded = win.document.querySelector('span.iconfont.iconchangjingmoni')
      if (recorded && isVisible(recorded)) return recorded
      var wanted = normalize('预算执行')
      var nodes = Array.prototype.slice.call(
        win.document.querySelectorAll('a,button,span,div,li,td,p,h1,h2,h3,[role="button"],[title]')
      )
      var exact = []
      var partial = []
      nodes.forEach(function (el) {
        if (!isVisible(el)) return
        var own = normalize(el.innerText || el.textContent || el.title || '')
        if (!own) return
        if (own === wanted) exact.push(el)
        else if (own.indexOf(wanted) >= 0 && own.length <= wanted.length + 10 && own.indexOf('(') < 0) partial.push(el)
      })
      if (exact.length || partial.length) return exact[0] || partial[0]
      for (var i = 0; i < win.frames.length; i++) {
        var found = findBudgetEntry(win.frames[i], depth + 1)
        if (found) return found
      }
    } catch (error) {}
    return null
  }

  try {
    if (alreadyInBudgetFramework()) {
      return { ok: true, clicked: false, message: '已在预算执行父框架' }
    }
    var root = window.top || window
    var entry = findBudgetEntry(root, 0)
    if (!entry) {
      return { ok: false, clicked: false, message: '当前页面找不到“预算执行”入口' }
    }
    clickElement(entry)
    await sleep(800)
    return { ok: true, clicked: true, message: '已点击“预算执行”入口' }
  } catch (error) {
    return { ok: false, clicked: false, message: '点击“预算执行”入口失败：' + (error && error.message ? error.message : String(error)) }
  }
})()
`
}

function buildOpenDirectPayByRecordedMenuScript(): string {
  return `
;(async function openDirectPayByRecordedMenu() {
  var TRACE = []
  var T0 = Date.now()
  function trace(text) {
    try { TRACE.push('+' + ((Date.now() - T0) / 1000).toFixed(1) + 's ' + text) } catch (error) {}
    try { console.log('[direct-pay-recorded-menu]', text) } catch (error) {}
  }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  function normalize(value) { return String(value || '').replace(/\\s+/g, '') }
  function isVisible(el) {
    try {
      var style = el.ownerDocument.defaultView.getComputedStyle(el)
      var rect = el.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
    } catch (error) {
      return true
    }
  }
  function isTemplateslistUrl(url) {
    var value = String(url || '')
    if (!/pay-voucher-web\\/record\\/templateslist/i.test(value)) return false
    return value.indexOf('1a4a2a50831b467088f25dbbf13d5453') >= 0 ||
      /[?&]viewCode=zfm621198001(?:&|$)/i.test(value) ||
      /[?&]myMenuId=2020120616061(?:&|$)/i.test(value) ||
      /[?&]myMenuid=2020120616061(?:&|$)/i.test(value)
  }
  function templatesFrameReady(win, depth) {
    if (!win || depth > 6) return false
    try {
      if (isTemplateslistUrl(win.location.href)) return true
    } catch (error) {}
    try {
      var iframes = win.document.querySelectorAll('iframe')
      for (var i = 0; i < iframes.length; i++) {
        var src = iframes[i].src || iframes[i].getAttribute('src') || ''
        if (isTemplateslistUrl(src)) return true
      }
    } catch (error) {}
    try {
      for (var j = 0; j < win.frames.length; j++) {
        if (templatesFrameReady(win.frames[j], depth + 1)) return true
      }
    } catch (error) {}
    return false
  }
  function collectFrameUrls(win, depth, out) {
    if (!win || depth > 5 || out.length >= 12) return
    try { out.push(String(win.location.href || '')) } catch (error) {}
    try {
      var iframes = win.document.querySelectorAll('iframe')
      for (var i = 0; i < iframes.length && out.length < 12; i++) {
        var src = iframes[i].src || iframes[i].getAttribute('src') || ''
        if (src) out.push(src)
      }
    } catch (error) {}
    try {
      for (var j = 0; j < win.frames.length && out.length < 12; j++) collectFrameUrls(win.frames[j], depth + 1, out)
    } catch (error) {}
  }
  function collectMenuTexts() {
    var root = window.top || window
    var docs = []
    var texts = []
    function collectDocs(win, depth) {
      if (!win || depth > 5) return
      try { if (win.document) docs.push(win.document) } catch (error) {}
      try {
        for (var i = 0; i < win.frames.length; i++) collectDocs(win.frames[i], depth + 1)
      } catch (error) {}
    }
    collectDocs(root, 0)
    for (var i = 0; i < docs.length; i++) {
      try {
        var nodes = Array.prototype.slice.call(docs[i].querySelectorAll('span.tree-title,.tree-title'))
        for (var j = 0; j < nodes.length && texts.length < 24; j++) {
          if (!isVisible(nodes[j])) continue
          var text = normalize(nodes[j].innerText || nodes[j].textContent || nodes[j].title || '')
          if (text && texts.indexOf(text) < 0) texts.push(text)
        }
      } catch (error) {}
    }
    return texts
  }
  function contextSummary() {
    var urls = []
    collectFrameUrls(window.top || window, 0, urls)
    return 'frames=' + urls.slice(0, 8).join('；') + '；menus=' + collectMenuTexts().join('/')
  }
  function clickElement(el) {
    var target = el
    try { target = el.closest('.tree-node') || el.closest('span.tree-title,a,button,li,[role="button"],.menu-item,.app-item,.module-item,.portal-menu-item,.el-menu-item') || el } catch (error) {}
    try { target.scrollIntoView({ block: 'center', inline: 'center' }) } catch (error) {}
    try {
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
    } catch (error) {}
    try { target.click() } catch (error) {}
  }
  function nodeText(el) {
    try { return normalize(el.innerText || el.textContent || el.title || '') } catch (error) { return '' }
  }
  function menuTextMatches(el, wanted) {
    var own = nodeText(el)
    if (!own) return false
    return own === wanted || (own.indexOf(wanted) >= 0 && own.length <= wanted.length + 20)
  }
  function findRecordedTreeNode(text, selectors) {
    var root = window.top || window
    var docs = []
    var wanted = normalize(text)
    function collectDocs(win, depth) {
      if (!win || depth > 5) return
      try { if (win.document) docs.push(win.document) } catch (error) {}
      try {
        for (var i = 0; i < win.frames.length; i++) collectDocs(win.frames[i], depth + 1)
      } catch (error) {}
    }
    collectDocs(root, 0)
    for (var s = 0; s < selectors.length; s++) {
      for (var d = 0; d < docs.length; d++) {
        try {
          var bySelector = docs[d].querySelector(selectors[s])
          if (bySelector && isVisible(bySelector) && menuTextMatches(bySelector, wanted)) return bySelector
        } catch (error) {}
      }
    }
    var exact = []
    var partial = []
    for (var i = 0; i < docs.length; i++) {
      try {
        var nodes = Array.prototype.slice.call(
          docs[i].querySelectorAll('span.tree-title,.tree-title,.tree-node,a,button,li,td,[role="treeitem"],[role="button"],[title]')
        )
        nodes.forEach(function (el) {
          if (!isVisible(el)) return
          var own = nodeText(el)
          if (!own) return
          if (own === wanted) exact.push(el)
          else if (own.indexOf(wanted) >= 0 && own.length <= wanted.length + 20) partial.push(el)
        })
      } catch (error) {}
    }
    return exact[0] || partial[0] || null
  }
  async function clickStep(text, selectors, ready, timeoutMs) {
    if (ready && ready()) return true
    var deadline = Date.now() + (timeoutMs || 20000)
    var clicked = false
    while (Date.now() < deadline) {
      if (ready && ready()) return true
      var node = findRecordedTreeNode(text, selectors || [])
      if (node) {
        trace('点击 ' + text)
        clickElement(node)
        clicked = true
        await sleep(700)
      } else {
        await sleep(350)
      }
      if (ready && ready()) return true
    }
    if (!(ready && ready())) trace('等待 ' + text + ' 结束：clicked=' + clicked + '；' + contextSummary())
    return !!(ready && ready()) || (!ready && clicked)
  }

  try {
    var root = window.top || window
    if (templatesFrameReady(root, 0)) {
      return { ok: true, message: '已在直接支付外部数据页面', trace: TRACE, traceText: TRACE.join('\\n') }
    }
    trace('按录制路径：集中支付 -> 支付管理 -> 直接支付外部数据')
    var ok1 = await clickStep('集中支付', ['div#_easyui_tree_1 > span.tree-title'], function () {
      return templatesFrameReady(root, 0) || !!findRecordedTreeNode('支付管理', ['div#_easyui_tree_28 > span.tree-title'])
    }, 25000)
    if (!ok1) throw new Error('没有找到或展开“集中支付”')
    if (templatesFrameReady(root, 0)) {
      return { ok: true, message: '已打开直接支付外部数据页面', trace: TRACE, traceText: TRACE.join('\\n') }
    }
    var ok2 = await clickStep('支付管理', ['div#_easyui_tree_28 > span.tree-title'], function () {
      return templatesFrameReady(root, 0) || !!findRecordedTreeNode('直接支付外部数据', ['div#_easyui_tree_29 > span.tree-title'])
    }, 25000)
    if (!ok2) throw new Error('没有找到或展开“支付管理”')
    if (templatesFrameReady(root, 0)) {
      return { ok: true, message: '已打开直接支付外部数据页面', trace: TRACE, traceText: TRACE.join('\\n') }
    }
    var ok3 = await clickStep('直接支付外部数据', ['div#_easyui_tree_29 > span.tree-title'], function () {
      return templatesFrameReady(root, 0)
    }, 30000)
    if (!ok3 || !templatesFrameReady(root, 0)) {
      trace('没有等到目标页；' + contextSummary())
      throw new Error('没有等到“直接支付外部数据”页面加载完成')
    }
    await sleep(1000)
    return { ok: true, message: '已按录制路径打开直接支付外部数据页面', trace: TRACE, traceText: TRACE.join('\\n') }
  } catch (error) {
    try {
      trace('失败：' + (error && error.message ? error.message : String(error)) + '；' + contextSummary())
    } catch (traceError) {}
    return {
      ok: false,
      message: error && error.message ? error.message : String(error),
      trace: TRACE,
      traceText: TRACE.join('\\n')
    }
  }
})()
`
}

function buildDirectPayExternalDataProbeScript(): string {
  return `
;(function probeDirectPayExternalData() {
  function isTargetUrl(url) {
    var value = String(url || '')
    if (!/pay-voucher-web\\/record\\/templateslist\\.html/i.test(value)) return false
    return value.indexOf('1a4a2a50831b467088f25dbbf13d5453') >= 0 ||
      /[?&]viewCode=zfm621198001(?:&|$)/i.test(value) ||
      /[?&]myMenuId=2020120616061(?:&|$)/i.test(value) ||
      /[?&]myMenuid=2020120616061(?:&|$)/i.test(value)
  }
  var frameUrls = []
  function scan(win, depth) {
    if (!win || depth > 6) return false
    try {
      var href = String(win.location.href || '')
      frameUrls.push(href)
      if (isTargetUrl(href)) return true
    } catch (error) {}
    try {
      var iframes = win.document.querySelectorAll('iframe')
      for (var i = 0; i < iframes.length; i++) {
        var src = iframes[i].src || iframes[i].getAttribute('src') || ''
        if (src) frameUrls.push(src)
        if (isTargetUrl(src)) return true
      }
    } catch (error) {}
    try {
      for (var j = 0; j < win.frames.length; j++) {
        if (scan(win.frames[j], depth + 1)) return true
      }
    } catch (error) {}
    return false
  }
  var url = ''
  try { url = String(location.href || '') } catch (error) {}
  return { ok: scan(window.top || window, 0), url: url, frameUrls: frameUrls.slice(0, 12) }
})()
`
}

async function waitForAutoEntryPopupRoute(routedBefore: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if ((autoEntryMenuPopupRoute?.routedCount ?? 0) > routedBefore) return true
    await sleep(150)
  }
  return false
}

async function waitForBudgetFrameworkContext(
  wv: PortalWebview,
  runId: number,
  timeoutMs = 30000,
  logSuccess = true
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let lastProbe: BudgetFrameworkProbeResult | undefined
  while (Date.now() < deadline) {
    try {
      if (await waitForWebviewReady(wv, 3000)) {
        lastProbe = (await withTimeout(
          wv.executeJavaScript(buildBudgetFrameworkProbeScript()),
          4000,
          '预算执行框架探测超时'
        )) as BudgetFrameworkProbeResult | undefined
        if (lastProbe?.ok) {
          if (logSuccess) {
            logPush(runId, 'info', '自动录入准备', `预算执行框架已就绪：${lastProbe.url || '已命中菜单文本'}`)
          }
          return true
        }
      }
    } catch {}
    await sleep(500)
  }
  logPush(runId, 'warn', '自动录入准备', `未确认预算执行框架就绪，最后页面：${lastProbe?.url || describeWebviewState(wv).url || '未知'}`)
  return false
}

async function waitForDirectPayExternalDataContext(
  wv: PortalWebview,
  runId: number,
  timeoutMs = 20000,
  logSuccess = true
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let lastProbe: DirectPayPageProbeResult | undefined
  while (Date.now() < deadline) {
    try {
      if (await waitForWebviewReady(wv, 3000)) {
        lastProbe = (await withTimeout(
          wv.executeJavaScript(buildDirectPayExternalDataProbeScript()),
          4000,
          '直接支付外部数据页面探测超时'
        )) as DirectPayPageProbeResult | undefined
        if (lastProbe?.ok) {
          if (logSuccess) {
            logPush(runId, 'info', '自动录入准备', `已确认直接支付外部数据页面：${lastProbe.url || 'frame 命中'}`)
          }
          return true
        }
      }
    } catch {}
    await sleep(500)
  }
  logPush(
    runId,
    'warn',
    '自动录入准备',
    `未确认直接支付外部数据页面，当前页面：${lastProbe?.url || describeWebviewState(wv).url || '未知'}；frame：${(lastProbe?.frameUrls || []).slice(0, 6).join('；') || '无'}`
  )
  return false
}

async function tryOpenDirectPayByRecordedMenuForAutoEntry(
  wv: PortalWebview,
  runId: number
): Promise<boolean> {
  let stopPopupRoute: (() => void) | null = null
  try {
    stopPopupRoute = armAutoEntryMenuPopupRoute(wv, runId)
  } catch (error) {
    logPush(runId, 'warn', '自动录入准备', `菜单开页弹窗接管未启用：${error instanceof Error ? error.message : String(error)}`)
    return false
  }

  try {
    let budgetReady = await waitForBudgetFrameworkContext(wv, runId, 2500, false)
    if (budgetReady) {
      logPush(runId, 'info', '自动录入准备', '预算执行父框架已就绪，继续按录制路径点击菜单')
    } else {
      const routedBefore = autoEntryMenuPopupRoute?.routedCount ?? 0
      if (!(await waitForWebviewReady(wv, 15000))) {
        logPush(runId, 'warn', '自动录入准备', '一体化页面未就绪，无法点击预算执行入口')
        return false
      }

      let clickResult: BudgetModuleClickResult | undefined
      try {
        clickResult = (await withTimeout(
          wv.executeJavaScript(buildForceOpenBudgetModuleScript()),
          15000,
          '点击预算执行入口超时'
        )) as BudgetModuleClickResult | undefined
        if (clickResult?.message) {
          logPush(
            runId,
            clickResult.ok ? 'info' : 'warn',
            '自动录入准备',
            clickResult.message
          )
        }
      } catch (error) {
        const routedSoon = await waitForAutoEntryPopupRoute(routedBefore, 1500)
        if (!routedSoon) {
          logPush(runId, 'warn', '自动录入准备', `点击预算执行入口执行中断：${error instanceof Error ? error.message : String(error)}`)
        }
      }

      budgetReady = await waitForBudgetFrameworkContext(wv, runId, clickResult?.clicked ? 4000 : 1000, false)

      if (!budgetReady) {
        if ((autoEntryMenuPopupRoute?.routedCount ?? 0) > routedBefore || await waitForAutoEntryPopupRoute(routedBefore, 12000)) {
          logPush(runId, 'info', '自动录入准备', '预算执行模块弹窗已接管，等待父框架就绪后继续按录制路径点击菜单')
          budgetReady = await waitForBudgetFrameworkContext(wv, runId, 30000)
        } else {
          budgetReady = await waitForBudgetFrameworkContext(wv, runId, 5000)
        }
      }

      if (!budgetReady) return false
    }

    let directPayResult: RecordedDirectPayOpenResult | undefined
    try {
      directPayResult = (await execStepScript(
        wv,
        buildOpenDirectPayByRecordedMenuScript(),
        '按录制路径打开直接支付外部数据',
        120000
      )) as RecordedDirectPayOpenResult | undefined
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logPush(runId, 'warn', '自动录入准备', `按录制路径点击后页面可能已跳转，正在复查目标页：${message}`)
      return waitForDirectPayExternalDataContext(wv, runId, 30000)
    }
    maybeLogStepTrace(runId, '自动录入准备', directPayResult?.trace, directPayResult?.traceText)
    if (directPayResult?.ok) {
      logPush(runId, 'info', '自动录入准备', directPayResult.message || '已按录制路径打开直接支付外部数据页面')
      return true
    }
    if (await waitForDirectPayExternalDataContext(wv, runId, 5000, false)) {
      logPush(runId, 'info', '自动录入准备', '录制菜单返回未确认，但当前页面已命中直接支付外部数据')
      return true
    }
    logPush(runId, 'warn', '自动录入准备', `按录制路径打开直接支付外部数据失败：${directPayResult?.message || '未知错误'}`)
    return false
  } finally {
    stopPopupRoute?.()
  }
}

async function runAutomationEntryStep(
  wv: PortalWebview,
  runId: number,
  sourceSteps: PushStep[]
): Promise<void> {
  if (!sourceSteps.some((step) => step.kind === 'insurance')) {
    throw new Error('本次全部推送没有保险数据，不能进入“自动录入保险数据”步骤。')
  }

  pushCurrentLabel.value = '自动录入'
  logPush(runId, 'info', '自动录入准备', '按录制流程点击：预算执行 → 集中支付 → 支付管理 → 直接支付外部数据')

  const openedByMenu = await tryOpenDirectPayByRecordedMenuForAutoEntry(wv, runId)
  if (!openedByMenu) {
    throw new Error('未能按录制流程打开“直接支付外部数据”页面')
  }

  logPush(runId, 'info', '自动录入', '开始自动录入保险数据')
  // 跨 frame 扫描偶发“命中 0 个”（直达 iframe 的 easyui 表格还没初始化好，自检窗口扑空）。
  // 这种 noFrameHit 情况下脚本没处理任何数据，重试是安全的：等几秒让表格渲染好再扫一次，最多 3 次。
  let result = await runAutoVoucherEntryInTargetFrame(wv, runId)
  maybeLogStepTrace(runId, '自动录入', result?.trace, result?.traceText)
  for (let attempt = 2; result && result.ok === false && result.noFrameHit && attempt <= 3; attempt++) {
    logPush(runId, 'warn', '自动录入', `未命中列表页，${Math.round(RETRY_DELAY_MS / 1000)} 秒后自动第 ${attempt} 次扫描（等表格渲染好）…`)
    await sleep(RETRY_DELAY_MS)
    result = await runAutoVoucherEntryInTargetFrame(wv, runId)
    maybeLogStepTrace(runId, '自动录入', result?.trace, result?.traceText)
  }

  if (result && result.ok === false && result.noFrameHit && openedByMenu) {
    logPush(runId, 'warn', '自动录入', '已通过菜单框架打开“直接支付外部数据”，但表格仍未就绪；保留当前页面用于现场排查，不再顶层直开空壳 URL')
  } else if (result && result.ok === false && result.noFrameHit) {
    // 最后兜底：注入的 iframe 里 templateslist 的 easyui 表格始终不初始化（push-2026-07-03 两份日志），
    // 把整个 webview 顶层直接导航到该页再试一次——顶层加载最接近浏览器单开该页的环境。
    // 自动送审只走 fetch 接口（同源即可），不依赖门户壳页面，顶层导航走了也不影响后续步骤。
    // 注意：顶层跳转会让 executeJavaScript 的 promise 悬空，导航脚本必须 fire-and-forget、不能 await。
    logPush(runId, 'warn', '自动录入', 'iframe 内表格始终未初始化，兜底：整页直开“直接支付外部数据”后重试')
    let topUrl = ''
    try {
      topUrl = new URL(wv.getURL()).origin + buildTemplateslistPath()
    } catch (error) {
      throw new Error(`自动录入失败：${result.message || '未命中列表页'}（兜底导航无法取得页面地址：${error instanceof Error ? error.message : String(error)}）`)
    }
    void Promise.resolve(wv.executeJavaScript(`location.href = ${JSON.stringify(topUrl)}`)).catch(() => {})
    await sleep(2500)
    if (!(await waitForWebviewReady(wv, 45000))) {
      throw new Error('自动录入失败：兜底整页打开“直接支付外部数据”后页面仍未就绪')
    }
    result = await runAutoVoucherEntryInTargetFrame(wv, runId)
    maybeLogStepTrace(runId, '自动录入', result?.trace, result?.traceText)
  }

  if (!result?.ok) {
    throw new Error(`自动录入失败：${result?.message || '未知错误'}`)
  }
  const saved = Number(result.savedCount || 0)
  const skipped = Number(result.skippedCount || 0)
  if (saved <= 0) {
    throw new Error('自动录入没有保存任何数据，已停止自动送审。')
  }
  if (skipped > 0) {
    throw new Error(`自动录入存在 ${skipped} 条跳过数据，已停止自动送审，请人工复核。`)
  }

  logPush(runId, 'ok', '自动录入', `自动录入完成：保存 ${saved} 次，跳过 ${skipped} 条`)
  ElMessage.success(`自动录入完成：保存 ${saved} 次`)
}

async function runAutoVoucherEntryInTargetFrame(
  wv: PortalWebview,
  runId: number
): Promise<AutoVoucherEntryResult | undefined> {
  const frameScript = buildAutoVoucherEntryScript({
    autoStart: true,
    autoStartTargetOnly: true,
    showPageButton: false,
    requireRows: true,
    maxWaitTime: 120000
  })

  let webContentsId: number | null = null
  try {
    webContentsId = wv.getWebContentsId()
  } catch (error) {
    logPush(runId, 'warn', '自动录入', `获取页面 frame 信息失败，回退到顶层执行：${error instanceof Error ? error.message : String(error)}`)
  }

  if (webContentsId !== null && typeof window.salaryApi.drainAllPortalFrames === 'function') {
    const drained = await window.salaryApi.drainAllPortalFrames(webContentsId, frameScript)
    if (!drained.ok) {
      logPush(runId, 'warn', '自动录入', `跨 frame 启动失败，回退到顶层执行：${drained.reason}`)
    } else {
      const values = (drained.results as PortalFrameScriptResult[])
        .map((item: PortalFrameScriptResult): { frameUrl: string; value: AutoVoucherEntryFrameResult | null } => ({
          frameUrl: item.frameUrl,
          value: asAutoVoucherEntryFrameResult(item.value)
        }))
        .filter((item: { frameUrl: string; value: AutoVoucherEntryFrameResult | null }): item is { frameUrl: string; value: AutoVoucherEntryFrameResult } => Boolean(item.value))
      const started = values.filter((item: { frameUrl: string; value: AutoVoucherEntryFrameResult }) => !item.value.skipped)
      logPush(runId, 'info', '自动录入', `跨 frame 扫描 ${drained.results.length} 个页面，命中 ${started.length} 个直接支付列表页`)

      if (started.length > 0) {
        const chosen = started.find((item: { frameUrl: string; value: AutoVoucherEntryFrameResult }) => item.value.ok) ?? started[0]
        if (chosen.frameUrl) logPush(runId, 'info', '自动录入', `自动录入执行页面：${chosen.frameUrl}`)
        return chosen.value
      }

      const hints = values
        .map((item: { frameUrl: string; value: AutoVoucherEntryFrameResult }) => item.value.frameHref || item.frameUrl)
        .filter(Boolean)
        .slice(0, 5)
        .join('；')
      if (hints) logPush(runId, 'warn', '自动录入', `未命中直接支付列表页，已扫描页面：${hints}`)
      // templateslist frame 存在但表格没起来时，把 frame 内采集的现场打进日志，定位 easyui 不初始化的原因
      const diagged = values.find((item) => item.value.diag)
      if (diagged) {
        logPush(runId, 'warn', '自动录入', `列表页诊断（${diagged.value.frameHref || diagged.frameUrl}）：${JSON.stringify(diagged.value.diag)}`)
      }
      return {
        ok: false,
        noFrameHit: true,
        message: '已打开“直接支付外部数据”，但自动录入没有在任何 frame 中命中直接支付列表页。请刷新该页后重试。'
      }
    }
  }

  return (await execStepScript(
    wv,
    buildAutoVoucherEntryScript({
      autoStart: true,
      showPageButton: false,
      requireRows: true,
      maxWaitTime: 120000
    }),
    '自动录入',
    600000
  )) as AutoVoucherEntryResult | undefined
}

async function runAutomationSendReviewStep(
  wv: PortalWebview,
  runId: number,
  automation: PushQueueAutomation
): Promise<void> {
  pushCurrentLabel.value = '自动送审'
  logPush(runId, 'info', '自动送审', '读取系统设置单位和当月历史报表，准备自动匹配送审单位')

  const [localSummary, unit] = await Promise.all([
    window.salaryApi.getSalaryQuotaMatchLocalSummary(),
    readAutomationUnit()
  ])
  if (!unit.code) {
    logPush(runId, 'warn', '自动送审', '系统设置未配置单位编码，按当前登录单单位继续')
  }

  const result = (await execStepScript(
    wv,
    buildSalarySendReviewScript({
      localSummary,
      unit,
      month: automation.month,
      autoStart: true,
      headless: true,
      showPageButton: false,
      suppressAlert: true
    }),
    '自动送审',
    300000
  )) as SalarySendReviewResult | undefined
  maybeLogStepTrace(runId, '自动送审', result?.trace, result?.traceText)

  if (!result?.ok) {
    throw new Error(`自动送审失败：${result?.message || '未知错误'}`)
  }

  logPush(runId, 'ok', '自动送审', result.message || '自动送审完成')
  if (automation.runId) {
    // 送审完成落库：分两次报（先工资后社保）时，第二次“全部推送”据此跳过重复送审。
    try {
      await window.salaryApi.updateMonthlyPayrollReviewStatus(automation.runId, 'success')
      logPush(runId, 'info', '状态回写', `工资送审 → success（记录 ${automation.runId}）`)
    } catch (error) {
      logPush(
        runId,
        'warn',
        '状态回写',
        `工资送审状态回写失败：${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  ElMessage.success('自动送审完成')
}

async function runFullAutomationAfterPush(
  wv: PortalWebview,
  runId: number,
  automation: PushQueueAutomation,
  sourceSteps: PushStep[]
): Promise<void> {
  // 分两次报（先工资后社保）：工资送审此前已完成时跳过送审步骤，避免重复送审或
  // 因"[001]工资没有待送审数据"误报流水线失败。
  const sendReviewOrSkip = async (): Promise<void> => {
    if (automation.skipSendReview) {
      pushCurrentLabel.value = '自动送审'
      logPush(runId, 'ok', '自动送审', '工资送审此前已完成（记录已标记送审成功），本次跳过自动送审')
      ElMessage.info('工资已送审过，本次跳过自动送审')
      return
    }
    await runAutomationSendReviewStep(wv, runId, automation)
  }
  if (SKIP_AUTO_ENTRY_AFTER_PUSH) {
    const pushedText = sourceSteps.length > 0 ? '推送已全部成功' : '无推送文件'
    logPush(runId, 'info', '流水线', `${automation.label}：${pushedText}，自动录入已临时跳过，继续只送审工资`)

    /*
     * 临时备注掉自动录入。恢复时关闭 SKIP_AUTO_ENTRY_AFTER_PUSH 并取消注释这里。
    await runAutomationEntryStep(wv, runId, sourceSteps)
    pushCompletedSteps.value += 1
    await new Promise((r) => window.setTimeout(r, 1200))
     */

    await sendReviewOrSkip()
    pushCompletedSteps.value += 1
    return
  }

  logPush(
    runId,
    'info',
    '流水线',
    `${automation.label}：${sourceSteps.length > 0 ? '推送已全部成功' : '无推送文件'}，开始后续自动录入和自动送审`
  )

  /*
   * 临时备注掉自动录入。恢复时关闭 SKIP_AUTO_ENTRY_AFTER_PUSH 并取消注释这里。
  await runAutomationEntryStep(wv, runId, sourceSteps)
  pushCompletedSteps.value += 1
  await new Promise((r) => window.setTimeout(r, 1200))
   */

  await sendReviewOrSkip()
  pushCompletedSteps.value += 1
}

async function processPushQueue(): Promise<void> {
  // 推送串行执行；某一步失败则跳过该步、继续推其余，最后统一汇总成功/失败。
  if (processingPushQueue.value) return
  const queuedAutomation = pendingPushAutomation.value
  if (!pendingPushQueue.value.length && queuedAutomation?.mode !== 'full-auto') return
  processingPushQueue.value = true
  pushInProgress.value = true
  const runId = ++pushRunSeq
  currentPushRunId = runId
  liveTraceKeys.clear()
  try {
    const queuedSteps = pendingPushQueue.value.slice()
    const automation = queuedAutomation
    const isFullAutomation = automation?.mode === 'full-auto'
    const automationExtraSteps = isFullAutomation ? (SKIP_AUTO_ENTRY_AFTER_PUSH ? 1 : 2) : 0
    const isReviewOnly = isFullAutomation && queuedSteps.length === 0
    pushTotalSteps.value = queuedSteps.length + automationExtraSteps
    pushCompletedSteps.value = 0
    pushCurrentLabel.value = '启动中…'
    logPush(
      runId,
      'info',
      '准备',
      isReviewOnly
        ? '全自动流水线开始：无推送文件，直接自动送审工资（自动录入暂时跳过）'
        : isFullAutomation
        ? SKIP_AUTO_ENTRY_AFTER_PUSH
          ? `全自动流水线开始：推送 ${queuedSteps.length} 步 + 自动送审（自动录入暂时跳过）`
          : `全自动流水线开始：推送 ${queuedSteps.length} 步 + 自动录入 + 自动送审`
        : `推送开始：共 ${queuedSteps.length} 步`
    )
    ElMessage.info(
      isReviewOnly
        ? '无推送文件，开始自动送审工资'
        : isFullAutomation
        ? SKIP_AUTO_ENTRY_AFTER_PUSH
          ? `全自动流水线开始：推送 ${queuedSteps.length} 步后自动送审`
          : `全自动流水线开始：推送 ${queuedSteps.length} 步后自动录入、自动送审`
        : `一体化推送开始：共 ${queuedSteps.length} 步`
    )

    logPush(runId, 'info', '等待页面', '等待 0101 业务操作 webview 就绪 …')
    const wv = await ensureBusinessWebview(45000)
    if (!wv) {
      logPush(runId, 'err', '等待页面', '0101 业务操作 webview 尚未就绪，推送任务已停止，请重新触发')
      ElMessage.error('0101 业务操作 webview 尚未就绪，推送任务已停止，请重新触发')
      pendingPushQueue.value = []
      return
    }
    const state = describeWebviewState(wv)
    if (state.looksLikeLogin) {
      logPush(
        runId,
        'warn',
        '等待页面',
        `当前页面疑似登录页，可能无法跳转，请先登录一体化系统后再推送：${state.url}`
      )
    } else {
      logPush(runId, 'info', '等待页面', `当前页面：${state.url || '未知'}`)
    }

    if (isFullAutomation && queuedSteps.length > 0 && !(await runPushPreflight(wv, queuedSteps))) {
      const msg = '推送前检测未通过，流水线已停止'
      logPush(runId, 'err', '停止', msg)
      ElMessage.error(msg)
      pendingPushQueue.value = []
      return
    }

    const succeeded: string[] = []
    const failed: { name: string; msg: string }[] = []
    let stoppedMessage = ''
    // 用开工时的快照 queuedSteps 迭代，而不是边推边 shift 实时队列：
    // 推送途中 pendingPushQueue 若被响应式改动（页面切换/enqueue setTimeout/watcher 时序），
    // 实时 shift 会把最后一步吞掉——曾致内网执行端「全部推送」最后一步「凭证」整步不推、
    // 状态停在待推送。先清空实时队列避免 onMounted/watcher 重复触发，再按快照逐步推。
    pendingPushQueue.value = []
    for (const step of queuedSteps) {
      const name = stepKindLabel(step)
      pushCurrentLabel.value = name
      try {
        await markPushStatus(step, 'queued')
        if (step.kind === 'salary-system-import') {
          logPush(runId, 'info', '上传', `${name}：后台接口推送，无需跳转页面`, '后台接口')
        } else {
          // 不再做外层模块切换：保险/凭证脚本内部会自己开模块并带 iframe 兜底；
          // 外层 ensureModuleTarget 只是重复点菜单，既慢（曾空耗 84-90s）又可能把页面切到导航中途、
          // 导致 webview 未就绪而整步失败。
          logPush(runId, 'info', '准备', `${name}：交由页面脚本自行导航到目标页（含 iframe 兜底）`)
        }
        // 自动重试：第一次常因页面/iframe 冷启动失败，等几秒重试，把"第二次才行"自动化
        let attempt = 0
        for (;;) {
          attempt++
          try {
            logPush(
              runId,
              'info',
              '上传',
              `${name}：开始执行${attempt > 1 ? `（自动第 ${attempt} 次）` : ''}（${stepDetail(step)}）`
            )
            await runOneStep(wv, step, runId)
            break
          } catch (stepError) {
            if (attempt >= MAX_STEP_ATTEMPTS) throw stepError
            const m = stepError instanceof Error ? stepError.message : String(stepError)
            logPush(
              runId,
              'warn',
              '上传',
              `${name}：第 ${attempt} 次未成功（${m}），${Math.round(RETRY_DELAY_MS / 1000)} 秒后自动重试 …`
            )
            await new Promise((r) => window.setTimeout(r, RETRY_DELAY_MS))
          }
        }
        await markPushStatus(step, 'success')
        logPush(runId, 'ok', '完成', `${name}：完成`)
        succeeded.push(name)
      } catch (error) {
        await markPushStatus(step, 'failed')
        const msg = error instanceof Error ? error.message : String(error)
        failed.push({ name, msg })
        stoppedMessage = isFullAutomation ? `${name}：推送失败，流水线已停止：${msg}` : ''
        logPush(
          runId,
          'err',
          '失败',
          isFullAutomation
            ? stoppedMessage
            : `${name}：推送失败，已跳过并继续推其余：${msg}`
        )
        // 失败时自动抓取门户结构快照（只读），便于在看不到内网页面时定位菜单/iframe 布局
        try {
          if (await waitForWebviewReady(wv, 15000)) {
            const diag = (await withTimeout(
              wv.executeJavaScript(buildPortalDiagnosticsScript()),
              15000,
              '门户结构诊断超时'
            )) as unknown
            logStepTrace(runId, '诊断', Array.isArray(diag) ? diag : [String(diag)])
          } else {
            logPush(runId, 'warn', '诊断', '页面未就绪，未能抓取门户结构（webview 仍在加载/跳转）')
          }
        } catch (diagError) {
          logPush(
            runId,
            'warn',
            '诊断',
            `抓取门户结构失败：${diagError instanceof Error ? diagError.message : String(diagError)}`
          )
        }
        if (isFullAutomation) {
          pendingPushQueue.value = []
          break
        }
      }
      pushCompletedSteps.value++
      // 步骤间隔，让浮窗状态可读
      await new Promise((r) => window.setTimeout(r, 1200))
    }
    if (stoppedMessage) {
      await ElMessageBox.alert(stoppedMessage, '全自动流水线停止', {
        type: 'error',
        confirmButtonText: '知道了'
      })
      return
    }
    if (isFullAutomation && automation) {
      try {
        await runFullAutomationAfterPush(wv, runId, automation, queuedSteps)
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        logPush(runId, 'err', '停止', `全自动流水线停止：${msg}`)
        await ElMessageBox.alert(msg, '全自动流水线停止', {
          type: 'error',
          confirmButtonText: '知道了'
        })
        return
      }
      if (SKIP_AUTO_ENTRY_AFTER_PUSH) {
        logPush(
          runId,
          'ok',
          '完成',
          isReviewOnly
            ? '全自动流水线完成：无推送文件，工资自动送审成功（自动录入已临时跳过）'
            : automation?.skipSendReview
            ? '全自动流水线完成：推送成功（工资已送审过，跳过自动送审；自动录入已临时跳过）'
            : '全自动流水线完成：推送、自动送审成功（自动录入已临时跳过）'
        )
        ElMessage.success(
          isReviewOnly
            ? '工资自动送审完成（无推送文件）'
            : automation?.skipSendReview
            ? '推送完成，工资已送审过（跳过自动送审）'
            : '推送和自动送审完成，已跳过自动录入'
        )
        return
      }
      logPush(runId, 'ok', '完成', '全自动流水线完成：推送、自动录入、自动送审全部成功')
      ElMessage.success('全自动流水线完成')
      // 全流程（含自动送审）成功结束后，打开并切到 0201 审核标签页，供用户登录后审核。
      // openPortalKeyTab 会复用已存在的 0201 标签（没有则新建到登录页）；这是宿主主动开标签，
      // 不是 webview 弹窗，不受推送期间的 suppressPopupsUntil 影响。
      openPortalKeyTab(reviewKeySuffix, true)
      logPush(runId, 'info', '完成', '已打开 0201 审核标签页，请用审核 Key 登录后审核')
      ElMessage.info('已切换到 0201 审核标签页，请登录后审核')
      return
    }
    // 汇总：跳过失败项、继续推其余后，统一报告成功/失败
    if (succeeded.length === 0 && failed.length === 0) {
      // 一步都没真正执行（队列被时序清空等）——绝不能报"成功"，否则用户误以为推过了。
      const msg = `本次推送没有实际执行任何步骤（准备 ${queuedSteps.length} 步却未推送），请重试或查看推送日志`
      logPush(runId, 'err', '完成', msg)
      ElMessage.error(msg)
    } else if (failed.length === 0) {
      logPush(runId, 'ok', '完成', `一体化推送完成：全部 ${succeeded.length} 项成功`)
      ElMessage.success(`一体化推送完成：全部 ${succeeded.length} 项成功`)
    } else {
      logPush(
        runId,
        'warn',
        '完成',
        `推送结束：成功 ${succeeded.length} 项（${succeeded.join('、') || '无'}），失败 ${failed.length} 项（${failed.map((f) => f.name).join('、')}）`
      )
      void ElMessageBox.alert(
        [
          `成功 ${succeeded.length} 项：${succeeded.join('、') || '无'}`,
          '',
          `失败 ${failed.length} 项：`,
          ...failed.map((f) => `· ${f.name}：${f.msg}`),
          '',
          '可对失败项单独重新推送（失败原因见右下角面板/推送日志）。'
        ].join('\n'),
        '推送结果汇总',
        { type: succeeded.length === 0 ? 'error' : 'warning', confirmButtonText: '知道了' }
      )
    }
  } finally {
    processingPushQueue.value = false
    pushInProgress.value = false
    pendingPushAutomation.value = null
    // 再宽限 8 秒，拦住推送收尾后才迟到弹出的窗口
    suppressPopupsUntil = Date.now() + 8000
  }
}

watch(
  () => [pendingPushQueue.value.length, pendingPushAutomation.value?.mode] as const,
  ([len, mode]) => {
    if (len > 0 || mode === 'full-auto') void processPushQueue()
  },
  { immediate: false }
)

async function confirmBudgetImport(filePath: string): Promise<void> {
  let preview: BudgetImportResult
  try {
    preview = await window.salaryApi.previewBudgetImport(filePath)
  } catch (error) {
    ElMessage.error(`预算 xls 预览失败：${error instanceof Error ? error.message : String(error)}`)
    return
  }

  const summary = formatBudgetImportSummary(preview, false)
  try {
    await ElMessageBox.confirm(
      `${summary}\n\n确认后才会写入预算表。`,
      '确认预算 xls 入库',
      {
        type: preview.ok ? 'warning' : 'error',
        confirmButtonText: '确认入库',
        cancelButtonText: '暂不入库',
        dangerouslyUseHTMLString: false
      }
    )
  } catch {
    ElMessage.info('已取消预算 xls 入库，文件已保留在本地')
    return
  }

  try {
    const result = await window.salaryApi.commitBudgetImport(filePath)
    if (result.ok) {
      ElMessage.success({
        message: formatBudgetImportSummary(result, true),
        duration: 10000
      })
    } else {
      ElMessage.error(`预算入库失败：${result.message || '详见明细'}`)
    }
  } catch (error) {
    ElMessage.error(`预算入库失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

function formatBudgetImportSummary(result: BudgetImportResult, committed: boolean): string {
  const action = committed ? '入库完成' : '预览结果'
  const head =
    `预算 xls ${action}：${committed ? '插入' : '将插入'} ${result.totalInserted}，` +
    `${committed ? '更新' : '将更新'} ${result.totalUpdated}，跳过 ${result.totalSkipped}`
  const lines = result.sheets
    .filter((sheet) => sheet.inserted + sheet.updated + sheet.skipped > 0 || sheet.status !== 'empty')
    .map((sheet) => {
      const status = sheet.status === 'ok' ? '' : `（${sheet.message || sheet.status}）`
      return `${sheet.worksheetName}: ${committed ? '新增' : '将新增'} ${sheet.inserted} / ${committed ? '更新' : '将更新'} ${sheet.updated} / 跳过 ${sheet.skipped}${status}`
    })
  return [head, ...lines.slice(0, 8), lines.length > 8 ? `其余 ${lines.length - 8} 张表略` : '']
    .filter(Boolean)
    .join('\n')
}

function logDirectPaymentSyncTrace(runId: number, result: SyncDirectPaymentExportsResult): void {
  if (result.traceText) {
    logStepTrace(runId, '导出直接支付', undefined, result.traceText)
  } else if (Array.isArray(result.trace)) {
    logStepTrace(runId, '导出直接支付', result.trace)
  } else {
    logStepTrace(runId, '导出直接支付', [JSON.stringify(result || {})])
  }
}

async function syncDirectPaymentData(): Promise<void> {
  if (directPaymentSyncing.value) return
  directPaymentSyncing.value = true
  const runId = ++pushRunSeq
  currentPushRunId = runId
  pushPanelOpen.value = true
  logPush(runId, 'info', '准备', '导出直接支付录入和入账通知书待登记数据')
  try {
    let unit = { unitFullName: '', unitImportCode: '' }
    try {
      const settings = await window.salaryApi.getUnitSettings()
      unit = {
        unitFullName: (settings.unitFullName || '').trim(),
        unitImportCode: (settings.unitImportCode || '').trim()
      }
    } catch (error) {
      logPush(
        runId,
        'warn',
        '单位',
        `读取系统单位信息失败，继续由一体化页面判断：${error instanceof Error ? error.message : String(error)}`
      )
    }

    logPush(
      runId,
      'info',
      '等待页面',
      `等待 0101 业务操作 webview 就绪；系统设置单位：${[unit.unitImportCode, unit.unitFullName].filter(Boolean).join(' ') || '未设置'}`
    )
    const wv = await ensureBusinessWebview(45000)
    if (!wv) throw new Error('0101 业务操作 webview 尚未就绪，请先打开并登录一体化系统')

    const result = (await execStepScript(
      wv,
      buildSyncDirectPaymentExportsScript({ unit }),
      '导出直接支付',
      DIRECT_PAYMENT_SYNC_TIMEOUT_MS
    )) as SyncDirectPaymentExportsResult
    logDirectPaymentSyncTrace(runId, result)
    if (!result?.ok) throw new Error(result?.reason || '门户未返回成功结果')

    const saveResult = await window.api.integration.saveDirectPaymentSync({
      entryRows: result.entryRows || [],
      noticeRows: result.noticeRows || [],
      entryFile: result.entryFile,
      noticeFile: result.noticeFile,
      source: 'portal-export-xls'
    })
    if (!saveResult.success) throw new Error(saveResult.error || '本地入库失败')

    const data = saveResult.data
    logPush(
      runId,
      'ok',
      '入库',
      `直接支付录入 ${data?.entryCount || 0} 条，入账通知书待登记 ${data?.noticeCount || 0} 条；未在本次返回的旧数据：录入 ${data?.entryStaleCount || 0} 条，通知书 ${data?.noticeStaleCount || 0} 条`
    )
    if (data?.entrySourceFilePath) logPush(runId, 'info', '入库', `直接支付录入源文件：${data.entrySourceFilePath}`)
    if (data?.noticeSourceFilePath) logPush(runId, 'info', '入库', `入账通知书源文件：${data.noticeSourceFilePath}`)

    const message = `导出入库完成：直接支付录入 ${data?.entryCount || 0} 条，入账通知书待登记 ${data?.noticeCount || 0} 条`
    if ((data?.entryCount || 0) === 0 && (data?.noticeCount || 0) === 0) {
      ElMessage.warning(message)
    } else {
      ElMessage.success(message)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logPush(runId, 'err', '失败', `导出直接支付失败：${message}`)
    ElMessage.error(`导出直接支付失败：${message}`)
  } finally {
    directPaymentSyncing.value = false
  }
}

async function mountRecorderDevTools(): Promise<void> {
  if (stopRecorderDevTools || !showInternalTools.value) return
  await nextTick()
  const actions = document.querySelector<HTMLElement>('.portal-actions')
  if (!actions || !showInternalTools.value || stopRecorderDevTools) return
  const mod = await import('../integration/recorderDevTools')
  if (!showInternalTools.value || stopRecorderDevTools) return
  stopRecorderDevTools = mod.mountPortalRecorderDevTools({
    target: actions,
    activeWebview,
    webviews: () => Array.from(webviewMap.values()),
    api: window.salaryApi
  })
}

function unmountRecorderDevTools(): void {
  if (!stopRecorderDevTools) return
  stopRecorderDevTools()
  stopRecorderDevTools = null
}

onMounted(() => {
  void loadPortalUnitSettings()
  if (showInternalTools.value) void mountRecorderDevTools()
  watch(
    showInternalTools,
    (enabled) => {
      if (enabled) void mountRecorderDevTools()
      else unmountRecorderDevTools()
    }
  )
  if (pendingPushQueue.value.length > 0) {
    void nextTick(() => {
      window.setTimeout(() => void processPushQueue(), 800)
    })
  }
  stopDownloadDoneListener = window.salaryApi.onWebviewDownloadDone((payload: {
    ok: boolean
    state: string
    originalName: string
    savedPath: string
    url: string
    kind?: string
    period?: { year: number; month: number }
    isBudget?: boolean
    reason?: string
    unitName?: string
    externalSite?: boolean
    staged?: boolean
  }) => {
    if (payload.externalSite) {
      if (!payload.ok) {
        ElMessage.warning(`外部站点下载未完成（${payload.state}）：${payload.originalName}`)
      } else if (payload.staged) {
        ElMessage.info(
          `已下载到「数据导入\\下载待识别」：${payload.originalName}${payload.reason ? `。${payload.reason}` : ''}`
        )
      } else {
        ElMessage.success(`已自动入库：${payload.originalName} → ${payload.savedPath}（watcher 会自动导入）`)
      }
      return
    }
    if (payload.kind === 'funding-previous-report') {
      if (payload.ok) {
        // 带上单位名，下载到别的学校（比如登录了另一所学校的账号）时一眼能看出来。
        const unit = payload.unitName ? `（${payload.unitName}）` : ''
        ElMessage.success(`上年经费年报已保存${unit}：${payload.savedPath}`)
      } else {
        ElMessage.warning(`上年经费年报下载有问题：${payload.reason || payload.state}（${payload.originalName}）`)
      }
      return
    }
    if (payload.ok) {
      if (payload.isBudget) {
        ElMessage.success(`预算 xls 已存档：${payload.savedPath}；等待确认入库`)
        void confirmBudgetImport(payload.savedPath)
      } else if (payload.kind === 'history-salary') {
        const period = payload.period ? `${payload.period.year}年${payload.period.month}月` : '该期间'
        ElMessage.info(`历史工资文件（${period}）已保留在下载待识别；“更新预算”使用历史工资信息表，请先在该页面同步所需月份`)
      } else if (payload.kind === 'unknown') {
        ElMessage.warning(`下载文件未识别，已移到待确认：${payload.reason || payload.savedPath}`)
      } else {
        ElMessage.success(
          `已自动入库：${payload.originalName} → ${payload.savedPath}（watcher 会自动导入）`
        )
      }
    } else {
      ElMessage.warning(`一体化下载未完成（${payload.state}）：${payload.originalName}`)
    }
  })

  stopOpenTabListener = window.salaryApi.onWebviewOpenTabRequest((payload: { sourceWebContentsId: number; url: string; disposition?: string }) => {
    if (!payload?.url || payload.url === 'about:blank') return
    const sourceTab = findTabByWebContentsId(payload.sourceWebContentsId)
    const sourceTabTitle = sourceTab?.title || ''
    const sourcePartition = sourceTab?.partition || activeTab.value?.partition
    if (routeAutoEntryMenuPopup(payload.sourceWebContentsId, payload.url, sourceTab?.id)) return
    if (shouldSuppressPopupTab()) {
      logPush(currentPushRunId, 'info', '准备', `已拦截推送中弹出的新窗口（避免开一堆标签）：${String(payload.url).slice(0, 100)}`)
      return
    }
    console.log(
      '[portal] 拦截弹窗，转新标签 ←',
      sourceTabTitle || payload.sourceWebContentsId,
      payload.url
    )
    openNewTab(payload.url, true, { partition: sourcePartition })
  })
})
onBeforeUnmount(() => {
  for (const tabId of portalAutomationInstallStates.keys()) {
    clearPortalAutomationInstallState(tabId)
  }
  if (stopOpenTabListener) {
    stopOpenTabListener()
    stopOpenTabListener = null
  }
  if (stopDownloadDoneListener) {
    stopDownloadDoneListener()
    stopDownloadDoneListener = null
  }
  if (stopRecorderDevTools) {
    unmountRecorderDevTools()
  }
})

function onDomReady(tabId: string): void {
  const t = findTabById(tabId)
  if (!t) return
  t.loading = false
  const wv = webviewMap.get(tabId)
  if (wv) {
    try {
      t.url = wv.getURL()
    } catch {}
    try {
      const title = wv.getTitle?.()
      if (title && !t.fixedKey && !t.keepTitle) t.title = title
    } catch {}
  }
  schedulePortalAutomationInstall(tabId, 350)
}

function onStartLoading(tabId: string): void {
  const t = findTabById(tabId)
  if (t) t.loading = true
}

// 推送进行中，把推送脚本的 console 日志（[insurance-push]/[voucher-push]/[salary-system-import]）
// 实时转发到面板与日志文件——解决"推送中看不到进度、以为没在工作"。
// 自动化脚本日志前缀：这些 console 输出无论是否在推送流程中，都转发主进程落盘（R-07/A3），
// 现场排障不再依赖看不见的控制台。
const automationLogPrefixes = [
  '[salary-quota-match]',
  '[insurance-push]',
  '[voucher-push]',
  '[salary-system-import]',
  '[auto-voucher-entry]',
  '[direct-pay-recorded-menu]',
  '[salary-send-review]',
  '[salary-export]',
  '[voucher-merge]',
  '[funding-education-report]'
]
let webviewLogWindowStart = 0
let webviewLogWindowCount = 0

function forwardWebviewLogToDisk(raw: string, level: number): void {
  const isAutomation = automationLogPrefixes.some((prefix) => raw.startsWith(prefix))
  if (!isAutomation && level < 2) return
  // 限流：每分钟最多 200 行，防止异常页面刷屏写满磁盘
  const now = Date.now()
  if (now - webviewLogWindowStart > 60000) {
    webviewLogWindowStart = now
    webviewLogWindowCount = 0
  }
  if (webviewLogWindowCount >= 200) return
  webviewLogWindowCount += 1
  void window.salaryApi.appendAppLog('webview', raw.slice(0, 2000)).catch(() => {})
}

function onConsoleMessage(event: { message?: string; level?: number } | undefined): void {
  const rawForDisk = String(event?.message ?? '')
  if (rawForDisk) forwardWebviewLogToDisk(rawForDisk, Number(event?.level ?? 0))
  if (!processingPushQueue.value) return
  const raw = rawForDisk
  let label = ''
  if (raw.startsWith('[insurance-push]')) label = '保险'
  else if (raw.startsWith('[voucher-push]')) label = '凭证'
  else if (raw.startsWith('[salary-system-import]')) label = '工资'
  else if (raw.startsWith('[auto-voucher-entry]')) label = '自动录入'
  else if (raw.startsWith('[direct-pay-recorded-menu]')) label = '自动录入准备'
  else if (raw.startsWith('[salary-send-review]')) label = '自动送审'
  else return
  const text = raw.replace(/^\[[^\]]+\]\s*/, '').trim()
  if (!text) return
  liveTraceKeys.add(`${currentPushRunId}:${label}`)
  // 一体化返回里出现校验/失败提示时标黄，作为"状态提醒"，避免被绿色"完成"盖住
  const level: PushLogLevel = /校验失败|失败数|请到导入界面|导入日志里查看/.test(text)
    ? 'warn'
    : 'info'
  logPush(currentPushRunId, level, '脚本', `${label}｜${text}`)
}

function onFinishLoad(tabId: string): void {
  const t = findTabById(tabId)
  if (t) t.loading = false
  schedulePortalAutomationInstall(tabId, 500)
}

function onPageTitleUpdated(
  tabId: string,
  event: { title?: string } | undefined
): void {
  const t = findTabById(tabId)
  if (t && event?.title && !t.fixedKey && !t.keepTitle) t.title = event.title
}

function onDidNavigate(tabId: string, event: { url?: string } | undefined): void {
  const t = findTabById(tabId)
  if (t && event?.url) t.url = event.url
}

function handleDidNavigate(tabId: string, event: unknown): void {
  onDidNavigate(tabId, event as { url?: string } | undefined)
}

function handlePageTitle(tabId: string, event: unknown): void {
  onPageTitleUpdated(tabId, event as { title?: string } | undefined)
}

function handleNewWindow(tabId: string, event: unknown): void {
  onNewWindow(tabId, event as WebviewNewWindowEvent)
}

function onFrameFinishLoad(tabId: string): void {
  // 新门户会连续加载多层 iframe；等待这一波 frame 安静后只安装一次，
  // 避免每个 frame 完成都把全部自动化脚本重新铺一遍。
  schedulePortalAutomationInstall(tabId, 900)
}

// ---------------------------------------------------------------------------
// toolbar 操作
// ---------------------------------------------------------------------------
function reload(): void {
  activeWebview()?.reload()
}

function reloadTab(id: string): void {
  webviewMap.get(id)?.reload()
}

async function openExternal(): Promise<void> {
  const url = activeTab.value?.url || portalUrl
  try {
    await window.salaryApi.openIntegrationExternal(url)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '外部浏览器打开失败')
  }
}

async function openSalaryPlanInput(): Promise<void> {
  const wv = await ensureBusinessWebview(15000)
  if (!wv) {
    ElMessage.warning('0101 业务操作页面尚未就绪')
    return
  }

  let prefill
  try {
    prefill = await window.salaryApi.getPersonnelExpensePlanPrefill()
  } catch (error) {
    console.warn('读取人员经费核对表失败', error)
    prefill = {
      ok: false,
      rows: [],
      message: error instanceof Error ? error.message : String(error)
    }
  }

  try {
    let result = (await wv.executeJavaScript(
      buildOpenSalaryPlanInputScript(prefill)
    )) as SalaryPlanInputOpenResult
    if (!result?.ok) {
      await installPortalAutomationScripts(activeTabId.value)
      result = (await wv.executeJavaScript(
        buildOpenSalaryPlanInputScript(prefill)
      )) as SalaryPlanInputOpenResult
    }
    if (!result?.ok) {
      ElMessage.warning(result?.message || '请先进入“一般用款计划录入”的待录入列表页')
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '人员经费录入弹窗打开失败')
  }
}

type SalarySystemImportResult =
  | {
      ok: true
      response?: unknown
      agency?: { agency_name?: string }
      batchId?: string
      trace?: string[]
      traceText?: string
    }
  | { ok: false; message?: string; trace?: string[]; traceText?: string }

type AutoVoucherEntryResult =
  | { ok: true; message?: string; savedCount?: number; skippedCount?: number; trace?: string[]; traceText?: string }
  | { ok: false; message?: string; savedCount?: number; skippedCount?: number; noFrameHit?: boolean; trace?: string[]; traceText?: string }

type AutoVoucherEntryFrameResult = AutoVoucherEntryResult & {
  skipped?: boolean
  frameHref?: string
  diag?: Record<string, unknown>
}

type PortalFrameScriptResult = {
  frameUrl: string
  value: unknown
}

function asAutoVoucherEntryFrameResult(value: unknown): AutoVoucherEntryFrameResult | null {
  if (!value || typeof value !== 'object') return null
  const maybe = value as { ok?: unknown }
  if (maybe.ok !== true && maybe.ok !== false) return null
  return value as AutoVoucherEntryFrameResult
}

type SalarySendReviewResult =
  | {
      ok: true
      message?: string
      batch001Total?: number
      batch002Total?: number
      trace?: string[]
      traceText?: string
    }
  | { ok: false; message?: string; trace?: string[]; traceText?: string }

// ---------------------------------------------------------------------------
// 一体化页面脚本注入（跨 frame）
// ---------------------------------------------------------------------------
function schedulePortalAutomationInstall(
  tabId: string,
  delayMs = 600,
  resetRetryBudget = true
): void {
  if (!findTabById(tabId)) return
  const state = portalAutomationInstallState(tabId)
  if (resetRetryBudget) {
    state.retryAttempt = 0
    state.safetyPassPending = true
    // 外部事件（导航/加载/切页签）才算新的一代，重试与 safety pass 复用上一代载荷。
    state.payloadToken += 1
  }
  const now = Date.now()
  if (state.firstQueuedAt === undefined) state.firstQueuedAt = now
  const boundedDelayMs = boundedPortalAutomationDelay(delayMs, state.firstQueuedAt, now)
  if (state.timer !== undefined) window.clearTimeout(state.timer)
  state.timer = window.setTimeout(() => {
    state.timer = undefined
    state.firstQueuedAt = undefined
    void installPortalAutomationScripts(tabId)
  }, boundedDelayMs)
}

async function installPortalAutomationScripts(tabId: string): Promise<void> {
  const installState = portalAutomationInstallState(tabId)
  if (installState.running) {
    installState.rerun = true
    // 持有 task 的那一方已经 try/catch 过了；这里再 await 一次裸 promise 会让
    // 安装失败变成渲染进程的 unhandled rejection（调用点是 void 调用，接不住）。
    await installState.task?.catch(() => {})
    return
  }
  installState.running = true
  const task = installPortalAutomationScriptsNow(tabId)
  installState.task = task
  let retryNeeded = false
  try {
    retryNeeded = await task
  } catch (error) {
    retryNeeded = true
    console.warn('一体化页面脚本安装异常，将延迟重试', error)
  } finally {
    installState.running = false
    installState.task = undefined
    if (installState.rerun && findTabById(tabId)) {
      installState.rerun = false
      schedulePortalAutomationInstall(tabId, 500, false)
    } else if (retryNeeded) {
      if (
        installState.retryAttempt < PORTAL_AUTOMATION_RETRY_DELAYS_MS.length &&
        findTabById(tabId)
      ) {
        const delayMs = PORTAL_AUTOMATION_RETRY_DELAYS_MS[installState.retryAttempt]
        installState.retryAttempt += 1
        schedulePortalAutomationInstall(tabId, delayMs, false)
      } else {
        installState.safetyPassPending = false
      }
    } else if (installState.safetyPassPending && findTabById(tabId)) {
      installState.safetyPassPending = false
      schedulePortalAutomationInstall(tabId, PORTAL_AUTOMATION_SAFETY_DELAY_MS, false)
    } else {
      installState.retryAttempt = 0
    }
  }
}

async function installPortalAutomationScriptsNow(tabId: string): Promise<boolean> {
  const tab = findTabById(tabId)
  // 教育经费页签不注入任何脚本：下载靠用户手动点站点「导出Excel」+ 主进程 will-download 拦截入库。
  if (tab?.purpose === fundingEducationTabPurpose) return false
  const wv = webviewMap.get(tabId)
  if (!wv) return false
  // 弹窗页签的 tab.url 可能还停在 about:blank，用 webview 实时 URL 判定门户站点。
  let liveUrl = ''
  try {
    liveUrl = wv.getURL()
  } catch {}
  if (!isBusinessAutomationTab(tab, liveUrl)) return false

  const scripts = await buildPortalAutomationScripts(tabId)

  let webContentsId: number
  try {
    webContentsId = wv.getWebContentsId()
  } catch (error) {
    console.warn('获取 webview webContentsId 失败，回退到顶层注入', error)
    for (const script of scripts) {
      try {
        await wv.executeJavaScript(script.code)
      } catch (e) {
        console.warn(`${script.name}注入失败`, e)
      }
    }
    return true
  }

  let retryNeeded = false
  for (const script of scripts) {
    let needsTopLevelFallback = false
    let installedThisScript = false
    try {
      const res = await window.salaryApi.execInAllPortalFrames(webContentsId, script.code)
      const recovery = decidePortalAutomationRecovery(res)
      installedThisScript = !recovery.retry
      needsTopLevelFallback = recovery.fallbackTopLevel
      if (res.failedCount > 0) {
        console.warn(
          `${script.name}仅注入成功 ${res.count}/${res.totalCount} 个 frame，交给 safety pass 补装`
        )
      }
      if (needsTopLevelFallback) {
        console.warn(`${script.name}顶层 frame 未注入，执行顶层兜底：`, res.reason || '顶层执行失败')
      }
    } catch (error) {
      needsTopLevelFallback = true
      console.warn(`${script.name}跨 frame 注入异常，回退到顶层注入`, error)
    }
    if (needsTopLevelFallback) {
      try {
        await wv.executeJavaScript(script.code)
        installedThisScript = true
      } catch (error) {
        console.warn(`${script.name}顶层注入失败`, error)
      }
    }
    // 只有“这一遍一个 frame 都没进去”才值得快速重试；零星子 frame 缺失由 safety pass 兜。
    if (!installedThisScript) retryNeeded = true
  }
  return retryNeeded
}

// 脚本载荷（pdf-lib 525KB + 凭证检查/额度匹配等，合计约 800KB，另含 6 次设置/汇总读取）
// 按“导航代”缓存：同一次导航引发的重试与 safety pass 直接复用，不再重复读库重复拼串。
async function buildPortalAutomationScriptsUncached(): Promise<PortalAutomationScript[]> {
  let localSummary: SalaryQuotaMatchLocalSummary = {
    ok: false,
    activeOtherOneTotal: 0,
    activeBasicPerformanceTotal: 0,
    activeHousingTotal: 0,
    activeAllowanceTotal: 0,
    retiredHousingTotal: 0,
    retiredBackpayTotal: 0,
    retiredActualPayTotal: 0,
    otherActualPayTotal: 0,
    actualPayTotal: 0,
    traffic002Total: 0,
    message: '尚未读取本地工资汇总'
  }
  // 内网执行端：明细表不在本机，改用执行台当前选中任务交换包里打包带来的本地工资汇总。
  // 在"执行台"选好工资任务即写入共享 runnerActiveQuotaSummary；页面导航会自然重注入刷新。
  const runnerBundledSummary = isRunnerFlavor ? runnerActiveQuotaSummary.value : null
  if (runnerBundledSummary) {
    localSummary = runnerBundledSummary
  } else {
    try {
      localSummary = await window.salaryApi.getSalaryQuotaMatchLocalSummary()
    } catch (error) {
      console.warn('本地工资汇总读取失败，使用默认脚本配置', error)
      localSummary = {
        ...localSummary,
        message: error instanceof Error ? error.message : String(error)
      }
    }
  }
  let planUnit = { name: '', code: '' }
  let voucherCheckUnit = { unitFullName: '', unitImportCode: '', functionCode: '', retiredFunctionCode: '' }
  let voucherCheckRules = createDefaultVoucherCheckRuleLibrary()
  let autoVoucherGenerateRules = createDefaultAutoVoucherGenerateRuleLibrary()
  let reimbursementAccountingCheckData = null
  try {
    const unit = await window.salaryApi.getUnitSettings()
    planUnit = { name: (unit.unitFullName || '').trim(), code: (unit.unitImportCode || '').trim() }
    voucherCheckUnit = {
      unitFullName: (unit.unitFullName || '').trim(),
      unitImportCode: (unit.unitImportCode || '').trim(),
      functionCode: (unit.functionCode || '').trim(),
      retiredFunctionCode: (unit.retiredFunctionCode || '').trim()
    }
  } catch (error) {
    console.warn('读取单位设置失败，人员经费录入暂不按单位过滤，凭证检查暂不校验系统功能分类', error)
  }
  try {
    voucherCheckRules = await window.salaryApi.getVoucherCheckRuleLibrary()
  } catch (error) {
    console.warn('读取凭证检查规则库失败，使用内置默认规则', error)
  }
  try {
    const res = await window.api.settings.getAutoVoucherGenerateRuleLibrary()
    if (res.success && res.data) autoVoucherGenerateRules = res.data
  } catch (error) {
    console.warn('读取报账自动生成凭证规则失败，使用内置默认规则', error)
  }
  try {
    const res = await window.api.reimbursement.getAccountingCheckData()
    if (res.success && res.data) reimbursementAccountingCheckData = res.data
  } catch (error) {
    console.warn('读取报账固定资产候选失败，凭证检查仍会检查一体化凭证、余额表和入账通知书', error)
  }
  const salaryQuotaMatchScript = buildSalaryQuotaMatchScript({ autoStart: false, localSummary })
  const salarySendReviewScript = buildSalarySendReviewScript({
    localSummary,
    unit: planUnit
  })
  let salaryPlanInputScript = buildSalaryPlanInputScript({ showPageButton: true, unit: planUnit })
  try {
    const prefill = await window.salaryApi.getPersonnelExpensePlanPrefill({ archive: false })
    salaryPlanInputScript = buildSalaryPlanInputScript({ showPageButton: true, prefill, unit: planUnit })
  } catch (error) {
    console.warn('人员经费核对表读取失败，使用空预填配置', error)
  }

  const scripts = [
    { name: '凭证按钮', code: buildVoucherMergeScript({ autoStart: false, unit: voucherCheckUnit }) },
    {
      name: '凭证检查',
      code: buildVoucherCheckScript({
        unit: voucherCheckUnit,
        ruleLibrary: voucherCheckRules,
        accountingCheckData: reimbursementAccountingCheckData
      })
    },
    { name: '自动生成凭证', code: buildAutoVoucherGenerateScript({ autoStart: false, ruleLibrary: autoVoucherGenerateRules }) },
    { name: '自动录入', code: buildAutoVoucherEntryScript({ autoStart: false }) },
    { name: '额度匹配', code: salaryQuotaMatchScript },
    { name: '自动送审', code: salarySendReviewScript },
    { name: '人员经费录入', code: salaryPlanInputScript }
  ]
  return scripts
}

async function buildPortalAutomationScripts(tabId: string): Promise<PortalAutomationScript[]> {
  const state = portalAutomationInstallState(tabId)
  if (state.payload && state.payload.token === state.payloadToken) return state.payload.scripts

  const token = state.payloadToken
  const scripts = await buildPortalAutomationScriptsUncached()
  // 期间可能又来了新一代事件，那就不要用旧 token 覆盖缓存。
  if (state.payloadToken === token) state.payload = { token, scripts }
  return scripts
}

// ---------------------------------------------------------------------------
// 工资数据初始化
// ---------------------------------------------------------------------------
async function initializeSalaryData(
  skipConfirmation = false
): Promise<IntegratedSalaryInitializationResult | null> {
  if (!skipConfirmation) {
    try {
      await ElMessageBox.confirm(
        '将从一体化导出工资数据，先自动备份，再整体替换本地“在职工资、退休工资、其他工资”三张中转表。仅用于首次使用或需要重新初始化时。',
        '从一体化重新初始化工资数据',
        {
          confirmButtonText: '导出并重新初始化',
          cancelButtonText: '取消',
          type: 'warning'
        }
      )
    } catch {
      return null
    }
  }

  const wv = await ensureBusinessWebview(15000)
  if (!wv) {
    ElMessage.warning('0101 业务操作页面尚未就绪')
    return null
  }
  if (salaryExporting.value) return null
  salaryExporting.value = true

  try {
    const unit = await window.salaryApi.getUnitSettings()
    const result = (await wv.executeJavaScript(
      buildSalaryExportScript({
        filterUnitName: (unit.unitFullName || '').trim(),
        filterUnitCode: (unit.unitImportCode || '').trim()
      })
    )) as SalaryExportScriptResult

    if (!result || !result.ok) {
      const message = (result && !result.ok && result.error) || '未知错误'
      ElMessage.error(`一体化工资导出失败：${message}`)
      return null
    }
    if (result.failed.length) {
      const message = `一体化工资导出不完整：${result.failed.length} 个组合失败；为避免覆盖本地数据，未执行重新初始化。`
      ElMessage.error(message)
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(false, `✗ ${message}`)).catch(() => undefined)
      return null
    }
    if (!result.files.length) {
      const currentMonth = new Date().getMonth() + 1
      const hint = `导出按当前月份(${currentMonth}月)取数。若该月已月结或工资尚未录入，一体化维护区就没有可导的工资——请在一体化确认“工资信息维护”当前是几月、且该月未月结。`
      const message = result.skipped.length
        ? `本次没有可导出的工资数据（已跳过 ${result.skipped.length} 个无数据组合）。${hint}`
        : `没有可导出的工资数据。${hint}`
      ElMessage.warning({ message, duration: 8000 })
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(false, `⊘ ${message}`)).catch(() => undefined)
      return null
    }

    let initialized: IntegratedSalaryInitializationResult
    try {
      initialized = await window.salaryApi.initializeIntegratedSalaryData(
        result.files.map((file) => ({ filename: file.filename, base64: file.base64 }))
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ElMessage.error(`重新初始化失败：${message}`)
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(false, `✗ 重新初始化失败：${message}`)).catch(() => undefined)
      return null
    }

    const worksheetSummary = initialized.worksheets
      .filter((item) => item.importedRows > 0)
      .map((item) => `${item.worksheetName} ${item.importedRows} 行`)
      .join('；')
    const message = `已重新初始化工资数据：导入 ${initialized.importedRows} 行，替换旧数据 ${initialized.clearedRows} 行${worksheetSummary ? `（${worksheetSummary}）` : ''}`
    ElMessage.success(message)
    await wv.executeJavaScript(
      buildSalaryExportFeedbackScript(true, `✅ ${message}\n备份：${initialized.backupPath}`)
    ).catch(() => undefined)
    return initialized
  } catch (error) {
    ElMessage.error(`读取单位或执行工资导出失败：${error instanceof Error ? error.message : String(error)}`)
    return null
  } finally {
    salaryExporting.value = false
  }
}

// 经费年报「导出报表」：复用一体化登录态，一键取回 4 张当年源表（3 张财务报表走 reportData 接口 +
// 科目余额表走账簿 creatNodeFile），落盘到经费年报专用源目录，供经费年报模块自动载入生成。
async function exportFundingReports(): Promise<FundingSourceClassifyResult | null> {
  const wv = await preferredBusinessWebview(15000)
  if (!wv) {
    ElMessage.warning('一体化业务页面尚未就绪')
    return null
  }
  if (reportExporting.value) return null
  reportExporting.value = true
  let portalResult: FundingReportExportResult | null = null
  try {
    if (!(await waitForWebviewReady(wv, 10000))) {
      ElMessage.warning('一体化业务页面还在加载，请稍后重试')
      return null
    }
    if (!(await ensureFundingPortalReadyForExport(wv))) {
      return null
    }
    const targetYear = new Date().getFullYear() - 1
    const yearSwitch = await ensureFundingReportPortalYear(wv, targetYear)
    if (!yearSwitch.ok) {
      const message = yearSwitch.error || `未能自动切换到 ${targetYear} 年`
      ElMessage.error(`导出报表失败：${message}`)
      await showFundingReportFailureDiagnostic({ error: message, logs: yearSwitch.logs ?? [] }, wv)
      return null
    }
    const balanceTemplate = await window.salaryApi.getFundingBalanceTemplate()
    if (!balanceTemplate) {
      ElMessage.warning('未找到科目余额表请求模板，仅导出 3 张财务报表')
    }
    // 多账套时按系统设置的单位自动切到目标校账套
    let unit: { unitImportCode?: string; unitFullName?: string } | undefined
    try {
      const u = await window.salaryApi.getUnitSettings()
      unit = { unitImportCode: (u.unitImportCode || '').trim(), unitFullName: (u.unitFullName || '').trim() }
    } catch {
      unit = undefined
    }
    const script = buildFundingReportExportScript({
      year: targetYear,
      unit,
      balanceTemplate: balanceTemplate ?? undefined
    })
    const result = (await wv.executeJavaScript(script)) as FundingReportExportResult
    portalResult = result
    if (!result || !result.ok) {
      ElMessage.error(`导出报表失败：${result?.error || '未知错误'}`)
      await showFundingReportFailureDiagnostic(result, wv)
      return null
    }
    const saved = await window.salaryApi.savePortalFundingExport({
      reports: result.reports ?? [],
      balanceBase64: result.balanceBase64 ?? null,
      year: result.year ?? targetYear,
      unitName: result.unitName
    })
    if (saved.ready) {
      ElMessage.success(`已导出 ${saved.present.length} 张报表（${saved.unitName || ''}），可到「经费年报」生成`)
    } else {
      ElMessage.warning(`已导出 ${saved.present.length} 张，仍缺：${saved.missing.join('、')}（上年经费年报需手动导入）`)
    }
    return saved
  } catch (error) {
    const message = error instanceof Error ? error.message : '导出报表执行失败'
    ElMessage.error(message)
    await showFundingReportFailureDiagnostic(
      { error: message, logs: portalResult?.logs ?? [] },
      wv
    )
    return null
  } finally {
    reportExporting.value = false
  }
}

// 内网执行端：导出工资表并打成回传包（不在本地入库；薄库本地入库无意义）。
// 由 cockpit 通过 setSalaryExportBack 信号触发，导出动作必须在门户 webview 内执行。
// 详见 docs/runner-executor-redesign-2026-06.md §4.2 / §5.3。
async function exportSalaryBack(period: { year: number; month: number }): Promise<SalaryExportBackResult> {
  const wv = await ensureBusinessWebview(15000)
  if (!wv) return { ok: false, message: '0101 业务操作页面尚未就绪' }
  if (salaryExporting.value) return { ok: false, message: '正在导出中，请稍候' }
  salaryExporting.value = true
  try {
    let filterUnitName = ''
    let filterUnitCode = ''
    try {
      const unit = await window.salaryApi.getUnitSettings()
      filterUnitName = (unit.unitFullName || '').trim()
      filterUnitCode = (unit.unitImportCode || '').trim()
    } catch (error) {
      return { ok: false, message: `读取单位设置失败：${error instanceof Error ? error.message : String(error)}` }
    }

    let result: SalaryExportScriptResult | null = null
    try {
      result = (await wv.executeJavaScript(
        buildSalaryExportScript({ filterUnitName, filterUnitCode })
      )) as SalaryExportScriptResult
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : '导出脚本执行失败' }
    }
    if (!result || !result.ok) {
      const msg = (result && !result.ok && result.error) || '未知错误'
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(false, `✗ 导出失败：${msg}`))
      return { ok: false, message: `导出失败：${msg}` }
    }
    if (!result.files.length) {
      const note = `本次没有可导出的工资数据。导出按当前月份(${new Date().getMonth() + 1}月)取数，若该月已月结或工资未录入则维护区无数据，请在一体化确认当前月份且该月未月结。`
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(false, `⊘ ${note}`))
      return { ok: false, message: note }
    }

    const files = result.files.map((file) => ({
      filename: file.filename,
      base64: file.base64,
      agency: file.agency,
      saltype: file.saltype,
      salbatch: file.salbatch
    }))
    try {
      const built = await window.salaryApi.buildSalaryExportBackPackage({
        year: period.year,
        month: period.month,
        files
      })
      const mediaText = built.copiedToMedia ? '，已复制到摆渡盘' : '，已存到本机交换 outbox（摆渡盘未连接）'
      const summary = `✅ 已打包 ${built.fileCount} 个工资表为回传包${mediaText}`
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(true, summary))
      return { ok: true, message: summary }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      await wv.executeJavaScript(buildSalaryExportFeedbackScript(false, `✗ 打包回传失败：${msg}`))
      return { ok: false, message: `打包回传失败：${msg}` }
    }
  } finally {
    salaryExporting.value = false
  }
}

async function resolveBudgetProjectCodesFromPortal(
  unitOverride?: BudgetProjectCodeTargetUnit
): Promise<BudgetProjectCodeResult> {
  await loadPortalUnitSettings()
  const wv = await preferredBusinessWebview(30000)
  if (!wv) {
    return { ok: false, message: '一体化业务页面尚未就绪，请先打开“一体化系统”页签' }
  }
  try {
    if (!(await waitForWebviewReady(wv, 10000))) {
      return { ok: false, message: '一体化业务页面还在加载，请稍后重试' }
    }
    return (await withTimeout(
      wv.executeJavaScript(buildBudgetProjectCodeScript({ unit: unitOverride })),
      20000,
      '读取预算项目编码超时，请确认 0101 账号已登录'
    )) as BudgetProjectCodeResult
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : '读取预算项目编码失败'
    }
  }
}

defineExpose({
  resolveBudgetProjectCodesFromPortal,
  openFundingEducationTab,
  exportFundingReports,
  initializeSalaryData
})

void nextTick(() => {
  // 占位：触发渲染后建立 ref 映射
})
</script>

<template>
  <section class="portal-page">
    <header class="portal-toolbar">
      <strong>一体化系统</strong>
      <span class="portal-url" :title="activeTab?.url">{{ activeTab?.url }}</span>
      <div class="portal-actions">
        <el-button :icon="Refresh" @click="reload">刷新</el-button>
        <el-button
          :icon="Download"
          :loading="salaryExporting"
          @click="initializeSalaryData()"
          >初始化工资数据</el-button
        >
        <!-- 外部政务站点导航：各站独立 persist 分区登录；导出的 Excel 由主进程拦截落「下载待识别」。 -->
        <template v-if="!isRunnerFlavor">
          <el-button
            v-for="site in externalSiteDefs"
            :key="site.key"
            :icon="Link"
            @click="openExternalSiteTab(site)"
            >{{ site.shortName }}</el-button
          >
        </template>
        <!-- 半成品·暂时搁置（2026-06）·勿删，详见 docs/runner-executor-redesign-2026-06.md §5.4 -->
        <el-button
          v-if="directPaymentExportEnabled"
          :icon="Download"
          :loading="directPaymentSyncing"
          @click="syncDirectPaymentData"
          >导出直接支付</el-button
        >
        <el-button v-if="showInternalTools" :icon="Link" @click="openExternal">外部浏览器</el-button>
        <el-button v-if="showInternalTools" @click="revealPushLogFolder">推送日志</el-button>
      </div>
    </header>

    <!--
      内网执行端工具条已由独立的 RunnerCockpit.vue 取代（接收→选任务→执行→导出→回传）。
      月结移到外网完整客户端、导出改为回传。详见 docs/runner-executor-redesign-2026-06.md §6。
      本页在 runner 下仅作为门户 webview 宿主 + 推送队列消费方；导出回传由 setSalaryExportBack 信号驱动。
    -->

    <div class="portal-tabbar">
      <div
        v-for="tab in tabs"
        :key="tab.id"
        class="portal-tab"
        :class="{ active: tab.id === activeTabId }"
        :title="tab.url"
        @click="activateTab(tab.id)"
      >
        <span v-if="tab.loading" class="portal-tab-spin" />
        <span v-if="tab.keyRole" class="portal-tab-key">{{ tab.keyRole }}</span>
        <span class="portal-tab-title">{{ tab.title || '加载中…' }}</span>
        <button
          v-if="!tab.fixedKey"
          class="portal-tab-close"
          title="关闭标签"
          @click.stop="closeTab(tab.id)"
        >
          <el-icon><Close /></el-icon>
        </button>
        <button
          v-else
          class="portal-tab-close"
          title="刷新页面"
          @click.stop="reloadTab(tab.id)"
        >
          <el-icon><Refresh /></el-icon>
        </button>
      </div>
      <button class="portal-tab-add" title="用预算 Key 新开独立页" @click="openTemporaryBudgetKeyTab">
        <el-icon><Plus /></el-icon>
      </button>
    </div>

    <div class="portal-webview-host">
      <webview
        v-for="tab in tabs"
        :key="tab.id"
        :ref="bindWebview(tab.id)"
        class="portal-webview"
        :class="{ active: tab.id === activeTabId }"
        :src="tab.url"
        :partition="tab.partition"
        allowpopups
        @dom-ready="onDomReady(tab.id)"
        @console-message="onConsoleMessage($event)"
        @did-start-loading="onStartLoading(tab.id)"
        @did-finish-load="onFinishLoad(tab.id)"
        @did-frame-finish-load="onFrameFinishLoad(tab.id)"
        @did-navigate="handleDidNavigate(tab.id, $event)"
        @did-navigate-in-page="handleDidNavigate(tab.id, $event)"
        @page-title-updated="handlePageTitle(tab.id, $event)"
        @new-window="handleNewWindow(tab.id, $event)"
      />

      <div v-if="pushRunLog.length" class="push-log-panel" :class="{ collapsed: !pushPanelOpen }">
        <div class="push-log-header">
          <strong>推送过程</strong>
          <span class="push-log-spacer" />
          <button class="push-log-btn" title="复制全部日志" @click="copyPushLog">复制</button>
          <button class="push-log-btn" title="打开日志文件夹" @click="revealPushLogFolder">日志文件</button>
          <button class="push-log-btn" title="清空日志" @click="clearPushLog">清空</button>
          <button class="push-log-btn" @click="pushPanelOpen = !pushPanelOpen">
            {{ pushPanelOpen ? '收起' : '展开' }}
          </button>
        </div>
        <div v-if="pushTotalSteps > 0" class="push-progress">
          <div class="push-progress-text">
            {{ pushInProgress ? '推送中' : '推送结束' }}
            {{ pushCompletedSteps }}/{{ pushTotalSteps }}{{ pushCurrentLabel ? '：' + pushCurrentLabel : '' }}
          </div>
          <div class="push-progress-track">
            <div
              class="push-progress-fill"
              :class="{ done: !pushInProgress }"
              :style="{ width: pushProgressPct + '%' }"
            />
          </div>
        </div>
        <div v-show="pushPanelOpen" class="push-log-body">
          <div
            v-for="entry in pushRunLog"
            :key="entry.id"
            class="push-log-row"
            :class="'lvl-' + entry.level"
          >
            <span class="push-log-time">{{ pushLogTime(entry.ts) }}</span>
            <span class="push-log-run">#{{ entry.runId }}</span>
            <span class="push-log-phase">{{ entry.phase }}</span>
            <span class="push-log-msg">{{ entry.message }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.portal-page {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  background: var(--surface);
}

.portal-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.portal-toolbar strong {
  color: var(--text);
  font-size: 14px;
}

.portal-url {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: var(--text-3);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.portal-actions {
  display: flex;
  gap: 8px;
}

.portal-runner-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-2, #f4f4f5);
}

.portal-runner-label {
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
}

.portal-runner-select {
  min-width: 280px;
}

.portal-runner-sep {
  flex: 0 0 1px;
  align-self: stretch;
  margin: 2px 6px;
  background: var(--border);
}

.portal-tabbar {
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
  align-items: stretch;
  gap: 2px;
  padding: 4px 8px 0;
  background: var(--surface-2, #f4f4f5);
  border-bottom: 1px solid var(--border);
}

.portal-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 240px;
  padding: 6px 10px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 6px 6px 0 0;
  background: transparent;
  color: var(--text-3);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.portal-tab:hover {
  background: rgba(0, 0, 0, 0.04);
}

.portal-tab.active {
  background: var(--surface);
  color: var(--text);
  border-color: var(--border);
}

.portal-tab-title {
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 180px;
}

.portal-tab-key {
  flex: 0 0 auto;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(64, 158, 255, 0.12);
  color: #1d63b7;
  font-size: 12px;
  line-height: 18px;
}

.portal-tab-spin {
  display: inline-block;
  width: 10px;
  height: 10px;
  border: 2px solid var(--text-3);
  border-top-color: transparent;
  border-radius: 50%;
  animation: portal-tab-spin 0.8s linear infinite;
}

@keyframes portal-tab-spin {
  to {
    transform: rotate(360deg);
  }
}

.portal-tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-3);
  border-radius: 3px;
  cursor: pointer;
}

.portal-tab-close:hover {
  background: rgba(0, 0, 0, 0.08);
  color: var(--text);
}

.portal-tab-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: 2px 0 0 4px;
  padding: 0;
  border: 1px dashed var(--border);
  background: transparent;
  color: var(--text-3);
  border-radius: 4px;
  cursor: pointer;
}

.portal-tab-add:hover {
  color: var(--text);
  border-color: var(--text-3);
}

.portal-webview-host {
  position: relative;
  flex: 1;
  min-height: 0;
}

.portal-webview {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
  visibility: hidden;
}

.portal-webview.active {
  visibility: visible;
  z-index: 1;
}

/* 推送过程日志面板：浮在 webview 右下角，让"切模块/等页面/上传/回写"每步可见。
   用 fixed 脱离 webview 的层叠上下文，确保盖在内嵌 webview 之上（与全局 toast 一致）。 */
.push-log-panel {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  width: 420px;
  max-width: calc(100% - 32px);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  background: rgba(28, 28, 30, 0.94);
  color: #f5f5f5;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.4);
  overflow: hidden;
}

.push-log-panel.collapsed {
  width: auto;
}

.push-log-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 13px;
  background: rgba(255, 255, 255, 0.06);
}

.push-log-spacer {
  flex: 1;
}

.push-progress {
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.03);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.push-progress-text {
  font-size: 12px;
  margin-bottom: 6px;
  color: #ffd27a;
}

.push-progress-track {
  height: 6px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}

.push-progress-fill {
  height: 100%;
  border-radius: 3px;
  background: #409eff;
  transition: width 0.3s ease;
}

.push-progress-fill.done {
  background: #67c23a;
}

.push-log-btn {
  padding: 2px 10px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 4px;
  background: transparent;
  color: #f5f5f5;
  font-size: 12px;
  cursor: pointer;
}

.push-log-btn:hover {
  background: rgba(255, 255, 255, 0.12);
}

.push-log-body {
  max-height: 240px;
  padding: 6px 0;
  overflow-y: auto;
  font-size: 12px;
  line-height: 1.55;
}

.push-log-row {
  display: flex;
  gap: 8px;
  padding: 2px 12px;
  white-space: pre-wrap;
  word-break: break-word;
}

.push-log-time {
  flex: none;
  color: #9aa0a6;
  font-variant-numeric: tabular-nums;
}

.push-log-run {
  flex: none;
  color: #9aa0a6;
}

.push-log-phase {
  flex: none;
  min-width: 56px;
  color: #c0c6cc;
}

.push-log-msg {
  flex: 1;
  min-width: 0;
}

.push-log-row.lvl-ok .push-log-msg {
  color: #7ee2a8;
}

.push-log-row.lvl-warn .push-log-msg {
  color: #ffcf66;
}

.push-log-row.lvl-err .push-log-msg {
  color: #ff8a8a;
}
</style>
