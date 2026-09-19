/**
 * 开票日期的录入与规范化。
 *
 * 存库一律是 `YYYY-MM-DD`——扫码/OCR 进来的票本来就是这个格式，手工录的必须跟它一致，
 * 否则第 4 层软查重（收款人 + 开票日期 + 金额，见 invoiceDedup.ts）等值比不上，
 * 等于白填。
 *
 * 录入侧允许敲 **8 位数字**（20260915）：日历控件要点好几下，一叠票录下来太慢；
 * 8 位数字是键盘连打，比 20 位的发票号码短得多，错的概率也低一个量级。
 * 顺手也认 `2026-09-15` / `2026/9/15` / `2026.9.15` / `2026年9月15日`，
 * 以及 Excel 里的日期单元格（Date 对象或序列号）——工作簿导入和手工录入共用这一份，
 * 免得两边对"什么算合法日期"有不同看法。
 *
 * 认不出来一律返回 undefined，由调用方决定是拦下还是留空，**绝不猜**：
 * 猜错的日期比没有日期更坏——它会让查重给出一个错误的"不重复"结论。
 */

/** 规范化后的存库格式。 */
export type NormalizedInvoiceDate = string

export type InvoiceDateRejection =
  | 'empty'
  | 'unrecognized'
  | 'invalid-calendar'
  | 'too-old'
  | 'future'

export type InvoiceDateParseResult =
  | { ok: true; value: NormalizedInvoiceDate }
  | { ok: false; reason: InvoiceDateRejection; message: string }

/** 早于这个年份的开票日期基本是敲错了（把 2026 敲成 1026 之类）。 */
const EARLIEST_YEAR = 2000

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** Excel 序列号 → 日期。以 1899-12-30 为原点（Excel 的 1900 闰年 bug 已含在内）。 */
function fromExcelSerial(serial: number): { year: number; month: number; day: number } | undefined {
  if (!Number.isFinite(serial) || serial <= 0 || serial > 2958465) return undefined
  const date = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

function pickParts(value: unknown): { year: number; month: number; day: number } | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return { year: value.getFullYear(), month: value.getMonth() + 1, day: value.getDate() }
  }
  if (typeof value === 'number') {
    // 8 位整数当日期读（20260915）；其余按 Excel 序列号。
    if (value >= 19000101 && value <= 99991231) {
      const text = String(Math.trunc(value))
      return { year: Number(text.slice(0, 4)), month: Number(text.slice(4, 6)), day: Number(text.slice(6, 8)) }
    }
    return fromExcelSerial(value)
  }

  const raw = String(value ?? '').trim()
  if (!raw) return undefined

  const digitsOnly = raw.replace(/\D/g, '')
  // 纯 8 位数字：20260915
  if (/^\d{8}$/.test(raw)) {
    return { year: Number(raw.slice(0, 4)), month: Number(raw.slice(4, 6)), day: Number(raw.slice(6, 8)) }
  }
  // 2026-09-15 / 2026/9/15 / 2026.9.15 / 2026年9月15日
  const separated = raw.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/)
  if (separated) {
    return { year: Number(separated[1]), month: Number(separated[2]), day: Number(separated[3]) }
  }
  // 单元格被读成纯数字字符串的 Excel 序列号
  if (/^\d{1,5}$/.test(digitsOnly) && digitsOnly === raw) {
    return fromExcelSerial(Number(raw))
  }
  return undefined
}

/** 日历上真实存在吗（挡住 2 月 30 日、13 月这类）。 */
function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

/**
 * 把各种写法的开票日期规范成 `YYYY-MM-DD`。
 *
 * @param value 用户敲的 8 位数字、常见日期写法，或 Excel 单元格值
 * @param today 判断"未来日期"的基准，默认取当天（传入便于测试）
 */
export function parseInvoiceDate(value: unknown, today: Date = new Date()): InvoiceDateParseResult {
  if (value === null || value === undefined || String(value).trim() === '') {
    return { ok: false, reason: 'empty', message: '请填写开票日期（8 位数字，如 20260915）' }
  }

  const parts = pickParts(value)
  if (!parts) {
    return { ok: false, reason: 'unrecognized', message: '开票日期认不出来，请填 8 位数字，如 20260915' }
  }
  if (!isRealDate(parts.year, parts.month, parts.day)) {
    return { ok: false, reason: 'invalid-calendar', message: `开票日期 ${String(value).trim()} 不是一个真实存在的日期` }
  }
  if (parts.year < EARLIEST_YEAR) {
    return { ok: false, reason: 'too-old', message: `开票日期 ${parts.year} 年过早，请确认是否敲错年份` }
  }

  const normalized = `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
  const todayText = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
  if (normalized > todayText) {
    return { ok: false, reason: 'future', message: `开票日期 ${normalized} 晚于今天，请确认是否敲错` }
  }
  return { ok: true, value: normalized }
}

/** 只要规范化后的值，认不出返回 undefined。用于不需要区分失败原因的场合。 */
export function normalizeInvoiceDate(value: unknown, today: Date = new Date()): string | undefined {
  const result = parseInvoiceDate(value, today)
  return result.ok ? result.value : undefined
}

/**
 * 这张发票有没有开票日期——也就是**有没有查重保护**。
 *
 * 空的开票日期只有一种含义：第 4 层软查重的三要素缺一，这张票不参与重复检查。
 * 不管是手工录入时勾了「日期不清」，还是从工作簿里带进来就是空的，后果完全一样，
 * 所以界面上也应该显示成同一件事，不需要额外的标记列。
 */
export function hasInvoiceDedupCover(invoiceDate: unknown): boolean {
  return String(invoiceDate ?? '').trim() !== ''
}
