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

const TRAVEL_REIMBURSEMENT_SUBJECTS = new Set(['差旅费', '培训费'])

export function saveSourceReimbursementItem(db: any, item: SourceReimbursementItem): void {
  if (item.sourceType === 'travel' && !TRAVEL_REIMBURSEMENT_SUBJECTS.has(String(item.reimbursementSubject || '').trim())) {
    throw new Error('差旅报账记账科目只能选择“差旅费”或“培训费”')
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

export function batchHasExternalSources(db: any, batchNo: string): boolean {
  const row = db.prepare(`
    SELECT COUNT(*) AS c FROM reimbursement_source_item
    WHERE batch_no = ? AND cancelled = 0
  `).get(batchNo) as any
  return Number(row?.c || 0) > 0
}
