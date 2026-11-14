import { createHash, randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { getDatabase, type DatabaseConnection } from '../db/connection'
import { assertPermission } from '../core/permissions/permissions'
import { getCurrentAuthSession } from '../core/auth/authService'
import { assertInitialSyncComplete } from './sync/syncBusinessGuard'
import { withExclusiveBusinessOperation } from './businessOperationGate'
import { previewHrSalaryGradeAudit } from './hrSalaryGradeAudit'
import { compareHrSalaryGrades } from '../../shared/hrSalaryGradeAudit'
import { checkPeriodGrade } from '../../shared/hrSalaryGradeEvidence'
import { HR_GRADE_AUDIT_RULE_VERSION, parseHrGradeAuditReceipt, type HrGradeAuditQueueResult } from '../../shared/hrGradeAuditExchange'

const sourceTables = ['人事信息','在职工资','退休工资','其他工资','岗位工资对照','hr_post_appointments','salary_post_standard_versions','history_salary_periods','history_salary_records']
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const ruleFingerprint = hash(HR_GRADE_AUDIT_RULE_VERSION + compareHrSalaryGrades.toString() + checkPeriodGrade.toString())
const lexical = (a: string,b: string) => a<b?-1:a>b?1:0
function portable(value: unknown): unknown {
  if(Array.isArray(value))return value.map(portable).sort((a,b)=>lexical(JSON.stringify(a),JSON.stringify(b)))
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['recordId','salaryRecordId','personnel_id','fingerprint'].includes(key)).sort(([a],[b])=>lexical(a,b)).map(([key,item])=>[key,portable(item)]))
  return value
}
type Task = {
  sync_uid: string; request_id: string; school_code: string; school_name: string; person_identity: string; period: string
  source_fingerprint: string; rule_fingerprint: string; payload_json: string; origin_actor: string; origin_node: string
  created_at: string; state: string; receipt_json: string | null; last_error: string; supersedes_uid: string | null
}
function unit(db: DatabaseConnection) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key='unit'").get() as {value: string} | undefined
  const value = JSON.parse(row?.value || '{}')
  if (typeof value.unitImportCode !== 'string' || !/^\d{6}$/.test(value.unitImportCode) || typeof value.unitFullName !== 'string' || !value.unitFullName.trim()) throw Error('请先设置本机学校名称及六位财政编码')
  return { code: value.unitImportCode as string, name: value.unitFullName as string }
}
function tasks(db: DatabaseConnection, code: string): Task[] {
  return db.prepare('SELECT * FROM hr_grade_audit_outbox WHERE school_code=? ORDER BY created_at DESC,request_id DESC').all(code) as Task[]
}
function result(db: DatabaseConnection, code: string): HrGradeAuditQueueResult {
  const all = tasks(db,code), superseded = new Set(all.map(r=>r.supersedes_uid).filter(Boolean))
  return {tasks: all.map(r=>({requestId:r.request_id,identity:r.person_identity,period:r.period,state:superseded.has(r.sync_uid)?'superseded':r.state,createdAt:r.created_at,error:r.last_error}))}
}
function assertNoConflicts(db: DatabaseConnection) {
  const names = [...sourceTables,'hr_grade_audit_outbox']
  if (db.prepare(`SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN (${names.map(()=>'?').join(',')}) LIMIT 1`).get(...names)) throw Error('岗位、人事、工资或核对任务存在双机冲突，请先处理')
}
async function collect(db: DatabaseConnection, school: {code:string;name:string}) {
  assertNoConflicts(db)
  const actor=getCurrentAuthSession(), node=db.prepare("SELECT node_id,last_sequence FROM sync_nodes WHERE role='self'").get() as {node_id:string;last_sequence:number} | undefined
  if (!actor.authenticated || !actor.username || !node) throw Error('缺少登录账号或本机同步身份，暂不能生成核对任务')
  // Unpaired installations do not yet capture sync revisions. Read the real source snapshot on both paired and unpaired clients.
  const audit=await previewHrSalaryGradeAudit()
  const signature=hash(JSON.stringify([school,audit.period,audit.rows,ruleFingerprint])), cursor=db.prepare('SELECT source_signature FROM hr_grade_audit_cursor WHERE cursor_key=? AND node_id=?').get(school.code,node.node_id) as {source_signature:string} | undefined
  if(cursor?.source_signature===signature)return {...result(db,school.code),generated:0,unchanged:true}
  if(audit.rows.some(r=>r.salary.some(s=>s.values['单位编码']!==school.code)))throw Error('核对来源包含其他单位工资')
  const period=`${audit.period.year}-${String(audit.period.month).padStart(2,'0')}`
  const previous=tasks(db,school.code).filter(r=>r.period===period&&r.state!=='superseded'), latest=new Map<string,Task>()
  for(const r of previous)if(!latest.has(r.person_identity))latest.set(r.person_identity,r)
  const payloads=new Map<string,string>()
  for(const row of audit.rows){
    // Integer IDs are local to one computer; exchange only identity and stable evidence IDs.
    const payload=JSON.stringify(portable(row))
    const identity=row.identity.trim().toUpperCase()
    if(payloads.has(identity))throw Error('核对来源有重复人员身份，请先核实')
    payloads.set(identity,payload)
  }
  for(const [identity,old] of latest)if(!payloads.has(identity)){
    const prior=JSON.parse(old.payload_json)
    payloads.set(identity,JSON.stringify({identity,name:prior.name,hr:[],salary:[],observation:'来源已删除，需核实',reasons:['本期人事和工资来源均不再包含此身份；不据此认定调出或停发。'],removedFromSources:true}))
  }
  let generated=0
  db.transaction(()=>{
    for(const [identity,payload] of payloads){
      const fingerprint=hash(payload),old=latest.get(identity)
      const predecessors=previous.filter(r=>r.person_identity===identity)
      if(predecessors.length===1&&old?.source_fingerprint===fingerprint&&old.rule_fingerprint===ruleFingerprint)continue
      const id=randomUUID(),blocked=!identity
      db.prepare(`INSERT INTO hr_grade_audit_outbox(sync_uid,request_id,school_code,school_name,person_identity,period,source_fingerprint,rule_fingerprint,payload_json,origin_actor,origin_node,created_at,state,last_error,supersedes_uid) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,id,school.code,school.name,identity,period,fingerprint,ruleFingerprint,payload,actor.username,node.node_id,new Date().toISOString(),blocked?'blocked':'ready',blocked?'人员身份缺失，不能导出，请先核实来源':'',old?.sync_uid??null)
      for(const prior of predecessors)db.prepare("UPDATE hr_grade_audit_outbox SET state='superseded' WHERE request_id=?").run(prior.request_id)
      generated++
    }
    db.prepare('INSERT INTO hr_grade_audit_cursor VALUES(?,?,?,?,?,?) ON CONFLICT(cursor_key) DO UPDATE SET node_id=excluded.node_id,last_sequence=excluded.last_sequence,source_signature=excluded.source_signature,rule_fingerprint=excluded.rule_fingerprint,last_checked_at=excluded.last_checked_at').run(school.code,node.node_id,node.last_sequence,signature,ruleFingerprint,new Date().toISOString())
  })()
  return {...result(db,school.code),generated,unchanged:false}
}
export async function hrGradeAuditCollaboration(input: unknown): Promise<HrGradeAuditQueueResult> {
  if(!input||typeof input!=='object')throw Error('核对任务请求无效')
  const request=input as Record<string,unknown>, action=request.action
  if(!['collect','list','export','receipt'].includes(String(action)))throw Error('核对任务操作无效')
  assertPermission(action==='list'?'payroll.view':action==='receipt'?'payroll.edit':'payroll.export')
  return withExclusiveBusinessOperation('处理人事工资核对任务',async()=>{
    const db=await getDatabase();assertInitialSyncComplete(db)
    const school=unit(db)
    if(action==='list')return result(db,school.code)
    if(action==='collect')return collect(db,school)
    assertNoConflicts(db)
    if(action==='receipt'){
      const receipt=parseHrGradeAuditReceipt(request.receipt)
      if(receipt.schoolCode!==school.code||receipt.schoolName!==school.name)throw Error('回执学校与本机不符')
      let accepted=0,repeated=0
      db.transaction(()=>{
        for(const item of receipt.items){
          const row=db.prepare('SELECT * FROM hr_grade_audit_outbox WHERE request_id=? AND school_code=?').get(item.requestId,school.code) as Task | undefined
          if(!row||row.source_fingerprint!==item.sourceFingerprint||row.rule_fingerprint!==item.ruleFingerprint)throw Error('回执与本机任务编号、来源或规则摘要不符')
          const json=JSON.stringify(item)
          if(row.receipt_json){if(row.receipt_json!==json)throw Error('同一请求收到不同回执，请核实');repeated++;continue}
          if(row.state==='blocked')throw Error('不能接收被阻止任务的回执')
          db.prepare("UPDATE hr_grade_audit_outbox SET state=CASE WHEN state='superseded' THEN state ELSE 'received' END,receipt_json=?,last_error='' WHERE request_id=?").run(json,item.requestId);accepted++
        }
      })()
      return {...result(db,school.code),accepted,repeated}
    }
    await collect(db,school)
    const all=tasks(db,school.code),superseded=new Set(all.map(r=>r.supersedes_uid).filter(Boolean)),groups=new Map<string,Task[]>()
    for(const row of all)if(!superseded.has(row.sync_uid)&&['ready','exported'].includes(row.state))groups.set(row.period,[...(groups.get(row.period)||[]),row])
    if(!groups.size)throw Error('没有可导出的待接收核对任务')
    const {getUniqueDataOutputPath}=await import('../config/paths'),files:string[]=[]
    for(const [period,rows] of groups){
      if(rows.length>20000)throw Error('单月核对任务超过20000条，请先核实')
      const packet={format:'gongzi.hr-grade-audit',version:2,schoolCode:school.code,schoolName:school.name,period:{year:Number(period.slice(0,4)),month:Number(period.slice(5))},generatedAt:new Date().toISOString(),requests:rows.map(r=>({requestId:r.request_id,sourceFingerprint:r.source_fingerprint,ruleFingerprint:r.rule_fingerprint,originActor:r.origin_actor,originNode:r.origin_node,generatedAt:r.created_at,payload:r.payload_json}))}
      const bytes=JSON.stringify(packet,null,2)
      if(Buffer.byteLength(bytes)>5*1024*1024)throw Error('核对文件超过网页5MB限制，尚未导出')
      const filePath=getUniqueDataOutputPath(`${school.code}-自动岗位核对-${period}-${Date.now()}.json`)
      await writeFile(filePath,bytes,{encoding:'utf8',flag:'wx'});files.push(filePath)
      db.transaction(()=>{for(const r of rows)db.prepare("UPDATE hr_grade_audit_outbox SET state='exported' WHERE request_id=? AND receipt_json IS NULL").run(r.request_id)})()
    }
    return {...result(db,school.code),files}
  })
}
