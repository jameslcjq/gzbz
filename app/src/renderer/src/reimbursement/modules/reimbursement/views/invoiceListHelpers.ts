
import type { CSSProperties } from 'vue'

// invoiceListHelpers：从组件抽出的纯工具/常量/类型（无响应式依赖）。
// 发票登记页与已归档发票页共用这里的实现——两页的凭证套打打在同一张凭证纸上，
// 各存一份坐标和格式化只会打出两种版式。

export function stepLabel(s: string): string {
  return ({ qr: 'QR码', local_ocr: '本地OCR', baidu_ocr: '百度云OCR', platform_verify: '平台验证', pdf: 'PDF解析', ofd: 'OFD解析' } as any)[s] || s
}

export function statusLabel(s: string): string {
  return ({ success: '✓ 成功', partial: '⚠ 部分识别', fail: '✗ 失败', not_called: '— 未调用', quota_exhausted: '⊘ 配额不足' } as any)[s] || s
}

export function amountSourceLabel(s: string): string {
  return ({
    qr: 'QR码确认',
    structured: '结构化(PDF/OFD)',
    // ocr_* 仅用于显示历史记录（OCR 已移除，不再产生新值，保留以读旧数据）
    ocr_local: '本地OCR',
    ocr_baidu: '百度OCR',
    ocr_cross: '双OCR交叉确认 ✓',
    platform: '平台验证',
    manual: '人工确认',
  } as any)[s] || s
}

export function amountSourceTagType(s: string): 'primary' | 'success' | 'warning' | 'info' | 'danger' {
  return s === 'ocr_cross' || s === 'qr' ? 'success' : (s === 'manual' ? 'warning' : 'info')
}

export function valuesEqualForDisplay(a: any, b: any): boolean {
  if (a == null || a === '' || b == null || b === '') return false
  const na = Number(String(a).replace(/[¥￥,\s]/g, ''))
  const nb = Number(String(b).replace(/[¥￥,\s]/g, ''))
  if (Number.isFinite(na) && Number.isFinite(nb)) return Math.abs(na - nb) <= 0.01
  return String(a).trim() === String(b).trim()
}

export const VOUCHER_TEMPLATE_DPI = 96

export const REIMBURSE_REPORT_PRINTER_KEY = 'reimbursement.print.reportPrinterName'

export const REIMBURSE_VOUCHER_PRINTER_KEY = 'reimbursement.print.voucherPrinterName'

// 打印偏移与页边距（毫米）。凭证按票据实物对位，报表按打印机走纸偏差微调。
export const REIMBURSE_VOUCHER_OFFSET_X_KEY = 'reimbursement.print.voucherOffsetX'

export const REIMBURSE_VOUCHER_OFFSET_Y_KEY = 'reimbursement.print.voucherOffsetY'

export const REIMBURSE_REPORT_OFFSET_X_KEY = 'reimbursement.print.reportOffsetX'

export const REIMBURSE_REPORT_OFFSET_Y_KEY = 'reimbursement.print.reportOffsetY'

export const REIMBURSE_REPORT_MARGIN_KEY = 'reimbursement.print.reportMargin'

export const REIMBURSE_REPORT_SCALE_KEY = 'reimbursement.print.reportScale'

export const REIMBURSE_REPORT_SIDE_MARGIN_KEY = 'reimbursement.print.reportSideMargin'

export const REIMBURSE_REPORT_A4_FRAME_KEY = 'reimbursement.print.showA4Frame'

// 报账明细是交出去归档的表，左右各留 2cm 才压得住页面。
export const REIMBURSE_REPORT_SIDE_MARGIN_DEFAULT = 20

export const REIMBURSE_REPORT_MARGIN_DEFAULT = 12

export const COMMON_SUBJECT_LIMIT = 8

export const MORE_SUBJECT_VALUE = '__more_subjects__'

export function pxToTemplateMm(px: number) {
  return px / VOUCHER_TEMPLATE_DPI * 25.4
}

export type VoucherTemplateItem = {
  id: string
  field: string
  format: string
  left: number
  top: number
  width: number
  height: number
  fontSize: number
  alignment?: 0 | 1 | 2
  multiline?: boolean
}

