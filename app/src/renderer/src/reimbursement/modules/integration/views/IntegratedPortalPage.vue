<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Close, Download, Plus, Refresh } from '@element-plus/icons-vue'
import { PORTAL_HOST } from '~/portalHost'
import type { UnitSettings } from '~/types/integration'
import { createDefaultAutoVoucherGenerateRuleLibrary } from '~/autoVoucherGenerateRules'
import { buildPushVoucherScript } from '../scripts/pushVoucherScript'
import { buildAutoVoucherEntryScript } from '../scripts/autoVoucherEntryScript'
import { buildVoucherCheckScript } from '../scripts/voucherCheckScript'
import { buildVoucherMergeScript } from '../scripts/voucherMergeScript'
import { buildAutoVoucherGenerateScript } from '../scripts/autoVoucherGenerateScript'
import { buildBudgetProjectCodeScript } from '../scripts/budgetProjectCodeScript'
import { buildPortalDiagnosticsScript } from '../scripts/portalDiagnosticsScript'
import { buildPushDirectPayExternalDataScript } from '../scripts/pushDirectPayExternalDataScript'
import {
  buildSyncDirectPaymentExportsScript,
  type SyncDirectPaymentExportsResult
} from '../scripts/syncDirectPaymentExportsScript'
import {
  buildOpenIntegrationModuleScript,
  type IntegrationModuleTarget
} from '../scripts/integrationModuleNavigationScript'
import { mountPortalRecorderDevTools } from '../scripts/recorderDevTools'
import { appendPushLogLine, openPushLogFolder } from '../scripts/pushLogger'
import { takePendingDirectPayPush, type PendingDirectPayPush } from '../pendingDirectPayPush'
import { buildPortalPartition } from '../../../../integration/portalSession'
import {
  boundedPortalAutomationDelay,
  decidePortalAutomationRecovery,
  PORTAL_AUTOMATION_RETRY_DELAYS_MS,
  PORTAL_AUTOMATION_SAFETY_DELAY_MS
} from '~/portalAutomationInstall'

type PortalWebview = HTMLElement & {
  executeJavaScript: (code: string) => Promise<unknown>
  getWebContentsId: () => number
  getURL?: () => string
  getTitle?: () => string
  loadURL: (url: string) => Promise<void>
  reload: () => void
  src: string
}

type PortalTab = {
  id: string
  title: string
  url: string
  loading: boolean
  partition: string
}

type WebviewNewWindowEvent = {
  url?: string
  frameName?: string
  disposition?: string
  preventDefault?: () => void
}

defineOptions({ name: 'IntegratedPortalPage' })

const portalUrl = `http://${PORTAL_HOST}/portal/login`
const portalPartitionPrefix = window.salaryApi?.appInstance?.portalPartitionPrefix || 'integrated-portal'
const route = useRoute()
const router = useRouter()
const recorderBarRef = ref<HTMLElement | null>(null)
const busy = ref(false)
const syncingDirectPayment = ref(false)
// 半成品·暂时搁置（2026-06）·勿删 —— 直接支付导出（余额表/入账通知书）。
// 入口隐藏，脚本 syncDirectPaymentExportsScript 与服务保留备用。
// 详见 docs/runner-executor-redesign-2026-06.md §1.3 / §5.4
const directPaymentExportEnabled = false
const unit = ref<UnitSettings>({
  unitFullName: '',
  unitImportCode: '',
  functionCode: '',
  retiredFunctionCode: ''
})

function currentPortalPartition(): string {
  return buildPortalPartition(portalPartitionPrefix, unit.value.unitImportCode, '0101')
}

let unmountRecorder: (() => void) | null = null
let offOpenTab: (() => void) | null = null
let lastDirectPayPushId = ''
let automationInstalledOnce = false

type AutomationScript = { name: string; code: string }
type AutomationInstallState = {
  timer?: number
  firstQueuedAt?: number
  retryAttempt: number
  safetyPassPending: boolean
  running: boolean
  rerun: boolean
  task?: Promise<boolean>
  // 脚本载荷（含 500KB+ 的 pdf-lib）按“导航代”缓存：同一次导航引发的重试、
  // safety pass 直接复用，不再重复读设置库、重复拼串。
  payloadToken: number
  payload?: { token: number; scripts: AutomationScript[] }
}
const automationInstallStates = new Map<string, AutomationInstallState>()

