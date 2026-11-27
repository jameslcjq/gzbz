import { invoiceInstallments, invoiceProgress, moneyCents } from '../../../shared/invoiceInstallments'
import { activeSourceBatchDetails, cancelSourceReimbursementBatch } from './sourceReimbursementService'

export function assertInvoiceOverwriteAllowed(db: any, row: any, matchedId?: number | null): void {
  const invoiceNo = String(row.invoice_no ?? '').trim()
  const invoiceCode = String(row.invoice_code ?? '').trim()
  const fileHash = String(row.file_hash ?? '').trim()
  const qrRaw = String(row.qr_raw ?? '').trim()
  const byId = matchedId != null
    ? (db.prepare('SELECT * FROM invoice WHERE id = ?').all(matchedId) as any[])
    : []
  const byKeys = db.prepare(`
    SELECT * FROM invoice WHERE
      (NULLIF(?, '') IS NOT NULL AND invoice_no = ? AND (NULLIF(?, '') IS NULL OR COALESCE(invoice_code, '') = ?))
      OR (NULLIF(?, '') IS NOT NULL AND file_hash = ?)
      OR (NULLIF(?, '') IS NOT NULL AND qr_raw = ?)
  `).all(invoiceNo, invoiceNo, invoiceCode, invoiceCode, fileHash, fileHash, qrRaw, qrRaw) as any[]
  const matches = [...byId, ...byKeys]
  const isReimbursed = (invoice: any): boolean =>
    String(invoice?.status ?? '').trim() === '已报销' ||
    Boolean(String(invoice?.batch_no ?? '').trim()) ||
    invoiceInstallments(invoice).some((entry) => !entry.cancelled)
  if (matches.some(isReimbursed)) {
    throw new Error('发票已报销或已有报账记录，不能覆盖导入；请跳过重复发票或先撤销相关批次')
  }
}

export function saveInstallment(db: any, invoiceId: number, date: string, batchNo: string, detail: any) {
  const invoice = db.prepare('SELECT * FROM invoice WHERE id = ?').get(invoiceId)
  if (!invoice || (invoice.status && invoice.status !== '待报销')) throw new Error('发票状态已改变，请刷新后重新生成报账表')
  const progress = invoiceProgress(invoice)
  const cents = moneyCents(detail.amount)
  if (cents <= 0 || cents > progress.remaining) throw new Error('本次报账金额超过剩余可报金额，请重新生成报账表')
  if (progress.entries.some(entry => entry.batchNo === batchNo)) throw new Error('该发票已存在此报账批次')
  const { invoiceNo, payeeName, payeeBank, payeeAccount, reimbursementSubject, summary, deptEcoClass, remark } = detail
  progress.entries.push({ batchNo, date, cents, snapshot: { invoiceNo, payeeName, payeeBank, payeeAccount, reimbursementSubject, summary, deptEcoClass, remark } })
  db.prepare(`UPDATE invoice SET reimbursement_entries = ?, status = ?, reimbursement_date = ?, batch_no = ?,
    reimbursement_subject = ?, summary = ?, dept_eco_class = ? WHERE id = ?`).run(
    JSON.stringify(progress.entries), cents === progress.remaining ? '已报销' : '待报销',
    cents === progress.remaining ? date : null, cents === progress.remaining ? batchNo : null,
    reimbursementSubject, summary, deptEcoClass, invoiceId)
}

export function activeBatchDetails(db: any, batchNo?: string): any[] {
  const rows = db.prepare("SELECT id, reimbursement_entries FROM invoice WHERE reimbursement_entries <> '[]'").all()
  const invoiceDetails = rows.flatMap((row: any) => invoiceInstallments(row)
    .filter(entry => !entry.cancelled && (batchNo === undefined || entry.batchNo === batchNo))
    .map(entry => ({ ...entry.snapshot, id: row.id, sourceType: 'invoice', sourceId: row.id, batchNo: entry.batchNo, date: entry.date, amount: entry.cents / 100 })))
  return [...invoiceDetails, ...activeSourceBatchDetails(db, batchNo)]
}

/**
 * 撤销一个批次，发票分期和非发票来源（当前是差旅登记）一起撤，同一个事务，不能只撤一半。
 *
 * 这里原来见到差旅明细就抛「请先在来源业务中处理状态后再撤销」，但全仓库没有任何一处
 * 把 cancelled 置过 1 —— 那条提示指向的"来源业务处理"根本不存在，差旅批次一旦确认就
 * 再也撤不回来：日期填错、科目选错、人勾错，或者财政那边退回，都只能改库。
 */
export function cancelInstallmentBatch(db: any, batchNo: string): number {
  if (!batchNo) throw new Error('批次号为空')
  return db.transaction(() => {
    const rows = db.prepare("SELECT id, reimbursement_entries FROM invoice WHERE reimbursement_entries <> '[]'").all()
    let affected = 0
    for (const row of rows) {
      const entries = invoiceInstallments(row)
      const target = entries.find(entry => !entry.cancelled && entry.batchNo === batchNo)
      if (!target) continue
      target.cancelled = true
      db.prepare(`UPDATE invoice SET reimbursement_entries = ?, status = '待报销', reimbursement_date = NULL, batch_no = NULL WHERE id = ?`)
        .run(JSON.stringify(entries), row.id)
      affected++
    }
    return affected + cancelSourceReimbursementBatch(db, batchNo)
  })()
}
