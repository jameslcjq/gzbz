import { session, type Session } from 'electron'
import { all, getDatabase, run } from '../db/connection'
import { portalPartitionPrefix } from '../config/paths'
import { portalBaseUrl } from '../../shared/portalHost'
import { readUnitSettings } from './unitSettings'
import type { SalaryExportSaltype } from '../../shared/types'
import type {
  HistorySalaryFieldColumn,
  HistorySalaryFieldConfig,
  HistorySalaryClearResult,
  HistorySalaryPeriod,
  HistorySalaryPeriodSummary,
  HistorySalaryRecord,
  HistorySalaryRecordPage,
  HistorySalaryRecordQuery,
  HistorySalarySnapshotSource,
  HistorySalarySyncResult
} from '../../shared/historySalary'
import { historyPeriodWriteRejection } from '../../shared/historySalary'
import {
  buildHistorySalaryFieldConfig,
  buildHistorySalarySnapshotRecord,
  mergeHistorySalaryFieldColumns,
  reportedHistorySalaryRowTotal,
  selectHistorySalaryFieldConfigs,
  type HistorySalarySnapshotRecord
} from './historySalarySnapshot'

type PortalAgency = {
  agencyId: string
  agencyCode: string
  agencyName: string
}

type StoredPeriodRow = {
  id: number
  year: number
  month: number
  row_count: number
  valid_row_count: number
  raw_complete: number
  salary_categories: string
  synced_at: string
  snapshot_source: string
  sealed: number
}

type StoredRecordRow = {
  id: number
  year: number
  month: number
  salary_type_id: string
  salary_category: string
  batch_id: string
  batch_name: string
  unit_code: string
  unit_name: string
  name: string
  id_card: string
  values_json: string
  raw_json: string
  field_configs_json: string
  raw_complete: number
}

type StoredFieldConfigRow = {
  field_configs_json: string
}

type HistorySalarySyncContext = {
  unitKey: string
  available: HistorySalaryPeriod[]
  existing: HistorySalaryPeriodSummary[]
  portalSession: Session
  agency: PortalAgency
  saltypes: SalaryExportSaltype[]
}

const portalBase = portalBaseUrl(process.env)
const historyMenuId = 'ede8c46b689746e48544943b30fb6772'
const historyStartYear = 2000

export async function listHistorySalaryPeriods(): Promise<HistorySalaryPeriodSummary[]> {
  const unit = await readUnitSettings()
  const database = await getDatabase()
  await ensureHistorySalaryTables()
  const rows = await all<StoredPeriodRow>(
    database,
    `SELECT id, year, month, row_count, valid_row_count, raw_complete, salary_categories, synced_at,
            snapshot_source, sealed
     FROM history_salary_periods
     WHERE unit_key = ?
     ORDER BY year DESC, month DESC`,
    [historyUnitKey(unit.unitImportCode, unit.unitFullName)]
  )
  return rows.map((row) => ({
    year: row.year,
    month: row.month,
    rowCount: row.row_count,
    validRowCount: row.valid_row_count,
    rawComplete: row.raw_complete === 1,
    salaryCategories: parseStringArray(row.salary_categories),
    syncedAt: row.synced_at,
    snapshotSource: row.snapshot_source === 'local' ? 'local' : 'integrated',
    sealed: Number(row.sealed) === 1
  }))
}

export async function listHistorySalaryRecords(period: HistorySalaryPeriod): Promise<HistorySalaryRecord[]> {
  const unit = await readUnitSettings()
  const database = await getDatabase()
  await ensureHistorySalaryTables()
  const rows = await all<StoredRecordRow>(
    database,
    `SELECT r.id, p.year, p.month, r.salary_type_id, r.salary_category, r.batch_id, r.batch_name,
            r.unit_code, r.unit_name, r.name, r.id_card, r.values_json, r.raw_json,
            p.field_configs_json, p.raw_complete
     FROM history_salary_records r
     JOIN history_salary_periods p ON p.id = r.period_id
     WHERE p.unit_key = ? AND p.year = ? AND p.month = ?
       AND TRIM(r.name) <> '' AND TRIM(r.id_card) <> ''
     ORDER BY r.salary_category, r.name, r.id_card, r.id`,
    [historyUnitKey(unit.unitImportCode, unit.unitFullName), period.year, period.month]
  )
  return rows.map(toHistorySalaryRecord)
}

