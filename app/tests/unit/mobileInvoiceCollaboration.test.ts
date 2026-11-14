import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {beforeEach,afterEach,it,expect,vi} from 'vitest'
import {invoiceCollaborationFixture} from '../fixtures/invoiceCollaboration'
const state=vi.hoisted(()=>({db:undefined as DatabaseSync|undefined,inserted:[] as Record<string,unknown>[],acks:[] as Record<string,unknown>[]}))
vi.mock('../../src/main/reimbursement/db/client',()=>({getDb:()=>state.db,runInTransaction:(fn:()=>unknown)=>{state.db!.exec('BEGIN');try{const r=fn();state.db!.exec('COMMIT');return r}catch(e){state.db!.exec('ROLLBACK');throw e}}}))
vi.mock('../../src/main/reimbursement/repositories',()=>({repos:{invoice:{insert:(row:Record<string,unknown>)=>{state.inserted.push(row);return state.db!.prepare('INSERT INTO invoice(invoice_no,invoice_code,total_amount) VALUES(?,?,?)').run(String(row.invoice_no),String(row.invoice_code),Number(row.total_amount)).lastInsertRowid}}}}))
vi.mock('../../src/main/reimbursement/services/settingsService',()=>({getSetting:(key:string)=>({'mobile.sync.tenantId':'fixture-school','mobile.sync.captureServerUrl':'https://fixture.invalid','mobile.sync.desktopToken':'fixture-token'}[key]||'')}))
vi.mock('../../src/main/core/auth/authService',()=>({getCurrentAuthSession:()=>({authenticated:true,username:'fixture-finance'})}))
vi.mock('electron',()=>({safeStorage:{isEncryptionAvailable:()=>false}}))
vi.mock('../../src/main/reimbursement/paths',()=>({getInvoiceArchiveDir:()=>{throw Error('不应写真实附件')}}))
import {pullMobileCaptures,manageInvoiceCollaboration,pushPayeeDirectory} from '../../src/main/reimbursement/services/mobileInvoiceSyncService'
beforeEach(()=>{
 state.db=new DatabaseSync(':memory:');Object.assign(state.db,{transaction:(fn:()=>unknown)=>()=>{state.db!.exec('BEGIN');try{const r=fn();state.db!.exec('COMMIT');return r}catch(e){state.db!.exec('ROLLBACK');throw e}}});state.db.exec('CREATE TABLE sync_conflicts(table_name TEXT,sync_uid TEXT,status TEXT)');state.inserted=[];state.acks=[]
 state.db.exec(`CREATE TABLE invoice(id INTEGER PRIMARY KEY,invoice_no TEXT,invoice_code TEXT,total_amount REAL,sync_uid TEXT DEFAULT 'fixture-invoice-uid');CREATE TABLE account_subject(name TEXT,dept_eco_class TEXT,default_summary TEXT,sort_order INTEGER,is_common INTEGER);CREATE TABLE bank_account(id INTEGER PRIMARY KEY,sync_uid TEXT UNIQUE,payee_name TEXT,payee_bank TEXT,payee_account TEXT UNIQUE,created_at TEXT,source TEXT)` )
 for(const name of ['023_mobile_invoice_sync.sql','024_mobile_invoice_attachments.sql','025_mobile_capture_reimburser.sql','031_mobile_capture_account_subject.sql','037_invoice_collaboration_outbox.sql','038_invoice_registration_fields.sql','039_payee_directory_lifecycle.sql'])state.db.exec(readFileSync(new URL('../../src/main/reimbursement/db/migrations/'+name,import.meta.url),'utf8'))
 state.db.exec("CREATE TABLE sync_nodes(node_id TEXT,role TEXT);INSERT INTO sync_nodes VALUES('fixture-node','self')")
 vi.stubGlobal('fetch',vi.fn(async(input:URL,options?:RequestInit)=>{
  if(input.pathname.endsWith('/payee-directory'))return Response.json({count:0,items:[]});
  if(input.pathname.endsWith('/pull')){expect(input.searchParams.get('workflow')).toBe('1');return Response.json({items:[invoiceCollaborationFixture()]})}
  if(input.pathname.endsWith('/ack')){state.acks.push(JSON.parse(String(options?.body)));return Response.json({id:'fixture-capture',version:3})}
  return Response.json({count:0})
 }))
})
afterEach(()=>{state.db!.close();vi.unstubAllGlobals()})
it('R-PAYEE-20261114 账号库双向合并，同名不同账号保留，重复回执不重复插入',async()=>{
 const db=state.db!
 db.prepare('INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account) VALUES(?,?,?,?)').run('local-1','虚构收款人','虚构银行','00123')
 const rows=[{source_uid:'cloud-1',payee_name:'虚构收款人',payee_bank:'虚构银行',payee_account:'00123',conflict:0,state:'active',version:1,updated_at:'2026-11-14',merged_into:null},{source_uid:'cloud-2',payee_name:'虚构收款人',payee_bank:'另一虚构银行',payee_account:'00456',conflict:0,state:'active',version:1,updated_at:'2026-11-14',merged_into:null}]
 vi.mocked(fetch).mockImplementation(async(_input,options)=>{
  const body=JSON.parse(String(options?.body));if(body.items.length){expect(body.items[0].source_uid).toBe('local-1');expect(body.items[0].id).toBeUndefined()}
  return Response.json({count:body.items.length,items:rows})
 })
 expect(await pushPayeeDirectory()).toMatchObject({received:1,conflicts:[]})
 expect(await pushPayeeDirectory()).toMatchObject({received:0,conflicts:[]})
 expect(db.prepare('SELECT COUNT(*) n FROM bank_account').get()!.n).toBe(2)
 expect(db.prepare('SELECT sync_uid,source FROM bank_account WHERE payee_account=?').get('00456')).toMatchObject({sync_uid:'cloud-2',source:'cloud'})
})
it('R-PAYEE-20261114 同账号资料冲突或稳定标识碰撞不覆盖本地',async()=>{
 const db=state.db!
 db.prepare('INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account) VALUES(?,?,?,?)').run('local-1','虚构原收款人','原银行','00123')
 vi.mocked(fetch).mockResolvedValue(Response.json({items:[
  {source_uid:'cloud-1',payee_name:'虚构新收款人',payee_bank:'新银行',payee_account:'00123',conflict:1,state:'active',version:1,updated_at:'2026-11-14',merged_into:null},
  {source_uid:'local-1',payee_name:'标识碰撞',payee_bank:'银行',payee_account:'00999',conflict:0,state:'active',version:1,updated_at:'2026-11-14',merged_into:null}
 ]}))
 expect(await pushPayeeDirectory()).toMatchObject({received:0,conflicts:['虚构新收款人','标识碰撞']})
 expect(db.prepare('SELECT payee_name,payee_bank FROM bank_account').get()).toMatchObject({payee_name:'虚构原收款人',payee_bank:'原银行'})
})
it('R-PAYEE-20261114 先验证整个回包，畸形记录不造成半批入库',async()=>{
 vi.mocked(fetch).mockResolvedValue(Response.json({items:[{source_uid:'cloud-1',payee_name:'虚构收款人',payee_bank:'银行',payee_account:'00123',conflict:0,state:'active',version:1,updated_at:'2026-11-14',merged_into:null},{source_uid:'bad',payee_name:'错误',payee_bank:'银行',payee_account:123,conflict:0,state:'active',version:1,updated_at:'2026-11-14',merged_into:null}]}))
 await expect(pushPayeeDirectory()).rejects.toThrow('文本银行账号')
 expect(state.db!.prepare('SELECT COUNT(*) n FROM bank_account').get()!.n).toBe(0)
})
it('真实接收服务按财务金额首次入库，原件与回执分存',async()=>{
 const result=await pullMobileCaptures();expect(result.imported).toBe(1);expect(state.inserted[0].total_amount).toBe(80)
 const row=state.db!.prepare('SELECT * FROM mobile_invoice_captures').get()!;expect(row.total_amount).toBe(80);expect(JSON.parse(String(row.raw_json)).total_amount).toBe(100)
 expect(state.acks[0]).toMatchObject({version:2,status:'imported'});expect(state.inserted[0].status).toBe('待报销')
 await pullMobileCaptures();expect(state.inserted.length).toBe(1)
})
it('已有本地发票保持原金额，接收不自动覆盖',async()=>{
 state.db!.prepare('INSERT INTO invoice(invoice_no,invoice_code,total_amount) VALUES(?,?,?)').run(invoiceCollaborationFixture().invoice_no,'',70)
 await pullMobileCaptures();expect(state.inserted.length).toBe(0);expect(state.db!.prepare('SELECT total_amount FROM invoice').get()!.total_amount).toBe(70)
})

