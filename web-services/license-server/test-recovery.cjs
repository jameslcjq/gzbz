const assert=require('node:assert/strict'),{createRequire}=require('node:module'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{createHmac}=require('node:crypto'),{once}=require('node:events')
const deps=createRequire(path.resolve(process.argv[2],'package.json')),Database=deps('better-sqlite3'),express=deps('express')
const {registerFpglInvoiceSyncRoutes}=require('./src/fpgl-invoice-sync'),{createInvoiceWorkflow}=require('./src/invoice-workflow'),{createInvoiceAttachments}=require('./src/invoice-attachments')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'invoice-recovery-')),attachments=path.join(root,'attachments'),file=path.join(root,'old.sqlite'),db=new Database(file)
const options={defaultTenantId:'fixture-school',defaultTenantCode:'999991',defaultTenantName:'虚构学校',sessionSecret:'fixture-mini',desktopToken:'fixture-desktop',wechatAppId:'',wechatAppSecret:'',verifyOnCapture:false,attachmentDir:attachments,webBridgeSecret:''}
let restored,server
async function main(){
 const originalApp=express();originalApp.use(express.json());registerFpglInvoiceSyncRoutes(originalApp,db,options)
 assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='fpgl_invoice_workflow'").get().n,0)
 db.prepare("INSERT INTO fpgl_invoice_captures(id,tenant_id,created_by,source,status,total_amount,client_request_id,version,created_at,updated_at) VALUES('fixture','fixture-school','fixture-mini','fixture','pending',100,'fixture',1,'2026-11-13','2026-11-13')").run()
 db.prepare("INSERT INTO fpgl_unit_members VALUES('fixture-member','fixture-school','fixture-mini','member','active','2026-11-13','2026-11-13')").run()
 await db.backup(path.join(root,'before-migration.sqlite'))
 const workflow=createInvoiceWorkflow(db),actor={tenantId:'fixture-school',actorId:'fixture-finance',role:'finance'},files=createInvoiceAttachments(db,workflow,{attachmentDir:attachments})
 workflow.save(actor,'fixture',{requestId:'finance',baseVersion:1,operation:'finance-save',values:{total_amount:90}})
 workflow.save(actor,'fixture',{requestId:'offline-conflict',baseVersion:1,operation:'finance-save',values:{total_amount:80}})
 const uploaded=files.upload(actor,'fixture',{fields:{baseVersion:'2',requestId:'attachment'},files:[{fileName:'虚构.pdf',mimeType:'application/pdf',data:Buffer.from('%PDF-fixture')}]})
 server=originalApp.listen(0,'127.0.0.1');await once(server,'listening')
 const ack={request_id:'fixture-restore-ack',version:3,status:'imported',desktop_invoice_id:'fixture-stable-uid',desktop_result:{imported_by:'fixture'}}
 const sendAck=()=>fetch(`http://127.0.0.1:${server.address().port}/api/fpgl/desktop/invoice-captures/fixture/ack`,{method:'POST',headers:{Authorization:'Bearer fixture-desktop','Content-Type':'application/json'},body:JSON.stringify(ack)})
 const beforeRestore=await sendAck();assert.equal(beforeRestore.status,200);const originalReceipt=await beforeRestore.json();assert.equal(originalReceipt.version,4)
 await new Promise(r=>server.close(r));server=undefined
 const state={view:workflow.view(actor,'fixture'),history:workflow.history(actor,'fixture'),conflicts:workflow.conflicts(actor,'fixture')}
 await db.backup(path.join(root,'after-business.sqlite'))
 fs.cpSync(attachments,path.join(root,'restored-attachments'),{recursive:true})
 restored=new Database(path.join(root,'after-business.sqlite'))
 // Disable new entry points while preserving the already-created workflow state and lock guards.
 const app=express();app.use(express.json());registerFpglInvoiceSyncRoutes(app,restored,{...options,attachmentDir:path.join(root,'restored-attachments')})
 const recovered=createInvoiceWorkflow(restored),recoveredFiles=createInvoiceAttachments(restored,recovered,{attachmentDir:path.join(root,'restored-attachments')})
 assert.deepEqual({view:recovered.view(actor,'fixture'),history:recovered.history(actor,'fixture'),conflicts:recovered.conflicts(actor,'fixture')},state)
 assert.equal(recoveredFiles.read(actor,'fixture',uploaded.attachmentId).data.toString(),'%PDF-fixture')
 assert.throws(()=>restored.prepare("DELETE FROM fpgl_invoice_versions").run(),/immutable/)
 const old=new Database(path.join(root,'before-migration.sqlite'),{readonly:true});assert.equal(old.prepare("SELECT version FROM fpgl_invoice_captures WHERE id='fixture'").get().version,1);old.close()
 assert.equal(recovered.view(actor,'fixture').version,4,'旧备份不能作为含新业务的恢复点；恢复使用业务后完整备份')
 server=app.listen(0,'127.0.0.1');await once(server,'listening')
 const afterRestore=await sendAck();assert.equal(afterRestore.status,200);assert.deepEqual(await afterRestore.json(),originalReceipt)
 assert.equal(recovered.view(actor,'fixture').version,4,'重启恢复后原请求仍返回原回执，不新增版本')
 assert.equal(restored.prepare("SELECT count(*) n FROM fpgl_sync_events WHERE event_type='desktop_ack_receipt'").get().n,1)
 // R-INVOICE-20261114-LEGACY: restore/restart with the web bridge disabled must keep the old-client guard.
 const pullUrl=`http://127.0.0.1:${server.address().port}/api/fpgl/desktop/invoice-captures/pull?status=imported`
 const beforePull=JSON.stringify([recovered.view(actor,'fixture'),recovered.history(actor,'fixture'),restored.prepare('SELECT * FROM fpgl_sync_events ORDER BY id').all()])
 const oldPull=await fetch(pullUrl,{headers:{Authorization:'Bearer fixture-desktop'}})
 assert.equal(oldPull.status,409);const refused=await oldPull.json();assert.match(refused.error,/升级/);assert.equal(refused.items,undefined)
 const newPull=await fetch(pullUrl+'&workflow=1',{headers:{Authorization:'Bearer fixture-desktop'}})
 assert.equal(newPull.status,200);const result=await newPull.json()
 assert.equal(result.items[0].total_amount,100);assert.equal(result.items[0].workflow.finance.total_amount,90)
 assert.equal(JSON.stringify([recovered.view(actor,'fixture'),recovered.history(actor,'fixture'),restored.prepare('SELECT * FROM fpgl_sync_events ORDER BY id').all()]),beforePull)
 const payload=Buffer.from(JSON.stringify({kind:'mp',sub:'fixture-mini',exp:Math.floor(Date.now()/1000)+30})).toString('base64url'),token=payload+'.'+createHmac('sha256',options.sessionSecret).update(payload).digest('base64url')
 const form=new FormData();form.set('tenant_id','fixture-school');form.set('file',new Blob(['fixture']),'fixture.txt')
 const response=await fetch(`http://127.0.0.1:${server.address().port}/api/fpgl/mp/invoice-captures/fixture/attachments`,{method:'POST',headers:{Authorization:'Bearer '+token},body:form})
 assert.equal(response.status,409,'关闭新入口后旧入口仍不能绕过锁定')
 console.log(JSON.stringify({passed:true,fixtureDirectory:root,checks:['old schema preserved','migration and new data','SQLite backup restore','attachment restore','versions and conflicts exact','entry disable retains locks','durable acknowledgement replay after restore']}))
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(server)await new Promise(r=>server.close(r));restored?.close();db.close()})
