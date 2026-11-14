import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined }))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).all(...params)
}))
vi.mock('../../src/main/db/schema', () => ({ quoteIdentifier: (name: string) => `"${name}"` }))
vi.mock('../../src/main/config/paths', () => ({ getDataOutputPath: vi.fn(), getUniqueDataOutputPath: vi.fn() }))
import { drillStatReport, runStatReport } from '../../src/main/services/statReports'

beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  state.db.exec(`CREATE TABLE "人事信息" (
    id INTEGER PRIMARY KEY, 姓名 TEXT, 身份证号码 TEXT, 职级 TEXT, 职称 TEXT, 性别 TEXT, 人员状态 TEXT
  )`)
  const insert = state.db.prepare('INSERT INTO "人事信息" VALUES (?, ?, ?, ?, ?, ?, ?)')
  insert.run(1, '教师甲', 'TEST-A', '专业技术七级', '高级教师', '女', '在职')
  insert.run(2, '专技乙', 'TEST-B', '专业技术七级', '高级工程师', '男', '在职')
  insert.run(3, '专技丙', 'TEST-C', '专业技术十级', '中级工程师', '女', '在职')
  insert.run(4, '专技丁', 'TEST-D', '专业技术十一级', '初级工程师', '男', '在职')
  insert.run(5, '未识别戊', 'TEST-E', '专业技术十二级', '待确认', '女', '在职')
  insert.run(6, '管理己', 'TEST-F', '管理八级', '高级工程师', '男', '在职')
  insert.run(7, '退休庚', 'TEST-G', '专业技术七级', '高级工程师', '男', '退休')
})
afterEach(() => state.db?.close())

it('R-HR-ANALYTICS-20261114: computed post levels drill to the same people as the government report', async () => {
  for (const id of ['gov-2-staff-basic', 'gov-3-classification', 'gov-8-position']) {
    const report = await runStatReport(id)
    for (const row of report.rows) {
      if (row.isSectionHeader) continue
      for (const column of report.columns) {
        if (Number(row.values[column.key]) <= 0) continue
        const detail = await drillStatReport(row.filter ?? [], row.filterDesc ?? '', column.key, column.label)
        expect(detail.totalRows, `${id}/${row.label}/${column.key}`).toBe(row.values[column.key])
      }
    }
  }
})

it('R-GZ-20261017-08: every category drill follows the counted cohort, including title priority and other', async () => {
  const report = await runStatReport('gov-5-tech')
  const expected: Record<string, string[]> = {
    中小学教师: ['教师甲'], 高级职称: ['专技乙'], 中级职称: ['专技丙'],
    初级职称: ['专技丁'], '其他/未识别': ['未识别戊']
  }
  for (const row of report.rows) {
    if (!expected[row.label]) continue
    const drill = await drillStatReport(row.filter ?? [], row.filterDesc ?? '', '合计', '合计')
    expect(drill.rows.map(person => person.姓名), row.label).toEqual(expected[row.label])
    expect(drill.totalRows, row.label).toBe(row.values.合计)
    for (const column of report.columns) {
      const columnDrill = await drillStatReport(row.filter ?? [], '', column.key, column.label)
      expect(columnDrill.totalRows, `${row.label}/${column.key}`).toBe(row.values[column.key])
    }
  }
})

it('R-GZ-20261017-08: drill preserves the report’s existing identity deduplication', async () => {
  state.db!.prepare('INSERT INTO "人事信息" VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(8, '同人另一来源', 'TEST-A', '专业技术七级', '高级工程师', '女', '在职')
  const report = await runStatReport('gov-5-tech')
  const senior = report.rows.find(row => row.label === '高级职称')!
  expect(senior.values.合计).toBe(1)
  const drill = await drillStatReport(senior.filter ?? [], '', '合计')
  expect(drill.rows.map(person => person.姓名)).toEqual(['专技乙'])
})

it('R-GZ-20261017-08: an empty counted category drills to zero records', async () => {
  state.db!.exec('DELETE FROM "人事信息" WHERE id = 2')
  const report = await runStatReport('gov-5-tech')
  const senior = report.rows.find(row => row.label === '高级职称')!
  expect(senior.values.合计).toBe(0)
  expect((await drillStatReport(senior.filter ?? [], '', '合计')).totalRows).toBe(0)
})