export async function queryHistorySalaryRecords(
  query: HistorySalaryRecordQuery = {}
): Promise<HistorySalaryRecordPage> {
  const unit = await readUnitSettings()
  const database = await getDatabase()
  await ensureHistorySalaryTables()
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const pageSize = Math.min(500, Math.max(20, Math.floor(Number(query.pageSize) || 100)))
  const where = ['p.unit_key = ?']
  const params: unknown[] = [historyUnitKey(unit.unitImportCode, unit.unitFullName)]
  if (Number.isInteger(query.year) && Number.isInteger(query.month)) {
    where.push('p.year = ? AND p.month = ?')
    params.push(query.year, query.month)
  }
  const salaryCategory = text(query.salaryCategory)
  if (salaryCategory) {
    where.push('r.salary_category = ?')
    params.push(salaryCategory)
  }
  const keyword = text(query.keyword)
  if (keyword) {
    where.push('(r.name LIKE ? OR r.id_card LIKE ?)')
    const search = `%${keyword}%`
    params.push(search, search)
  }
  const whereSql = where.join(' AND ')
  const countRows = await all<{ total: number }>(
    database,
    `SELECT COUNT(*) AS total
     FROM history_salary_records r
     JOIN history_salary_periods p ON p.id = r.period_id
     WHERE ${whereSql}`,
    params
  )
  const rows = await all<StoredRecordRow>(
    database,
    `SELECT r.id, p.year, p.month, r.salary_type_id, r.salary_category, r.batch_id, r.batch_name,
            r.unit_code, r.unit_name, r.name, r.id_card, r.values_json, r.raw_json,
            p.field_configs_json, p.raw_complete
     FROM history_salary_records r
     JOIN history_salary_periods p ON p.id = r.period_id
     WHERE ${whereSql}
     ORDER BY p.year DESC, p.month DESC, r.salary_category, r.name, r.id_card, r.id
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  )
  const records = rows.map(toHistorySalaryRecord)
  const fieldConfigWhere = ['p.unit_key = ?']
  const fieldConfigParams: unknown[] = [historyUnitKey(unit.unitImportCode, unit.unitFullName)]
  if (Number.isInteger(query.year) && Number.isInteger(query.month)) {
    fieldConfigWhere.push('p.year = ? AND p.month = ?')
    fieldConfigParams.push(query.year, query.month)
  }
  const fieldConfigRows = await all<StoredFieldConfigRow>(
    database,
    `SELECT p.field_configs_json
     FROM history_salary_periods p
     WHERE ${fieldConfigWhere.join(' AND ')}
     ORDER BY p.year DESC, p.month DESC`,
    fieldConfigParams
  )
  const fieldConfigs = selectHistorySalaryFieldConfigs(
    fieldConfigRows.flatMap((row) => parseFieldConfigs(row.field_configs_json)),
    salaryCategory,
    rows.map((row) => row.salary_type_id)
  )
  return {
    records,
    total: Number(countRows[0]?.total) || 0,
    page,
    pageSize,
    fieldColumns: mergeHistorySalaryFieldColumns(fieldConfigs)
  }
}

export async function syncMissingHistorySalary(): Promise<HistorySalarySyncResult> {
  const context = await loadHistorySalarySyncContext()
  const existingKeys = new Set(context.existing.map(periodKey))
  const missing = context.available.filter((period) => !existingKeys.has(periodKey(period)))
  return syncHistorySalaryPeriods(context, missing)
}

export async function resyncHistorySalaryPeriod(period: HistorySalaryPeriod): Promise<HistorySalarySyncResult> {
  if (!Number.isInteger(period.year) || !Number.isInteger(period.month) || period.month < 1 || period.month > 12) {
    throw new Error('请选择有效的历史工资月份')
  }
  const context = await loadHistorySalarySyncContext()
  const availablePeriod = context.available.find((item) => periodKey(item) === periodKey(period))
  if (!availablePeriod) {
    throw new Error(`${formatPeriod(period)} 不在一体化可同步的审核工资月份中，请先在一体化历史查询页确认`)
  }
  return syncHistorySalaryPeriods(context, [availablePeriod])
}

export async function clearAllHistorySalary(): Promise<HistorySalaryClearResult> {
  const database = await getDatabase()
  await ensureHistorySalaryTables()
  const periodCount = await all<{ total: number }>(
    database,
    'SELECT COUNT(*) AS total FROM history_salary_periods'
  )
  const recordCount = await all<{ total: number }>(
    database,
    'SELECT COUNT(*) AS total FROM history_salary_records'
  )
  await run(database, 'BEGIN TRANSACTION')
  try {
    await run(database, 'DELETE FROM history_salary_records')
    await run(database, 'DELETE FROM history_salary_periods')
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }
  return {
    deletedPeriods: Number(periodCount[0]?.total ?? 0),
    deletedRows: Number(recordCount[0]?.total ?? 0)
  }
}

async function loadHistorySalarySyncContext(): Promise<HistorySalarySyncContext> {
  const unit = await readUnitSettings()
  const unitKey = historyUnitKey(unit.unitImportCode, unit.unitFullName)
  await ensureHistorySalaryTables()
  const existing = await listHistorySalaryPeriods()
  const portalSession = session.fromPartition(integratedPortalPartition(unit.unitImportCode))
  await preheatHistoryContext(portalSession)
  const agency = chooseAgency(await loadAgencies(portalSession), unit.unitFullName)
  const available = await loadAvailablePeriods(portalSession, agency)
  const saltypes = await loadSaltypes(portalSession, unit.salaryExportSaltypes)
  return { unitKey, available, existing, portalSession, agency, saltypes }
}

async function syncHistorySalaryPeriods(
  context: HistorySalarySyncContext,
  periods: HistorySalaryPeriod[]
): Promise<HistorySalarySyncResult> {
  const syncedPeriods: HistorySalaryPeriod[] = []
  const warnings: string[] = []
  let syncedRows = 0
  let invalidRows = 0

  for (const period of periods) {
    const records: HistorySalarySnapshotRecord[] = []
    const fieldConfigs: HistorySalaryFieldConfig[] = []
    for (const saltype of context.saltypes) {
      const rows = await loadRows(context.portalSession, context.agency, saltype, period)
      if (!rows.length) continue
      const columns = await loadColumns(context.portalSession, context.agency, saltype, period.year)
      fieldConfigs.push(buildHistorySalaryFieldConfig(saltype, columns))
      if (!columns.length && rows.length) {
        warnings.push(`${formatPeriod(period)} ${saltype.saltype_name} 未读取到字段配置；原始字段已完整保存，整理字段暂为空`)
      }
      records.push(
        ...rows.map((row) =>
          buildHistorySalarySnapshotRecord({
            period,
            salaryType: saltype,
            agency: context.agency,
            columns,
            row
          })
        )
      )
    }
    if (!records.length) {
      warnings.push(`${formatPeriod(period)} 未读取到任何工资明细，未覆盖本地数据`)
      continue
    }
    const invalidForPeriod = records.filter((record) => !record.name || !record.idCard).length
    if (invalidForPeriod) {
      warnings.push(`${formatPeriod(period)} 有 ${invalidForPeriod} 条原始记录缺少姓名或证件号码，已保留并标记为人员信息不完整`)
    }
    await savePeriod(context.unitKey, period, records, fieldConfigs)
    syncedPeriods.push(period)
    syncedRows += records.length
    invalidRows += invalidForPeriod
  }
  return {
    availablePeriods: context.available.length,
    existingPeriods: context.existing.length,
    syncedPeriods,
    syncedRows,
    invalidRows,
    warnings
  }
}

async function ensureHistorySalaryTables(): Promise<void> {
  const database = await getDatabase()
  await run(
    database,
    `CREATE TABLE IF NOT EXISTS history_salary_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_key TEXT NOT NULL,
      unit_code TEXT NOT NULL DEFAULT '',
      unit_name TEXT NOT NULL DEFAULT '',
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      row_count INTEGER NOT NULL,
      valid_row_count INTEGER NOT NULL DEFAULT 0,
      raw_complete INTEGER NOT NULL DEFAULT 0,
      salary_categories TEXT NOT NULL,
      field_configs_json TEXT NOT NULL DEFAULT '{}',
      synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(unit_key, year, month)
    )`
  )
  await run(
    database,
    `CREATE TABLE IF NOT EXISTS history_salary_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_id INTEGER NOT NULL REFERENCES history_salary_periods(id) ON DELETE CASCADE,
      salary_type_id TEXT NOT NULL,
      salary_category TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      batch_name TEXT NOT NULL,
      unit_code TEXT NOT NULL DEFAULT '',
      unit_name TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      id_card TEXT NOT NULL,
      row_index INTEGER NOT NULL,
      values_json TEXT NOT NULL,
      raw_json TEXT NOT NULL DEFAULT '{}'
    )`
  )
  await ensureHistorySalaryColumn(database, 'history_salary_periods', 'valid_row_count', 'INTEGER NOT NULL DEFAULT 0')
  await ensureHistorySalaryColumn(database, 'history_salary_periods', 'raw_complete', 'INTEGER NOT NULL DEFAULT 0')
  await ensureHistorySalaryColumn(database, 'history_salary_periods', 'field_configs_json', `TEXT NOT NULL DEFAULT '{}'`)
  // 本地主本改造：标记该月档案来自一体化同步还是本地三张表快照，以及是否已封存。
  // 存量月份默认 integrated / 未封存，行为与改造前一致。
  await ensureHistorySalaryColumn(
    database,
    'history_salary_periods',
    'snapshot_source',
    `TEXT NOT NULL DEFAULT 'integrated'`
  )
  await ensureHistorySalaryColumn(database, 'history_salary_periods', 'sealed', 'INTEGER NOT NULL DEFAULT 0')
  await ensureHistorySalaryColumn(database, 'history_salary_records', 'raw_json', `TEXT NOT NULL DEFAULT '{}'`)
  await run(
    database,
    `UPDATE history_salary_periods
     SET valid_row_count = (
       SELECT COUNT(*)
       FROM history_salary_records r
       WHERE r.period_id = history_salary_periods.id
         AND TRIM(r.name) <> '' AND TRIM(r.id_card) <> ''
     )
     WHERE raw_complete = 0`
  )
  await run(database, 'CREATE INDEX IF NOT EXISTS idx_history_salary_records_period ON history_salary_records(period_id)')
}

/**
 * 历史工资档案写入门禁（本地主本改造）：
 *
 * 1. 已封存(sealed)的月份一律只读 —— 更正走当月补发/补扣，不回头改历史；
 * 2. 本地快照来源(local)的月份不得被一体化同步覆盖 —— 否则会把本地主本冲掉。
 *    这是 raw_json 消费者盘点识别出的唯一真实陷阱，落点即 resyncHistorySalaryPeriod。
 */
async function assertHistoryPeriodWritable(
  period: HistorySalaryPeriod,
  snapshotSource: HistorySalarySnapshotSource
): Promise<void> {
  const database = await getDatabase()
  const rows = await all<{ snapshot_source: string; sealed: number }>(
    database,
    'SELECT snapshot_source, sealed FROM history_salary_periods WHERE year = ? AND month = ?',
    [period.year, period.month]
  )
  const existing = rows[0]
  const rejection = historyPeriodWriteRejection(
    existing
      ? {
          snapshotSource: existing.snapshot_source === 'local' ? 'local' : 'integrated',
          sealed: Number(existing.sealed) === 1
        }
      : undefined,
    snapshotSource
  )
  if (!rejection) return
  const label = `${period.year}年${period.month}月`
  if (rejection === 'sealed') {
    throw new Error(`${label} 历史工资已封存，不能再写入；如需更正请在当月做补发/补扣。`)
  }
  throw new Error(
    `${label} 历史工资来自本地三张表快照，不能用一体化同步覆盖；如确需改用一体化数据，请先在历史工资页删除该月快照。`
  )
}

async function ensureHistorySalaryColumn(
  database: Awaited<ReturnType<typeof getDatabase>>,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const columns = await all<{ name: string }>(database, `PRAGMA table_info("${table}")`)
  if (columns.some((item) => item.name === column)) return
  await run(database, `ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`)
}

export async function savePeriod(
  unitKey: string,
  period: HistorySalaryPeriod,
  records: HistorySalarySnapshotRecord[],
  fieldConfigs: HistorySalaryFieldConfig[],
  snapshotSource: HistorySalarySnapshotSource = 'integrated'
): Promise<void> {
  const database = await getDatabase()
  await assertHistoryPeriodWritable(period, snapshotSource)
  await run(database, 'BEGIN TRANSACTION')
  try {
    const first = records[0]
    const periodRow = await all<{ id: number }>(
      database,
      'SELECT id FROM history_salary_periods WHERE unit_key = ? AND year = ? AND month = ?',
      [unitKey, period.year, period.month]
    )
    let periodId = periodRow[0]?.id
    const salaryCategories = Array.from(new Set(records.map((record) => record.salaryCategory).filter(Boolean)))
    const validRowCount = records.filter((record) => record.name && record.idCard).length
    if (periodId) {
      await run(
        database,
        `UPDATE history_salary_periods
         SET unit_code = ?, unit_name = ?, row_count = ?, valid_row_count = ?, raw_complete = 1,
             salary_categories = ?, field_configs_json = ?, snapshot_source = ?,
             synced_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          first?.unitCode ?? '',
          first?.unitName ?? '',
          records.length,
          validRowCount,
          JSON.stringify(salaryCategories),
          JSON.stringify(fieldConfigs),
          snapshotSource,
          periodId
        ]
      )
      await run(database, 'DELETE FROM history_salary_records WHERE period_id = ?', [periodId])
    } else {
      await run(
        database,
        `INSERT INTO history_salary_periods
         (unit_key, unit_code, unit_name, year, month, row_count, valid_row_count, raw_complete,
          salary_categories, field_configs_json, snapshot_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [
          unitKey,
          first?.unitCode ?? '',
          first?.unitName ?? '',
          period.year,
          period.month,
          records.length,
          validRowCount,
          JSON.stringify(salaryCategories),
          JSON.stringify(fieldConfigs),
          snapshotSource
        ]
      )
      const inserted = await all<{ id: number }>(
        database,
        'SELECT id FROM history_salary_periods WHERE unit_key = ? AND year = ? AND month = ?',
        [unitKey, period.year, period.month]
      )
      periodId = inserted[0]?.id
    }
    if (!periodId) throw new Error('历史工资期间入库失败')
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index]
      await run(
        database,
        `INSERT INTO history_salary_records
         (period_id, salary_type_id, salary_category, batch_id, batch_name, unit_code, unit_name,
          name, id_card, row_index, values_json, raw_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          periodId,
          record.salaryTypeId,
          record.salaryCategory,
          record.batchId,
          record.batchName,
          record.unitCode,
          record.unitName,
          record.name,
          record.idCard,
          index + 1,
          JSON.stringify(record.values),
          JSON.stringify(record.rawValues)
        ]
      )
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }
}

