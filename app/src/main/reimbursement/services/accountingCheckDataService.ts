import { getDb } from '../db/client'

export type ReimbursementAssetCandidate = {
  id: number
  batchNo: string
  reimbursementDate: string
  invoiceNo: string
  payeeName: string
  payeeAccount: string
  amount: number
  summary: string
  reimbursementSubject: string
  deptEcoClass: string
}

export type ReimbursementAccountingCheckData = {
  generatedAt: string
  assetCandidates: ReimbursementAssetCandidate[]
}

function asNumber(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

function asText(value: unknown): string {
  return String(value ?? '').trim()
}

function mapAssetCandidate(row: Record<string, unknown>): ReimbursementAssetCandidate {
  return {
    id: asNumber(row.id),
    batchNo: asText(row.batch_no),
    reimbursementDate: asText(row.reimbursement_date),
    invoiceNo: asText(row.invoice_no),
    payeeName: asText(row.payee_name),
    payeeAccount: asText(row.payee_account),
    amount: asNumber(row.amount),
    summary: asText(row.summary),
    reimbursementSubject: asText(row.reimbursement_subject),
    deptEcoClass: asText(row.dept_eco_class)
  }
}

export function readReimbursementAccountingCheckData(): ReimbursementAccountingCheckData {
  const db = getDb()
  // 只取当年业务：账务检查按自然年跑（不跨年），凭证检查脚本比对月份时不带年份，
  // 旧年份的已报销发票混进来会永远误报"未匹配到支付记录"。
  const year = String(new Date().getFullYear())
  const assetCandidates = db.prepare(`
    SELECT
      id,
      batch_no,
      reimbursement_date,
      invoice_no,
      payee_name,
      payee_account,
      COALESCE(pay_amount, total_amount, 0) AS amount,
      summary,
      reimbursement_subject,
      dept_eco_class
    FROM invoice
    WHERE status = '已报销'
      AND substr(COALESCE(reimbursement_date, ''), 1, 4) = ?
      AND (
        COALESCE(reimbursement_subject, '') LIKE '%办公设备购置%'
        OR REPLACE(COALESCE(dept_eco_class, ''), ' ', '') LIKE '31002%'
      )
    ORDER BY reimbursement_date DESC, id DESC
    LIMIT 500
  `).all(year).map((row) => mapAssetCandidate(row as Record<string, unknown>))

  return {
    generatedAt: new Date().toISOString(),
    assetCandidates
  }
}
