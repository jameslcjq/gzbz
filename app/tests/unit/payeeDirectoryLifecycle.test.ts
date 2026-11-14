import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeEach,afterEach,it,expect,vi } from 'vitest'
import { payeeFixture,otherPayeeFixture } from '../fixtures/payeeDirectory'
const state=vi.hoisted(()=>({db:undefined as DatabaseSync|undefined,allowed:true}))
vi.mock('../../src/main/reimbursement/db/client',()=>({getDb:()=>state.db,runInTransaction:(fn:()=>unknown)=>(state.db as any).transaction(fn)()}))
vi.mock('../../src/main/core/auth/authService',()=>({getCurrentAuthSession:()=>({authenticated:true,username:'fixture-finance'})}))
vi.mock('../../src/main/core/permissions/permissions',()=>({assertPermission:()=>{if(!state.allowed)throw Error('无账户管理权限')}}))
vi.mock('../../src/main/reimbursement/services/settingsService',()=>({getSetting:(key:string)=>key==='mobile.sync.tenantId'?'fixture-school':''}))
import { insertPayee,changePayee,flushPayeeOperations,parsePayeeRows,receivePayees,listManagedPayees } from '../../src/main/reimbursement/services/payeeDirectoryService'
const cloud=createRequire(import.meta.url)('../../../web-services/license-server/src/payee-directory.js')
let remote:DatabaseSync
const ctx={tenantId:'fixture-school',role:'finance',actorId:'fixture-finance'}
function database(){
 const db=new DatabaseSync(':memory:');let sequence=0
 Object.assign(db,{transaction:(fn:()=>unknown)=>{const run=()=>{const name='test_'+(++sequence);db.exec('SAVEPOINT '+name);try{const result=fn();db.exec('RELEASE '+name);return result}catch(error){db.exec('ROLLBACK TO '+name);db.exec('RELEASE '+name);throw error}};return Object.assign(run,{immediate:run})}})
 return db
}
const items=()=>cloud.listPayees(remote,ctx.tenantId)
const send=(input:Record<string,unknown>)=>Promise.resolve(cloud.managePayee(remote,ctx,input))
const op=(uid:string,version:number,operation:string,extra:Record<string,unknown>={})=>({requestId:crypto.randomUUID(),source_uid:uid,baseVersion:version,operation,reason:'虚构核对理由',...extra})
beforeEach(()=>{
 state.allowed=true;state.db=database();remote=database();cloud.ensurePayeeDirectory(remote)
 state.db.exec("CREATE TABLE bank_account(id INTEGER PRIMARY KEY AUTOINCREMENT,sync_uid TEXT UNIQUE,payee_name TEXT,payee_bank TEXT,payee_account TEXT UNIQUE,created_at TEXT,source TEXT);CREATE TABLE sync_nodes(node_id TEXT,role TEXT);INSERT INTO sync_nodes VALUES('fixture-node','self');CREATE TABLE sync_conflicts(table_name TEXT,sync_uid TEXT,status TEXT)")
 state.db.exec(readFileSync(new URL('../../src/main/reimbursement/db/migrations/039_payee_directory_lifecycle.sql',import.meta.url),'utf8'))
 // The real registry supplies this on startup; this test isolates the operation service.
 state.db.exec('ALTER TABLE payee_directory_outbox ADD COLUMN sync_uid TEXT')
})
afterEach(()=>{state.db?.close();remote.close()})
it('R-PAYEE-LIFE-01 首次本地新增、云端回执、停用、旧快照与恢复不改历史发票',async()=>{
 state.db!.exec("CREATE TABLE invoice(id INTEGER PRIMARY KEY,payee_account TEXT);INSERT INTO invoice VALUES(1,'0000123456')")
 const id=insertPayee(payeeFixture);expect((listManagedPayees()[0] as any).directory_pending).toBe(true)
 expect(await flushPayeeOperations(ctx.tenantId,send)).toEqual([])
 const first=items()[0];expect(first.version).toBe(1)
 changePayee(id,{operation:'disable',reason:'停用测试'})
 expect((listManagedPayees()[0] as any).directory_state).toBe('disabled')
 expect(await flushPayeeOperations(ctx.tenantId,send)).toEqual([])
 cloud.rememberPayee(remote,ctx.tenantId,payeeFixture,first.source_uid)
 expect(items()[0].state).toBe('disabled');expect(()=>cloud.assertPayeeEnabled(remote,ctx.tenantId,payeeFixture)).toThrow('停用')
 expect(()=>insertPayee(payeeFixture)).toThrow('不能通过新增恢复')
 changePayee(id,{operation:'restore',reason:'核实恢复'})
 expect((listManagedPayees()[0] as any).directory_state).toBe('disabled')
 await flushPayeeOperations(ctx.tenantId,send)
 expect((listManagedPayees()[0] as any).directory_state).toBe('active')
 expect(state.db!.prepare('SELECT payee_account FROM invoice').get()!.payee_account).toBe('0000123456')
})
it('R-PAYEE-LIFE-02 响应丢失重试沿用请求号，不重复版本',async()=>{
 insertPayee(payeeFixture);let lost=true
 const flaky=async(input:Record<string,unknown>)=>{const result=await send(input);if(lost){lost=false;throw Error('虚构响应丢失')}return result}
 expect(await flushPayeeOperations(ctx.tenantId,flaky)).toEqual(['虚构响应丢失'])
 expect(await flushPayeeOperations(ctx.tenantId,flaky)).toEqual([])
 expect(remote.prepare('SELECT COUNT(*) n FROM fpgl_payee_versions').get()!.n).toBe(1)
 expect((listManagedPayees()[0] as any).directory_pending).toBe(false)
})
it('R-PAYEE-LIFE-03 删除与离线修改并发保留双方，经明确裁决后接收',async()=>{
 const id=insertPayee(payeeFixture);await flushPayeeOperations(ctx.tenantId,send)
 const first=items()[0];changePayee(id,{...payeeFixture,payee_bank:'离线核对银行',reason:'离线修改'})
 cloud.managePayee(remote,ctx,op(first.source_uid,first.version,'delete'))
 receivePayees(parsePayeeRows(items()));expect((listManagedPayees()[0] as any).directory_state).toBe('deleted')
 expect((await flushPayeeOperations(ctx.tenantId,send)).length).toBe(1)
 const receipt=(listManagedPayees()[0] as any).directory_receipt
 expect(receipt.current.state).toBe('deleted');expect(receipt.incoming.values.payee_bank).toBe('离线核对银行')
 changePayee(id,{...payeeFixture,operation:'resolve',reason:'核实继续停用',state:'disabled',conflictId:receipt.conflictId,baseVersion:receipt.current.version,alternatives:receipt.alternatives})
 expect(await flushPayeeOperations(ctx.tenantId,send)).toEqual([])
 expect((listManagedPayees()[0] as any).directory_state).toBe('disabled')
})
it('R-PAYEE-LIFE-04 角色及学校隔离，未解决双机冲突不外发',async()=>{
 state.allowed=false;expect(()=>insertPayee(payeeFixture)).toThrow('权限');state.allowed=true
 const id=insertPayee(payeeFixture),row=state.db!.prepare('SELECT * FROM bank_account WHERE id=?').get(id)!
 state.db!.prepare('INSERT INTO sync_conflicts VALUES(?,?,?)').run('bank_account',row.sync_uid,'open')
 expect(await flushPayeeOperations(ctx.tenantId,send)).toEqual(['账户有双机冲突，未发送'])
 expect(items()).toEqual([])
 const created=cloud.managePayee(remote,ctx,op('fixture-cloud',0,'create',{values:payeeFixture}))
 expect(()=>cloud.managePayee(remote,{...ctx,role:'registrar'},op(created.row.source_uid,1,'delete'))).toThrow('仅本校')
 expect(()=>cloud.managePayee(remote,{...ctx,tenantId:'other-school'},op(created.row.source_uid,1,'delete'))).toThrow('不存在')
})
it('R-PAYEE-LIFE-05 同账号多候选必须逐一核对版本，归并后旧快照不复活',()=>{
 const a=cloud.rememberPayee(remote,ctx.tenantId,payeeFixture,'fixture-a')
 cloud.rememberPayee(remote,ctx.tenantId,{...payeeFixture,payee_bank:'另一候选银行'},'fixture-b')
 expect(items().every((row:any)=>row.conflict===1)).toBe(true)
 const invalid=cloud.managePayee(remote,ctx,op(a,1,'resolve',{values:{...payeeFixture,state:'active'},alternatives:[]}))
 expect(invalid.applied).toBe(false)
 const resolved=cloud.managePayee(remote,ctx,op(a,1,'resolve',{values:{...payeeFixture,state:'active'},conflictId:invalid.conflictId,alternatives:[{source_uid:'fixture-b',version:1}]}))
 expect(resolved.applied).toBe(true)
 cloud.rememberPayee(remote,ctx.tenantId,{...payeeFixture,payee_bank:'另一候选银行'},'fixture-b')
 expect(items().filter((row:any)=>row.state==='active')).toHaveLength(1)
 expect(()=>remote.exec("UPDATE fpgl_payee_versions SET reason='篡改'")).toThrow('immutable')
})
it('R-PAYEE-LIFE-06 已收较新停用版本不被旧回包恢复，留痕删除不物理删记录',async()=>{
 const first=cloud.managePayee(remote,ctx,op('fixture-a',0,'create',{values:payeeFixture})).row
 receivePayees(parsePayeeRows([{...first,conflict:0}]))
 const stopped=cloud.managePayee(remote,ctx,op('fixture-a',1,'delete')).row
 receivePayees(parsePayeeRows([{...stopped,conflict:0}]))
 receivePayees(parsePayeeRows([{...first,conflict:0}]))
 expect(state.db!.prepare('SELECT directory_state FROM bank_account').get()!.directory_state).toBe('deleted')
 expect(state.db!.prepare('SELECT COUNT(*) n FROM bank_account').get()!.n).toBe(1)
 expect(()=>parsePayeeRows([{...first,payee_account:123,conflict:0}])).toThrow()
 expect(cloud.managePayee(remote,ctx,op('fixture-b',0,'create',{values:otherPayeeFixture})).applied).toBe(true)
})
it('R-PAYEE-LIFE-08 从未上传的旧本地账户可直接停用，首次发布就是停用状态',async()=>{
 state.db!.prepare('INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account) VALUES(?,?,?,?)').run('legacy-local',payeeFixture.payee_name,payeeFixture.payee_bank,payeeFixture.payee_account)
 const row=state.db!.prepare('SELECT id FROM bank_account').get()!
 changePayee(Number(row.id),{operation:'disable',reason:'旧本地账户停用'})
 expect(await flushPayeeOperations(ctx.tenantId,send)).toEqual([])
 expect(items()[0]).toMatchObject({state:'disabled',version:1})
})
it('R-PAYEE-LIFE-09 仅目录发现的候选冲突也可从本地核对裁决',async()=>{
 cloud.rememberPayee(remote,ctx.tenantId,payeeFixture,'candidate-a')
 cloud.rememberPayee(remote,ctx.tenantId,{...payeeFixture,payee_bank:'候选开户行'},'candidate-b')
 receivePayees(parsePayeeRows(items()))
 const row=listManagedPayees()[0] as any,receipt=row.directory_receipt
 expect(row.directory_conflict).toBe(1)
 changePayee(row.id,{...payeeFixture,operation:'resolve',reason:'核对候选选择原银行',state:'active',baseVersion:receipt.current.version,conflictId:'',alternatives:receipt.alternatives})
 expect(await flushPayeeOperations(ctx.tenantId,send)).toEqual([])
 receivePayees(parsePayeeRows(items()))
 expect((listManagedPayees()[0] as any)).toMatchObject({directory_conflict:0,payee_bank:payeeFixture.payee_bank})
})
it('R-PAYEE-LIFE-10 明确归并已有两个本地账号时不撞唯一索引，旧行留痕',()=>{
 cloud.managePayee(remote,ctx,op('account-a',0,'create',{values:payeeFixture}))
 cloud.managePayee(remote,ctx,op('account-b',0,'create',{values:otherPayeeFixture}))
 receivePayees(parsePayeeRows(items()))
 const merged=cloud.managePayee(remote,ctx,op('account-a',1,'resolve',{values:{...otherPayeeFixture,state:'active'},alternatives:[{source_uid:'account-b',version:1}]}))
 expect(merged.applied).toBe(true)
 receivePayees(parsePayeeRows(items()))
 const rows=listManagedPayees() as any[]
 expect(rows).toHaveLength(2)
 expect(rows.filter(row=>row.directory_state==='active')).toHaveLength(1)
 expect(rows.find(row=>row.directory_state==='active')).toMatchObject({directory_uid:'account-a',payee_account:otherPayeeFixture.payee_account})
})