// 凭证套打坐标：按凭证纸实物对位量出来的，发票登记页与已归档发票页必须用同一份。
export const reimbursementVoucherTemplateItems: VoucherTemplateItem[] = [
  { id: 'actual-accounting', field: '实际付款金额', format: '会计专用', left: 490, top: 317.22046, width: 100, height: 16, fontSize: 11 },
  { id: 'actual-upper', field: '实际付款金额', format: '大写金额', left: 250, top: 317.22046, width: 230, height: 16, fontSize: 11 },
  { id: 'payment-order-accounting', field: '支付令', format: '会计专用', left: 490, top: 351.22046, width: 100, height: 16, fontSize: 11 },
  { id: 'payment-order-upper', field: '支付令', format: '大写金额', left: 250, top: 351.22046, width: 230, height: 16, fontSize: 11 },
  { id: 'subjects', field: '科目', format: '无', left: 603, top: 246.22047, width: 200, height: 225, fontSize: 11, multiline: true },
  { id: 'unpaid-upper', field: '未付款金额', format: '大写金额', left: 250, top: 287.22046, width: 230, height: 16, fontSize: 11 },
  { id: 'unpaid-accounting', field: '未付款金额', format: '会计专用', left: 490, top: 287.22046, width: 100, height: 16, fontSize: 11 },
  { id: 'reimburse-upper', field: '报销金额', format: '大写金额', left: 250, top: 192.22047, width: 230, height: 16, fontSize: 11 },
  { id: 'reimburse-accounting', field: '报销金额', format: '会计专用', left: 490, top: 192.22047, width: 100, height: 16, fontSize: 11 },
  { id: 'month', field: '报账单位', format: '当前月', left: 482, top: 133.22047, width: 35, height: 16, fontSize: 11 },
  { id: 'day', field: '报账单位', format: '当前日', left: 530, top: 133.22047, width: 35, height: 16, fontSize: 11 },
  { id: 'year', field: '报账单位', format: '当前年', left: 415, top: 133.22047, width: 35, height: 16, fontSize: 11 },
  { id: 'unit', field: '报账单位', format: '无', left: 160, top: 133.22047, width: 140, height: 16, fontSize: 11 },
]

export function voucherTemplateItemStyle(item: VoucherTemplateItem) {
  const textAlign: CSSProperties['textAlign'] = item.alignment === 1 ? 'center' : item.alignment === 2 ? 'right' : 'left'
  return {
    left: `${pxToTemplateMm(item.left)}mm`,
    top: `${pxToTemplateMm(item.top)}mm`,
    width: `${pxToTemplateMm(item.width)}mm`,
    height: `${pxToTemplateMm(item.height)}mm`,
    fontSize: `${item.fontSize}pt`,
    textAlign,
  } satisfies CSSProperties
}

/** 单元格文本。日期取调用页自己的单据日期（登记页取报账包、归档页取批次报表）。 */
export function voucherTemplateItemText(
  item: VoucherTemplateItem,
  dateText: string,
  voucherData: Record<string, string>
): string {
  if (item.format === '当前年' || item.format === '当前月' || item.format === '当前日') {
    const parts = getDateParts(dateText)
    if (item.format === '当前年') return parts.year
    if (item.format === '当前月') return parts.month
    return parts.day
  }
  const value = voucherData[item.field] || ''
  return convertVoucherValueByFormat(value, item.format)
}

export function formatCurrency(value: any) {
  const n = Number(value || 0)
  return `¥${Number.isFinite(n) ? n.toFixed(2) : '0.00'}`
}

// 打印表里的金额：纯数字，不带 ¥。屏幕上的汇总仍用 formatCurrency 带符号。
export function formatAmount(value: any) {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n.toFixed(2) : '0.00'
}

export function formatImportCell(row: Record<string, any>, header: string) {
  const value = row?.[header]
  if (header.includes('金额') || header.includes('实际付款')) {
    const n = Number(value || 0)
    return Number.isFinite(n) ? n.toFixed(2) : '0.00'
  }
  return value ?? ''
}

