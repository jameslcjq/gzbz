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

function insertRow(worksheetName: string, values: Record<string, unknown>): number {
  const worksheet = getWorksheetByName(worksheetName)
  const available = new Set(getWorksheetLocalColumns(worksheet).map(({ columnName }) => columnName))
  const entries = Object.entries(values).filter(([key]) => available.has(key))
  const result = state.database!.prepare(
    `INSERT INTO ${tableNameOf(worksheet)} (${entries.map(([key]) => quoteIdentifier(key)).join(', ')})
     VALUES (${entries.map(() => '?').join(', ')})`
  ).run(...entries.map(([, value]) => value))
  return Number(result.lastInsertRowid)
}

function insertBudgetRow(values: Record<string, unknown>): number {
  return insertRow('预算在职', values)
}

function readRow(worksheetName: string, id: number): Record<string, unknown> {
  return state.database!
    .prepare(`SELECT * FROM ${tableNameOf(getWorksheetByName(worksheetName))} WHERE id = ?`)
    .get(id) as Record<string, unknown>
}

function readRowByIdCard(worksheetName: string, idCard: string): Record<string, unknown> {
  const idColumn = worksheetName === '预算其他' ? '证件号码' : '证件号码*'
  return state.database!
    .prepare(`SELECT * FROM ${tableNameOf(getWorksheetByName(worksheetName))} WHERE ${quoteIdentifier(idColumn)} = ?`)
    .get(idCard) as Record<string, unknown>
}

