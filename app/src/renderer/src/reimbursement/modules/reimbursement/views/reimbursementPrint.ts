import { computed, nextTick, reactive, ref } from 'vue'
import type { Directive } from 'vue'
import { ElMessage } from 'element-plus'
import type { PrinterSummary, PrintRequest } from '../../../../shared/types/ipc'
import type { SalaryPrintPaper } from '@shared/types'
import {
  getRecommendedReportPrintProfile, getRecommendedVoucherPrintProfile,
  normalizeReportPrintProfile, normalizeVoucherPrintProfile, reportFontCss,
  reportPrintProfileKey, voucherPrintProfileKey,
  type VoucherPrintProfile,
} from '@shared/reportPrintSettings'
import { ensurePrintFontAvailable } from '../../../../printing/systemPrintFonts'
import {
  createReimbursementReportPreview, type ReimbursementReportLayout,
  type ReimbursementReportPreviewController,
} from './reimbursementReportPreview'
import {
  REIMBURSE_REPORT_A4_FRAME_KEY, REIMBURSE_REPORT_MARGIN_DEFAULT,
  REIMBURSE_REPORT_MARGIN_KEY, REIMBURSE_REPORT_OFFSET_X_KEY,
  REIMBURSE_REPORT_OFFSET_Y_KEY, REIMBURSE_REPORT_PRINTER_KEY,
  REIMBURSE_REPORT_SCALE_KEY, REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT,
  REIMBURSE_REPORT_SIDE_MARGIN_KEY, REIMBURSE_VOUCHER_OFFSET_X_KEY,
  REIMBURSE_VOUCHER_OFFSET_Y_KEY, REIMBURSE_VOUCHER_PRINTER_KEY,
  REIMBURSE_LAYOUT_PROFILES_KEY,
} from './invoiceListHelpers'

// 发票登记与已报发票共用同一份状态。旧键只用于首次迁移；新布局按本机打印机、表型和纸型保存。
export type ReimbursementPrintTab = 'detail' | 'voucher' | 'import'
export type ReimbursementReportTab = Exclude<ReimbursementPrintTab, 'voucher'>
type StoredReportLayout = Omit<ReimbursementReportLayout, 'paper'>
type LayoutStore = {
  version: 1
  reports: Record<string, StoredReportLayout>
  vouchers: Record<string, VoucherPrintProfile>
  selectedPapers: Record<string, SalaryPrintPaper>
}

export const reimbursementPrinters = ref<PrinterSummary[]>([])
export const reimbursementPrintReady = ref(false)
export const reimbursementPrinting = ref(false)
export const reimbursementPrintError = ref('')
export const reimbursementPrintSettings = reactive({ reportPrinterName: '', voucherPrinterName: '' })
export const reimbursementShowA4Frame = ref(true)
export const reimbursementVoucherLayout = reactive(getRecommendedVoucherPrintProfile('reimbursement'))

function reportKind(tab: ReimbursementReportTab) {
  return tab === 'detail' ? 'reimbursement-detail' as const : 'reimbursement-import' as const
}
function defaultReportLayout(tab: ReimbursementReportTab, paper: SalaryPrintPaper): ReimbursementReportLayout {
  return { ...getRecommendedReportPrintProfile(reportKind(tab), paper), paper,
    marginTopBottomMm: REIMBURSE_REPORT_MARGIN_DEFAULT, marginSideMm: REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT }
}
export const reimbursementReportLayouts = reactive<Record<ReimbursementReportTab, ReimbursementReportLayout>>({
  detail: defaultReportLayout('detail', 'a4'), import: defaultReportLayout('import', 'a4'),
})
let store: LayoutStore = { version: 1, reports: {}, vouchers: {}, selectedPapers: {} }
let appliedPapers: Record<ReimbursementReportTab, SalaryPrintPaper> = { detail: 'a4', import: 'a4' }
let loading: Promise<void> | undefined
let saveQueue: Promise<void> = Promise.resolve()

