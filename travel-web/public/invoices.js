(()=>{
 'use strict'
 const $=id=>document.getElementById(id),el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
 const fields={payee_type:'收款类型',issue_date:'开票日期',payee_name:'实际收款人',reimburser_name:'垫付人',payee_bank:'开户行',payee_account:'银行账号',account_subject:'记账科目',pay_amount:'支付金额',summary:'摘要',notes:'备注',remark:'发票内容',invoice_type:'发票类型',invoice_code:'发票代码',invoice_no:'发票号码',check_code:'校验码',total_amount:'价税合计',amount_without_tax:'不含税金额',tax_amount:'税额',seller_name:'销方名称',seller_tax_no:'销方税号',buyer_name:'购方名称',buyer_tax_no:'购方税号'}
 const money=new Set(['total_amount','amount_without_tax','tax_amount','pay_amount']),stages={submitted:'已登记，财务未修改',finance_processing:'财务处理中，登记已锁定',finalized:'已终审'}
 let subjects=[],payeeLookup=0,batch=[],editingBatch=null,autoBank=null
 let context,school,offset=0,current=null,resolving=null,busy=false,pending=null,pendingAttachment=null,excelInput=null,listed=[]
 async function api(route,body){
  const multipart=body instanceof FormData
  const response=await fetch('api/invoices/'+route,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{...(!multipart?{'Content-Type':'application/json'}:{}),'X-Invoice-Request':'1'}:{},...(body?{body:multipart?body:JSON.stringify(body)}:{})})
  const result=await response.json();if(!response.ok||!result.success){const error=Error(result.error||'请求失败');error.status=response.status;throw error}return result.data
 }
 const locked=()=>current?.stage==='finalized'||(school?.role==='registrar'&&current?.stage!=='submitted')
 const scoped=route=>route+(route.includes('?')?'&':'?')+'school_id='+encodeURIComponent(school.id)
 async function action(fn){if(busy)return;busy=true;$('message').textContent='';document.querySelectorAll('button,fieldset,#school').forEach(e=>e.disabled=true);try{await fn()}catch(e){$('message').textContent=e.message;if(e.status===401)$('login').hidden=false}finally{busy=false;document.querySelectorAll('button,fieldset,#school').forEach(e=>e.disabled=false);if(current&&locked()){$('save').disabled=true;$('finalize').disabled=true}}}
 function close(){$('detail').hidden=true;current=null;resolving=null;pending=null;pendingAttachment=null}
 let directoryRows=[],directoryEdit=null,directoryRequest=null
 async function loadPayeeManagement(){
  const result=await api(scoped('payee-management'));directoryRows=result.items;$('payee-list').replaceChildren()
  const states={active:'启用',disabled:'停用',deleted:'已删除（留痕）'}
  for(const row of directoryRows){
   const line=el('p',`${row.payee_name} · ${row.payee_bank} · ${row.payee_account} · ${states[row.state]} · 版本${row.version}${row.conflict?' · 待核对冲突':''}${row.merged_into?' · 已归并':''} `)
   const history=el('button','历史与冲突');history.type='button';history.onclick=()=>action(async()=>{$('payee-history').replaceChildren(el('pre',JSON.stringify(await api(scoped('payee-history?q='+encodeURIComponent(row.source_uid))),null,2)))});line.append(history)
   if(!row.merged_into)for(const [op,label]of [['edit','修改资料'],['disable','停用'],['delete','留痕删除'],['restore','恢复'],['resolve','核对并裁决']]){
    if(op==='edit'&&row.state!=='active'||op==='restore'&&row.state==='active')continue
    const button=el('button',label);button.type='button';button.onclick=()=>{
     directoryEdit={row,op,schoolId:school.id};directoryRequest=null;$('payee-form').hidden=false;$('payee-title').textContent=label
     $('payee-edit-name').value=row.payee_name;$('payee-edit-bank').value=row.payee_bank;$('payee-edit-account').value=row.payee_account;$('payee-edit-state').value=row.state;$('payee-reason').value=''
     for(const id of ['payee-edit-name','payee-edit-bank','payee-edit-account'])$(id).readOnly=!['edit','resolve'].includes(op)
     $('payee-edit-state').disabled=op!=='resolve'
     $('payee-evidence').textContent=JSON.stringify({当前:row,同账号候选:directoryRows.filter(other=>other.payee_account===row.payee_account&&other.source_uid!==row.source_uid&&!other.merged_into)},null,2)
    };line.append(button)
   }
   $('payee-list').append(line)
  }
 }
 $('payee-refresh').onclick=()=>action(loadPayeeManagement)
 $('payee-cancel').onclick=()=>{$('payee-form').hidden=true;directoryEdit=null;directoryRequest=null}
 $('payee-form').onsubmit=e=>{e.preventDefault();action(async()=>{
  if(!directoryEdit||directoryEdit.schoolId!==school.id)throw Error('学校或账户已变化，请重新核对')
  const {row,op}=directoryEdit,values={payee_name:$('payee-edit-name').value,payee_bank:$('payee-edit-bank').value,payee_account:$('payee-edit-account').value,...(op==='resolve'?{state:$('payee-edit-state').value}:{})}
  const payload={source_uid:row.source_uid,baseVersion:row.version,operation:op,reason:$('payee-reason').value,values,...(op==='resolve'?{alternatives:directoryRows.filter(other=>other.payee_account===values.payee_account&&other.source_uid!==row.source_uid&&!other.merged_into).map(other=>({source_uid:other.source_uid,version:other.version}))}:{})}
  const signature=JSON.stringify(payload);if(!directoryRequest||directoryRequest.signature!==signature)directoryRequest={signature,id:crypto.randomUUID()}
  const result=await api(scoped('payee-management'),{...payload,requestId:directoryRequest.id})
  $('payee-form').hidden=true;directoryEdit=null;directoryRequest=null;await loadPayeeManagement()
  $('message').textContent=result.applied?'账户操作已保存，等待桌面同步。':'版本已变化，双方资料已保留；请重新查询核对后裁决。'
 })}
 async function accounts(){
  $('payee-management').hidden=!['admin','finance'].includes(school.role);$('payee-form').hidden=true;$('payee-list').replaceChildren();$('payee-history').replaceChildren();directoryEdit=null;directoryRequest=null
  $('account-management').hidden=school.role!=='admin';$('account-list').replaceChildren()
  if(school.role!=='admin')return
  const result=await api(scoped('accounts')),rows=result.items
  $('account-user-id').replaceChildren(...result.candidates.map(row=>{const option=el('option',`${row.display_name}（${row.username}）`);option.value=row.id;return option}))
  for(const row of rows){const p=el('p',`${row.username} · ${row.display_name} · ${row.role==='invoice_registrar'?'已授权':'已停用'}${row.must_change_password?' · 首次登录须改密':''}${row.disabled?' · 账号全局停用':''} `),button=el('button',row.role==='invoice_registrar'?'停用登记权限':'恢复登记权限');button.onclick=()=>action(async()=>{await api(scoped('accounts'),{action:row.role==='invoice_registrar'?'disable':'enable',user_id:row.id});await accounts()});p.append(button);$('account-list').append(p)}
 }
 $('account-form').onsubmit=e=>{e.preventDefault();action(async()=>{await api(scoped('accounts'),{action:'create',username:$('account-username').value,display_name:$('account-name').value});$('account-form').reset();await accounts();$('message').textContent='登记员已创建，初始密码 admin123，首次登录必须修改。'})}
 $('assign-form').onsubmit=e=>{e.preventDefault();action(async()=>{await api(scoped('accounts'),{action:'assign',user_id:Number($('account-user-id').value)});await accounts();$('message').textContent='登记权限已授予，原有密码和人事岗位保留。'})}
 async function list(){
  close();const result=await api(scoped('records?q='+encodeURIComponent($('search').value)+'&offset='+offset));$('rows').replaceChildren();listed=result.items
  for(const item of result.items){const tr=el('tr');for(const value of [item.registration.invoice_no||'未填写',item.registration.pay_amount??item.registration.total_amount??'未填写',item.finance?.pay_amount??item.finance?.total_amount??'尚未处理',stages[item.stage],item.version])tr.append(el('td',String(value)));const td=el('td'),button=el('button','核对／查看');button.onclick=()=>action(()=>detail(item.registration.id));td.append(button);tr.append(td);$('rows').append(tr)}
  $('page').textContent=`共 ${result.total} 条，第 ${offset/100+1} 页`;$('previous').hidden=offset===0;$('next').hidden=offset+100>=result.total;await accounts()
 }
 function input(key){return $('finance-form').elements.namedItem(key)}
 async function loadCatalog(){subjects=(await api(scoped('subjects'))).items}
 function setBank(row){input('payee_bank').value=row.payee_bank;input('payee_account').value=row.payee_account;autoBank={name:row.payee_name,bank:row.payee_bank,account:row.payee_account}}
 async function lookupPayee(selectExact=false){
  const name=input('payee_name').value.trim(),id=++payeeLookup,selectedSchool=school.id,selectedRecord=current
  $('payee-options').replaceChildren();if(!name)return
  try{const result=await api(scoped('payees?q='+encodeURIComponent(name)))
   if(id!==payeeLookup||selectedSchool!==school.id||selectedRecord!==current||input('payee_name').value.trim()!==name)return
   const exact=result.items.filter(row=>row.payee_name.trim()===name)
   if(selectExact&&exact.length===1&&!exact[0].conflict&&!input('payee_account').value&&!input('payee_bank').value)setBank(exact[0])
   $('directory-note').textContent=result.items.length?'请选择对应收款人及账户；同名多账户不自动选择。':'本校资料库暂无匹配，请手工核实填写。'
   for(const row of result.items){const button=el('button',`${row.payee_name} · ${row.payee_bank} · 尾号${row.payee_account.slice(-4)}${row.conflict?' · 资料冲突，请核对':''}`);button.type='button';button.onclick=()=>{input('payee_name').value=row.payee_name;if(input('payee_type').value==='advance')input('reimburser_name').value=row.payee_name;setBank(row);$('payee-options').replaceChildren()};$('payee-options').append(button)}
  }catch(error){if(id===payeeLookup)$('directory-note').textContent=error.message}
 }
 async function checkDuplicate(){
  const values=readValues(),key=InvoiceRegistration.registrationDuplicateKey(values),record=current,sid=school.id
  if(!key){$('duplicate-hint').textContent='';return}
  const [payee_name,issue_date,cents]=JSON.parse(key)
  try{const result=await api(scoped('duplicates?q='+encodeURIComponent(JSON.stringify({payee_name,issue_date,pay_amount:cents/100,exclude:current?.registration.id}))))
   if(record!==current||sid!==school.id||key!==InvoiceRegistration.registrationDuplicateKey(readValues()))return
   $('duplicate-hint').textContent=result.possibleDuplicate?'本校云端已有同一收款人、同日、同金额记录，请核对是否重复；此提示不替代本地历史检查。':''
  }catch(error){if(record===current)$('duplicate-hint').textContent='查重未完成：'+error.message}
 }
 function fill(values){
  payeeLookup++;autoBank=null;$('fields').replaceChildren();$('payee-options').replaceChildren();$('directory-note').textContent='';$('duplicate-hint').textContent=''
  const primary=el('div'),details=el('details');primary.className='grid';details.append(el('summary','完整票面信息（选填）'));const full=el('div');full.className='grid';details.append(full)
  const core=new Set(['payee_type','payee_name','reimburser_name','payee_bank','payee_account','pay_amount','summary','notes','issue_date','account_subject','remark'])
  for(const [key,title] of Object.entries(fields)){
   const label=el('label',title),control=el(['payee_type','account_subject'].includes(key)?'select':['summary','notes','remark'].includes(key)?'textarea':'input');control.name=key;control.maxLength=4000;control.disabled=locked();control.readOnly=locked()
   if(key==='payee_type'){for(const [v,t]of [['','请选择'],['vendor','直接支付'],['advance','个人垫付']]){const o=el('option',t);o.value=v;control.append(o)}}
   if(key==='account_subject'){const empty=el('option','请选择记账科目');empty.value='';control.append(empty);for(const row of subjects){const o=el('option',row.name);o.value=row.name;control.append(o)}if(values[key]&&!subjects.some(s=>s.name===values[key])){const o=el('option',values[key]);o.value=values[key];control.append(o)}}
   control.value=values[key]??'';if(money.has(key)){control.type='number';control.step='0.01'}label.append(control);(core.has(key)?primary:full).append(label)
  }
  $('fields').append(primary,details);let previous=input('account_subject').value
  input('account_subject').onchange=()=>{const next=input('account_subject').value,old=subjects.find(s=>s.name===previous),chosen=subjects.find(s=>s.name===next);if(InvoiceRegistration.shouldReplaceInvoiceSubjectSummary(input('summary').value,previous,next,old?.default_summary||''))input('summary').value=chosen?.default_summary||InvoiceRegistration.defaultInvoiceSubjectSummary(next);previous=next}
  input('payee_type').onchange=()=>{if(input('payee_type').value==='advance'){input('reimburser_name').value=input('payee_name').value}else input('reimburser_name').value=''}
  input('payee_name').oninput=()=>{if(autoBank&&input('payee_name').value!==autoBank.name&&input('payee_bank').value===autoBank.bank&&input('payee_account').value===autoBank.account){input('payee_bank').value='';input('payee_account').value='';autoBank=null}if(input('payee_type').value==='advance')input('reimburser_name').value=input('payee_name').value;void lookupPayee()}
  input('payee_name').onblur=()=>{void lookupPayee(true);void checkDuplicate()}
  input('reimburser_name').oninput=()=>{if(input('payee_type').value==='advance'){input('payee_name').value=input('reimburser_name').value;void lookupPayee()}}
  for(const key of ['issue_date','pay_amount'])input(key).onblur=()=>{void checkDuplicate()}
  $('queue').hidden=Boolean(current?.registration.id);renderBatch()
 }
 function readValues(){const values={};for(const key of Object.keys(fields)){const value=input(key).value.trim();values[key]=value===''?null:money.has(key)?Number(value):value}return values}
 function renderBatch(){
  $('batch-section').hidden=!batch.length;$('batch-rows').replaceChildren()
  for(const [index,row]of batch.entries()){const p=el('p',`${index+1}. ${row.values.payee_name} · ${row.values.issue_date} · ${row.values.pay_amount}元 · ${row.saved?'已登记':row.error||'待登记'}`);if(!row.saved){const edit=el('button','修改'),remove=el('button','移除');edit.type=remove.type='button';edit.onclick=()=>{current={registration:{},version:0,stage:'submitted'};editingBatch=row;fill(row.values);batch.splice(index,1);renderBatch()};remove.onclick=()=>{batch.splice(index,1);renderBatch()};p.append(edit,remove)}$('batch-rows').append(p)}
 }
 $('queue').onclick=()=>action(async()=>{
  const values=InvoiceRegistration.validateRegistration(readValues()),key=InvoiceRegistration.registrationDuplicateKey(values)
  if(batch.some(row=>key===InvoiceRegistration.registrationDuplicateKey(row.values)||(values.invoice_no&&row.values.invoice_no===values.invoice_no)))throw Error('批内已有相同票号或同一收款人同日同金额的记录，请核对')
  batch.push({values,id:editingBatch?.id||crypto.randomUUID(),saved:false,error:''});editingBatch=null;fill({...values,pay_amount:null,invoice_no:null,remark:null,notes:null});renderBatch()
 })
 $('batch-save').onclick=()=>action(async()=>{for(const row of batch){if(row.saved)continue;try{await api(scoped('records'),{requestId:row.id,values:row.values});row.saved=true;row.error=''}catch(error){row.error=error.message}}renderBatch();$('message').textContent='批量处理结束，成功行已保留；失败行请核对后重试。'})
 async function detail(id){
  current=await api(scoped('records/'+encodeURIComponent(id)));resolving=null;pending=null;$('detail').hidden=false;$('save').textContent=school.role==='registrar'?'保存登记修改':'保存财务修改';$('finalize').hidden=school.role==='registrar'
  $('detail-state').textContent=`${stages[current.stage]} · 版本 ${current.version}`;$('original').textContent=Object.entries(fields).map(([key,title])=>`${title}：${current.registration[key]??''}`).join('\n');$('conflict-note').textContent=''
  const receivedResult=typeof current.registration.desktop_result==='string'?JSON.parse(current.registration.desktop_result):current.registration.desktop_result,report=receivedResult?.reimbursement
  $('reimbursement-state').textContent=report?`本地回传报账进度：${{pending:'未报账／已撤销',partial:'部分报账',completed:'已全部报账'}[report.state]}，已报 ${(report.usedCents/100).toFixed(2)} 元，剩余 ${(report.remainingCents/100).toFixed(2)} 元；接收时间 ${report.receivedAt}。这不是付款状态。`:current.registration.status==='imported'?'桌面已接收入库；尚无报账进度回执，不能视为已终审或已付款。':'尚无本地报账进度回执。'
  fill(current.finance||current.registration)
  $('attachment-section').hidden=false;$('upload').hidden=locked();$('attachment-file').value='';pendingAttachment=null
  const attachments=await api(scoped('records/'+id+'/attachments'));$('attachments').replaceChildren()
  for(const file of attachments){const p=el('p'),a=el('a',`${file.file_name} · ${(file.file_size/1024).toFixed(1)} KB`);a.href='api/invoices/'+scoped('records/'+id+'/attachments/'+encodeURIComponent(file.id));p.append(a);$('attachments').append(p)}
  const history=await api(scoped('records/'+id+'/history'));$('history').replaceChildren(...history.map(row=>el('pre',`版本 ${row.version} · ${row.operation} · ${row.actor_id} · ${row.created_at}\n${JSON.stringify(row.snapshot,null,2)}`)))
  const conflicts=school.role==='registrar'?[]:await api(scoped('records/'+id+'/conflicts'));$('conflicts').replaceChildren()
  for(const row of conflicts){const block=el('details'),summary=el('summary',`${row.resolved_version?'已处理':'待处理'} · 基础版本 ${row.base_version} / 当时当前版本 ${row.current_version}`);block.append(summary,el('pre','当时云端内容\n'+JSON.stringify(row.current,null,2)),el('pre','回传内容\n'+JSON.stringify(row.incoming,null,2)));if(!row.resolved_version&&row.incoming.operation==='report-status'){
    const button=el('button','核对后采纳报账回执'),requestId=crypto.randomUUID();button.onclick=()=>action(async()=>{if(!confirm('确认核对后采纳此本地报账进度？保留双方原版本，不改变发票金额或付款状态。'))return;const id=current.registration.id;await api(scoped('records/'+id+'/workflow'),{requestId,baseVersion:current.version,operation:'report-resolve',conflictId:row.id,values:row.incoming.values});await list();await detail(id)});block.append(button)
   }else if(!row.resolved_version&&current.stage!=='finalized'){const button=el('button','载入待核对内容');button.onclick=()=>{resolving=row.id;fill({...current.finance||current.registration,...row.incoming.values});$('conflict-note').textContent='正在核对冲突内容。确认字段后保存，原冲突双方仍保留。';pending=null};block.append(button)}$('conflicts').append(block)}
  $('detail').scrollIntoView({block:'start'})
 }
 async function save(finalize){
  if(!current)throw Error('请先选择发票')
  if(editingBatch)throw Error('请先将修改后的批量记录加入待登记列表，再保存未入库发票')
  if(finalize&&resolving)throw Error('请先保存冲突处理结果，再单独终审')
  const raw=readValues(),values=raw.payee_type?InvoiceRegistration.validateRegistration(raw):raw
  if(!current.registration.id){
   InvoiceRegistration.validateRegistration(values)
   const fingerprint=JSON.stringify(values);if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,id:crypto.randomUUID()}
   const created=await api(scoped('records'),{requestId:pending.id,values});await list();await detail(created.id)
   $('message').textContent=created.duplicate_reused?'识别到已登记发票，已打开原记录。':'发票已登记。';return
  }
  if(finalize&&!confirm('确认终审此发票？终审后不能直接改写，需按报账更正规则办理。'))return
  const payload={baseVersion:current.version,operation:school.role==='registrar'?'registration-save':finalize?'finance-finalize':resolving?'conflict-resolve':'finance-save',values,...(resolving?{conflictId:resolving}:{})}
  const fingerprint=JSON.stringify(payload);if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,id:crypto.randomUUID()}
  const result=await api(scoped('records/'+current.registration.id+'/workflow'),{...payload,requestId:pending.id});const id=current.registration.id;await list();await detail(id)
  $('message').textContent=result.unchanged?'内容未变更，没有锁定或新增版本。':result.applied?'已保存。原登记信息与财务结果分别保留。':'发现版本冲突，双方内容已保留，请核对后处理。'
 }
 $('excel-export').onclick=()=>action(async()=>{if(!listed.length)throw Error('当前页没有发票');const bytes=InvoiceExcel.write(school,listed,fields),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=el('a');a.href=url;a.download=`${school.school_code}-发票编辑-${Date.now()}.xlsx`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)})
 $('excel-import').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;action(async()=>{
   excelInput=null;$('excel-apply').hidden=true;$('excel-preview').replaceChildren()
   const parsed=InvoiceExcel.read(await file.arrayBuffer(),school,fields),preview=await api(scoped('records/excel-preview'),parsed)
   for(const row of preview.rows){const block=el('details');block.append(el('summary',row.error?`${row.id}：${row.error}`:`${row.id}：${row.changes.length}项变化`));if(!row.error)block.append(el('pre',row.changes.map(c=>`${fields[c.field]||c.field}：${c.before??'空'} → ${c.after??'空'}`).join('\n')));$('excel-preview').append(block)}
   if(preview.canApply){excelInput=parsed;$('excel-apply').hidden=false}
 })}
 $('excel-apply').onclick=()=>action(async()=>{if(!excelInput||!confirm('确认应用上述发票修改？服务端将再次核对版本与锁定，任何一条失败时整批不应用。'))return;await api(scoped('records/excel-apply'),excelInput);excelInput=null;$('excel-apply').hidden=true;await list();$('message').textContent='Excel修改已应用，版本记录已保留。'})
 $('refresh').onclick=()=>action(async()=>{offset=0;await list()});$('school').onchange=()=>action(async()=>{if(editingBatch||batch.some(row=>!row.saved)){$('school').value=String(school.id);throw Error('请先处理或移除当前学校的批量待登记记录')};batch=[];school=context.schools.find(s=>String(s.id)===$('school').value);excelInput=null;$('excel-apply').hidden=true;$('excel-preview').replaceChildren();offset=0;await loadCatalog();await list()})
 $('previous').onclick=()=>action(async()=>{offset=Math.max(0,offset-100);await list()});$('next').onclick=()=>action(async()=>{offset+=100;await list()})
 $('close').onclick=close;$('finance-form').onsubmit=e=>{e.preventDefault();action(()=>save(false))};$('finalize').onclick=()=>action(()=>save(true))
 $('upload').onclick=()=>action(async()=>{
  if(!current?.registration.id)throw Error('请先保存发票登记')
  const file=$('attachment-file').files[0];if(!file)throw Error('请选择附件');if(file.size>5*1024*1024)throw Error('单个附件不能超过5MB')
  if(!pendingAttachment||pendingAttachment.file!==file)pendingAttachment={file,id:crypto.randomUUID()}
  const form=new FormData();form.set('file',file);form.set('baseVersion',String(current.version));form.set('requestId',pendingAttachment.id)
  const id=current.registration.id,result=await api(scoped('records/'+id+'/attachments'),form);await list();await detail(id);$('message').textContent=result.duplicate?'相同附件已存在，没有重复保存。':'附件已保存，版本记录已更新。'
 })
 $('create').onclick=()=>action(async()=>{if(!school||!context.configured)throw Error('请先选择已配置发票服务的学校');if(editingBatch)throw Error('请先将正在修改的批量记录加入待登记列表');current={registration:{},version:0,stage:'submitted',finance:null};pending=null;resolving=null;$('detail').hidden=false;$('attachment-section').hidden=true;$('detail-state').textContent='新增发票登记';$('original').textContent='尚未保存';$('reimbursement-state').textContent='';$('history').replaceChildren();$('conflicts').replaceChildren();$('conflict-note').textContent='';$('save').textContent='保存登记';$('finalize').hidden=true;fill({buyer_name:school.school_name,payee_type:'vendor'});$('detail').scrollIntoView({block:'start'})})
 action(async()=>{context=await api('context');$('identity').textContent=context.user.display_name||context.user.username;$('school').replaceChildren(...context.schools.map(s=>{const o=el('option',s.school_name);o.value=s.id;return o}));$('workspace').hidden=false;if(!context.schools.length)throw Error('当前账号没有学校发票权限，请联系本校管理员分配发票岗位');school=context.schools.find(s=>String(s.id)===new URLSearchParams(location.search).get('school_id'))||context.schools[0];$('school').value=String(school.id);if(!context.configured)throw Error('发票登记服务尚未配置');await loadCatalog();await list()})
})()
