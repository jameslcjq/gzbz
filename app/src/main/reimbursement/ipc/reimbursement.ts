import { ipcMain, shell, dialog } from 'electron'
import { getDb } from '../db/client'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import fs from 'fs'
import path from 'path'
import { createHash } from 'crypto'
import { getReimbursementExportDir } from '../paths'
import { getSetting as getAppSetting } from '../services/settingsService'
// 内网执行端：报账独立交换包复用工资侧的交换目录与摆渡复制能力。
// 详见 docs/runner-executor-redesign-2026-06.md §4.5。
import { exchangeOutboxFolder } from '../../config/paths'
import { copyExchangeFileToPreferredMedia } from '../../services/exchange/exchangeMedia'
import { recordExchangePackage } from '../../services/exchange/exchangePackageService'
import {
  LEGACY_EXCHANGE_DISABLED_MESSAGE,
  isUnifiedSyncPaired
} from '../../services/sync/syncActivation'
import { readReimbursementAccountingCheckData } from '../services/accountingCheckDataService'
import {
  buildIntegratedMappingNotes,
  mapSubjectForIntegratedImport
} from '../services/integratedSubjectMapping'

// 批次号格式：YYYYMMDD + 3位序号。生成下一个序号 = 当天已存在的最大序号 + 1。
function nextBatchNo(dateStr: string): string {
  const ymd = dateStr.replace(/-/g, '')
  const prefix = ymd
  const db = getDb()
  const row = db.prepare(
    `SELECT MAX(batch_no) as max_no FROM invoice WHERE batch_no LIKE ?`
  ).get(`${prefix}%`) as { max_no?: string } | undefined
  if (!row?.max_no) return `${prefix}001`
  const seq = parseInt(row.max_no.slice(-3), 10) + 1
  return `${prefix}${String(seq).padStart(3, '0')}`
}

const IMPORT_HEADERS = [
  '*单位代码',
  '*单位名称',
  '*部门经济科目代码',
  '*部门经济科目名称',
  '摘要',
  '*金额',
  '*收款账户名称',
  '*收款账户开户行',
  '*收款账户账号',
  '经办人',
  '审核人',
  '支付业务类型',
  '确认不是政府采购项目支付',
]

type ReimbursementOverride = {
  reimbursementSubject?: string
  summary?: string
  deptEcoClass?: string
}

type ReimbursementOverrides = Record<string, ReimbursementOverride>

type GeneratedBatchFiles = {
  importPath?: string
}

type BatchReportRecord = GeneratedBatchFiles & {
  reportJson?: string
  importFileHash?: string
  importStatus?: string
  pushStatus?: string
  pushStartedAt?: string
  pushFinishedAt?: string
  pushMessage?: string
  pushResultJson?: string
  pushLogPath?: string
  lastError?: string
}

type BatchReportUpsert = GeneratedBatchFiles & {
  reportData?: any
}

type PushResultPayload = {
  batchNo: string
  success: boolean
  message?: string
  result?: any
  logPath?: string
}

type DirectPayRawRecord = {
  agency_code: string
  agency_code_name: string
  dep_bgt_eco_code: string
  dep_bgt_eco_code_name: string
  use_des: string
  pay_sum_amt: string
  payee_acct_name: string
  payee_acct_bank_name: string
  payee_acct_no: string
  operate_user: string
  audit_user: string
  hold1: string
  is_gov_pur_pay: string
}

function getSetting(db: any, key: string, fallback = ''): string {
  const value = getAppSetting(key)
  if (value) return value
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as any
  return row?.value || fallback
}

function toAmount(value: any): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function asPushString(value: any): string {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function asPushAmount(value: any): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(2) : '0.00'
}

function toGovPurchaseFlag(value: any): string {
  return /是|✓|y|yes|true|2/i.test(asPushString(value)) ? '2' : '1'
}

function defaultSubjectSummary(subject: string): string {
  const name = String(subject || '').trim()
  return name ? `支付${name}` : ''
}

function ensureOutputDir(): string {
  return getReimbursementExportDir()
}

function hashFile(filePath: string): string {
  if (!filePath || !fs.existsSync(filePath)) return ''
  try {
    const hash = createHash('sha256')
    hash.update(fs.readFileSync(filePath))
    return hash.digest('hex')
  } catch {
    return ''
  }
}

function getInvoicesByIds(db: any, invoiceIds: number[]): any[] {
  const placeholders = invoiceIds.map(() => '?').join(',')
  const rows = db.prepare(`SELECT * FROM invoice WHERE id IN (${placeholders})`).all(...invoiceIds) as any[]
  const byId = new Map(rows.map(row => [Number(row.id), row]))
  return invoiceIds.map(id => byId.get(Number(id))).filter(Boolean)
}

