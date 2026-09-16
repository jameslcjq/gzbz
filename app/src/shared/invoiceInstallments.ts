// 分批明细随发票整行同步：不携带本机 ID、路径，不跨机器合并金额。
export interface InvoiceInstallment {
  batchNo: string
  date: string
  cents: number
  cancelled?: boolean
  snapshot: {
    invoiceNo: string; payeeName: string; payeeBank: string; payeeAccount: string
    reimbursementSubject: string; summary: string; deptEcoClass: string; remark: string
  }
}

export function moneyCents(value: unknown): number {
  const amount = Number(value)
  const cents = Math.round(amount * 100)
  if (value === '' || value == null || !Number.isSafeInteger(cents) || Math.abs(amount * 100 - cents) > 0.00001) {
    throw new Error('金额必须是最多两位小数的有效数字')
  }
  return cents
}

export function invoiceInstallments(row: any): InvoiceInstallment[] {
  const entries = JSON.parse(row.reimbursement_entries || '[]')
  if (!Array.isArray(entries)) throw new Error('分批报账明细损坏，请恢复数据后重试')
  const batches = new Set<string>()
  for (const entry of entries) {
    if (typeof entry.batchNo !== 'string' || batches.has(entry.batchNo) ||
      !Number.isSafeInteger(entry.cents) || entry.cents < 0 || !entry.snapshot) {
      throw new Error('分批报账明细无效，请恢复数据后重试')
    }
    batches.add(entry.batchNo)
  }
  return entries
}

export function invoiceProgress(row: any) {
  const entries = invoiceInstallments(row)
  const total = moneyCents(row.pay_amount ?? row.total_amount ?? 0)
  const used = entries.filter(entry => !entry.cancelled).reduce((sum, entry) => sum + entry.cents, 0)
  if (!Number.isSafeInteger(used) || used > total) throw new Error(`发票 #${row.id ?? ''} 累计报账超过支付总额`)
  return { entries, total, used, remaining: total - used }
}

export function withInvoiceProgress<T>(row: T): T & { reimbursed_amount: number; remaining_amount: number } {
  // 待核对的 OCR 金额不能让整个列表加载失败；办理报账时再严格检查精度与有效性。
  const invoice = row as any
  const total = Number(invoice.pay_amount ?? invoice.total_amount ?? 0)
  const used = invoiceInstallments(row).filter(entry => !entry.cancelled).reduce((sum, entry) => sum + entry.cents, 0)
  return { ...row, reimbursed_amount: used / 100, remaining_amount: Number.isFinite(total) ? Math.max(0, Math.round(total * 100) - used) / 100 : 0 }
}

export function selectInstallmentAmount(row: any, amount?: number): number {
  const { remaining } = invoiceProgress(row)
  const cents = amount === undefined ? remaining : moneyCents(amount)
  if (cents <= 0 || cents > remaining) throw new Error(`发票 #${row.id} 本次报账须大于零且不超过剩余 ${(remaining / 100).toFixed(2)} 元`)
  return cents / 100
}

export function historicalInvoiceEntries(row: any): string {
  return JSON.stringify([{
    batchNo: row.batch_no || '', date: row.reimbursement_date || '',
    cents: moneyCents(row.pay_amount ?? row.total_amount ?? 0),
    snapshot: {
      invoiceNo: row.invoice_no || '', payeeName: row.payee_name || '',
      payeeBank: row.payee_bank || '', payeeAccount: row.payee_account || '',
      reimbursementSubject: row.reimbursement_subject || '', summary: row.summary || '',
      deptEcoClass: row.dept_eco_class || '', remark: row.remark || '',
    },
  }])
}
