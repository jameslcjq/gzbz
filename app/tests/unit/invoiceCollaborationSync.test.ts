import {readFileSync} from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hrExchangeFixture } from '../fixtures/hrWorksheets'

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
 db.exec('CREATE TABLE invoice(id INTEGER PRIMARY KEY,invoice_no TEXT,pay_amount REAL,payee_account TEXT,summary TEXT)')
 const bankSchema=readFileSync(new URL('../../src/main/reimbursement/db/migrations/002_init_reimbursement.sql',import.meta.url),'utf8').match(/CREATE TABLE IF NOT EXISTS bank_account \([\s\S]*?\);/)![0]
 db.exec(bankSchema);db.exec("ALTER TABLE bank_account ADD COLUMN source TEXT DEFAULT 'manual'")
 for(const migration of ['023_mobile_invoice_sync.sql','024_mobile_invoice_attachments.sql','025_mobile_capture_reimburser.sql','031_mobile_capture_account_subject.sql','038_invoice_registration_fields.sql','039_payee_directory_lifecycle.sql'])db.exec(readFileSync(new URL('../../src/main/reimbursement/db/migrations/'+migration,import.meta.url),'utf8'))
 db.exec(readFileSync(new URL('../../src/main/reimbursement/db/migrations/037_invoice_collaboration_outbox.sql',import.meta.url),'utf8'))
 await ensureHistorySalarySchema(db as never);await ensureSyncTableRegistry(db as never,{strict:true});await ensureSyncSchema(db as never)
 db.prepare("INSERT INTO sync_nodes(node_id,role) VALUES(?,'self')").run(node);await initializeUnifiedSyncRuntime(db as never);return db
}
const sync=(db:DatabaseSync)=>performUnifiedSync(db as never,{mediaFolder:media,pairingKey:key})
beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'hr-seven-sync-'));media=join(root,'media');await mkdir(media);state.appVersion='2.6.57';a=await open('fixture-A');b=await open('fixture-B')})
afterEach(async()=>{a?.close();b?.close();await rm(root,{recursive:true,force:true})})
it('R-PAYEE-LIFE-07 待发送操作、停用状态及回执经真实双机基线和增量传播',async()=>{
 a.prepare('INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account,directory_uid,directory_version) VALUES(?,?,?,?,?,?)').run('fixture-account','虚构收款人','虚构银行','000111','cloud-account',1)
 const insert=(db:DatabaseSync,id:string,operation:string)=>db.prepare('INSERT INTO payee_directory_outbox(request_id,tenant_id,account_sync_uid,cloud_uid,base_version,operation,values_json,reason,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,'fixture-school','fixture-account','cloud-account',1,operation,'{}','虚构核对理由','fixture-finance','fixture-A','2026-11-14')
 insert(a,'fixture-disable','disable')
 a.prepare("UPDATE bank_account SET directory_state='disabled' WHERE sync_uid=?").run('fixture-account')
 const initial=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'payee-operation.zip'),pairingKey:key,syncPairId:'fixture-payee-operation',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(initial.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:initial.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const file=join(root,'payee-op-before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(file);return file}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT account_sync_uid,cloud_uid,operation FROM payee_directory_outbox').get()).toMatchObject({account_sync_uid:'fixture-account',cloud_uid:'cloud-account',operation:'disable'})
 expect(b.prepare('SELECT directory_state FROM bank_account').get()!.directory_state).toBe('disabled')
 b.prepare('UPDATE payee_directory_outbox SET receipt_json=? WHERE request_id=?').run('{"applied":true,"row":{"version":2}}','fixture-disable')
 b.prepare('UPDATE bank_account SET directory_version=2,directory_updated_at=? WHERE sync_uid=?').run('2026-11-14T12:00:00Z','fixture-account')
 await sync(b);expect((await sync(a)).conflicts).toBe(0)
 expect(a.prepare('SELECT directory_version,directory_updated_at FROM bank_account').get()).toMatchObject({directory_version:2,directory_updated_at:'2026-11-14T12:00:00Z'})
 expect(JSON.parse(String(a.prepare('SELECT receipt_json FROM payee_directory_outbox').get()!.receipt_json)).applied).toBe(true)
 insert(a,'fixture-delete','delete');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT COUNT(*) n FROM payee_directory_outbox').get()!.n).toBe(2)
 a.prepare('DELETE FROM payee_directory_outbox WHERE request_id=?').run('fixture-delete');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT COUNT(*) n FROM payee_directory_outbox').get()!.n).toBe(1)
 a.prepare('UPDATE payee_directory_outbox SET receipt_json=?').run('{"review":"A"}');b.prepare('UPDATE payee_directory_outbox SET receipt_json=?').run('{"review":"B"}')
 await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 expect(b.prepare("SELECT COUNT(*) n FROM sync_conflicts WHERE table_name='payee_directory_outbox'").get()!.n).toBeGreaterThan(0)
})
it('R-PAYEE-20261114 银行账号真实双机基线、增改删和冲突，同一云端标识不重复',async()=>{
 const insert=(db:DatabaseSync,uid:string,account:string)=>db.prepare('INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account,source) VALUES(?,?,?,?,?)').run(uid,'虚构收款人','虚构银行',account,'cloud')
 insert(a,'cloud-payee-base','000123')
 const initial=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'payee-initial.zip'),pairingKey:key,syncPairId:'fixture-payee-pair',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(initial.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:initial.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const file=join(root,'payee-before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(file);return file}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT payee_account,source FROM bank_account').get()).toMatchObject({payee_account:'000123',source:'cloud'})
 insert(a,'cloud-payee-new','000456')
 await sync(a);expect((await sync(b)).conflicts).toBe(0);await sync(b);expect((await sync(a)).conflicts).toBe(0)
 expect(b.prepare('SELECT COUNT(*) n FROM bank_account').get()!.n).toBe(2)
 a.prepare('UPDATE bank_account SET payee_bank=? WHERE sync_uid=?').run('核对银行','cloud-payee-base');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT payee_bank FROM bank_account WHERE sync_uid=?').get('cloud-payee-base')!.payee_bank).toBe('核对银行')
 a.prepare('DELETE FROM bank_account WHERE sync_uid=?').run('cloud-payee-new');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT COUNT(*) n FROM bank_account').get()!.n).toBe(1)
 a.prepare('UPDATE bank_account SET payee_bank=? WHERE sync_uid=?').run('甲银行','cloud-payee-base');b.prepare('UPDATE bank_account SET payee_bank=? WHERE sync_uid=?').run('乙银行','cloud-payee-base');await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 expect(b.prepare("SELECT COUNT(*) n FROM sync_conflicts WHERE table_name='bank_account'").get()!.n).toBeGreaterThan(0)
 // Existing sync treats concurrent inserts as a reviewable conflict even with identical fields.
 // It must still retain a single bank record instead of silently duplicating the account.
 insert(a,'cloud-concurrent','000789');insert(b,'cloud-concurrent','000789')
 await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 expect(b.prepare('SELECT COUNT(*) n FROM bank_account WHERE payee_account=?').get('000789')!.n).toBe(1)

})
it('发票协作请求经首次包、增量和回执反向同步，重复摆渡不重复入库',async()=>{
 const insert=(db:DatabaseSync,id:string)=>db.prepare('INSERT INTO invoice_collaboration_outbox(id,tenant_id,capture_id,invoice_sync_uid,base_version,operation,values_json,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,'fixture-school','fixture-capture','fixture-invoice-uid',3,'finance-save','{"remark":"内网修改"}','fixture-finance','fixture-A','2026-11-13')
 insert(a,'fixture-request-1')
 const created=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'initial.zip'),pairingKey:key,syncPairId:'fixture-invoice',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(created.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:created.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const p=join(root,'before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(p);return p}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT invoice_sync_uid FROM invoice_collaboration_outbox').get()!.invoice_sync_uid).toBe('fixture-invoice-uid')
 insert(a,'fixture-request-2');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT count(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(2)
 b.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=?').run('{"applied":true,"version":4}','fixture-request-1')
 await sync(b);expect((await sync(a)).conflicts).toBe(0)
 expect(JSON.parse(String(a.prepare('SELECT receipt_json FROM invoice_collaboration_outbox WHERE id=?').get('fixture-request-1')!.receipt_json)).version).toBe(4)
 await sync(a);await sync(b);expect(b.prepare('SELECT count(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(2)
 a.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=?').run('{"applied":true,"version":5}','fixture-request-2')
 b.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=?').run('{"applied":false,"conflictId":"fixture"}','fixture-request-2')
 await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 expect(b.prepare("SELECT count(*) n FROM sync_conflicts WHERE table_name='invoice_collaboration_outbox'").get()!.n).toBeGreaterThan(0)
 insert(a,'fixture-reviewed-request')
 a.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=?').run('{"applied":true,"version":4,"supersededBy":"fixture-reviewed-request","reviewedBy":"fixture-finance"}','fixture-request-1')
 await sync(a);await sync(b)
 expect(JSON.parse(String(b.prepare('SELECT receipt_json FROM invoice_collaboration_outbox WHERE id=?').get('fixture-request-1')!.receipt_json)).supersededBy).toBe('fixture-reviewed-request')
 expect(b.prepare('SELECT original_actor FROM invoice_collaboration_outbox WHERE id=?').get('fixture-reviewed-request')!.original_actor).toBe('fixture-finance')
 a.prepare('DELETE FROM invoice_collaboration_outbox WHERE id=?').run('fixture-request-1');await sync(a);await sync(b)
 expect(b.prepare('SELECT count(*) n FROM invoice_collaboration_outbox WHERE id=?').get('fixture-request-1')!.n).toBe(0)
})

it('入库回执原请求及返回版本通过真实基线和增量双机传递',async()=>{
 const payload=JSON.stringify({status:'imported',desktop_invoice_id:'fixture-stable-uid',desktop_result:{payee_type:'vendor',payee_name:'虚构收款人'}})
 a.prepare('INSERT INTO invoice_collaboration_outbox(id,tenant_id,capture_id,invoice_sync_uid,base_version,operation,values_json,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-ack','fixture-school','fixture-capture','fixture-stable-uid',2,'import-ack',payload,'fixture-inner-user','fixture-A','2026-11-14')
 const initial=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'ack-initial.zip'),pairingKey:key,syncPairId:'fixture-ack-pair',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(initial.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:initial.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const p=join(root,'ack-before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(p);return p}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT operation,values_json,original_actor FROM invoice_collaboration_outbox WHERE id=?').get('fixture-ack')).toMatchObject({operation:'import-ack',values_json:payload,original_actor:'fixture-inner-user'})
 b.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=?').run('{"applied":true,"version":3}','fixture-ack')
 await sync(b);expect((await sync(a)).conflicts).toBe(0)
 expect(a.prepare('SELECT values_json,receipt_json FROM invoice_collaboration_outbox WHERE id=?').get('fixture-ack')).toMatchObject({values_json:payload,receipt_json:'{"applied":true,"version":3}'})
 await sync(a);await sync(b);expect(b.prepare('SELECT count(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(1)
})

it('R-INVOICE-REG-20261114: 登记新增字段真实双机基线、增量、冲突与删除不丢失',async()=>{
 a.prepare('INSERT INTO mobile_invoice_captures(id,raw_json,synced_at,payee_type,payee_name,payee_bank,payee_account,pay_amount,summary,notes) VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-registration','{}','2026-11-01','vendor','虚构收款人','虚构银行','001234',70,'自定摘要','登记备注')
 const initial=await createUnifiedSyncInitialPackage(a as never,{saveFilePath:join(root,'registration-initial.zip'),pairingKey:key,syncPairId:'fixture-registration-pair',receiverNodeId:'fixture-B',storeKey:async()=>'fixture-key'})
 expect(initial.ok).toBe(true)
 expect((await importUnifiedSyncInitialPackage(b as never,{openFilePath:initial.filePath!,storeKey:async()=>'fixture-key',createBaselineBackup:async database=>{const file=join(root,'registration-before.sqlite');(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(file);return file}})).ok).toBe(true)
 await initializeUnifiedSyncRuntime(a as never);await initializeUnifiedSyncRuntime(b as never);await sync(b);await sync(a)
 expect(b.prepare('SELECT payee_type,payee_account,pay_amount,summary,notes FROM mobile_invoice_captures').get()).toMatchObject({payee_type:'vendor',payee_account:'001234',pay_amount:70,summary:'自定摘要',notes:'登记备注'})
 a.prepare('UPDATE mobile_invoice_captures SET pay_amount=65,summary=? WHERE id=?').run('修正摘要','fixture-registration');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT pay_amount,summary FROM mobile_invoice_captures').get()).toMatchObject({pay_amount:65,summary:'修正摘要'})
 a.prepare('INSERT INTO mobile_invoice_captures(id,raw_json,synced_at,payee_type,payee_name,pay_amount,summary) VALUES(?,?,?,?,?,?,?)').run('fixture-added','{}','2026-11-01','vendor','虚构新增收款人',25,'新增摘要');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT pay_amount FROM mobile_invoice_captures WHERE id=?').get('fixture-added')!.pay_amount).toBe(25)
 a.prepare('DELETE FROM mobile_invoice_captures WHERE id=?').run('fixture-added');await sync(a);expect((await sync(b)).conflicts).toBe(0)
 expect(b.prepare('SELECT id FROM mobile_invoice_captures WHERE id=?').get('fixture-added')).toBeUndefined()
 a.prepare('UPDATE mobile_invoice_captures SET pay_amount=60 WHERE id=?').run('fixture-registration');b.prepare('UPDATE mobile_invoice_captures SET pay_amount=61 WHERE id=?').run('fixture-registration');await sync(a);expect((await sync(b)).conflicts).toBeGreaterThan(0)
 // 冲突双方记录不静默拼接。
 expect(b.prepare("SELECT count(*) n FROM sync_conflicts WHERE table_name='mobile_invoice_captures'").get()!.n).toBeGreaterThan(0)
})
