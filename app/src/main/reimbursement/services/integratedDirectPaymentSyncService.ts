import { getDb } from '../db/client'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { getDataRootDir } from '../paths'
import {
  assertExternalBufferSize,
  assertExternalProcessingDeadline
} from '../../security/externalFileGuard'

export type IntegratedDirectPaymentSyncPayload = {
  entryRows?: unknown[]
  noticeRows?: unknown[]
  entryFile?: IntegratedDirectPaymentExportFile
  noticeFile?: IntegratedDirectPaymentExportFile
  source?: string
  batchId?: string
}

export type IntegratedDirectPaymentExportFile = {
  fileName: string
  base64: string
  size?: number
}

export type IntegratedDirectPaymentSyncResult = {
  batchId: string
  entryCount: number
  noticeCount: number
  entryStaleCount: number
  noticeStaleCount: number
  syncedAt: string
  entrySourceFilePath?: string
  noticeSourceFilePath?: string
}

type RowObject = Record<string, unknown>

type CodeName = {
  full: string
  code: string
  name: string
}

const ENTRY_COLUMNS = [
  'import_batch_id',
  'source_file_name',
  'source_file_path',
  'source_row_no',
  'sync_key',
  'sync_status',
  'last_synced_at',
  'indicator_doc_no',
  'fund_source',
  'effective_time',
  'project_name',
  'indicator_amount',
  'indicator_frozen_amount',
  'special_fund_flag',
  'plan_approved_amount',
  'plan_pending_decrease_amount',
  'paid_amount',
  'payable_balance',
  'paid_ratio',
  'budget_unit',
  'budget_unit_code',
  'budget_unit_name',
  'fund_nature',
  'fund_nature_code',
  'fund_nature_name',
  'functional_subject',
  'functional_subject_code',
  'functional_subject_name',
  'dept_economic_subject',
  'dept_economic_code',
  'dept_economic_name',
  'gov_economic_subject',
  'gov_economic_code',
  'gov_economic_name',
  'indicator_type',
  'project_category',
  'indicator_admin_dept',
  'business_admin_dept',
  'direct_fund_flag',
  'is_procurement',
  'is_salary',
  'parent_indicator_doc_no',
  'three_guarantees_flag',
  'indicator_description',
  'raw_json',
  'created_at',
]

const NOTICE_COLUMNS = [
  'import_batch_id',
  'source_file_name',
  'source_file_path',
  'source_row_no',
  'sync_key',
  'sync_status',
  'last_synced_at',
  'summary',
  'payment_voucher_no',
  'notice_no',
  'voucher_date',
  'pay_refund_amount',
  'budget_unit_code',
  'budget_unit_name',
  'budget_project',
  'fund_nature',
  'fund_nature_code',
  'fund_nature_name',
  'functional_subject',
  'functional_subject_code',
  'functional_subject_name',
  'gov_economic_subject',
  'gov_economic_code',
  'gov_economic_name',
  'dept_economic_subject',
  'dept_economic_code',
  'dept_economic_name',
  'payee_account',
  'payee_bank',
  'payee_name',
  'is_printed',
  'apply_date',
  'print_date',
  'print_count',
  'purpose',
  'raw_json',
  'created_at',
]

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function stamp(d = new Date()): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  )
}

function normalizeKey(key: string): string {
  return key.replace(/\s+/g, '').replace(/[()（）]/g, '').toLowerCase()
}

function asRow(value: unknown): RowObject {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as RowObject
  return { value }
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === null || value === undefined) return []
  return Array.isArray(value) ? value : [value]
}

function read(row: RowObject, keys: string[]): unknown {
  const keyMap = new Map<string, string>()
  for (const key of Object.keys(row)) keyMap.set(normalizeKey(key), key)
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(row, key)) {
      const value = row[key]
      if (value !== null && value !== undefined && String(value).trim() !== '') return value
    }
    const actual = keyMap.get(normalizeKey(key))
    if (actual) {
      const value = row[actual]
      if (value !== null && value !== undefined && String(value).trim() !== '') return value
    }
  }
  return ''
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value).replace(/\s+/g, ' ').trim()
}

function asNumber(value: unknown): number | null {
  const text = asText(value).replace(/,/g, '').replace(/%$/, '')
  if (!text) return null
  const num = Number(text)
  return Number.isFinite(num) ? num : null
}

