import { readExternalWorkbook } from '../../services/readExternalWorkbook'
import * as XLSX from 'xlsx'
import { excelCellToValue } from '../../services/excelIo'
import { parseInvoiceDate } from '../../../shared/invoiceDate'

type DbStatement = {
  all: (...params: any[]) => any[]
  get: (...params: any[]) => any
  run: (...params: any[]) => { lastInsertRowid?: number | bigint }
}

type DbLike = {
  prepare: (sql: string) => DbStatement
}

export type InvoiceWorkbookField =
  | 'payee_name'
  | 'reimbursement_subject'
  | 'pay_amount'
  | 'invoice_date'
  | 'summary'
  | 'payee_account'
  | 'payee_bank'
  | 'remark'
  | 'gov_eco_class'
  | 'dept_eco_class'
  | 'indicator_source'
  | 'budget_project'
  | 'budget_unit'

export type InvoiceWorkbookCandidate = {
  sheetName: string
  headerRowNumber: number
  headerMap: Partial<Record<InvoiceWorkbookField, number>>
}

export type InvoiceWorkbookExtractedRow = {
  rowNumber: number
  data: Record<string, any>
}

export type InvoiceWorkbookExtractResult = {
  matched: boolean
  sheetName?: string
  headerRowNumber?: number
  rows: InvoiceWorkbookExtractedRow[]
  skippedCount: number
  /** 其中因为开票日期缺失或写错而被跳过的行数，单独报告，别混在 skippedCount 里说不清。 */
  missingDateCount: number
  /** 被跳过的行号与原因，最多留前若干条供界面回显。 */
  dateIssues: Array<{ rowNumber: number; message: string }>
  reason?: string
}

export type InvoiceWorkbookImportResult = InvoiceWorkbookExtractResult & {
  importedCount: number
  insertedIds: number[]
}

// 用于**识别**这是不是一张发票登记表。开票日期故意不在这里：
// 老模板没有那一列，加进来会让整个工作簿识别不出、被路由去别的模块，
// 用户看到的会是"未找到工作表"之类完全不相干的报错。
// 识别照旧，然后在 extract 阶段单独检查开票日期列，给一句能照着做的话。
const REQUIRED_FIELDS = ['payee_name', 'reimbursement_subject', 'pay_amount'] as const

// 开票日期是第 4 层软查重（收款人 + 开票日期 + 金额）的鉴别力来源，见 invoiceDedup.ts。
// 缺这一列就整表拒收：批量导入是最容易一次性灌进几十张无保护发票的入口，
// 在这里放行等于把查重的窟窿开到最大。
const REQUIRED_DATE_FIELD: InvoiceWorkbookField = 'invoice_date'

const HEADER_ALIASES: Record<InvoiceWorkbookField, string[]> = {
  payee_name: ['收款人姓名', '收款人名称', '实际收款人', '收款人', '收款单位'],
  invoice_date: ['开票日期', '发票日期', '开票时间', '发票时间'],
  reimbursement_subject: ['记账科目', '报账科目', '报销科目', '支出科目'],
  pay_amount: ['支付金额', '报销金额', '付款金额', '金额'],
  summary: ['摘要', '用途', '事由'],
  payee_account: ['账号', '收款人账号', '收款账号', '银行账号'],
  payee_bank: ['开户银行', '开户行', '收款银行'],
  remark: ['发票内容备注', '发票备注', '备注'],
  gov_eco_class: ['政府经济分类', '政府经济分类科目'],
  dept_eco_class: ['部门经济分类', '部门经济分类科目'],
  indicator_source: ['指标来源'],
  budget_project: ['预算项目'],
  budget_unit: ['预算单位', '单位名称', '报账单位'],
}

function text(value: unknown): string {
  const cellValue = excelCellToValue(value)
  if (cellValue === undefined || cellValue === null) return ''
  return String(cellValue).replace(/\u00a0/g, ' ').trim()
}

