const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{once}=require('node:events')
app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'invoice-browser-')))
const fixture={registration:{id:'fixture-invoice',invoice_no:'99999100000000000001',total_amount:100,buyer_name:'虚构学校'},version:1,stage:'submitted',finance:null}
const managedPayee={source_uid:"fixture-managed",payee_name:"虚构账户管理",payee_bank:"虚构银行",payee_account:"0000789",state:"active",version:1,conflict:0,merged_into:null};
const requests=[];const attachments=[];let failure=true,role='finance',batchFailOnce=true,payeeConflict=false;const accounts=[]
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://fixture'),send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({success:status<400,...(status<400?{data}:{error:data})}))}
 if(url.pathname==='/api/invoices/context')return send({user:{username:'fixture-finance',display_name:'虚构财务'},schools:[{id:1,school_name:'虚构学校',role,school_code:'999991'}],configured:true})
 if(url.pathname==='/api/invoices/subjects')return send({items:[{name:'办公费',default_summary:'购办公用品'},{name:'维修费',default_summary:'支付维修费'}]})
 if(url.pathname==='/api/invoices/payees'&&payeeConflict)return send({items:[{source_uid:'fixture-conflict',payee_name:'虚构收款人',payee_bank:'待核对银行',payee_account:'007777',conflict:1}]})
 if(url.pathname==='/api/invoices/payees')return send({items:[{source_uid:'fixture-bank',payee_name:'虚构收款人',payee_bank:'虚构银行',payee_account:'001234'},{source_uid:'fixture-bank-2',payee_name:'虚构收款人',payee_bank:'另一虚构银行',payee_account:'009999'}]})
 if(url.pathname==='/api/invoices/payee-management'){
  if(req.method==='GET')return send({items:[managedPayee]})
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);requests.push({path:url.pathname,body});managedPayee.state=body.operation==='disable'?'disabled':body.operation==='delete'?'deleted':body.operation==='restore'?'active':body.values.state||managedPayee.state;managedPayee.version++;return send({applied:true,row:managedPayee})
 }
 if(url.pathname==='/api/invoices/payee-history')return send({versions:[{version:managedPayee.version}],conflicts:[]})
 if(url.pathname==='/api/invoices/duplicates')return send({possibleDuplicate:false})
 if(url.pathname.startsWith('/api/invoices/')){
  assert.equal(url.searchParams.get('school_id'),'1')
  if(url.pathname==='/api/invoices/accounts'){
   if(req.method==='GET')return send({items:accounts,candidates:[{id:23,username:'fixture-hr',display_name:'虚构人事'}]})
   let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);requests.push({path:url.pathname,body})
   if(body.action==='create')accounts.push({id:24,username:body.username,display_name:body.display_name,role:'invoice_registrar',must_change_password:1})
   else if(body.action==='disable')accounts[0].role='invoice_registrar_disabled'
   return send({user_id:24})
  }
  if(req.method==='POST'){
   if(url.pathname.endsWith('/attachments')){
    let raw='';for await(const chunk of req)raw+=chunk;assert.ok(raw.includes('%PDF-'));assert.ok(raw.includes('baseVersion'));assert.equal(req.headers['x-invoice-request'],'1');fixture.version++;attachments.push({id:'attachment-test',file_name:'测试.pdf',file_size:20});return send({version:fixture.version},201)
   }
   let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);requests.push({path:url.pathname,body,header:req.headers['x-invoice-request']})
   if(body.values?.summary==='批量虚构甲'&&batchFailOnce){batchFailOnce=false;return send('测试：临时连接失败',503)}
   if(failure){failure=false;return send('测试：暂时无法连接',503)}
   if(url.pathname.endsWith('/excel-preview'))return send({canApply:true,rows:body.rows.map(row=>({id:row.id,changes:[{field:'total_amount',before:90,after:row.values.total_amount}]}))})
   if(url.pathname.endsWith('/excel-apply')){fixture.version++;fixture.finance=body.rows[0].values;return send({rows:[{applied:true,version:fixture.version}]})}
   if(url.pathname.endsWith('/workflow')){fixture.version++;fixture.finance=body.values;fixture.stage=body.operation==='registration-save'?'submitted':body.operation==='finance-finalize'?'finalized':'finance_processing';return send({applied:true,version:fixture.version})}
   return send({id:'fixture-invoice',source:'web',total_amount:body.values.total_amount},201)
  }
  if(url.pathname==='/api/invoices/records')return send({total:1,items:[fixture]})
  if(url.pathname.endsWith('/attachments/attachment-test')){res.writeHead(200,{'Content-Type':'application/pdf'});res.end('%PDF-fixture');return}
  if(url.pathname.endsWith('/attachments'))return send(attachments)
  if(url.pathname.endsWith('/history'))return send([{version:1,operation:'baseline',actor_id:'fixture-registrar',created_at:'2026-11-13',snapshot:{registration:fixture.registration}}])
  if(url.pathname.endsWith('/conflicts'))return send([])
  return send(fixture)
 }
 const name=url.pathname.slice(1);if(!['invoices.html','invoices.js','invoice-excel.js','invoice-registration.js','hr.css'].includes(name)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'});res.end(fs.readFileSync(path.join(__dirname,'public',name)))
})
app.whenReady().then(async()=>{
 server.listen(0,'127.0.0.1');await once(server,'listening')
 const win=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{contextIsolation:true,nodeIntegration:false}})
 const errors=[];win.webContents.on('console-message',(_e,level,message)=>{if(level===3)errors.push(message)})
 const run=s=>win.webContents.executeJavaScript(s),wait=()=>new Promise(r=>setTimeout(r,350)),output=path.resolve(__dirname,'../app/.codex-dev/invoice-browser');fs.mkdirSync(output,{recursive:true})
 await win.loadURL(`http://127.0.0.1:${server.address().port}/invoices.html`);await win.webContents.insertCSS(fs.readFileSync(path.resolve(__dirname,'../web-services/theme/unified.css'),'utf8'));await wait()
 assert.ok((await run('document.body.innerText')).includes('虚构财务'))
 await run("document.querySelector('#rows button').click()");await wait()
 assert.equal(await run("document.querySelector('[name=total_amount]').value"),'100')
 await run("document.querySelector('[name=total_amount]').value='90';document.getElementById('save').click()");await wait()
 assert.ok((await run("document.getElementById('message').textContent")).includes('暂时无法连接'))
 await run("document.getElementById('save').click()");await wait()
 assert.equal(requests.length,2);assert.equal(requests[0].body.requestId,requests[1].body.requestId,'失败重试沿用同一请求编号')
 assert.equal(requests[1].body.baseVersion,1);assert.equal(requests[1].body.values.total_amount,90);assert.equal(requests[1].header,'1')
 assert.ok((await run("document.getElementById('original').textContent")).includes('100'),'原始金额仍展示')
 fixture.registration.desktop_result=JSON.stringify({reimbursement:{state:'partial',usedCents:4500,remainingCents:4500,receivedAt:'2026-11-13'}})
 await run("document.querySelector('#rows button').click()");await wait()
 assert.ok((await run("document.getElementById('reimbursement-state').textContent")).includes('部分报账'))
 assert.ok((await run("document.getElementById('reimbursement-state').textContent")).includes('不是付款状态'))
 assert.ok((await run("document.getElementById('rows').textContent")).includes('财务处理中'),'保存后列表状态刷新')
 await run("(()=>{const transfer=new DataTransfer();transfer.items.add(new File(['%PDF-fixture'],'测试.pdf',{type:'application/pdf'}));document.getElementById('attachment-file').files=transfer.files;document.getElementById('upload').click()})()");await wait()
 assert.equal(attachments.length,1);assert.ok((await run("document.getElementById('attachments').textContent")).includes('测试.pdf'))
 assert.equal(await run("fetch(document.querySelector('#attachments a').href).then(r=>r.text())"),'%PDF-fixture')
 const excelDownload=new Promise(resolve=>win.webContents.session.once('will-download',(_e,item)=>{const file=path.join(output,'fixture.xlsx');item.setSavePath(file);item.once('done',(_e,state)=>{assert.equal(state,'completed');resolve(file)})}))
 await run("document.getElementById('excel-export').click()")
 const excelFile=await excelDownload,XLSX=require('../app/node_modules/xlsx'),book=XLSX.readFile(excelFile),sheet=book.Sheets['发票编辑'],matrix=XLSX.utils.sheet_to_json(sheet,{header:1}),amountColumn=matrix[0].indexOf('价税合计')
 sheet[XLSX.utils.encode_cell({r:1,c:amountColumn})]={t:'n',v:88}
 const excelBytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'}).toString('base64')
 await run(`(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(excelBytes)}),c=>c.charCodeAt(0))],'fixture.xlsx'));const input=document.getElementById('excel-import');input.files=dt.files;input.dispatchEvent(new Event('change'))})()`);await wait()
 assert.equal(await run("document.getElementById('excel-apply').hidden"),false)
 assert.ok((await run("document.getElementById('excel-preview').textContent")).includes('90 → 88'))
 await run("window.confirm=()=>true;document.getElementById('excel-apply').click()");await wait()
 assert.equal(requests.at(-1).body.rows[0].values.total_amount,88)
 await run("document.querySelector('#rows button').click()");await wait()
 assert.equal(await run("document.querySelector('[name=total_amount]').value"),'88')
 for(const size of ['desktop','mobile']){
  if(size==='mobile')win.setSize(420,900)
  await wait();await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
  assert.equal(await run('document.documentElement.scrollWidth>innerWidth+2'),false)
  fs.writeFileSync(path.join(output,size+'.png'),(await win.webContents.capturePage()).toPNG())
 }
 await run("window.confirm=()=>true;document.getElementById('finalize').click()");await wait()
 assert.equal(requests.at(-1).body.operation,'finance-finalize')
 assert.equal(await run("document.getElementById('save').disabled"),true)
 assert.equal(await run("document.getElementById('upload').hidden"),true)
 await run("document.getElementById('create').click()");await wait()
 await run("document.querySelector('[name=payee_name]').value='虚';document.querySelector('[name=payee_name]').dispatchEvent(new Event('input'))");await wait()
 assert.equal(await run("document.querySelectorAll('#payee-options button').length"),2)
 await run("document.querySelector('[name=payee_name]').value='虚构收款人';document.querySelector('[name=payee_name]').dispatchEvent(new Event('blur'))");await wait()
 assert.equal(await run("document.querySelector('[name=payee_account]').value"),'','同名多账户不自动选择')
 await run("document.querySelector('#payee-options button').click()")
 assert.equal(await run("document.querySelector('[name=payee_account]').value"),'001234')
 payeeConflict=true
 await run("document.querySelector('[name=payee_bank]').value='';document.querySelector('[name=payee_account]').value='';document.querySelector('[name=payee_name]').dispatchEvent(new Event('blur'))");await wait()
 assert.equal(await run("document.querySelector('[name=payee_account]').value"),'','冲突资料即使只有一个匹配也不自动回填')
 assert.ok((await run("document.getElementById('payee-options').textContent")).includes('资料冲突，请核对'))
 payeeConflict=false

 await run("document.querySelector('[name=account_subject]').value='办公费';document.querySelector('[name=account_subject]').dispatchEvent(new Event('change'))")
 assert.equal(await run("document.querySelector('[name=summary]').value"),'购办公用品')
 await run("document.querySelector('[name=account_subject]').value='维修费';document.querySelector('[name=account_subject]').dispatchEvent(new Event('change'))")
 assert.equal(await run("document.querySelector('[name=summary]').value"),'支付维修费')
 await run("document.querySelector('[name=summary]').value='人工自定摘要';document.querySelector('[name=account_subject]').value='办公费';document.querySelector('[name=account_subject]').dispatchEvent(new Event('change'))")
 assert.equal(await run("document.querySelector('[name=summary]').value"),'人工自定摘要')

 await run("document.querySelector('[name=payee_name]').value='虚构收款人';document.querySelector('[name=issue_date]').value='20261101';document.querySelector('[name=account_subject]').value='办公费';document.querySelector('[name=summary]').value='虚构采购';document.querySelector('[name=pay_amount]').value='40';document.querySelector('[name=invoice_no]').value='99999100000000000002';document.querySelector('[name=total_amount]').value='50';document.getElementById('save').click()");await wait()
 assert.equal(requests.at(-1).path,'/api/invoices/records');assert.equal(requests.at(-1).body.values.total_amount,50)
 role='admin';await win.reload();await wait()
 assert.equal(await run("document.getElementById('account-management').hidden"),false)
 await run("document.getElementById('account-username').value='fixture-person';document.getElementById('account-name').value='测试登记员';document.getElementById('account-form').requestSubmit()");await wait()
 assert.equal(requests.at(-1).body.action,'create');assert.ok((await run("document.getElementById('account-list').textContent")).includes('测试登记员'))
 await run("document.querySelector('#account-list button').click()");await wait();assert.equal(requests.at(-1).body.action,'disable')
 await run("document.getElementById('assign-form').requestSubmit()");await wait();assert.equal(requests.at(-1).body.user_id,23)
 role='registrar';fixture.stage='submitted';fixture.finance=null;await win.reload();await wait()
 assert.equal(await run("document.getElementById('account-management').hidden"),true)
 await run("document.querySelector('#rows button').click()");await wait()
 assert.equal(await run("document.getElementById('finalize').hidden"),true)
 await run("document.querySelector('[name=remark]').value='登记员补充';document.getElementById('save').click()");await wait()
 assert.equal(requests.at(-1).body.operation,'registration-save')
 fixture.stage='finance_processing';await win.reload();await wait();await run("document.querySelector('#rows button').click()");await wait()
 assert.equal(await run("document.getElementById('save').disabled"),true)
 assert.equal(await run("document.querySelector('[name=remark]').readOnly"),true)
 assert.equal(await run("document.getElementById('upload').hidden"),true)
 assert.deepEqual(errors,[])
 await run("document.getElementById('create').click()");await wait()
 for(const [amount,summary]of [[31,'批量虚构甲'],[32,'批量虚构乙']]){
  await run(`document.querySelector('[name=payee_name]').value='虚构收款人';document.querySelector('[name=issue_date]').value='20261101';document.querySelector('[name=account_subject]').value='办公费';document.querySelector('[name=pay_amount]').value=${JSON.stringify(String(amount))};document.querySelector('[name=summary]').value=${JSON.stringify(summary)};document.getElementById('queue').click()`);await wait()
 }
 await run("document.getElementById('batch-save').click()");await wait()
 assert.ok((await run("document.getElementById('batch-rows').textContent")).includes('临时连接失败'))
 await run("document.getElementById('batch-save').click()");await wait()
 const batchCalls=requests.filter(r=>r.body.values?.summary?.startsWith('批量虚构'))
 assert.equal(batchCalls.length,3);assert.equal(batchCalls[0].body.requestId,batchCalls[2].body.requestId)
 assert.equal(batchCalls.filter(r=>r.body.values.summary==='批量虚构乙').length,1)
 assert.equal(await run("document.getElementById('payee-management').hidden"),true)
 role='finance';await win.reload();await wait()
 assert.equal(await run("document.getElementById('payee-management').hidden"),false)
 await run("document.getElementById('payee-refresh').click()");await wait()
 await run("[...document.querySelectorAll('#payee-list button')].find(b=>b.textContent==='停用').click();document.getElementById('payee-reason').value='核对停用';document.getElementById('payee-form').requestSubmit()");await wait()
 assert.equal(requests.at(-1).body.operation,'disable');assert.equal(managedPayee.state,'disabled')
 assert.ok((await run("document.getElementById('payee-list').textContent")).includes('停用'))
 await run("[...document.querySelectorAll('#payee-list button')].find(b=>b.textContent==='恢复').click();document.getElementById('payee-reason').value='核实恢复';document.getElementById('payee-form').requestSubmit()");await wait()
 assert.equal(requests.at(-1).body.operation,'restore');assert.equal(managedPayee.state,'active')
 await run("document.querySelector('#payee-list button').click()");await wait()
 assert.ok((await run("document.getElementById('payee-history').textContent")).includes('versions'))
 await run("document.documentElement.style.scrollBehavior='auto';document.getElementById('payee-management').scrollIntoView({block:'start',behavior:'instant'})");await wait()
 fs.writeFileSync(path.join(output,'payee-management.png'),(await win.webContents.capturePage()).toPNG())
 console.log('PASS: account management role visibility, disable/restore confirmation, version payload and history UI')
 console.log('PASS: payee autocomplete, ambiguous accounts, bank fill, subject-driven/manual summary and partial batch retry')
 console.log('PASS: real page renders, original/finance separate, stable retry request, finalization controls, new registration, desktop/mobile. HTTP boundary uses synthetic fixtures; core/bridge tested separately.')
 win.destroy();await new Promise(resolve=>server.close(resolve));app.quit()
}).catch(e=>{console.error(e);server.close();app.exit(1)})