function asInteger(value: unknown): number | null {
  const num = asNumber(value)
  return num === null ? null : Math.trunc(num)
}

function rawJson(row: RowObject): string {
  try {
    return JSON.stringify(row)
  } catch {
    return '{}'
  }
}

function sanitizeFileName(value: string): string {
  return (value || '一体化导出.xls')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || '一体化导出.xls'
}

function stripDataUrlPrefix(base64: string): string {
  const text = String(base64 || '')
  const comma = text.indexOf(',')
  return comma >= 0 ? text.slice(comma + 1) : text
}

function decodeExportFile(file: IntegratedDirectPaymentExportFile): Buffer {
  if (!file?.base64) throw new Error(`导出文件 ${file?.fileName || ''} 内容为空`)
  const buffer = Buffer.from(stripDataUrlPrefix(file.base64), 'base64')
  assertExternalBufferSize(buffer, file.fileName || '一体化 XML 文件')
  return buffer
}

function saveExportFile(kind: 'entry' | 'notice', file: IntegratedDirectPaymentExportFile, batchId: string): string {
  const dir = join(getDataRootDir(), '一体化采集', '直接支付导出')
  mkdirSync(dir, { recursive: true })
  const safeName = sanitizeFileName(file.fileName)
  const filePath = join(dir, `${kind === 'entry' ? '直接支付录入' : '入账通知书待登记'}_${batchId}_${safeName}`)
  writeFileSync(filePath, decodeExportFile(file))
  return filePath
}

function cellText(cell: any): string {
  const data = cell?.Data
  if (data === null || data === undefined) return ''
  if (typeof data === 'object') {
    const text = data['#text'] ?? data['#cdata'] ?? data.text ?? ''
    return asText(text)
  }
  return asText(data)
}

function xmlRowToArray(row: any): string[] {
  const result: string[] = []
  let colIndex = 0
  for (const cell of asArray(row?.Cell)) {
    const declaredIndex = Number(cell?.['@_ss:Index'] ?? cell?.['@_Index'])
    if (Number.isFinite(declaredIndex) && declaredIndex > 0) colIndex = declaredIndex - 1
    result[colIndex] = cellText(cell)
    colIndex += 1
  }
  return result
}

function parseSpreadsheetXmlRows(buffer: Buffer, label: string): RowObject[] {
  assertExternalBufferSize(buffer, label)
  const xml = buffer.toString('utf8').replace(/^\uFEFF/, '').trim()
  if (!xml) return []
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
  })
  const startedAt = Date.now()
  const workbook = parser.parse(xml)
  assertExternalProcessingDeadline(startedAt, label)
  const worksheets = asArray(workbook?.Workbook?.Worksheet)
  const firstTable = worksheets
    .map((sheet: any) => sheet?.Table)
    .find((table: any) => table && asArray(table.Row).length)
  if (!firstTable) throw new Error(`${label} 不是有效的一体化 Excel XML 文件：未找到工作表数据`)

  const rows = asArray(firstTable.Row).map(xmlRowToArray)
  const headerIndex = rows.findIndex((row) => row.filter((cell) => asText(cell)).length >= 3)
  if (headerIndex < 0) return []

  const headers = rows[headerIndex].map((cell) => asText(cell))
  return rows.slice(headerIndex + 1)
    .map((row) => {
      const out: RowObject = {}
      headers.forEach((header, index) => {
        if (header) out[header] = row[index] ?? ''
      })
      return out
    })
    .filter((row) => Object.values(row).some((value) => asText(value)))
}

function rowsFromExportFile(file: IntegratedDirectPaymentExportFile | undefined, label: string): RowObject[] {
  if (!file) return []
  return parseSpreadsheetXmlRows(decodeExportFile(file), label)
}

function stableHash(parts: unknown[]): string {
  return createHash('sha256')
    .update(parts.map((part) => asText(part)).join('|'))
    .digest('hex')
    .slice(0, 32)
}

function splitCodeName(value: unknown): CodeName {
  const full = asText(value)
  if (!full) return { full: '', code: '', name: '' }
  const match = /^([0-9A-Za-z][0-9A-Za-z_.-]{1,})[\s_:：-]+(.+)$/.exec(full)
  if (match) {
    return { full, code: match[1].trim(), name: match[2].trim() }
  }
  return { full, code: '', name: full }
}

function joinCodeName(code: string, name: string): string {
  if (code && name) return `${code} ${name}`
  return code || name
}