function historyRecord(
  id: number,
  name: string,
  idCard: string,
  overrides: Record<string, unknown> = {},
  saltypeName = '002事业'
): HistorySalaryRecord {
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
    rawValues: { saltype_name: saltypeName },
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

  // 跨表迁移是「更新预算」里最重的一类写入：一个人从在职换到退休，
  // 要在目标表建一条继承了人事属性的新记录，同时把原表那条标为信息删除。
  // 这类人一年只出现几个，线上很难复现，必须靠回归守住。
  it('跨表迁移：在职转退休时目标表新增、原表标信息删除', async () => {
    const activeId = insertBudgetRow({
      姓名: '张迁移',
      '姓名*': '张迁移',
      '证件号码*': '320101195001010055',
      ...activeFields,
      '变动类型*': '',
      '民族*': '汉族',
      '学历*': '大专',
      '工资卡开户银行*': '中国银行',
      '工资卡卡号*': '6217000000001',
      在职教职工类型: '教师',
      财政生效年月: '202501'
    })
    state.history = [
      historyRecord(1, '张迁移', '320101195001010055', { 应发工资小计: 4000, 住房补贴: 260 }, '事业退休')
    ]

    const preview = await previewHistoryBudgetComparison({ period: { year: 2025, month: 12 } })
    const mismatch = preview.rows.find((row) => row.idCard === '320101195001010055')
    expect(mismatch?.status).toBe('worksheet-mismatch')
    expect(mismatch?.budgetWorksheet).toBe('预算退休')
    expect(mismatch?.relatedBudgetWorksheet).toBe('预算在职')
    expect(mismatch?.relatedBudgetRecordId).toBe(activeId)

    const result = await applyHistoryBudgetComparison({
      period: { year: 2025, month: 12 },
      insertHistoryOnly: true,
      markBudgetOnlyDeleted: true,
      fillMissingUnitInfo: false,
      selections: []
    })

    expect(result.migratedRows).toBe(1)
    expect(result.insertedRows).toBe(1)
    expect(result.deletionMarkedRows).toBe(1)

    const migrated = readRowByIdCard('预算退休', '320101195001010055')
    expect(migrated['姓名*']).toBe('张迁移')
    expect(migrated['变动类型*']).toBe('信息新增')
    // 目标表金额按预算退休自己的映射重算，不从原表继承
    expect(Number(migrated['月合计（元）'])).toBe(4000)
    expect(Number(migrated['实际执行工资'])).toBe(4000)
    // 人事类字段继承原记录（财政已认可的数据）
    expect(migrated['民族*']).toBe('汉族')
    expect(migrated['学历*']).toBe('大专')
    expect(migrated['工资卡开户银行*']).toBe('中国银行')
    // 预算退休的固定业务规则：无薪级概念，「在职教职工类型」必须留空
    expect(migrated['工资薪级*']).toBe('无')
    expect(migrated['在职教职工类型'] ?? '').toBe('')
    // 流程字段不继承，按目标表重置
    expect(migrated['财政生效年月*'] ?? '').toBe('')

    const source = readRow('预算在职', activeId)
    expect(source['变动类型*']).toBe('信息删除')
  })

  // 财政生效年月是全表统刷：空的补上，不一致的改过来，已经对的不重复写。
  it('财政生效年月：全表补齐，已一致的不重复写，非法年月直接拒绝', async () => {
    const emptyActiveId = insertBudgetRow({
      姓名: '待补生效期',
      '姓名*': '待补生效期',
      '证件号码*': '320101199001010011',
      ...activeFields,
      财政生效年月: ''
    })
    const alreadySetActiveId = insertBudgetRow({
      姓名: '已有生效期',
      '姓名*': '已有生效期',
      '证件号码*': '320101199001010022',
      ...activeFields,
      财政生效年月: '202601'
    })
    const retiredId = insertRow('预算退休', {
      '姓名*': '退休待补生效期',
      '证件号码*': '320101195001010033',
      '财政生效年月*': ''
    })
    state.history = [historyRecord(1, '待补生效期', '320101199001010011')]

    await expect(
      applyHistoryBudgetComparison({
        period: { year: 2025, month: 12 },
        insertHistoryOnly: false,
        markBudgetOnlyDeleted: false,
        fillMissingUnitInfo: false,
        fiscalEffectivePeriod: { year: 2026, month: 13 },
        selections: []
      })
    ).rejects.toThrow('请选择有效的财政生效年月')

    const result = await applyHistoryBudgetComparison({
      period: { year: 2025, month: 12 },
      insertHistoryOnly: false,
      markBudgetOnlyDeleted: false,
      fillMissingUnitInfo: false,
      fiscalEffectivePeriod: { year: 2026, month: 1 },
      selections: []
    })

    expect(readRow('预算在职', emptyActiveId)['财政生效年月']).toBe('202601')
    expect(readRow('预算在职', alreadySetActiveId)['财政生效年月']).toBe('202601')
    expect(readRow('预算退休', retiredId)['财政生效年月*']).toBe('202601')
    // 已经是 202601 的那条不进计划，所以只算 2 行
    expect(result.fiscalEffectiveRows).toBe(2)
  })

  // 人事补齐与金额反查级别：两步都遵守「查不到就保留原值」。
  // 一旦写成无条件覆盖，人事表里没有的人现有信息会被清空。
  it('人事补齐与金额反查级别：查得到才写，查不到保留原值', async () => {
    for (const name of ['人事信息', '岗位工资对照', '薪级工资对照']) createWorksheetTable(name)
    insertRow('人事信息', {
      姓名: '有人事记录',
      身份证号码: '320101199001010011',
      民族: '汉',
      最高学历: '本科',
      参加工作时间: '201207',
      工龄: '13'
    })
    insertRow('岗位工资对照', {
      金额: '1000',
      事业人员岗位工资级别: '专业技术岗位普十级',
      职称类别: '中级',
      岗位工资级别: '十级',
      职称: '一级教师'
    })
    insertRow('薪级工资对照', { 薪级工资: '500', 工资薪级: '15' })

    // 金额与历史工资不一致：本次要改写岗位工资/薪级工资，级别才会跟着反查回填
    const withHrId = insertBudgetRow({
      姓名: '有人事记录',
      '姓名*': '有人事记录',
      '证件号码*': '320101199001010011',
      ...activeFields,
      岗位工资: 900,
      薪级工资: 400,
      '基本工资*': 1300,
      '性别*': '',
      '出生日期*': '',
      '民族*': '',
      '学历*': '',
      '参加工作时间*': '',
      '工龄（年）*': '',
      事业人员岗位工资级别: '',
      职称类别: '',
      '岗位工资级别*': '',
      技术职称: '',
      工资薪级: ''
    })
    // 金额已经一致：本次不改写金额，级别列即使是空的也不动
    const withoutHrId = insertBudgetRow({
      姓名: '无人事记录',
      '姓名*': '无人事记录',
      '证件号码*': '320101198802020024',
      ...activeFields,
      '民族*': '满族',
      '学历*': '中专',
      '参加工作时间*': '201009',
      '工龄（年）*': '15',
      事业人员岗位工资级别: '',
      工资薪级: ''
    })
    state.history = [
      historyRecord(1, '有人事记录', '320101199001010011'),
      historyRecord(2, '无人事记录', '320101198802020024')
    ]

    const preview = await previewHistoryBudgetComparison({ period: { year: 2025, month: 12 } })
    const changed = preview.rows.find((row) => row.budgetRecordId === withHrId)
    expect(changed?.status).toBe('changed')

    const result = await applyHistoryBudgetComparison({
      period: { year: 2025, month: 12 },
      insertHistoryOnly: false,
      markBudgetOnlyDeleted: false,
      fillMissingUnitInfo: false,
      selections: [
        {
          budgetWorksheet: '预算在职',
          budgetRecordId: withHrId,
          fieldKeys: changed!.fields.map((field) => field.key)
        }
      ]
    })

    const withHr = readRow('预算在职', withHrId)
    // 身份证推导：不依赖人事信息
    expect(withHr['性别*']).toBe('男')
    expect(withHr['出生日期*']).toBe('19900101')
    // 人事信息主表当前值；民族补全为「X族」
    expect(withHr['民族*']).toBe('汉族')
    expect(withHr['学历*']).toBe('本科')
    expect(withHr['参加工作时间*']).toBe('201207')
    expect(withHr['工龄（年）*']).toBe('13')
    // 金额本次改写，级别、职称跟着新金额反查回填
    expect(Number(withHr['岗位工资'])).toBe(1000)
    expect(Number(withHr['薪级工资'])).toBe(500)
    expect(withHr['事业人员岗位工资级别']).toBe('专业技术岗位普十级')
    expect(withHr['职称类别']).toBe('中级')
    expect(withHr['岗位工资级别*']).toBe('十级')
    expect(withHr['技术职称']).toBe('一级教师')
    expect(withHr['工资薪级']).toBe('15')

    const withoutHr = readRow('预算在职', withoutHrId)
    // 人事表里查不到这个人：身份证能推的照推，人事字段一律保留原值
    expect(withoutHr['性别*']).toBe('女')
    expect(withoutHr['出生日期*']).toBe('19880202')
    expect(withoutHr['民族*']).toBe('满族')
    expect(withoutHr['学历*']).toBe('中专')
    expect(withoutHr['参加工作时间*']).toBe('201009')
    expect(withoutHr['工龄（年）*']).toBe('15')
    // 金额没有差异 ⇒ 本次不改写金额 ⇒ 级别列即使为空也不反查回填
    expect(withoutHr['事业人员岗位工资级别'] ?? '').toBe('')
    expect(withoutHr['工资薪级'] ?? '').toBe('')

    expect(result.hrFilledRows).toBeGreaterThanOrEqual(1)
    expect(result.lookupFilledRows).toBe(1)
  })
})
