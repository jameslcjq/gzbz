import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appointmentFixture, standardFixture, webAppointmentFixture } from '../fixtures/hrSalaryGradeEvidence'
import {auditTaskFixture} from '../fixtures/hrGradeAuditQueue'

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined, appVersion: '2.6.52' }))
vi.mock('electron', () => ({
  app: { isPackaged: true, getName: () => 'temporary-ledger-sync-test', getVersion: () => state.appVersion, getPath: () => '/tmp' },
  dialog: {}
}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (db: DatabaseSync, sql: string, params: unknown[] = []) => db.prepare(sql).all(...params as []),
  get: async (db: DatabaseSync, sql: string, params: unknown[] = []) => db.prepare(sql).get(...params as []),
  run: async (db: DatabaseSync, sql: string, params: unknown[] = []) => { db.prepare(sql).run(...params as []) },
  exec: async (db: DatabaseSync, sql: string) => { db.exec(sql) },
  runWithLastId: async (db: DatabaseSync, sql: string, params: unknown[] = []) => {
    const result = db.prepare(sql).run(...params as [])
    return { lastId: Number(result.lastInsertRowid), changes: Number(result.changes) }
  }
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: 'TEST-SYNC', unitFullName: '虚构同步学校', hasTemporaryStaff: true })
}))
vi.mock('../../src/main/services/historySalary', async original => ({ ...await original<typeof import('../../src/main/services/historySalary')>(), historyUnitKey: (code: string, name: string) => `${code}|${name}` }))
vi.mock('../../src/main/services/localSalaryCycle', () => ({ resolveCurrentSalaryPeriod: async () => ({ year: 2026, month: 10 }) }))
vi.mock('../../src/main/services/monthly-payroll/integratedPayroll', () => ({ loadIntegratedRows: async () => [] }))
vi.mock('../../src/main/reimbursement/services/mobileSyncServer', () => ({
  pauseMobileSyncServerForDatabaseWork: async () => async () => {}
}))

vi.mock('../../src/main/config/paths', () => ({
  appDisplayName: 'temporary-ledger-sync-test',
  getDataPath: (...segments: string[]) => ['virtual-sync-test', ...segments].join('/')
}))
vi.mock('../../src/main/services/backup', () => ({
  getBackupFolder: () => { throw new Error('测试必须显式提供临时基线备份') }
}))
vi.mock('../../src/main/services/restoreMarker', () => ({
  isSyncRebuildRequiredAfterRestore: () => false,
  clearSyncRebuildRequiredAfterRestore: () => {}
}))

import { ensureHistorySalarySchema } from '../../src/main/db/historySalarySchema'
import { ensureGradeEvidenceSchema } from '../../src/main/db/gradeEvidenceSchema'
import {ensureHrGradeAuditQueueSchema} from '../../src/main/db/hrGradeAuditQueueSchema'
import {hrGradeAuditCollaboration} from '../../src/main/services/hrGradeAuditQueue'
import { ensureSyncSchema } from '../../src/main/services/sync/syncSchema'
import { ensureSyncTableRegistry } from '../../src/main/services/sync/syncRegistryStore'
import {
  createUnifiedSyncInitialPackage, importUnifiedSyncInitialPackage,
  initializeUnifiedSyncRuntime, performUnifiedSync
} from '../../src/main/services/sync/syncEngine'

