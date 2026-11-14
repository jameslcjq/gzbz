const crypto=require('node:crypto')
const createEngine=require('./hr-analytics-engine.cjs')
const XLSX=require('./hr-analytics-xlsx.cjs')
const {hrTables}=require('./hr-worksheet-rules.cjs')
const sourceId='local-hr-info',bank='工资卡卡号'
const primary=hrTables.find(t=>t.name==='人事信息')
const quote=name=>'"'+name.replace(/"/g,'""')+'"'
const aggregations=['sum','count','count_distinct','avg','max','min']
const operations=['eq','ne','contains','is_null','not_null','between','in']
function createHrAnalytics({db,fail,event,transaction,profileSnapshot}){
 db.exec(`CREATE TABLE IF NOT EXISTS hr_analysis_configs(
  id TEXT PRIMARY KEY,school_id INTEGER NOT NULL,user_id INTEGER NOT NULL,name TEXT NOT NULL,
  config_json TEXT NOT NULL,revision INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS hr_analysis_configs_owner ON hr_analysis_configs(school_id,user_id);`)
 const canBank=a=>a.canManage||['finance','hr_finance'].includes(a.role)
 const fields=a=>primary.fields.filter(f=>f!==bank||canBank(a))
 const owned=(id,user,a)=>db.prepare('SELECT * FROM hr_analysis_configs WHERE id=? AND school_id=? AND user_id=?').get(id,a.school.id,user.id)
 function config(value,a){
  if(!value||typeof value!=='object'||Array.isArray(value))fail('透视方案无效')
  if(typeof value.name!=='string'||!value.name.trim()||value.name.length>100)fail('请填写100字以内的方案名称')
  if(value.primaryWorksheetId!==sourceId||!Array.isArray(value.joins)||value.joins.length)fail('统计分析仅支持本校人事信息主表')
  const allowed=fields(a)
  const list=(key,max)=>{
   if(!Array.isArray(value[key])||value[key].length>max)fail('透视字段数量无效')
   return value[key].map(item=>{
    if(!item||item.worksheetId!==sourceId||!allowed.includes(item.fieldName))fail('字段不存在或当前岗位无权使用',403)
    const out={worksheetId:sourceId,fieldName:item.fieldName}
    if(key==='values'){
     if(!aggregations.includes(item.agg))fail('统计方式无效')
     if(item.alias!==undefined&&(typeof item.alias!=='string'||item.alias.length>100))fail('指标名称无效')
     Object.assign(out,{agg:item.agg,alias:item.alias?.trim()||undefined})
    }
    if(key==='filters'){
     if(!operations.includes(item.op)||!Array.isArray(item.values)||item.values.length>100||item.values.some(v=>typeof v!=='string'||v.length>500))fail('筛选条件无效')
     const n=item.values.length
     if(['eq','ne','contains'].includes(item.op)&&n!==1||item.op==='between'&&n!==2||item.op==='in'&&n===0)fail('请完整填写筛选值')
     Object.assign(out,{op:item.op,values:item.values})
    }
    return out
   })
  }
  const result={name:value.name.trim(),primaryWorksheetId:sourceId,joins:[],rows:list('rows',4),columns:list('columns',4),values:list('values',8),filters:list('filters',20)}
  if(!result.values.length)fail('至少选择一个统计指标')
  const aliases=result.values.map((v,i)=>v.alias||`${v.agg}_${v.fieldName}_${i}`)
  const dimensions=[...result.rows,...result.columns].map(d=>d.fieldName)
  if(new Set(dimensions).size!==dimensions.length||new Set([...dimensions,...aliases]).size!==dimensions.length+aliases.length)fail('维度或指标名称重复，请调整')
  for(const key of ['showRowSubtotal','showRowGrandTotal','showColumnGrandTotal']){
   if(typeof value[key]!=='boolean')fail('汇总选项无效')
   result[key]=value[key]
  }
  return result
 }
 function snapshot(a,user){
  const records=profileSnapshot?.(a,user)??db.prepare("SELECT table_name,uid,values_json,revision FROM hr_worksheet_rows WHERE school_id=? AND table_name IN ('人事信息','教职工学历') ORDER BY table_name,uid").all(a.school.id)
  const version=crypto.createHash('sha256').update(JSON.stringify([new Date().toLocaleDateString('en-CA'),records])).digest('hex')
  const Database=Number(process.versions.node.split('.')[0])>=22?require('node:sqlite').DatabaseSync:require('better-sqlite3')
  const memory=new Database(':memory:')
  try{
   for(const table of hrTables.filter(t=>['人事信息','教职工学历'].includes(t.name))){
    const columns=table.fields.filter(f=>f!==bank||canBank(a))
    memory.exec(`CREATE TABLE ${quote(table.name)} (id INTEGER PRIMARY KEY,${columns.map(f=>quote(f)).join(',')})`)
    const insert=memory.prepare(`INSERT INTO ${quote(table.name)} (${columns.map(quote).join(',')}) VALUES (${columns.map(()=>'?').join(',')})`)
    for(const record of records.filter(r=>r.table_name===table.name)){
     const values=JSON.parse(record.values_json)
     insert.run(...columns.map(f=>values[f]??null))
    }
   }
   memory.exec('PRAGMA query_only=ON')
   const runtime={db:memory,worksheets:[{worksheetId:sourceId,name:'人事信息',fields:fields(a).map(name=>({name,fieldId:name}))}],output:null}
   const sourceRows=records.filter(r=>r.table_name==='人事信息')
   return {version,memory,runtime,engine:createEngine(runtime),sourceRows:sourceRows.length,unknownStatusRows:sourceRows.filter(r=>!String(JSON.parse(r.values_json)['人员状态']??'').trim()).length}
  }catch(error){memory.close();throw error}
 }
 const publicReport=r=>({...r,rows:r.rows.map(({filter,...row})=>row)})
 function download(book,name){return {filename:name,base64:XLSX.write(book,{type:'buffer',bookType:'xlsx'}).toString('base64')}}
 function workbook(title,headers,rows,description){
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([[title],[description],headers,...rows]),'统计结果');return book
 }
 async function handle(path,method,body,url,user,a){
  const route=path.slice('/api/hr/analysis/'.length)
  if(route==='catalog'&&method==='GET')return {reports:createEngine({}).STAT_REPORT_DEFS,fields:fields(a),aggregations,operations,sourceId,schoolName:a.school.school_name}
  if(route==='configs'&&method==='GET')return db.prepare('SELECT id,name,revision,created_at,updated_at FROM hr_analysis_configs WHERE school_id=? AND user_id=? ORDER BY updated_at DESC,id').all(a.school.id,user.id)
  if(route==='config'&&method==='GET'){
   const row=owned(url.searchParams.get('id'),user,a);if(!row)fail('方案不存在或无权访问',404)
   return {...row,config:config(JSON.parse(row.config_json),a),config_json:undefined}
  }
  if(['config-save','config-delete'].includes(route)&&method==='POST')return transaction(()=>{
   const old=body.id?owned(body.id,user,a):null
   if(body.id&&!old)fail('方案不存在或无权访问',404)
   if(old&&body.revision!==old.revision)fail('方案已变化，请重新打开后操作',409)
   if(route==='config-delete'){
    if(!old)fail('请先选择方案')
    db.prepare('DELETE FROM hr_analysis_configs WHERE id=? AND school_id=? AND user_id=?').run(old.id,a.school.id,user.id)
    event(user,a.school.id,null,'analysis-config-delete',{id:old.id,revision:old.revision});return {deleted:true}
   }
   const value=config(body.config,a),id=old?.id||crypto.randomUUID(),now=new Date().toISOString(),revision=(old?.revision||0)+1
   if(old)db.prepare('UPDATE hr_analysis_configs SET name=?,config_json=?,revision=?,updated_at=? WHERE id=?').run(value.name,JSON.stringify(value),revision,now,id)
   else db.prepare('INSERT INTO hr_analysis_configs VALUES(?,?,?,?,?,?,?,?)').run(id,a.school.id,user.id,value.name,JSON.stringify(value),revision,now,now)
   event(user,a.school.id,null,'analysis-config-save',{id,revision});return {id,revision,config:value}
  })
  if(method!=='POST'||!['report','drill','report-export','drill-export','pivot','pivot-export'].includes(route))fail('统计接口不存在',404)
  const s=snapshot(a,user)
  try{
   if(body.sourceVersion&&body.sourceVersion!==s.version)fail('人事资料已变化，请重新统计后查看或导出',409)
   const meta={sourceVersion:s.version,schoolName:a.school.school_name,generatedAt:new Date().toISOString(),sourceRows:s.sourceRows,unknownStatusRows:s.unknownStatusRows}
   if(route.startsWith('pivot')){
    const value=config(body.config,a),result=await s.engine.runPivot(value),totals=[]
    const add=async(label,rows,columns)=>totals.push({label,...await s.engine.runPivot({...value,rows,columns})})
    if(value.showRowGrandTotal&&value.columns.length)await add('行合计',value.rows,[])
    if(value.showColumnGrandTotal&&value.rows.length)await add('列合计',[],value.columns)
    if(value.showRowGrandTotal||value.showColumnGrandTotal)await add('总计',[],[])
    if(value.showRowSubtotal)for(let i=1;i<value.rows.length;i++)await add('小计：'+value.rows.slice(0,i).map(d=>d.fieldName).join(' / '),value.rows.slice(0,i),value.columns)
    const output={...result,...meta,totals,limited:result.rows.length===5000}
    if(route==='pivot')return output
    const headers=[...result.rowDimensions,...result.columnDimensions,...result.valueAliases]
    const book=workbook(value.name,headers,result.rows.map(r=>headers.map(h=>r[h]??null)),a.school.school_name+'；来源：人事信息，按自定义条件查询'+(output.limited?'；已达5000行上限，请缩小范围':''))
    for(const [i,t] of totals.entries()){
     const h=[...t.rowDimensions,...t.columnDimensions,...t.valueAliases]
     XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([[t.label],h,...t.rows.map(r=>h.map(k=>r[k]??null))]),'汇总'+(i+1))
    }
    return {...download(book,value.name+'.xlsx'),...meta}
   }
   if(typeof body.reportId!=='string'||!s.engine.STAT_REPORT_DEFS.some(r=>r.id===body.reportId))fail('统计报表不存在')
   const result=await s.engine.runStatReport(body.reportId)
   if(route==='report')return {...publicReport(result),...meta}
   if(route==='report-export'){
    await s.engine.exportStatReport(result)
    return {filename:s.runtime.output.name,base64:s.runtime.output.bytes.toString('base64'),...meta}
   }
   if(!body.sourceVersion)fail('请先生成统计报表')
   const row=result.rows[body.rowIndex],column=result.columns.find(c=>c.key===body.columnKey)
   if(!Number.isInteger(body.rowIndex)||!row||!column||row.isSectionHeader)fail('请选择有效统计单元格')
   const detail=await s.engine.drillStatReport(row.filter||[],row.filterDesc||row.label,column.key,column.label)
   if(detail.totalRows!==Number(row.values[column.key]??0))fail('该统计格与明细口径不一致，暂不能导出，请联系管理员核对',409)
   if(route==='drill')return {...detail,...meta}
   return {...download(workbook(result.name+' 明细',detail.fields,detail.rows.map(r=>detail.fields.map(f=>r[f]??null)),a.school.school_name+'；'+detail.filterDesc),result.name+'-明细.xlsx'),...meta}
  }finally{s.memory.close()}
 }
 return {handle}
}
module.exports={createHrAnalytics}
