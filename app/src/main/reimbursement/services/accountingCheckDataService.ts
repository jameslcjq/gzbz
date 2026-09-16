import { activeBatchDetails } from './invoiceInstallmentService'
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
  const assetCandidates = activeBatchDetails(db)
    .filter(row => row.date.startsWith(year) && (row.reimbursementSubject.includes('办公设备购置') || row.deptEcoClass.replace(/ /g, '').startsWith('31002')))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 500)
    .map(row => mapAssetCandidate({
      id: row.id, batch_no: row.batchNo, reimbursement_date: row.date,
      invoice_no: row.invoiceNo, payee_name: row.payeeName, payee_account: row.payeeAccount,
      amount: row.amount, summary: row.summary, reimbursement_subject: row.reimbursementSubject, dept_eco_class: row.deptEcoClass,
    }))

  return {
    generatedAt: new Date().toISOString(),
    assetCandidates
  }
}
