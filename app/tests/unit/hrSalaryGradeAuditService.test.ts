import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gradeFixture } from '../fixtures/hrSalaryGradeAudit'
import { appointmentFixture, standardFixture, evidenceMeta } from '../fixtures/hrSalaryGradeEvidence'
const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined, output: '', allowed:true }))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string) => state.db!.prepare(sql).all()
}))
import { readRetainedSchemaSql } from '../../src/main/db/schema'
import { ensureGradeEvidenceSchema } from '../../src/main/db/gradeEvidenceSchema'
vi.mock('../../src/main/core/auth/authService', () => ({}))
vi.mock('../../src/main/core/permissions/permissions', () => ({assertPermission:()=>{if(!state.allowed)throw Error('权限不足')}}))
vi.mock('../../src/main/config/paths',()=>({getUniqueDataOutputPath:()=>state.output}))
vi.mock('../../src/main/core/audit/auditLog', () => ({}))
import { previewHrSalaryGradeAudit, exportHrSalaryGradeAudit } from '../../src/main/services/hrSalaryGradeAudit'

beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  state.db.exec(readRetainedSchemaSql())
  ensureGradeEvidenceSchema(state.db as never)
  state.db.exec('CREATE TABLE sync_conflicts(status TEXT,table_name TEXT)')
  const f = gradeFixture()
  for (const [table, record, identity] of [
    ['人事信息', f.hr, '身份证号码'], ['在职工资', f.salary, '证件号码'], ['岗位工资对照', f.lookup, '']
  ] as const) {
    const values: Record<string, string | number> = { ...record.values, id: record.recordId, md_updated_at: record.updatedAt }
    if (identity) { values[identity] = record.identity; values.姓名 = record.name }
    const keys = Object.keys(values)
    state.db.prepare(`INSERT INTO "${table}" (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(values))
  }
})
afterEach(() => state.db?.close())

it('DEPT-GRADE-20261113 实际元数据及期间解析读取内存SQLite，在query_only下成功且无数据变动', async () => {
  const changes = state.db!.prepare('SELECT total_changes() AS n').get()
  state.db!.exec('PRAGMA query_only=ON')
  const result = await previewHrSalaryGradeAudit()
  expect(result.period).toEqual({ year: 2026, month: 11 })
  expect(result.rows[0].observation).toBe('原值不同（需核对）')
  expect(result.rows[0].hr[0].updatedAt).toBe('2026-11-01')
  expect(result.rows[0].salary[0].values.工资批次编码).toBe('001')
  expect(state.db!.prepare('SELECT total_changes() AS n').get()).toEqual(changes)
  expect(result.rows[0].hr[0].values).not.toHaveProperty('工资卡卡号')
})
it('刷新重新读取双方和对照，不复用上一次结果', async () => {
  expect((await previewHrSalaryGradeAudit()).rows[0].observation).toBe('原值不同（需核对）')
  state.db!.exec(`UPDATE 人事信息 SET 职级='专技八级', md_updated_at='2026-11-04'`)
  const result = await previewHrSalaryGradeAudit()
  expect(result.rows[0].observation).toBe('原值相符（适用性待核实）')
  expect(result.rows[0].hr[0].updatedAt).toBe('2026-11-04')
  state.db!.exec(`DELETE FROM 岗位工资对照`)
  expect((await previewHrSalaryGradeAudit()).rows[0].observation).toBe('依据不足')
})
it('混合月份被现有期间入口拒绝，不使用电脑月份替代', async () => {
  state.db!.exec(`INSERT INTO 退休工资 (业务年度,月份) VALUES (2026,10)`)
  await expect(previewHrSalaryGradeAudit()).rejects.toThrow('多个月份')
})
it('工资月份无效、全空分别报告原因', async () => {
  state.db!.exec(`UPDATE 在职工资 SET 月份=''`)
  await expect(previewHrSalaryGradeAudit()).rejects.toThrow('无效')
  state.db!.exec('DELETE FROM 在职工资')
  await expect(previewHrSalaryGradeAudit()).rejects.toThrow('没有数据')
})
it('已确认依据按工资期间核对，旧对照不决定结论；同步冲突阻断确定结论', async () => {
  const insert = (table: string, row: Record<string, string | number>) => {
    const keys = Object.keys(row)
    state.db!.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(row))
  }
  const { fingerprint: _a, ...am } = evidenceMeta('a')
  insert('hr_post_appointments', { ...appointmentFixture(), identity_snapshot: 'TEST-A', ...am })
  const { rates, ...standard } = standardFixture(), { fingerprint: _s, ...sm } = evidenceMeta('s')
  insert('salary_post_standard_versions', { ...standard, rates_json: JSON.stringify(rates), ...sm })
  state.db!.exec("UPDATE 在职工资 SET 单位编码='TEST-U', 工资类别编码='TEST-C', 岗位工资='3356'; DELETE FROM 岗位工资对照")
  state.db!.exec('PRAGMA query_only=ON')
  const before = state.db!.prepare('SELECT total_changes() n').get()
  expect((await previewHrSalaryGradeAudit()).rows[0].periodCheck?.status).toBe('等级金额相符')
  expect(state.db!.prepare('SELECT total_changes() n').get()).toEqual(before)
  state.db!.exec("PRAGMA query_only=OFF; INSERT INTO sync_conflicts VALUES('open','hr_post_appointments')")
  const blocked = (await previewHrSalaryGradeAudit()).rows[0].periodCheck
  expect(blocked?.status).toBe('依据不足')
  expect(blocked?.messages.join()).toContain('同步冲突')
})

it('核对文件绑定学校及期间，只读数据库，输出文件不覆盖且权限检查在服务端',async()=>{
  state.allowed=true;state.output=path.join(mkdtempSync(path.join(tmpdir(),'grade-export-')),'fixture.json')
  state.db!.exec(`CREATE TABLE IF NOT EXISTS app_settings(key TEXT,value TEXT);INSERT INTO app_settings VALUES('unit','{"unitImportCode":"999991","unitFullName":"虚构学校"}');UPDATE 在职工资 SET 单位编码='999991'`)
  const before=state.db!.prepare('SELECT total_changes() n').get();state.db!.exec('PRAGMA query_only=ON')
  const exported=await exportHrSalaryGradeAudit();expect(exported.rowCount).toBe(1)
  const data=JSON.parse(readFileSync(state.output,'utf8'));expect(data).toMatchObject({format:'gongzi.hr-grade-audit',version:1,schoolCode:'999991',schoolName:'虚构学校',period:{year:2026,month:11}})
  expect(data.rows[0].salary[0].values).not.toHaveProperty('工资卡卡号')
  expect(state.db!.prepare('SELECT total_changes() n').get()).toEqual(before)
  await expect(exportHrSalaryGradeAudit()).rejects.toThrow('EEXIST')
  state.allowed=false;await expect(exportHrSalaryGradeAudit()).rejects.toThrow('权限')
  state.allowed=true;state.db!.exec("PRAGMA query_only=OFF;UPDATE 在职工资 SET 单位编码='999992'")
  await expect(exportHrSalaryGradeAudit()).rejects.toThrow('其他单位')
})
