import { parseInvoiceDate } from './invoiceDate'
export { defaultInvoiceSubjectSummary, shouldReplaceInvoiceSubjectSummary } from './invoiceSubjectSummary'
export const registrationFields = ['payee_type','payee_name','payee_bank','payee_account','reimburser_name','pay_amount','summary','notes'] as const
export function validateRegistration(values: Record<string, unknown>): Record<string, unknown> {
  const result = { ...values }
  if (!['vendor','advance'].includes(String(result.payee_type))) throw Error('请选择直接支付或个人垫付')
  for (const field of registrationFields) if (field !== 'pay_amount' && result[field] != null && (typeof result[field] !== 'string' || String(result[field]).length > 4000)) throw Error(`登记字段格式无效：${field}`)
  for (const [field,label] of [['payee_name','收款人'],['account_subject','记账科目'],['summary','摘要']]) if (typeof result[field] !== 'string' || !String(result[field]).trim()) throw Error(`请填写${label}`)
  const amount = result.pay_amount
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1e12 || Math.abs(amount*100-Math.round(amount*100))>0.0001) throw Error('支付金额须大于零且最多两位小数')
  const date = parseInvoiceDate(result.issue_date)
  if (!date.ok) throw Error(date.message)
  result.issue_date = date.value
  if (result.payee_type === 'advance') {
    if (typeof result.reimburser_name !== 'string' || !result.reimburser_name.trim()) throw Error('请填写垫付人')
    if (String(result.payee_name).trim() !== result.reimburser_name.trim()) throw Error('个人垫付的实际收款人须与垫付人一致')
  } else if (result.reimburser_name) throw Error('直接支付不能保留垫付人')
  return result
}
export function registrationDuplicateKey(values: Record<string, unknown>): string {
  const date = parseInvoiceDate(values.issue_date)
  return date.ok && typeof values.pay_amount === 'number' && values.payee_name ? JSON.stringify([String(values.payee_name).trim(),date.value,Math.round(values.pay_amount*100)]) : ''
}
