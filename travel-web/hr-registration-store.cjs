const {randomUUID} = require('node:crypto')
const {readRegistration,previewRegistration} = require('./hr-registration-import.cjs')

// Constructed only by the isolated migration harness until canonical-source cutover is tested.
function createRegistrationStore({db,transaction}) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_people'").get()) throw Error('须先初始化现有稳定人员标识服务')
  db.exec(`CREATE TABLE IF NOT EXISTS hr_profile_basics (
    school_id INTEGER NOT NULL,person_uid TEXT NOT NULL,revision INTEGER NOT NULL,values_json TEXT NOT NULL,
    PRIMARY KEY(school_id,person_uid),FOREIGN KEY(school_id,person_uid) REFERENCES hr_people(school_id,person_uid));
    CREATE TABLE IF NOT EXISTS hr_registration_batches (
    batch_uid TEXT PRIMARY KEY,school_id INTEGER NOT NULL,actor_id INTEGER NOT NULL,source_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,preview_json TEXT NOT NULL,created_at TEXT NOT NULL,receipt_json TEXT);
    CREATE TABLE IF NOT EXISTS hr_profile_versions (
    version_uid TEXT PRIMARY KEY,school_id INTEGER NOT NULL,person_uid TEXT NOT NULL,revision INTEGER NOT NULL,
    before_json TEXT NOT NULL,after_json TEXT NOT NULL,as_of TEXT NOT NULL,batch_uid TEXT NOT NULL,
    actor_id INTEGER NOT NULL,actor_name TEXT NOT NULL,recorded_at TEXT NOT NULL,
    UNIQUE(school_id,person_uid,revision),FOREIGN KEY(school_id,person_uid) REFERENCES hr_people(school_id,person_uid));
    CREATE TRIGGER IF NOT EXISTS hr_profile_versions_no_update BEFORE UPDATE ON hr_profile_versions BEGIN SELECT RAISE(ABORT,'profile history is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS hr_profile_versions_no_delete BEFORE DELETE ON hr_profile_versions BEGIN SELECT RAISE(ABORT,'profile history is immutable'); END;`)
  function authorize(actor) {
    if (!actor || !Number.isInteger(actor.schoolId) || !Number.isInteger(actor.id) || !actor.username || !actor.roles?.includes('hr')) throw Error('仅已授权本校人事可执行登记表导入')
  }
  function existing(school) {
    return db.prepare(`SELECT p.*,b.revision AS basic_revision,b.values_json FROM hr_people p
      LEFT JOIN hr_profile_basics b ON b.school_id=p.school_id AND b.person_uid=p.person_uid WHERE p.school_id=?`).all(school)
      .map(p=>({personUid:p.person_uid,identity:p.current_identity,revision:p.basic_revision ?? 0,
        basic:p.values_json?JSON.parse(p.values_json):{'姓名':p.current_name,'身份证号码':p.current_identity}}))
  }
  function preview(actor,bytes,options) {
    authorize(actor)
    if (options.schoolCode !== actor.schoolCode || options.schoolName !== actor.schoolName) throw Error('目标学校与授权学校不一致')
    const parsed=readRegistration(bytes,options)
    if (parsed.errors.length) return {batchUid:null,errors:parsed.errors,notes:parsed.notes,validRows:parsed.rows.length}
    const rows=previewRegistration(parsed,existing(actor.schoolId)),uid=randomUUID()
    db.prepare('INSERT INTO hr_registration_batches VALUES(?,?,?,?,?,?,?,NULL)').run(uid,actor.schoolId,actor.id,parsed.sha256,JSON.stringify(parsed),JSON.stringify(rows),new Date().toISOString())
    return {batchUid:uid,rows,notes:parsed.notes}
  }
  function apply(actor,batchUid,decisions={}) {
    authorize(actor)
    return transaction(()=>{
      const batch=db.prepare('SELECT * FROM hr_registration_batches WHERE batch_uid=? AND school_id=? AND actor_id=?').get(batchUid,actor.schoolId,actor.id)
      if (!batch) throw Error('导入预览不存在或无权使用')
      if (batch.receipt_json) return JSON.parse(batch.receipt_json)
      const parsed=JSON.parse(batch.payload_json),plan=JSON.parse(batch.preview_json)
      const current=previewRegistration(parsed,existing(actor.schoolId))
      if (JSON.stringify(current)!==JSON.stringify(plan)) throw Error('预览后档案已变化，请重新预览')
      const allowed=new Set(plan.flatMap(row=>row.changes.filter(c=>c.conflict).map(c=>`${row.line}:${c.field}`)))
      if (Object.keys(decisions).some(key=>!allowed.has(key))) throw Error('含不属于本次冲突的处理选择')
      const now=new Date().toISOString(),result={batchUid,inserted:0,updated:0,unchanged:0,pendingDetailRows:0}
      for (const row of plan) {
        let personUid=row.personUid
        const before=personUid?existing(actor.schoolId).find(p=>p.personUid===personUid).basic:{}
        const after={...before}
        for (const change of row.changes) {
          const decision=decisions[`${row.line}:${change.field}`]
          if (change.conflict && !['keep','replace'].includes(decision)) throw Error('非空字段冲突须逐项确认保留或替换')
          if (change.conflict && change.field==='姓名' && decision==='replace') throw Error('姓名更正须走身份更正流程')
          if (!change.conflict || decision==='replace') after[change.field]=change.after
        }
        if (row.details.length) result.pendingDetailRows++
        if (personUid && JSON.stringify(before)===JSON.stringify(after)) {result.unchanged++;continue}
        if (!personUid) {
          personUid=randomUUID()
          db.prepare('INSERT INTO hr_people(school_id,person_uid,current_identity,current_name,revision,created_by,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?)').run(actor.schoolId,personUid,row.identity,row.name,actor.username,now,now)
          result.inserted++
        } else result.updated++
        const revision=row.baseRevision+1
        db.prepare(`INSERT INTO hr_profile_basics VALUES(?,?,?,?) ON CONFLICT(school_id,person_uid)
          DO UPDATE SET revision=excluded.revision,values_json=excluded.values_json`).run(actor.schoolId,personUid,revision,JSON.stringify(after))
        db.prepare('INSERT INTO hr_profile_versions VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),actor.schoolId,personUid,revision,JSON.stringify(before),JSON.stringify(after),parsed.asOf,batchUid,actor.id,actor.username,now)
      }
      db.prepare('UPDATE hr_registration_batches SET receipt_json=? WHERE batch_uid=?').run(JSON.stringify(result),batchUid)
      return result
    })
  }
  return {preview,apply,existing}
}
module.exports={createRegistrationStore}
