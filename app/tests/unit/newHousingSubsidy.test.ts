import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 退休房补年度核算 + 执行（隔离 SQLite）。
 *
 * 钉住三条：基数取上年 12 月历史而不是当前住房补贴；核算、执行、清空重算多少遍结果都一样；
 * 执行按三种情况判断，不覆盖核算后的手工修改。
 */

const state = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined,
  period: { year: 2026, month: 3 },
  pensionRows: [] as Array<Record<string, unknown>>
}))

const columnsByTable: Record<string, string[]> = {
  退休工资: ['单位编码', '单位名称', '工资类别编码', '工资类别名称', '业务年度', '月份', '姓名', '证件号码', '工资批次编码', '工资批次名称', '住房补贴', '补发工资'],
  新房补: ['姓名', '证件号码', '退休提租补贴', '单位名称', '上年12月房补', '基本养老金', '养老金所属期', '调整前房补', '月差额', '核算期间']
}

vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).all(...params),
  get: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).get(...params),
  run: async (_db: unknown, sql: string, params: any[] = []) => {
    if (/^\s*(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return
    state.db!.prepare(sql).run(...params)
  }
}))
vi.mock('../../src/main/db/schema', () => ({
  quoteIdentifier: (name: string) => `"${name}"`,
  getWorksheetLocalColumns: (sheet: { name: string }) =>
    (columnsByTable[sheet.name] ?? []).map((name) => ({ columnName: name, field: { name } }))
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => ({ name }),
  tableNameOf: (sheet: { name: string }) => `"${sheet.name}"`,
  findColumnByName: (_sheet: unknown, name: string) => name,
  tryFindColumnByName: (sheet: { name: string }, name: string) =>
    (columnsByTable[sheet.name] ?? []).includes(name) ? name : undefined
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: 'u1', unitFullName: '测试学校' })
}))
// 人员明细导出不再入库：核算时直接读电子表格，这里替换掉读文件那一步。
vi.mock('../../src/main/services/excelWorkbookRows', () => ({
  readWorkbookRows: async () => state.pensionRows
}))
vi.mock('../../src/main/services/localSalaryCycle', () => ({
  resolveCurrentSalaryPeriod: async () => state.period
}))

const FILE = { housingSubsidy: { filePath: 'D:/下载/人员明细导出.xls' } }

import {
  prepareNewHousingSubsidy,
  writeBackNewHousingSubsidyToRetired
} from '../../src/main/services/housing-subsidy/newHousingSubsidy'

function createTable(name: string): void {
  state.db!.exec(
    `CREATE TABLE "${name}" (id INTEGER PRIMARY KEY, ${columnsByTable[name].map((column) => `"${column}"`).join(', ')}, md_created_at TEXT, md_updated_at TEXT)`
  )
}

function addRetired(idCard: string, housing: number | string): void {
  state.db!.prepare(
    `INSERT INTO "退休工资" ("单位名称","工资类别编码","工资类别名称","姓名","证件号码","工资批次编码","住房补贴") VALUES ('测试学校','006','事业退休',?,?,'001',?)`
  ).run(`人员${idCard}`, idCard, housing)
}

function addPension(idCard: string, amount: number, period = '202603', category = '基本养老金'): void {
  state.pensionRows.push({ 姓名: `人员${idCard}`, 证件号码: idCard, 待遇类别: category, 待遇标准: amount, 费款所属期: period })
}

function addDecemberHistory(records: Array<{ idCard: string; housing: number | string }>, year = 2025): void {
  const periodId = Number(
    state.db!.prepare(`INSERT INTO history_salary_periods (unit_key, year, month) VALUES ('u1|测试学校', ?, 12)`).run(year).lastInsertRowid
  )
  for (const record of records) {
    state.db!.prepare(
      `INSERT INTO history_salary_records (period_id, salary_type_id, salary_category, batch_id, name, id_card, values_json) VALUES (?, 'local-retired', '006事业退休', '001', ?, ?, ?)`
    ).run(periodId, `人员${record.idCard}`, record.idCard, JSON.stringify({ 住房补贴: record.housing, 工资类别名称: '事业退休' }))
  }
}

function housingOf(idCard: string): number {
  return Number((state.db!.prepare(`SELECT "住房补贴" AS v FROM "退休工资" WHERE "证件号码" = ?`).get(idCard) as { v: number }).v)
}

function results(): Array<Record<string, unknown>> {
  return state.db!.prepare(`SELECT * FROM "新房补" ORDER BY "证件号码"`).all() as Array<Record<string, unknown>>
}

function failures(workflow: string): string[] {
  return (state.db!.prepare('SELECT reason FROM lookup_failures WHERE workflow = ? ORDER BY id').all(workflow) as Array<{ reason: string }>).map((row) => row.reason)
}

beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  state.period = { year: 2026, month: 3 }
  state.pensionRows = []
  for (const name of Object.keys(columnsByTable)) createTable(name)
  state.db.exec(`
    CREATE TABLE history_salary_periods (id INTEGER PRIMARY KEY, unit_key TEXT, year INTEGER, month INTEGER);
    CREATE TABLE history_salary_records (id INTEGER PRIMARY KEY, period_id INTEGER, salary_type_id TEXT, salary_category TEXT, batch_id TEXT, name TEXT, id_card TEXT, values_json TEXT);
    CREATE TABLE lookup_failures (id INTEGER PRIMARY KEY, workflow TEXT, worksheet TEXT, id_card TEXT, name TEXT, lookup_table TEXT, lookup_key TEXT, lookup_value TEXT, reason TEXT);
    CREATE TABLE import_batch_rows (id INTEGER PRIMARY KEY, worksheet_name TEXT, record_id INTEGER);
  `)
})
afterEach(() => state.db?.close())