const PUSH_SCRIPT_TIMEOUT_MS = 180000
const SYNC_SCRIPT_TIMEOUT_MS = 120000

const webviewMap = new Map<string, PortalWebview>()
let tabSeq = 0

function nextTabId(): string {
  tabSeq += 1
  return `portal-tab-${Date.now().toString(36)}-${tabSeq}`
}

function buildPortalTab(url = portalUrl, title = '门户首页', partition = currentPortalPartition()): PortalTab {
  return {
    id: nextTabId(),
    title,
    url,
    loading: true,
    partition,
  }
}

const tabs = ref<PortalTab[]>([])
const activeTabId = ref('')
const activeTab = computed(() => tabs.value.find((tab) => tab.id === activeTabId.value))

function ensureInitialPortalTab(): void {
  if (tabs.value.length) return
  const tab = buildPortalTab()
  tabs.value = [tab]
  activeTabId.value = tab.id
}

function bindWebview(id: string) {
  return (el: unknown) => {
    if (el) webviewMap.set(id, el as PortalWebview)
    else webviewMap.delete(id)
  }
}

function findTabById(id: string): PortalTab | undefined {
  return tabs.value.find((tab) => tab.id === id)
}

function activeWebview(): PortalWebview | undefined {
  return webviewMap.get(activeTabId.value)
}

function tabWebContentsId(tabId: string): number | null {
  const wv = webviewMap.get(tabId)
  if (!wv) return null
  try {
    return wv.getWebContentsId()
  } catch {
    return null
  }
}

function findTabByWebContentsId(webContentsId: number): PortalTab | undefined {
  for (const tab of tabs.value) {
    if (tabWebContentsId(tab.id) === webContentsId) return tab
  }
  return undefined
}

function webContentsId(): number | null {
  return tabWebContentsId(activeTabId.value)
}

function activateTab(id: string) {
  if (!findTabById(id)) return
  activeTabId.value = id
  schedulePortalAutomationInstall(250, id)
}

function openNewTab(url: string, makeActive = true, options: { partition?: string; title?: string } = {}): string {
  const tab = buildPortalTab(
    url,
    options.title || (url === portalUrl ? '门户首页' : '新标签'),
    options.partition || activeTab.value?.partition || currentPortalPartition()
  )
  tabs.value.push(tab)
  if (makeActive) activeTabId.value = tab.id
  return tab.id
}

function closeTab(id: string) {
  const index = tabs.value.findIndex((tab) => tab.id === id)
  if (index < 0) return
  const installState = automationInstallStates.get(id)
  if (installState?.timer !== undefined) window.clearTimeout(installState.timer)
  automationInstallStates.delete(id)
  webviewMap.delete(id)

  if (tabs.value.length === 1) {
    tabs.value = [buildPortalTab()]
    activeTabId.value = tabs.value[0].id
    return
  }

  tabs.value.splice(index, 1)
  if (activeTabId.value === id) {
    activeTabId.value = tabs.value[Math.max(0, index - 1)]?.id || tabs.value[0].id
  }
}

function openHomeTab() {
  openNewTab(portalUrl, true, { partition: activeTab.value?.partition })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) window.clearTimeout(timer)
  })
}

async function waitForWebviewReady(timeoutMs = 60000, tabId = activeTabId.value): Promise<PortalWebview | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const wv = webviewMap.get(tabId)
    if (wv) {
      try {
        await withTimeout(wv.executeJavaScript('1'), 3000, 'probe')
        return wv
      } catch {
        await sleep(800)
      }
    } else {
      await sleep(300)
    }
  }
  return null
}

function removeDirectPayPushQuery() {
  const query = { ...route.query }
  delete query.directPayPush
  delete query.batchNo
  void router.replace({ path: route.path, query })
}