function readCodeName(
  row: RowObject,
  combinedKeys: string[],
  codeKeys: string[],
  nameKeys: string[]
): CodeName {
  const code = asText(read(row, codeKeys))
  const name = asText(read(row, nameKeys))
  const combined = asText(read(row, combinedKeys))
  if (code || name) return { full: combined || joinCodeName(code, name), code, name }
  return splitCodeName(combined)
}

function buildEntrySyncKey(row: RowObject, mapped: RowObject): string {
  const portalId = asText(read(row, [
    'pay_apply_id',
    'payApplyId',
    'pay_app_id',
    'payAppId',
    'pay_plan_id',
    'payPlanId',
    'balance_id',
    'balanceId',
    'bgt_id',
    'bgtId',
    'bgt_cor_bgt_doc_id',
    'bgtCorBgtDocId',
    'id',
  ]))
  if (portalId) return `entry:id:${portalId}`

  return `entry:hash:${stableHash([
    mapped.indicator_doc_no,
    mapped.project_name,
    mapped.budget_unit_code || mapped.budget_unit_name,
    mapped.fund_nature_code || mapped.fund_nature_name,
    mapped.functional_subject_code || mapped.functional_subject_name,
    mapped.dept_economic_code || mapped.dept_economic_name,
    mapped.gov_economic_code || mapped.gov_economic_name,
    mapped.parent_indicator_doc_no,
  ])}`
}

function buildNoticeSyncKey(row: RowObject, mapped: RowObject): string {
  const portalId = asText(read(row, [
    'pay_note_id',
    'payNoteId',
    'pay_voucher_id',
    'payVoucherId',
    'voucher_id',
    'voucherId',
    'id',
  ]))
  if (portalId) return `notice:id:${portalId}`
  if (mapped.notice_no) return `notice:no:${mapped.notice_no}`
  if (mapped.payment_voucher_no) return `notice:voucher:${mapped.payment_voucher_no}`

  return `notice:hash:${stableHash([
    mapped.payment_voucher_no,
    mapped.voucher_date,
    mapped.pay_refund_amount,
    mapped.payee_account,
    mapped.payee_name,
    mapped.budget_project,
  ])}`
}

function buildUpsertSql(tableName: string, columns: string[]): string {
  const placeholders = columns.map(() => '?').join(', ')
  const updateColumns = columns.filter((column) => !['sync_key', 'created_at'].includes(column))
  const updateClause = updateColumns.map((column) => `${column} = excluded.${column}`).join(', ')
  return `
    INSERT INTO ${tableName} (${columns.join(', ')})
    VALUES (${placeholders})
    ON CONFLICT(sync_key) DO UPDATE SET ${updateClause}
  `
}

function valuesFor(columns: string[], row: RowObject): unknown[] {
  return columns.map((column) => (row[column] === undefined ? null : row[column]))
}