function getSubjectMap(db: any): Map<string, any> {
  const rows = db.prepare('SELECT * FROM account_subject').all() as any[]
  return new Map(rows.map(row => [String(row.name || '').trim(), row]))
}

function getOverride(overrides: ReimbursementOverrides | undefined, id: any): ReimbursementOverride {
  return overrides?.[String(id)] || {}
}

function buildPackageData(invoiceRows: any[], dateStr: string, batchNo: string, overrides?: ReimbursementOverrides) {
  const db = getDb()
  const subjectMap = getSubjectMap(db)
  const unitCode = getSetting(db, 'unit_code', '019052')
  const unitName = getSetting(db, 'unit_name', '沭阳县扎下中心小学')
  const unitShort = getSetting(db, 'unit_short', '扎下小学')
  const errors: string[] = []

  const detailRows = invoiceRows.map((row, index) => {
    const override = getOverride(overrides, row.id)
    const subject = override.reimbursementSubject ?? row.reimbursement_subject ?? ''
    const subjectInfo = subjectMap.get(String(subject).trim()) || {}
    const amount = toAmount(row.pay_amount ?? row.total_amount)
    const summary = override.summary || row.summary || subjectInfo.default_summary || defaultSubjectSummary(subject)
    const deptEcoClass = override.deptEcoClass ?? row.dept_eco_class ?? subjectInfo.dept_eco_class ?? ''
    const item = {
      seq: index + 1,
      id: row.id,
      invoiceNo: row.invoice_no || '',
      payeeName: row.payee_name || '',
      reimbursementSubject: subject,
      amount,
      summary,
      remark: row.remark || '',
      payeeBank: row.payee_bank || '',
      payeeAccount: row.payee_account || '',
      deptEcoClass,
    }

    const prefix = `第${index + 1}行(${item.payeeName || row.seller_name || row.invoice_no || row.id})`
    if (!item.payeeName) errors.push(`${prefix}缺收款人`)
    if (!item.reimbursementSubject) errors.push(`${prefix}缺记账科目`)
    if (!item.amount || item.amount <= 0) errors.push(`${prefix}缺支付金额`)
    if (!item.summary) errors.push(`${prefix}缺摘要`)
    if (!item.payeeBank) errors.push(`${prefix}缺收款人开户行`)
    if (!item.payeeAccount) errors.push(`${prefix}缺收款人账号`)
    if (!item.deptEcoClass) errors.push(`${prefix}缺部门经济科目代码`)
    return item
  })

  const voucherMap = new Map<string, any>()
  for (const row of detailRows) {
    const key = row.reimbursementSubject || '未分类'
    const current = voucherMap.get(key) || {
      reimbursementSubject: key,
      amount: 0,
      deptEcoClass: row.deptEcoClass,
      summary: row.summary,
    }
    current.amount += row.amount
    voucherMap.set(key, current)
  }
  const voucherRows = Array.from(voucherMap.values()).map((row, index) => ({ seq: index + 1, ...row }))

  // 导入表/推送数据用映射后的科目（一体化不认办公设备购置等科目），
  // detailRows/voucherRows/发票行保留真实科目，作为固定资产跟踪的检查依据。
  const mappingResults = detailRows.map(row =>
    mapSubjectForIntegratedImport(row.reimbursementSubject, row.deptEcoClass, name =>
      String(subjectMap.get(name)?.dept_eco_class || '')
    )
  )
  const importRows = detailRows.map((row, index) => ({
    '*单位代码': unitCode,
    '*单位名称': unitName,
    '*部门经济科目代码': mappingResults[index].deptEcoClass,
    '*部门经济科目名称': mappingResults[index].subject,
    '摘要': row.summary,
    '*金额': row.amount,
    '*收款账户名称': row.payeeName,
    '*收款账户开户行': row.payeeBank,
    '*收款账户账号': row.payeeAccount,
    '经办人': '',
    '审核人': '',
    '支付业务类型': '',
    '确认不是政府采购项目支付': '是',
  }))
  const mappingNotes = buildIntegratedMappingNotes(mappingResults, detailRows.map(row => row.amount))

  const totalAmount = detailRows.reduce((sum, row) => sum + row.amount, 0)
  return {
    batchNo,
    date: dateStr,
    unitCode,
    unitName,
    unitShort,
    count: detailRows.length,
    totalAmount,
    detailRows,
    voucherRows,
    importHeaders: IMPORT_HEADERS,
    importRows,
    mappingNotes,
    errors,
  }
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true }
  row.alignment = { vertical: 'middle', horizontal: 'center' }
  row.eachCell(cell => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF2FF' } }
    cell.border = {
      top: { style: 'thin' }, left: { style: 'thin' },
      bottom: { style: 'thin' }, right: { style: 'thin' },
    }
  })
}

