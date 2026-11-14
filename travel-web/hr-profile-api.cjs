const {definitions}=require('./hr-profile-rules.cjs')
function createProfileApi(context,base){
 const service=require('./hr-profile-service.cjs').createProfileService(base)
 const payroll=require('./payroll-publication.cjs').createPayrollPublication(service)
 const workflows=require('./hr-profile-workflows.cjs').createProfileWorkflows(service)
 const todos=require('./hr-profile-todos.cjs').createProfileTodos(service,workflows,base.coordination)
 const migration=require('./hr-profile-migration.cjs').createProfileMigration(service)
 const exchange=require('./hr-profile-exchange.cjs').createProfileExchange(service)
 const extraRoles=(user,school)=>base.db.prepare('SELECT role FROM hr_profile_roles WHERE user_id=? AND school_id=? AND active=1').all(user.id,school).map(r=>r.role)
 function actor(user,a){return {id:user.id,username:user.username,schoolId:a.school.id,schoolCode:a.school.school_code,schoolName:a.school.school_name,canManage:a.canManage,roles:[...new Set([...(a.role==='hr_finance'?['hr','finance']:['hr','finance'].includes(a.role)?[a.role]:[]),...extraRoles(user,a.school.id)])]}}
 async function handle(path,method,b,url,user,access){const a=actor(user,access),action=path.slice('/api/hr/profile/'.length)
  if(method==='GET'){
   if(action==='todos')return todos.list(a)
   if(action==='context')return {basicCount:service.listing(a).filter(p=>base.db.prepare("SELECT 1 FROM hr_profile_records WHERE school_id=? AND person_uid=? AND kind='basic'").get(a.schoolId,p.person_uid)).length,roles:service.roles(a),canManage:a.canManage,ownPersonUid:base.db.prepare('SELECT person_uid FROM person_account_bindings WHERE school_id=? AND user_id=? AND active=1').get(a.schoolId,a.id)?.person_uid||null,definitions,people:service.listing(a),terms:service.terms(a),cutover:Boolean(base.db.prepare('SELECT 1 FROM hr_profile_cutovers WHERE school_id=?').get(a.schoolId))}
   if(action==='payroll')return payroll.read(a,url.searchParams.get('person_uid'),url.searchParams.get('period'))
   if(action==='person')return service.read(a,url.searchParams.get('person_uid'),url.searchParams.get('as_of'),url.searchParams.get('term_uid'))
   if(action==='requests')return workflows.requests(a)
   if(action==='report-history')return service.reportHistory(a,url.searchParams.get('id'))
   if(action==='drafts')return workflows.drafts(a)
   if(action==='forms')return workflows.forms(a)
   if(action==='attachment')return workflows.download(a,url.searchParams.get('id'))
   if(action==='migration')return migration.preview(a)
   if(action==='history'){const uid=url.searchParams.get('person_uid');service.visible(a,uid);service.requireRole(a,'hr');return base.db.prepare('SELECT * FROM hr_record_versions WHERE school_id=? AND person_uid=? ORDER BY recorded_at,revision').all(a.schoolId,uid)}
   if(action==='accounts'){if(!a.canManage)throw Error('仅管理员可查看岗位账号');const ids=[...new Set([user.id,...base.db.prepare('SELECT DISTINCT user_id FROM hr_profile_roles WHERE school_id=?').all(a.schoolId).map(r=>r.user_id),...base.db.prepare('SELECT user_id FROM hr_roles WHERE school_id=?').all(a.schoolId).map(r=>r.user_id),...context.schoolAccounts.list(a.schoolId).map(r=>r.user_id)])].map(user_id=>({user_id}));return ids.map(({user_id})=>({...context.authDb.prepare('SELECT id,username,display_name,disabled,must_change_password FROM users WHERE id=?').get(user_id),roles:extraRoles({id:user_id},a.schoolId),binding:base.db.prepare('SELECT person_uid,active FROM person_account_bindings WHERE school_id=? AND user_id=?').get(a.schoolId,user_id)}))}
  }
  if(method==='POST'){
   if(action==='payroll-personnel-snapshot')return payroll.personnelSnapshot(a,b)
   if(action==='payroll-preview')return payroll.preview(a,b.package)
   if(action==='payroll-publish')return payroll.publish(a,b)
   if(action==='lookup')return service.lookup(a,b.identity,b.asOf,b.termUid)
   if(action==='save')return service.save(a,b)
   if(action==='identity-preview')return service.identityPreview(a,b)
   if(action==='identity-apply')return service.identityApply(a,b)
   if(action==='exchange')return exchange.exportPackage(a,b)
   if(action==='receipt')return exchange.receive(a,b)
   if(action==='term')return service.transaction(()=>service.term(a,b))
   if(action==='resolve')return service.resolve(a,b)
   if(action==='import-preview'){
    service.requireRole(a,'hr');const bytes=Buffer.from(b.base64,'base64')
    await require('./hr-safe-zip.cjs').visitSafeZip(bytes,'登记表',{maxArchiveBytes:5*1024*1024,maxEntries:1000,maxEntryBytes:32*1024*1024,maxTotalBytes:64*1024*1024},async(entry,open)=>{if(!entry.isDirectory)for await(const _chunk of await open()){} })
    return service.importPreview(a,bytes,{...b.options,schoolCode:a.schoolCode,schoolName:a.schoolName})
   }
   if(action==='import-apply')return service.importApply(a,b.batchUid,b.decisions||{})
   if(action==='migration')return migration.apply(a,b)
   if(action==='draft')return workflows.draft(a,b)
   if(action==='submit')return workflows.submit(a,b)
   if(action==='review')return workflows.review(a,b)
   if(action==='task-preview')return workflows.taskPreview(a,b)
   if(action==='publish')return workflows.publish(a,b)
   if(action==='respond')return workflows.respond(a,b)
   if(action==='refresh-task')return workflows.refresh(a,b)
   if(action==='archive-task')return workflows.archive(a,b)
   if(action==='attachment')return workflows.attachment(a,b)
   if(action==='report')return service.report(a,b)
   if(action==='freeze')return service.freeze(a,b)
   if(action==='account'){
    if(!a.canManage)throw Error('仅学校管理员可管理账号');if(!['hr','academic','finance','teacher'].includes(b.role))throw Error('岗位无效')
    if(b.role==='teacher'){service.person(a.schoolId,b.personUid);const binding=base.db.prepare('SELECT user_id FROM person_account_bindings WHERE school_id=? AND person_uid=? AND active=1').get(a.schoolId,b.personUid);if(b.active!==false&&binding&&binding.user_id!==b.userId)throw Error('该人员已有启用的教师绑定，请先撤销旧绑定')}
    let id=b.userId,initialPassword
    if(id){const account=context.authDb.prepare('SELECT * FROM users WHERE id=?').get(id);if(!account||account.disabled)throw Error('账号不存在或已停用');if(id!==user.id&&!context.schoolAccounts.roleFor(id,a.schoolId)&&!extraRoles({id},a.schoolId).length&&!base.db.prepare('SELECT 1 FROM hr_roles WHERE user_id=? AND school_id=?').get(id,a.schoolId))throw Error('不能绑定其他学校账号')}
    else{if(!/^\d{6}$/.test(a.schoolCode)||typeof b.username!=='string'||!new RegExp('^'+a.schoolCode+'[A-Za-z0-9]{2,24}$').test(b.username))throw Error('账号须由财政编码加校内编号或岗位缩写组成');initialPassword=require('node:crypto').randomBytes(18).toString('base64url');id=context.createAccount(b.username,String(b.displayName||b.username),initialPassword);context.authDb.prepare('UPDATE users SET must_change_password=1 WHERE id=?').run(id)}
    const result=service.assign(a,{...b,userId:id,active:b.active!==false,legacyRole:base.db.prepare('SELECT role FROM hr_roles WHERE user_id=? AND school_id=?').get(id,a.schoolId)?.role??context.schoolAccounts.roleFor(id,a.schoolId)??'none'});return {...result,userId:id,...(initialPassword?{initialPassword}:{})}
   }
  }
  throw Error('统一档案接口不存在')
 }
 return {handle,extraRoles,service,actor}
}
module.exports={createProfileApi}