async function inject(code: string, label: string): Promise<boolean> {
  const id = webContentsId()
  if (id == null) {
    ElMessage.warning('门户尚未就绪，请等页面加载完再操作')
    return false
  }
  busy.value = true
  try {
    const res = await window.api.integration.execInAllFrames(id, code)
    if (res.ok) {
      appendPushLogLine(`[${label}] 已注入到 ${res.count} 个 frame`)
      return true
    }
    ElMessage.error(`${label} 注入失败：${res.reason}`)
    appendPushLogLine(`[${label}] 注入失败：${res.reason}`)
    return false
  } catch (error: any) {
    ElMessage.error(`${label} 异常：${error?.message || error}`)
    return false
  } finally {
    busy.value = false
  }
}

function automationInstallState(tabId: string): AutomationInstallState {
  let state = automationInstallStates.get(tabId)
  if (!state) {
    state = { retryAttempt: 0, safetyPassPending: false, running: false, rerun: false, payloadToken: 0 }
    automationInstallStates.set(tabId, state)
  }
  return state
}

function schedulePortalAutomationInstall(
  delayMs = 800,
  tabId = activeTabId.value,
  resetRetryBudget = true
) {
  if (!findTabById(tabId)) return
  const state = automationInstallState(tabId)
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

async function installPortalAutomationScripts(tabId = activeTabId.value) {
  const state = automationInstallState(tabId)
  if (state.running) {
    state.rerun = true
    // 持有 task 的那一方已经 try/catch 过了；这里再 await 一次裸 promise 会让
    // 安装失败变成渲染进程的 unhandled rejection（调用点是 void 调用，接不住）。
    await state.task?.catch(() => {})
    return
  }
  const wv = webviewMap.get(tabId)
  if (!wv) return
  state.running = true
  const task = installPortalAutomationScriptsNow(tabId, wv)
  state.task = task
  let retryNeeded = false
  try {
    retryNeeded = await task
  } catch (error) {
    retryNeeded = true
    console.warn('一体化页面脚本安装异常，将延迟重试', error)
  } finally {
    state.running = false
    state.task = undefined
    if (state.rerun && findTabById(tabId)) {
      state.rerun = false
      schedulePortalAutomationInstall(500, tabId, false)
    } else if (retryNeeded) {
      if (
        state.retryAttempt < PORTAL_AUTOMATION_RETRY_DELAYS_MS.length &&
        findTabById(tabId)
      ) {
        const delayMs = PORTAL_AUTOMATION_RETRY_DELAYS_MS[state.retryAttempt]
        state.retryAttempt += 1
        schedulePortalAutomationInstall(delayMs, tabId, false)
      } else {
        state.safetyPassPending = false
      }
    } else if (state.safetyPassPending && findTabById(tabId)) {
      state.safetyPassPending = false
      schedulePortalAutomationInstall(PORTAL_AUTOMATION_SAFETY_DELAY_MS, tabId, false)
    } else {
      state.retryAttempt = 0
    }
  }
}

async function buildPortalAutomationScripts(tabId: string): Promise<AutomationScript[]> {
  const state = automationInstallState(tabId)
  if (state.payload && state.payload.token === state.payloadToken) return state.payload.scripts

  const token = state.payloadToken
  await loadUnit()
  let autoVoucherGenerateRuleLibrary = createDefaultAutoVoucherGenerateRuleLibrary()
  try {
    const res = await window.api.settings.getAutoVoucherGenerateRuleLibrary()
    if (res.success && res.data) autoVoucherGenerateRuleLibrary = res.data
  } catch (error) {
    console.warn('读取自动生成凭证规则失败，使用内置默认规则', error)
  }
  const scripts: AutomationScript[] = [
    { name: '凭证按钮', code: buildVoucherMergeScript({ autoStart: false, unit: unit.value }) },
    { name: '自动生成凭证', code: buildAutoVoucherGenerateScript({ autoStart: false, ruleLibrary: autoVoucherGenerateRuleLibrary }) },
    { name: '自动录入', code: buildAutoVoucherEntryScript({ autoStart: false }) }
  ]
  // 期间可能又来了新一代事件，那就不要用旧 token 覆盖缓存。
  if (state.payloadToken === token) state.payload = { token, scripts }
  return scripts
}

// 只往一体化门户站点的页签注入。登录页之外的站点、about:blank 弹窗过渡态都直接跳过，
// 否则每次事件都要把 500KB+ 的 pdf-lib 塞进一个根本用不上的页面的每个 frame。
function isPortalAutomationTab(tabId: string, wv: PortalWebview): boolean {
  let liveUrl = ''
  try {
    liveUrl = wv.getURL?.() || ''
  } catch {
    liveUrl = ''
  }
  const url = liveUrl || findTabById(tabId)?.url || ''
  try {
    return new URL(url).host === PORTAL_HOST
  } catch {
    return false
  }
}

async function installPortalAutomationScriptsNow(
  tabId: string,
  wv: PortalWebview
): Promise<boolean> {
  if (!isPortalAutomationTab(tabId, wv)) return false
  const scripts = await buildPortalAutomationScripts(tabId)
  let injected = false
  let retryNeeded = false
  let id: number | null = null
  try {
    id = wv.getWebContentsId()
  } catch (error) {
    console.warn('获取 webview webContentsId 失败，回退到顶层注入', error)
  }
  for (const script of scripts) {
    let needsTopLevelFallback = id == null
    let installedThisScript = false
    if (id != null) {
      try {
        const res = await window.api.integration.execInAllFrames(id, script.code)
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
        console.warn(`${script.name}跨 frame 注入异常，回退到顶层注入：`, error)
      }
    }
    if (needsTopLevelFallback) {
      try {
        await wv.executeJavaScript(script.code)
        installedThisScript = true
      } catch (error) {
        console.warn(`${script.name}顶层注入失败：`, error)
      }
    }
    // 只有“这一遍一个 frame 都没进去”才值得快速重试；零星子 frame 缺失由 safety pass 兜。
    if (installedThisScript) injected = true
    else retryNeeded = true
  }
  if (injected && !automationInstalledOnce) {
    automationInstalledOnce = true
    appendPushLogLine('[一体化页面脚本] 已安装：直接支付外部数据自动录入、直接支付自动生成凭证、入账通知书自动合并（待登记/已登记）')
  }
  return retryNeeded
}

// ── 推凭证：选 xlsx → base64 → 注入 pushVoucherScript ──
function pickVoucherFile() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.xlsx'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    const base64 = await fileToBase64(file)
    const code = buildPushVoucherScript(file.name, base64, `推凭证-${file.name}`, {
      unitFullName: unit.value.unitFullName,
      unitImportCode: unit.value.unitImportCode
    })
    await inject(code, `推凭证(${file.name})`)
  }
  input.click()
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function voucherCheck() {
  let accountingCheckData = null
  try {
    const res = await window.api.reimbursement.getAccountingCheckData()
    if (res.success && res.data) accountingCheckData = res.data
  } catch (error) {
    console.warn('读取报账固定资产候选失败，凭证检查仍会检查一体化凭证、余额表和入账通知书', error)
  }
  await inject(buildVoucherCheckScript({ unit: unit.value, accountingCheckData }), '凭证检查')
}

