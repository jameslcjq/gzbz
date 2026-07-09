import { ref } from 'vue'
import type { InsuranceRecord } from './pushInsuranceScript'
import type { MonthlyPayrollPushTarget, MonthlyPayrollRun } from '@shared/types'
import type { DirectPayRawRecord } from '@shared/types/ipc'

/**
 * 跨页面共享的"推送队列"：MonthlyPayrollPage 把要做的步骤塞进去，
 * IntegratedPortalPage 监听到非空就 active webview 上顺序跑。
 *
 * 支持两种步骤：
 *   - insurance：保险记录数组，POST /pay-voucher-server/.../savePayRawData
 *   - voucher：凭证文件 base64，POST /gld-account-server/.../gl_import_file_json (multipart)
 *   - salary-system-import：工资系统的工资变动/补发工资 Excel 导入
 *   - direct-pay：报账导入用记录，POST 到一体化"直接支付外部数据"
 *
 * 一次塞多步 → 串行处理（先保险再凭证）。一步失败立即停止，避免外部系统半成功。
 */
export type InsurancePushStep = {
  kind: 'insurance'
  records: InsuranceRecord[]
  label: string
  runId?: number
  pushTarget?: MonthlyPayrollPushTarget
}

export type VoucherPushStep = {
  kind: 'voucher'
  fileBase64: string
  fileName: string
  label: string
  targetUnitFullName?: string
  targetUnitImportCode?: string
  runId?: number
  pushTarget?: MonthlyPayrollPushTarget
}

export type SalarySystemImportPushStep = {
  kind: 'salary-system-import'
  mode: 'salary' | 'backpay'
  fileBase64: string
  fileName: string
  fileSize: number
  month?: string
  label: string
  runId?: number
  pushTarget?: MonthlyPayrollPushTarget
}

export type DirectPayPushStep = {
  kind: 'direct-pay'
  batchNo: string
  importPath: string
  regenerated: boolean
  importFileHash: string
  recordCount: number
  records: DirectPayRawRecord[]
  label: string
}

export type PushStep =
  | InsurancePushStep
  | VoucherPushStep
  | SalarySystemImportPushStep
  | DirectPayPushStep

export const pendingPushQueue = ref<PushStep[]>([])

export type PushQueueAutomation = {
  mode: 'full-auto'
  label: string
  runId?: number
  month?: number
  /** 工资送审此前已完成（分两次报：先工资后社保），本次流水线跳过自动送审，避免重复送审 */
  skipSendReview?: boolean
}

export const pendingPushAutomation = ref<PushQueueAutomation | null>(null)

/** 一体化页是否正在处理推送队列。入口页据此拒绝重复点击、避免覆盖队列；历史页据此在推送结束后刷新状态。 */
export const pushInProgress = ref(false)

/** App.vue 注入"切到一体化模块"回调 */
type SwitchFn = () => void
let switchToIntegrationFn: SwitchFn | null = null

export function setSwitchToIntegration(fn: SwitchFn | null): void {
  switchToIntegrationFn = fn
}

export function requestSwitchToIntegration(): void {
  if (switchToIntegrationFn) switchToIntegrationFn()
  else console.warn('[push-queue] 切换函数未注册')
}

/**
 * 内网执行端：cockpit 请求"导出工资表并回传"。导出必须在一体化门户 webview 内执行，
 * 所以由持有 webview 的 IntegratedPortalPage 注册实现，cockpit 通过本信号触发。
 * 详见 docs/runner-executor-redesign-2026-06.md §4.2 / §6。
 */
export type SalaryExportBackResult = { ok: boolean; message: string }
type SalaryExportBackFn = (period: { year: number; month: number }) => Promise<SalaryExportBackResult>
let salaryExportBackFn: SalaryExportBackFn | null = null

export function setSalaryExportBack(fn: SalaryExportBackFn | null): void {
  salaryExportBackFn = fn
}

export async function requestSalaryExportBack(period: {
  year: number
  month: number
}): Promise<SalaryExportBackResult> {
  if (salaryExportBackFn) return salaryExportBackFn(period)
  return { ok: false, message: '工资导出功能未就绪，请确认"一体化系统"页已打开' }
}

/**
 * 内网执行端：自动接收（App.vue 后台扫描入库）后，通知"执行台"页刷新任务/批次列表。
 * 用一个自增计数 ref 作信号，执行台 watch 它即可，解耦不直接相互引用。
 */
export const runnerTasksReloadSignal = ref(0)

export function bumpRunnerTasksReload(): void {
  runnerTasksReloadSignal.value++
}

/**
 * 内网执行端：执行台当前选中工资任务的"额度匹配本地汇总"（交换包打包带来）。
 * 由执行台在选任务时写入，门户注入额度匹配脚本时读取（内网薄库无明细表，只能用打包汇总）。
 * 详见 docs/runner-executor-redesign-2026-06.md §4.1。
 */
export const runnerActiveQuotaSummary = ref<MonthlyPayrollRun['quotaMatchLocalSummary']>(null)