function mapEntryRow(
  sourceRow: unknown,
  index: number,
  batchId: string,
  syncedAt: string,
  sourceMeta?: { fileName?: string; filePath?: string }
): RowObject {
  const row = asRow(sourceRow)
  const budgetUnit = readCodeName(
    row,
    ['预算单位', 'agency_code_name', 'agencyCodeName', 'agency_name', 'budget_unit'],
    ['预算单位编码', 'agency_code', 'agencyCode', 'budget_unit_code'],
    ['预算单位名称', 'agency_name', 'agencyName', 'budget_unit_name']
  )
  const fundNature = readCodeName(
    row,
    ['资金性质', 'fund_type_code_name', 'fundTypeCodeName', 'fund_nature'],
    ['资金性质编码', 'fund_type_code', 'fundTypeCode', 'fund_nature_code'],
    ['资金性质名称', 'fund_type_name', 'fundTypeName', 'fund_nature_name']
  )
  const functionalSubject = readCodeName(
    row,
    ['支出功能分类科目', 'exp_func_code_name', 'expFuncCodeName', 'functional_subject'],
    ['支出功能分类科目编码', 'exp_func_code', 'expFuncCode', 'functional_subject_code'],
    ['支出功能分类科目名称', 'exp_func_name', 'expFuncName', 'functional_subject_name']
  )
  const deptEconomic = readCodeName(
    row,
    ['部门支出经济分类', 'dep_bgt_eco_code_name', 'depBgtEcoCodeName', 'dept_economic_subject'],
    ['部门支出经济分类编码', 'dep_bgt_eco_code', 'depBgtEcoCode', 'dept_economic_code'],
    ['部门支出经济分类名称', 'dep_bgt_eco_name', 'depBgtEcoName', 'dept_economic_name']
  )
  const govEconomic = readCodeName(
    row,
    ['政府支出经济分类', 'gov_bgt_eco_code_name', 'govBgtEcoCodeName', 'gov_economic_subject'],
    ['政府支出经济分类编码', 'gov_bgt_eco_code', 'govBgtEcoCode', 'gov_economic_code'],
    ['政府支出经济分类名称', 'gov_bgt_eco_name', 'govBgtEcoName', 'gov_economic_name']
  )

  const mapped: RowObject = {
    import_batch_id: batchId,
    source_file_name: sourceMeta?.fileName || '一体化系统-直接支付录入',
    source_file_path: sourceMeta?.filePath || '',
    source_row_no: index + 1,
    sync_key: '',
    sync_status: 'active',
    last_synced_at: syncedAt,
    indicator_doc_no: asText(read(row, ['指标文号', 'bgt_doc_no', 'bgtDocNo', 'cor_bgt_doc_no', 'indicator_doc_no'])),
    fund_source: asText(read(row, ['经费来源', 'fund_source', 'fundSource', 'fund_source_name'])),
    effective_time: asText(read(row, ['生效时间', 'effective_time', 'effectiveTime', 'start_time', 'create_time'])),
    project_name: asText(read(row, ['项目', '项目名称', 'project_name', 'pro_name', 'dep_pro_name', 'bgt_pro_name'])),
    indicator_amount: asNumber(read(row, ['指标下达数', 'indicator_amount', 'bgt_amt', 'bgt_amount'])),
    indicator_frozen_amount: asNumber(read(row, ['指标冻结数', 'indicator_frozen_amount', 'frozen_amt', 'freeze_amt'])),
    special_fund_flag: asText(read(row, ['专门资金标识', 'special_fund_flag', 'spe_type_code_name'])),
    plan_approved_amount: asNumber(read(row, ['计划批复数', 'plan_approved_amount', 'plan_amt', 'pay_app_amt'])),
    plan_pending_decrease_amount: asNumber(read(row, ['计划在途调减数', 'plan_pending_decrease_amount', 'intrans_dec_amt'])),
    paid_amount: asNumber(read(row, ['已支付数', 'paid_amount', 'payed_amt', 'pay_amt'])),
    payable_balance: asNumber(read(row, ['可支付余额', 'pay_available_amt', 'payable_balance', 'pay_rmn_amt', 'available_amt'])),
    paid_ratio: asText(read(row, ['已支付百分比', 'paid_ratio', 'pay_percent'])),
    budget_unit: budgetUnit.full,
    budget_unit_code: budgetUnit.code,
    budget_unit_name: budgetUnit.name,
    fund_nature: fundNature.full,
    fund_nature_code: fundNature.code,
    fund_nature_name: fundNature.name,
    functional_subject: functionalSubject.full,
    functional_subject_code: functionalSubject.code,
    functional_subject_name: functionalSubject.name,
    dept_economic_subject: deptEconomic.full,
    dept_economic_code: deptEconomic.code,
    dept_economic_name: deptEconomic.name,
    gov_economic_subject: govEconomic.full,
    gov_economic_code: govEconomic.code,
    gov_economic_name: govEconomic.name,
    indicator_type: asText(read(row, ['指标类型', 'indicator_type', 'bgt_type_name'])),
    project_category: asText(read(row, ['项目类别', 'project_category', 'pro_cat_name'])),
    indicator_admin_dept: asText(read(row, ['指标管理处室', 'indicator_admin_dept', 'bgt_mof_dep_name'])),
    business_admin_dept: asText(read(row, ['业务主管处室', 'business_admin_dept', 'manage_mof_dep_name'])),
    direct_fund_flag: asText(read(row, ['直达资金标识', 'direct_fund_flag', 'is_dir_name', 'is_dir'])),
    is_procurement: asText(read(row, ['是否采购', 'is_procurement', 'is_gov_pur_name', 'is_gov_pur'])),
    is_salary: asText(read(row, ['是否工资', 'is_salary', 'is_sal_name', 'is_sal'])),
    parent_indicator_doc_no: asText(read(row, ['上级指标文号', 'parent_indicator_doc_no', 'sup_bgt_doc_no'])),
    three_guarantees_flag: asText(read(row, ['三保标识', 'three_guarantees_flag', 'three_pro_name'])),
    indicator_description: asText(read(row, ['指标说明', 'indicator_description', 'bgt_rem', 'remark'])),
    raw_json: rawJson(row),
    created_at: syncedAt,
  }
  mapped.sync_key = buildEntrySyncKey(row, mapped)
  return mapped
}