async function preheatHistoryContext(portalSession: Session): Promise<void> {
  await safeFetch(
    portalSession,
    `/salary-pro-web/grp/salaryNanJ/html/historySelect/salAuditHistory.html?menuid=${historyMenuId}&moduleid=${historyMenuId}&myMenuid=2020120628512`
  )
  await safeFetch(portalSession, `/sal-salary-pro-server/grpSalaryController/getCurrenetSession?menuid=${historyMenuId}`)
}

async function safeFetch(portalSession: Session, path: string): Promise<void> {
  try {
    await portalSession.fetch(`${portalBase}${path}`)
  } catch {
    // 由后续核心接口返回明确错误。
  }
}

async function loadAgencies(portalSession: Session): Promise<PortalAgency[]> {
  const data = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
    portalSession,
    `/sal-query-pro-server/salaryQueryController/getAllAgencyHN?ele_code=Agency&menuid=${historyMenuId}&judge=1&_=${Date.now()}`
  )
  return (data.data ?? [])
    .map((item) => ({
      agencyId: text(item.id ?? item.ID),
      agencyCode: text(item.CODE ?? item.code ?? item.agency_code),
      agencyName: text(item.NAME ?? item.name ?? item.CODENAME)
    }))
    .filter((item) => Boolean(item.agencyId))
}

