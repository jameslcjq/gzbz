import { DatabaseSync } from 'node:sqlite'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { appointmentFixture, standardFixture, webAppointmentFixture } from '../fixtures/hrSalaryGradeEvidence'
const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined, admin: true, audit: vi.fn() }))
vi.mock('../../src/main/db/connection', () => ({ getDatabase: async () => state.db }))
vi.mock('../../src/main/core/auth/authService', () => ({ getCurrentAuthSession: () => ({ authenticated: true, username: 'test-admin' }) }))
vi.mock('../../src/main/core/permissions/permissions', () => ({ assertPermission: (p: string) => { if (p === 'system.admin' && !state.admin) throw new Error('权限不足') }, hasPermission: () => state.admin }))
vi.mock('../../src/main/core/audit/auditLog', () => ({ writeAuditLog: state.audit }))
import { ensureGradeEvidenceSchema } from '../../src/main/db/gradeEvidenceSchema'
import { listHrSalaryGradeEvidence, saveHrPostAppointment, saveSalaryPostStandard, voidHrSalaryGradeEvidence } from '../../src/main/services/hrSalaryGradeEvidence'

beforeEach(() => {
  state.admin = true; state.audit.mockClear(); state.db = new DatabaseSync(':memory:')
  Object.defineProperty(state.db, 'inTransaction', { get: () => state.db!.isTransaction })
  state.db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE 人事信息(id INTEGER PRIMARY KEY, 身份证号码 TEXT, 姓名 TEXT);
    INSERT INTO 人事信息 VALUES(1,'FICTIONAL-A','虚构甲'); CREATE TABLE sync_conflicts(status TEXT, table_name TEXT);`)
  ensureGradeEvidenceSchema(state.db as never)
})
afterEach(() => state.db?.close())
it('真实SQLite保存、只读查询和管理员授权，不改人事原记录', async () => {
  const before = state.db!.prepare('SELECT * FROM 人事信息').all()
  const result = await saveHrPostAppointment({ data: appointmentFixture() })
  await saveSalaryPostStandard({ data: standardFixture() })
  expect(result.appointments[0]).toMatchObject({ recorded_by: 'test-admin', post_level: 7 })
  expect(state.db!.prepare('SELECT * FROM 人事信息').all()).toEqual(before)
  state.admin = false
  await expect(saveHrPostAppointment({ data: appointmentFixture() })).rejects.toThrow('权限')
  state.db!.exec('PRAGMA query_only=ON')
  expect((await listHrSalaryGradeEvidence()).canManage).toBe(false)
  expect(state.audit.mock.calls[0][0].args).toEqual([result.appointments[0].sync_uid])
})
it('已确认记录不可覆盖，更正保留旧记录，过期指纹拒绝', async () => {
  const old = (await saveHrPostAppointment({ data: appointmentFixture() })).appointments[0]
  await expect(saveHrPostAppointment({ data: appointmentFixture(), current: old })).rejects.toThrow('不可直接编辑')
  await expect(saveHrPostAppointment({ data: appointmentFixture(), replaces: { ...old, fingerprint: 'stale' } })).rejects.toThrow()
  const result = await saveHrPostAppointment({ data: { ...appointmentFixture(), post_level: 8, change_reason: '虚构更正原因' }, replaces: old })
  expect(result.appointments[0]).toMatchObject({ status: 'void', post_level: 7, void_reason: '虚构更正原因' })
  expect(result.appointments[1]).toMatchObject({ status: 'confirmed', post_level: 8, supersedes_uid: old.sync_uid })
  await expect(voidHrSalaryGradeEvidence({ kind: 'appointment', current: old, reason: '旧界面' })).rejects.toThrow('已变化')
})
it('新记录写入失败时旧记录作废一并回滚', async () => {
  const old = (await saveHrPostAppointment({ data: appointmentFixture() })).appointments[0]
  state.db!.exec("CREATE TRIGGER fail_new BEFORE INSERT ON hr_post_appointments BEGIN SELECT RAISE(ABORT,'fixture failure'); END")
  await expect(saveHrPostAppointment({ data: { ...appointmentFixture(), change_reason: '更正' }, replaces: old })).rejects.toThrow('fixture failure')
  expect((await listHrSalaryGradeEvidence()).appointments).toEqual([old])
})
it('草稿编辑、确认、作废，期间重叠拒绝，关联人员禁止删除', async () => {
  const draft = (await saveHrPostAppointment({ data: { ...appointmentFixture(), status: 'draft' } })).appointments[0]
  const confirmed = (await saveHrPostAppointment({ data: appointmentFixture(), current: draft })).appointments[0]
  await expect(saveHrPostAppointment({ data: appointmentFixture() })).rejects.toThrow('重叠')
  expect(() => state.db!.exec('DELETE FROM 人事信息')).toThrow('FOREIGN KEY')
  const result = await voidHrSalaryGradeEvidence({ kind: 'appointment', current: confirmed, reason: '虚构作废' })
  expect(result.appointments[0]).toMatchObject({ status: 'void', voided_by: 'test-admin', void_reason: '虚构作废' })
})
it('标准整版替代、范围不变、同步冲突未解决暂停写入', async () => {
  const old = (await saveSalaryPostStandard({ data: standardFixture() })).standards[0]
  await expect(saveSalaryPostStandard({ data: { ...standardFixture(), version_code: 'OTHER' } })).rejects.toThrow('重叠')
  const result = await saveSalaryPostStandard({ data: { ...standardFixture(), rates: [{ level: 7, amount_cents: 345600 }], change_reason: '虚构修正' }, replaces: old })
  expect(result.standards[1].rates).toEqual([{ level: 7, amount_cents: 345600 }])
  state.db!.exec("INSERT INTO sync_conflicts VALUES('open','salary_post_standard_versions')")
  expect((await listHrSalaryGradeEvidence()).hasSyncConflicts).toBe(true)
  await expect(saveHrPostAppointment({ data: appointmentFixture() })).rejects.toThrow('同步冲突')
  await expect(voidHrSalaryGradeEvidence({ kind: 'standard', current: result.standards[1], reason: '虚构原因' })).rejects.toThrow('同步冲突')
})
it('结构初始化幂等，失败不留下半套表', () => {
  ensureGradeEvidenceSchema(state.db as never)
  const other = new DatabaseSync(':memory:')
  try {
    other.exec('CREATE TABLE salary_post_standard_versions(id INTEGER)')
    expect(() => ensureGradeEvidenceSchema(other as never)).toThrow()
    expect(other.prepare("SELECT name FROM sqlite_master WHERE name='hr_post_appointments'").get()).toBeUndefined()
  } finally { other.close() }
})
it('网页文件采纳检查单位、原内容和稳定编号，重复及作废后重导均拒绝', async () => {
  state.db!.exec('CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT)')
  const settings = { unitImportCode: 'TEST-U', unitFullName: '虚构学校' }
  state.db!.prepare("INSERT INTO app_settings VALUES('unit',?)").run(JSON.stringify(settings))
  const web = webAppointmentFixture(), data = appointmentFixture()
  await expect(saveHrPostAppointment({ data, webSubmission: { ...web, schoolCode: 'OTHER' } })).rejects.toThrow('单位')
  await expect(saveHrPostAppointment({ data: { ...data, post_level: 8 }, webSubmission: web })).rejects.toThrow('预填内容已改变')
  const result = await saveHrPostAppointment({ data, webSubmission: web })
  expect(result.appointments[0].sync_uid).toBe(`web:${web.id}`)
  expect(result.appointments[0].change_reason).toContain('fixture-finance')
  await expect(saveHrPostAppointment({ data, webSubmission: web })).rejects.toThrow('已采纳')
  await voidHrSalaryGradeEvidence({ kind: 'appointment', current: result.appointments[0], reason: '虚构作废' })
  await expect(saveHrPostAppointment({ data, webSubmission: web })).rejects.toThrow('已采纳')
})
