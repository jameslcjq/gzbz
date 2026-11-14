const assert=require('node:assert/strict'),path=require('node:path'),{createRequire}=require('node:module'),{mkdtempSync}=require('node:fs'),{tmpdir}=require('node:os'),{spawn}=require('node:child_process'),net=require('node:net'),{once}=require('node:events')
const deps=createRequire(path.resolve(process.argv[2],'package.json')),express=deps('express'),Database=deps('better-sqlite3')
const {registerFpglInvoiceSyncRoutes}=require('./license-server/src/fpgl-invoice-sync')
const root=mkdtempSync(path.join(tmpdir(),'invoice-e2e-')),secret='fixture-school-bridge-secret-32-characters'
const db=new Database(path.join(root,'invoice.sqlite')),app=express();app.use(express.json({limit:'64kb'}))
registerFpglInvoiceSyncRoutes(app,db,{webBridgeSecret:secret,sessionSecret:'fixture-session',desktopToken:'fixture-desktop',defaultTenantId:'fixture-school-a',defaultTenantName:'虚构学校A',defaultTenantCode:'999991',wechatAppId:'',wechatAppSecret:'',verifyOnCapture:false,attachmentDir:path.join(root,'attachments')})
db.prepare(`INSERT INTO fpgl_invoice_captures(id,tenant_id,created_by,source,status,invoice_no,total_amount,client_request_id,version,created_at,updated_at) VALUES('fixture-invoice','fixture-school-a','fixture-registrar','fixture','pending','99999100000000000001',100,'fixture-request',1,'2026-11-13','2026-11-13')`).run()
const cloud=app.listen(0,'127.0.0.1');let child
async function main(){
 await once(cloud,'listening')
 const port=await new Promise(resolve=>{const socket=net.createServer();socket.listen(0,'127.0.0.1',()=>{const p=socket.address().port;socket.close(()=>resolve(p))})})
 const base=`http://127.0.0.1:${port}`
 child=spawn(process.execPath,[path.resolve(__dirname,'../travel-web/server.js')],{env:{...process.env,TRAVEL_WEB_HOST:'127.0.0.1',TRAVEL_WEB_PORT:String(port),TRAVEL_WEB_DB:path.join(root,'travel.sqlite'),TRAVEL_HR_DB:path.join(root,'hr.sqlite'),TRAVEL_WEB_ADMIN_PASSWORD:'fixture-admin-password',TRAVEL_WEB_SESSION_SECRET:'fixture-session',TRAVEL_AUTH_CENTER_URL:'',AUTH_CENTER_URL:'',TRAVEL_WEB_PUBLIC_BASE_URL:'',TRAVEL_SYNC_TOKEN:'',TRAVEL_INVOICE_SERVER_URL:`http://127.0.0.1:${cloud.address().port}`,TRAVEL_INVOICE_BRIDGE_SECRET:secret},stdio:['ignore','pipe','pipe']})
 let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b)
 async function request(route,{body,cookie='',status=200,headers={}}={}){
  const multipart=body instanceof FormData
  const r=await fetch(base+route,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:base,...(!multipart?{'Content-Type':'application/json'}:{}),'X-HR-Request':'1','X-Invoice-Request':'1',...headers},...(body?{body:multipart?body:JSON.stringify(body)}:{})})
  const result=await r.json();assert.equal(r.status,status,JSON.stringify(result));return {...result,cookie:r.headers.get('set-cookie')?.split(';')[0]}
 }
 for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error(logs);try{await fetch(base+'/api/health');break}catch{await new Promise(r=>setTimeout(r,100))}}
 const login=async(username,password)=>(await request('/api/auth/login',{body:{username,password}})).cookie
 const admin=await login('admin','fixture-admin-password')
 const a=(await request('/api/schools',{cookie:admin,body:{school_code:'999991',school_name:'虚构学校A'}})).data
 const b=(await request('/api/schools',{cookie:admin,body:{school_code:'999992',school_name:'虚构学校B'}})).data
 const initial=await login('999991cw','admin123')
 await request('/api/invoices/context',{cookie:initial,status:403})
 await request('/api/auth/change-password',{cookie:initial,body:{current_password:'admin123',new_password:'fixture-finance-12345'}})
 const finance=await login('999991cw','fixture-finance-12345')
 const context=(await request('/api/invoices/context',{cookie:finance})).data
 assert.deepEqual(context.schools.map(s=>s.id),[a.id]);assert.equal(context.configured,true)
 const directoryRoute=`/api/invoices/payee-management?school_id=${a.id}`
 const directoryInput={requestId:'fixture-bank-create',source_uid:'fixture-bank',baseVersion:0,operation:'create',reason:'虚构创建',values:{payee_name:'虚构收款人',payee_bank:'虚构银行',payee_account:'000111'}}
 await request(directoryRoute,{cookie:finance,body:directoryInput,headers:{Origin:'https://untrusted.invalid'},status:403})
 assert.equal((await request(directoryRoute,{cookie:finance,body:directoryInput})).data.applied,true)
 assert.equal((await request(directoryRoute,{cookie:finance})).data.items.length,1)
 await request(`/api/invoices/payee-management?school_id=${b.id}`,{cookie:finance,status:403})
 assert.equal((await request(directoryRoute,{cookie:finance,body:{requestId:'fixture-bank-disable',source_uid:'fixture-bank',baseVersion:1,operation:'disable',reason:'虚构停用'}})).data.row.state,'disabled')
 assert.equal((await request(`/api/invoices/payee-history?school_id=${a.id}&q=fixture-bank`,{cookie:finance})).data.versions.length,2)
 const route=`/api/invoices/records?school_id=${a.id}`
 assert.equal((await request(route,{cookie:finance})).data.total,1)
 await request(`/api/invoices/records?school_id=${b.id}`,{cookie:finance,status:403})
 const endpoint=`/api/invoices/records/fixture-invoice/workflow?school_id=${a.id}`
 const body={requestId:'fixture-finance-save',operation:'finance-save',baseVersion:1,values:{total_amount:90}}
 await request(endpoint,{cookie:finance,body,headers:{Origin:'https://untrusted.invalid'},status:403})
 assert.equal((await request(endpoint,{cookie:finance,body})).data.version,2)
 assert.equal((await request(endpoint,{cookie:finance,body})).data.repeated,true)
 const read=(await request(`/api/invoices/records/fixture-invoice?school_id=${a.id}`,{cookie:finance})).data
 assert.equal(read.registration.total_amount,100);assert.equal(read.finance.total_amount,90)
 const desktopPull=await fetch(`http://127.0.0.1:${cloud.address().port}/api/fpgl/desktop/invoice-captures/pull?workflow=1`,{headers:{Authorization:'Bearer fixture-desktop'}})
 assert.equal(desktopPull.status,200)
 const received=(await desktopPull.json()).items.find(row=>row.id==='fixture-invoice')
 assert.equal(received.total_amount,100);assert.equal(received.workflow.finance.total_amount,90);assert.equal(received.workflow.captureVersion,2)
 assert.equal(db.prepare('SELECT version FROM fpgl_invoice_captures WHERE id=?').get('fixture-invoice').version,2,'接收不改变版本或锁定')

 const transfer={originalActor:'fixture-inner-finance',originNode:'fixture-inner',senderActor:'fixture-outer-finance',senderNode:'fixture-outer'}
 const offline={requestId:'fixture-offline-change',baseVersion:2,operation:'finance-save',values:{remark:'内网修改'},transfer}
 async function desktopSave(body){const response=await fetch(`http://127.0.0.1:${cloud.address().port}/api/fpgl/desktop/invoice-captures/fixture-invoice/workflow`,{method:'POST',headers:{Authorization:'Bearer fixture-desktop','Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(response.status,200);return response.json()}
 assert.equal((await desktopSave(offline)).version,3)
 assert.equal((await desktopSave({...offline,transfer:{...transfer,senderNode:'fixture-another-outer'}})).repeated,true,'换传输机器重试不改变原请求身份')
 assert.equal((await desktopSave({...offline,requestId:'fixture-late-offline',values:{remark:'迟到修改'}})).applied,false)
 const version=db.prepare('SELECT original_actor,transferred_by FROM fpgl_invoice_versions WHERE request_id=?').get(offline.requestId)
 assert.ok(version.original_actor.includes('fixture-inner-finance'));assert.ok(version.transferred_by.includes('fixture-outer-finance'))
 const registration={requestId:'fixture-new-web-invoice',values:{payee_type:'vendor',payee_name:'虚构供应商',pay_amount:50,summary:'虚构采购',account_subject:'办公费',issue_date:'2026-11-01',invoice_no:'99999100000000000002',total_amount:50,buyer_name:'虚构学校A'}}
 const created=(await request(route,{cookie:finance,body:registration,status:201})).data
 assert.equal(created.source,'web');assert.equal(created.total_amount,50)
 assert.equal((await request(route,{cookie:finance,body:registration})).data.id,created.id)
 assert.equal((await request(route,{cookie:finance})).data.total,2)
 const attachmentRoute=`/api/invoices/records/${created.id}/attachments?school_id=${a.id}`
 const upload=()=>{const form=new FormData();form.set('baseVersion','1');form.set('requestId','fixture-attachment');form.set('file',new Blob(['%PDF-1.4\nfixture-only'],{type:'application/pdf'}),'虚构发票.pdf');return form}
 const attachment=(await request(attachmentRoute,{cookie:finance,body:upload(),status:201})).data
 assert.equal((await request(attachmentRoute,{cookie:finance,body:upload(),status:201})).data.repeated,true)
 const files=(await request(attachmentRoute,{cookie:finance})).data
 assert.equal(files.length,1);assert.equal(files[0].id,attachment.attachmentId)
 const downloaded=await fetch(base+`/api/invoices/records/${created.id}/attachments/${attachment.attachmentId}?school_id=${a.id}`,{headers:{Cookie:finance}})
 assert.equal(downloaded.status,200);assert.equal(await downloaded.text(),'%PDF-1.4\nfixture-only');assert.equal(downloaded.headers.get('cache-control'),'no-store')
 await request(`/api/invoices/records/${created.id}/attachments/${attachment.attachmentId}?school_id=${b.id}`,{cookie:finance,status:403})
 const authDb=new Database(path.join(root,'travel.sqlite'))
 const hrInitial=await login('999991rs','admin123')
 await request('/api/auth/change-password',{cookie:hrInitial,body:{current_password:'admin123',new_password:'fixture-registrar-12345'}})
 const registrar=await login('999991rs','fixture-registrar-12345')
 assert.equal((await request('/api/invoices/context',{cookie:registrar})).data.schools.length,0)
 const registrarId=authDb.prepare('SELECT id FROM users WHERE username=?').get('999991rs').id
 const accountsRoute=`/api/invoices/accounts?school_id=${a.id}`
 await request(accountsRoute,{cookie:finance,status:403})
 await request(accountsRoute,{cookie:admin,body:{action:'assign',user_id:registrarId},headers:{Origin:'https://untrusted.invalid'},status:403})
 await request(accountsRoute,{cookie:admin,body:{action:'assign',user_id:registrarId}})
 await request(directoryRoute,{cookie:registrar,status:403})
 await request(directoryRoute,{cookie:registrar,body:{requestId:'deny-bank',source_uid:'fixture-bank',baseVersion:2,operation:'restore',reason:'不应恢复'},status:403})
 const newAccount=(await request(accountsRoute,{cookie:admin,body:{action:'create',username:'fixture-registrar-person',display_name:'虚构登记员'}})).data
 await request(accountsRoute,{cookie:admin,body:{action:'create',username:'fixture-registrar-person',display_name:'重复'},status:409})
 const personalInitial=await login('fixture-registrar-person','admin123')
 await request('/api/invoices/context',{cookie:personalInitial,status:403})
 await request('/api/auth/change-password',{cookie:personalInitial,body:{current_password:'admin123',new_password:'fixture-personal-12345'}})
 const personal=await login('fixture-registrar-person','fixture-personal-12345')
 assert.equal((await request('/api/invoices/context',{cookie:personal})).data.schools[0].role,'registrar')
 await request(accountsRoute,{cookie:personal,status:403})
 await request(accountsRoute,{cookie:admin,body:{action:'disable',user_id:newAccount.user_id}})
 await request(route,{cookie:personal,status:403})
 await request(accountsRoute,{cookie:admin,body:{action:'enable',user_id:newAccount.user_id}})
 assert.equal((await request(route,{cookie:personal})).data.total,0)
 const otherId=authDb.prepare('SELECT id FROM users WHERE username=?').get('999992rs').id
 await request(accountsRoute,{cookie:admin,body:{action:'assign',user_id:otherId},status:403})
 const schoolAdminId=authDb.prepare('SELECT id FROM users WHERE username=?').get('999991admin').id
 await request(accountsRoute,{cookie:admin,body:{action:'assign',user_id:schoolAdminId},status:403})
 assert.equal((await request(accountsRoute,{cookie:admin})).data.items.length,2)
 assert.equal((await request('/api/invoices/context',{cookie:registrar})).data.schools[0].role,'registrar')
 assert.equal((await request(route,{cookie:registrar})).data.total,0)
 await request(`/api/invoices/records/${created.id}?school_id=${a.id}`,{cookie:registrar,status:403})
 await request(route,{cookie:registrar,body:{requestId:'other-person-duplicate',values:registration.values},status:409})
 await request(route,{cookie:registrar,body:registration,status:409})
 assert.equal(db.prepare('SELECT count(*) n FROM fpgl_invoice_captures').get().n,2,'越权重复登记不能新增或改写原记录')
 const own=(await request(route,{cookie:registrar,body:{requestId:'registrar-new',values:{payee_type:'vendor',payee_name:'虚构另一供应商',pay_amount:70,summary:'虚构采购',account_subject:'办公费',issue_date:'2026-11-01',invoice_no:'99999100000000000003',total_amount:70}},status:201})).data
 const ownRoute=`/api/invoices/records/${own.id}/workflow?school_id=${a.id}`
 assert.equal((await request(route,{cookie:registrar})).data.total,1)
 await request(ownRoute,{cookie:registrar,body:{requestId:'registrar-forbidden',baseVersion:1,operation:'finance-finalize',values:{total_amount:70}},status:403})
 await request(ownRoute,{cookie:registrar,body:{requestId:'registrar-edit',baseVersion:1,operation:'registration-save',values:{remark:'本人补充'}}})
 await request(ownRoute,{cookie:finance,body:{requestId:'finance-lock-registrar',baseVersion:2,operation:'finance-save',values:{total_amount:65}}})
 await request(ownRoute,{cookie:registrar,body:{requestId:'registrar-locked',baseVersion:3,operation:'registration-save',values:{remark:'不应写入'}},status:409})
 const ownLatest=(await request(`/api/invoices/records/${own.id}?school_id=${a.id}`,{cookie:finance})).data
 const createdLatest=(await request(`/api/invoices/records/${created.id}?school_id=${a.id}`,{cookie:finance})).data
 const excel={schoolCode:'999991',rows:[{id:created.id,requestId:'excel-first',baseVersion:createdLatest.version,values:{remark:'Excel修改'}},{id:own.id,requestId:'excel-second',baseVersion:ownLatest.version,values:{remark:'Excel修改'}}]}
 const excelPreview=`/api/invoices/records/excel-preview?school_id=${a.id}`,excelApply=`/api/invoices/records/excel-apply?school_id=${a.id}`
 assert.equal((await request(excelPreview,{cookie:finance,body:excel})).data.canApply,true)
 assert.equal((await request(excelPreview,{cookie:registrar,body:{...excel,rows:[excel.rows[1]]}})).data.canApply,false,'登记锁定不能通过Excel绕过')
 await request(excelApply,{cookie:registrar,body:{...excel,rows:[excel.rows[1]]},status:409})
 await request(excelApply,{cookie:finance,body:{...excel,rows:[excel.rows[0],{...excel.rows[1],baseVersion:1}]},status:409})
 assert.equal(db.prepare('SELECT version FROM fpgl_invoice_captures WHERE id=?').get(created.id).version,createdLatest.version,'第二行失败时第一行回滚')
 assert.equal((await request(excelApply,{cookie:finance,body:excel})).data.rows.length,2)
 assert.ok((await request(excelApply,{cookie:finance,body:excel})).data.rows.every(row=>row.repeated),'Excel确认失败重试使用原请求编号')
 await request(excelPreview,{cookie:finance,body:{...excel,schoolCode:'999992'},status:400})
 const reportBody={requestId:'fixture-report-state',baseVersion:3,operation:'report-status',values:{state:'partial',totalCents:9000,usedCents:4500,remainingCents:4500,batches:[{batchNo:'fixture-batch',date:'2026-11-13',cents:4500,cancelled:false}]},transfer}
 await request(endpoint,{cookie:finance,body:reportBody,status:403})
 assert.equal((await desktopSave(reportBody)).version,4)
 let webReport=(await request(`/api/invoices/records/fixture-invoice?school_id=${a.id}`,{cookie:finance})).data
 assert.equal(JSON.parse(webReport.registration.desktop_result).reimbursement.state,'partial');assert.equal(webReport.finance.total_amount,90)
 const importAck=await fetch(`http://127.0.0.1:${cloud.address().port}/api/fpgl/desktop/invoice-captures/fixture-invoice/ack`,{method:'POST',headers:{Authorization:'Bearer fixture-desktop','Content-Type':'application/json'},body:JSON.stringify({version:4,status:'imported',desktop_invoice_id:'fixture-id',desktop_result:{imported_by:'fixture'}})})
 assert.equal(importAck.status,200)
 webReport=(await request(`/api/invoices/records/fixture-invoice?school_id=${a.id}`,{cookie:finance})).data
 assert.equal(JSON.parse(webReport.registration.desktop_result).reimbursement.usedCents,4500,'接收入库回执不能抹去报账进度')
 const retryPreview=await fetch(`http://127.0.0.1:${cloud.address().port}/api/fpgl/desktop/invoice-captures/fixture-invoice/workflow`,{headers:{Authorization:'Bearer fixture-desktop'}})
 assert.equal(retryPreview.status,200);const retryView=await retryPreview.json();assert.equal(retryView.version,5);assert.equal(retryView.finance.total_amount,90);assert.ok(Array.isArray(retryView.conflicts))
 const deniedPreview=await fetch(`http://127.0.0.1:${cloud.address().port}/api/fpgl/desktop/invoice-captures/fixture-invoice/workflow`);assert.equal(deniedPreview.status,401)
 assert.equal(db.prepare("SELECT version FROM fpgl_invoice_captures WHERE id='fixture-invoice'").get().version,5,'桌面核对读取不锁定或增加版本')
 const ackRequest={request_id:'fixture-durable-ack',version:5,status:'imported',desktop_invoice_id:'fixture-stable-invoice-uid',desktop_result:{imported_by:'fixture',payee_type:'vendor',payee_name:'虚构收款人'}}
 const acknowledge=body=>fetch(`http://127.0.0.1:${cloud.address().port}/api/fpgl/desktop/invoice-captures/fixture-invoice/ack`,{method:'POST',headers:{Authorization:'Bearer fixture-desktop','Content-Type':'application/json'},body:JSON.stringify(body)})
 const firstAck=await acknowledge(ackRequest);assert.equal(firstAck.status,200);const savedAck=await firstAck.json();assert.equal(savedAck.version,6)
 const repeatAck=await acknowledge(ackRequest);assert.equal(repeatAck.status,200);assert.deepEqual(await repeatAck.json(),savedAck)
 assert.equal(db.prepare("SELECT version FROM fpgl_invoice_captures WHERE id='fixture-invoice'").get().version,6)
 assert.equal((await acknowledge({...ackRequest,desktop_invoice_id:'changed'})).status,409)
 assert.equal(db.prepare("SELECT count(*) n FROM fpgl_sync_events WHERE event_type='desktop_ack_receipt'").get().n,1)
 assert.equal(JSON.parse(db.prepare("SELECT desktop_result FROM fpgl_invoice_captures WHERE id='fixture-invoice'").get().desktop_result).reimbursement.usedCents,4500)
 db.exec("CREATE TRIGGER fixture_ack_receipt_failure BEFORE INSERT ON fpgl_sync_events WHEN NEW.event_type='desktop_ack_receipt' BEGIN SELECT RAISE(ABORT,'fixture-receipt-failed');END")
 assert.equal((await acknowledge({...ackRequest,request_id:'fixture-failed-ack',version:6})).status,500)
 assert.equal(db.prepare("SELECT version FROM fpgl_invoice_captures WHERE id='fixture-invoice'").get().version,6,'回执留存失败须回滚整个入库确认')
 db.exec('DROP TRIGGER fixture_ack_receipt_failure')
 assert.equal((await desktopSave({requestId:'fixture-after-ack',baseVersion:6,operation:'finance-save',values:{remark:'回执之后的新修改'},transfer})).version,7)
 assert.equal((await (await acknowledge(ackRequest)).json()).version,6,'后续修改不能改变已经保存的原回执')
 assert.equal(db.prepare("SELECT version FROM fpgl_invoice_captures WHERE id='fixture-invoice'").get().version,7)
 const financialId=authDb.prepare('SELECT id FROM users WHERE username=?').get('999991cw').id
 await request(`/api/hr/accounts?school_id=${a.id}`,{cookie:admin,body:{user_id:financialId,role:'hr_finance'}})
 assert.equal((await request('/api/invoices/context',{cookie:finance})).data.schools[0].role,'finance')
 await request(`/api/hr/accounts?school_id=${a.id}`,{cookie:admin,body:{user_id:financialId,role:'hr'}})
 await request(route,{cookie:finance,status:403})
 await request(`/api/hr/accounts?school_id=${a.id}`,{cookie:admin,body:{user_id:financialId,role:'hr_finance'}})
 assert.equal((await request(route,{cookie:finance})).success,true)
 authDb.prepare('UPDATE users SET disabled=1 WHERE username=?').run('999991cw');authDb.close()
 await request(route,{cookie:finance,status:401})
 console.log(JSON.stringify({passed:true,fixtureDirectory:root,checks:['school default finance account','forced password change','signed server bridge','school isolation','CSRF','finance version save','idempotency','original preserved','disabled account immediately rejected']}))
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(child&&child.exitCode===null){child.kill();await once(child,'exit')}await new Promise(resolve=>cloud.close(resolve));db.close()})