function chooseAgency(agencies: PortalAgency[], unitName: string): PortalAgency {
  if (!agencies.length) throw new Error('一体化历史工资没有返回可访问单位，请先在“一体化系统”登录')
  const expected = text(unitName)
  if (!expected) return agencies[0]
  const matched = agencies.find((agency) => agency.agencyName.includes(expected) || expected.includes(agency.agencyName))
  if (matched) return matched
  throw new Error(`未匹配到本单位的历史工资数据。可用单位：${agencies.map((item) => item.agencyName).join('、')}`)
}

async function loadAvailablePeriods(portalSession: Session, agency: PortalAgency): Promise<HistorySalaryPeriod[]> {
  const years = await loadHistoryYears(portalSession)
  const periods = new Map<string, HistorySalaryPeriod>()
  for (const year of years) {
    const data = await fetchJson<{ data?: unknown }>(
      portalSession,
      `/sal-query-pro-server/salaryQueryController/loadAuditDataAll?menuid=${historyMenuId}`,
      {
        method: 'POST',
        body: { agency_id: [agency.agencyId], month: '0', year: String(year), salbatch_id: ['1'], sal_bz_type: 1 }
      }
    )
    for (const period of extractPeriods(data.data, year)) periods.set(periodKey(period), period)
  }
  const result = Array.from(periods.values()).sort((left, right) => left.year - right.year || left.month - right.month)
  if (!result.length) throw new Error('历史工资查询没有解析出可同步月份，请先在一体化历史查询页确认存在审核工资')
  return result
}