async function voucherMerge() {
  await loadUnit()
  await inject(buildVoucherMergeScript({ autoStart: true, unit: unit.value }), '凭证合并')
}

async function navigateModule(target: IntegrationModuleTarget) {
  await inject(buildOpenIntegrationModuleScript(target), `导航(${target})`)
}

async function budgetProjectCode() {
  const id = webContentsId()
  if (id == null) {
    ElMessage.warning('门户尚未就绪')
    return
  }
  const res = await window.api.integration.drainAllFrames(id, buildBudgetProjectCodeScript())
  if (!res.ok) {
    ElMessage.error('读取失败：' + res.reason)
    return
  }
  const hit = res.results.map((r) => r.value).find((v: any) => v && (v as any).ok)
  if (hit) {
    appendPushLogLine('[预算项目编码] ' + JSON.stringify(hit))
    ElMessage.success('已读取预算项目编码，详见推送日志')
  } else {
    ElMessage.warning('未读取到预算项目资料（确认已进入预算编制模块）')
  }
}

function logDirectPaymentSyncTrace(result: SyncDirectPaymentExportsResult) {
  if (result.traceText) {
    appendPushLogLine(`[导出直接支付] ${result.traceText}`)
  } else if (Array.isArray(result.trace)) {
    appendPushLogLine(`[导出直接支付] ${result.trace.join('\n')}`)
  } else {
    appendPushLogLine(`[导出直接支付] ${JSON.stringify(result || {})}`)
  }
}