function isUnset(value: unknown): boolean { return value === null || value === undefined || String(value).trim() === '' }
function legacyNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (isUnset(value)) return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error('旧打印设置包含无效数字，请检查后重新读取设置')
  return Math.min(max, Math.max(min, number))
}
function marginNumber(value: unknown, fallback: number): number {
  if (value === undefined) return fallback
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  if (isUnset(value) || !Number.isFinite(number) || number < 0 || number > 40) throw new Error('报表页边距必须为 0–40 mm')
  return Math.round(number * 10) / 10
}
function normalizeLayout(value: unknown, tab: ReimbursementReportTab, paper: SalaryPrintPaper): ReimbursementReportLayout {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('报表打印设置无效')
  const source = value as Record<string, unknown>
  return { ...normalizeReportPrintProfile(source, getRecommendedReportPrintProfile(reportKind(tab), paper)), paper,
    marginTopBottomMm: marginNumber(source.marginTopBottomMm, REIMBURSE_REPORT_MARGIN_DEFAULT),
    marginSideMm: marginNumber(source.marginSideMm, REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT) }
}
function paperKey(tab: ReimbursementReportTab, printer = reimbursementPrintSettings.reportPrinterName): string {
  return JSON.stringify([printer.trim(), reportKind(tab)])
}
function layoutKey(tab: ReimbursementReportTab, paper: SalaryPrintPaper): string {
  return reportPrintProfileKey(reimbursementPrintSettings.reportPrinterName, reportKind(tab), paper)
}
function snapshotReport(tab: ReimbursementReportTab, paper = appliedPapers[tab]): void {
  const { paper: _paper, ...layout } = normalizeLayout(reimbursementReportLayouts[tab], tab, paper)
  store.reports[layoutKey(tab, paper)] = layout
}
function snapshotVoucher(): void {
  // 预印票据始终按实物 100% 打印；字号倍率不参与票据几何尺寸。
  store.vouchers[voucherPrintProfileKey(reimbursementPrintSettings.voucherPrinterName, 'reimbursement')] =
    { ...normalizeVoucherPrintProfile(reimbursementVoucherLayout, getRecommendedVoucherPrintProfile('reimbursement')), fontScale: 1 }
}
function applyReport(tab: ReimbursementReportTab, selected?: SalaryPrintPaper): void {
  const paper = selected ?? store.selectedPapers[paperKey(tab)] ?? 'a4'
  const saved = store.reports[layoutKey(tab, paper)]
  Object.assign(reimbursementReportLayouts[tab], saved ? normalizeLayout(saved, tab, paper) : defaultReportLayout(tab, paper))
  appliedPapers[tab] = paper
}
function applyVoucher(): void {
  const saved = store.vouchers[voucherPrintProfileKey(reimbursementPrintSettings.voucherPrinterName, 'reimbursement')]
  Object.assign(reimbursementVoucherLayout, normalizeVoucherPrintProfile(saved, getRecommendedVoucherPrintProfile('reimbursement')), { fontScale: 1 })
}
function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + '无效')
  return value as Record<string, unknown>
}
function readStore(text: string): LayoutStore {
  const value = record(JSON.parse(text), '报账打印设置')
  if (value.version !== 1) throw new Error('报账打印设置版本不受支持')
  const reports: LayoutStore['reports'] = {}
  for (const [key, entry] of Object.entries(record(value.reports, '报表设置'))) {
    const parts: unknown = JSON.parse(key)
    if (!Array.isArray(parts) || parts.length !== 3 || typeof parts[0] !== 'string' ||
      !['reimbursement-detail', 'reimbursement-import'].includes(parts[1]) || !['small', 'a4'].includes(parts[2])) throw new Error('报表设置标识无效')
    const { paper: _paper, ...layout } = normalizeLayout(entry, parts[1] === 'reimbursement-detail' ? 'detail' : 'import', parts[2])
    reports[key] = layout
  }
  const vouchers: LayoutStore['vouchers'] = {}
  for (const [key, entry] of Object.entries(record(value.vouchers, '凭证设置'))) {
    const parts: unknown = JSON.parse(key)
    if (!Array.isArray(parts) || parts.length !== 2 || typeof parts[0] !== 'string' || parts[1] !== 'reimbursement') throw new Error('凭证设置标识无效')
    vouchers[key] = { ...normalizeVoucherPrintProfile(entry, getRecommendedVoucherPrintProfile('reimbursement')), fontScale: 1 }
  }
  const selectedPapers: LayoutStore['selectedPapers'] = {}
  for (const [key, paper] of Object.entries(record(value.selectedPapers, '报表纸张设置'))) {
    const parts: unknown = JSON.parse(key)
    if (!Array.isArray(parts) || parts.length !== 2 || typeof parts[0] !== 'string' ||
      !['reimbursement-detail', 'reimbursement-import'].includes(parts[1]) || (paper !== 'a4' && paper !== 'small')) throw new Error('报表纸张设置无效')
    selectedPapers[key] = paper
  }
  return { version: 1, reports, vouchers, selectedPapers }
}
function migrateLegacy(saved: Record<string, string>): LayoutStore {
  const result: LayoutStore = { version: 1, reports: {}, vouchers: {}, selectedPapers: {} }
  for (const tab of ['detail', 'import'] as const) {
    const { paper: _paper, ...base } = defaultReportLayout(tab, 'a4')
    const layout = { ...base,
      offsetXmm: legacyNumber(saved[REIMBURSE_REPORT_OFFSET_X_KEY], 0, -30, 30),
      offsetYmm: legacyNumber(saved[REIMBURSE_REPORT_OFFSET_Y_KEY], 0, -30, 30),
      scalePercent: legacyNumber(saved[REIMBURSE_REPORT_SCALE_KEY], 100, 10, 200),
      marginTopBottomMm: legacyNumber(saved[REIMBURSE_REPORT_MARGIN_KEY], REIMBURSE_REPORT_MARGIN_DEFAULT, 0, 40),
      marginSideMm: legacyNumber(saved[REIMBURSE_REPORT_SIDE_MARGIN_KEY], REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT, 0, 40) }
    result.reports[layoutKey(tab, 'a4')] = layout
    result.selectedPapers[paperKey(tab)] = 'a4'
  }
  result.vouchers[voucherPrintProfileKey(reimbursementPrintSettings.voucherPrinterName, 'reimbursement')] = {
    ...getRecommendedVoucherPrintProfile('reimbursement'),
    offsetXmm: legacyNumber(saved[REIMBURSE_VOUCHER_OFFSET_X_KEY], 0, -30, 30),
    offsetYmm: legacyNumber(saved[REIMBURSE_VOUCHER_OFFSET_Y_KEY], 0, -30, 30),
  }
  return result
}