async function loadHistoryYears(portalSession: Session): Promise<number[]> {
  const currentYear = new Date().getFullYear()
  try {
    const data = await fetchJson<{ data?: unknown }>(portalSession, `/framework-engin2/v1/year/years?time=${Date.now()}`)
    const years = extractYears(data.data)
    if (years.length) return years
  } catch {
    // 老门户未开放年度列表时，回退扫描近二十年。
  }
  return Array.from({ length: currentYear - historyStartYear + 1 }, (_, index) => currentYear - index)
}

function extractYears(value: unknown): number[] {
  const output = new Set<number>()
  walkObjects(value, (item) => {
    for (const key of ['year', 'busi_year', 'business_year', 'value', 'id']) {
      const year = numberValue(item[key])
      if (year && year >= historyStartYear && year <= new Date().getFullYear()) output.add(year)
    }
  })
  return Array.from(output).sort((left, right) => right - left)
}

function extractPeriods(value: unknown, fallbackYear: number): HistorySalaryPeriod[] {
  const output = new Map<string, HistorySalaryPeriod>()
  walkObjects(value, (item) => {
    const year = firstNumber(item, ['year', 'busi_year', 'business_year', 'sal_year', 'salary_year']) ?? fallbackYear
    const month = firstNumber(item, ['month', 'busi_month', 'business_month', 'sal_month', 'salary_month'])
    if (!month || month < 1 || month > 12) return
    if (year < historyStartYear || year > new Date().getFullYear()) return
    output.set(`${year}-${month}`, { year, month })
  })
  return Array.from(output.values())
}