function unitSettingsLabel() {
  return [unit.value.unitImportCode, unit.value.unitFullName].filter(Boolean).join(' ') || '未设置'
}

async function syncDirectPaymentData() {
  await loadUnit()
  await nextTick()
  const wv = await waitForWebviewReady(60000)
  if (!wv) {
    ElMessage.error('一体化页面尚未就绪，请确认门户已打开并登录')
    return
  }

  busy.value = true
  syncingDirectPayment.value = true
  appendPushLogLine(`[导出直接支付] 开始导出直接支付录入、入账通知书待登记数据；系统设置单位：${unitSettingsLabel()}`)
  try {
    const result = await withTimeout(
      wv.executeJavaScript(buildSyncDirectPaymentExportsScript({
        unit: {
          unitFullName: unit.value.unitFullName,
          unitImportCode: unit.value.unitImportCode,
        },
      })),
      SYNC_SCRIPT_TIMEOUT_MS,
      `导出直接支付数据超时（${Math.round(SYNC_SCRIPT_TIMEOUT_MS / 1000)}s）`
    ) as SyncDirectPaymentExportsResult
    logDirectPaymentSyncTrace(result)
    if (!result?.ok) {
      throw new Error(result?.reason || '门户未返回成功结果')
    }

    const saveResult = await window.api.integration.saveDirectPaymentSync({
      entryRows: result.entryRows || [],
      noticeRows: result.noticeRows || [],
      entryFile: result.entryFile,
      noticeFile: result.noticeFile,
      source: 'portal-export-xls',
    })
    if (!saveResult.success) throw new Error(saveResult.error || '本地入库失败')

    const data = saveResult.data
    appendPushLogLine(
      `[导出直接支付] 已增量写入本地表：直接支付录入 ${data?.entryCount || 0} 条，入账通知书待登记 ${data?.noticeCount || 0} 条；未在本次返回的旧数据：录入 ${data?.entryStaleCount || 0} 条，通知书 ${data?.noticeStaleCount || 0} 条`
    )
    if (data?.entrySourceFilePath) appendPushLogLine(`[导出直接支付] 直接支付录入源文件：${data.entrySourceFilePath}`)
    if (data?.noticeSourceFilePath) appendPushLogLine(`[导出直接支付] 入账通知书源文件：${data.noticeSourceFilePath}`)
    const message = `导出入库完成：直接支付录入 ${data?.entryCount || 0} 条，入账通知书待登记 ${data?.noticeCount || 0} 条`
    if ((data?.entryCount || 0) === 0 && (data?.noticeCount || 0) === 0) {
      ElMessage.warning(message)
    } else {
      ElMessage.success(message)
    }
  } catch (error: any) {
    const message = error?.message || String(error || '未知错误')
    appendPushLogLine(`[导出直接支付] 失败：${message}`)
    ElMessage.error(`导出直接支付失败：${message}`)
  } finally {
    syncingDirectPayment.value = false
    busy.value = false
  }
}

function logDirectPayTrace(task: PendingDirectPayPush, result: any) {
  appendPushLogLine(`[推送报账] 批次 ${task.batchNo}，记录 ${task.recordCount} 条`)
  if (result?.traceText) {
    appendPushLogLine(`[推送报账] ${result.traceText}`)
  } else if (Array.isArray(result?.trace)) {
    appendPushLogLine(`[推送报账] ${result.trace.join('\n')}`)
  } else {
    appendPushLogLine(`[推送报账] ${JSON.stringify(result || {})}`)
  }
}

async function markDirectPayPushResult(task: PendingDirectPayPush, success: boolean, message: string, result: any) {
  try {
    await window.api.reimbursement.markBatchImportPushResult({
      batchNo: task.batchNo,
      success,
      message,
      result: {
        ...result,
        importPath: task.importPath,
        importFileHash: task.importFileHash,
      },
    })
  } catch (error: any) {
    appendPushLogLine(`[推送报账] 回写批次状态失败：${error?.message || error}`)
  }
}