export function normalizeInvoiceWorkbookHeader(value: unknown): string {
  return text(value)
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/[＊*]/g, '')
    .replace(/[：:]/g, '')
    .trim()
}

function normalizeLookupKey(value: unknown): string {
  return text(value).replace(/\s+/g, '')
}

function detectHeaderField(value: unknown): InvoiceWorkbookField | null {
  const normalized = normalizeInvoiceWorkbookHeader(value)
  if (!normalized) return null
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<[InvoiceWorkbookField, string[]]>) {
    if (aliases.some((alias) => normalized === alias || normalized.startsWith(alias))) {
      return field
    }
  }
  return null
}

/**
 * 逐行取值。`values` 用单元格的**显示值**（`cell.w`），这是金额等字段一直以来的口径。
 *
 * 但日期不能用显示值：Excel 把日期存成序列号，`w` 是按本地格式渲染出来的
 * `9/15/26` 这种——月日顺序随区域设置变，解析它等于猜。所以额外带一份
 * `rawValues`（`cell.v`），日期列专走这一份：cellDates 打开时它是 Date 对象，
 * 关着时是序列号，两种 parseInvoiceDate 都认得。
 */
function sheetRows(sheet: XLSX.WorkSheet): Array<{ rowNumber: number; values: unknown[]; rawValues: unknown[] }> {
  const ref = sheet['!ref']
  if (!ref) return []
  const range = XLSX.utils.decode_range(ref)
  const rows: Array<{ rowNumber: number; values: unknown[]; rawValues: unknown[] }> = []
  for (let rowIndex = range.s.r; rowIndex <= range.e.r; rowIndex += 1) {
    const values: unknown[] = []
    const rawValues: unknown[] = []
    let hasValue = false
    for (let colIndex = range.s.c; colIndex <= range.e.c; colIndex += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r: rowIndex, c: colIndex })] as XLSX.CellObject | undefined
      const value = cell?.w ?? cell?.v ?? ''
      if (text(value)) hasValue = true
      values.push(value)
      rawValues.push(cell?.v ?? cell?.w ?? '')
    }
    if (hasValue) rows.push({ rowNumber: rowIndex + 1, values, rawValues })
  }
  return rows
}

function findHeaderRow(rows: Array<{ rowNumber: number; values: unknown[] }>): InvoiceWorkbookCandidate | null {
  for (const row of rows.slice(0, 20)) {
    const headerMap: Partial<Record<InvoiceWorkbookField, number>> = {}
    row.values.forEach((value, index) => {
      const field = detectHeaderField(value)
      if (field && headerMap[field] === undefined) headerMap[field] = index
    })
    if (REQUIRED_FIELDS.every((field) => headerMap[field] !== undefined)) {
      return { sheetName: '', headerRowNumber: row.rowNumber, headerMap }
    }
  }
  return null
}

function countKnownInvoiceHeaders(rows: Array<{ rowNumber: number; values: unknown[] }>): number {
  const fields = new Set<InvoiceWorkbookField>()
  for (const row of rows.slice(0, 20)) {
    for (const value of row.values) {
      const field = detectHeaderField(value)
      if (field) fields.add(field)
    }
  }
  return fields.size
}

function invoiceRegistrationSheetNames(workbook: XLSX.WorkBook): string[] {
  return workbook.SheetNames.filter((name) => normalizeLookupKey(name) === '发票登记')
}

function orderedSheetNames(workbook: XLSX.WorkBook): string[] {
  const exact = invoiceRegistrationSheetNames(workbook)
  return exact.length ? exact : workbook.SheetNames
}

export function detectInvoiceWorkbookSheet(workbook: XLSX.WorkBook): InvoiceWorkbookCandidate | null {
  for (const sheetName of orderedSheetNames(workbook)) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const candidate = findHeaderRow(sheetRows(sheet))
    if (candidate) return { ...candidate, sheetName }
  }
  return null
}

