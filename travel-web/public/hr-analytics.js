(() => {
 'use strict'
 const $=id=>document.getElementById(id),el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n}
 const aggLabels={sum:'求和',count:'计数',count_distinct:'去重计数',avg:'平均',max:'最大',min:'最小'},opLabels={eq:'等于',ne:'不等于',contains:'包含',is_null:'为空',not_null:'不为空',between:'区间',in:'在集合内'}
 let school,catalog,report,drillRequest,pivotResult,pivotUsed,configId='',revision,context,busy=false
 const empty=()=>({name:'新透视表',primaryWorksheetId:'local-hr-info',joins:[],rows:[],columns:[],values:[{worksheetId:'local-hr-info',fieldName:'姓名',agg:'count',alias:'人数'}],filters:[],showRowSubtotal:false,showRowGrandTotal:true,showColumnGrandTotal:true})
 let draft=empty()
 const message=text=>{$('analysis-message').textContent=text}
 async function api(route,body){
  const url=route==='context'?'api/hr/context':`api/hr/analysis/${route}${route.includes('?')?'&':'?'}school_id=${encodeURIComponent(school.id)}`
  const response=await fetch(url,{credentials:'same-origin',cache:'no-store',method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-HR-Request':'1'}:{},body:body?JSON.stringify(body):undefined})
  const payload=await response.json()
  if(!response.ok||!payload.success){
   if([401,403].includes(response.status)){clearResults();$('analysis-workspace').hidden=true}
   throw Error(payload.error||'请求失败')
  }
  return payload.data
 }
 async function action(fn){
  if(busy)return
  busy=true
  const controls=[...document.querySelectorAll('button,input,select')],disabled=controls.map(n=>n.disabled)
  controls.forEach(n=>n.disabled=true)
  message('')
  try{await fn()}catch(error){message(error.message)}finally{controls.forEach((n,i)=>n.disabled=disabled[i]);busy=false;updateButtons()}
 }
 function updateButtons(){
  $('report-export').disabled=!report;$('pivot-export').disabled=!pivotResult;$('pivot-delete').disabled=!configId
 }
 function clearResults(){report=null;pivotResult=null;pivotUsed=null;drillRequest=null;for(const id of ['report-result','drill-result','pivot-result','pivot-totals'])$(id).replaceChildren();for(const id of ['report-summary','drill-summary','pivot-summary'])$(id).textContent='';$('drill-panel').hidden=true;updateButtons()}
 function table(headers,rows,click){
  const t=el('table'),head=el('thead'),tr=el('tr');for(const h of headers)tr.append(el('th',h));head.append(tr);t.append(head);const body=el('tbody')
  rows.forEach((row,i)=>{const r=el('tr');row.forEach((v,j)=>{const td=el('td');if(click&&j>0&&typeof v==='number'&&v>0){const b=el('button',String(v));b.onclick=()=>action(()=>click(i,j-1));td.append(b)}else td.textContent=v??'';r.append(td)});body.append(r)});t.append(body);return t
 }
 function download(data){
  const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=el('a');a.href=url;a.download=data.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 async function runReport(){
  report=null;$('drill-panel').hidden=true;drillRequest=null
  const value=await api('report',{reportId:$('analysis-report').value});report=value
  $('report-summary').textContent=`${value.schoolName} · ${value.name} · 本报表统计记录 ${value.dataCount} 条 · ${new Date(value.generatedAt).toLocaleString()}${value.unknownStatusRows?'；主表有 '+value.unknownStatusRows+' 条人员状态未填，未计入固定报表':''}`
  $('report-result').replaceChildren(table(['项目',...value.columns.map(c=>c.label)],value.rows.map(r=>['　'.repeat(r.indent)+r.label,...value.columns.map(c=>r.values[c.key]??'')]),async(i,j)=>{
   const row=value.rows[i];if(row.isSectionHeader)return
   drillRequest={reportId:value.id,rowIndex:i,columnKey:value.columns[j].key,sourceVersion:value.sourceVersion}
   const detail=await api('drill',drillRequest)
   $('drill-panel').hidden=false;$('drill-summary').textContent=`${detail.filterDesc} · ${detail.totalRows} 人`;$('drill-result').replaceChildren(table(detail.fields,detail.rows.map(r=>detail.fields.map(f=>r[f]))))
  }))
 }
 function options(values,labels,current,change,label){const select=el('select');select.setAttribute('aria-label',label);for(const v of values){const o=el('option',labels?.[v]||v);o.value=v;select.append(o)}select.value=current;select.onchange=()=>{change(select.value);invalidatePivot()};return select}
 function invalidatePivot(){pivotResult=null;pivotUsed=null;$('pivot-result').replaceChildren();$('pivot-totals').replaceChildren();$('pivot-summary').textContent='条件已变化，请运行统计';updateButtons()}
 function renderDraft(){
  $('pivot-name').value=draft.name
  for(const flag of ['showRowSubtotal','showRowGrandTotal','showColumnGrandTotal'])$(flag).checked=draft[flag]
  for(const key of ['rows','columns','values','filters']){
   const zone=$('pivot-'+key);zone.replaceChildren()
   draft[key].forEach((item,index)=>{
    const r=el('div');r.className='analysis-editor-row';r.append(options(catalog.fields,null,item.fieldName,v=>item.fieldName=v,'字段'))
    if(key==='values'){
     r.append(options(catalog.aggregations,aggLabels,item.agg,v=>item.agg=v,'统计方式'))
     const input=el('input');input.placeholder='指标名称';input.setAttribute('aria-label','指标名称');input.maxLength=100;input.value=item.alias||'';input.oninput=()=>{item.alias=input.value;invalidatePivot()};r.append(input)
    }
    if(key==='filters'){
     r.append(options(catalog.operations,opLabels,item.op,v=>{item.op=v;renderDraft()},'筛选方式'))
     if(!['is_null','not_null'].includes(item.op)){const input=el('input');input.placeholder=item.op==='between'?'起值,止值':'多个值用逗号分隔';input.setAttribute('aria-label','筛选值');input.value=item.values.join(',');input.oninput=()=>{item.values=['in','between'].includes(item.op)?input.value.split(',').map(s=>s.trim()):[input.value];invalidatePivot()};r.append(input)}
    }
    const remove=el('button','移除');remove.onclick=()=>{draft[key].splice(index,1);renderDraft();invalidatePivot()};r.append(remove);zone.append(r)
   })
  }
  updateButtons()
 }
 async function listConfigs(){const items=await api('configs'),select=$('pivot-configs');select.replaceChildren();const first=el('option','新方案');first.value='';select.append(first);for(const item of items){const o=el('option',item.name);o.value=item.id;select.append(o)}select.value=configId}
 async function refreshSchool(){
  clearResults();draft=empty();configId='';revision=undefined
  $('back-hr').href='hr.html?school_id='+encodeURIComponent(school.id)
  catalog=await api('catalog');const select=$('analysis-report');select.replaceChildren()
  for(const category of [...new Set(catalog.reports.map(r=>r.category))]){const group=el('optgroup');group.label=category;for(const r of catalog.reports.filter(r=>r.category===category)){const o=el('option',r.name);o.value=r.id;group.append(o)}select.append(group)}
  renderDraft();await listConfigs();await runReport()
 }
 for(const tab of ['reports','pivot'])$('tab-'+tab).onclick=()=>{for(const name of ['reports','pivot']){$(name+'-panel').hidden=name!==tab;$('tab-'+name).setAttribute('aria-pressed',String(name===tab))}}
 $('report-run').onclick=()=>action(runReport);$('analysis-report').onchange=()=>action(runReport)
 $('report-export').onclick=()=>action(async()=>download(await api('report-export',{reportId:report.id,sourceVersion:report.sourceVersion})))
 $('drill-export').onclick=()=>action(async()=>download(await api('drill-export',drillRequest)))
 $('drill-close').onclick=()=>{$('drill-panel').hidden=true;drillRequest=null}
 $('pivot-name').oninput=()=>{draft.name=$('pivot-name').value;invalidatePivot()}
 for(const flag of ['showRowSubtotal','showRowGrandTotal','showColumnGrandTotal'])$(flag).onchange=()=>{draft[flag]=$(flag).checked;invalidatePivot()}
 for(const key of ['rows','columns','values','filters'])$('add-'+key).onclick=()=>{
  const max={rows:4,columns:4,values:8,filters:20}[key];if(draft[key].length>=max){message('该类字段已达到数量上限');return}
  draft[key].push({worksheetId:catalog.sourceId,fieldName:catalog.fields[0],...(key==='values'?{agg:'count',alias:''}:key==='filters'?{op:'eq',values:['']}:{})});renderDraft();invalidatePivot()
 }
 $('pivot-new').onclick=()=>{draft=empty();configId='';revision=undefined;$('pivot-configs').value='';renderDraft();invalidatePivot()}
 $('pivot-configs').onchange=()=>action(async()=>{const id=$('pivot-configs').value;if(!id){$('pivot-new').onclick();return}const saved=await api('config?id='+encodeURIComponent(id));configId=saved.id;revision=saved.revision;draft=saved.config;renderDraft();invalidatePivot()})
 $('pivot-save').onclick=()=>action(async()=>{const saved=await api('config-save',{id:configId||undefined,revision,config:draft});configId=saved.id;revision=saved.revision;await listConfigs()})
 $('pivot-delete').onclick=()=>action(async()=>{if(!confirm('删除当前账号的这个透视方案？不会删除人事资料。'))return;await api('config-delete',{id:configId,revision});$('pivot-new').onclick();await listConfigs()})
 $('pivot-run').onclick=()=>action(async()=>{
  const config=JSON.parse(JSON.stringify(draft)),result=await api('pivot',{config});pivotResult=result;pivotUsed=config
  $('pivot-summary').textContent=`${result.schoolName} · ${result.totalRows} 行 · ${new Date(result.generatedAt).toLocaleString()}${result.limited?'；达到5000行上限，请缩小筛选范围':''}`
  const show=r=>{const h=[...r.rowDimensions,...r.columnDimensions,...r.valueAliases];return table(h,r.rows.map(row=>h.map(k=>row[k])))}
  $('pivot-result').replaceChildren(show(result));$('pivot-totals').replaceChildren();for(const total of result.totals){const section=el('section'),scroll=el('div');scroll.className='analysis-scroll';scroll.append(show(total));section.append(el('h3',total.label),scroll);$('pivot-totals').append(section)}
 })
 $('pivot-export').onclick=()=>action(async()=>download(await api('pivot-export',{config:pivotUsed,sourceVersion:pivotResult.sourceVersion})))
 $('analysis-school').onchange=()=>action(async()=>{school=context.schools.find(s=>String(s.id)===$('analysis-school').value);await refreshSchool()})
 window.addEventListener('pagehide',clearResults)
 action(async()=>{
  context=await api('context');if(context.user.must_change_password){location.replace('hr.html');return}
  if(!context.schools.length){message('当前账号没有可访问的人事单位');return}
  const select=$('analysis-school');for(const s of context.schools){const o=el('option',s.school_name);o.value=s.id;select.append(o)}
  school=context.schools.find(s=>String(s.id)===new URLSearchParams(location.search).get('school_id'))||context.schools[0];select.value=school.id
  $('analysis-identity').textContent=context.user.display_name||context.user.username;$('analysis-workspace').hidden=false;await refreshSchool()
 })
})()