it('真实服务预览及重发按当前学校读取，云端变化拒绝旧预览',async()=>{
 const db=state.db!;Object.assign(db,{transaction:(fn:()=>unknown)=>()=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}})
 db.prepare('INSERT INTO invoice_collaboration_outbox(id,tenant_id,capture_id,invoice_sync_uid,base_version,operation,values_json,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('fixture-request','fixture-school','fixture-capture','fixture-invoice',2,'finance-save','{"remark":"待核对修改"}','fixture-inner-user','fixture-inner-node','2026-11-13')
 const cloud={registration:{id:'fixture-capture',tenant_id:'fixture-school'},version:5,finance:{remark:'当前财务值'},stage:'finance_processing',conflicts:[]}
 vi.mocked(fetch).mockImplementation(async(input:any)=>{expect(input.pathname).toBe('/api/fpgl/desktop/invoice-captures/fixture-capture/workflow');return Response.json(cloud)})
 const preview:any=await manageInvoiceCollaboration({action:'preview',id:'fixture-request'})
 expect(preview.values.remark).toBe('待核对修改');expect(db.prepare('SELECT COUNT(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(1)
 cloud.version=6;await expect(manageInvoiceCollaboration({action:'rebase',id:'fixture-request',fingerprint:preview.fingerprint})).rejects.toThrow('已变化')
 const fresh:any=await manageInvoiceCollaboration({action:'preview',id:'fixture-request'})
 const receipt:any=await manageInvoiceCollaboration({action:'rebase',id:'fixture-request',fingerprint:fresh.fingerprint})
 expect(receipt.requestId).not.toBe('fixture-request');expect(db.prepare('SELECT COUNT(*) n FROM invoice_collaboration_outbox').get()!.n).toBe(2)
 const calls=vi.mocked(fetch).mock.calls.length
 await expect(manageInvoiceCollaboration({action:'preview',id:'other-school-request'})).rejects.toThrow('当前学校')
 expect(vi.mocked(fetch).mock.calls.length).toBe(calls)
})

it('云端入库响应丢失后按持久请求重试，不重复入库且不降低较新版本',async()=>{
 let delivered=false;const requests:any[]=[]
 vi.mocked(fetch).mockImplementation(async(input:any,options?:RequestInit)=>{
   if(input.pathname.endsWith('/payee-directory'))return Response.json({count:0,items:[]});
  if(input.pathname.endsWith('/pull'))return Response.json({items:delivered?[]:[invoiceCollaborationFixture()]})
   if(input.pathname.endsWith('/ack')){
     requests.push(JSON.parse(String(options?.body)))
     if(!delivered){delivered=true;throw Error('fixture-response-lost')}
     return Response.json({id:'fixture-capture',version:3})
   }
   return Response.json({count:0})
 })
 const first=await pullMobileCaptures();expect(first.ackWarnings).toBe(1);expect(state.inserted).toHaveLength(1)
 expect(state.db!.prepare('SELECT sync_state FROM mobile_invoice_captures').get()!.sync_state).toBe('ack_failed')
 const pending=state.db!.prepare('SELECT * FROM invoice_collaboration_outbox').get()!;expect(pending.operation).toBe('import-ack');expect(pending.receipt_json).toBe(null)
 const raw=JSON.parse(String(state.db!.prepare('SELECT raw_json FROM mobile_invoice_captures').get()!.raw_json));raw.version=6
 state.db!.prepare('UPDATE mobile_invoice_captures SET version=6,raw_json=?').run(JSON.stringify(raw))
 const retried=await pullMobileCaptures();expect(retried.collaboration.sent).toBe(1)
 expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);expect(requests[0].desktop_invoice_id).toBe('fixture-invoice-uid');expect(requests[0].request_id).toBe(pending.id)
 expect(state.inserted).toHaveLength(1)
 expect(state.db!.prepare('SELECT version,sync_state FROM mobile_invoice_captures').get()).toMatchObject({version:6,sync_state:'imported'})
 expect(JSON.parse(String(state.db!.prepare('SELECT receipt_json FROM invoice_collaboration_outbox').get()!.receipt_json))).toEqual({applied:true,version:3})
 await pullMobileCaptures();expect(requests).toHaveLength(2)
})
it('旧ack_failed没有待发送记录时补齐持久回执，不重新插入发票',async()=>{
 await pullMobileCaptures()
 state.db!.exec("DELETE FROM invoice_collaboration_outbox;UPDATE mobile_invoice_captures SET sync_state='ack_failed'")
 vi.mocked(fetch).mockImplementation(async(input:any,options?:RequestInit)=>{
   if(input.pathname.endsWith('/payee-directory'))return Response.json({count:0,items:[]});
  if(input.pathname.endsWith('/pull'))return Response.json({items:[]})
   if(input.pathname.endsWith('/ack')){state.acks.push(JSON.parse(String(options?.body)));return Response.json({id:'fixture-capture',version:4})}
   return Response.json({count:0})
 })
 const result=await pullMobileCaptures();expect(result.collaboration.sent).toBe(1);expect(state.inserted).toHaveLength(1)
 expect(state.db!.prepare('SELECT sync_state FROM mobile_invoice_captures').get()!.sync_state).toBe('imported')
 expect(state.db!.prepare('SELECT invoice_sync_uid FROM invoice_collaboration_outbox').get()!.invoice_sync_uid).toBe('fixture-invoice-uid')
})

it.each(['missing-invoice','missing-sync-uid'])('旧回执无法关联时明确提示且不伪造重试：%s',async(mode)=>{
 await pullMobileCaptures();const count=state.acks.length
 state.db!.exec("DELETE FROM invoice_collaboration_outbox;UPDATE mobile_invoice_captures SET sync_state='ack_failed'")
 state.db!.exec(mode==='missing-invoice'?'DELETE FROM invoice':'UPDATE invoice SET sync_uid=NULL')
 const result=await pullMobileCaptures();expect(result.collaboration.failures).toHaveLength(1)
 expect(result.collaboration.failures[0].message).toMatch(/找不到|缺少同步标识/)
 expect(state.acks).toHaveLength(count);expect(state.inserted).toHaveLength(1)
 expect(state.db!.prepare('SELECT sync_state FROM mobile_invoice_captures').get()!.sync_state).toBe('ack_failed')
})

it('R-INVOICE-REG-20261114: 新版收款和独立支付字段实际接收，原件、暂存及登记一致',async()=>{
 const extra={payee_type:'advance',payee_name:'虚构垫付人',reimburser_name:'虚构垫付人',payee_bank:'虚构银行',payee_account:'0012345678',pay_amount:60,summary:'手工填写的摘要',notes:'登记备注',issue_date:'2026-11-01',account_subject:'办公费'}
 vi.stubGlobal('fetch',vi.fn(async(input:URL,options?:RequestInit)=>{
  if(input.pathname.endsWith('/payee-directory'))return Response.json({count:0,items:[]});
  if(input.pathname.endsWith('/pull')){expect(input.searchParams.get('registration')).toBe('1');const item=invoiceCollaborationFixture();return Response.json({items:[{...item,...extra,workflow:{...item.workflow,finance:{...item.workflow.finance,...extra,total_amount:80}}}]})}
  if(input.pathname.endsWith('/ack')){state.acks.push(JSON.parse(String(options?.body)));return Response.json({version:3})}
  return Response.json({count:0})
 }))
 expect((await pullMobileCaptures()).imported).toBe(1)
 expect(state.inserted[0]).toMatchObject({payee_type:'advance',payee_name:'虚构垫付人',reimburser_name:'虚构垫付人',pay_amount:60,total_amount:80,payee_account:'0012345678',summary:'手工填写的摘要'})
 expect(String(state.inserted[0].notes)).toContain('登记备注')
 expect(state.db!.prepare('SELECT pay_amount,payee_account,summary FROM mobile_invoice_captures').get()).toMatchObject({pay_amount:60,payee_account:'0012345678',summary:'手工填写的摘要'})
})