async function pushDirectPayTask(task: PendingDirectPayPush) {
  if (!task.records.length) {
    ElMessage.warning('当前批次没有可推送的导入数据')
    await markDirectPayPushResult(task, false, '当前批次没有可推送的导入数据', { ok: false, reason: '记录为空' })
    return
  }

  await nextTick()
  const wv = await waitForWebviewReady(60000)
  if (!wv) {
    const message = '一体化页面尚未就绪，请确认门户已打开并登录'
    ElMessage.error(message)
    await markDirectPayPushResult(task, false, message, { ok: false, reason: message })
    return
  }

  busy.value = true
  appendPushLogLine(`[推送报账] 开始批次 ${task.batchNo}，${task.records.length} 条`)
  try {
    const result = await withTimeout(
      wv.executeJavaScript(buildPushDirectPayExternalDataScript(task.records, { batchNo: task.batchNo })),
      PUSH_SCRIPT_TIMEOUT_MS,
      `推送报账脚本执行超时（${Math.round(PUSH_SCRIPT_TIMEOUT_MS / 1000)}s）`
    ) as any
    logDirectPayTrace(task, result)
    if (result?.ok) {
      const count = Number(result.recordCount || task.records.length)
      const message = `已推送 ${count} 条到直接支付外部数据`
      await markDirectPayPushResult(task, true, message, result)
      ElMessage.success(`批次 ${task.batchNo} ${message}`)
    } else {
      const reason = result?.reason || '推送失败，未返回成功结果'
      await markDirectPayPushResult(task, false, reason, result || { ok: false, reason })
      ElMessage.error(`批次 ${task.batchNo} 推送失败：${reason}`)
    }
  } catch (error: any) {
    const message = error?.message || String(error || '未知错误')
    appendPushLogLine(`[推送报账] 批次 ${task.batchNo} 异常：${message}`)
    await markDirectPayPushResult(task, false, message, { ok: false, reason: message })
    ElMessage.error(`批次 ${task.batchNo} 推送失败：${message}`)
  } finally {
    busy.value = false
  }
}

async function consumeDirectPayPushFromRoute() {
  const taskId = String(route.query.directPayPush || '')
  if (!taskId || taskId === lastDirectPayPushId) return
  lastDirectPayPushId = taskId
  const task = takePendingDirectPayPush(taskId)
  if (!task) {
    ElMessage.warning('未找到待推送任务，请从已报销档案重新点击“推送报账”')
    removeDirectPayPushQuery()
    return
  }
  await pushDirectPayTask(task)
  removeDirectPayPushQuery()
}

// ── 诊断：抓门户结构快照写入推送日志 ──
async function diagnose() {
  const id = webContentsId()
  if (id == null) {
    ElMessage.warning('门户尚未就绪')
    return
  }
  const res = await window.api.integration.drainAllFrames(id, buildPortalDiagnosticsScript())
  if (!res.ok) {
    ElMessage.error('诊断失败：' + res.reason)
    return
  }
  let lines = 0
  for (const item of res.results) {
    const arr = item.value
    if (Array.isArray(arr)) {
      for (const line of arr) {
        appendPushLogLine(`[诊断] ${item.frameUrl} | ${String(line)}`)
        lines += 1
      }
    }
  }
  ElMessage.success(`诊断完成，写入 ${lines} 行到推送日志`)
}

async function openLog() {
  await openPushLogFolder()
}

function reloadPortal() {
  activeWebview()?.reload()
}

async function loadUnit() {
  try {
    const res = await window.api.settings.getBatch(['unit_name', 'unit_code'])
    if (res.success && res.data) {
      unit.value.unitFullName = res.data['unit_name'] || ''
      unit.value.unitImportCode = res.data['unit_code'] || ''
    }
  } catch {
    /* 单位信息读取失败不阻塞门户使用 */
  }
}

function tabFromEventTarget(tabId: string): PortalTab | undefined {
  return findTabById(tabId)
}

