import { loadExcelJsWorkbook } from '../../services/readExternalWorkbook'
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron'
import ExcelJS from 'exceljs'
import path from 'node:path'
import { getDb, runInTransaction } from '../db/client'
import { integrationService } from '../services/balanceService'
import { assertExternalArchiveForRead } from '../../security/externalFileGuard'
import { assertImportReadableFile, authorizeImportFile, revokeImportFile } from '../security/paths'
import { excelCellToValue } from '../../services/excelIo'
import { schedulePushAccountSubjects } from '../services/mobileInvoiceSyncService'

import { historicalInvoiceEntries } from '../../../shared/invoiceInstallments'
import { assertInvoiceOverwriteAllowed } from '../services/invoiceInstallmentService'
import { normalizeBlanksForInsert, nullIfBlank } from '../services/invoiceDedup'

const IMPORT_TABLE_COLUMNS: Record<string, Set<string>> = {
  payment_voucher: new Set([
    'seq_no', 'budget_unit', 'voucher_no', 'fund_source', 'func_subject', 'dept_eco_class',
    'gov_eco_class', 'project_name', 'pay_amount', 'pay_date', 'settle_date', 'pay_method',
    'settle_method', 'voucher_status', 'payee_name', 'payee_account', 'payee_bank', 'summary',
    'is_gov_procurement', 'created_date', 'operator', 'indicator_no', 'indicator_summary',
    'fund_nature', 'year_month', 'budget_unit_short',
  ]),
  voucher_detail: new Set([
    'budget_unit', 'voucher_type', 'voucher_no', 'subject_code', 'subject_name', 'debit',
    'credit', 'summary', 'attachment_count', 'voucher_month',
  ]),
  invoice: new Set([
    'invoice_code', 'invoice_no', 'invoice_date', 'check_code', 'amount', 'tax_amount',
    'total_amount', 'total_amount_cn', 'seller_name', 'seller_tax_no', 'buyer_name',
    'buyer_tax_no', 'invoice_type', 'status', 'remark', 'file_path', 'payee_name',
    'pay_amount', 'payee_account', 'payee_bank', 'subject_id', 'archived', 'created_at',
    'budget_project', 'gov_eco_class', 'dept_eco_class', 'indicator_source', 'school',
    'school_short', 'school_code', 'budget_unit', 'reimbursement_date',
    'reimbursement_subject', 'summary', 'qr_raw', 'verify_status', 'verify_source',
    'mismatch_fields', 'confidence', 'total_amount_cn', 'drawer', 'batch_no', 'file_hash',
    'dup_warning_id', 'notes', 'ocr_raw', 'ocr_level', 'amount_source', 'amount_kind',
    'payee_match_status', 'import_status',
  ]),
  integration: new Set([
    'pay_amount', 'summary', 'budget_unit', 'budget_project', 'gov_eco_class',
    'dept_eco_class', 'payee_name', 'payee_account', 'payee_bank', 'indicator_source',
    'balance_id', 'archived', 'created_at',
  ]),
  balance: new Set([
    'unit_name', 'dept_eco_class', 'indicator_source', 'plan_available',
    'reimbursed_this_time', 'remaining', 'is_public_fund',
  ]),
  bank_account: new Set(['payee_name', 'payee_account', 'payee_bank', 'created_at', 'source']),
  account_subject: new Set([
    'name', 'sort_order', 'budget_project', 'gov_eco_class', 'dept_eco_class',
    'indicator_source', 'default_summary', 'is_common',
  ]),
  school_ref: new Set(['unit_code', 'unit_name', 'budget_unit', 'school_short', 'school_code', 'stage']),
}

const ALL_IMPORT_COLUMNS = new Set(
  Object.values(IMPORT_TABLE_COLUMNS).flatMap((columns) => Array.from(columns))
)

function assertExcelPath(filePath: string): string {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  if (!['.xlsx'].includes(ext)) throw new Error('仅支持导入 .xlsx 文件')
  return assertImportReadableFile(filePath)
}

function getAllowedColumns(tableName: string): Set<string> {
  const columns = IMPORT_TABLE_COLUMNS[tableName]
  if (!columns) throw new Error(`不支持导入到数据表：${tableName}`)
  return columns
}

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