function mapNoticeRow(
  sourceRow: unknown,
  index: number,
  batchId: string,
  syncedAt: string,
  sourceMeta?: { fileName?: string; filePath?: string }
): RowObject {
  const row = asRow(sourceRow)
  const fundNature = readCodeName(
    row,
    ['资金性质', 'fund_type_code_name', 'fundTypeCodeName', 'fund_nature'],
    ['资金性质编码', 'fund_type_code', 'fundTypeCode', 'fund_nature_code'],
    ['资金性质名称', 'fund_type_name', 'fundTypeName', 'fund_nature_name']
  )
  const functionalSubject = readCodeName(
    row,
    ['支出功能分类科目', 'exp_func_code_name', 'expFuncCodeName', 'functional_subject'],
    ['支出功能分类科目编码', 'exp_func_code', 'expFuncCode', 'functional_subject_code'],
    ['支出功能分类科目名称', 'exp_func_name', 'expFuncName', 'functional_subject_name']
  )
  const govEconomic = readCodeName(
    row,
    ['政府支出经济分类', 'gov_bgt_eco_code_name', 'govBgtEcoCodeName', 'gov_economic_subject'],
    ['政府支出经济分类编码', 'gov_bgt_eco_code', 'govBgtEcoCode', 'gov_economic_code'],
    ['政府支出经济分类名称', 'gov_bgt_eco_name', 'govBgtEcoName', 'gov_economic_name']
  )
  const deptEconomic = readCodeName(
    row,
    ['部门支出经济分类', 'dep_bgt_eco_code_name', 'depBgtEcoCodeName', 'dept_economic_subject'],
    ['部门支出经济分类编码', 'dep_bgt_eco_code', 'depBgtEcoCode', 'dept_economic_code'],
    ['部门支出经济分类名称', 'dep_bgt_eco_name', 'depBgtEcoName', 'dept_economic_name']
  )

  const mapped: RowObject = {
    import_batch_id: batchId,
    source_file_name: sourceMeta?.fileName || '一体化系统-直接支付入账通知书登记待登记',
    source_file_path: sourceMeta?.filePath || '',
    source_row_no: index + 1,
    sync_key: '',
    sync_status: 'active',
    last_synced_at: syncedAt,
    summary: asText(read(row, ['摘要', 'summary', 'use_des'])),
    payment_voucher_no: asText(read(row, ['支付凭证号', 'pay_cert_no', 'payCertNo', 'pay_voucher_no'])),
    notice_no: asText(read(row, ['入账通知书编号', 'pay_note_no', 'payNoteNo', 'notice_no'])),
    voucher_date: asText(read(row, ['凭证日期', 'pay_date', 'payDate', 'voucher_date'])),
    pay_refund_amount: asNumber(read(row, ['支付（退款）金额', '支付退款金额', 'pay_amt', 'payAmt', 'pay_refund_amount'])),
    budget_unit_code: asText(read(row, ['预算单位编码', 'agency_code', 'agencyCode', 'budget_unit_code'])),
    budget_unit_name: asText(read(row, ['预算单位名称', 'agency_name', 'agencyName', 'budget_unit_name'])),
    budget_project: asText(read(row, ['预算项目', 'pro_name', 'dep_pro_name', 'budget_project'])),
    fund_nature: fundNature.full,
    fund_nature_code: fundNature.code,
    fund_nature_name: fundNature.name,
    functional_subject: functionalSubject.full,
    functional_subject_code: functionalSubject.code,
    functional_subject_name: functionalSubject.name,
    gov_economic_subject: govEconomic.full,
    gov_economic_code: govEconomic.code,
    gov_economic_name: govEconomic.name,
    dept_economic_subject: deptEconomic.full,
    dept_economic_code: deptEconomic.code,
    dept_economic_name: deptEconomic.name,
    payee_account: asText(read(row, ['收款人账号', 'payee_acct_no', 'payeeAcctNo', 'payee_account'])),
    payee_bank: asText(read(row, ['收款人开户行', 'payee_acct_bank_name', 'payeeAcctBankName', 'payee_bank'])),
    payee_name: asText(read(row, ['收款人名称', 'payee_acct_name', 'payeeAcctName', 'payee_name'])),
    is_printed: asText(read(row, ['是否打印', 'is_print_name', 'isPrintName', 'is_printed', 'is_print'])),
    apply_date: asText(read(row, ['申请日期', 'create_time', 'createTime', 'apply_date'])),
    print_date: asText(read(row, ['打印日期', 'print_time', 'printTime', 'print_date'])),
    print_count: asInteger(read(row, ['打印次数', 'print_num', 'printNum', 'print_count'])),
    purpose: asText(read(row, ['用途', 'use_des', 'purpose'])),
    raw_json: rawJson(row),
    created_at: syncedAt,
  }
  mapped.sync_key = buildNoticeSyncKey(row, mapped)
  return mapped
}

