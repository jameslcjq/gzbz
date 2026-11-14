const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
let Database;try{Database=require('node:sqlite').DatabaseSync}catch{Database=require('better-sqlite3')}
const {createHrWorksheets}=require('./hr-worksheets'),{hrTables,hrValues,parseHrExchange}=require('./hr-worksheet-rules.cjs')
const db=new Database(':memory:')
db.exec('CREATE TABLE hr_events(id INTEGER PRIMARY KEY,school_id INTEGER,action TEXT,actor_name TEXT,created_at TEXT,detail_json TEXT)')
const fail=(m,s)=>{const e=Error(m);e.status=s;throw e}, transaction=fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
const service=createHrWorksheets({db,fail,transaction,schoolAccounts:{fiscalCode:s=>s.school_code},event:(u,s,id,action,d)=>db.prepare('INSERT INTO hr_events(school_id,action,actor_name,created_at,detail_json) VALUES(?,?,?,?,?)').run(s,action,u.username,new Date().toISOString(),JSON.stringify(d))})
const school={id:1,school_code:'999991',school_name:'虚构学校'},admin={school,canManage:true,role:'admin'},hr={school,canManage:false,role:'hr'},finance={school,canManage:false,role:'finance'},user={id:1,username:'fixture'}
const call=(path,body,a=admin,query='')=>service.handle('/api/hr/'+path,body?'POST':'GET',body,new URL('http://fixture/?'+query),user,a)
const row=(table,extra={})=>({table,uid:'fixture-'+randomUUID(),base:null,values:hrValues(table,{[hrTables.find(t=>t.name===table).identity]:'FICTIONAL-A',姓名:'虚构甲',...extra})})
try{
 assert.equal(call('tables').length,7);assert.equal(call('tables').reduce((n,t)=>n+t.fields.length,0),99)
 const pkg={format:'gongzi.hr-worksheets',version:1,schoolCode:school.school_code,schoolName:school.school_name,rows:hrTables.map(t=>row(t.name))}
 const stage=call('rows/import-preview',pkg);assert.equal(call('rows',null,admin,'table=人事信息').total,0,'预览不写业务表')
 assert.equal(call('rows/import-apply',{id:stage.id}).inserted,7)
 assert.equal(call('rows/export').rows.length,7)
 assert.throws(()=>call('rows/import-apply',{id:stage.id}))
 const old=call('rows',null,hr,'table=人事信息').rows[0]
 assert.throws(()=>call('rows',{...old,values:{...old.values,薪级:'15'}},hr),/不能修改/)
 assert.throws(()=>call('rows',{...old,values:{...old.values,职称:'高级'}},finance),/不能修改/)
 call('rows',{...old,values:{...old.values,职称:'高级'}},hr)
 assert.throws(()=>call('rows',{...old,values:{...old.values,职称:'中级'}},hr),/已修改/)
 assert.throws(()=>call('rows',{table:'教职工学历',values:{教职工身份证号:'MISSING',姓名:'其他'}},hr),/关联/)
 call('rows',{table:'教职工学历',values:{教职工身份证号:'FICTIONAL-A',姓名:'虚构甲',学历:'本科'}},hr)
 assert.equal(call('rows',null,hr,'table=教职工学历').total,2,'一人多条学历保留')
 assert.equal(call('rows',null,{...admin,school:{...school,id:2}},'table=人事信息').total,0)
 assert.throws(()=>call('rows/import-preview',{...pkg,schoolCode:'999992'}),/学校/)
 assert.throws(()=>parseHrExchange({...pkg,rows:[pkg.rows[0],pkg.rows[0]]}),/重复/)
 const snapshot=call('rows/export');snapshot.rows=snapshot.rows.map(r=>({...r,base:r.values}))
 const ack=call('rows/import-preview',snapshot);call('rows/import-apply',{id:ack.id})
 assert.deepEqual(call('rows/export').rows.map(r=>r.base),snapshot.rows.map(r=>r.values),'回传桌面快照刷新下一轮原值')
 const next=call('rows/import-preview',snapshot),current=call('rows',null,hr,'table=人事信息').rows[0]
 call('rows',{...current,values:{...current.values,备注:'预览后变更'}},hr)
 assert.throws(()=>call('rows/import-apply',{id:next.id}),/修改|变化/)
 const excelSnapshot=call('rows/excel-export'),target=excelSnapshot.rows.find(r=>r.table==='人事信息')
 const excelInput={format:'gongzi.hr-excel',version:1,purpose:'edit',schoolCode:school.school_code,schoolName:school.school_name,rows:[{...target,values:{...target.values,备注:'Excel编辑'}}]}
 const excelStage=call('rows/excel-preview',excelInput,hr)
 assert.equal(excelStage.updated,1);assert.equal(call('rows',null,hr,'table=人事信息').rows[0].values.备注,'预览后变更')
 const baseBefore=call('rows/export').rows.find(r=>r.uid===target.uid).base
 call('rows/import-apply',{id:excelStage.id},hr)
 assert.deepEqual(call('rows/export').rows.find(r=>r.uid===target.uid).base,baseBefore,'Excel回导不能伪装成桌面基线确认')
 assert.equal(call('rows',null,hr,'table=人事信息').rows[0].values.备注,'Excel编辑')
 assert.match(call('rows/excel-preview',excelInput,hr).errors[0].message,/版本已变化/)
 const fresh=call('rows/excel-export').rows.find(r=>r.uid===target.uid)
 assert.match(call('rows/excel-preview',{...excelInput,rows:[{...fresh,values:{...fresh.values,薪级:15}}]},hr).errors[0].message,/不能修改/)
 assert.match(call('rows/excel-preview',{...excelInput,rows:[{...fresh,values:{...fresh.values,姓名:'其他人'}}]},hr).errors[0].message,/身份/)
 assert.match(call('rows/excel-preview',{...excelInput,rows:[fresh,fresh]},hr).errors[0].message,/重复/)
 const stale=call('rows/excel-preview',{...excelInput,rows:[{...fresh,values:{...fresh.values,备注:'下一次'}}]},hr)
 call('rows',{...fresh,values:{...fresh.values,备注:'预览后再次变更'}},hr)
 assert.throws(()=>call('rows/import-apply',{id:stale.id},hr),/修改|变化/)
 assert.throws(()=>call('rows/excel-preview',{...excelInput,schoolCode:'999992'},hr),/学校/)
 const latest=call('rows/excel-export').rows.find(r=>r.uid===target.uid)
 const roleStage=call('rows/excel-preview',{...excelInput,rows:[{...latest,values:{...latest.values,备注:'权限检查'}}]},hr)
 assert.throws(()=>call('rows/import-apply',{id:roleStage.id},finance),/不能修改/,'确认时重新核验岗位')
 const addInput={...excelInput,rows:[{table:'教职工学历',uid:null,revision:0,values:hrValues('教职工学历',{教职工身份证号:latest.values.身份证号码,姓名:latest.values.姓名,学历:'硕士研究生'})}]}
 const addStage=call('rows/excel-preview',addInput,hr);assert.equal(addStage.inserted,1);call('rows/import-apply',{id:addStage.id},hr)
 assert.equal(call('rows',null,hr,'table=教职工学历').total,3,'Excel新增子表记录不覆盖其他学历')
 assert.throws(()=>call('rows/import-apply',{id:addStage.id},hr),/已经导入/)
 const legacyMain=call('rows/excel-export').rows.find(r=>r.uid===target.uid)
 const legacyInput={...excelInput,purpose:'legacy',rows:[{table:legacyMain.table,uid:null,revision:0,values:{...legacyMain.values,备注:'旧模板核实修改'}}]}
 const legacyStage=call('rows/excel-preview',legacyInput,hr);assert.equal(legacyStage.updated,1);assert.equal(legacyStage.rows[0].uid,target.uid)
 call('rows/import-apply',{id:legacyStage.id},hr)
 assert.equal(call('rows',null,hr,'table=人事信息').total,1,'旧模板匹配既有人，不重复新增')
 const ambiguous={...legacyInput,rows:[{table:'教职工学历',uid:null,revision:0,values:{...addInput.rows[0].values,学历:'博士'}}]}
 assert.match(call('rows/excel-preview',ambiguous,hr).errors[0].message,/无法唯一/)
 assert.match(call('rows/excel-preview',{...legacyInput,rows:[legacyInput.rows[0],legacyInput.rows[0]]},hr).errors[0].message,/重复/)
 assert.ok(call('rows/history').length>0)
 console.log('PASS: seven tables/99 fields, staged import, school and field isolation, identity linkage, multiple child rows, stale writes, baseline acknowledgement, audit')
}finally{db.close()}
