const {randomUUID}=require('node:crypto')
const {definitions,hash,date}=require('./hr-profile-rules.cjs')
function createProfileMigration(service){
 const {db,transaction}=service
 const oldRows=school=>db.prepare('SELECT * FROM hr_worksheet_rows WHERE school_id=? ORDER BY table_name,uid').all(school)
 const kinds={'教职工学历':'education','教职工教师资格':'credential','教职工任教信息':'teaching','教职工工作履历':'experience'}
 function preview(a){service.requireRole(a,'hr');const rows=oldRows(a.schoolId),persons=new Map(),errors=[]
  for(const row of rows){const v=JSON.parse(row.values_json),identity=String(v.身份证号码||v.教职工身份证号||'').trim(),name=String(v.姓名||'').trim();if(!identity||!name){errors.push({table:row.table_name,uid:row.uid,reason:'身份或姓名缺失'});continue}let p=persons.get(identity);if(!p){p={identity,name,basic:{姓名:name,身份证号码:identity},conflicts:[],sources:[]};persons.set(identity,p)}if(p.name!==name){errors.push({table:row.table_name,uid:row.uid,reason:'同一证件姓名不一致，须先身份核对'});continue}
   if(['人事信息','在编教职工基本信息'].includes(row.table_name)){for(const [key,value]of Object.entries(v)){if(!definitions.basic.fields.includes(key)||value===null||value==='')continue;if(p.basic[key]!=null&&p.basic[key]!==value)p.conflicts.push({key,before:p.basic[key],after:value,sourceUid:row.uid});else p.basic[key]=value}
    const grouped={employment:['人员性质','是否在岗','岗位','不在岗原因','不在岗起始时间','不在岗现在何处'],title:['职称','职称学科','职称获得时间'],appointment:['岗位职务','任命单位','批复文号','在现单位任现职时间']};for(const [kind,fields]of Object.entries(grouped)){const values=Object.fromEntries(fields.filter(k=>v[k]!=null&&v[k]!=='').map(k=>[k,v[k]]));if(Object.keys(values).length)p.sources.push({kind,table:row.table_name,uid:row.uid,revision:row.revision,values})}
   }else if(kinds[row.table_name]){const {姓名,教职工身份证号,身份证号码,人员状态,...values}=v;p.sources.push({kind:kinds[row.table_name],table:row.table_name,uid:row.uid,revision:row.revision,values})}
  }
  const known=service.basicRows(a.schoolId)
  for(const p of persons.values()){const prior=known.find(k=>k.identity===p.identity);if(prior){if(prior.basic.姓名!==p.name)errors.push({reason:'稳定人员与七表姓名不一致'});for(const [key,value]of Object.entries(prior.basic)){if(p.basic[key]!=null&&p.basic[key]!==value)p.conflicts.push({key,before:value,after:p.basic[key],sourceUid:'canonical'});else if(value!=null)p.basic[key]=value}}}
  return {fingerprint:hash({rows,known}),people:[...persons.values()],errors,legacyRows:rows.length}
 }
 function apply(a,b){service.requireRole(a,'hr');if(!a.canManage)throw Error('来源切换须学校管理员兼任人事确认');date(b.asOf);return transaction(()=>{if(db.prepare('SELECT 1 FROM hr_profile_cutovers WHERE school_id=?').get(a.schoolId))throw Error('已切换统一档案');const p=preview(a);if(p.fingerprint!==b.fingerprint||p.errors.length)throw Error('来源变化或存在身份错误，不能合并');let count=0
  for(const item of p.people){let person=db.prepare('SELECT * FROM hr_people WHERE school_id=? AND current_identity=?').get(a.schoolId,item.identity);if(!person){const uid=randomUUID(),now=new Date().toISOString();db.prepare('INSERT INTO hr_people VALUES(?,?,?,?,1,?,?,?)').run(a.schoolId,uid,item.identity,item.name,a.username,now,now);person=service.person(a.schoolId,uid)}
   const values={...item.basic};for(const c of item.conflicts){const choice=b.decisions?.[`${item.identity}:${c.sourceUid}:${c.key}`];if(!['before','after'].includes(choice))throw Error('每项冲突均须明确选择');values[c.key]=c[choice]}
   const old=service.records(a.schoolId,person.person_uid).find(r=>r.kind==='basic');service.write(a,{kind:'basic',personUid:person.person_uid,recordUid:old?.recordUid,baseRevision:old?.revision||0,values,status:'confirmed',datePrecision:'day',validFrom:b.asOf,validTo:null,basis:'旧七表核对合并；不倒推历史',source:{fingerprint:p.fingerprint}})
   for(const source of item.sources){const json=JSON.stringify(source);if(!db.prepare('SELECT 1 FROM hr_profile_sources WHERE school_id=? AND person_uid=? AND kind=? AND source_json=?').get(a.schoolId,person.person_uid,source.kind,json))db.prepare('INSERT INTO hr_profile_sources VALUES(?,?,?,?,?,NULL)').run(randomUUID(),a.schoolId,person.person_uid,source.kind,json)}count++
  }db.prepare('INSERT INTO hr_profile_cutovers VALUES(?,?,?,?)').run(a.schoolId,p.fingerprint,a.id,new Date().toISOString());service.event(a,'canonical-cutover',{fingerprint:p.fingerprint,count});return {people:count,legacyReadOnly:true}
 })}
 return {preview,apply}
}
module.exports={createProfileMigration}