function walkObjects(value: unknown, visit: (item: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walkObjects(item, visit)
    return
  }
  if (!value || typeof value !== 'object') return
  const item = value as Record<string, unknown>
  visit(item)
  for (const child of Object.values(item)) {
    if (child && typeof child === 'object') walkObjects(child, visit)
  }
}

function firstNumber(item: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = numberValue(item[key])
    if (value !== undefined) return value
  }
  return undefined
}

function numberValue(value: unknown): number | undefined {
  const result = Number(String(value ?? '').trim())
  return Number.isInteger(result) ? result : undefined
}

async function loadSaltypes(portalSession: Session, configured: SalaryExportSaltype[] | undefined): Promise<SalaryExportSaltype[]> {
  const fallback: SalaryExportSaltype[] = [
    { saltype_id: '2', saltype_name: '002事业' },
    { saltype_id: '5', saltype_name: '事业退休' }
  ]
  let discovered: SalaryExportSaltype[] = []
  try {
    const data = await fetchJson<{ data?: unknown }>(
      portalSession,
      `/sal-query-pro-server/salaryQueryController/getSAL_TYPE?menuid=${historyMenuId}`,
      { method: 'POST', body: {} }
    )
    const raw = collectObjectArrays(data.data)
    discovered = raw.flatMap((item) => {
      const saltypeId = text(item.saltype_id ?? item.saltypeid ?? item.id ?? item.ID ?? item.value ?? item.VALUE)
      const saltypeName = text(
        item.saltype_name ?? item.saltypeName ?? item.name ?? item.NAME ?? item.text ?? item.TEXT ?? item.label ?? item.LABEL
      )
      return saltypeId && saltypeName ? [{ saltype_id: saltypeId, saltype_name: saltypeName }] : []
    })
  } catch {
    // 使用本地配置与默认类别。
  }
  const output = new Map<string, SalaryExportSaltype>()
  for (const item of [...discovered, ...(configured ?? []), ...fallback]) {
    if (!item.saltype_id || !item.saltype_name || item.saltype_id === '0') continue
    output.set(item.saltype_id, item)
  }
  return Array.from(output.values())
}