export function saveIntegratedDirectPaymentSync(
  payload: IntegratedDirectPaymentSyncPayload
): IntegratedDirectPaymentSyncResult {
  const batchId = payload.batchId || `portal-sync-${stamp()}`
  const syncedAt = new Date().toISOString()
  const entrySourceFilePath = payload.entryFile ? saveExportFile('entry', payload.entryFile, batchId) : ''
  const noticeSourceFilePath = payload.noticeFile ? saveExportFile('notice', payload.noticeFile, batchId) : ''
  const entryRows = payload.entryFile
    ? rowsFromExportFile(payload.entryFile, payload.entryFile.fileName || '直接支付录入')
    : (Array.isArray(payload.entryRows) ? payload.entryRows : [])
  const noticeRows = payload.noticeFile
    ? rowsFromExportFile(payload.noticeFile, payload.noticeFile.fileName || '入账通知书待登记')
    : (Array.isArray(payload.noticeRows) ? payload.noticeRows : [])
  const entrySourceMeta = payload.entryFile
    ? { fileName: payload.entryFile.fileName || '直接支付录入.xls', filePath: entrySourceFilePath }
    : undefined
  const noticeSourceMeta = payload.noticeFile
    ? { fileName: payload.noticeFile.fileName || '入账通知书待登记.xls', filePath: noticeSourceFilePath }
    : undefined
  const db = getDb()

  const upsertEntry = db.prepare(buildUpsertSql('integrated_direct_payment_entry', ENTRY_COLUMNS))
  const upsertNotice = db.prepare(buildUpsertSql('integrated_direct_payment_notice', NOTICE_COLUMNS))
  const txn = db.transaction(() => {
    db.prepare("UPDATE integrated_direct_payment_entry SET sync_status = 'stale'").run()
    db.prepare("UPDATE integrated_direct_payment_notice SET sync_status = 'stale'").run()
    entryRows.forEach((row, index) => {
      const mapped = mapEntryRow(row, index, batchId, syncedAt, entrySourceMeta)
      upsertEntry.run(...valuesFor(ENTRY_COLUMNS, mapped))
    })
    noticeRows.forEach((row, index) => {
      const mapped = mapNoticeRow(row, index, batchId, syncedAt, noticeSourceMeta)
      upsertNotice.run(...valuesFor(NOTICE_COLUMNS, mapped))
    })
    db.prepare("DELETE FROM integrated_direct_payment_entry WHERE sync_key IS NULL OR sync_key = ''").run()
    db.prepare("DELETE FROM integrated_direct_payment_notice WHERE sync_key IS NULL OR sync_key = ''").run()
  })
  txn()

  const entryStaleCount = Number(
    (db.prepare("SELECT COUNT(*) AS count FROM integrated_direct_payment_entry WHERE sync_status = 'stale'").get() as any)?.count || 0
  )
  const noticeStaleCount = Number(
    (db.prepare("SELECT COUNT(*) AS count FROM integrated_direct_payment_notice WHERE sync_status = 'stale'").get() as any)?.count || 0
  )

  return {
    batchId,
    entryCount: entryRows.length,
    noticeCount: noticeRows.length,
    entryStaleCount,
    noticeStaleCount,
    syncedAt,
    entrySourceFilePath: entrySourceFilePath || undefined,
    noticeSourceFilePath: noticeSourceFilePath || undefined,
  }
}
