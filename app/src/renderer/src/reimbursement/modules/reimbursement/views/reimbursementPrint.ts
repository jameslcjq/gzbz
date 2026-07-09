import { nextTick, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { PrinterSummary, PrintRequest } from '../../../../shared/types/ipc'
import { REIMBURSE_REPORT_PRINTER_KEY, REIMBURSE_VOUCHER_PRINTER_KEY } from './invoiceListHelpers'

// 报账报表/凭证打印的共享逻辑：发票登记的报账弹窗和已报销档案的批次报表弹窗共用，永不分叉。
// 打印机选择持久化在 settings（两个页面读写同两个键），模块级单例状态让两处联动。

export type ReimbursementPrintTab = 'detail' | 'voucher' | 'import'

export const reimbursementPrinters = ref<PrinterSummary[]>([])
const printSettingsLoaded = ref(false)
export const reimbursementPrintSettings = reactive({
  reportPrinterName: '',
  voucherPrinterName: '',
})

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
    window.api.settings.getBatch([REIMBURSE_REPORT_PRINTER_KEY, REIMBURSE_VOUCHER_PRINTER_KEY]),
  ])
  if (printerRes.success) {
    reimbursementPrinters.value = printerRes.data || []
  }
  if (settingsRes.success) {
    reimbursementPrintSettings.reportPrinterName = settingsRes.data?.[REIMBURSE_REPORT_PRINTER_KEY] || ''
    reimbursementPrintSettings.voucherPrinterName = settingsRes.data?.[REIMBURSE_VOUCHER_PRINTER_KEY] || ''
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
    scaleFactor: 100,
  }
}

function installVoucherPrintPageStyle(): () => void {
  const style = document.createElement('style')
  style.id = 'reimbursement-voucher-print-page'
  style.textContent = `
@media print {
  @page {
    size: 230mm 132mm;
    margin: 0;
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
  let removeVoucherStyle: (() => void) | undefined
  if (tab === 'voucher') {
    removeVoucherStyle = installVoucherPrintPageStyle()
  }
  try {
    await nextTick()
    const res = await window.api.print.currentView(request)
    if (!res.success) {
      ElMessage.error('打印失败: ' + res.error)
      return
    }
    ElMessage.success('已发送到打印机')
  } finally {
    removeVoucherStyle?.()
  }
}
