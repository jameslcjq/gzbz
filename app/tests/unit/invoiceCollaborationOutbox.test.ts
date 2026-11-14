import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {beforeEach,afterEach,it,expect,vi} from 'vitest'
import {invoiceCollaborationFixture} from '../fixtures/invoiceCollaboration'
const state=vi.hoisted(()=>({db:undefined as DatabaseSync|undefined}))
vi.mock('../../src/main/reimbursement/db/client',()=>({getDb:()=>state.db}))
vi.mock('../../src/main/core/auth/authService',()=>({getCurrentAuthSession:()=>({authenticated:true,username:'fixture-finance'})}))
import {queueInvoiceCollaborationChange,flushInvoiceCollaborationOutbox,previewInvoiceCollaborationRetry,rebaseInvoiceCollaborationRequest,listInvoiceCollaborationRequests} from '../../src/main/reimbursement/services/invoiceCollaborationOutbox'
vi.mock('../../src/main/reimbursement/services/invoiceTrash',()=>({moveManagedFileToTrash:()=>{throw Error('测试不触碰附件')}}))
vi.mock('../../src/main/reimbursement/paths',()=>({getDataRootDir:()=>{throw Error('不应访问真实目录')},getInvoiceArchiveDir:()=>'',getReimbursementExportDir:()=>'',getWatchDir:()=>''}))
vi.mock('../../src/main/reimbursement/services/sourceReimbursementService',()=>({activeSourceBatchDetails:()=>[],cancelSourceReimbursementBatch:()=>0}))
import {saveInstallment,cancelInstallmentBatch} from '../../src/main/reimbursement/services/invoiceInstallmentService'
import {repos} from '../../src/main/reimbursement/repositories'
beforeEach(()=>{
 state.db=new DatabaseSync(':memory:');state.db.exec('CREATE TABLE sync_conflicts(table_name TEXT,sync_uid TEXT,status TEXT)')
 Object.assign(state.db,{transaction:(fn:()=>unknown)=>()=>{state.db!.exec('BEGIN');try{const result=fn();state.db!.exec('COMMIT');return result}catch(error){state.db!.exec('ROLLBACK');throw error}}})
 state.db.exec(readFileSync(new URL('../../src/main/reimbursement/db/migrations/037_invoice_collaboration_outbox.sql',import.meta.url),'utf8'))
 state.db.exec("CREATE TABLE sync_nodes(node_id TEXT,role TEXT);INSERT INTO sync_nodes VALUES('fixture-inner','self');CREATE TABLE mobile_invoice_captures(id TEXT,tenant_id TEXT,version INTEGER,raw_json TEXT);CREATE TABLE invoice(id INTEGER PRIMARY KEY,remark TEXT,ocr_raw TEXT,sync_uid TEXT,total_amount REAL)")
 const capture=invoiceCollaborationFixture();state.db.prepare('INSERT INTO mobile_invoice_captures VALUES(?,?,?,?)').run(capture.id,capture.tenant_id,3,JSON.stringify(capture))
 state.db.prepare('INSERT INTO invoice VALUES(1,?,?,?,80)').run('旧备注',JSON.stringify({source:'mobile_sync',remote_capture:capture}),'fixture-invoice-uid')
})
afterEach(()=>state.db!.close())
it('实际发票保存与排队同事务，失败一起回滚',()=>{
 repos.invoice.update(1,{remark:'内网修改'})
 const queued=state.db!.prepare('SELECT * FROM invoice_collaboration_outbox').get()!;expect(queued.invoice_sync_uid).toBe('fixture-invoice-uid');expect(queued.base_version).toBe(3);expect(queued.original_actor).toBe('fixture-finance')
 state.db!.exec("CREATE TRIGGER reject_invoice BEFORE UPDATE ON invoice BEGIN SELECT RAISE(ABORT,'fixture-write-failed');END")
 expect(()=>repos.invoice.update(1,{remark:'应回滚'})).toThrow('fixture-write-failed')
 expect(state.db!.prepare('SELECT count(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(1)
 expect(state.db!.prepare('SELECT remark FROM invoice').get()!.remark).toBe('内网修改')
})
it('连续修改使用前序回执版本，失败后保留原请求重试',async()=>{
 repos.invoice.update(1,{remark:'第一次'});repos.invoice.update(1,{remark:'第二次'})
 const failed=await flushInvoiceCollaborationOutbox(async()=>{throw Error('fixture-offline')});expect(failed.failures).toHaveLength(1);expect(failed.deferred).toBe(1)
 const versions:number[]=[],ids:string[]=[]
 const result=await flushInvoiceCollaborationOutbox(async(row,version)=>{ids.push(row.id);versions.push(version);return {applied:true,version:version+1}})
 expect(result.sent).toBe(2);expect(versions).toEqual([3,4]);expect(new Set(ids).size).toBe(2)
 expect((await flushInvoiceCollaborationOutbox(async()=>{throw Error('不应重发')})).sent).toBe(0)
})
it('冲突回执保留并阻止后续旧决定自动发布',async()=>{
 repos.invoice.update(1,{remark:'第一次'});repos.invoice.update(1,{remark:'第二次'})
 const result=await flushInvoiceCollaborationOutbox(async()=>({applied:false,conflictId:'fixture-conflict'}));expect(result.conflicts).toBe(1);expect(result.deferred).toBe(1)
 expect(JSON.parse(String(state.db!.prepare('SELECT receipt_json FROM invoice_collaboration_outbox WHERE receipt_json IS NOT NULL').get()!.receipt_json)).conflictId).toBe('fixture-conflict')
})
it('未关联云端记录或无实际修改不排队',()=>{
 queueInvoiceCollaborationChange({remark:'相同'},{remark:'相同'});queueInvoiceCollaborationChange({remark:'原'},{remark:'新'})
 expect(state.db!.prepare('SELECT count(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(0)
})

it('本地双机冲突未解决时不向云端发布',async()=>{
 repos.invoice.update(1,{remark:'待核对'})
 state.db!.prepare('INSERT INTO sync_conflicts VALUES(?,?,?)').run('invoice','fixture-invoice-uid','open')
 const send=vi.fn(async()=>({applied:true,version:4})),result=await flushInvoiceCollaborationOutbox(send)
 expect(send).not.toHaveBeenCalled();expect(result.failures[0].message).toContain('双机同步冲突')
})

it('真实分批报账和撤销生成状态回执，不假称付款',()=>{
 state.db!.exec("ALTER TABLE invoice ADD COLUMN reimbursement_entries TEXT DEFAULT '[]';ALTER TABLE invoice ADD COLUMN status TEXT DEFAULT '待报销';ALTER TABLE invoice ADD COLUMN reimbursement_date TEXT;ALTER TABLE invoice ADD COLUMN batch_no TEXT;ALTER TABLE invoice ADD COLUMN reimbursement_subject TEXT;ALTER TABLE invoice ADD COLUMN summary TEXT;ALTER TABLE invoice ADD COLUMN dept_eco_class TEXT")
 const detail={amount:30,invoiceNo:'fixture',payeeName:'虚构',payeeBank:'',payeeAccount:'',reimbursementSubject:'办公费',summary:'虚构摘要',deptEcoClass:'30201',remark:''}
 state.db!.exec('BEGIN');saveInstallment(state.db,1,'2026-11-13','fixture-batch',detail);state.db!.exec('COMMIT')
 const row=state.db!.prepare('SELECT operation,values_json FROM invoice_collaboration_outbox').get()!
 expect(row.operation).toBe('report-status');expect(JSON.parse(String(row.values_json))).toMatchObject({state:'partial',usedCents:3000,remainingCents:5000})
 cancelInstallmentBatch(state.db,'fixture-batch')
 const next=state.db!.prepare('SELECT values_json FROM invoice_collaboration_outbox ORDER BY rowid DESC LIMIT 1').get()!
 expect(JSON.parse(String(next.values_json))).toMatchObject({state:'pending',usedCents:0,remainingCents:8000})
 expect(JSON.parse(String(next.values_json)).batches[0].cancelled).toBe(true)
})

it('核对云端后重发保留旧冲突，后续旧修改仍须人工核对',async()=>{
  repos.invoice.update(1,{remark:'第一次'});repos.invoice.update(1,{remark:'第二次'})
  const first=listInvoiceCollaborationRequests('fixture-school').at(-1)!
  await flushInvoiceCollaborationOutbox(async()=>({applied:false,conflictId:'fixture-conflict'}))
  const cloud={registration:{id:'fixture-capture',tenant_id:'fixture-school'},version:5,stage:'finance_processing',finance:{remark:'云端协调后'},conflicts:[{id:'fixture-conflict',resolved_version:5}]}
  expect(()=>previewInvoiceCollaborationRetry('other',first.id,cloud)).toThrow('不存在')
  expect(()=>previewInvoiceCollaborationRetry('fixture-school',first.id,{...cloud,conflicts:[{resolved_version:null}]})).toThrow('未解决冲突')
  const plan=previewInvoiceCollaborationRetry('fixture-school',first.id,cloud)
  expect(()=>rebaseInvoiceCollaborationRequest('fixture-school',first.id,{...cloud,version:6},plan.fingerprint)).toThrow('已变化')
  const next=rebaseInvoiceCollaborationRequest('fixture-school',first.id,cloud,plan.fingerprint)
  const old=listInvoiceCollaborationRequests('fixture-school').find(r=>r.id===first.id)!
  expect(old.receipt).toMatchObject({conflictId:'fixture-conflict',supersededBy:next.requestId})
  expect(()=>rebaseInvoiceCollaborationRequest('fixture-school',first.id,cloud,plan.fingerprint)).toThrow('后续请求')
  const send=vi.fn(async(_row:any,version:number)=>({applied:true,version:version+1}))
  expect(await flushInvoiceCollaborationOutbox(send)).toMatchObject({sent:1,deferred:1})
  expect(send).toHaveBeenCalledTimes(1);expect(send.mock.calls[0][1]).toBe(5)
  expect(await flushInvoiceCollaborationOutbox(send)).toMatchObject({sent:0,deferred:1})
  expect(state.db!.prepare('SELECT remark FROM invoice').get()!.remark).toBe('第二次')
})

it('R-INVOICE-REG-20261114: 新登记字段与科目变化进入真实回传队列',()=>{
 const row=state.db!.prepare('SELECT * FROM invoice WHERE id=1').get()!
 queueInvoiceCollaborationChange(row,{payee_type:'vendor',payee_name:'虚构收款人',payee_bank:'虚构银行',payee_account:'001234',pay_amount:70,summary:'自定摘要',notes:'登记备注',reimbursement_subject:'办公费'})
 const queued=state.db!.prepare('SELECT values_json FROM invoice_collaboration_outbox').get()!
 expect(JSON.parse(String(queued.values_json))).toMatchObject({payee_account:'001234',pay_amount:70,summary:'自定摘要',account_subject:'办公费'})
})
