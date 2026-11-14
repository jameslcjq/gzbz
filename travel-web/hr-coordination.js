const {randomUUID,createHash}=require('node:crypto')
function createHrCoordination({db,transaction,fail,people,schoolAccounts}) {
  const rulesFingerprint=createHash('sha256').update(require('node:fs').readFileSync(require.resolve('./hr-evidence-rules.cjs'))).digest('hex')
  db.exec(`CREATE TABLE IF NOT EXISTS hr_difference_snapshots(id TEXT PRIMARY KEY,school_id INTEGER NOT NULL,person_uid TEXT NOT NULL,period TEXT NOT NULL,item_key TEXT NOT NULL,source_json TEXT NOT NULL,result_json TEXT NOT NULL,fingerprint TEXT NOT NULL,source_generated_at TEXT NOT NULL,received_at TEXT NOT NULL,revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS hr_coordination_events(id TEXT PRIMARY KEY,school_id INTEGER NOT NULL,difference_id TEXT NOT NULL,base_fingerprint TEXT NOT NULL,kind TEXT NOT NULL,decision TEXT NOT NULL,reason TEXT NOT NULL,responsible_department TEXT NOT NULL,execution_period TEXT NOT NULL,valid_until TEXT NOT NULL,actor_id INTEGER NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS hr_coordination_no_update BEFORE UPDATE ON hr_coordination_events BEGIN SELECT RAISE(ABORT,'coordination events are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS hr_coordination_no_delete BEFORE DELETE ON hr_coordination_events BEGIN SELECT RAISE(ABORT,'coordination events are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS hr_difference_no_update BEFORE UPDATE ON hr_difference_snapshots BEGIN SELECT RAISE(ABORT,'difference snapshots are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS hr_difference_no_delete BEFORE DELETE ON hr_difference_snapshots BEGIN SELECT RAISE(ABORT,'difference snapshots are immutable'); END;`)
  const period=v=>{if(typeof v!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(v))fail('所属月份无效');return v}
  function historySource(value,month){
    if(!value||!['available','unknown','ambiguous'].includes(value.status)||!Array.isArray(value.periods)||value.periods.length>10000)fail('历史来源格式无效')
    if(value.status!=='available'&&value.periods.length)fail('未知或歧义来源不能列出确定月份')
    return {status:value.status,notice:people.text(value.notice,1000),periods:value.periods.map(r=>{
      if(!r||typeof r.sealed!=='boolean'||period(r.period)>=month||typeof r.batch!=='string'||r.batch.length>500)fail('历史月份或批次无效')
      const updatedAt=people.text(r.updatedAt,100);if(!Number.isFinite(Date.parse(updatedAt)))fail('历史来源时间无效')
      return {period:r.period,sealed:r.sealed,source:people.text(r.source,100),updatedAt,batch:r.batch}
    })}
  }
  const events=r=>db.prepare('SELECT * FROM hr_coordination_events WHERE school_id=? AND difference_id=? ORDER BY rowid').all(r.school_id,r.id)
  function evidenceFingerprint(school,uid,month){
    const person=people.get(school,uid),period=month.replace('-','')
    const relevant=db.prepare("SELECT id,kind,data_json,revision FROM hr_submissions WHERE school_id=? AND status='approved' ORDER BY id").all(school).filter(r=>{
      const data=JSON.parse(r.data_json)
      if(r.kind==='appointment'&&data.identity_snapshot.trim().toUpperCase()!==person.current_identity)return false
      const from=r.kind==='standard'?data.valid_from_period:data.salary_from_period||data.effective_date.slice(0,7).replace('-','')
      const to=r.kind==='standard'?data.valid_to_period:data.salary_to_period
      return (!from||from<=period)&&(!to||to>=period)
    })
    return createHash('sha256').update(JSON.stringify([rulesFingerprint,relevant])).digest('hex')
  }
  function view(r) {
    const source=JSON.parse(r.source_json),history=events(r),decision=[...history].reverse().find(e=>e.kind==='decision'),today=new Date().toISOString().slice(0,10)
    const evidenceChanged=source.evidenceFingerprint!==evidenceFingerprint(r.school_id,r.person_uid,r.period)
    const stale=source.hrFingerprint!==people.fingerprint(r.school_id,r.person_uid)||evidenceChanged
    const latest=db.prepare('SELECT id FROM hr_difference_snapshots WHERE school_id=? AND person_uid=? AND period=? AND item_key=? ORDER BY rowid DESC LIMIT 1').get(r.school_id,r.person_uid,r.period,r.item_key)
    const expired=Boolean(decision?.valid_until&&decision.valid_until<today),superseded=latest.id!==r.id
    const after=decision?history.slice(history.indexOf(decision)+1):[]
    const implemented=after.filter(e=>e.kind==='implemented').map(e=>e.responsible_department)
    const required=decision?.responsible_department==='both'?['hr','finance']:[decision?.responsible_department]
    let state='待协调'
    if(stale||expired||superseded)state='须重新核对'
    else if(decision?.decision==='reasonable')state='合理差异（有效期内）'
    else if(decision)state=required.every(d=>implemented.includes(d))?(after.some(e=>e.kind==='review')?'已复核':'待管理员复核'):'待部门落实'
    return {...r,source,result:JSON.parse(r.result_json),history,state,stale,expired,superseded,evidenceChanged}
  }
  function saveDifference(b,user,a,request){
    const school=a.school.id
      if(!a.canReview)fail('仅财务或管理员可登记工资差异来源',403)
      const uid=people.text(b.person_uid,100);people.get(school,uid)
      const month=period(b.period),item=people.text(b.item_key,100),generated=people.text(b.source_generated_at,40)
      if(!Number.isFinite(Date.parse(generated))||Date.parse(generated)>Date.now())fail('来源生成时间无效')
      if(!b.source||typeof b.source!=='object'||Array.isArray(b.source))fail('差异来源无效')
      const source={hrFingerprint:people.fingerprint(school,uid),evidenceFingerprint:evidenceFingerprint(school,uid,month)}
      if(request){
        const existing=db.prepare("SELECT * FROM hr_difference_snapshots WHERE school_id=? AND json_extract(source_json,'$.request.requestId')=?").get(school,request.requestId)
        if(existing){if(JSON.stringify(JSON.parse(existing.source_json).request)!==JSON.stringify(request))fail('同一请求编号的内容或来源被改动',409);return view(existing)}
        source.request=request
      }
      for(const key of ['hrValue','salaryValue','hrVersion','salaryVersion','effectivePeriod','standardBasis'])source[key]=people.text(b.source[key],2000)
      if(b.source.historySource!==undefined)source.historySource=historySource(b.source.historySource,month)
      const result={description:people.text(b.description)},fingerprint=createHash('sha256').update(JSON.stringify([uid,month,item,source,result,generated])).digest('hex')
      const prior=db.prepare('SELECT * FROM hr_difference_snapshots WHERE school_id=? AND fingerprint=?').get(school,fingerprint);if(prior&&!view(prior).expired&&!view(prior).superseded)return view(prior)
      const id=randomUUID(),now=new Date().toISOString();db.prepare('INSERT INTO hr_difference_snapshots VALUES(?,?,?,?,?,?,?,?,?,?,1)').run(id,school,uid,month,item,JSON.stringify(source),JSON.stringify(result),fingerprint,generated,now)
      return view(db.prepare('SELECT * FROM hr_difference_snapshots WHERE id=?').get(id))
  }
  function importPlan(pkg,a){
    if(!a.canReview)fail('仅财务或管理员可接收工资核对结果',403)
    if(pkg?.format!=='gongzi.hr-grade-audit'||![1,2].includes(pkg.version)||pkg.schoolCode!==schoolAccounts.fiscalCode(a.school)||pkg.schoolName!==a.school.school_name)fail('核对文件格式或学校不符')
    const requests=[],requestIds=new Set()
    const rows=pkg.version===1?pkg.rows:(()=>{
      if(!Array.isArray(pkg.requests)||!pkg.requests.length||pkg.requests.length>20000)fail('核对请求数量无效')
      return pkg.requests.map(r=>{
        if(!r||typeof r.requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(r.requestId)||requestIds.has(r.requestId))fail('核对请求编号无效或重复')
        requestIds.add(r.requestId)
        if(typeof r.payload!=='string'||typeof r.sourceFingerprint!=='string'||createHash('sha256').update(r.payload).digest('hex')!==r.sourceFingerprint||typeof r.ruleFingerprint!=='string'||! /^[a-f0-9]{64}$/.test(r.ruleFingerprint))fail('核对来源或规则摘要不符')
        if(typeof r.generatedAt!=='string'||!Number.isFinite(Date.parse(r.generatedAt))||Date.parse(r.generatedAt)>Date.now())fail('任务生成时间无效')
        const request={requestId:r.requestId,sourceFingerprint:r.sourceFingerprint,ruleFingerprint:r.ruleFingerprint,originActor:people.text(r.originActor,100),originNode:people.text(r.originNode,100),generatedAt:r.generatedAt,period:`${pkg.period?.year}-${String(pkg.period?.month).padStart(2,'0')}`}
        const old=db.prepare("SELECT source_json FROM hr_difference_snapshots WHERE school_id=? AND json_extract(source_json,'$.request.requestId')=?").get(a.school.id,r.requestId)
        if(old&&JSON.stringify(JSON.parse(old.source_json).request)!==JSON.stringify(request))fail('同一请求编号的内容或来源被改动',409)
        requests.push(request);return JSON.parse(r.payload)
      })
    })()
    if(!Array.isArray(rows)||rows.length>20000||!Number.isInteger(pkg.period?.year)||pkg.period.year<2000||pkg.period.year>2200||!Number.isInteger(pkg.period.month)||pkg.period.month<1||pkg.period.month>12)fail('核对期间或记录数量无效')
    if(typeof pkg.generatedAt!=='string'||!Number.isFinite(Date.parse(pkg.generatedAt))||Date.parse(pkg.generatedAt)>Date.now())fail('来源生成时间无效')
    const month=`${pkg.period.year}-${String(pkg.period.month).padStart(2,'0')}`,entries=[],errors=[],seen=new Set()
    for(const [i,row] of rows.entries()){
      try{
        const accepted=requests[i]&&db.prepare("SELECT * FROM hr_difference_snapshots WHERE school_id=? AND json_extract(source_json,'$.request.requestId')=?").get(a.school.id,requests[i].requestId)
        if(accepted){
          const source=JSON.parse(accepted.source_json)
          entries.push({identity:row.identity,name:row.name,request:requests[i],acceptedId:accepted.id,entry:{person_uid:accepted.person_uid,period:accepted.period,item_key:accepted.item_key,source_generated_at:accepted.source_generated_at,source,description:JSON.parse(accepted.result_json).description},fingerprint:accepted.fingerprint,evidenceFingerprint:source.evidenceFingerprint})
          continue
        }
        const identity=people.text(row.identity,80).toUpperCase(),name=people.text(row.name,100)
        if(seen.has(identity))fail('人员重复');seen.add(identity)
        let p=db.prepare('SELECT * FROM hr_people WHERE school_id=? AND current_identity=?').get(a.school.id,identity),linkedByEvent=false
        const aliases=db.prepare("SELECT DISTINCT person_uid FROM hr_person_events WHERE school_id=? AND kind='identity' AND json_extract(before_json,'$.current_identity')=? AND json_extract(before_json,'$.current_name')=?").all(a.school.id,identity,name)
        if(p&&aliases.some(alias=>alias.person_uid!==p.person_uid))fail('来源身份已关联不同人员，请先核实，不能自动合并')
        if(!p){
          if(aliases.length===1){p=people.get(a.school.id,aliases[0].person_uid);linkedByEvent=true}
        }
        if(!p||(!linkedByEvent&&p.current_name!==name))fail('请先关联姓名一致的本校人员；不按姓名自动合并')
        const records=side=>{if(!Array.isArray(row[side])||row[side].length>100)fail('来源记录格式无效');return row[side].map(r=>{if(!r||typeof r.values!=='object'||Array.isArray(r.values)||Object.values(r.values).some(v=>typeof v!=='string'||v.length>4000))fail('来源字段格式无效');if(r.identity?.trim().toUpperCase()!==identity||r.name?.trim()!==name)fail('来源人员身份不一致');if(side==='salary'&&r.values['单位编码']!==pkg.schoolCode)fail('工资来源单位不符');return r})}
        const hr=records('hr'),salary=records('salary')
        const describe=rs=>rs.length?rs.map(r=>JSON.stringify(r.values)).join('\n'):'缺少来源记录'
        const version=rs=>rs.length?rs.map(r=>people.text(r.updatedAt||'未提供更新时间',100)).join('；'):'无来源记录'
        const description=people.text(row.observation,100)+'；'+(Array.isArray(row.reasons)?row.reasons.map(x=>people.text(x,1000)).join('；'):'')+(linkedByEvent?`；按已确认身份更正记录关联，来源仍为${name}（${identity}），不是当前实时资料。`:'')
        const basis=row.periodCheck?JSON.stringify({status:row.periodCheck.status,expectedAmountCents:row.periodCheck.expectedAmountCents,executionLevels:row.periodCheck.executionLevels,messages:row.periodCheck.messages,appointments:row.periodCheck.appointments?.map(r=>({id:r.sync_uid,basis:r.basis_document,effectiveDate:r.effective_date,from:r.salary_from_period,to:r.salary_to_period})),standards:row.periodCheck.standards?.map(r=>({id:r.sync_uid,version:r.version_code,basis:r.basis_document,from:r.valid_from_period,to:r.valid_to_period}))}):'依据不足，保留原始核对结果，不推定适用等级'
        const entry={person_uid:p.person_uid,period:month,item_key:'岗位等级与工资执行',source_generated_at:requests[i]?.generatedAt||pkg.generatedAt,source:{hrValue:describe(hr),salaryValue:describe(salary),hrVersion:version(hr),salaryVersion:version(salary),effectivePeriod:month,standardBasis:basis},description}
        for(const value of [...Object.values(entry.source),description])people.text(value,2000)
        if(row.historySource!==undefined)entry.source.historySource=historySource(row.historySource,month)
        entries.push({identity,name,entry,request:requests[i],fingerprint:people.fingerprint(a.school.id,p.person_uid),evidenceFingerprint:evidenceFingerprint(a.school.id,p.person_uid,month)})
      }catch(error){errors.push({row:i+1,message:error.message})}
    }
    return {entries,errors}
  }
  function handle(path,method,b,url,user,a){
    const school=a.school.id
    if(path==='/api/hr/differences/receipts'&&method==='GET'){
      if(!a.canReview)fail('仅财务或管理员可下载接收回执',403)
      return db.prepare("SELECT id,created_at,applied_at FROM hr_worksheet_imports WHERE school_id=? AND actor_id=? AND applied_at IS NOT NULL AND json_extract(package_json,'$.kind')='grade-audit' AND json_extract(package_json,'$.exchange.version')=2 ORDER BY created_at DESC,id LIMIT 50").all(school,user.id)
    }
    if(path==='/api/hr/differences/receipt'&&method==='GET'){
      if(!a.canReview)fail('仅财务或管理员可下载接收回执',403)
      const stage=db.prepare('SELECT * FROM hr_worksheet_imports WHERE id=? AND school_id=? AND actor_id=?').get(url.searchParams.get('id'),school,user.id)
      if(!stage||!stage.applied_at)fail('核对文件尚未确认接收',409)
      const pkg=JSON.parse(stage.package_json)
      if(pkg.kind!=='grade-audit'||pkg.exchange.version!==2)fail('仅自动核对任务可生成接收回执')
      const items=pkg.exchange.requests.map(request=>{
        const row=db.prepare("SELECT * FROM hr_difference_snapshots WHERE school_id=? AND json_extract(source_json,'$.request.requestId')=?").get(school,request.requestId)
        if(!row)fail('缺少请求对应的已接收快照',409)
        return {requestId:request.requestId,sourceFingerprint:request.sourceFingerprint,ruleFingerprint:request.ruleFingerprint,snapshotId:row.id,receivedAt:row.received_at}
      })
      return {format:'gongzi.hr-grade-audit-receipt',version:1,schoolCode:schoolAccounts.fiscalCode(a.school),schoolName:a.school.school_name,items}
    }
    if(path==='/api/hr/differences/import-preview'&&method==='POST'){
      const plan=importPlan(b,a),id=randomUUID()
      if(!plan.errors.length)db.prepare('INSERT INTO hr_worksheet_imports VALUES(?,?,?,?,?,?,NULL)').run(id,school,user.id,JSON.stringify({kind:'grade-audit',exchange:b}),JSON.stringify(plan.entries.map(e=>[e.entry.person_uid,e.fingerprint,e.evidenceFingerprint])),new Date().toISOString())
      return {id,...plan,notice:'仅留存核对来源与结果，不修改人事或工资；旧文件仍显示原生成时间。'}
    }
    if(path==='/api/hr/differences/import-apply'&&method==='POST')return transaction(()=>{
      const stage=db.prepare('SELECT * FROM hr_worksheet_imports WHERE id=? AND school_id=? AND actor_id=?').get(b.id,school,user.id)
      if(!stage)fail('预览不存在',404)
      const data=JSON.parse(stage.package_json);if(data.kind!=='grade-audit')fail('预览类别不符')
      if(!a.canReview)fail('当前账号无接收权限',403)
      if(stage.applied_at)return {imported:0,repeated:true}
      const plan=importPlan(data.exchange,a)
      if(plan.errors.length||JSON.stringify(plan.entries.map(e=>[e.entry.person_uid,e.fingerprint,e.evidenceFingerprint]))!==stage.expected_json)fail('预览后人员资料已变化或岗位标准已变化，请重新核对',409)
      let imported=0
      for(const e of plan.entries)if(!e.acceptedId){saveDifference(e.entry,user,a,e.request);imported++}
      db.prepare('UPDATE hr_worksheet_imports SET applied_at=? WHERE id=?').run(new Date().toISOString(),stage.id)
      return {imported,repeatedRequests:plan.entries.length-imported}
    })
    if(path==='/api/hr/differences'&&method==='GET')return db.prepare('SELECT * FROM hr_difference_snapshots WHERE school_id=? ORDER BY rowid DESC'+(url.searchParams.get('export')==='all'?'':' LIMIT 500')).all(school).map(view)
    if(path==='/api/hr/differences'&&method==='POST')return transaction(()=>saveDifference(b,user,a))
    if(path==='/api/hr/coordination'&&method==='POST')return transaction(()=>{
      const r=db.prepare('SELECT * FROM hr_difference_snapshots WHERE school_id=? AND id=?').get(school,people.text(b.difference_id,100));if(!r)fail('差异不存在',404)
      const v=view(r);if(b.base_fingerprint!==r.fingerprint||b.expected_events!==v.history.length||v.stale||v.expired||v.superseded)fail('资料或协调记录已变化，请重新登记核对',409)
      const reason=people.text(b.reason);let decision='',department='',execution='',until=''
      if(b.kind==='decision'){
        if(!a.canManage)fail('仅管理员可确认协调决定',403)
        if(!['correct','reasonable'].includes(b.decision))fail('协调决定无效')
        decision=b.decision
        if(decision==='reasonable'){until=people.date(b.valid_until);if(until<new Date().toISOString().slice(0,10))fail('有效期不能早于今天')}
        else{if(!['hr','finance','both'].includes(b.responsible_department))fail('落实部门无效');department=b.responsible_department;execution=period(b.execution_period)}
      }else if(b.kind==='implemented'){
        if(!['hr','finance','hr_finance'].includes(a.role)||v.state!=='待部门落实')fail('当前账号或状态不能记录部门落实',403)
        department=a.role==='hr_finance'?b.responsible_department:a.role
        if(!['hr','finance'].includes(department))fail('兼岗账号须明确本次落实的人事或财务职责')
        const d=[...v.history].reverse().find(e=>e.kind==='decision');if(![department,'both'].includes(d.responsible_department))fail('不是本部门的落实事项',403)
        execution=period(b.execution_period)
      }else if(b.kind==='review'){
        if(!a.canManage||v.state!=='待管理员复核')fail('须各责任部门落实后由管理员复核',403)
      }else if(b.kind!=='note')fail('协调动作无效')
      db.prepare('INSERT INTO hr_coordination_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),school,r.id,r.fingerprint,b.kind,decision,reason,department,execution,until,user.id,user.username,new Date().toISOString())
      return view(r)
    })
    fail('协调接口不存在',404)
  }
  return {handle,list:school=>db.prepare('SELECT * FROM hr_difference_snapshots WHERE school_id=? ORDER BY rowid DESC').all(school).map(view)}
}
module.exports={createHrCoordination}