function styleDataRange(sheet: ExcelJS.Worksheet, startRow: number, endRow: number, endCol: number) {
  for (let r = startRow; r <= endRow; r++) {
    for (let c = 1; c <= endCol; c++) {
      const cell = sheet.getCell(r, c)
      cell.border = {
        top: { style: 'thin' }, left: { style: 'thin' },
        bottom: { style: 'thin' }, right: { style: 'thin' },
      }
      cell.alignment = { vertical: 'middle', wrapText: true }
    }
  }
}

function writeImportSheet(workbook: ExcelJS.Workbook, data: any) {
  const sheet = workbook.addWorksheet('导入用')
  sheet.columns = IMPORT_HEADERS.map(header => ({ header, key: header, width: Math.max(14, header.length + 4) }))
  for (const row of data.importRows) sheet.addRow(row)
  styleHeaderRow(sheet.getRow(1))
  sheet.getColumn('*金额').numFmt = '#,##0.00'
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  styleDataRange(sheet, 1, Math.max(1, data.importRows.length + 1), IMPORT_HEADERS.length)
}

async function writeImportWorkbook(data: any, outputDir: string): Promise<string> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = '账务辅助'
  workbook.created = new Date()
  workbook.modified = new Date()
  writeImportSheet(workbook, data)
  const filePath = path.join(outputDir, `报账导入_${data.batchNo}.xlsx`)
  await workbook.xlsx.writeFile(filePath)
  return filePath
}

function buildDirectPayRawRecords(data: any): DirectPayRawRecord[] {
  const rows = Array.isArray(data?.importRows) ? data.importRows : []
  return rows.map((row: Record<string, any>) => ({
    agency_code: asPushString(row['*单位代码']),
    agency_code_name: asPushString(row['*单位名称']),
    dep_bgt_eco_code: asPushString(row['*部门经济科目代码']),
    dep_bgt_eco_code_name: asPushString(row['*部门经济科目名称']),
    use_des: asPushString(row['摘要']),
    pay_sum_amt: asPushAmount(row['*金额']),
    payee_acct_name: asPushString(row['*收款账户名称']),
    payee_acct_bank_name: asPushString(row['*收款账户开户行']),
    payee_acct_no: asPushString(row['*收款账户账号']),
    operate_user: asPushString(row['经办人']),
    audit_user: asPushString(row['审核人']),
    hold1: asPushString(row['支付业务类型']),
    is_gov_pur_pay: toGovPurchaseFlag(row['确认不是政府采购项目支付']),
  }))
}

function getBatchReportRecord(db: any, batchNo: string): BatchReportRecord {
  const row = db.prepare(
    `SELECT import_path, report_json, import_file_hash, import_status,
            push_status, push_started_at, push_finished_at, push_message,
            push_result_json, push_log_path, last_error
     FROM reimbursement_batch WHERE batch_no = ?`
  ).get(batchNo) as any
  return {
    importPath: row?.import_path || '',
    reportJson: row?.report_json || '',
    importFileHash: row?.import_file_hash || '',
    importStatus: row?.import_status || '',
    pushStatus: row?.push_status || '',
    pushStartedAt: row?.push_started_at || '',
    pushFinishedAt: row?.push_finished_at || '',
    pushMessage: row?.push_message || '',
    pushResultJson: row?.push_result_json || '',
    pushLogPath: row?.push_log_path || '',
    lastError: row?.last_error || '',
  }
}

function upsertBatchReportRecord(db: any, batchNo: string, dateStr: string, files: BatchReportUpsert) {
  const reportJson = files.reportData === undefined ? '' : JSON.stringify(files.reportData)
  const importFileHash = files.importPath ? hashFile(files.importPath) : ''
  const importStatus = files.importPath ? 'ready' : ''
  db.prepare(
    `INSERT INTO reimbursement_batch (
       batch_no, reimbursement_date, import_path, report_json,
       import_file_hash, import_status, push_status, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now'))
     ON CONFLICT(batch_no) DO UPDATE SET
       reimbursement_date = excluded.reimbursement_date,
       import_path = COALESCE(NULLIF(excluded.import_path, ''), reimbursement_batch.import_path),
       report_json = COALESCE(NULLIF(excluded.report_json, ''), reimbursement_batch.report_json),
       import_file_hash = COALESCE(NULLIF(excluded.import_file_hash, ''), reimbursement_batch.import_file_hash),
       import_status = COALESCE(NULLIF(excluded.import_status, ''), reimbursement_batch.import_status),
       updated_at = datetime('now')`
  ).run(batchNo, dateStr, files.importPath || '', reportJson, importFileHash, importStatus)
}