export const reimbursementVoucherPrintStyle = computed(() => ({
  '--voucher-offset-x': `${reimbursementVoucherLayout.offsetXmm}mm`,
  '--voucher-offset-y': `${reimbursementVoucherLayout.offsetYmm}mm`,
  '--voucher-font': reportFontCss(reimbursementVoucherLayout.fontFamily, 'SimSun, "宋体", serif'),
}))
export function reimbursementReportStyle(tab: ReimbursementReportTab): Record<string, string> {
  const layout = reimbursementReportLayouts[tab]
  return { '--report-offset-x': `${layout.offsetXmm}mm`, '--report-offset-y': `${layout.offsetYmm}mm`,
    '--report-margin': `${layout.marginTopBottomMm}mm`, '--report-side-margin': `${layout.marginSideMm}mm`,
    '--report-scale': String(layout.scalePercent / 100),
    '--report-font': reportFontCss(layout.fontFamily, 'SimSun, "宋体", serif'),
    '--report-area-height': layout.paper === 'small' ? '130mm' : '297mm' }
}
// 保留原有公开别名，两个入口仍共用同一份明细设置。
export const reimbursementReportPrintStyle = computed(() => reimbursementReportStyle('detail'))
export const reimbursementImportPrintStyle = computed(() => reimbursementReportStyle('import'))

