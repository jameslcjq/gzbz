import { defaultInvoiceSubjectSummary, shouldReplaceInvoiceSubjectSummary } from './invoiceSubjectSummary'

export interface InvoiceEntryRow {
  reimbursement_subject: string
  dept_eco_class?: string
  pay_amount?: number
  summary: string
  invoice_no: string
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
    invoice_date: row.invoice_date || '', notes: row.notes.trim()
  }
}

export function validateInvoiceEntries(rows: InvoiceEntryRow[]): string[] {
  const numbers = new Map<string, number>()
  return rows.map((row, index) => {
    const number = row.invoice_no.trim()
    const previous = number ? numbers.get(number) : undefined
    if (number) numbers.set(number, index + 1)
    if (row.savedId) return ''
    if (typeof row.pay_amount !== 'number' || !Number.isFinite(row.pay_amount)) return '请填写金额'
    if (!row.summary.trim()) return '请填写摘要'
    if (previous !== undefined) return `发票号码与第 ${previous} 行重复`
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
