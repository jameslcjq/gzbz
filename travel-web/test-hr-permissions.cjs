const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const DatabaseSync=Number(process.versions.node.split('.')[0])>=22?require('node:sqlite').DatabaseSync:require('better-sqlite3')
const {createHrCollaboration}=require('./hr-collaboration'),{createHrWorksheets}=require('./hr-worksheets')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'hr-permissions-')),db=new DatabaseSync(path.join(root,'old.sqlite'))
db.exec(`CREATE TABLE hr_roles(user_id INTEGER NOT NULL,school_id INTEGER NOT NULL,role TEXT NOT NULL CHECK(role IN ('hr','finance','none')),created_by TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(user_id,school_id));
  INSERT INTO hr_roles VALUES(1,1,'hr','original-admin','2026-01-01'),(2,1,'finance','original-admin','2026-01-01'),(3,2,'none','original-admin','2026-01-01');`)
const originalRoles=db.prepare('SELECT * FROM hr_roles ORDER BY user_id').all().map(r=>({...r}))
const schoolAccounts={fiscalCode:s=>s.school_code}
createHrCollaboration({db,schoolAccounts})
assert.deepEqual(db.prepare('SELECT * FROM hr_roles ORDER BY user_id').all().map(r=>({...r})),originalRoles,'旧角色、操作人及日期原样迁移')
db.prepare('INSERT INTO hr_roles VALUES(?,?,?,?,?)').run(4,1,'hr_finance','fixture-admin','2026-11-14')
createHrCollaboration({db,schoolAccounts});assert.equal(db.prepare('SELECT count(*) n FROM hr_roles').get().n,4,'重新启动不重复迁移或删除角色')
const transaction=fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}},fail=(m,status)=>{const e=Error(m);e.status=status;throw e}
const service=createHrWorksheets({db,schoolAccounts,transaction,fail,event:(u,school,id,action,detail)=>db.prepare('INSERT INTO hr_events(school_id,actor_id,actor_name,action,detail_json,created_at) VALUES(?,?,?,?,?,?)').run(school,u.id,u.username,action,JSON.stringify(detail),new Date().toISOString())})
const school={id:1,school_code:'999991',school_name:'虚构权限学校'},user={id:1,username:'fixture'},admin={school,canManage:true,role:'admin'},hr={school,role:'hr'},finance={school,role:'finance'},joint={school,role:'hr_finance'}
const call=(route,body,a=admin,q='')=>service.handle('/api/hr/'+route,body?'POST':'GET',body,new URL('http://fixture/?'+q),user,a)
const firstCard='666666666666661234',secondCard='777777777777775678'
call('rows',{table:'人事信息',values:{姓名:'虚构甲',身份证号码:'FICTIONAL-PERMISSION',工资卡卡号:firstCard,备注:'初始'}},admin)
db.exec('UPDATE hr_worksheet_rows SET base_json=values_json')
let row=call('rows',null,finance,'table=人事信息').rows[0]
call('rows',{...row,values:{...row.values,工资卡卡号:secondCard}},finance)
for(const route of ['rows','rows/excel-export','rows/history']){
  const result=call(route,null,hr,'table=人事信息'),json=JSON.stringify(result)
  assert.equal(json.includes(firstCard),false,route+'不得暴露旧卡号');assert.equal(json.includes(secondCard),false,route+'不得暴露新卡号')
  assert.ok(json.includes('****5678'))
}
assert.equal(call('rows/history',null,hr)[0].detail_json,undefined,'历史接口不能另带未遮蔽原始JSON')
assert.equal(call('rows',null,hr,'table=人事信息&q=777777777777').total,0,'查询不能通过未遮蔽内容推测卡号')
assert.equal(call('rows',null,hr,'table=人事信息&q=5678').total,1)
assert.throws(()=>call('rows/export',null,hr),/仅学校管理员/);assert.throws(()=>call('rows/export',null,finance),/仅学校管理员/)
row=call('rows',null,hr,'table=人事信息').rows[0]
call('rows',{...row,values:{...row.values,备注:'人事修改'}},hr)
assert.equal(call('rows',null,finance,'table=人事信息').rows[0].values.工资卡卡号,secondCard,'人事保存不得把遮蔽值写入卡号')
row=call('rows',null,hr,'table=人事信息').rows[0]
assert.throws(()=>call('rows',{...row,values:{...row.values,工资卡卡号:null}},hr),/不能修改/)
const snapshot=call('rows/excel-export',null,hr),input={format:'gongzi.hr-excel',version:1,purpose:'edit',schoolCode:school.school_code,schoolName:school.school_name,rows:snapshot.rows.map(r=>({...r,values:{...r.values,备注:'遮蔽Excel回导'}}))}
assert.match(call('rows/excel-preview',input,finance).errors[0].message,/遮蔽值/,'财务也不能把人事导出的遮蔽卡号写进真字段')
const preview=call('rows/excel-preview',input,hr);assert.equal(preview.errors.length,0);assert.equal(JSON.stringify(preview).includes(secondCard),false)
call('rows/import-apply',{id:preview.id},hr)
assert.equal(call('rows',null,finance,'table=人事信息').rows[0].values.工资卡卡号,secondCard)
row=call('rows',null,joint,'table=人事信息').rows[0]
assert.equal(row.values.工资卡卡号,secondCard)
call('rows',{...row,values:{...row.values,职称:'高级',薪级:20}},joint)
const after=call('rows',null,admin,'table=人事信息').rows[0];assert.equal(after.values.职称,'高级');assert.equal(after.values.薪级,20)
const financial=call('rows/excel-preview',{...input,rows:[{...after,values:{...after.values,工资卡卡号:'888888888888889999'}}]},finance)
assert.equal(financial.errors.length,0);assert.throws(()=>call('rows/import-apply',{id:financial.id},hr),/不能修改/,'预览后撤销财务权限必须拒绝')
assert.equal(call('rows',null,hr,'table=人事信息').rows[0].values.工资卡卡号,'****5678')
const fullPackage=call('rows/export');fullPackage.rows[0].values.工资卡卡号='****5678';assert.throws(()=>call('rows/import-preview',fullPackage),/遮蔽值/,'管理员JSON导入也不能写遮蔽值')
assert.deepEqual(call('rows',null,{...joint,school:{...school,id:2}},'table=人事信息').rows,[])
db.prepare('VACUUM INTO ?').run(path.join(root,'backup.sqlite'));db.close()
const restored=new DatabaseSync(path.join(root,'backup.sqlite'));createHrCollaboration({db:restored,schoolAccounts})
assert.equal(restored.prepare('SELECT role FROM hr_roles WHERE user_id=4').get().role,'hr_finance')
assert.equal(JSON.parse(restored.prepare('SELECT values_json FROM hr_worksheet_rows').get().values_json).工资卡卡号,secondCard)
restored.close();console.log('PASS: old-role migration/restart/restore, masked query/export/history/search, Excel preserve, role revocation, joint ownership and school isolation',root)