function collectObjectArrays(value: unknown): Record<string, unknown>[] {
  const arrays: Record<string, unknown>[][] = []
  const visit = (current: unknown): void => {
    if (Array.isArray(current)) {
      const objects = current.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      if (objects.length) arrays.push(objects)
      for (const item of current) visit(item)
      return
    }
    if (current && typeof current === 'object') {
      for (const child of Object.values(current as Record<string, unknown>)) visit(child)
    }
  }
  visit(value)
  return arrays.sort((left, right) => right.length - left.length)[0] ?? []
}

async function loadColumns(
  portalSession: Session,
  agency: PortalAgency,
  saltype: SalaryExportSaltype,
  year: number
): Promise<HistorySalaryFieldColumn[]> {
  const data = await fetchJson<{ data?: { itemColList?: Array<Record<string, unknown>> } }>(
    portalSession,
    `/sal-config-pro-server/salSalaryItem/loadSalaryCollection?menuid=${historyMenuId}`,
    { method: 'POST', body: { agency_id: agency.agencyId, saltype_id: saltype.saltype_id, salbatch_id: '1', year: String(year) } }
  )
  return (data.data?.itemColList ?? [])
    .map((item, index) => ({
      code: text(item.field_code ?? item.item_code ?? item.sal_item_code),
      name: text(item.field_name ?? item.item_name ?? item.sal_item_name),
      order: index,
      raw: { ...item }
    }))
    .filter((item) => Boolean(item.code && item.name))
}

async function loadRows(
  portalSession: Session,
  agency: PortalAgency,
  saltype: SalaryExportSaltype,
  period: HistorySalaryPeriod
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  const pageSize = 500
  let reportedTotal: number | undefined
  let previousFirstRow = ''
  for (let pageIndex = 0; pageIndex < 10000; pageIndex += 1) {
    const data = await fetchJson<{ data?: Record<string, unknown> & { pageData?: Array<Record<string, unknown>> } }>(
      portalSession,
      `/sal-query-pro-server/salaryQueryController/loadSalaryAll?menuid=${historyMenuId}`,
      {
        method: 'POST',
        body: {
          agency_id: agency.agencyId,
          bdep_id: '0',
          saltype_id: saltype.saltype_id,
          month: String(period.month),
          year: String(period.year),
          salbatch_id: '1',
          ic_id: '',
          name: '',
          pageIndex,
          pageSize
        }
      }
    )
    const pageRows = data.data?.pageData ?? []
    const currentFirstRow = pageRows.length ? JSON.stringify(pageRows[0]) : ''
    if (pageIndex > 0 && pageRows.length === pageSize && currentFirstRow && currentFirstRow === previousFirstRow) {
      throw new Error(`${formatPeriod(period)} ${saltype.saltype_name} 分页接口重复返回同一页，已停止同步以防保存不完整数据`)
    }
    previousFirstRow = currentFirstRow
    rows.push(...pageRows)
    const currentReportedTotal = reportedHistorySalaryRowTotal(data.data)
    if (currentReportedTotal !== undefined) reportedTotal = currentReportedTotal
    if (reportedTotal !== undefined && rows.length >= reportedTotal) break
    if (pageRows.length < pageSize) break
    if (pageIndex === 9999) {
      throw new Error(`${formatPeriod(period)} ${saltype.saltype_name} 超过分页安全上限，未覆盖本地数据`)
    }
  }
  if (reportedTotal !== undefined && rows.length < reportedTotal) {
    throw new Error(
      `${formatPeriod(period)} ${saltype.saltype_name} 明细未读取完整：接口报告 ${reportedTotal} 行，实际读取 ${rows.length} 行`
    )
  }
  return rows
}

