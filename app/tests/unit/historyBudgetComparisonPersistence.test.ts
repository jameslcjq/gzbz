import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getWorksheetLocalColumns, quoteIdentifier } from '../../src/main/db/schema'
import { getWorksheetByName, tableNameOf } from '../../src/main/services/worksheetTable'
import type { HistorySalaryRecord } from '../../src/shared/historySalary'

const state = vi.hoisted(() => ({
  database: undefined as DatabaseSync | undefined,
  history: [] as HistorySalaryRecord[]
}))

vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.database,
  all: async (_database: DatabaseSync, sql: string, params: unknown[] = []) =>
    state.database!.prepare(sql).all(...params),
  run: async (_database: DatabaseSync, sql: string, params: unknown[] = []) => {
    state.database!.prepare(sql).run(...params)
  },
  runWithLastId: async (_database: DatabaseSync, sql: string, params: unknown[] = []) => {
    const result = state.database!.prepare(sql).run(...params)
    return { lastId: Number(result.lastInsertRowid), changes: result.changes }
  },
  refreshAllPersonnelStatuses: async () => undefined
}))

vi.mock('../../src/main/services/operationLog', () => ({
  createOperationBatch: async () => 1,
  logRecordSnapshots: async () => undefined
}))

vi.mock('../../src/main/services/budgetRowPrefill', () => ({
  loadBudgetColumnModes: async () => new Map()
}))

vi.mock('../../src/main/services/budgetControlledFieldSweep', () => ({
  sweepBudgetTablesControlledFields: async () => ({ rows: 0, fields: 0 })
}))

vi.mock('../../src/main/services/historySalary', () => ({
  listHistorySalaryPeriods: async () => [{ year: 2025, month: 12 }],
  listHistorySalaryRecords: async () => state.history
}))

vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: '320001', unitFullName: '测试学校' })
}))

import { applyHistoryBudgetComparison, previewHistoryBudgetComparison } from '../../src/main/services/historyBudgetComparison'

const activeFields: Record<string, unknown> = {
  '岗位工资': 1000,
  '薪级工资': 500,
  '基本工资*': 1500,
  '基础性绩效工资': 0,
  '教龄津贴': 0,
  '交通费': 300,
  '上年提租补贴月发放额': 0,
  '基础绩效奖（教师奖励性补贴）': 0,
  '奖励性绩效工资': 0,
  '实际执行工资': 0
}

function createWorksheetTable(name: string): void {
  const worksheet = getWorksheetByName(name)
  const columns = getWorksheetLocalColumns(worksheet)
    .map(({ columnName }) => `${quoteIdentifier(columnName)} TEXT`)
    .join(',\n')
  state.database!.exec(`CREATE TABLE ${tableNameOf(worksheet)} (
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "md_row_id" TEXT,
    "md_created_at" TEXT,
    "md_updated_at" TEXT${columns ? `,\n${columns}` : ''}
  )`)
}

function insertBudgetRow(values: Record<string, unknown>): number {
  const worksheet = getWorksheetByName('预算在职')
  const available = new Set(getWorksheetLocalColumns(worksheet).map(({ columnName }) => columnName))
  const entries = Object.entries(values).filter(([key]) => available.has(key))
  const result = state.database!.prepare(
    `INSERT INTO ${tableNameOf(worksheet)} (${entries.map(([key]) => quoteIdentifier(key)).join(', ')})
     VALUES (${entries.map(() => '?').join(', ')})`
  ).run(...entries.map(([, value]) => value))
  return Number(result.lastInsertRowid)
}

function historyRecord(id: number, name: string, idCard: string, overrides: Record<string, unknown> = {}): HistorySalaryRecord {
  return {
    id,
    year: 2025,
    month: 12,
    salaryTypeId: 'active',
    salaryCategory: '002事业',
    batchId: '202512',
    batchName: '2025年12月',
    unitCode: '320001',
    unitName: '测试学校',
    name,
    idCard,
    values: { 岗位工资: 1000, 薪级工资: 500, ...overrides },
    rawValues: { saltype_name: '002事业' },
    fieldColumns: [],
    rawComplete: true
  }
}

describe('历史工资更新预算真实保存', () => {
  beforeEach(() => {
    state.database = new DatabaseSync(':memory:')
    for (const name of ['预算在职', '预算退休', '预算其他', '人员明细导出']) createWorksheetTable(name)
  })

  afterEach(() => {
    state.database?.close()
    state.database = undefined
    state.history = []
  })

  it('一次保存完成金额调整、新增、删除标记和单位补齐', async () => {
    const changedId = insertBudgetRow({
      姓名: '金额变化人员', '姓名*': '金额变化人员', '证件号码*': '320101199001010011',
      ...activeFields, 岗位工资: 900, '基本工资*': 1400, '单位代码*': '', '单位名称*': ''
    })
    const matchedId = insertBudgetRow({
      姓名: '无金额变化人员', '姓名*': '无金额变化人员', '证件号码*': '320101199001010022',
      ...activeFields, '单位代码*': '', '单位名称*': '', '变动类型*': ''
    })
    const deletedId = insertBudgetRow({
      姓名: '预算中多余人员', '姓名*': '预算中多余人员', '证件号码*': '320101199001010033',
      ...activeFields, '变动类型*': ''
    })
    state.history = [
      historyRecord(1, '金额变化人员', '320101199001010011'),
      historyRecord(2, '无金额变化人员', '320101199001010022'),
      historyRecord(3, '历史新增人员', '320101199001010044')
    ]

    const preview = await previewHistoryBudgetComparison({ period: { year: 2025, month: 12 } })
    const changed = preview.rows.find((row) => row.budgetRecordId === changedId)
    expect(changed?.status).toBe('changed')

    const result = await applyHistoryBudgetComparison({
      period: { year: 2025, month: 12 },
      insertHistoryOnly: true,
      markBudgetOnlyDeleted: true,
      fillMissingUnitInfo: true,
      selections: [{
        budgetWorksheet: '预算在职',
        budgetRecordId: changedId,
        fieldKeys: changed!.fields.map((field) => field.key)
      }]
    })

    const table = tableNameOf(getWorksheetByName('预算在职'))
    const changedSaved = state.database!.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(changedId) as Record<string, unknown>
    const matchedSaved = state.database!.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(matchedId) as Record<string, unknown>
    const deletedSaved = state.database!.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(deletedId) as Record<string, unknown>
    const insertedSaved = state.database!.prepare(`SELECT * FROM ${table} WHERE ${quoteIdentifier('证件号码*')} = ?`).get('320101199001010044') as Record<string, unknown>

    expect(Number(changedSaved['岗位工资'])).toBe(1000)
    expect(changedSaved['单位代码*']).toBe('320001')
    expect(changedSaved['单位名称*']).toBe('测试学校')
    expect(matchedSaved['变动类型*']).toBe('信息调整')
    expect(deletedSaved['变动类型*']).toBe('信息删除')
    expect(insertedSaved['姓名*']).toBe('历史新增人员')
    expect(insertedSaved['变动类型*']).toBe('信息新增')
    expect(result.insertedRows).toBe(1)
    expect(result.deletionMarkedRows).toBe(1)
    expect(result.unitFilledRows).toBeGreaterThanOrEqual(2)
  })
})