function updateBatchImportFileState(db: any, batchNo: string, importPath: string) {
  db.prepare(
    `UPDATE reimbursement_batch
     SET import_path = COALESCE(NULLIF(?, ''), import_path),
         import_file_hash = COALESCE(NULLIF(?, ''), import_file_hash),
         import_status = CASE WHEN COALESCE(?, '') <> '' THEN 'ready' ELSE import_status END,
         updated_at = datetime('now')
     WHERE batch_no = ?`
  ).run(importPath || '', hashFile(importPath), importPath || '', batchNo)
}

function markBatchReadyForPush(db: any, batchNo: string, importPath: string, regenerated: boolean) {
  updateBatchImportFileState(db, batchNo, importPath)
  db.prepare(
    `UPDATE reimbursement_batch
     SET push_status = CASE
           WHEN push_status = 'success' THEN push_status
           ELSE 'pending'
         END,
         push_message = ?,
         last_error = NULL,
         updated_at = datetime('now')
     WHERE batch_no = ?`
  ).run(regenerated ? '导入表已重建，等待推送' : '导入表已准备，等待推送', batchNo)
}

function markBatchPushResult(db: any, payload: PushResultPayload) {
  const success = Boolean(payload.success)
  const resultJson = payload.result === undefined ? '' : JSON.stringify(payload.result)
  db.prepare(
    `UPDATE reimbursement_batch
     SET push_status = ?,
         push_started_at = COALESCE(push_started_at, datetime('now')),
         push_finished_at = datetime('now'),
         push_message = ?,
         push_result_json = COALESCE(NULLIF(?, ''), push_result_json),
         push_log_path = COALESCE(NULLIF(?, ''), push_log_path),
         last_error = ?,
         updated_at = datetime('now')
     WHERE batch_no = ?`
  ).run(
    success ? 'success' : 'failed',
    payload.message || (success ? '导入表已推送' : '导入表推送失败'),
    resultJson,
    payload.logPath || '',
    success ? '' : (payload.message || '导入表推送失败'),
    payload.batchNo,
  )
}

function getArchivedRowsByBatchNo(db: any, batchNo: string): any[] {
  return db.prepare(
    `SELECT * FROM invoice
     WHERE status = '已报销' AND batch_no = ?
     ORDER BY id ASC`
  ).all(batchNo) as any[]
}

function parseBatchDate(batchNo: string): string {
  return String(batchNo || '').slice(0, 8).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
}

function buildArchivedBatchReportData(batchNo: string): any {
  const db = getDb()
  const record = getBatchReportRecord(db, batchNo)
  if (record.reportJson) {
    try {
      const parsed = JSON.parse(record.reportJson)
      if (
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray(parsed.detailRows) &&
        Array.isArray(parsed.voucherRows) &&
        Array.isArray(parsed.importRows)
      ) {
        return parsed
      }
    } catch {
      // 损坏的历史快照会从已报销发票重建。
    }
  }

  const rows = getArchivedRowsByBatchNo(db, batchNo)
  if (!rows.length) throw new Error(`未找到批次 ${batchNo} 的已报销发票`)
  const dateStr = rows[0].reimbursement_date || parseBatchDate(batchNo)
  const data = buildPackageData(rows, dateStr, batchNo)
  if (data.errors.length) {
    throw new Error(data.errors.slice(0, 8).join('；') + (data.errors.length > 8 ? `；另有${data.errors.length - 8}项` : ''))
  }
  upsertBatchReportRecord(db, batchNo, dateStr, { importPath: record.importPath || '', reportData: data })
  return data
}

async function ensureBatchImportFile(batchNo: string): Promise<{ importPath: string; regenerated: boolean }> {
  const db = getDb()
  const outputDir = ensureOutputDir()
  const record = getBatchReportRecord(db, batchNo)
  let importPath = record.importPath && fs.existsSync(record.importPath) ? record.importPath : ''
  const importCandidate = path.join(outputDir, `报账导入_${batchNo}.xlsx`)
  if (!importPath && fs.existsSync(importCandidate)) importPath = importCandidate

  let regenerated = false
  const data = buildArchivedBatchReportData(batchNo)
  if (!importPath) {
    importPath = await writeImportWorkbook(data, outputDir)
    regenerated = true
  }

  upsertBatchReportRecord(db, batchNo, data.date || parseBatchDate(batchNo), { importPath, reportData: data })
  updateBatchImportFileState(db, batchNo, importPath)
  return { importPath, regenerated }
}

