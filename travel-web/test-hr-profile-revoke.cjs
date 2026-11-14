const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite')
const {fixture,options}=require('./test-hr-registration-import.cjs')
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON')
const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
require('./hr-people').createHrPeople({db,transaction,fail:m=>{throw Error(m)}})
const service=require('./hr-profile-service.cjs').createProfileService({db,transaction})
const flow=require('./hr-profile-workflows.cjs').createProfileWorkflows(service)
const hr={schoolId:1,schoolCode:options.schoolCode,schoolName:options.schoolName,id:1,username:'hr',roles:['hr']}
const teacher={...hr,id:2,username:'teacher',roles:[]},admin={...hr,id:3,canManage:true}
const plan=service.importPreview(hr,fixture(),options);service.importApply(hr,plan.batchUid,{})
const uid=service.listing(hr)[0].person_uid;service.assign(admin,{userId:2,role:'teacher',personUid:uid,active:true})
const original=service.records(1,uid).find(r=>r.kind==='basic')
const taskInput={title:'虚构电话核对',asOf:'2026-10-01',deadline:'2099-12-31',people:[uid],fields:{basic:['联系电话']}}
const preview=flow.taskPreview(hr,taskInput);flow.publish(hr,{...taskInput,fingerprint:preview.fingerprint})
const form=flow.forms(teacher)[0];flow.respond(teacher,{formUid:form.formUid,hash:form.hash,kind:'confirm'})
function approve(values){const current=service.records(1,uid).find(r=>r.kind==='basic');const draft=flow.draft(teacher,{baseRevision:0,personUid:uid,reason:'虚构更正',items:[{...current,baseRevision:current.revision,values:{...current.values,...values}}]});const request=flow.submit(teacher,draft);const item=flow.requests(hr).find(r=>r.requestUid===request.requestUid).items[0];flow.review(hr,{itemUid:item.itemUid,revision:1,action:'approve',note:'核实'});return {...item,requestUid:request.requestUid}}
// R-HR-REVOKE-20261115: compensate an approval without changing its frozen request/history.
const item=approve({联系电话:'123456'})
const frozen=db.prepare('SELECT data_json FROM profile_change_requests WHERE request_uid=?').get(item.requestUid)
const revoke={itemUid:item.itemUid,revision:2,action:'revoke',note:'核实后撤销'}
assert.throws(()=>flow.review(teacher,revoke),/权限|自己/)
assert.throws(()=>flow.review({...hr,schoolId:2},revoke),/状态|版本/)
const result=flow.review(hr,revoke);assert.equal(result.status,'revoked');assert.deepEqual(db.prepare('SELECT data_json FROM profile_change_requests WHERE request_uid=?').get(item.requestUid),frozen)
assert.equal(service.records(1,uid).find(r=>r.kind==='basic').values.联系电话,original.values.联系电话)
assert.equal(service.records(1,uid).find(r=>r.kind==='basic').revision,original.revision+2)
const forms=flow.forms(teacher);assert.equal(forms.length,3);assert.equal(forms.find(f=>f.version===3).responses.length,0);assert.equal(forms.find(f=>f.version===1).responses[0].kind,'confirm')
assert.equal(db.prepare("SELECT COUNT(*) n FROM hr_profile_events WHERE kind='request-revoked'").get().n,1)
assert.throws(()=>flow.review(hr,revoke),/状态|版本/)
assert.throws(()=>db.exec("DELETE FROM hr_record_versions"),/immutable/)
const second=approve({联系电话:'22222'}),current=service.records(1,uid).find(r=>r.kind==='basic')
service.save(hr,{...current,baseRevision:current.revision,values:{...current.values,联系电话:'33333'}})
assert.throws(()=>flow.review(hr,{...revoke,itemUid:second.itemUid}),/后续|变化/)
assert.equal(service.records(1,uid).find(r=>r.kind==='basic').values.联系电话,'33333')
const draft=flow.draft(teacher,{baseRevision:0,personUid:uid,reason:'新增虚构资格',items:[{personUid:uid,kind:'credential',baseRevision:0,status:'confirmed',datePrecision:'day',validFrom:'2020-01-01',validTo:null,basis:'测试',values:{学段:'高中',学科:'数学',证书号码:'REVOKE-TEST',证书状态:'有效',核实状态:'已核实'}}]})
const request=flow.submit(teacher,draft),created=flow.requests(hr).find(r=>r.requestUid===request.requestUid).items[0]
flow.review(hr,{itemUid:created.itemUid,revision:1,action:'approve',note:'核实'})
flow.review(hr,{...revoke,itemUid:created.itemUid})
const certificate=service.records(1,uid).find(r=>r.kind==='credential'&&r.values.证书号码==='REVOKE-TEST')
assert.equal(certificate.status,'voided');assert.equal(certificate.revision,2)
db.close();console.log('PASS approval compensation, permissions, immutable history, repeat and later-change protection')