// 从任意分隔符的日期里抽 year_month（YYYYMM）。兼容 2026-05-30 / 2026/5/30 / 20260530 / Date。
function toYearMonth(value: any): string {
  const s = String(excelCellToValue(value) ?? '').trim()
  const m = s.match(/(\d{4})\D*(\d{1,2})/)
  return m ? m[1] + m[2].padStart(2, '0') : ''
}

function toIntegerFlag(value: any): number {
  const s = String(excelCellToValue(value) ?? '').trim().toLowerCase()
  if (!s) return 0
  if (['1', 'true', 'yes', 'y', '是', '常用'].includes(s)) return 1
  if (['0', 'false', 'no', 'n', '否', '不常用'].includes(s)) return 0
  return Number(value) ? 1 : 0
}

function sanitizeMapping(tableName: string, mapping: Record<string, string>): Record<string, string> {
  const allowed = getAllowedColumns(tableName)
  const sanitized: Record<string, string> = {}
  for (const [header, field] of Object.entries(mapping || {})) {
    if (!field) continue
    if (!allowed.has(field)) throw new Error(`字段不允许导入：${field}`)
    sanitized[header] = field
  }
  if (!Object.keys(sanitized).length) throw new Error('请至少映射一个允许导入的字段')
  return sanitized
}

function sanitizePreviewMapping(mapping: Record<string, string>): Record<string, string> {
  const sanitized: Record<string, string> = {}
  for (const [header, field] of Object.entries(mapping || {})) {
    if (!field) continue
    if (!ALL_IMPORT_COLUMNS.has(field)) throw new Error(`字段不允许导入：${field}`)
    sanitized[header] = field
  }
  return sanitized
}

