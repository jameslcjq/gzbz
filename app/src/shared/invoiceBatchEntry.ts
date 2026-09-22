import { defaultInvoiceSubjectSummary, shouldReplaceInvoiceSubjectSummary } from './invoiceSubjectSummary'
import { parseInvoiceDate } from './invoiceDate'

export interface InvoiceEntryRow {
  reimbursement_subject: string
  dept_eco_class?: string
  pay_amount?: number
  summary: string
  invoice_no: string
  /** 录入时可以敲 8 位数字；保存前由 parseInvoiceDate 规范成 YYYY-MM-DD。必填。 */
  invoice_date: string
  notes: string
  savedId?: number
  error?: string
}

export interface InvoiceEntryCommon {
  payee_name: string
  payee_bank: string
  payee_account: string
}

export interface InvoiceEntrySubject {
  id: number
  name: string
  default_summary?: string
  dept_eco_class?: string
}

export function changeInvoiceEntrySubject(row: InvoiceEntryRow, nextSubject: string, subjects: InvoiceEntrySubject[]) {
  const previous = subjects.find(subject => subject.name === row.reimbursement_subject)
  const next = subjects.find(subject => subject.name === nextSubject)
  if (shouldReplaceInvoiceSubjectSummary(row.summary, row.reimbursement_subject, nextSubject,
    previous?.default_summary || defaultInvoiceSubjectSummary(row.reimbursement_subject))) {
    row.summary = next?.default_summary || defaultInvoiceSubjectSummary(nextSubject)
  }
  row.reimbursement_subject = nextSubject
  row.dept_eco_class = next?.dept_eco_class || ''
}

export function invoiceEntryPayload(common: InvoiceEntryCommon, row: InvoiceEntryRow) {
  return {
    payee_name: common.payee_name.trim(), seller_name: common.payee_name.trim(),
    payee_bank: common.payee_bank.trim(), payee_account: common.payee_account.trim(),
    reimbursement_subject: row.reimbursement_subject,
    dept_eco_class: row.dept_eco_class || '',
    payee_type: 'vendor', status: '待报销', invoice_type: '普通发票', verify_status: 'manual',
    invoice_code: '',
    pay_amount: row.pay_amount, summary: row.summary.trim(), invoice_no: row.invoice_no.trim(),
    // 一律是规范化后的 YYYY-MM-DD（开票日期必填，校验已保证能解析）。
    invoice_date: normalizeEntryDate(row) ?? '',
    notes: row.notes.trim()
  }
}

/** 行上的日期规范成 YYYY-MM-DD；认不出返回 undefined（校验会先拦下）。 */
export function normalizeEntryDate(row: InvoiceEntryRow): string | undefined {
  const result = parseInvoiceDate(row.invoice_date)
  return result.ok ? result.value : undefined
}

/**
 * 逐行校验。除了原有的金额/摘要/票号重复，这里还管两件和重复报账直接相关的事：
 *
 * 1. **开票日期必填**（除非明确勾了「日期不清」）。它是第 4 层软查重
 *    「收款人 + 开票日期 + 金额」的鉴别力来源：没有它，key 退化成 收款人+金额，
 *    误报会随历史库线性增长，整套提醒很快就没人看了。
 *
 * 2. **批内行间查重**：同一次录入里，同日期 + 同金额的两行直接拦下。
 *    一叠票录着录着被打断、回来接着录导致重复，是最高发的情形——真实库里那两组
 *    （幸福路小殷便利店 2400、快购达 900）都是同一天同一批次录进去的。
 *    这一条是纯前端、不查库，却挡住了最常见的那种错。
 *    注意这里**不看记账科目**：同一张票计办公费还是维修费都成立，
 *    把科目放进判断会让"两次选了不同科目"的重复漏过去。
 */
export function validateInvoiceEntries(rows: InvoiceEntryRow[]): string[] {
  const numbers = new Map<string, number>()
  const dateAmountKeys = new Map<string, number>()
  return rows.map((row, index) => {
    const number = row.invoice_no.trim()
    const previous = number ? numbers.get(number) : undefined
    if (number) numbers.set(number, index + 1)

    const normalizedDate = normalizeEntryDate(row)
    const amountValid = typeof row.pay_amount === 'number' && Number.isFinite(row.pay_amount)
    const dateAmountKey = normalizedDate && amountValid
      ? `${normalizedDate}|${Math.round((row.pay_amount as number) * 100)}`
      : ''
    const sameDateAmountRow = dateAmountKey ? dateAmountKeys.get(dateAmountKey) : undefined
    if (dateAmountKey) dateAmountKeys.set(dateAmountKey, index + 1)

    if (row.savedId) return ''
    // 开票日期、记账科目、支付金额都是必填（收款人是整批共用字段，由录入组件校验）。
    // 「日期不清」那个例外已于 2026-09-22 取消：留空的票不参与重复报账检查，
    // 而它恰恰是最该被查重保护的那种。
    // 金额必须大于零。**冲销在账务系统做，不在发票登记里录负数**（2026-09-22 确认的业务口径）；
    // 零金额也没有报账意义。以前这里放行零和负数，现在一并拦下。
    if (!amountValid) return '请填写金额'
    if ((row.pay_amount as number) <= 0) return '金额必须大于零（冲销请在账务系统处理）'
    if (!row.reimbursement_subject.trim()) return '请选择记账科目'
    if (!row.summary.trim()) return '请填写摘要'
    const dateResult = parseInvoiceDate(row.invoice_date)
    if (!dateResult.ok) return dateResult.message
    if (previous !== undefined) return `发票号码与第 ${previous} 行重复`
    if (sameDateAmountRow !== undefined) {
      return `与第 ${sameDateAmountRow} 行的开票日期和金额都相同，疑似同一张票录了两遍`
    }
    return ''
  })
}

/** 成功行立即记下编号；修正失败行后再次保存时，只提交尚未保存的行。 */
export async function saveInvoiceEntries(
  rows: InvoiceEntryRow[],
  insert: (row: InvoiceEntryRow) => Promise<{ success: boolean; data?: unknown; error?: string }>
): Promise<number> {
  let saved = 0
  for (const row of rows) {
    if (row.savedId) continue
    row.error = ''
    try {
      const result = await insert(row)
      if (!result.success) {
        row.error = result.error?.includes('invoice_no') ? '该发票号码已存在' : result.error || '保存失败'
        continue
      }
      row.savedId = Number(result.data)
      saved += 1
    } catch (error) {
      row.error = error instanceof Error ? error.message : '保存失败'
    }
  }
  return saved
}