export function isInvoiceWorkbook(workbook: XLSX.WorkBook): boolean {
  return detectInvoiceWorkbookSheet(workbook) !== null
}

export async function isInvoiceWorkbookFile(filePath: string): Promise<boolean> {
  try {
    const workbook = (await readExternalWorkbook(filePath, { cellDates: true }))
    return isInvoiceWorkbook(workbook)
  } catch {
    return false
  }
}

export function shouldRouteToInvoiceWorkbook(workbook: XLSX.WorkBook): boolean {
  if (isInvoiceWorkbook(workbook)) return true
  return invoiceRegistrationSheetNames(workbook).some((sheetName) => {
    const sheet = workbook.Sheets[sheetName]
    return sheet ? countKnownInvoiceHeaders(sheetRows(sheet)) >= 2 : false
  })
}

export async function shouldRouteToInvoiceWorkbookFile(filePath: string): Promise<boolean> {
  try {
    const workbook = (await readExternalWorkbook(filePath, { cellDates: true }))
    return shouldRouteToInvoiceWorkbook(workbook)
  } catch {
    return false
  }
}

function getValue(row: unknown[], headerMap: Partial<Record<InvoiceWorkbookField, number>>, field: InvoiceWorkbookField): unknown {
  const index = headerMap[field]
  return index === undefined ? '' : row[index]
}

function normalizeWorkbookDateCandidate(rawValue: unknown, displayValue: unknown): unknown {
  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    // SheetJS cellDates:true 将 Excel 日期时间写为 UTC 时间戳；加 30 秒容差消除毫秒浮点抖动后取 UTC 年月日，避免 16:00 后跨日。
    const shifted = new Date(rawValue.getTime() + 30_000)
    return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
  }
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    if (rawValue > 0 && rawValue < 19000101) {
      return Math.floor(rawValue + 1e-6)
    }
    return rawValue
  }
  const candidate = text(rawValue) ? String(rawValue).trim() : String(displayValue ?? '').trim()
  return candidate.replace(/(?:\s+|T)\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/, '').trim()
}

function parseAmount(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value * 100) / 100
  }
  const raw = text(value)
  if (!raw) return null
  const negative = /^[(（].*[)）]$/.test(raw)
  const normalized = raw.replace(/[￥¥,\s，]/g, '').replace(/[()（）]/g, '')
  if (!normalized) return null
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed)) return null
  return Math.round((negative ? -parsed : parsed) * 100) / 100
}

