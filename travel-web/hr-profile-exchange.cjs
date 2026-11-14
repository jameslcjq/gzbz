const {randomUUID}=require('node:crypto')
const {parseHrExchange,hrValues,hrDefinition,financeFields,derivedFields}=require('./hr-worksheet-rules.cjs')
const {hash,date,effective,summarize,text}=require('./hr-profile-rules.cjs')
function createProfileExchange(service){
 function exportPackage(a,b){service.requireRole(a,'finance');date(b.asOf);const baseline=parseHrExchange(b.baseline);if(baseline.schoolCode!==a.schoolCode||baseline.schoolName!==a.schoolName)throw Error('桌面基线学校不一致');const rows=[],people=[],identityCorrections=[]
  for(const p of service.listing(a)){
   const person=service.person(a.schoolId,p.person_uid),all=service.records(a.schoolId,p.person_uid),active=service.atDate(a.schoolId,p.person_uid,b.asOf).filter(r=>effective(r,b.asOf)),basic=active.find(r=>r.kind==='basic');if(!basic)continue
   const identityEvents=service.db.prepare("SELECT * FROM hr_person_events WHERE school_id=? AND person_uid=? AND kind='identity' AND effective_date<=? ORDER BY rowid").all(a.schoolId,p.person_uid,b.asOf);const previousIdentities=identityEvents.map(e=>JSON.parse(e.before_json).identity);const matches=baseline.rows.filter(r=>r.table==='人事信息'&&(r.values.身份证号码===person.current_identity||previousIdentities.includes(r.values.身份证号码)));if(matches.length>1)throw Error('桌面同一人员存在多个标识');const old=matches[0];if(old&&old.values.姓名!==person.current_name&&!identityEvents.some(e=>JSON.parse(e.before_json).name===old.values.姓名))throw Error('桌面与网页姓名不一致，须先完成身份更正核对')
   const value={...(old?.values||{}),姓名:person.current_name,身份证号码:person.current_identity},fields=hrDefinition('人事信息').fields
   for(const [key,v]of Object.entries(basic.values))if(fields.includes(key)&&![...financeFields,...derivedFields].includes(key))value[key]=v
   value.最高学历=summarize(active,b.asOf).highestEducation
   const appointment=active.filter(r=>r.kind==='appointment');if(appointment.length>1)throw Error('兼任岗位须核定工资办理使用的岗位，不自动挑选')
   if(appointment[0]||service.atDate(a.schoolId,p.person_uid,b.asOf).some(r=>r.kind==='appointment'))for(const k of ['岗位职务','任命单位','批复文号'])value[k]=appointment[0]?.values[k]||null
   const uid=old?.uid||'profile:'+p.person_uid;if(old&&(old.values.身份证号码!==person.current_identity||old.values.姓名!==person.current_name)){for(const e of identityEvents){const before=JSON.parse(e.before_json),after=JSON.parse(e.after_json);identityCorrections.push({id:e.id,personUid:p.person_uid,beforeIdentity:before.identity,beforeName:before.name,identity:after.identity,name:after.name,basis:e.basis,actor:e.actor_name,effectiveDate:e.effective_date,affected:[{table:'人事信息',uid}]})}}rows.push({table:'人事信息',uid,base:old?.values||null,values:hrValues('人事信息',value)})
   people.push({personUid:p.person_uid,rowUid:uid,sourceFingerprint:hash({asOf:b.asOf,records:all}),revision:all.reduce((n,r)=>n+r.revision,0)})
  }
  const profile={exchangeUid:randomUUID(),asOf:b.asOf,sourceHash:hash({rows,people}),capabilities:['canonical-person-v1','receipt-v1'],people}
  const pkg=parseHrExchange({format:'gongzi.hr-worksheets',version:3,schoolCode:a.schoolCode,schoolName:a.schoolName,rows,profile,...(identityCorrections.length?{identityCorrections}:{})})
  service.db.prepare('INSERT INTO hr_profile_receipts VALUES(?,?,?,NULL)').run(profile.exchangeUid,a.schoolId,JSON.stringify(pkg));return pkg
 }
 function receive(a,b){service.requireRole(a,'finance');return service.transaction(()=>{if(b.format!=='gongzi.hr-profile-receipt'||b.version!==1||b.schoolCode!==a.schoolCode)throw Error('采纳回执版本或学校不一致');const saved=service.db.prepare('SELECT * FROM hr_profile_receipts WHERE exchange_uid=? AND school_id=?').get(b.exchangeUid,a.schoolId);if(!saved)throw Error('未找到本校采纳文件');const pkg=JSON.parse(saved.package_json);if(b.packageHash!==hash(pkg)||b.sourceHash!==pkg.profile.sourceHash||hash(b.people)!==hash(pkg.profile.people))throw Error('回执与原采纳文件不一致');text(b.actor,'原操作人');if(!Number.isInteger(b.changed)||b.changed<0||b.changed>pkg.rows.length||!Number.isFinite(Date.parse(b.adoptedAt)))throw Error('回执内容无效');if(saved.receipt_json){if(hash(JSON.parse(saved.receipt_json))!==hash(b))throw Error('同一采纳回执内容冲突');return {repeated:true}}service.db.prepare('UPDATE hr_profile_receipts SET receipt_json=? WHERE exchange_uid=?').run(JSON.stringify(b),b.exchangeUid);service.event(a,'desktop-adoption-receipt',{exchangeUid:b.exchangeUid,originActor:b.actor,adoptedAt:b.adoptedAt});return {received:true}})}
 return {exportPackage,receive}
}
module.exports={createProfileExchange}
