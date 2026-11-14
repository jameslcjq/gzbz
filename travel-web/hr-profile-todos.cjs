function createProfileTodos(service,workflows,coordination){
 const {db}=service
 function list(a){
  const result=[],roles=service.roles(a),has=r=>roles.includes(r)
  const add=(type,id,title,status,personUid,target,extra={})=>result.push({type,id,title,status,personUid:personUid||null,target,...extra})
  for(const d of workflows.drafts(a))add('draft',d.draftUid,d.reason,'待提交',d.personUid,'requests-panel')
  for(const r of workflows.requests(a))for(const item of r.items){
   if(!['submitted','returned','stale'].includes(item.status))continue
   const own=r.actorId===a.id
   if(item.status!=='submitted'&&!own)continue
   add('request',item.itemUid,r.reason,item.status==='submitted'?(own?'等待审核':'待审核'):item.status==='stale'?'待重新核对':'待补充',r.personUid,'requests-panel',{requestUid:r.requestUid})
  }
  const latest=new Map()
  for(const f of workflows.forms(a)){const key=JSON.stringify([f.taskUid,f.personUid]);if(!latest.has(key)||latest.get(key).version<f.version)latest.set(key,f)}
  for(const f of latest.values()){
   if(f.archived)continue
   const response=f.responses.at(-1);if(!f.stale&&response?.kind==='confirm')continue
   const own=Boolean(db.prepare('SELECT 1 FROM person_account_bindings WHERE school_id=? AND user_id=? AND person_uid=? AND active=1').get(a.schoolId,a.id,f.personUid))
   add('verification',f.formUid,f.task.title,f.stale?'待重新核对':f.task.deadline<new Date().toISOString().slice(0,10)?'已逾期待处理':own?'待本人核对':'待教师反馈',f.personUid,'forms-panel')
  }
  if(a.canManage||has('hr')||has('finance')){
   for(const r of db.prepare("SELECT id,kind,status,submitted_by,data_json FROM hr_submissions WHERE school_id=? AND status IN ('submitted','returned') ORDER BY submitted_at,id").all(a.schoolId)){
    if(r.status==='returned'&&r.submitted_by!==a.id)continue
    if(r.status==='submitted'&&!a.canManage&&!has('finance')&&r.submitted_by!==a.id)continue
    const data=JSON.parse(r.data_json)
    add('evidence',r.id,(r.kind==='appointment'?'岗位任职依据':'工资标准版本')+' · '+(data.name_snapshot||data.basis_document||'待核对'),r.status==='returned'?'待补充':r.submitted_by===a.id?'等待审核':'待审核',null,'legacy-evidence')
   }
   if(coordination)for(const d of coordination.list(a.schoolId)){
    if(d.superseded||['已复核','合理差异（有效期内）'].includes(d.state))continue
    const decision=[...d.history].reverse().find(e=>e.kind==='decision'),after=decision?d.history.slice(d.history.indexOf(decision)+1):[]
    const required=decision?.responsible_department==='both'?['hr','finance']:[decision?.responsible_department]
    const pending=required.filter(dept=>!after.some(e=>e.kind==='implemented'&&e.responsible_department===dept))
    if(!a.canManage&&!(d.state==='待部门落实'&&pending.some(has)))continue
    add('coordination',d.id,'差异协调 · '+d.period+' · '+d.item_key,d.state,d.person_uid,'legacy-coordination')
   }
  }
  return {items:result,total:result.length,progress:workflows.progress(a)}
 }
 return {list}
}
module.exports={createProfileTodos}