export function reimbursementPrinterLabel(printer: PrinterSummary): string {
  const label = printer.displayName && printer.displayName !== printer.name ? `${printer.displayName} (${printer.name})` : printer.name
  return printer.isDefault ? `${label} [默认]` : label
}
export function reimbursementPrintPrinterLabel(tab: ReimbursementPrintTab): string { return tab === 'voucher' ? '票据打印机' : '报表打印机' }

export async function loadReimbursementPrintOptions(force = false): Promise<void> {
  if (loading) return loading
  if (reimbursementPrintReady.value && !force) return
  loading = (async () => {
    try {
      await saveQueue
      const [printerRes, settingsRes] = await Promise.all([
        window.api.print.listPrinters(),
        window.api.settings.getBatch([
          REIMBURSE_REPORT_PRINTER_KEY, REIMBURSE_VOUCHER_PRINTER_KEY, REIMBURSE_VOUCHER_OFFSET_X_KEY,
          REIMBURSE_VOUCHER_OFFSET_Y_KEY, REIMBURSE_REPORT_OFFSET_X_KEY, REIMBURSE_REPORT_OFFSET_Y_KEY,
          REIMBURSE_REPORT_MARGIN_KEY, REIMBURSE_REPORT_SCALE_KEY, REIMBURSE_REPORT_SIDE_MARGIN_KEY,
          REIMBURSE_REPORT_A4_FRAME_KEY, REIMBURSE_LAYOUT_PROFILES_KEY,
        ]),
      ])
      if (!printerRes.success) throw new Error(printerRes.error || '读取打印机失败')
      if (!settingsRes.success) throw new Error(settingsRes.error || '读取报账打印设置失败')
      reimbursementPrinters.value = printerRes.data || []
      const saved = settingsRes.data || {}
      const defaultPrinter = reimbursementPrinters.value.find((printer) => printer.isDefault)?.name || ''
      reimbursementPrintSettings.reportPrinterName = saved[REIMBURSE_REPORT_PRINTER_KEY] || defaultPrinter
      reimbursementPrintSettings.voucherPrinterName = saved[REIMBURSE_VOUCHER_PRINTER_KEY] || defaultPrinter
      store = saved[REIMBURSE_LAYOUT_PROFILES_KEY] ? readStore(saved[REIMBURSE_LAYOUT_PROFILES_KEY]) : migrateLegacy(saved)
      applyReport('detail'); applyReport('import'); applyVoucher()
      reimbursementShowA4Frame.value = saved[REIMBURSE_REPORT_A4_FRAME_KEY] !== '0'
      reimbursementPrintReady.value = true
      reimbursementPrintError.value = ''
    } catch (error) {
      reimbursementPrintReady.value = false
      reimbursementPrintError.value = (error as Error).message
      ElMessage.error('读取打印设置失败：' + reimbursementPrintError.value)
    }
  })()
  try { await loading } finally { loading = undefined }
}
function assertReady(): void {
  if (!reimbursementPrintReady.value) throw new Error(reimbursementPrintError.value || '打印设置尚未加载完成')
}
async function persistStore(): Promise<void> {
  const payload = JSON.stringify(store)
  const operation = saveQueue.then(async () => {
    const response = await window.api.settings.set(REIMBURSE_LAYOUT_PROFILES_KEY, payload)
    if (!response.success) throw new Error(response.error || '保存报账打印设置失败')
  })
  // 只复位队列以允许下一次重试；当前调用仍等待 operation 并向用户报告保存错误。
  saveQueue = operation.catch(() => undefined)
  await operation
}
function reportSaveError(error: unknown): void {
  reimbursementPrintError.value = (error as Error).message
  ElMessage.error('保存打印设置失败：' + reimbursementPrintError.value)
}
export async function saveReimbursementA4Frame(): Promise<void> {
  const result = await window.api.settings.set(REIMBURSE_REPORT_A4_FRAME_KEY, reimbursementShowA4Frame.value ? '1' : '0')
  if (!result.success) reportSaveError(new Error(result.error || '保存预览设置失败'))
}
export async function saveReimbursementPrinter(kind: 'report' | 'voucher'): Promise<void> {
  try {
    assertReady()
    // 换打印机先取它自己的布局，不能把旧机的偏移保存到新机。
    if (kind === 'report') { applyReport('detail'); applyReport('import') } else applyVoucher()
    await persistStore()
    const key = kind === 'voucher' ? REIMBURSE_VOUCHER_PRINTER_KEY : REIMBURSE_REPORT_PRINTER_KEY
    const name = kind === 'voucher' ? reimbursementPrintSettings.voucherPrinterName : reimbursementPrintSettings.reportPrinterName
    const result = await window.api.settings.set(key, name)
    if (!result.success) throw new Error(result.error || '保存打印机失败')
    reimbursementPrintError.value = ''
  } catch (error) { reportSaveError(error) }
}
export async function saveReimbursementPrintLayout(tab: ReimbursementPrintTab = 'detail'): Promise<void> {
  try {
    assertReady()
    if (tab === 'voucher') snapshotVoucher()
    else {
      const normalized = normalizeLayout(reimbursementReportLayouts[tab], tab, appliedPapers[tab])
      Object.assign(reimbursementReportLayouts[tab], normalized)
      snapshotReport(tab)
      store.selectedPapers[paperKey(tab)] = normalized.paper
    }
    await persistStore()
    reimbursementPrintError.value = ''
  } catch (error) { reportSaveError(error) }
}
export async function changeReimbursementReportPaper(tab: ReimbursementReportTab): Promise<void> {
  try {
    assertReady()
    const nextPaper = reimbursementReportLayouts[tab].paper
    if (nextPaper !== 'a4' && nextPaper !== 'small') throw new Error('报表纸张设置无效')
    snapshotReport(tab)
    applyReport(tab, nextPaper)
    store.selectedPapers[paperKey(tab)] = nextPaper
    await persistStore()
    reimbursementPrintError.value = ''
  } catch (error) { reportSaveError(error) }
}
export async function resetReimbursementPrintLayout(tab: ReimbursementPrintTab = 'detail'): Promise<void> {
  if (tab === 'voucher') Object.assign(reimbursementVoucherLayout, getRecommendedVoucherPrintProfile('reimbursement'))
  else Object.assign(reimbursementReportLayouts[tab], defaultReportLayout(tab, reimbursementReportLayouts[tab].paper))
  await saveReimbursementPrintLayout(tab)
}

