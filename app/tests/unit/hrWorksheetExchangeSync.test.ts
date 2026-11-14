import {ensurePayrollPersonnelSnapshotSchema} from '../../src/main/db/payrollPersonnelSnapshotSchema'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hrExchangeFixture,hrProfileFixture } from '../fixtures/hrWorksheets'
import {ensureHrProfileAdoptionSchema} from '../../src/main/db/hrProfileAdoptionSchema'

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
import { ensureSyncSchema } from '../../src/main/services/sync/syncSchema'
import { ensureSyncTableRegistry } from '../../src/main/services/sync/syncRegistryStore'
import {
  createUnifiedSyncInitialPackage, importUnifiedSyncInitialPackage,
  initializeUnifiedSyncRuntime, performUnifiedSync
} from '../../src/main/services/sync/syncEngine'

vi.mock('../../src/main/core/auth/authService', () => ({ getCurrentAuthSession: () => ({ authenticated: true, username: 'test-admin' }) }))
vi.mock('../../src/main/core/permissions/permissions', () => ({ assertPermission: () => {}, hasPermission: () => true }))
vi.mock('../../src/main/core/audit/auditLog', () => ({ writeAuditLog: () => {} }))
import metadata from '../../../docs/data/worksheets-retained.json'
import { hrTables } from '../../src/shared/hrWorksheets'
import { getWorksheetLocalColumns, quoteIdentifier, getSqlType } from '../../src/main/db/schema'
import { exportHrWorksheets, previewHrWorksheets, applyHrWorksheets } from '../../src/main/services/hrWorksheetExchange'
vi.mock('../../src/main/db/metadata',()=>({readWorksheetMetadata:()=>metadata}))
let a:DatabaseSync,b:DatabaseSync,root:string,media:string
const key=Buffer.alloc(32,37)
async function open(node:string){
 const db=new DatabaseSync(':memory:');Object.defineProperty(db,'inTransaction',{get:()=>db.isTransaction})
 db.exec(`CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT);
 CREATE TABLE operation_batches(id INTEGER PRIMARY KEY,kind TEXT,target_type TEXT,target_name TEXT,reason TEXT,meta_json TEXT);
 CREATE TABLE record_change_logs(id INTEGER PRIMARY KEY,batch_id INTEGER,table_name TEXT,worksheet_name TEXT,record_id INTEGER,action TEXT,before_values TEXT,after_values TEXT);`)
 db.prepare("INSERT INTO app_settings(key,value) VALUES('unit',?)").run(JSON.stringify({unitImportCode:'999991',unitFullName:'虚构学校'}))
 for(const t of hrTables){const m=metadata.find(s=>s.name===t.name)!;db.exec(`CREATE TABLE ${quoteIdentifier(t.name)}(id INTEGER PRIMARY KEY AUTOINCREMENT,raw_json TEXT,md_created_at TEXT,md_updated_at TEXT,${getWorksheetLocalColumns(m).map(c=>quoteIdentifier(c.columnName)+' '+getSqlType(c.field)).join(',')})`)}
 ensureHrProfileAdoptionSchema(db as never)
 ensurePayrollPersonnelSnapshotSchema(db as never)
 await ensureHistorySalarySchema(db as never);await ensureSyncTableRegistry(db as never,{strict:true});await ensureSyncSchema(db as never)
 db.prepare("INSERT INTO sync_nodes(node_id,role) VALUES(?,'self')").run(node);await initializeUnifiedSyncRuntime(db as never);return db
}
const sync=(db:DatabaseSync)=>performUnifiedSync(db as never,{mediaFolder:media,pairingKey:key})
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'hr-seven-sync-'));media=join(root,'media');await mkdir(media);state.appVersion='2.6.57';a=await open('fixture-A');b=await open('fixture-B')})
afterEach(async()=>{a?.close();b?.close();await rm(root,{recursive:true,force:true})})
it('七表采纳经真实首次包及增量同步，另一端不重复写入，后续修改保留',async()=>{
 state.db=a;const pkg=hrExchangeFixture();pkg.rows[0].values.薪级='15'
 await applyHrWorksheets(pkg,(await previewHrWorksheets(pkg)).fingerprint)
 const created=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'initial.zip'),pairingKey:key,syncPairId:'fixture-hr',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(created.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:created.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const p=join(root,'before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(p);return p}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 state.db=b;expect((await exportHrWorksheets()).rows).toHaveLength(7);const repeat=await previewHrWorksheets(pkg);expect(await applyHrWorksheets(pkg,repeat.fingerprint)).toEqual({changed:0})
 state.db=a;const next=await exportHrWorksheets();next.rows[0].values={...next.rows[0].values,备注:'虚构增量'};await applyHrWorksheets(next,(await previewHrWorksheets(next)).fingerprint)
 await sync(a);expect((await sync(b)).conflicts).toBe(0);state.db=b;expect((await exportHrWorksheets()).rows[0].values.备注).toBe('虚构增量')
})
it('统一档案来源和原操作者回执参与真实双机基线、增量、冲突及删除同步',async()=>{
 state.db=a;const pkg=hrProfileFixture();await applyHrWorksheets(pkg,(await previewHrWorksheets(pkg)).fingerprint)
 const created=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'profile-initial.zip'),pairingKey:key,syncPairId:'fixture-profile',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(created.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:created.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const p=join(root,'profile-before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(p);return p}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT origin_actor FROM hr_profile_adoptions').get()?.origin_actor).toBe('test-admin')
 expect(b.prepare('SELECT adoption_uid FROM hr_profile_links').get()?.adoption_uid).toBe(pkg.profile!.exchangeUid)
 state.db=b;expect(await applyHrWorksheets(pkg,(await previewHrWorksheets(pkg)).fingerprint)).toEqual({changed:0})
 state.db=a;const next=hrProfileFixture();next.profile!.exchangeUid='profile-increment';next.profile!.people[0].revision=2;next.rows[0].base={...pkg.rows[0].values};next.rows[0].values.最高学历='本科'
 await applyHrWorksheets(next,(await previewHrWorksheets(next)).fingerprint);await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT source_revision FROM hr_profile_links').get()?.source_revision).toBe(2)
 expect(b.prepare('SELECT COUNT(*) n FROM hr_profile_adoptions').get()?.n).toBe(2)
 const voided=structuredClone(next);voided.profile!.exchangeUid='profile-voided-education';voided.profile!.people[0].revision=3;voided.rows[0].base={...next.rows[0].values};voided.rows[0].values.最高学历=null
 await applyHrWorksheets(voided,(await previewHrWorksheets(voided)).fingerprint);await sync(a);expect((await sync(b)).conflicts).toBe(0)
 state.db=b;expect((await exportHrWorksheets()).rows[0].values.最高学历).toBeNull();state.db=a
 a.prepare("UPDATE hr_profile_links SET source_fingerprint=?").run('c'.repeat(64));b.prepare("UPDATE hr_profile_links SET source_fingerprint=?").run('d'.repeat(64));await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 expect(b.prepare("SELECT COUNT(*) n FROM sync_conflicts WHERE status='open' AND table_name='hr_profile_links'").get()?.n).toBeGreaterThan(0)
 // Delete an unreferenced old receipt only in the synthetic fixture to exercise registry deletion capture.
 a.prepare('DELETE FROM hr_profile_adoptions WHERE sync_uid=?').run(pkg.profile!.exchangeUid);await sync(a);await sync(b)
 expect(b.prepare('SELECT 1 FROM hr_profile_adoptions WHERE sync_uid=?').get(pkg.profile!.exchangeUid)).toBeUndefined()
 state.appVersion='incompatible';await expect(importUnifiedSyncInitialPackage(b as never,{openFilePath:created.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async()=>{throw Error('版本拒绝必须早于备份')}})).rejects.toThrow('两端版本不一致')
})

