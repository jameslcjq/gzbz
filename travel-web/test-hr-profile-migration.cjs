const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),XLSX=require('../app/node_modules/xlsx')
const {createProfileService}=require('./hr-profile-service.cjs'),{createProfileMigration}=require('./hr-profile-migration.cjs'),{createProfileExchange}=require('./hr-profile-exchange.cjs'),{hash}=require('./hr-profile-rules.cjs')
const db=new DatabaseSync(':memory:'),transaction=fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
require('./hr-collaboration').createHrCollaboration({db})
const service=createProfileService({db,transaction}),migration=createProfileMigration(service),exchange=createProfileExchange(service)
const a={id:1,username:'fixture',schoolId:1,schoolCode:'999991',schoolName:'虚构学校',roles:['hr','finance'],canManage:true}
const add=(table,uid,values)=>db.prepare('INSERT INTO hr_worksheet_rows VALUES(?,?,?,NULL,?,1,?,?)').run(1,table,uid,JSON.stringify(values),'fixture','2026-01-01')
add('人事信息','fixture-primary',{姓名:'虚构甲',身份证号码:'FICTIONAL-A',联系电话:'原电话',工资卡卡号:'001111111111',最高学历:'本科'})
add('在编教职工基本信息','fixture-roster',{姓名:'虚构甲',身份证号码:'FICTIONAL-A',联系电话:'新电话',是否在岗:'是'})
add('教职工学历','fixture-education',{姓名:'虚构甲',教职工身份证号:'FICTIONAL-A',学历:'本科',毕业院校:'虚构大学',专业:'教育'})
let plan=migration.preview(a);assert.equal(plan.people.length,1);assert.equal(plan.people[0].conflicts.length,1)
assert.throws(()=>migration.apply(a,{fingerprint:plan.fingerprint,asOf:'2026-01-01',decisions:{}}),/冲突/)
assert.equal(service.listing(a).length,0)
db.prepare('UPDATE hr_worksheet_rows SET revision=2 WHERE uid=?').run('fixture-education')
assert.throws(()=>migration.apply(a,{fingerprint:plan.fingerprint,asOf:'2026-01-01',decisions:{}}),/来源变化/)
plan=migration.preview(a)
const before=db.prepare('SELECT * FROM hr_worksheet_rows ORDER BY uid').all()
const merged=migration.apply(a,{fingerprint:plan.fingerprint,asOf:'2026-01-01',decisions:{'FICTIONAL-A:fixture-roster:联系电话':'after'}})
assert.equal(merged.people,1);assert.deepEqual(db.prepare('SELECT * FROM hr_worksheet_rows ORDER BY uid').all(),before)
const uid=service.listing(a)[0].person_uid,person=service.read(a,uid,'2026-11-14')
assert.equal(person.records[0].values.联系电话,'新电话');assert.equal(person.records[0].values.工资卡卡号,undefined)
assert.equal(person.sources.length,2)
assert.equal(person.financial.values.工资卡卡号,'001111111111');
assert.equal(service.read({...a,roles:['hr']},uid,'2026-11-14').financial,null);
const teacherActor={...a,id:88,username:'teacher-fixture',roles:[],canManage:false};
service.assign(a,{userId:88,role:'teacher',personUid:uid,active:true});
assert.equal(service.lookup(teacherActor,'FICTIONAL-A','2026-11-14').financial.values.工资卡卡号,'001111111111');
const degree=service.save(a,{personUid:uid,baseRevision:0,kind:'education',values:{学习形式:'全日制',学历:'本科',毕业院校:'虚构大学',专业:'教育',取得状态:'已取得',核实状态:'已核实'},status:'confirmed',datePrecision:'day',validFrom:'2020-01-01',validTo:null,basis:'核实旧资料'})
const source=person.sources.find(s=>s.kind==='education');service.resolve(a,{sourceUid:source.uid,recordUids:[degree.recordUid]})
assert.throws(()=>service.resolve(a,{sourceUid:source.uid,recordUids:[degree.recordUid]}),/已处理/)
const baseline={format:'gongzi.hr-worksheets',version:1,schoolCode:a.schoolCode,schoolName:a.schoolName,rows:[{table:'人事信息',uid:'fixture-desktop',base:null,values:{姓名:'虚构甲',身份证号码:'FICTIONAL-A',工资卡卡号:'0000123',薪级:10}}]}
let pkg=exchange.exportPackage(a,{baseline,asOf:'2026-11-14'});assert.equal(pkg.rows[0].values.工资卡卡号,'0000123');assert.equal(pkg.rows[0].values.最高学历,'本科')
const receipt={format:'gongzi.hr-profile-receipt',version:1,schoolCode:a.schoolCode,exchangeUid:pkg.profile.exchangeUid,sourceHash:pkg.profile.sourceHash,packageHash:hash(pkg),actor:'fixture-desktop',adoptedAt:'2026-11-14T00:00:00Z',changed:1,people:pkg.profile.people}
assert.equal(exchange.receive(a,receipt).received,true);assert.equal(exchange.receive(a,receipt).repeated,true)
assert.throws(()=>exchange.receive(a,{...receipt,actor:'changed'}),/冲突/)
const identity={personUid:uid,identity:'FICTIONAL-B',name:'虚构更正甲',effectiveDate:'2026-11-01',basis:'身份核实'}
const ip=service.identityPreview(a,identity);service.identityApply(a,{...identity,fingerprint:ip.fingerprint})
assert.equal(service.listing(a)[0].person_uid,uid)
pkg=exchange.exportPackage(a,{baseline,asOf:'2026-11-14'});assert.equal(pkg.identityCorrections.length,1);assert.equal(pkg.rows[0].values.身份证号码,'FICTIONAL-B')
const appointment=service.save(a,{personUid:uid,baseRevision:0,kind:'appointment',values:{职务类别:'行政',岗位职务:'主任',任命单位:'虚构学校',批复文号:'虚构1号',是否兼任:'否',依据:'虚构依据'},status:'confirmed',datePrecision:'day',validFrom:'2026-01-01',validTo:'2026-11-01',basis:'隔离岗位'});
const oldJobBaseline={...baseline,rows:baseline.rows.map(row=>({...row,values:{...row.values,岗位职务:'主任',任命单位:'虚构学校',批复文号:'虚构1号'}}))};
const endedPackage=exchange.exportPackage(a,{baseline:oldJobBaseline,asOf:'2026-11-14'});
assert.equal(endedPackage.rows[0].values.岗位职务,null);
assert.equal(endedPackage.rows[0].values.工资卡卡号,'0000123');
const report=service.report(a,{asOf:'2026-11-14'}),frozen=service.freeze(a,{asOf:report.asOf,fingerprint:report.fingerprint})
const book=XLSX.read(Buffer.from(frozen.file.base64,'base64'));assert.ok(book.Sheets['人员登记表'])
assert.equal(hash(JSON.parse(db.prepare('SELECT payload_json FROM hr_report_snapshots WHERE snapshot_uid=?').get(frozen.snapshotUid).payload_json)),db.prepare('SELECT payload_hash FROM hr_report_snapshots WHERE snapshot_uid=?').get(frozen.snapshotUid).payload_hash)
const oldFile=db.prepare('SELECT sha256 FROM hr_report_files WHERE snapshot_uid=?').get(frozen.snapshotUid).sha256
service.save(a,{...degree,baseRevision:degree.revision,status:'voided',basis:'重复学历作废'})
assert.equal(service.read(a,uid,'2026-11-14').summary.highestEducation,null)
assert.equal(db.prepare('SELECT sha256 FROM hr_report_files WHERE snapshot_uid=?').get(frozen.snapshotUid).sha256,oldFile)
const row=service.records(1,uid).find(r=>r.kind==='basic');service.save(a,{...row,baseRevision:row.revision,validFrom:'2027-01-01',values:{...row.values,联系电话:'未来电话'},basis:'未来生效'})
assert.equal(service.read(a,uid,'2026-11-14').currentRecords.find(r=>r.kind==='basic').values.联系电话,'新电话')
assert.equal(service.read(a,uid,'2027-01-01').currentRecords.find(r=>r.kind==='basic').values.联系电话,'未来电话')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),root=fs.mkdtempSync(path.join(os.tmpdir(),'hr-profile-backup-')),backup=path.join(root,'snapshot.sqlite')
db.prepare('VACUUM INTO ?').run(backup)
const counts=Object.fromEntries(['hr_people','hr_profile_records','hr_record_versions','hr_profile_sources','hr_profile_receipts','hr_report_files'].map(table=>[table,db.prepare('SELECT COUNT(*) n FROM '+table).get().n]))
db.close()
const restored=new DatabaseSync(backup),restoredTransaction=fn=>{restored.exec('BEGIN');try{const result=fn();restored.exec('COMMIT');return result}catch(e){restored.exec('ROLLBACK');throw e}}
const reopened=createProfileService({db:restored,transaction:restoredTransaction})
for(const [table,count]of Object.entries(counts))assert.equal(restored.prepare('SELECT COUNT(*) n FROM '+table).get().n,count)
assert.equal(reopened.read(a,uid,'2027-01-01').currentRecords.find(r=>r.kind==='basic').values.联系电话,'未来电话')
assert.equal(reopened.reportHistory(a,frozen.snapshotUid).file.sha256,oldFile)
assert.throws(()=>restored.exec('DELETE FROM hr_record_versions'),/immutable/)
restored.close();console.log('PASS legacy merge conflicts/rollback/source lock, unchanged legacy tables, source linking, finance preservation, identity correction, receipts, frozen XLSX, business-date history and real SQLite backup/reopen')