async function fetchJson<T>(
  portalSession: Session,
  path: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, unknown> } = {}
): Promise<T> {
  const response = await portalSession.fetch(`${portalBase}${path}`, {
    method: options.method ?? 'GET',
    headers: options.body ? { 'content-type': 'application/json;charset=UTF-8' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined
  })
  if (!response.ok) throw new Error(`一体化接口请求失败：${path} HTTP ${response.status}`)
  const data = (await response.json()) as T & { status_code?: string; reason?: string }
  if (data.status_code && data.status_code !== '1001' && data.status_code !== '0000') {
    throw new Error(`一体化接口返回异常：${data.reason || data.status_code}`)
  }
  return data
}

function integratedPortalPartition(unitCode: string): string {
  const normalized = String(unitCode || '').replace(/\D/g, '').slice(0, 6) || 'unit'
  return `persist:${portalPartitionPrefix}-${normalized}-0101`
}

export function historyUnitKey(unitCode: string, unitName: string): string {
  return `${String(unitCode || '').replace(/\s+/g, '')}|${normalize(unitName)}`
}

function toHistorySalaryRecord(row: StoredRecordRow): HistorySalaryRecord {
  const configs = parseFieldConfigs(row.field_configs_json)
  const config = configs.find((item) => item.salaryTypeId === row.salary_type_id)
  return {
    id: row.id,
    year: row.year,
    month: row.month,
    salaryTypeId: row.salary_type_id,
    salaryCategory: row.salary_category,
    batchId: row.batch_id,
    batchName: row.batch_name,
    unitCode: row.unit_code,
    unitName: row.unit_name,
    name: row.name,
    idCard: row.id_card,
    values: parseObject(row.values_json),
    rawValues: parseObject(row.raw_json),
    fieldColumns: config?.columns ?? [],
    rawComplete: row.raw_complete === 1
  }
}

function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function parseFieldConfigs(value: string): HistorySalaryFieldConfig[] {
  try {
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const source = item as Record<string, unknown>
      const salaryTypeId = text(source.salaryTypeId)
      const salaryCategory = text(source.salaryCategory)
      const rawColumns = Array.isArray(source.columns) ? source.columns : []
      const columns: HistorySalaryFieldColumn[] = rawColumns.flatMap((column, index) => {
        if (!column || typeof column !== 'object') return []
        const rawColumn = column as Record<string, unknown>
        const code = text(rawColumn.code)
        const name = text(rawColumn.name)
        if (!code || !name) return []
        const raw = rawColumn.raw && typeof rawColumn.raw === 'object' && !Array.isArray(rawColumn.raw)
          ? rawColumn.raw as Record<string, unknown>
          : {}
        return [{ code, name, order: numberValue(rawColumn.order) ?? index, raw }]
      })
      return salaryTypeId ? [{ salaryTypeId, salaryCategory, columns }] : []
    })
  } catch {
    return []
  }
}

function parseStringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.map(text).filter(Boolean) : []
  } catch {
    return []
  }
}

function periodKey(period: HistorySalaryPeriod): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

function formatPeriod(period: HistorySalaryPeriod): string {
  return `${period.year}年${period.month}月`
}

function normalize(value: unknown): string {
  return text(value).replace(/\s+/g, '')
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}
