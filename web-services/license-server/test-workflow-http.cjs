const assert=require('node:assert/strict'),{createRequire}=require('node:module'),path=require('node:path'),{createHmac}=require('node:crypto'),{once}=require('node:events')
const dependencies=createRequire(path.resolve(process.argv[2],'package.json')),express=dependencies('express'),Database=dependencies('better-sqlite3')
const {registerFpglInvoiceSyncRoutes}=require('./src/fpgl-invoice-sync')
const legacyFixture=require('./tests/fixtures/legacy-client.json')
const secret='fixture-web-bridge-secret-32-characters-only'
const db=new Database(':memory:'),app=express();app.use(express.json({limit:'64kb'}))
registerFpglInvoiceSyncRoutes(app,db,{webBridgeSecret:secret,sessionSecret:'fixture-mini-session',desktopToken:'fixture-desktop',defaultTenantId:'fixture-school',defaultTenantName:'虚构学校',defaultTenantCode:'999991',wechatAppId:'',wechatAppSecret:'',verifyOnCapture:false,attachmentDir:'/tmp/fpgl-no-attachments'})
db.prepare(`INSERT INTO fpgl_invoice_captures(id,tenant_id,created_by,source,status,invoice_no,total_amount,client_request_id,version,created_at,updated_at) VALUES('fixture-invoice','fixture-school','web:1','fixture','pending','99999100000000000001',100,'fixture-request',1,'2026-11-13','2026-11-13')`).run()
const server=app.listen(0,'127.0.0.1')
const token=(extra={})=>{
 const body=Buffer.from(JSON.stringify({kind:'invoice-web',sub:'web:1',role:'finance',schoolCode:'999991',exp:Math.floor(Date.now()/1000)+30,...extra})).toString('base64url')
 return body+'.'+createHmac('sha256',secret).update(body).digest('base64url')
}
async function main(){
 await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}/api/fpgl/web`
 async function request(route,{body,bearer=token(),status=200}={}){
  const r=await fetch(base+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})})
  const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));return data
 }
 await request('/context',{bearer:'',status:401})
 await request('/context',{bearer:token({exp:1}),status:401})
 await request('/context',{bearer:token({schoolCode:'999992'}),status:403})
 await request('/context',{bearer:token({role:'unassigned'}),status:401})
 assert.equal((await request('/context',{bearer:token({role:'registrar'})})).role,'registrar')
 await request('/invoices/fixture-invoice',{bearer:token({role:'registrar',sub:'web:2'}),status:403})
 assert.equal((await request('/invoices',{bearer:token({role:'registrar',sub:'web:2'})})).total,0)
 assert.equal((await request('/context')).schoolCode,'999991')
 assert.equal((await request('/invoices')).total,1)
 assert.equal((await request('/invoices?q=does-not-exist')).total,0)
 assert.equal((await request('/invoices/fixture-invoice/history')).length,0)
 await request('/invoices/fixture-invoice/workflow',{body:{requestId:'bypass',operation:'registration-save',baseVersion:1,values:{total_amount:80}},status:403})
 // R-INVOICE-20261114-LEGACY: another school's finance result must not block this school's old client.
 const insertFixture=row=>db.prepare(`INSERT INTO fpgl_invoice_captures(id,tenant_id,created_by,source,status,total_amount,client_request_id,version,created_at,updated_at) VALUES(?,?,?,'fixture','pending',?,?,1,?,?)`).run(row.id,row.tenant,row.actor,row.amount,row.request,legacyFixture.date,legacyFixture.date)
 insertFixture(legacyFixture.otherSchool)
 require('./src/invoice-workflow').createInvoiceWorkflow(db).save({tenantId:legacyFixture.otherSchool.tenant,actorId:legacyFixture.otherSchool.actor,role:'finance'},legacyFixture.otherSchool.id,{requestId:'other-finance',operation:'finance-save',baseVersion:1,values:{total_amount:legacyFixture.otherSchool.financeAmount}})
 const desktopUrl=`http://127.0.0.1:${server.address().port}/api/fpgl/desktop/invoice-captures/pull`
 async function pull(query='',status=200){const r=await fetch(desktopUrl+query,{headers:{Authorization:'Bearer fixture-desktop'}});const result=await r.json();assert.equal(r.status,status,JSON.stringify(result));return result}
 const original=await pull();assert.equal(original.items.length,1);assert.equal(original.items[0].total_amount,100);assert.equal(original.items[0].workflow,undefined)
 const body={requestId:'finance-edit',operation:'finance-save',baseVersion:1,values:{total_amount:90},originalActor:'forged-actor'}
 assert.equal((await request('/invoices/fixture-invoice/workflow',{body})).version,2)
 assert.equal((await request('/invoices/fixture-invoice/workflow',{body})).repeated,true)
 const history=await request('/invoices/fixture-invoice/history')
 assert.equal(history.length,2);assert.equal(history[1].actor_id,'web:1');assert.equal(history[1].original_actor,null)
 const conflict=await request('/invoices/fixture-invoice/workflow',{body:{requestId:'stale',operation:'finance-save',baseVersion:1,values:{total_amount:80}}})
 assert.equal(conflict.applied,false)
 assert.equal((await request('/invoices/fixture-invoice/conflicts'))[0].incoming.values.total_amount,80)
 const current=await request('/invoices/fixture-invoice')
 assert.equal(current.registration.total_amount,100);assert.equal(current.finance.total_amount,90)
 // A mixed page must fail visibly, not return a partial success or the original amount as the finance amount.
 insertFixture(legacyFixture.plain)
 const snapshot=()=>JSON.stringify(['fpgl_invoice_captures','fpgl_invoice_workflow','fpgl_invoice_versions','fpgl_sync_events'].map(table=>db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all()))
 const before=snapshot()
 for(const query of ['', '?workflow=0']){const denied=await pull(query,409);assert.match(denied.error,/升级/);assert.equal(denied.items,undefined)}
 assert.equal(snapshot(),before,'旧端拒绝不改原件、财务结果、版本或回执')
 const updated=await pull('?workflow=1');assert.equal(updated.items.length,2)
 const changed=updated.items.find(item=>item.id==='fixture-invoice')
 assert.equal(changed.total_amount,100);assert.equal(changed.workflow.finance.total_amount,90)
 assert.equal(updated.items.find(item=>item.id==='fixture-plain').workflow.finance,null)
 assert.ok(updated.items.every(item=>item.tenant_id==='fixture-school'))
 assert.equal(snapshot(),before,'新版读取不锁票或增加版本')
 db.prepare("INSERT INTO fpgl_unit_members(id,tenant_id,user_id,role,status,created_at,updated_at) VALUES('fixture-member','fixture-school','fixture-mini','member','active','2026-11-13','2026-11-13')").run()
 const miniBody=Buffer.from(JSON.stringify({kind:'mp',sub:'fixture-mini',exp:Math.floor(Date.now()/1000)+30})).toString('base64url')
 const miniToken=miniBody+'.'+createHmac('sha256','fixture-mini-session').update(miniBody).digest('base64url')
 const form=new FormData();form.set('tenant_id','fixture-school');form.set('file',new Blob(['fixture'],{type:'text/plain'}),'fixture.txt')
 const attachment=await fetch(`http://127.0.0.1:${server.address().port}/api/fpgl/mp/invoice-captures/fixture-invoice/attachments`,{method:'POST',headers:{Authorization:'Bearer '+miniToken},body:form})
 assert.equal(attachment.status,409,await attachment.text())
 assert.equal(db.prepare('SELECT count(*) n FROM fpgl_invoice_attachments').get().n,0,'锁定后附件入口不得绕过')
 assert.equal((await request('/invoices/fixture-invoice/workflow',{body:{requestId:'finance-final',operation:'finance-finalize',baseVersion:2,values:{total_amount:90}}})).version,3)
 await pull('',409)
 assert.equal((await pull('?workflow=1')).items.find(item=>item.id==='fixture-invoice').workflow.stage,'finalized')
 console.log('PASS: signed short session, unique fiscal school mapping, finance role, list/detail/history, no browser actor spoofing, preserved conflict, original/result separation')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await new Promise(resolve=>server.close(resolve));db.close()})