export function setupImportIpc() {
  ipcMain.handle('import:choose-file', async (event) => {
    const options: OpenDialogOptions = {
      title: '选择要导入的 Excel 文件',
      properties: ['openFile'],
      filters: [{ name: 'Excel 工作簿', extensions: ['xlsx'] }]
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return { success: true, canceled: true }
    return { success: true, canceled: false, filePath: authorizeImportFile(result.filePaths[0]) }
  })

  ipcMain.handle('import:readHeaders', async (_event, filePath: string) => {
    try {
      const safePath = assertExcelPath(filePath)
      await assertExternalArchiveForRead(safePath, 'Excel 文件')
      const workbook = new ExcelJS.Workbook()
      await loadExcelJsWorkbook(safePath, workbook)
      const sheet = workbook.worksheets[0] // take first sheet
      if (!sheet) throw new Error('No worksheets found')

      const row1 = sheet.getRow(1)
      const headers = row1.values as any[]
      // exceljs row values are 1-indexed array
      return { success: true, headers: headers.slice(1).map(h => String(h)) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('import:preview', async (_event, filePath: string, mapping: Record<string, string>) => {
    try {
      const safePath = assertExcelPath(filePath)
      await assertExternalArchiveForRead(safePath, 'Excel 文件')
      const safeMapping = sanitizePreviewMapping(mapping)
      const workbook = new ExcelJS.Workbook()
      await loadExcelJsWorkbook(safePath, workbook)
      const sheet = workbook.worksheets[0]
      
      const headers = sheet.getRow(1).values as any[]
      const headerNames = headers.slice(1).map(h => String(h))
      
      const rows = []
      for (let i = 2; i <= Math.min(11, sheet.rowCount); i++) {
        const rowValues = sheet.getRow(i).values as any[]
        const rowObj: any = {}
        headerNames.forEach((h, idx) => {
          const dbField = safeMapping[h]
          if (dbField) {
            rowObj[dbField] = excelCellToValue(rowValues[idx + 1])
          }
        })
        rows.push(rowObj)
      }
      return { success: true, rows }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('import:execute', async (_event, { filePath, tableName, mapping, duplicateStrategy }) => {
    try {
      const safePath = assertExcelPath(filePath)
      await assertExternalArchiveForRead(safePath, 'Excel 文件')
      const safeMapping = sanitizeMapping(tableName, mapping)
      const workbook = new ExcelJS.Workbook()
      await loadExcelJsWorkbook(safePath, workbook)
      const sheet = workbook.worksheets[0]
      
      const headers = sheet.getRow(1).values as any[]
      const headerNames = headers.slice(1).map(h => String(h))

      const db = getDb()
      
      let insertedCount = 0
      let skippedCount = 0
      
      runInTransaction(() => {
        for (let i = 2; i <= sheet.rowCount; i++) {
          const rowValues = sheet.getRow(i).values as any[]
          // skip empty rows
          if (!rowValues || rowValues.length === 0) continue;

          const rowObj: any = {}
          let hasData = false
          headerNames.forEach((h, idx) => {
            const dbField = safeMapping[h]
            if (dbField && rowValues[idx + 1] !== undefined) {
              rowObj[dbField] = excelCellToValue(rowValues[idx + 1])
              hasData = true
            }
          })

          if (!hasData) continue;

          if (tableName === 'payment_voucher') {
            const ym = toYearMonth(rowObj['settle_date'])
            if (ym) rowObj['year_month'] = ym
            const budget = rowObj['budget_unit']
            if (budget != null && budget !== '') {
              const b = String(budget)
              rowObj['budget_unit_short'] = b.length > 6 ? b.slice(6) : b
            }
          } else if (tableName === 'account_subject' && 'is_common' in rowObj) {
            rowObj['is_common'] = toIntegerFlag(rowObj['is_common'])
          } else if (tableName === 'integration' && 'dept_eco_class' in rowObj) {
            // 只读解析关联额度行，额度扣减延后至实际写入/覆盖成功后按净差额生效。
            rowObj['balance_id'] = integrationService.resolveBalanceId(db, rowObj['dept_eco_class'])
          }

          if (tableName === 'invoice') {
            const normalized = normalizeBlanksForInsert(rowObj)
            Object.assign(rowObj, normalized)
            rowObj.invoice_code = nullIfBlank(rowObj.invoice_code) ?? ''
            if (rowObj.status === '已报销') rowObj.reimbursement_entries = historicalInvoiceEntries(rowObj)
          }
          const keys = Object.keys(rowObj)
          const cols = keys.map(quoteIdent).join(', ')
          const placeholders = keys.map(() => '?').join(', ')
          const values = keys.map(k => rowObj[k])

          const tableSql = quoteIdent(tableName)
          if (duplicateStrategy === 'overwrite') {
            const existingId = findExistingRowIdByUniqueIndex(db, tableName, rowObj)
            if (tableName === 'invoice') {
              assertInvoiceOverwriteAllowed(db, rowObj, existingId)
            }
            if (existingId != null) {
              const beforeIntegration = tableName === 'integration'
                ? (db.prepare('SELECT balance_id, dept_eco_class, pay_amount FROM integration WHERE id = ?').get(existingId) as {
                    balance_id: number | null
                    dept_eco_class: string | null
                    pay_amount: number | null
                  } | undefined)
                : undefined
              const updatableKeys = keys.filter((k) => k !== 'id' && k !== 'sync_uid' && !k.startsWith('md_'))
              if (updatableKeys.length > 0) {
                const setClause = updatableKeys.map((k) => `${quoteIdent(k)} = ?`).join(', ')
                const updateValues = updatableKeys.map((k) => rowObj[k])
                const result = db.prepare(`UPDATE ${tableSql} SET ${setClause} WHERE id = ?`).run(...updateValues, existingId)
                if (result.changes > 0) {
                  if (tableName === 'integration' && beforeIntegration) {
                    const afterIntegration = {
                      balance_id: 'balance_id' in rowObj ? rowObj.balance_id : beforeIntegration.balance_id,
                      dept_eco_class: 'dept_eco_class' in rowObj ? rowObj.dept_eco_class : beforeIntegration.dept_eco_class,
                      pay_amount: 'pay_amount' in rowObj ? rowObj.pay_amount : beforeIntegration.pay_amount,
                    }
                    integrationService.applyUpdated(db, beforeIntegration, afterIntegration)
                  }
                  insertedCount++
                } else {
                  skippedCount++
                }
              } else {
                skippedCount++
              }
              continue
            }
          } else if (tableName === 'invoice') {
            const existingId = findExistingInvoiceRowId(db, rowObj)
            if (existingId != null) {
              if (duplicateStrategy === 'skip') {
                skippedCount++
                continue
              }
              throw new Error(`发票号码或指纹已存在（记录 #${existingId}），不能重复导入`)
            }
          }

          let sql = `INSERT INTO ${tableSql} (${cols}) VALUES (${placeholders})`
          if (duplicateStrategy === 'skip') {
            sql = `INSERT OR IGNORE INTO ${tableSql} (${cols}) VALUES (${placeholders})`
          }
          const result = db.prepare(sql).run(...values)
          if (result.changes > 0) insertedCount++
          else skippedCount++
          if (result.changes > 0 && tableName === 'integration') {
            integrationService.applyInserted(db, rowObj)
          }
        }
      })

      // 导入记账科目后即时同步到云端，供手机扫码端选择。
      if (tableName === 'account_subject' && insertedCount > 0) schedulePushAccountSubjects()

      revokeImportFile(safePath)
      return { success: true, insertedCount, skippedCount }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })
}

function findExistingInvoiceRowId(
  db: ReturnType<typeof getDb>,
  rowObj: Record<string, any>
): number | null {
  const qrRaw = nullIfBlank(rowObj.qr_raw)
  if (qrRaw) {
    const byQr = db.prepare('SELECT id FROM invoice WHERE qr_raw = ? LIMIT 1').get(qrRaw) as { id: number } | undefined
    if (byQr?.id != null) return byQr.id
  }
  const fileHash = nullIfBlank(rowObj.file_hash)
  if (fileHash) {
    const byHash = db.prepare('SELECT id FROM invoice WHERE file_hash = ? LIMIT 1').get(fileHash) as { id: number } | undefined
    if (byHash?.id != null) return byHash.id
  }
  const invoiceNo = nullIfBlank(rowObj.invoice_no)
  if (invoiceNo) {
    const invoiceCode = nullIfBlank(rowObj.invoice_code) ?? ''
    const byCodeNo = db.prepare(
      `SELECT id FROM invoice WHERE invoice_no = ? AND COALESCE(invoice_code, '') = ? LIMIT 1`
    ).get(invoiceNo, invoiceCode) as { id: number } | undefined
    if (byCodeNo?.id != null) return byCodeNo.id
    // 20 位数电发票不要求发票代码；按规范化完整 20 位号码兜底匹配。
    if (!invoiceCode && /^\d{20}$/.test(invoiceNo)) {
      const byDigitalNo = db.prepare(
        `SELECT id FROM invoice WHERE invoice_no = ? LIMIT 1`
      ).get(invoiceNo) as { id: number } | undefined
      if (byDigitalNo?.id != null) return byDigitalNo.id
    }
  }
  return null
}

function findExistingRowIdByUniqueIndex(
  db: ReturnType<typeof getDb>,
  tableName: string,
  rowObj: Record<string, any>
): number | null {
  const tableSql = quoteIdent(tableName)
  if (rowObj.id != null && rowObj.id !== '') {
    const byId = db.prepare(`SELECT id FROM ${tableSql} WHERE id = ? LIMIT 1`).get(rowObj.id) as { id: number } | undefined
    if (byId?.id != null) return byId.id
  }
  if (tableName === 'invoice') {
    return findExistingInvoiceRowId(db, rowObj)
  }
  const indexes = db.prepare(`PRAGMA index_list(${tableSql})`).all() as Array<{ name: string; unique: number }>
  for (const idx of indexes) {
    if (!idx.unique) continue
    const cols = (db.prepare(`PRAGMA index_info(${quoteIdent(idx.name)})`).all() as Array<{ name: string | null }>)
      .map((c) => c.name)
      .filter((name): name is string => Boolean(name) && name !== 'sync_uid')
    if (cols.length === 0) continue
    if (cols.some((col) => rowObj[col] === undefined || rowObj[col] === null || rowObj[col] === '')) continue
    const whereClause = cols.map((col) => `${quoteIdent(col)} = ?`).join(' AND ')
    const values = cols.map((col) => rowObj[col])
    const found = db.prepare(`SELECT id FROM ${tableSql} WHERE ${whereClause} LIMIT 1`).get(...values) as { id: number } | undefined
    if (found?.id != null) return found.id
  }
  return null
}