export function setupReimbursementIpc() {
  ipcMain.handle('reimbursement:getAccountingCheckData', async () => {
    try {
      return { success: true, data: readReimbursementAccountingCheckData() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('reimbursement:prepareBatchPackage', async (_event, invoiceIds: number[], dateStr: string, overrides?: ReimbursementOverrides) => {
    try {
      if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
        return { success: false, error: '未选择发票' }
      }
      if (invoiceIds.length > 100) {
        return { success: false, error: '单次报账最多100行，请拆分批次' }
      }
      const db = getDb()
      const invoiceRows = getInvoicesByIds(db, invoiceIds.map(Number))
      if (invoiceRows.length !== invoiceIds.length) {
        return { success: false, error: '部分发票不存在，请刷新后重试' }
      }
      const invalid = invoiceRows.find(row => row.status && row.status !== '待报销')
      if (invalid) {
        return { success: false, error: `发票 #${invalid.id} 当前状态不是待报销` }
      }

      const batchNo = nextBatchNo(dateStr)
      const data = buildPackageData(invoiceRows, dateStr, batchNo, overrides)
      if (data.errors.length) {
        return { success: false, error: data.errors.slice(0, 8).join('；') + (data.errors.length > 8 ? `；另有${data.errors.length - 8}项` : '') }
      }

      const outputDir = ensureOutputDir()
      const importPath = await writeImportWorkbook(data, outputDir)
      return { success: true, data: { ...data, importPath } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('reimbursement:confirmBatch', async (_event, invoiceIds: number[], dateStr: string, batchNo: string, overrides?: ReimbursementOverrides, generatedFiles?: GeneratedBatchFiles) => {
    try {
      if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
        return { success: false, error: '未选择发票' }
      }
      if (!batchNo) return { success: false, error: '批次号为空，请重新生成报账表' }
      const db = getDb()
      const occupied = db.prepare('SELECT COUNT(*) as c FROM invoice WHERE batch_no = ?').get(batchNo) as any
      if ((occupied?.c || 0) > 0) {
        return { success: false, error: `批次号 ${batchNo} 已存在，请重新生成报账表` }
      }
      const invoiceRows = getInvoicesByIds(db, invoiceIds.map(Number))
      if (invoiceRows.length !== invoiceIds.length) return { success: false, error: '部分发票不存在，请刷新后重试' }
      const invalid = invoiceRows.find(row => row.status && row.status !== '待报销')
      if (invalid) return { success: false, error: `发票 #${invalid.id} 当前状态不是待报销` }
      const batchData = buildPackageData(invoiceRows, dateStr, batchNo, overrides)
      if (batchData.errors.length) {
        return { success: false, error: batchData.errors.slice(0, 8).join('；') + (batchData.errors.length > 8 ? `；另有${batchData.errors.length - 8}项` : '') }
      }

      const update = db.prepare(
        `UPDATE invoice
         SET status = '已报销',
             reimbursement_date = ?,
             batch_no = ?,
             reimbursement_subject = ?,
             summary = ?,
             dept_eco_class = ?
         WHERE id = ?`
      )
      const txn = db.transaction(() => {
        for (const row of batchData.detailRows) {
          update.run(dateStr, batchNo, row.reimbursementSubject, row.summary, row.deptEcoClass, row.id)
        }
        upsertBatchReportRecord(db, batchNo, dateStr, {
          importPath: generatedFiles?.importPath || '',
          reportData: batchData,
        })
      })
      txn()
      return { success: true, data: { batchNo, count: invoiceIds.length } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 批量报账：为选中的发票分配同一个 batch_no，更新 status/reimbursement_date
  ipcMain.handle('reimbursement:batchSubmit', async (_event, invoiceIds: number[], dateStr: string) => {
    try {
      if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
        return { success: false, error: '未选择发票' }
      }
      const db = getDb()
      const batchNo = nextBatchNo(dateStr)
      const update = db.prepare(
        `UPDATE invoice SET status = '已报销', reimbursement_date = ?, batch_no = ? WHERE id = ?`
      )
      const txn = db.transaction(() => {
        for (const id of invoiceIds) update.run(dateStr, batchNo, id)
      })
      txn()
      return { success: true, data: { batchNo, count: invoiceIds.length } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 按年月查询所有批次（聚合统计）
  ipcMain.handle('reimbursement:listBatches', async (_event, yearMonth?: string) => {
    try {
      const db = getDb()
      let sql = `SELECT
                   i.batch_no,
                   COUNT(*) as cnt,
                   SUM(COALESCE(i.pay_amount, i.total_amount, 0)) as total_amount,
                   MIN(i.reimbursement_date) as date,
                   MAX(COALESCE(rb.import_path, '')) as import_path,
                   MAX(COALESCE(rb.import_status, CASE WHEN COALESCE(rb.import_path, '') <> '' THEN 'ready' ELSE 'not_generated' END)) as import_status,
                   MAX(COALESCE(rb.push_status, 'pending')) as push_status,
                   MAX(COALESCE(rb.push_started_at, '')) as push_started_at,
                   MAX(COALESCE(rb.push_finished_at, '')) as push_finished_at,
                   MAX(COALESCE(rb.push_message, '')) as push_message,
                   MAX(COALESCE(rb.last_error, '')) as last_error
                 FROM invoice i
                 LEFT JOIN reimbursement_batch rb ON rb.batch_no = i.batch_no
                 WHERE i.status = '已报销' AND i.batch_no IS NOT NULL`
      const params: any[] = []
      if (yearMonth) {
        sql += ' AND substr(i.reimbursement_date, 1, 7) = ?'
        params.push(yearMonth)
      }
      sql += ' GROUP BY i.batch_no ORDER BY i.batch_no DESC'
      const rows = db.prepare(sql).all(...params)
      return { success: true, data: rows }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 已报销发票查询：按年月 + 批次 + 关键字过滤
  ipcMain.handle('reimbursement:listArchived', async (_event, filter: { yearMonth?: string; batchNo?: string; keyword?: string }) => {
    try {
      const db = getDb()
      const clauses: string[] = ["status = '已报销'"]
      const params: any[] = []
      if (filter.yearMonth) {
        clauses.push('substr(reimbursement_date, 1, 7) = ?')
        params.push(filter.yearMonth)
      }
      if (filter.batchNo) {
        clauses.push('batch_no = ?')
        params.push(filter.batchNo)
      }
      if (filter.keyword) {
        clauses.push('(invoice_no LIKE ? OR seller_name LIKE ? OR payee_name LIKE ?)')
        const kw = `%${filter.keyword}%`
        params.push(kw, kw, kw)
      }
      const sql = `SELECT * FROM invoice WHERE ${clauses.join(' AND ')} ORDER BY reimbursement_date DESC, batch_no DESC, id DESC`
      const rows = db.prepare(sql).all(...params)
      return { success: true, data: rows }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('reimbursement:getBatchReport', async (_event, batchNo: string) => {
    try {
      if (!batchNo) return { success: false, error: '批次号为空' }
      return { success: true, data: buildArchivedBatchReportData(batchNo) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('reimbursement:openBatchReport', async (_event, batchNo: string, kind: 'package' | 'import' = 'import') => {
    try {
      if (!batchNo) return { success: false, error: '批次号为空' }
      if (kind !== 'import') {
        return { success: false, error: '报账明细和报销凭证已改为应用内查看，不再生成 Excel 文件' }
      }
      const reports = await ensureBatchImportFile(batchNo)
      const filePath = reports.importPath
      if (!filePath || !fs.existsSync(filePath)) return { success: false, error: '报表文件不存在' }
      const error = await shell.openPath(filePath)
      if (error) return { success: false, error }
      return { success: true, data: { ...reports, openedPath: filePath } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('reimbursement:prepareBatchImportPush', async (_event, batchNo: string) => {
    try {
      if (!batchNo) return { success: false, error: '批次号为空' }
      const db = getDb()
      const reports = await ensureBatchImportFile(batchNo)
      const data = buildArchivedBatchReportData(batchNo)
      const records = buildDirectPayRawRecords(data)
      if (!records.length) return { success: false, error: '导入表没有可推送的数据' }
      markBatchReadyForPush(db, batchNo, reports.importPath, reports.regenerated)
      return {
        success: true,
        data: {
          batchNo,
          importPath: reports.importPath,
          regenerated: reports.regenerated,
          importFileHash: hashFile(reports.importPath),
          importStatus: 'ready',
          pushStatus: 'pending',
          records,
          recordCount: records.length,
          message: reports.regenerated ? '导入表已重建，等待推送' : '导入表已准备，等待推送',
        },
      }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('reimbursement:markBatchImportPushResult', async (_event, payload: PushResultPayload) => {
    try {
      if (!payload?.batchNo) return { success: false, error: '批次号为空' }
      const db = getDb()
      markBatchPushResult(db, payload)
      return { success: true, data: { batchNo: payload.batchNo, pushStatus: payload.success ? 'success' : 'failed' } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 撤销报账：要求人工输入 ok 确认（原来是硬编码口令 1234，形同虚设，改成明确的确认动作）。
  // 主进程这道校验是防误调用的兜底，真正的拦截在渲染层的确认框。
  ipcMain.handle('reimbursement:revertBatch', async (_event, batchNo: string, confirmText: string) => {
    try {
      if (!/^\s*ok\s*$/i.test(String(confirmText || ''))) {
        return { success: false, error: '未确认撤销（需要输入 ok）' }
      }
      const db = getDb()
      const result = db.prepare(
        `UPDATE invoice SET status = '待报销', reimbursement_date = NULL, batch_no = NULL WHERE batch_no = ?`
      ).run(batchNo)
      return { success: true, data: { affected: result.changes } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // ── 内网执行端：报账独立交换包（外网封包 → 摆渡 → 内网导入 → cockpit 推送）──
  // 详见 docs/runner-executor-redesign-2026-06.md §4.5 / §5.1。
  const REIMBURSEMENT_PUSH_FORMAT = 'laojiu.reimbursement.push-package'

  // 外网：把已报销批次的直接支付推送数据封成独立报账交换包(.ljbzpkg)，输出到交换 outbox 并复制到摆渡盘。
  ipcMain.handle('reimbursement:buildPushExchangePackage', async (_event, batchNo: string) => {
    try {
      if (isUnifiedSyncPaired(getDb())) {
        return { success: false, error: LEGACY_EXCHANGE_DISABLED_MESSAGE }
      }
      if (!batchNo) return { success: false, error: '批次号为空' }
      const reports = await ensureBatchImportFile(batchNo)
      const data = buildArchivedBatchReportData(batchNo)
      const records = buildDirectPayRawRecords(data)
      if (!records.length) return { success: false, error: '导入表没有可推送的数据' }
      const unitCode = asPushString(records[0]?.agency_code) || ''
      const unitName = asPushString(records[0]?.agency_code_name) || ''
      const importFileHash = hashFile(reports.importPath)
      const payload = { batchNo, unitCode, unitName, recordCount: records.length, records, importFileHash }
      const manifest = {
        format: REIMBURSEMENT_PUSH_FORMAT,
        version: 1,
        businessType: 'reimbursement-push',
        batchNo,
        unit: { unitImportCode: unitCode, unitFullName: unitName },
        recordCount: records.length,
        createdAt: new Date().toISOString(),
        createdByMode: 'outer-network',
      }
      const zip = new JSZip()
      zip.file('manifest.json', JSON.stringify(manifest, null, 2))
      zip.file('payload/direct-pay-records.json', JSON.stringify(payload, null, 2))
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      })
      const sha = createHash('sha256').update(buffer).digest('hex')
      fs.mkdirSync(exchangeOutboxFolder, { recursive: true })
      const safeBatch = batchNo.replace(/[\\/:*?"<>|]/g, '_')
      const packagePath = path.join(exchangeOutboxFolder, `报账交换包-${unitCode || 'UNKNOWN'}-${safeBatch}.ljbzpkg`)
      fs.writeFileSync(packagePath, buffer)
      const warnings: string[] = []
      // 静默（不弹选盘框，复用工资包已记住的摆渡盘）；报账包允许覆盖（改了重发覆盖同名旧包）。
      const mediaCopy = await copyExchangeFileToPreferredMedia(packagePath, sha, 'package', warnings, {
        allowPrompt: false,
        allowOverwrite: true,
        displayName: unitName ? `${unitName}工资摆渡盘` : undefined,
      })
      // 记录到交换表，供"自动补送摆渡盘"按 status='built' 重试（详见设计文档 §4.5）。
      await recordExchangePackage({
        packageId: `reimb-${batchNo}`,
        packageSha256: sha,
        unitCode,
        unitName,
        year: 0,
        month: 0,
        businessType: 'reimbursement-push',
        status: mediaCopy.copied || mediaCopy.mediaPath ? 'copied-to-media' : 'built',
        sourcePath: mediaCopy.mediaPath ?? null,
        localPath: packagePath,
        manifest,
      })
      markBatchReadyForPush(getDb(), batchNo, reports.importPath, reports.regenerated)
      return {
        success: true,
        data: {
          batchNo,
          packagePath,
          packageSha256: sha,
          recordCount: records.length,
          copiedToMedia: Boolean(mediaCopy.copied || mediaCopy.mediaPath),
          mediaPath: mediaCopy.mediaPath,
          warnings,
        },
      }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 内网：导入报账交换包，落到 reimbursement_push_inbox，供 cockpit 列出并推送。
  ipcMain.handle('reimbursement:importPushExchangePackage', async (_event, filePath: string) => {
    try {
      if (isUnifiedSyncPaired(getDb())) {
        return { success: false, error: LEGACY_EXCHANGE_DISABLED_MESSAGE }
      }
      if (!filePath) return { success: false, error: '文件路径为空' }
      const buffer = fs.readFileSync(filePath)
      const zip = await JSZip.loadAsync(buffer)
      const manifestFile = zip.file('manifest.json')
      const payloadFile = zip.file('payload/direct-pay-records.json')
      if (!manifestFile || !payloadFile) return { success: false, error: '报账交换包结构不完整' }
      const manifest = JSON.parse(await manifestFile.async('string'))
      if (manifest?.format !== REIMBURSEMENT_PUSH_FORMAT) return { success: false, error: '该文件不是报账交换包' }
      const payload = JSON.parse(await payloadFile.async('string'))
      const batchNo = String(payload?.batchNo || manifest?.batchNo || '')
      if (!batchNo) return { success: false, error: '报账交换包缺少批次号' }
      const records = Array.isArray(payload?.records) ? payload.records : []
      if (!records.length) return { success: false, error: '报账交换包没有可推送记录' }
      const db = getDb()
      db.prepare(
        `INSERT INTO reimbursement_push_inbox (
           batch_no, unit_code, unit_name, record_count, records_json,
           import_file_hash, source_package, push_status, imported_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', datetime('now'), datetime('now'))
         ON CONFLICT(batch_no) DO UPDATE SET
           unit_code = excluded.unit_code,
           unit_name = excluded.unit_name,
           record_count = excluded.record_count,
           records_json = excluded.records_json,
           import_file_hash = excluded.import_file_hash,
           source_package = excluded.source_package,
           push_status = 'pending',
           updated_at = datetime('now')`
      ).run(
        batchNo,
        payload?.unitCode || manifest?.unit?.unitImportCode || '',
        payload?.unitName || manifest?.unit?.unitFullName || '',
        records.length,
        JSON.stringify(records),
        payload?.importFileHash || '',
        filePath
      )
      return { success: true, data: { batchNo, recordCount: records.length } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 内网：选择报账交换包文件（cockpit 手动导入用）。
  ipcMain.handle('reimbursement:choosePushExchangePackage', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: '选择报账交换包',
        properties: ['openFile'],
        filters: [{ name: '报账交换包', extensions: ['ljbzpkg'] }],
      })
      if (result.canceled || !result.filePaths.length) return { success: true, data: null }
      return { success: true, data: { filePath: result.filePaths[0] } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 内网：列出已导入的报账推送任务（cockpit 用）。
  ipcMain.handle('reimbursement:listPushInboxTasks', async () => {
    try {
      const db = getDb()
      const rows = db.prepare(
        `SELECT batch_no, unit_code, unit_name, record_count, push_status, pushed_at, imported_at
         FROM reimbursement_push_inbox ORDER BY imported_at DESC`
      ).all()
      return { success: true, data: rows }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 内网：取某报账任务的推送记录（cockpit 组装 direct-pay 步骤用）。
  ipcMain.handle('reimbursement:getPushInboxRecords', async (_event, batchNo: string) => {
    try {
      if (!batchNo) return { success: false, error: '批次号为空' }
      const db = getDb()
      const row = db.prepare(
        `SELECT batch_no, record_count, records_json FROM reimbursement_push_inbox WHERE batch_no = ?`
      ).get(batchNo) as any
      if (!row) return { success: false, error: '未找到该报账任务' }
      const records = JSON.parse(row.records_json || '[]')
      return { success: true, data: { batchNo: row.batch_no, recordCount: row.record_count, records } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // 内网：回写报账任务推送结果。
  ipcMain.handle('reimbursement:markPushInboxResult', async (_event, payload: { batchNo: string; success: boolean }) => {
    try {
      if (!payload?.batchNo) return { success: false, error: '批次号为空' }
      const db = getDb()
      db.prepare(
        `UPDATE reimbursement_push_inbox SET push_status = ?, pushed_at = datetime('now'), updated_at = datetime('now') WHERE batch_no = ?`
      ).run(payload.success ? 'success' : 'failed', payload.batchNo)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })
}
