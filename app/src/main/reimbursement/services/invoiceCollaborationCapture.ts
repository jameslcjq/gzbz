import { registrationFields, validateRegistration } from '../../../shared/invoiceRegistration'
const financeFields = new Set(['invoice_type','invoice_code','invoice_no','issue_date','check_code','total_amount','amount_without_tax','tax_amount','seller_name','seller_tax_no','buyer_name','buyer_tax_no','account_subject','remark',...registrationFields])
const amountFields = new Set(['total_amount','amount_without_tax','tax_amount','pay_amount'])

/** The original network response is retained separately in raw_json. */
export function resolveCollaborationCapture(item: Record<string, any>): Record<string, any> {
  const workflow = item.workflow
  if (workflow === undefined) return item
  if (!workflow || workflow.protocol !== 1 || !Number.isSafeInteger(workflow.captureVersion) || workflow.captureVersion < 1 || workflow.captureVersion !== item.version) throw Error('发票协作版本不一致，请重新接收')
  if (!['submitted','finance_processing','finalized'].includes(workflow.stage)) throw Error('未知发票处理阶段，请升级后再接收')
  if (workflow.finance === null) {
    if (workflow.stage === 'finalized') throw Error('终审记录缺少财务结果')
    return item.payee_type ? validateRegistration(item) : item
  }
  if (workflow.stage === 'submitted' || typeof workflow.finance !== 'object' || Array.isArray(workflow.finance)) throw Error('发票财务结果格式无效')
  const values: Record<string, string | number | null> = {}
  for (const [key, value] of Object.entries(workflow.finance)) {
    if (!financeFields.has(key)) throw Error(`未知发票财务字段：${key}`)
    if (value !== null) {
      if (amountFields.has(key)) {
        if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e12 || Math.abs(value * 100 - Math.round(value * 100)) > 0.0001) throw Error(`发票金额无效：${key}`)
      } else if (typeof value !== 'string' || value.length > 4000) throw Error(`发票字段无效：${key}`)
    }
    values[key] = value as string | number | null
  }
  const merged = { ...item, ...values }; return merged.payee_type ? validateRegistration(merged) : merged
}
