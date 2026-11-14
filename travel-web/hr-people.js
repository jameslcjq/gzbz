const { randomUUID, createHash } = require('node:crypto')
const { hrDefinition } = require('./hr-worksheet-rules.cjs')

function createHrPeople({ db, transaction, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS hr_people(school_id INTEGER NOT NULL,person_uid TEXT NOT NULL,current_identity TEXT NOT NULL,current_name TEXT NOT NULL,revision INTEGER NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(school_id,person_uid),UNIQUE(school_id,current_identity));
    CREATE TABLE IF NOT EXISTS hr_person_events(id TEXT PRIMARY KEY,school_id INTEGER NOT NULL,person_uid TEXT NOT NULL,kind TEXT NOT NULL,effective_date TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,basis TEXT NOT NULL,actor_id INTEGER NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS hr_person_events_no_update BEFORE UPDATE ON hr_person_events BEGIN SELECT RAISE(ABORT,'person events are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS hr_person_events_no_delete BEFORE DELETE ON hr_person_events BEGIN SELECT RAISE(ABORT,'person events are immutable'); END;`)
  const text = (v,max=2000) => { if(typeof v!=='string'||!v.trim()||v.length>max)fail('必填资料为空或过长');return v.trim() }
  const date = v => { if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('生效日期无效');return v }
  const rows = school => db.prepare('SELECT * FROM hr_worksheet_rows WHERE school_id=? ORDER BY table_name,uid').all(school).map(r=>({...r,values:JSON.parse(r.values_json)}))
  const identity = r => String(r.values[hrDefinition(r.table_name).identity]).trim().toUpperCase()
  function get(school,uid) { const p=db.prepare('SELECT * FROM hr_people WHERE school_id=? AND person_uid=?').get(school,uid);if(!p)fail('人员不存在',404);return p }
  function fingerprint(school,uid) {
    const p=get(school,uid)
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='hr_profile_cutovers'").get()&&db.prepare('SELECT 1 FROM hr_profile_cutovers WHERE school_id=?').get(school)){const records=db.prepare('SELECT record_uid,revision,data_json FROM hr_profile_records WHERE school_id=? AND person_uid=? ORDER BY record_uid').all(school,uid);return createHash('sha256').update(JSON.stringify([p.revision,records])).digest('hex')}
    return createHash('sha256').update(JSON.stringify([p.revision,rows(school).filter(r=>identity(r)===p.current_identity).map(r=>[r.table_name,r.uid,r.revision,r.values])])).digest('hex')
  }
  function preview(a,b) {
    const p=get(a.school.id,text(b.person_uid,100));if(p.revision!==b.revision)fail('人员资料已变化',409)
    const nextIdentity=text(b.identity,80).toUpperCase(),name=text(b.name,100),all=rows(a.school.id)
    const linked=all.filter(r=>identity(r)===p.current_identity)
    if(!linked.length||linked.some(r=>String(r.values.姓名).trim()!==p.current_name))fail('七表关联不一致，须先核实',409)
    if(all.some(r=>identity(r)!==p.current_identity&&(identity(r)===nextIdentity||String(r.values.姓名).trim()===name))||db.prepare('SELECT 1 FROM hr_people WHERE school_id=? AND current_identity=? AND person_uid<>?').get(a.school.id,nextIdentity,p.person_uid))fail('目标身份或同名人员已存在，不能自动合并',409)
    return {person:p,identity:nextIdentity,name,fingerprint:fingerprint(a.school.id,p.person_uid),affected:linked.map(r=>({table:r.table_name,uid:r.uid,revision:r.revision})),notice:'仅更正云端七表；历史工资不改。桌面回导仍须核对原身份。'}
  }
  function handle(path,method,b,url,user,a) {
    const school=a.school.id
    if(path==='/api/hr/people/retrospective'&&method==='GET'){
      const p=get(school,text(url.searchParams.get('person_uid'),100))
      const events=db.prepare('SELECT * FROM hr_person_events WHERE school_id=? AND person_uid=? ORDER BY effective_date,id').all(school,p.person_uid)
      for(const submission of db.prepare("SELECT id,data_json FROM hr_submissions WHERE school_id=? AND kind='appointment' AND status='approved' ORDER BY id").all(school)){
        const value=JSON.parse(submission.data_json)
        if(value.identity_snapshot.trim().toUpperCase()===p.current_identity)events.push({id:submission.id,kind:'appointment',effective_date:value.effective_date,basis:value.basis_document})
      }
      const snapshot=db.prepare("SELECT * FROM hr_difference_snapshots WHERE school_id=? AND person_uid=? AND json_type(source_json,'$.historySource')='object' ORDER BY source_generated_at DESC,received_at DESC,id DESC LIMIT 1").get(school,p.person_uid)
      const source=snapshot?JSON.parse(snapshot.source_json):null,history=source?.historySource
      const stale=source&&source.hrFingerprint!==fingerprint(school,p.person_uid)
      return {sourceGeneratedAt:snapshot?.source_generated_at||null,receivedAt:snapshot?.received_at||null,status:history?.status||'unknown',stale:Boolean(stale),notice:'仅为本地传来的历史快照；补发补扣与本次变动没有唯一关联，处理情况待财务核对。不自动补发，不改封存工资。',events:events.map(event=>({id:event.id,effectiveDate:event.effective_date,kind:event.kind,basis:event.basis,periods:history?.status==='available'?history.periods.filter(r=>r.period>=event.effective_date.slice(0,7)):[],processing:'待财务核对'}))}
    }
    if(path==='/api/hr/people'&&method==='GET')return db.prepare('SELECT * FROM hr_people WHERE school_id=? ORDER BY current_name,person_uid').all(school)
    if(path==='/api/hr/people/events'&&method==='GET'){get(school,url.searchParams.get('person_uid'));return db.prepare('SELECT * FROM hr_person_events WHERE school_id=? AND person_uid=? ORDER BY created_at,id').all(school,url.searchParams.get('person_uid'))}
    if(!a.canManage&&!['hr','hr_finance'].includes(a.role))fail('仅人事或管理员可记录人员变更',403)
    if(path==='/api/hr/people/link'&&method==='POST')return transaction(()=>{
      const id=text(b.identity,80).toUpperCase(),linked=rows(school).filter(r=>identity(r)===id),names=new Set(linked.map(r=>String(r.values.姓名).trim()))
      if(!linked.some(r=>hrDefinition(r.table_name).single)||names.size!==1)fail('人员主表不存在或姓名不一致')
      const old=db.prepare('SELECT * FROM hr_people WHERE school_id=? AND current_identity=?').get(school,id);if(old)return old
      const uid=randomUUID(),now=new Date().toISOString();db.prepare('INSERT INTO hr_people VALUES(?,?,?,?,1,?,?,?)').run(school,uid,id,[...names][0],user.username,now,now);return get(school,uid)
    })
    if(path==='/api/hr/people/identity-preview'&&method==='POST')return preview(a,b)
    if(path==='/api/hr/people/change'&&method==='POST')return transaction(()=>{
      const p=get(school,text(b.person_uid,100));if(p.revision!==b.revision)fail('人员资料已变化',409)
      const effective=date(b.effective_date),basis=text(b.basis),now=new Date().toISOString();let after
      if(b.kind==='identity'){
        if(!a.canManage)fail('身份更正须学校管理员确认',403)
        if(effective>now.slice(0,10))fail('身份更正会立即更新七表，不能填写尚未到达的生效日期')
        const plan=preview(a,b);if(plan.fingerprint!==b.fingerprint)fail('预览后资料已变化，请重新核对',409)
        after={identity:plan.identity,name:plan.name,affected:plan.affected}
        for(const r of rows(school).filter(r=>identity(r)===p.current_identity)){
          r.values[hrDefinition(r.table_name).identity]=plan.identity;r.values.姓名=plan.name
          db.prepare('UPDATE hr_worksheet_rows SET values_json=?,revision=revision+1,updated_by=?,updated_at=? WHERE school_id=? AND table_name=? AND uid=?').run(JSON.stringify(r.values),user.username,now,school,r.table_name,r.uid)
        }
        db.prepare('UPDATE hr_people SET current_identity=?,current_name=? WHERE school_id=? AND person_uid=?').run(plan.identity,plan.name,school,p.person_uid)
      }else if(b.kind==='status'){
        if(!['在职','调出','退休','离职','停薪','复职'].includes(b.status))fail('任职状态无效');after={status:b.status}
      }else fail('人员变更类别无效')
      db.prepare('INSERT INTO hr_person_events VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),school,p.person_uid,b.kind,effective,JSON.stringify(p),JSON.stringify(after),basis,user.id,user.username,now)
      db.prepare('UPDATE hr_people SET revision=revision+1,updated_at=? WHERE school_id=? AND person_uid=?').run(now,school,p.person_uid)
      return {person:get(school,p.person_uid),retrospective:effective<now.slice(0,10),notice:'已留存事件；不修改历史工资，不据此自动调出或停发工资。'}
    })
    fail('人员接口不存在',404)
  }
  return {handle,get,fingerprint,text,date}
}
module.exports={createHrPeople}