vi.mock('../../src/main/core/auth/authService', () => ({ getCurrentAuthSession: () => ({ authenticated: true, username: 'test-admin' }) }))
vi.mock('../../src/main/core/permissions/permissions', () => ({ assertPermission: () => {}, hasPermission: () => true }))
vi.mock('../../src/main/core/audit/auditLog', () => ({ writeAuditLog: () => {} }))
import { saveHrPostAppointment, saveSalaryPostStandard, voidHrSalaryGradeEvidence, readGradeEvidence } from '../../src/main/services/hrSalaryGradeEvidence'
import { checkPeriodGrade } from '../../src/shared/hrSalaryGradeEvidence'
import { assembleSyncPackage, readSyncPackage } from '../../src/main/services/sync/syncPackageFile'
import { SYNC_SCHEMA_VERSION } from '../../src/shared/sync/protocol'
let a: DatabaseSync, b: DatabaseSync, root: string, media: string
const key = Buffer.alloc(32, 27)
async function open(node: string): Promise<DatabaseSync> {
  const db = new DatabaseSync(':memory:')
  Object.defineProperty(db, 'inTransaction', { get: () => db.isTransaction })
  db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);
    CREATE TABLE 人事信息(id INTEGER PRIMARY KEY AUTOINCREMENT, 身份证号码 TEXT, 姓名 TEXT);`)
  await ensureHistorySalarySchema(db as never)
  ensureGradeEvidenceSchema(db as never)
  ensureHrGradeAuditQueueSchema(db as never)
  await ensureSyncTableRegistry(db as never, { strict: true })
  await ensureSyncSchema(db as never)
  db.prepare("INSERT INTO sync_nodes(node_id,role) VALUES(?,'self')").run(node)
  await initializeUnifiedSyncRuntime(db as never)
  return db
}
const sync = (db: DatabaseSync) => performUnifiedSync(db as never, { mediaFolder: media, pairingKey: key })
async function pair(): Promise<void> {
  const created = await createUnifiedSyncInitialPackage(a as never, {
    saveFilePath: join(root, 'initial.zip'), pairingKey: key, syncPairId: 'fixture-pair', receiverNodeId: 'fixture-B',
    storeKey: async () => 'fictional-key-reference'
  })
  expect(created.ok).toBe(true)
  const imported = await importUnifiedSyncInitialPackage(b as never, {
    openFilePath: created.filePath!, storeKey: async () => 'fictional-key-reference',
    createBaselineBackup: async (database) => {
      const path = join(root, 'receiver-before-baseline.sqlite')
      ;(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(path)
      return path
    }
  })
  expect(imported.ok).toBe(true)
  expect((await stat(join(root, 'receiver-before-baseline.sqlite'))).size).toBeGreaterThan(0)
  await initializeUnifiedSyncRuntime(a as never)
  await initializeUnifiedSyncRuntime(b as never)
  await sync(b); await sync(a)
}


beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'grade-evidence-sync-')); media = join(root, 'media'); await mkdir(media)
  state.appVersion = '2.6.57'; a = await open('fixture-A'); b = await open('fixture-B')
  a.exec("INSERT INTO 人事信息(id,身份证号码,姓名) VALUES(1,'FICTIONAL-A','虚构甲')")
  // 接收端本机ID序列不同，检验外键按稳定标识重映射。
  b.exec("INSERT INTO 人事信息(id,身份证号码,姓名) VALUES(100,'FICTIONAL-OTHER','虚构乙')")
})
afterEach(async () => { a?.close(); b?.close(); await rm(root, { recursive: true, force: true }) })
it('DEPT-EVIDENCE 双库首次/增量/作废同步，外键重映射，重复包不重复插入', async () => {
  state.db = a
  await saveHrPostAppointment({ data: appointmentFixture() })
  await saveSalaryPostStandard({ data: standardFixture() })
  await pair()
  const remote = readGradeEvidence(b as never)
  const person = b.prepare('SELECT id FROM 人事信息').get()!
  expect(remote.appointments[0].personnel_id).toBe(person.id)
  expect(person.id).not.toBe(1)
  expect(remote.standards[0].rates).toEqual(standardFixture().rates)
  state.db = a
  const old = readGradeEvidence(a as never).appointments[0]
  await saveHrPostAppointment({ data: { ...appointmentFixture(), post_level: 8, change_reason: '虚构更正' }, replaces: old })
  await sync(a); expect((await sync(b)).conflicts).toBe(0)
  expect(readGradeEvidence(b as never).appointments.map(x => [x.status,x.post_level])).toEqual([['void',7],['confirmed',8]])
  state.db = a
  const standard = readGradeEvidence(a as never).standards[0]
  await voidHrSalaryGradeEvidence({ kind: 'standard', current: standard, reason: '虚构作废' })
  await sync(a); await sync(b); await sync(b)
  expect(readGradeEvidence(b as never).standards).toHaveLength(1)
  expect(readGradeEvidence(b as never).standards[0].status).toBe('void')
  expect(b.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  // 低层删除捕获验证；业务界面只提供作废，不提供物理删除。
  a.exec('DELETE FROM salary_post_standard_versions')
  await sync(a); await sync(b)
  expect(readGradeEvidence(b as never).standards).toEqual([])
})
it('两端新增不同记录期间重叠，传输成功但业务核对阻断', async () => {
  await pair()
  state.db = a; await saveHrPostAppointment({ data: appointmentFixture() })
  state.db = b
  const person = b.prepare('SELECT id FROM 人事信息').get()!
  await saveHrPostAppointment({ data: { ...appointmentFixture(), personnel_id: person.id } })
  await sync(a); await sync(b)
  const evidence = readGradeEvidence(b as never)
  expect(evidence.appointments).toHaveLength(2)
  expect(checkPeriodGrade({ period: '202610', personnelId: Number(person.id), identity: 'FICTIONAL-A', name: '虚构甲', unitCode: 'TEST-U', salaryCategoryCode: 'TEST-C', amountCents: 335600 }, evidence.appointments, evidence.standards).status).toBe('人事依据冲突')
})
it('两端修改同一草稿产生同步冲突，不拼接标准金额', async () => {
  state.db = a; await saveSalaryPostStandard({ data: { ...standardFixture(), status: 'draft' } })
  await pair()
  const left = readGradeEvidence(a as never).standards[0], right = readGradeEvidence(b as never).standards[0]
  state.db = a; await saveSalaryPostStandard({ data: { ...standardFixture(), status: 'draft', rates: [{ level: 7, amount_cents: 111100 }] }, current: left })
  state.db = b; await saveSalaryPostStandard({ data: { ...standardFixture(), status: 'draft', rates: [{ level: 8, amount_cents: 222200 }] }, current: right })
  await sync(a); expect((await sync(b)).conflicts).toBeGreaterThan(0)
  const evidence = readGradeEvidence(b as never)
  expect(evidence.hasSyncConflicts).toBe(true)
  expect(evidence.standards[0].rates).toEqual([{ level: 8, amount_cents: 222200 }])
})
it('首次包应用版本不一致拒绝，接收端原记录保留', async () => {
  const created = await createUnifiedSyncInitialPackage(a as never, { saveFilePath: join(root, 'old.zip'), pairingKey: key, syncPairId: 'fixture-pair', receiverNodeId: 'fixture-B', storeKey: async () => 'test' })
  state.appVersion = '2.6.58'
  await expect(importUnifiedSyncInitialPackage(b as never, { openFilePath: created.filePath!, storeKey: async () => 'test', createBaselineBackup: async () => { throw new Error('版本拒绝应早于备份') } })).rejects.toThrow('两端版本不一致')
  expect(b.prepare('SELECT 姓名 FROM 人事信息').get()!.姓名).toBe('虚构乙')
})
it('结构4至11不一致的数据包双向拒收', async () => {
  expect(SYNC_SCHEMA_VERSION).toBe(11)
  for (const [sender, receiver] of [[4, 5], [5, 4], [4, 6], [6, 4], [5, 6], [6, 5], [4,7], [7,4], [5,7], [7,5], [6,7], [7,6], [7,8], [8,7], [8,9], [9,8], [9,10], [10,9], [10,11], [11,10]]) {
    const bytes = await assembleSyncPackage({ manifest: { protocolVersion: 3, schemaVersion: sender, appVersion: '2.6.57', syncPairId: 'fixture-pair', packageId: 'fixture-package', fromNodeId: 'A', toNodeId: 'B', ackCursors: {}, createdAt: '2026-11-13' }, payload: { changes: [] } }, key)
    const result = await readSyncPackage(bytes, key, { protocolVersion: 3, schemaVersion: receiver, appVersion: '2.6.57', syncPairId: 'fixture-pair', nodeId: 'B' })
    expect(result).toMatchObject({ ok: false, decision: { reason: 'schema-mismatch' } })
  }
})
it('隔离整库快照恢复后依据字段及关联完整', async () => {
  state.db = a
  await saveHrPostAppointment({ data: appointmentFixture() })
  await saveSalaryPostStandard({ data: standardFixture() })
  const expected = readGradeEvidence(a as never), file = join(root, 'snapshot.sqlite')
  a.prepare('VACUUM INTO ?').run(file)
  const restored = new DatabaseSync(file)
  try {
    expect(readGradeEvidence(restored as never)).toEqual(expected)
    expect(restored.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  } finally { restored.close() }
})
it('网页采纳UID同步后另一端拒绝重复导入', async () => {
  a.prepare("INSERT INTO app_settings(key,value) VALUES('unit',?)").run(JSON.stringify({ unitImportCode: 'TEST-U', unitFullName: '虚构学校' }))
  await pair()
  state.db = a
  const web = webAppointmentFixture()
  await saveHrPostAppointment({ data: appointmentFixture(), webSubmission: web })
  await sync(a); await sync(b)
  const rows = readGradeEvidence(b as never).appointments
  expect(rows[0].sync_uid).toBe(`web:${web.id}`)
  state.db = b
  await expect(saveHrPostAppointment({ data: { ...appointmentFixture(), personnel_id: rows[0].personnel_id }, webSubmission: web })).rejects.toThrow('已采纳')
})
it('AUTO-AUDIT 双机基线、增量任务/回执/删除、稳定父标识、本机游标隔离及冲突拦截',async()=>{
  const insert=(db:DatabaseSync,id:string,parent:string|null=null)=>{
    const row=auditTaskFixture(id,parent),keys=Object.keys(row)
    db.prepare(`INSERT INTO hr_grade_audit_outbox(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(row))
  }
  const first='11111111-1111-4111-8111-111111111111',second='22222222-2222-4222-8222-222222222222'
  a.prepare("INSERT INTO app_settings(key,value) VALUES('unit',?)").run(JSON.stringify({unitImportCode:'999991',unitFullName:'虚构学校'}))
  insert(a,first)
  a.prepare('INSERT INTO hr_grade_audit_cursor VALUES(?,?,?,?,?,?)').run('999991','fixture-A',1,'a-source','a-rules','2026-11-14')
  await pair()
  expect(b.prepare('SELECT * FROM hr_grade_audit_outbox').get()).toEqual(a.prepare('SELECT * FROM hr_grade_audit_outbox').get())
  expect(b.prepare('SELECT COUNT(*) n FROM hr_grade_audit_cursor').get()!.n).toBe(0)
  insert(b,second,first)
  await sync(b);await sync(a)
  expect(a.prepare('SELECT supersedes_uid FROM hr_grade_audit_outbox WHERE request_id=?').get(second)!.supersedes_uid).toBe(first)
  const ack=JSON.stringify({requestId:second,sourceFingerprint:'a'.repeat(64),ruleFingerprint:'b'.repeat(64),snapshotId:first,receivedAt:'2026-11-14T00:00:00Z'})
  a.prepare("UPDATE hr_grade_audit_outbox SET state='received',receipt_json=? WHERE request_id=?").run(ack,second)
  await sync(a);await sync(b)
  expect(b.prepare('SELECT receipt_json FROM hr_grade_audit_outbox WHERE request_id=?').get(second)!.receipt_json).toBe(ack)
  await sync(a);await sync(b)
  expect(b.prepare('SELECT COUNT(*) n FROM hr_grade_audit_outbox').get()!.n).toBe(2)
  a.prepare("UPDATE hr_grade_audit_outbox SET last_error='fixture-left' WHERE request_id=?").run(first)
  b.prepare("UPDATE hr_grade_audit_outbox SET last_error='fixture-right' WHERE request_id=?").run(first)
  await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
  state.db=b
  await expect(hrGradeAuditCollaboration({action:'export'})).rejects.toThrow('双机冲突')
  b.prepare('DELETE FROM hr_grade_audit_outbox WHERE request_id=?').run(second)
  await sync(b);await sync(a)
  expect(a.prepare('SELECT 1 FROM hr_grade_audit_outbox WHERE request_id=?').get(second)).toBeUndefined()
  expect(a.prepare('SELECT node_id FROM hr_grade_audit_cursor').get()!.node_id).toBe('fixture-A')
})
