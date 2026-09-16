import { ipcMain, shell } from 'electron'
import { selectInstallmentAmount } from '../../../shared/invoiceInstallments'
import { activeBatchDetails, cancelInstallmentBatch, saveInstallment } from '../services/invoiceInstallmentService'
import { getDb } from '../db/client'
import ExcelJS from 'exceljs'
import fs from 'fs'
import path from 'path'
import { createHash } from 'crypto'
import { getReimbursementExportDir } from '../paths'
import { getSetting as getAppSetting } from '../services/settingsService'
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
    `SELECT MAX(batch_no) as max_no FROM (SELECT batch_no FROM invoice UNION SELECT batch_no FROM reimbursement_batch) WHERE batch_no LIKE ?`
  ).get(`${prefix}%`) as { max_no?: string } | undefined
  if (!row?.max_no) return `${prefix}001`
  const seq = parseInt(row.max_no.slice(-3), 10) + 1
  if (seq > 999) throw new Error('当天报账批次已达上限')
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
  amount?: number
  reimbursementSubject?: string
  summary?: string
  deptEcoClass?: string
}

type ReimbursementOverrides = Record<string, ReimbursementOverride>

type GeneratedBatchFiles = {
  importPath?: string
  reportFingerprint?: string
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

function reportFingerprint(data: any): string {
  return createHash('sha256').update(JSON.stringify([data.date, data.batchNo, data.detailRows])).digest('hex')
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
  // 单位信息以「单位设置」里的统一 unit 配置为准（app_settings 的 unit 这个 JSON）。
  // 这里原先直接读扁平的 unit_code 行，而单位设置根本不写那一行，于是每次都退回
  // 写死的默认值 —— 那是另一所学校的代码，会把本单位的款项报到别人单位名下。
  // 取不到就明确报错，不允许拿别人的单位代码顶上。
  const unitCode = getAppSetting('unit_code').trim()
  if (!unitCode) throw new Error('未设置单位代码，请先在「单位设置」里填写单位代码，再生成报账表')
  const unitName = getAppSetting('unit_name').trim()
  const unitShort = getAppSetting('unit_short').trim() || unitName
  const errors: string[] = []

  const detailRows = invoiceRows.map((row, index) => {
    const override = getOverride(overrides, row.id)
    const subject = override.reimbursementSubject ?? row.reimbursement_subject ?? ''
    const subjectInfo = subjectMap.get(String(subject).trim()) || {}
    const amount = row.installment_amount ?? selectInstallmentAmount(row, override.amount)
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
  return activeBatchDetails(db, batchNo).map(detail => ({
    id: detail.id, invoice_no: detail.invoiceNo, payee_name: detail.payeeName,
    payee_bank: detail.payeeBank, payee_account: detail.payeeAccount,
    reimbursement_subject: detail.reimbursementSubject, summary: detail.summary,
    dept_eco_class: detail.deptEcoClass, remark: detail.remark,
    installment_amount: detail.amount, reimbursement_date: detail.date,
  }))
}

function parseBatchDate(batchNo: string): string {
  return String(batchNo || '').slice(0, 8).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
}

function buildArchivedBatchReportData(batchNo: string): any {
  const db = getDb()
  if (!activeBatchDetails(db, batchNo).length) throw new Error('该批次已撤销或不存在')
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
        const current = activeBatchDetails(db, batchNo)
        const signature = (rows: any[]) => JSON.stringify(rows.map(row => [row.invoiceNo, Math.round(row.amount * 100)]).sort())
        if (signature(current) !== signature(parsed.detailRows)) throw new Error('批次明细与历史报表不一致，请先处理同步冲突')
        return parsed
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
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
  buildArchivedBatchReportData(batchNo)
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
      if (new Set(invoiceIds.map(Number)).size !== invoiceIds.length) throw new Error('发票不能重复选择')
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
      return { success: true, data: { ...data, importPath, reportFingerprint: reportFingerprint(data) } }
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
      if (invoiceIds.length > 100 || new Set(invoiceIds.map(Number)).size !== invoiceIds.length) throw new Error('每批最多100张且不能重复选择')
      const occupied = db.prepare('SELECT COUNT(*) as c FROM reimbursement_batch WHERE batch_no = ?').get(batchNo) as any
      if ((occupied?.c || 0) > 0) {
        return { success: false, error: `批次号 ${batchNo} 已存在，请重新生成报账表` }
      }
      const invoiceRows = getInvoicesByIds(db, invoiceIds.map(Number))
      if (invoiceRows.length !== invoiceIds.length) return { success: false, error: '部分发票不存在，请刷新后重试' }
      const invalid = invoiceRows.find(row => row.status && row.status !== '待报销')
      if (invalid) return { success: false, error: `发票 #${invalid.id} 当前状态不是待报销` }
      const batchData = buildPackageData(invoiceRows, dateStr, batchNo, overrides)
      if (generatedFiles?.importPath && generatedFiles.reportFingerprint !== reportFingerprint(batchData)) {
        throw new Error('发票内容或剩余金额已改变，请重新生成报账表')
      }
      if (batchData.errors.length) {
        return { success: false, error: batchData.errors.slice(0, 8).join('；') + (batchData.errors.length > 8 ? `；另有${batchData.errors.length - 8}项` : '') }
      }

      const txn = db.transaction(() => {
        for (const row of batchData.detailRows) {
          saveInstallment(db, row.id, dateStr, batchNo, row)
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
      if (invoiceIds.length > 100 || new Set(invoiceIds.map(Number)).size !== invoiceIds.length) throw new Error('每批最多100张且不能重复选择')
      const invoiceRows = getInvoicesByIds(db, invoiceIds.map(Number))
      if (invoiceRows.length !== invoiceIds.length) throw new Error('部分发票不存在')
      const data = buildPackageData(invoiceRows, dateStr, batchNo)
      if (data.errors.length) throw new Error(data.errors.join('；'))
      const txn = db.transaction(() => {
        for (const row of data.detailRows) saveInstallment(db, row.id, dateStr, batchNo, row)
        upsertBatchReportRecord(db, batchNo, dateStr, { reportData: data })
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
      const grouped = new Map<string, any>()
      const metadata = new Map((db.prepare(`SELECT batch_no, import_path, import_status, push_status,
        push_started_at, push_finished_at, push_message, last_error FROM reimbursement_batch`).all() as any[]).map(row => [row.batch_no, row]))
      for (const detail of activeBatchDetails(db)) {
        if (!detail.batchNo || (yearMonth && !detail.date.startsWith(yearMonth))) continue
        const current = grouped.get(detail.batchNo) || {
          ...metadata.get(detail.batchNo), batch_no: detail.batchNo, cnt: 0, total_amount: 0, date: detail.date,
        }
        current.cnt++
        current.total_amount = Math.round((current.total_amount + detail.amount) * 100) / 100
        grouped.set(detail.batchNo, current)
      }
      const rows = [...grouped.values()].sort((a, b) => b.batch_no.localeCompare(a.batch_no))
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
      const affected = cancelInstallmentBatch(db, batchNo)
      return { success: true, data: { affected } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

}
