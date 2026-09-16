import { TRAVEL_SUBJECT_ERROR, isTravelReimbursementSubject } from '../../../shared/travelReimbursement'

export type SourceReimbursementItem = {
  batchNo: string
  date: string
  sourceType: string
  sourceId: number
  sourceNo?: string
  payeeName: string
  amount: number
  payeeBank: string
  payeeAccount: string
  reimbursementSubject: string
  summary: string
  deptEcoClass: string
  remark?: string
}

export function saveSourceReimbursementItem(db: any, item: SourceReimbursementItem): void {
  if (item.sourceType === 'travel' && !isTravelReimbursementSubject(item.reimbursementSubject)) {
    throw new Error(`差旅报账${TRAVEL_SUBJECT_ERROR}`)
  }
  const existing = db.prepare(`
    SELECT id, batch_no FROM reimbursement_source_item
    WHERE source_type = ? AND source_id = ? AND cancelled = 0
    LIMIT 1
  `).get(item.sourceType, item.sourceId) as any
  if (existing) {
    throw new Error(`该差旅登记已进入报账批次 ${existing.batch_no}，不能重复报账`)
  }
  db.prepare(`
    INSERT INTO reimbursement_source_item (
      batch_no, reimbursement_date, source_type, source_id, source_no,
      payee_name, amount, payee_bank, payee_account,
      reimbursement_subject, summary, dept_eco_class, remark
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    item.batchNo,
    item.date,
    item.sourceType,
    item.sourceId,
    item.sourceNo || '',
    item.payeeName,
    item.amount,
    item.payeeBank,
    item.payeeAccount,
    item.reimbursementSubject,
    item.summary,
    item.deptEcoClass,
    item.remark || ''
  )
}

export function activeSourceBatchDetails(db: any, batchNo?: string): any[] {
  const clauses = ['cancelled = 0']
  const params: any[] = []
  if (batchNo !== undefined) {
    clauses.push('batch_no = ?')
    params.push(batchNo)
  }
  const rows = db.prepare(`
    SELECT * FROM reimbursement_source_item
    WHERE ${clauses.join(' AND ')}
    ORDER BY id
  `).all(...params) as any[]
  return rows.map(row => ({
    id: Number(row.source_id),
    sourceType: row.source_type,
    sourceId: Number(row.source_id),
    sourceNo: row.source_no || '',
    invoiceNo: row.source_no || '',
    payeeName: row.payee_name || '',
    payeeBank: row.payee_bank || '',
    payeeAccount: row.payee_account || '',
    reimbursementSubject: row.reimbursement_subject || '',
    summary: row.summary || '',
    deptEcoClass: row.dept_eco_class || '',
    remark: row.remark || '',
    batchNo: row.batch_no,
    date: row.reimbursement_date,
    amount: Number(row.amount || 0),
  }))
}

export function sourceAlreadyReimbursed(db: any, sourceType: string, sourceId: number): { batchNo: string } | null {
  const row = db.prepare(`
    SELECT batch_no FROM reimbursement_source_item
    WHERE source_type = ? AND source_id = ? AND cancelled = 0
    LIMIT 1
  `).get(sourceType, sourceId) as any
  return row ? { batchNo: String(row.batch_no || '') } : null
}

/**
 * 撤销批次里所有非发票来源的明细。跟发票分期一样是软撤销：行留着，cancelled 置 1。
 *
 * 撤销后 (source_type, source_id) 的分部唯一索引随之让开，这条差旅登记就能重新报账 ——
 * 这也是两台机器各自报了同一条时唯一的出口：撤掉其中一边，卡住的同步包下次就能进来。
 */
export function cancelSourceReimbursementBatch(db: any, batchNo: string): number {
  const info = db.prepare(`
    UPDATE reimbursement_source_item
    SET cancelled = 1, cancelled_at = datetime('now')
    WHERE batch_no = ? AND cancelled = 0
  `).run(batchNo)
  return Number(info?.changes || 0)
}