/** 实际收款人：垫付走报销人，其余走收款方，最后兜底到销方。 */
export function displayActualPayee(row?: {
  payee_type?: string | null
  payee_name?: string | null
  reimburser_name?: string | null
  seller_name?: string | null
} | null): string {
  if (!row) return '-'
  return row.payee_type === 'advance'
    ? (row.reimburser_name || row.payee_name || '-')
    : (row.payee_name || row.seller_name || '-')
}

export function getDateParts(dateText: string) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? new Date(`${dateText}T00:00:00`) : new Date()
  return {
    year: String(d.getFullYear()),
    month: String(d.getMonth() + 1),
    day: String(d.getDate()),
  }
}

export function buildExpenseSubjectSummary(rows: any[], total: number) {
  const lines = rows
    .filter(row => row?.reimbursementSubject && Number(row?.amount || 0) > 0)
    .map(row => `${row.reimbursementSubject} ${formatGridAmount(row.amount)}`)
  if (lines.length) lines.push(`汇总 ${formatGridAmount(total)}`)
  return lines.join('\n')
}

export function formatGridAmount(value: any) {
  const n = Number(value || 0)
  if (!Number.isFinite(n) || n === 0) return ''
  return Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}

export function convertVoucherValueByFormat(value: string, format: string) {
  if (!value || !format || format === '无') return value
  if (format === '大写金额' || format === '支票大写金额' || format === '24' || format === '1') {
    return toUpperMoney(value)
  }
  if (format === '会计专用' || format === '货币数字' || format === '4') {
    return toAccountingMoney(value)
  }
  return value
}

export const UPPER_DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']

export function toAccountingMoney(value: string) {
  const n = Number(String(value).replace(/[¥￥,\s]/g, ''))
  if (!Number.isFinite(n)) return value
  return `¥${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function toUpperMoney(value: string) {
  const n = Number(String(value).replace(/[¥￥,\s]/g, ''))
  if (!Number.isFinite(n)) return value
  if (n === 0) return '零元整'
  const negative = n < 0
  const amount = Math.abs(Math.round(n * 100) / 100)
  const intPart = Math.floor(amount)
  const cents = Math.round((amount - intPart) * 100)
  const jiao = Math.floor(cents / 10)
  const fen = cents % 10
  let text = negative ? '负' : ''
  if (intPart > 0) text += `${convertUpperInteger(intPart)}元`
  if (jiao > 0) {
    text += `${UPPER_DIGITS[jiao]}角`
  } else if (intPart > 0 && fen > 0) {
    text += '零'
  }
  text += fen > 0 ? `${UPPER_DIGITS[fen]}分` : '整'
  return text
}

export function convertUpperInteger(value: number) {
  const yi = Math.floor(value / 100000000)
  const wan = Math.floor((value % 100000000) / 10000)
  const rest = value % 10000
  let text = ''
  if (yi > 0) {
    text += `${convertUpperFour(yi)}亿`
    if (wan === 0 && rest > 0) text += '零'
    else if (wan > 0 && wan < 1000) text += '零'
  }
  if (wan > 0) {
    text += `${convertUpperFour(wan)}万`
    if (rest > 0 && rest < 1000) text += '零'
  }
  if (rest > 0) text += convertUpperFour(rest)
  return text || '零'
}

export function convertUpperFour(value: number) {
  const qian = Math.floor(value / 1000)
  const bai = Math.floor((value % 1000) / 100)
  const shi = Math.floor((value % 100) / 10)
  const ge = value % 10
  let text = ''
  if (qian > 0) text += `${UPPER_DIGITS[qian]}仟`
  if (bai > 0) text += `${UPPER_DIGITS[bai]}佰`
  else if (qian > 0 && (shi > 0 || ge > 0)) text += '零'
  if (shi > 0) text += `${UPPER_DIGITS[shi]}拾`
  else if ((qian > 0 || bai > 0) && ge > 0 && !text.endsWith('零')) text += '零'
  if (ge > 0) text += UPPER_DIGITS[ge]
  return text
}
