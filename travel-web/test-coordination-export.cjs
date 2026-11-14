const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),XLSX=require('../app/node_modules/xlsx')
const fixture=require('./tests/fixtures/coordination-report.json'),excel=require('./hr-excel-source.cjs')
const {createHrCollaboration}=require('./hr-collaboration'),{createHrPeople}=require('./hr-people'),{createHrCoordination}=require('./hr-coordination')
const db=new DatabaseSync(':memory:'),fail=(message,status)=>{throw Object.assign(Error(message),{status})}
const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
createHrCollaboration({db})
const people=createHrPeople({db,fail,transaction}),coord=createHrCoordination({db,fail,transaction,people,schoolAccounts:{fiscalCode:s=>s.school_code}})
const access={school:fixture.school,role:'admin',canManage:true,canReview:true},user={id:91,username:'fixture-admin'}
db.prepare('INSERT INTO hr_people VALUES(?,?,?,?,1,?,?,?)').run(91,'fixture-person',fixture.identity,fixture.name,'fixture','2026-01-01','2026-01-01')
const call=(route,body,a=access,query='')=>coord.handle('/api/hr/'+route,body?'POST':'GET',body,new URL('http://fixture/?'+query),user,a)
let first
for(let i=0;i<501;i++){
 const r=call('differences',{person_uid:'fixture-person',period:'2026-01',item_key:'虚构项目'+i,source_generated_at:'2026-01-01T00:00:00Z',source:fixture.source,description:'=1+1'})
 if(i===0)first=r
}
call('coordination',{difference_id:first.id,base_fingerprint:first.fingerprint,expected_events:0,kind:'decision',decision:'correct',responsible_department:'both',execution_period:'2026-02',reason:'虚构决定'})
const before=db.prepare('SELECT total_changes() n').get().n
assert.equal(call('differences').length,500)
const records=call('differences',null,access,'export=all')
assert.equal(records.length,501,'R-HR-20261114-EXPORT: full export must include oldest records beyond the list limit')
assert.deepEqual(call('differences',null,{...access,school:{...fixture.school,id:92}},'export=all'),[])
const snapshot={schoolCode:fixture.school.school_code,schoolName:fixture.school.school_name,generatedAt:'2026-11-14T00:00:00Z',people:[{person_uid:'fixture-person',current_name:fixture.name,current_identity:fixture.identity}],records}
const book=XLSX.read(excel.writeCoordination(snapshot),{type:'array'})
assert.deepEqual(book.SheetNames,['文件说明','差异核对','协调留痕'])
const rows=XLSX.utils.sheet_to_json(book.Sheets['差异核对'])
assert.equal(rows.length,501);assert.equal(rows[0]['证件号码'],fixture.identity)
assert.equal(rows[0]['人事来源版本'],'HR-1');assert.equal(rows[0]['工资来源版本'],'SAL-1')
assert.equal(rows[0]['差异说明'],'=1+1');assert.equal(rows.at(-1)['处理状态'],'待部门落实')
const events=XLSX.utils.sheet_to_json(book.Sheets['协调留痕'])
assert.equal(events.length,1);assert.equal(events[0]['责任部门'],'人事及财务');assert.equal(events[0]['落实月份'],'2026-02')
assert.equal(events[0]['说明及依据'],'虚构决定');assert.equal(events[0]['操作账号'],'fixture-admin')
for(const sheet of Object.values(book.Sheets))for(const [key,cell] of Object.entries(sheet))if(!key.startsWith('!'))assert.equal(cell.f,undefined)
assert.throws(()=>excel.read(excel.writeCoordination(snapshot),[]),/仅编辑回导/)
assert.equal(db.prepare('SELECT total_changes() n').get().n,before,'export must not write business records')
// R-HR-20261114-BASIS: approved evidence changes must reopen an old conclusion.
const standard={valid_from_period:'202601',valid_to_period:'202612',version_code:'fixture-v1',rates:[{level:7,amount_cents:100}]}
const insert=db.prepare("INSERT INTO hr_submissions(id,school_id,kind,data_json,status,revision,submitted_by,submitted_name,submitted_at) VALUES(?,?,?,?,'approved',1,91,'fixture','2026-01-01')")
insert.run('other-school',92,'standard',JSON.stringify(standard))
assert.equal(call('differences',null,access,'export=all').at(-1).state,'待部门落实')
insert.run('future-standard',91,'standard',JSON.stringify({...standard,valid_from_period:'202701',valid_to_period:''}))
assert.equal(call('differences',null,access,'export=all').at(-1).state,'待部门落实')
insert.run('current-standard',91,'standard',JSON.stringify(standard))
assert.equal(call('differences',null,access,'export=all').at(-1).state,'须重新核对')
assert.throws(()=>call('coordination',{difference_id:first.id,base_fingerprint:first.fingerprint,expected_events:1,kind:'note',reason:'不能继续沿用旧依据'}),/资料或协调/)
const current=call('differences',{person_uid:'fixture-person',period:'2026-01',item_key:'重新核对',source_generated_at:'2026-01-01T00:00:00Z',source:fixture.source,description:'重新核对'})
assert.equal(current.state,'待协调')
const fs=require('node:fs'),readFile=fs.readFileSync,rulesPath=require.resolve('./hr-evidence-rules.cjs')
let newerRules
try{
 fs.readFileSync=(file,...args)=>file===rulesPath?Buffer.concat([readFile(file,...args),Buffer.from('\n// fixture rule revision')]):readFile(file,...args)
 newerRules=createHrCoordination({db,fail,transaction,people,schoolAccounts:{fiscalCode:s=>s.school_code}})
}finally{fs.readFileSync=readFile}
assert.equal(newerRules.handle('/api/hr/differences','GET',null,new URL('http://fixture/'),user,access)[0].state,'须重新核对','changed deployed rules invalidate prior snapshots')
const legacySource={...current.source};delete legacySource.evidenceFingerprint
db.prepare('INSERT INTO hr_difference_snapshots SELECT ?,school_id,person_uid,period,?, ?,result_json,?,source_generated_at,received_at,revision FROM hr_difference_snapshots WHERE id=?').run('legacy-fixture','旧依据快照',JSON.stringify(legacySource),'legacy-fingerprint',current.id)
assert.equal(call('differences')[0].state,'须重新核对','old records remain readable but must be reviewed again')
const audit={format:'gongzi.hr-grade-audit',version:1,schoolCode:fixture.school.school_code,schoolName:fixture.school.school_name,period:{year:2026,month:1},generatedAt:'2026-01-01T00:00:00Z',rows:[{identity:fixture.identity,name:fixture.name,hr:[],salary:[],observation:'虚构核对',reasons:[]}]}
const staged=call('differences/import-preview',audit)
db.prepare("UPDATE hr_submissions SET revision=revision+1 WHERE id='current-standard'").run()
assert.throws(()=>call('differences/import-apply',{id:staged.id}),/岗位标准已变化/)
db.close();console.log('PASS: full 501-row coordination Excel, school isolation, metadata, history, text precision and read-only export')
