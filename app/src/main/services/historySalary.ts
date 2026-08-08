import { all, getDatabase, run } from '../db/connection'
import { readUnitSettings } from './unitSettings'
import type {
  HistorySalaryFieldColumn,
  HistorySalaryFieldConfig,
  HistorySalaryClearResult,
  HistorySalaryPeriod,
  HistorySalaryPeriodSummary,
  HistorySalaryRecord,
  HistorySalaryRecordPage,
  HistorySalaryRecordQuery,
  HistorySalarySnapshotSource
} from '../../shared/historySalary'
import { historyPeriodWriteRejection } from '../../shared/historySalary'
import {
  mergeHistorySalaryFieldColumns,
  selectHistorySalaryFieldConfigs,
  type HistorySalarySnapshotRecord
} from './historySalarySnapshot'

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
  // 这里**不取 raw_json**：它平均 6.9 KB/行，一页 100 行就是 ~700 KB，解析完还要经 IPC
  // 序列化给渲染层——而界面上只有「原始字段」面板会用它，且只用当前点开的那一条。
  // 需要时由 readHistorySalaryRawValues 按 id 单条取。
  // （不分页的 listHistorySalaryRecords 不能这么改：年报、预算比对、绩效资格都要读 rawValues。）
  const rows = await all<StoredRecordRow>(
    database,
    `SELECT r.id, p.year, p.month, r.salary_type_id, r.salary_category, r.batch_id, r.batch_name,
            r.unit_code, r.unit_name, r.name, r.id_card, r.values_json, '{}' AS raw_json,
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
 *    这是 raw_json 消费者盘点识别出的唯一真实陷阱，在线同步和文件导入都必须经过此门禁。
 */
async function assertHistoryPeriodWritable(
  unitKey: string,
  period: HistorySalaryPeriod,
  snapshotSource: HistorySalarySnapshotSource
): Promise<void> {
  const database = await getDatabase()
  const rows = await all<{ snapshot_source: string; sealed: number }>(
    database,
    'SELECT snapshot_source, sealed FROM history_salary_periods WHERE unit_key = ? AND year = ? AND month = ?',
    [unitKey, period.year, period.month]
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
  snapshotSource: HistorySalarySnapshotSource = 'integrated',
  sealed = false
): Promise<void> {
  const database = await getDatabase()
  await assertHistoryPeriodWritable(unitKey, period, snapshotSource)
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
             salary_categories = ?, field_configs_json = ?, snapshot_source = ?, sealed = ?,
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
          sealed ? 1 : 0,
          periodId
        ]
      )
      await run(database, 'DELETE FROM history_salary_records WHERE period_id = ?', [periodId])
    } else {
      await run(
        database,
        `INSERT INTO history_salary_periods
         (unit_key, unit_code, unit_name, year, month, row_count, valid_row_count, raw_complete,
          salary_categories, field_configs_json, snapshot_source, sealed)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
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
          snapshotSource,
          sealed ? 1 : 0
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

function numberValue(value: unknown): number | undefined {
  const result = Number(String(value ?? '').trim())
  return Number.isInteger(result) ? result : undefined
}

export function historyUnitKey(unitCode: string, unitName: string): string {
  return `${String(unitCode || '').replace(/\s+/g, '')}|${normalize(unitName)}`
}

/**
 * 单条记录的「原始字段」。分页列表不再带 raw_json（一页 100 行约 700 KB，
 * 而界面只看点开的那一条），点开详情时按 id 单独取。
 */
export async function readHistorySalaryRawValues(
  recordId: number
): Promise<Record<string, unknown>> {
  if (!Number.isInteger(recordId) || recordId <= 0) return {}
  const database = await getDatabase()
  await ensureHistorySalaryTables()
  const rows = await all<{ raw_json: string }>(
    database,
    `SELECT raw_json FROM history_salary_records WHERE id = ? LIMIT 1`,
    [recordId]
  )
  return parseObject(rows[0]?.raw_json ?? '{}')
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

function normalize(value: unknown): string {
  return text(value).replace(/\s+/g, '')
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}
