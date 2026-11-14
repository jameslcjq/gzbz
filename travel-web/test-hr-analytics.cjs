const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const Database=Number(process.versions.node.split('.')[0])>=22?require('node:sqlite').DatabaseSync:require('better-sqlite3')
const {createHrAnalytics}=require('./hr-analytics'),XLSX=require('./hr-analytics-xlsx.cjs')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hr-analysis-')),db=new Database(path.join(dir,'fixture.sqlite'))
db.exec('CREATE TABLE hr_worksheet_rows(school_id INTEGER,table_name TEXT,uid TEXT,values_json TEXT,revision INTEGER)')
const insert=db.prepare('INSERT INTO hr_worksheet_rows VALUES(?,?,?,?,1)')
const fixtures=require('./tests/fixtures/hr-analytics.json')
fixtures.forEach((v,i)=>insert.run(1,'人事信息','p'+i,JSON.stringify(v)))
insert.run(1,'教职工学历','e1',JSON.stringify({教职工身份证号:'FICTION-A',学历类别:'最高学历',学历:'硕士'}))
insert.run(2,'人事信息','other',JSON.stringify({姓名:'他校绝不能泄漏',身份证号码:'OTHER',人员状态:'在职'}))
const fail=(m,status=400)=>{throw Object.assign(Error(m),{status})},events=[]
const setup=()=>createHrAnalytics({db,fail,event:(...args)=>events.push(args),transaction:fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}})
let service=setup()
const user={id:1,username:'fixture-hr'},a={school:{id:1,school_name:'虚构学校'},role:'hr',canManage:false}
const call=(route,body,access=a,actor=user)=>service.handle('/api/hr/analysis/'+route.split('?')[0],body?'POST':'GET',body,new URL('http://fixture/?'+(route.split('?')[1]||'')),actor,access)
const config={name:'虚构方案',primaryWorksheetId:'local-hr-info',joins:[],rows:[{worksheetId:'local-hr-info',fieldName:'性别'}],columns:[],values:[{worksheetId:'local-hr-info',fieldName:'薪级',agg:'avg',alias:'平均薪级'}],filters:[{worksheetId:'local-hr-info',fieldName:'人员状态',op:'eq',values:['在职']}],showRowSubtotal:false,showRowGrandTotal:true,showColumnGrandTotal:true}
async function main(){
 const catalog=await call('catalog');assert.equal(catalog.reports.length,17);assert.ok(!catalog.fields.includes('工资卡卡号'))
 const reportFailures=[]
 for(const def of catalog.reports){
  try{
  const report=await call('report',{reportId:def.id});assert.equal(report.dataCount,['gov-5-tech','gov-1201-skilled'].includes(def.id)?1:4)
  for(const [i,row] of report.rows.entries())for(const column of report.columns){
   if(row.isSectionHeader||Number(row.values[column.key])<=0)continue
   const detail=await call('drill',{reportId:def.id,rowIndex:i,columnKey:column.key,sourceVersion:report.sourceVersion}).catch(error=>{error.message=def.id+'/'+row.label+'/'+column.key+': '+error.message;throw error})
   assert.equal(detail.totalRows,row.values[column.key],def.id+'/'+row.label+'/'+column.key)
   assert.ok(!JSON.stringify(detail).includes('他校'))
  }
  const exported=await call('report-export',{reportId:def.id,sourceVersion:report.sourceVersion})
  const book=XLSX.read(Buffer.from(exported.base64,'base64'),{type:'buffer'});assert.equal(book.SheetNames.length,1)
  }catch(error){reportFailures.push(error)}
 }
 const initial=await call('report',{reportId:'by-gender'})
 const changed=await call('report',{reportId:'by-gender'},{...a,school:{id:2,school_name:'另一校'}});assert.equal(changed.dataCount,1)
 const detail=await call('drill',{reportId:'by-gender',rowIndex:0,columnKey:'合计',sourceVersion:initial.sourceVersion});assert.equal(detail.totalRows,4,'跨请求缓存不得串校')
 const out=await call('pivot',{config});assert.equal(out.rows.length,2)
 assert.equal(out.totals.find(t=>t.label==='总计').rows[0]['平均薪级'],20,'总计重新聚合原始记录')
 for(const agg of catalog.aggregations){const c={...config,rows:[],values:[{worksheetId:'local-hr-info',fieldName:'薪级',agg,alias:'值'}]};const r=await call('pivot',{config:c});assert.equal(r.rows[0]['值'],{sum:80,count:4,count_distinct:3,avg:20,max:30,min:10}[agg])}
 for(const [op,values,count] of [['eq',['在职'],4],['ne',['退休'],4],['contains',['职'],4],['is_null',[],0],['not_null',[],5],['in',['在职','退休'],5]]){
  const c={...config,rows:[],values:[{worksheetId:'local-hr-info',fieldName:'姓名',agg:'count',alias:'人数'}],filters:[{worksheetId:'local-hr-info',fieldName:'人员状态',op,values}]};assert.equal((await call('pivot',{config:c})).rows[0]['人数'],count)
 }
 const interval={...config,filters:[{worksheetId:'local-hr-info',fieldName:'薪级',op:'between',values:['10','20']}]};assert.equal((await call('pivot',{config:interval})).rows.length,2)
 const saved=await call('config-save',{config}),savedAgain=await call('config-save',{id:saved.id,revision:saved.revision,config:{...config,name:'更新方案'}})
 await assert.rejects(call('config-save',{id:saved.id,revision:1,config}),e=>e.status===409)
 await assert.rejects(call('config?id='+saved.id,null,a,{id:2}),e=>e.status===404)
 await assert.rejects(call('config?id='+saved.id,null,{...a,school:{id:2}}),e=>e.status===404)
 service=setup();assert.equal((await call('config?id='+saved.id)).revision,2,'重启保留方案')
 await assert.rejects(call('pivot',{config:{...config,rows:[{worksheetId:'local-hr-info',fieldName:'工资卡卡号'}]}}),e=>e.status===403)
 await assert.rejects(call('pivot',{config:{...config,primaryWorksheetId:'工资'}}),/仅支持/)
 const finance={...a,role:'finance'},bankConfig={...config,rows:[{worksheetId:'local-hr-info',fieldName:'工资卡卡号'}]}
 assert.ok(JSON.stringify(await call('pivot',{config:bankConfig},finance)).includes('001234567890000123'))
 const bankFile=await call('pivot-export',{config:bankConfig},finance),bankBook=XLSX.read(Buffer.from(bankFile.base64,'base64'),{type:'buffer'});const bankCell=Object.values(bankBook.Sheets['统计结果']).find(c=>c?.v==='001234567890000123');assert.ok(bankCell);assert.equal(bankCell.t,'s')
 insert.run(1,'人事信息','new',JSON.stringify({姓名:'新增虚构',人员状态:'在职',性别:'女',薪级:40}))
 const weighted=await call('pivot',{config})
 assert.equal(weighted.totals.find(t=>t.label==='总计').rows[0]['平均薪级'],24,'不平均各组平均值')
 const empty=await call('report',{reportId:'by-gender'},{...a,school:{id:3,school_name:'虚构空校'}})
 assert.equal(empty.dataCount,0)
 const exportedDetails=await call('drill-export',{reportId:'by-gender',rowIndex:0,columnKey:'合计',sourceVersion:(await call('report',{reportId:'by-gender'})).sourceVersion})
 const detailBook=XLSX.read(Buffer.from(exportedDetails.base64,'base64'),{type:'buffer'})
 const textCell=Object.values(detailBook.Sheets['统计结果']).find(c=>c?.v==='=虚构文本')
 assert.equal(textCell?.t,'s');assert.equal(textCell.f,undefined,'姓名以等号开头仍为文本')
 await assert.rejects(call('drill',{reportId:'by-gender',rowIndex:0,columnKey:'合计',sourceVersion:initial.sourceVersion}),e=>e.status===409)
 await assert.rejects(call('report-export',{reportId:'by-gender',sourceVersion:initial.sourceVersion}),e=>e.status===409)
 await call('config-delete',{id:saved.id,revision:savedAgain.revision});assert.equal((await call('configs')).length,0)
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hr_worksheet_rows').get().n,8)
 assert.ok(events.length>=3)
 assert.equal(reportFailures.length,0,reportFailures.map(e=>e.message).join('\n'))
 console.log('PASS: 17 real desktop reports and every populated drill cell; six aggregations/seven filters; XLSX; school/field/owner isolation; versions/restart/delete and changed-source rejection')
}
main().finally(()=>db.close()).catch(e=>{console.error(e);process.exitCode=1})