const previewControllers = new Map<HTMLElement, ReimbursementReportPreviewController>()
export const vReimbursementPrintPreview: Directive<HTMLElement, ReimbursementReportTab> = {
  mounted(root, binding) {
    const controller = createReimbursementReportPreview(root, () => reimbursementReportLayouts[binding.value])
    previewControllers.set(root, controller)
    void loadReimbursementPrintOptions().then(() => controller.refresh())
  },
  updated(root) { void previewControllers.get(root)?.refresh() },
  unmounted(root) { previewControllers.get(root)?.dispose(); previewControllers.delete(root) },
}
function buildPrintRequest(tab: ReimbursementPrintTab): PrintRequest {
  return { printerName: tab === 'voucher' ? reimbursementPrintSettings.voucherPrinterName : reimbursementPrintSettings.reportPrinterName,
    scaleFactor: 100, pageSize: tab === 'voucher' ? { width: 230000, height: 132000 } : { width: 210000, height: 297000 } }
}
function installPrintPageStyle(tab: ReimbursementPrintTab): () => void {
  const style = document.createElement('style')
  style.id = 'reimbursement-print-page'
  style.textContent = `@media print {
    @page { size: ${tab === 'voucher' ? '230mm 132mm' : 'A4 portrait'}; margin: 0; }
    .reimburse-print-root { display: none !important; }
    .reimburse-print-root.reimbursement-print-active { display: block !important; }
  }`
  document.head.appendChild(style)
  return () => style.remove()
}
function validateVoucher(root: HTMLElement): void {
  const sheet = root.querySelector<HTMLElement>('.voucher-template-sheet')
  if (!sheet) throw new Error('未找到凭证打印内容')
  const page = sheet.getBoundingClientRect()
  const fields = [...sheet.querySelectorAll<HTMLElement>('.voucher-template-field')]
  for (const field of fields) {
    if (!field.textContent?.trim()) continue
    const bounds = field.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(field)
    const text = range.getBoundingClientRect()
    const nextRow = fields.map((other) => other.getBoundingClientRect()).filter((other) =>
      other.top > bounds.top + 1 && other.left < bounds.right && other.right > bounds.left)
      .reduce((bottom, other) => Math.min(bottom, other.top), page.bottom)
    const multilineOverflows = field.classList.contains('voucher-template-field-multiline') && field.scrollHeight > field.clientHeight + 1.5
    if (field.scrollWidth > field.clientWidth + 1.5 || multilineOverflows ||
      text.left < page.left - 1 || text.right > page.right + 1 || text.top < page.top - 1 ||
      text.bottom > Math.min(page.bottom, nextRow) + 1) {
      throw new Error('凭证有文字超出固定栏位或纸张，请调整字体、偏移后重试；本次未发送打印')
    }
  }
}