export function extractInvoiceWorkbookRows(workbook: XLSX.WorkBook): InvoiceWorkbookExtractResult {
  const candidate = detectInvoiceWorkbookSheet(workbook)
  if (!candidate) {
    const hasInvoiceSheet = invoiceRegistrationSheetNames(workbook).length > 0
    return {
      matched: false,
      rows: [],
      skippedCount: 0,
      missingDateCount: 0,
      dateIssues: [],
      reason: hasInvoiceSheet
        ? '找到“发票登记”表，但前20行没有同时包含“收款人姓名/记账科目/支付金额”的表头'
        : '未找到“发票登记”表，且没有同时包含“收款人姓名/记账科目/支付金额”的表头',
    }
  }

  if (candidate.headerMap[REQUIRED_DATE_FIELD] === undefined) {
    return {
      matched: false,
      rows: [],
      skippedCount: 0,
      missingDateCount: 0,
      dateIssues: [],
      reason:
        `“${candidate.sheetName}”缺少「开票日期」列，不能导入。` +
        '请在表里加一列「开票日期」（8 位数字即可，如 20260915）后重新导入——' +
        '没有开票日期的发票不参与重复报账检查。',
    }
  }

  const sheet = workbook.Sheets[candidate.sheetName]
  const rows = sheetRows(sheet)
  const headerIndex = rows.findIndex((row) => row.rowNumber === candidate.headerRowNumber)
  const importedRows: InvoiceWorkbookExtractedRow[] = []
  let skippedCount = 0
  let missingDateCount = 0
  const dateIssues: Array<{ rowNumber: number; message: string }> = []

  for (const row of rows.slice(headerIndex + 1)) {
    const payeeName = text(getValue(row.values, candidate.headerMap, 'payee_name'))
    const subjectName = text(getValue(row.values, candidate.headerMap, 'reimbursement_subject'))
    const rawAmt = getValue(row.rawValues, candidate.headerMap, 'pay_amount')
    const amount = typeof rawAmt === 'number'
      ? parseAmount(rawAmt)
      : parseAmount(getValue(row.values, candidate.headerMap, 'pay_amount'))
    const optionalValues = [
      'summary',
      'payee_account',
      'payee_bank',
      'remark',
      'gov_eco_class',
      'dept_eco_class',
      'indicator_source',
      'budget_project',
      'budget_unit',
    ].map((field) => text(getValue(row.values, candidate.headerMap, field as InvoiceWorkbookField)))

    if (!payeeName && !subjectName && amount === null && optionalValues.every((value) => !value)) {
      continue
    }
    if (!payeeName || !subjectName || amount === null || amount <= 0) {
      skippedCount += 1
      continue
    }

    // 开票日期逐行必填。批量导入不给「日期不清」的出口：那是手工录入时
    // 针对单张票的**有意**例外，而这里一个空单元格多半是漏填，
    // 放行就等于悄悄灌进一批没有查重保护的发票。
    const rawDate = getValue(row.rawValues, candidate.headerMap, 'invoice_date')
    const displayDate = getValue(row.values, candidate.headerMap, 'invoice_date')
    const dateResult = parseInvoiceDate(normalizeWorkbookDateCandidate(rawDate, displayDate))
    if (!dateResult.ok) {
      skippedCount += 1
      missingDateCount += 1
      if (dateIssues.length < 10) dateIssues.push({ rowNumber: row.rowNumber, message: dateResult.message })
      continue
    }

    const data: Record<string, any> = {
      payee_name: payeeName,
      reimbursement_subject: subjectName,
      pay_amount: amount,
      invoice_date: dateResult.value,
      status: '待报销',
      archived: 0,
      verify_status: 'manual',
      verify_source: 'excel',
      amount_source: 'manual',
      amount_kind: 'pay_amount',
      import_status: 'EXCEL_IMPORTED',
    }

    for (const field of ['summary', 'payee_account', 'payee_bank', 'remark', 'gov_eco_class', 'dept_eco_class', 'indicator_source', 'budget_project', 'budget_unit'] as InvoiceWorkbookField[]) {
      const value = text(getValue(row.values, candidate.headerMap, field))
      if (value) data[field] = value
    }

    importedRows.push({ rowNumber: row.rowNumber, data })
  }

  return {
    matched: true,
    sheetName: candidate.sheetName,
    headerRowNumber: candidate.headerRowNumber,
    rows: importedRows,
    skippedCount,
    missingDateCount,
    dateIssues,
    reason: importedRows.length
      ? undefined
      : missingDateCount > 0
        ? `识别到发票登记表，但 ${missingDateCount} 行的开票日期为空或写错，没有可导入的数据行`
        : '识别到发票登记表，但没有可导入的数据行',
  }
}

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`
}

function tableColumns(db: DbLike, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${quoteIdent(tableName)})`).all() as Array<{ name: string }>
  return new Set(rows.map((row) => row.name))
}

