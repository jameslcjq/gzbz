import { computed, nextTick, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { PrinterSummary, PrintRequest } from '../../../../shared/types/ipc'
import {
  REIMBURSE_REPORT_A4_FRAME_KEY,
  REIMBURSE_REPORT_MARGIN_DEFAULT,
  REIMBURSE_REPORT_MARGIN_KEY,
  REIMBURSE_REPORT_OFFSET_X_KEY,
  REIMBURSE_REPORT_OFFSET_Y_KEY,
  REIMBURSE_REPORT_PRINTER_KEY,
  REIMBURSE_REPORT_SCALE_KEY,
  REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT,
  REIMBURSE_REPORT_SIDE_MARGIN_KEY,
  REIMBURSE_VOUCHER_OFFSET_X_KEY,
  REIMBURSE_VOUCHER_OFFSET_Y_KEY,
  REIMBURSE_VOUCHER_PRINTER_KEY,
} from './invoiceListHelpers'

// 报账报表/凭证打印的共享逻辑：发票登记的报账弹窗和已报销档案的批次报表弹窗共用，永不分叉。
// 打印机选择、打印偏移、页边距都持久化在 settings（两个页面读写同一批键），
// 模块级单例状态让两处联动：在哪边调好，另一边打开就是同一套参数。

export type ReimbursementPrintTab = 'detail' | 'voucher' | 'import'

export const reimbursementPrinters = ref<PrinterSummary[]>([])
const printSettingsLoaded = ref(false)
export const reimbursementPrintSettings = reactive({
  reportPrinterName: '',
  voucherPrinterName: '',
  // 毫米。凭证是套打，两个方向都要能挪；报表只在纸上整体挪，配合页边距。
  voucherOffsetX: 0,
  voucherOffsetY: 0,
  reportOffsetX: 0,
  reportOffsetY: 0,
  reportMargin: REIMBURSE_REPORT_MARGIN_DEFAULT,
  reportSideMargin: REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT,
  // 报表整体缩放百分比，交给 Electron 的 scaleFactor，用来把略超一页的表压回一页。
  reportScale: 100,
})

// 报账明细默认按 A4 纸显示：弹窗宽度（1120px / 94%）比纸面可用宽度（170mm≈643px）宽得多，
// 不按纸显示的话列宽比例和字号观感都是假的。只作用于屏幕，打印不受影响。
// 导入用那张表列太多，塞进 A4 竖版会挤成一团，不套这个框。
export const reimbursementShowA4Frame = ref(true)

export async function saveReimbursementA4Frame(): Promise<void> {
  const res = await window.api.settings.set(REIMBURSE_REPORT_A4_FRAME_KEY, reimbursementShowA4Frame.value ? '1' : '0')
  if (!res.success) ElMessage.error('保存显示设置失败: ' + res.error)
}

// settings.getBatch 对没存过的键返回空字符串，而 Number('') === 0 且 isFinite(0) 为真，
// 直接 Number() 会把"没设置过"读成 0：页边距塌成 0、缩放被夹到下限 80，默认值永远不生效。
// 所以先判空，再转数字。
function isUnset(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === ''
}

function toOffset(value: unknown, fallback = 0): number {
  if (isUnset(value)) return fallback
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(30, Math.max(-30, num))
}

function toScale(value: unknown): number {
  if (isUnset(value)) return 100
  const num = Number(value)
  if (!Number.isFinite(num)) return 100
  return Math.min(100, Math.max(80, Math.round(num)))
}

function toMargin(value: unknown): number {
  if (isUnset(value)) return REIMBURSE_REPORT_MARGIN_DEFAULT
  const num = Number(value)
  if (!Number.isFinite(num)) return REIMBURSE_REPORT_MARGIN_DEFAULT
  return Math.min(40, Math.max(0, num))
}

function toSideMargin(value: unknown): number {
  if (isUnset(value)) return REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT
  const num = Number(value)
  if (!Number.isFinite(num)) return REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT
  return Math.min(40, Math.max(0, num))
}

/** 绑到打印根节点上的 CSS 变量，屏幕与打印共用同一组值，所见即所打。 */
export const reimbursementVoucherPrintStyle = computed(() => ({
  '--voucher-offset-x': `${reimbursementPrintSettings.voucherOffsetX || 0}mm`,
  '--voucher-offset-y': `${reimbursementPrintSettings.voucherOffsetY || 0}mm`,
}))

export const reimbursementReportPrintStyle = computed(() => ({
  '--report-offset-x': `${reimbursementPrintSettings.reportOffsetX || 0}mm`,
  '--report-offset-y': `${reimbursementPrintSettings.reportOffsetY || 0}mm`,
  '--report-margin': `${toMargin(reimbursementPrintSettings.reportMargin)}mm`,
  '--report-side-margin': `${toSideMargin(reimbursementPrintSettings.reportSideMargin)}mm`,
}))

export function reimbursementPrinterLabel(printer: PrinterSummary): string {
  const displayName = printer.displayName && printer.displayName !== printer.name
    ? `${printer.displayName} (${printer.name})`
    : printer.name
  return printer.isDefault ? `${displayName} [默认]` : displayName
}

export function reimbursementPrintPrinterLabel(tab: ReimbursementPrintTab): string {
  return tab === 'voucher' ? '票据打印机' : '报表打印机'
}

export async function loadReimbursementPrintOptions(force = false): Promise<void> {
  if (printSettingsLoaded.value && !force) return
  const [printerRes, settingsRes] = await Promise.all([
    window.api.print.listPrinters(),
    window.api.settings.getBatch([
      REIMBURSE_REPORT_PRINTER_KEY,
      REIMBURSE_VOUCHER_PRINTER_KEY,
      REIMBURSE_VOUCHER_OFFSET_X_KEY,
      REIMBURSE_VOUCHER_OFFSET_Y_KEY,
      REIMBURSE_REPORT_OFFSET_X_KEY,
      REIMBURSE_REPORT_OFFSET_Y_KEY,
      REIMBURSE_REPORT_MARGIN_KEY,
      REIMBURSE_REPORT_SCALE_KEY,
      REIMBURSE_REPORT_SIDE_MARGIN_KEY,
      REIMBURSE_REPORT_A4_FRAME_KEY,
    ]),
  ])
  if (printerRes.success) {
    reimbursementPrinters.value = printerRes.data || []
  }
  if (settingsRes.success) {
    const saved = settingsRes.data || {}
    reimbursementPrintSettings.reportPrinterName = saved[REIMBURSE_REPORT_PRINTER_KEY] || ''
    reimbursementPrintSettings.voucherPrinterName = saved[REIMBURSE_VOUCHER_PRINTER_KEY] || ''
    reimbursementPrintSettings.voucherOffsetX = toOffset(saved[REIMBURSE_VOUCHER_OFFSET_X_KEY])
    reimbursementPrintSettings.voucherOffsetY = toOffset(saved[REIMBURSE_VOUCHER_OFFSET_Y_KEY])
    reimbursementPrintSettings.reportOffsetX = toOffset(saved[REIMBURSE_REPORT_OFFSET_X_KEY])
    reimbursementPrintSettings.reportOffsetY = toOffset(saved[REIMBURSE_REPORT_OFFSET_Y_KEY])
    reimbursementPrintSettings.reportMargin = toMargin(saved[REIMBURSE_REPORT_MARGIN_KEY])
    reimbursementPrintSettings.reportScale = toScale(saved[REIMBURSE_REPORT_SCALE_KEY])
    reimbursementPrintSettings.reportSideMargin = toSideMargin(saved[REIMBURSE_REPORT_SIDE_MARGIN_KEY])
    // 没存过就按默认开着；只有显式存过 '0' 才关。
    reimbursementShowA4Frame.value = saved[REIMBURSE_REPORT_A4_FRAME_KEY] !== '0'
  }
  const defaultPrinter = reimbursementPrinters.value.find(printer => printer.isDefault)
  if (!reimbursementPrintSettings.reportPrinterName && defaultPrinter) {
    reimbursementPrintSettings.reportPrinterName = defaultPrinter.name
  }
  if (!reimbursementPrintSettings.voucherPrinterName && defaultPrinter) {
    reimbursementPrintSettings.voucherPrinterName = defaultPrinter.name
  }
  printSettingsLoaded.value = true
}

export async function saveReimbursementPrinter(kind: 'report' | 'voucher'): Promise<void> {
  const key = kind === 'voucher' ? REIMBURSE_VOUCHER_PRINTER_KEY : REIMBURSE_REPORT_PRINTER_KEY
  const value = kind === 'voucher'
    ? reimbursementPrintSettings.voucherPrinterName
    : reimbursementPrintSettings.reportPrinterName
  const res = await window.api.settings.set(key, value || '')
  if (!res.success) ElMessage.error('保存打印机设置失败: ' + res.error)
}

// 按页签分组落库：凭证页只写凭证的键，报表页只写报表的键。
// 一次写全部键是上一版坏值扩散的根因——调凭证偏移会把报表那几个值一起写进去，
// 于是加载时读错的 0/0/80 被永久固化。
function reportLayoutEntries(): Array<[string, number]> {
  reimbursementPrintSettings.reportOffsetX = toOffset(reimbursementPrintSettings.reportOffsetX)
  reimbursementPrintSettings.reportOffsetY = toOffset(reimbursementPrintSettings.reportOffsetY)
  reimbursementPrintSettings.reportMargin = toMargin(reimbursementPrintSettings.reportMargin)
  reimbursementPrintSettings.reportSideMargin = toSideMargin(reimbursementPrintSettings.reportSideMargin)
  reimbursementPrintSettings.reportScale = toScale(reimbursementPrintSettings.reportScale)
  return [
    [REIMBURSE_REPORT_OFFSET_X_KEY, reimbursementPrintSettings.reportOffsetX],
    [REIMBURSE_REPORT_OFFSET_Y_KEY, reimbursementPrintSettings.reportOffsetY],
    [REIMBURSE_REPORT_MARGIN_KEY, reimbursementPrintSettings.reportMargin],
    [REIMBURSE_REPORT_SIDE_MARGIN_KEY, reimbursementPrintSettings.reportSideMargin],
    [REIMBURSE_REPORT_SCALE_KEY, reimbursementPrintSettings.reportScale],
  ]
}

function voucherLayoutEntries(): Array<[string, number]> {
  reimbursementPrintSettings.voucherOffsetX = toOffset(reimbursementPrintSettings.voucherOffsetX)
  reimbursementPrintSettings.voucherOffsetY = toOffset(reimbursementPrintSettings.voucherOffsetY)
  return [
    [REIMBURSE_VOUCHER_OFFSET_X_KEY, reimbursementPrintSettings.voucherOffsetX],
    [REIMBURSE_VOUCHER_OFFSET_Y_KEY, reimbursementPrintSettings.voucherOffsetY],
  ]
}

/** 偏移/页边距改动即存，只写当前页签那一组键。 */
export async function saveReimbursementPrintLayout(tab: ReimbursementPrintTab = 'detail'): Promise<void> {
  const entries = tab === 'voucher' ? voucherLayoutEntries() : reportLayoutEntries()
  for (const [key, value] of entries) {
    const res = await window.api.settings.set(key, String(value))
    if (!res.success) {
      ElMessage.error('保存打印布局失败: ' + res.error)
      return
    }
  }
}

/** 恢复出厂：只重置当前页签那一组，别误伤另一组调好的参数。 */
export async function resetReimbursementPrintLayout(tab: ReimbursementPrintTab = 'detail'): Promise<void> {
  if (tab === 'voucher') {
    reimbursementPrintSettings.voucherOffsetX = 0
    reimbursementPrintSettings.voucherOffsetY = 0
  } else {
    reimbursementPrintSettings.reportOffsetX = 0
    reimbursementPrintSettings.reportOffsetY = 0
    reimbursementPrintSettings.reportMargin = REIMBURSE_REPORT_MARGIN_DEFAULT
    reimbursementPrintSettings.reportSideMargin = REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT
    reimbursementPrintSettings.reportScale = 100
  }
  await saveReimbursementPrintLayout(tab)
}

function buildReimbursementPrintRequest(tab: ReimbursementPrintTab): PrintRequest {
  if (tab === 'voucher') {
    return {
      printerName: reimbursementPrintSettings.voucherPrinterName,
      scaleFactor: 100,
      pageSize: { width: 230000, height: 132000 },
    }
  }
  return {
    printerName: reimbursementPrintSettings.reportPrinterName,
    scaleFactor: toScale(reimbursementPrintSettings.reportScale),
  }
}

// @page 的 margin 不认 CSS 变量，只能在打印前按当前设置注入一段样式。
// 追加在 head 末尾，覆盖两个页面里那份静态 @page 兜底规则。
function installPrintPageStyle(tab: ReimbursementPrintTab): () => void {
  const style = document.createElement('style')
  style.id = 'reimbursement-print-page'
  style.textContent = tab === 'voucher'
    ? `
@media print {
  @page {
    size: 230mm 132mm;
    margin: 0;
  }
}`
    : `
@media print {
  @page {
    size: A4 portrait;
    margin: ${toMargin(reimbursementPrintSettings.reportMargin)}mm ${toSideMargin(reimbursementPrintSettings.reportSideMargin)}mm;
  }
}`
  document.head.appendChild(style)
  return () => style.remove()
}

/** 打印当前标签页（报账明细/报销凭证/导入用）。页面侧只需保证当前可见的 .reimburse-print-root 是要打的内容。 */
export async function printReimbursementTab(tab: ReimbursementPrintTab): Promise<void> {
  await loadReimbursementPrintOptions()
  const request = buildReimbursementPrintRequest(tab)
  if (!request.printerName) {
    ElMessage.warning(`请先选择${reimbursementPrintPrinterLabel(tab)}`)
    return
  }
  const removePageStyle = installPrintPageStyle(tab)
  try {
    await nextTick()
    const res = await window.api.print.currentView(request)
    if (!res.success) {
      ElMessage.error('打印失败: ' + res.error)
      return
    }
    ElMessage.success('已发送到打印机')
  } finally {
    removePageStyle()
  }
}