it('工资最小期间快照真实基线、增量增改删与冲突，两机保留全部字段',async()=>{
 a.prepare('INSERT INTO payroll_personnel_snapshots(sync_uid,单位编码,所属月份,身份证号码,姓名,人员编号,人员状态,来源指纹,md_created_at,md_updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('snapshot-1','999991','2026-10','FICTIONAL-A','虚构甲','001','退休','source-hash','2026-11-14','2026-11-14')
 const created=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'snapshot.zip'),pairingKey:key,syncPairId:'snapshot-pair',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 await importUnifiedSyncInitialPackage(b as never,{openFilePath:created.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const p=join(root,'snapshot-before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(p);return p}})
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT 姓名,人员编号,人员状态,来源指纹 FROM payroll_personnel_snapshots').get()).toMatchObject({姓名:'虚构甲',人员编号:'001',人员状态:'退休',来源指纹:'source-hash'})
 a.prepare('UPDATE payroll_personnel_snapshots SET 人员编号=? WHERE sync_uid=?').run('002','snapshot-1');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT 人员编号 FROM payroll_personnel_snapshots').get()?.人员编号).toBe('002')
 a.prepare('INSERT INTO payroll_personnel_snapshots(sync_uid,单位编码,所属月份,身份证号码,姓名,人员编号,人员状态,来源指纹,md_created_at,md_updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('snapshot-2','999991','2026-11','FICTIONAL-A','虚构甲','002','退休','next-hash','2026-11-14','2026-11-14');await sync(a);await sync(b)
 expect(b.prepare('SELECT count(*) n FROM payroll_personnel_snapshots').get()?.n).toBe(2)
 a.prepare('DELETE FROM payroll_personnel_snapshots WHERE sync_uid=?').run('snapshot-2');await sync(a);await sync(b);expect(b.prepare('SELECT count(*) n FROM payroll_personnel_snapshots').get()?.n).toBe(1)
 a.prepare('UPDATE payroll_personnel_snapshots SET 人员编号=?').run('003');b.prepare('UPDATE payroll_personnel_snapshots SET 人员编号=?').run('004');await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 expect(b.prepare("SELECT count(*) n FROM sync_conflicts WHERE status='open' AND table_name='payroll_personnel_snapshots'").get()?.n).toBeGreaterThan(0)
})