function eventValue(event: unknown, key: string): string {
  const payload = event as any
  return String(payload?.[key] || payload?.detail?.[key] || '')
}

function refreshTabFromWebview(tabId: string) {
  const tab = tabFromEventTarget(tabId)
  const wv = webviewMap.get(tabId)
  if (!tab || !wv) return

  try {
    const url = wv.getURL?.() || wv.src
    if (url) tab.url = url
  } catch {
    /* 忽略 URL 读取失败 */
  }

  try {
    const title = wv.getTitle?.()
    if (title && !/^https?:\/\//i.test(title)) tab.title = title
  } catch {
    /* 忽略标题读取失败 */
  }
}

function onDomReady(tabId: string) {
  const tab = findTabById(tabId)
  if (tab) tab.loading = false
  refreshTabFromWebview(tabId)
  schedulePortalAutomationInstall(500, tabId)
}

function onStartLoading(tabId: string) {
  const tab = findTabById(tabId)
  if (tab) tab.loading = true
}

function onFinishLoad(tabId: string) {
  const tab = findTabById(tabId)
  if (tab) tab.loading = false
  refreshTabFromWebview(tabId)
  schedulePortalAutomationInstall(700, tabId)
}

function onFrameFinishLoad(tabId: string) {
  schedulePortalAutomationInstall(900, tabId)
}

function handleDidNavigate(tabId: string, event: unknown) {
  const tab = findTabById(tabId)
  if (!tab) return
  const url = eventValue(event, 'url')
  if (url) tab.url = url
  refreshTabFromWebview(tabId)
  schedulePortalAutomationInstall(1000, tabId)
}

function handlePageTitle(tabId: string, event: unknown) {
  const tab = findTabById(tabId)
  if (!tab) return
  const title = eventValue(event, 'title').trim()
  if (title && !/^https?:\/\//i.test(title)) tab.title = title
}

function handleNewWindow(tabId: string, event: WebviewNewWindowEvent) {
  event.preventDefault?.()
  if (!event.url || event.url === 'about:blank') return
  openNewTab(event.url, true, {
    partition: findTabById(tabId)?.partition || activeTab.value?.partition || currentPortalPartition(),
  })
}

onMounted(() => {
  void (async () => {
    await loadUnit()
    ensureInitialPortalTab()
    schedulePortalAutomationInstall(1000)
  })()
  // 门户内的弹窗请求 → 在同一登录分区内打开成页签
  offOpenTab = window.api.integration.onWebviewOpenTab((payload) => {
    if (payload.url && payload.url !== 'about:blank') {
      const sourceTab = findTabByWebContentsId(Number(payload.sourceWebContentsId))
      openNewTab(payload.url, true, {
        partition: sourceTab?.partition || activeTab.value?.partition || currentPortalPartition(),
      })
    }
  })
  // 挂载录制工具（native 录制未移植，提供空实现 → recorderDevTools 自动回退到 JS 注入录制）
  if (recorderBarRef.value) {
    unmountRecorder = mountPortalRecorderDevTools({
      target: recorderBarRef.value,
      activeWebview: () => activeWebview(),
      api: {
        execInAllPortalFrames: (id, code) => window.api.integration.execInAllFrames(id, code),
        drainAllPortalFrames: (id, code) => window.api.integration.drainAllFrames(id, code) as any,
        savePortalRecording: (json, name) => window.api.integration.saveRecording(json, name),
        capturePortalRecordingScreenshot: (id, opts) => window.api.integration.captureScreenshot(id, opts),
        startPortalNativeRecording: async () => ({ ok: false as const, reason: 'native 录制未移植' }),
        drainPortalNativeRecording: async () => ({ ok: true as const, events: [] }),
        stopPortalNativeRecording: async () => ({ ok: true as const, events: [] })
      }
    })
  }
})

watch(
  () => route.query.directPayPush,
  () => {
    void consumeDirectPayPushFromRoute()
  },
  { immediate: true }
)

watch(
  () => route.path,
  (path) => {
    if (path === '/reimbursement/integration') schedulePortalAutomationInstall(300, activeTabId.value)
  }
)

onBeforeUnmount(() => {
  for (const state of automationInstallStates.values()) {
    if (state.timer !== undefined) window.clearTimeout(state.timer)
  }
  automationInstallStates.clear()
  unmountRecorder?.()
  offOpenTab?.()
})
</script>

<template>
  <div class="portal-page">
    <div class="portal-tabbar">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="portal-tab"
        :class="{ active: tab.id === activeTabId }"
        :title="tab.url"
        @click="activateTab(tab.id)"
      >
        <span v-if="tab.loading" class="portal-tab-spinner" />
        <span class="portal-tab-title">{{ tab.title || '加载中' }}</span>
        <span
          v-if="tabs.length > 1"
          class="portal-tab-close"
          title="关闭标签"
          @click.stop="closeTab(tab.id)"
        >
          <el-icon><Close /></el-icon>
        </span>
      </button>
      <button type="button" class="portal-icon-btn" title="新标签" @click="openHomeTab">
        <el-icon><Plus /></el-icon>
      </button>
      <button type="button" class="portal-tool-btn" title="刷新当前标签" @click="reloadPortal">
        <el-icon><Refresh /></el-icon>
        <span>刷新</span>
      </button>
      <!-- 半成品·暂时搁置（2026-06）·勿删，详见 docs/runner-executor-redesign-2026-06.md §5.4 -->
      <button
        v-if="directPaymentExportEnabled"
        type="button"
        class="portal-tool-btn"
        :disabled="busy || syncingDirectPayment"
        title="导出直接支付录入和入账通知书待登记，并增量入库到一体化数据"
        @click="syncDirectPaymentData"
      >
        <span v-if="syncingDirectPayment" class="portal-tab-spinner" />
        <el-icon v-else><Download /></el-icon>
        <span>{{ syncingDirectPayment ? '导出中' : '导出直接支付' }}</span>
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
        @did-start-loading="onStartLoading(tab.id)"
        @did-finish-load="onFinishLoad(tab.id)"
        @did-frame-finish-load="onFrameFinishLoad(tab.id)"
        @did-navigate="handleDidNavigate(tab.id, $event)"
        @did-navigate-in-page="handleDidNavigate(tab.id, $event)"
        @page-title-updated="handlePageTitle(tab.id, $event)"
        @new-window="handleNewWindow(tab.id, $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.portal-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--surface);
}

.portal-tabbar {
  display: flex;
  align-items: stretch;
  gap: 3px;
  flex: 0 0 auto;
  min-height: 36px;
  padding: 5px 8px 0;
  border-bottom: 1px solid var(--border);
  background: var(--surface-2);
  overflow-x: auto;
  overflow-y: hidden;
}

.portal-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 260px;
  height: 31px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 5px 5px 0 0;
  color: var(--text-2);
  background: transparent;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

.portal-tab:hover {
  background: rgba(37, 99, 235, 0.06);
}

.portal-tab.active {
  color: var(--primary);
  border-color: var(--border);
  background: var(--surface);
  font-weight: 600;
}

.portal-tab-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.portal-tab-spinner {
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border: 2px solid var(--text-3);
  border-top-color: transparent;
  border-radius: 50%;
  animation: portal-spin 0.8s linear infinite;
}

.portal-tab-close,
.portal-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  color: var(--text-3);
  background: transparent;
  cursor: pointer;
}

.portal-tab-close:hover,
.portal-icon-btn:hover {
  color: var(--primary);
  background: rgba(37, 99, 235, 0.08);
}

.portal-icon-btn {
  margin-top: 4px;
}

.portal-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  gap: 5px;
  height: 26px;
  margin-top: 3px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-2);
  background: var(--surface);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

.portal-tool-btn:hover {
  color: var(--primary);
  border-color: var(--primary-soft-2);
  background: rgba(37, 99, 235, 0.08);
}

.portal-tool-btn:disabled {
  color: var(--text-3);
  border-color: var(--border);
  background: var(--surface);
  cursor: not-allowed;
  opacity: 0.65;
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
  border: none;
  visibility: hidden;
}

.portal-webview.active {
  z-index: 1;
  visibility: visible;
}

@keyframes portal-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