describe('退休房补年度核算', () => {
  it('3 月才调整，基数仍取上年 12 月历史，不读当前住房补贴', async () => {
    addDecemberHistory([{ idCard: 'A', housing: 1500 }])
    addRetired('A', 1520) // 年内另有变动，当前值不是基数
    addPension('A', 6548.7)

    const result = await prepareNewHousingSubsidy(FILE)
    expect(result.ok).toBe(true)
    expect(results()).toMatchObject([
      { 证件号码: 'A', 退休提租补贴: 1610, 上年12月房补: 1500, 基本养老金: 6548.7, 养老金所属期: '2026-03', 调整前房补: 1520, 核算期间: '2026-03' }
    ])
  })

  it('核算 → 执行 → 清空 → 再核算，结果不变（不会越算越多）', async () => {
    addDecemberHistory([{ idCard: 'A', housing: 1500 }])
    addRetired('A', 1500)
    addPension('A', 6548.7)

    await prepareNewHousingSubsidy(FILE)
    await writeBackNewHousingSubsidyToRetired()
    expect(housingOf('A')).toBe(1610)

    state.db!.exec('DELETE FROM "新房补"')
    await prepareNewHousingSubsidy(FILE)
    expect(results()[0]['退休提租补贴']).toBe(1610)
    // 再执行一遍：已是本轮结果，不改、不算冲突
    const again = await writeBackNewHousingSubsidyToRetired()
    expect(again.ok).toBe(true)
    expect(housingOf('A')).toBe(1610)
    expect(failures('执行新退休房补')).toEqual([])
  })

  it('没有上年 12 月记录、12 月为 0、缺养老金的人跳过，并写明原因', async () => {
    addDecemberHistory([{ idCard: 'Z', housing: 0 }, { idCard: 'P', housing: 1400 }])
    addRetired('N', 1300) // 新退休：12 月不在
    addRetired('Z', 0)
    addRetired('P', 1400) // 缺养老金
    addPension('N', 6000)
    addPension('Z', 6000)

    const result = await prepareNewHousingSubsidy(FILE)
    expect(result.ok).toBe(true)
    expect(results()).toEqual([])
    const reasons = failures('核算新房补').join('\n')
    expect(reasons).toContain('无上年12月退休记录')
    expect(reasons).toContain('基数无效')
    expect(reasons).toContain('没有该人员本期的基本养老金')
  })

  it('只认基本养老金，其他待遇类别不混进公式；同人多条跳过不求和', async () => {
    addDecemberHistory([{ idCard: 'A', housing: 1500 }, { idCard: 'B', housing: 1500 }])
    addRetired('A', 1500)
    addRetired('B', 1500)
    addPension('A', 6000)
    addPension('A', 800, '202603', '职业年金')
    addPension('B', 6000)
    addPension('B', 6100)

    await prepareNewHousingSubsidy(FILE)
    expect(results().map((row) => row['证件号码'])).toEqual(['A'])
    expect(results()[0]['退休提租补贴']).toBe(1500)
    expect(failures('核算新房补').join('')).toContain('多条记录')
  })

  it('文件里有多期时只取最新一期，不退回更早的月份', async () => {
    addDecemberHistory([{ idCard: 'A', housing: 1500 }, { idCard: 'B', housing: 1500 }])
    addRetired('A', 1500)
    addRetired('B', 1500)
    addPension('A', 6000, '202602')
    addPension('A', 6548.7, '202603')
    addPension('B', 6000, '202602') // B 最新一期没有：跳过，不用 2 月的数
    await prepareNewHousingSubsidy(FILE)
    expect(results().map((row) => [row['证件号码'], row['基本养老金'], row['养老金所属期']])).toEqual([['A', 6548.7, '2026-03']])
    expect(failures('核算新房补').join('')).toContain('没有该人员本期的基本养老金')
  })

  it('没选文件、选的不是人员明细导出：直接失败', async () => {
    expect((await prepareNewHousingSubsidy()).ok).toBe(false)
    state.pensionRows = [{ 姓名: '甲', 岗位工资: 100 }]
    const result = await prepareNewHousingSubsidy(FILE)
    expect(result.ok).toBe(false)
    expect(result.warnings.join('')).toContain('不像人员明细导出')
  })

  it('缺上年 12 月整期历史：直接失败并提示去回补', async () => {
    addRetired('A', 1500)
    addPension('A', 6000)
    const result = await prepareNewHousingSubsidy(FILE)
    expect(result.ok).toBe(false)
    expect(result.messages.join('') + result.warnings.join('')).toContain('回补')
  })
})

describe('执行新退休房补', () => {
  it('核算后手工改过的人不覆盖', async () => {
    addDecemberHistory([{ idCard: 'A', housing: 1500 }])
    addRetired('A', 1500)
    addPension('A', 6548.7)
    await prepareNewHousingSubsidy(FILE)
    state.db!.exec(`UPDATE "退休工资" SET "住房补贴" = 1550 WHERE "证件号码" = 'A'`)

    const result = await writeBackNewHousingSubsidyToRetired()
    expect(result.ok).toBe(true)
    expect(housingOf('A')).toBe(1550)
    expect(failures('执行新退休房补').join('')).toContain('核算后住房补贴又被修改过')
  })

  it('已经月结到下月，不能执行上月的核算结果', async () => {
    addDecemberHistory([{ idCard: 'A', housing: 1500 }])
    addRetired('A', 1500)
    addPension('A', 6548.7)
    await prepareNewHousingSubsidy(FILE)
    state.period = { year: 2026, month: 4 }

    const result = await writeBackNewHousingSubsidyToRetired()
    expect(result.ok).toBe(false)
    expect(housingOf('A')).toBe(1500)
  })
})