function localDateTime(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

function loadSubjectMap(db: DbLike): Map<string, any> {
  const columns = tableColumns(db, 'account_subject')
  if (!columns.has('name')) return new Map()
  const wanted = ['id', 'name', 'budget_project', 'gov_eco_class', 'dept_eco_class', 'indicator_source', 'default_summary']
    .filter((column) => columns.has(column))
  const rows = db.prepare(`SELECT ${wanted.map(quoteIdent).join(', ')} FROM account_subject`).all() as any[]
  const map = new Map<string, any>()
  for (const row of rows) {
    const key = normalizeLookupKey(row.name)
    if (key && !map.has(key)) map.set(key, row)
  }
  return map
}

function findBankAccount(db: DbLike, payeeName: string): any | null {
  const exact = db.prepare('SELECT payee_name, payee_bank, payee_account FROM bank_account WHERE payee_name = ? LIMIT 1').get(payeeName) as any
  if (exact) return exact
  const target = normalizeLookupKey(payeeName)
  if (!target) return null
  const rows = db.prepare('SELECT payee_name, payee_bank, payee_account FROM bank_account').all() as any[]
  return rows.find((row) => normalizeLookupKey(row.payee_name) === target) || null
}

function completeRowFromDictionaries(db: DbLike, row: Record<string, any>, subjects: Map<string, any>): Record<string, any> {
  const completed = { ...row }
  const subject = subjects.get(normalizeLookupKey(row.reimbursement_subject))
  if (subject) {
    completed.subject_id = subject.id
    if (!completed.budget_project && subject.budget_project) completed.budget_project = subject.budget_project
    if (!completed.gov_eco_class && subject.gov_eco_class) completed.gov_eco_class = subject.gov_eco_class
    if (!completed.dept_eco_class && subject.dept_eco_class) completed.dept_eco_class = subject.dept_eco_class
    if (!completed.indicator_source && subject.indicator_source) completed.indicator_source = subject.indicator_source
    if (!completed.summary && subject.default_summary) completed.summary = subject.default_summary
  }

  const bank = completed.payee_name ? findBankAccount(db, completed.payee_name) : null
  if (bank) {
    if (!completed.payee_account && bank.payee_account) completed.payee_account = bank.payee_account
    if (!completed.payee_bank && bank.payee_bank) completed.payee_bank = bank.payee_bank
  }

  if (!completed.created_at) completed.created_at = localDateTime()
  return completed
}

function insertInvoiceRow(db: DbLike, row: Record<string, any>): number {
  const columns = tableColumns(db, 'invoice')
  const writable = Object.keys(row).filter((key) => columns.has(key) && row[key] !== undefined)
  if (!writable.length) throw new Error('没有可写入发票登记的字段')
  const sql = `INSERT INTO invoice (${writable.map(quoteIdent).join(', ')}) VALUES (${writable.map(() => '?').join(', ')})`
  const info = db.prepare(sql).run(...writable.map((key) => row[key]))
  return Number(info.lastInsertRowid)
}

export async function importInvoiceWorkbook(filePath: string): Promise<InvoiceWorkbookImportResult> {
  const workbook = (await readExternalWorkbook(filePath, { cellDates: true }))
  const extracted = extractInvoiceWorkbookRows(workbook)
  if (!extracted.matched || extracted.rows.length === 0) {
    return { ...extracted, importedCount: 0, insertedIds: [] }
  }

  const { getDb, runInTransaction } = await import('../db/client')
  const { findSoftDuplicate } = await import('./invoiceDedup')
  const db = getDb()
  const insertedIds: number[] = []
  runInTransaction(() => {
    const subjects = loadSubjectMap(db)
    for (const row of extracted.rows) {
      const completed = completeRowFromDictionaries(db, row.data, subjects)
      if (!completed.dup_warning_id) {
        const duplicate = findSoftDuplicate({
          payeeName: completed.payee_name,
          invoiceDate: completed.invoice_date,
          payAmount: completed.pay_amount,
        })
        if (duplicate) completed.dup_warning_id = duplicate.id
      }
      insertedIds.push(insertInvoiceRow(db, completed))
    }
  })

  return {
    ...extracted,
    importedCount: insertedIds.length,
    insertedIds,
  }
}
