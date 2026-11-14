const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite')
const db=new DatabaseSync(':memory:'),transaction=fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
require('./hr-collaboration').createHrCollaboration({db});const service=require('./hr-profile-service.cjs').createProfileService({db,transaction}),payroll=require('./payroll-publication.cjs').createPayrollPublication(service)
const finance={id:1,username:'finance',schoolId:1,schoolCode:'999991',schoolName:'虚构学校',roles:['finance'],canManage:true},teacher={...finance,id:2,roles:['teacher'],canManage:false},hr={...finance,id:3,roles:['hr'],canManage:false}
db.prepare('INSERT INTO hr_people VALUES(?,?,?,?,?,?,?,?)').run(1,'person-1','FICTIONAL-A','虚构甲',1,'fixture','2026-01-01','2026-01-01');service.assign(finance,{userId:2,role:'teacher',personUid:'person-1',active:true})
const p={format:'gongzi.payroll-publication',version:1,schoolCode:finance.schoolCode,schoolName:finance.schoolName,period:'2026-10',source:'sealed-history',generatedAt:'2026-11-01T00:00:00Z',rows:[{identity:'FICTIONAL-A',name:'虚构甲',category:'在职工资',batch:'001',values:{岗位工资:100,实发工资:200}},{identity:'FICTIONAL-B',name:'虚构乙',category:'在职工资',batch:'001',values:{岗位工资:900}}]}
assert.throws(()=>payroll.preview(teacher,p),/权限/);assert.throws(()=>payroll.preview({...finance,schoolCode:'999992'},p),/学校/)
const before=db.prepare('SELECT count(*) n FROM hr_profile_records').get().n
assert.equal(payroll.preview(finance,p).count,2);payroll.publish(finance,{package:p,baseHash:null});assert.equal(payroll.read(teacher,'person-1')[0].rows.length,1);assert.equal(payroll.read(teacher,'person-1')[0].rows[0].values.实发工资,200);assert.throws(()=>payroll.read(hr,'person-1'),/财务或本人/)
const v=payroll.preview(finance,p);assert.equal(payroll.publish(finance,{package:p,baseHash:v.baseHash}).repeated,true)
assert.throws(()=>payroll.preview(finance,{...p,generatedAt:'2026-10-01T00:00:00Z'}),/倒退/)
assert.throws(()=>payroll.publish(finance,{package:{...p,generatedAt:'2026-11-02T00:00:00Z'},baseHash:null}),/预览/)
assert.throws(()=>db.exec('UPDATE payroll_web_publications SET period="2026-09"'),/immutable|column/)
assert.equal(db.prepare('SELECT count(*) n FROM hr_profile_records').get().n,before)
assert.throws(()=>payroll.personnelSnapshot(finance,{period:'2026-10'}),/尚未核实/)
service.save(hr,{personUid:'person-1',kind:'employment',baseRevision:0,status:'confirmed',datePrecision:'day',validFrom:'2026-01-01',values:{编制单位:'虚构学校',实际工作单位:'虚构学校',人员状态:'退休',是否在岗:'否'},basis:'虚构依据'})
const minimal=payroll.personnelSnapshot(finance,{period:'2026-10'});assert.equal(minimal.rows[0].status,'退休');assert.deepEqual(Object.keys(minimal.rows[0]).sort(),['code','identity','name','status']);assert.equal(minimal.asOf,'2026-10-31')
service.assign(finance,{userId:2,role:'teacher',personUid:'person-1',active:false});assert.throws(()=>payroll.read(teacher,'person-1'),/本人/)
db.close();console.log('PASS payroll publication role/school/person isolation, immutable history, stale preview, replay, and minimal period snapshot')