/** 页面提供当前弹窗的根节点；预览与打印使用同一份已分页 DOM，驱动不再叠加缩放。 */
export async function printReimbursementTab(tab: ReimbursementPrintTab, root?: HTMLElement | null): Promise<void> {
  if (reimbursementPrinting.value) return
  reimbursementPrinting.value = true
  let removePageStyle: (() => void) | undefined
  try {
    await loadReimbursementPrintOptions()
    assertReady()
    await saveQueue
    if (reimbursementPrintError.value) throw new Error(reimbursementPrintError.value)
    const request = buildPrintRequest(tab)
    if (!request.printerName) throw new Error(`请先选择${reimbursementPrintPrinterLabel(tab)}`)
    if (!root || !root.isConnected) throw new Error('请先打开需要打印的报表')
    await ensurePrintFontAvailable(tab === 'voucher' ? reimbursementVoucherLayout.fontFamily : reimbursementReportLayouts[tab].fontFamily)
    await document.fonts.ready
    await nextTick()
    if (!root.isConnected || !root.getClientRects().length) throw new Error('打印窗口已关闭或当前报表不可见，请重新打开后打印')
    if (tab === 'voucher') validateVoucher(root)
    else {
      const preview = previewControllers.get(root)
      if (!preview) throw new Error('报表预览尚未准备完成')
      const result = await preview.refresh()
      if (result.error) throw new Error(result.error)
      if (!result.pageCount) throw new Error('报表没有可打印的页面')
    }
    root.classList.add('reimbursement-print-active')
    removePageStyle = installPrintPageStyle(tab)
    await nextTick()
    const result = await window.api.print.currentView(request)
    if (!result.success) throw new Error(result.error || '打印失败')
    ElMessage.success('已发送到打印机')
  } catch (error) { ElMessage.error((error as Error).message) }
  finally { removePageStyle?.(); root?.classList.remove('reimbursement-print-active'); reimbursementPrinting.value = false }
}
