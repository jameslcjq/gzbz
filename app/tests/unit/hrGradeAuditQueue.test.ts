import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {createRequire} from 'node:module'
import { beforeEach,afterEach,it,expect,vi } from 'vitest'
import { gradeFixture } from '../fixtures/hrSalaryGradeAudit'
import {appointmentFixture,standardFixture,evidenceMeta} from '../fixtures/hrSalaryGradeEvidence'
const state=vi.hoisted(()=>({db:undefined as DatabaseSync|undefined,root:'',permission:true,paths:0}))
vi.mock('electron',()=>({app:{isPackaged:true,getPath:()=>state.root}}))
vi.mock('../../src/main/db/connection',()=>({
 getDatabase:async()=>state.db,
 all:async(db:DatabaseSync,sql:string,params:unknown[]=[])=>db.prepare(sql).all(...params as []),
 get:async(db:DatabaseSync,sql:string,params:unknown[]=[])=>db.prepare(sql).get(...params as []),
 run:async(db:DatabaseSync,sql:string,params:unknown[]=[])=>db.prepare(sql).run(...params as []),
 exec:async(db:DatabaseSync,sql:string)=>db.exec(sql)
}))
vi.mock('../../src/main/core/auth/authService',()=>({getCurrentAuthSession:()=>({authenticated:true,username:'fixture-admin'})}))
vi.mock('../../src/main/core/permissions/permissions',()=>({assertPermission:(p:string)=>{if(!state.permission&&p!=='payroll.view')throw Error('权限不足')}}))
vi.mock('../../src/main/config/paths',()=>({getUniqueDataOutputPath:()=>join(state.root,`export-${++state.paths}.json`)}))
import {readRetainedSchemaSql} from '../../src/main/db/schema'
import {ensureGradeEvidenceSchema} from '../../src/main/db/gradeEvidenceSchema'
import {ensureHrGradeAuditQueueSchema} from '../../src/main/db/hrGradeAuditQueueSchema'
import {ensureSyncSchema} from '../../src/main/services/sync/syncSchema'
import {hrGradeAuditCollaboration as call} from '../../src/main/services/hrGradeAuditQueue'
import {withExclusiveBusinessOperation} from '../../src/main/services/businessOperationGate'
import {ensureHistorySalarySchema} from '../../src/main/db/historySalarySchema'
import {seedAuditHistory} from '../fixtures/hrAuditHistory'
import {previewHrSalaryGradeAudit} from '../../src/main/services/hrSalaryGradeAudit'

beforeEach(async()=>{
 state.root=mkdtempSync(join(tmpdir(),'audit-queue-'));state.permission=true;state.paths=0
 const db=state.db=new DatabaseSync(join(state.root,'source.sqlite'))
 Object.defineProperty(db,'transaction',{value:(fn:()=>unknown)=>()=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}})
 db.exec(readRetainedSchemaSql());ensureGradeEvidenceSchema(db as never);ensureHrGradeAuditQueueSchema(db as never);await ensureSyncSchema(db as never)
 db.exec("CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT);INSERT INTO sync_nodes(node_id,role) VALUES('fixture-node','self')")
 db.prepare('INSERT INTO app_settings VALUES(?,?)').run('unit',JSON.stringify({unitImportCode:'999991',unitFullName:'虚构学校'}))
 const f=gradeFixture()
 for(const [name,r,id] of [['人事信息',f.hr,'身份证号码'],['在职工资',f.salary,'证件号码'],['岗位工资对照',f.lookup,'']] as const){
   const values:Record<string,string|number>={...r.values,id:r.recordId,md_updated_at:r.updatedAt}
   if(id){values[id]=r.identity;values.姓名=r.name}if(name==='在职工资')values.单位编码='999991'
   const keys=Object.keys(values);db.prepare(`INSERT INTO "${name}" (${keys.map(k=>`"${k}"`).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...Object.values(values))
 }
})
afterEach(()=>{state.db?.close();rmSync(state.root,{recursive:true,force:true})})
function receipt(request:Record<string,string>){return {format:'gongzi.hr-grade-audit-receipt',version:1,schoolCode:'999991',schoolName:'虚构学校',items:[{requestId:request.requestId,sourceFingerprint:request.sourceFingerprint,ruleFingerprint:request.ruleFingerprint,snapshotId:randomUUID(),receivedAt:'2026-11-14T00:00:00Z'}]}}
it('AUTO-AUDIT: unpaired source changes generate durable incremental tasks; retry/export/receipt are idempotent',async()=>{
 expect((await call({action:'collect'})).generated).toBe(1)
 expect((await call({action:'collect'})).generated).toBe(0)
 const first=await call({action:'export'}),packet=JSON.parse(readFileSync(first.files![0],'utf8'))
 expect(packet.version).toBe(2);expect(packet.requests).toHaveLength(1)
 expect(packet.requests[0].payload).not.toContain('recordId');expect(packet.requests[0].payload).not.toContain('工资卡')
 const again=await call({action:'export'}),repeatedPacket=JSON.parse(readFileSync(again.files![0],'utf8'))
 expect(repeatedPacket.requests).toEqual(packet.requests)
 const ack=receipt(packet.requests[0])
 expect((await call({action:'receipt',receipt:ack})).accepted).toBe(1)
 expect((await call({action:'receipt',receipt:ack})).repeated).toBe(1)
 state.db!.close()
 const reopened=state.db=new DatabaseSync(join(state.root,'source.sqlite'))
 Object.defineProperty(reopened,'transaction',{value:(fn:()=>unknown)=>()=>{reopened.exec('BEGIN IMMEDIATE');try{const r=fn();reopened.exec('COMMIT');return r}catch(e){reopened.exec('ROLLBACK');throw e}}})
 expect((await call({action:'collect'})).generated).toBe(0)
 expect((await call({action:'receipt',receipt:ack})).repeated).toBe(1)
 await expect(call({action:'receipt',receipt:{...ack,schoolCode:'999992'}})).rejects.toThrow('学校')
 await expect(call({action:'receipt',receipt:{...ack,items:[{...ack.items[0],sourceFingerprint:'0'.repeat(64)}]}})).rejects.toThrow('摘要')
 state.db!.exec("UPDATE 在职工资 SET 岗位工资='9999',md_updated_at='2026-11-14'")
 const changed=await call({action:'collect'});expect(changed.generated).toBe(1);expect(changed.tasks.filter(t=>t.state==='superseded')).toHaveLength(1)
 expect(state.db!.prepare('SELECT receipt_json FROM hr_grade_audit_outbox WHERE request_id=?').get(ack.items[0].requestId)!.receipt_json).toBeTruthy()
 expect((await call({action:'receipt',receipt:ack})).repeated).toBe(1)
 expect((await call({action:'list'})).tasks.find(t=>t.requestId===ack.items[0].requestId)!.state).toBe('superseded')
})
it('denied permissions, sync conflicts and initial baseline block writes and receipt is atomic',async()=>{
 state.permission=false
 expect((await call({action:'list'})).tasks).toEqual([])
 await expect(call({action:'collect'})).rejects.toThrow('权限')
 await expect(call({action:'export'})).rejects.toThrow('权限')
 await expect(call({action:'receipt',receipt:{}})).rejects.toThrow('权限')
 state.permission=true
 state.db!.exec("INSERT INTO sync_local_state(key,value) VALUES('baseline_role','receiver'),('baseline_status','importing')")
 await expect(call({action:'collect'})).rejects.toThrow('首次同步')
 state.db!.exec("UPDATE sync_local_state SET value='complete' WHERE key='baseline_status'")
 const out=await call({action:'export'}),p=JSON.parse(readFileSync(out.files![0],'utf8')),ack=receipt(p.requests[0])
 const bad={...ack,items:[...ack.items,{...ack.items[0],requestId:randomUUID()}]}
 await expect(call({action:'receipt',receipt:bad})).rejects.toThrow('任务编号')
 expect((await call({action:'list'})).tasks[0].state).toBe('exported')
 state.db!.prepare("INSERT INTO sync_conflicts(table_name,sync_uid,source_node_id,sequence,status) VALUES('hr_grade_audit_outbox','fixture','peer',1,'open')").run()
 await expect(call({action:'receipt',receipt:ack})).rejects.toThrow('双机冲突')
 await expect(call({action:'export'})).rejects.toThrow('双机冲突')
})
it('deleted sources are explicit notices, source changes survive restart and a lost cursor does not duplicate tasks',async()=>{
 await call({action:'collect'})
 state.db!.exec("DELETE FROM 人事信息; UPDATE 在职工资 SET 证件号码='TEST-B',姓名='虚构乙'")
 const result=await call({action:'collect'});expect(result.generated).toBe(2)
 const removed=state.db!.prepare("SELECT payload_json FROM hr_grade_audit_outbox WHERE person_identity='TEST-A' AND state='ready'").get()!
 expect(JSON.parse(String(removed.payload_json)).removedFromSources).toBe(true)
 state.db!.exec('DELETE FROM hr_grade_audit_cursor')
 expect((await call({action:'collect'})).generated).toBe(0)
 state.db!.prepare('VACUUM INTO ?').run(join(state.root,'backup.sqlite'))
 // One initial task plus a new person's task and a removal notice.
 const backup=new DatabaseSync(join(state.root,'backup.sqlite'));try{expect(backup.prepare('SELECT COUNT(*) n FROM hr_grade_audit_outbox').get()!.n).toBe(3)}finally{backup.close()}
})
it('exclusive data operations defer collection without moving the cursor',async()=>{
 let release!:()=>void
 const exclusive=withExclusiveBusinessOperation('隔离同步',()=>new Promise<void>(resolve=>{release=resolve}))
 await Promise.resolve()
 await expect(call({action:'collect'})).rejects.toThrow('隔离同步')
 release();await exclusive
 expect(state.db!.prepare('SELECT COUNT(*) n FROM hr_grade_audit_cursor').get()!.n).toBe(0)
 expect((await call({action:'collect'})).generated).toBe(1)
})
it('AUTO-AUDIT end to end: real desktop packet -> web preview/apply -> persistent receipt -> desktop, including repeated file and changed payload',async()=>{
 await ensureHistorySalarySchema(state.db as never);seedAuditHistory(state.db!)
 const require=createRequire(import.meta.url),cloud=new DatabaseSync(':memory:')
 const fail=(m:string,status:number)=>{throw Object.assign(Error(m),{status})},transaction=(fn:()=>unknown)=>{cloud.exec('BEGIN');try{const r=fn();cloud.exec('COMMIT');return r}catch(e){cloud.exec('ROLLBACK');throw e}}
 try{
  require('../../../travel-web/hr-collaboration.js').createHrCollaboration({db:cloud})
  const people=require('../../../travel-web/hr-people.js').createHrPeople({db:cloud,fail,transaction})
  const web=require('../../../travel-web/hr-coordination.js').createHrCoordination({db:cloud,fail,transaction,people,schoolAccounts:{fiscalCode:()=> '999991'}})
  const f=gradeFixture(),access={school:{id:1,school_name:'虚构学校'},canReview:true,canManage:true},actor={id:7,username:'fixture-finance'}
  cloud.prepare('INSERT INTO hr_people VALUES(1,?,?,?,1,?,?,?)').run('stable-person',f.hr.identity,f.hr.name,'fixture','2026-01-01','2026-01-01')
  const invoke=(route:string,body?:unknown,query='')=>web.handle('/api/hr/differences/'+route,body?'POST':'GET',body,new URL('http://fixture/?'+query),actor,access)
  const output=await call({action:'export'}),packet=JSON.parse(readFileSync(output.files![0],'utf8'))
  const plan=invoke('import-preview',packet);expect(plan.errors).toEqual([])
  expect(()=>invoke('receipt',undefined,'id='+plan.id)).toThrow('尚未确认')
  expect(invoke('import-apply',{id:plan.id}).imported).toBe(1)
  cloud.prepare('INSERT INTO hr_person_events VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('history-event',1,'stable-person','status','2026-10-01','{}','{"status":"退休"}','虚构追溯依据',7,'fixture-finance','2026-11-01')
  const trace=people.handle('/api/hr/people/retrospective','GET',null,new URL('http://fixture/?person_uid=stable-person'),actor,access)
  expect(trace.status).toBe('available');expect(trace.events[0].periods.map((r:{period:string})=>r.period)).toEqual(['2026-10'])
  expect(trace.events[0].processing).toBe('待财务核对');expect(trace.events[0].periods[0].sealed).toBe(false)
  expect(()=>people.handle('/api/hr/people/retrospective','GET',null,new URL('http://fixture/?person_uid=stable-person'),actor,{...access,school:{id:2}})).toThrow('不存在')
  const ack=invoke('receipt',undefined,'id='+plan.id)
  expect((await call({action:'receipt',receipt:ack})).accepted).toBe(1)
  expect((await call({action:'receipt',receipt:ack})).repeated).toBe(1)
  cloud.prepare('UPDATE hr_people SET current_identity=?,current_name=?,revision=revision+1').run('TEST-CORRECTED','虚构更正甲')
  const retry=invoke('import-preview',packet);expect(retry.errors).toEqual([])
  expect(invoke('import-apply',{id:retry.id})).toMatchObject({imported:0,repeatedRequests:1})
  expect(invoke('receipt',undefined,'id='+retry.id)).toEqual(ack)
  cloud.prepare('VACUUM INTO ?').run(join(state.root,'web-backup.sqlite'))
  const restored=new DatabaseSync(join(state.root,'web-backup.sqlite'))
  try{
    const restoredPeople=require('../../../travel-web/hr-people.js').createHrPeople({db:restored,fail,transaction})
    const restoredWeb=require('../../../travel-web/hr-coordination.js').createHrCoordination({db:restored,fail,transaction,people:restoredPeople,schoolAccounts:{fiscalCode:()=> '999991'}})
    expect(restoredWeb.handle('/api/hr/differences/receipt','GET',null,new URL('http://fixture/?id='+plan.id),actor,access)).toEqual(ack)
  }finally{restored.close()}
  expect(cloud.prepare('SELECT COUNT(*) n FROM hr_difference_snapshots').get()!.n).toBe(1)
  expect(invoke('receipts')).toHaveLength(2)
  cloud.prepare('INSERT INTO hr_person_events VALUES(1,1,?,?,?,?,?,?,?,?,?)').run('stable-person','identity','2026-01-01',JSON.stringify({current_identity:f.hr.identity,current_name:f.hr.name}),JSON.stringify({identity:'TEST-CORRECTED',name:'虚构更正甲'}),'虚构身份更正依据',7,'fixture-finance','2026-01-01')
  state.db!.exec("UPDATE 在职工资 SET 岗位工资='8888'")
  const changedOutput=await call({action:'export'}),changedPacket=JSON.parse(readFileSync(changedOutput.files![0],'utf8'))
  const correctedPlan=invoke('import-preview',changedPacket)
  expect(correctedPlan.errors).toEqual([]);expect(correctedPlan.entries[0].entry.description).toContain('已确认身份更正记录')
  invoke('import-apply',{id:correctedPlan.id})
  expect((await call({action:'receipt',receipt:invoke('receipt',undefined,'id='+correctedPlan.id)})).accepted).toBe(1)
  cloud.prepare('INSERT INTO hr_people VALUES(1,?,?,?,1,?,?,?)').run('other-person',f.hr.identity,f.hr.name,'fixture','2026-01-01','2026-01-01')
  const ambiguous=structuredClone(changedPacket);ambiguous.requests[0].requestId=randomUUID()
  expect(invoke('import-preview',ambiguous).errors[0].message).toContain('不同人员')
  const bad=structuredClone(packet);bad.requests[0].payload+=' '
  expect(()=>invoke('import-preview',bad)).toThrow('摘要')
  bad.requests[0].sourceFingerprint=require('node:crypto').createHash('sha256').update(bad.requests[0].payload).digest('hex')
  expect(()=>invoke('import-preview',bad)).toThrow('同一请求编号')
  expect(()=>web.handle('/api/hr/differences/receipt','GET',null,new URL('http://fixture/?id='+plan.id),actor,{...access,school:{id:2,school_name:'虚构其他学校'}})).toThrow('尚未确认')
 }finally{cloud.close()}
})
it('RETROSPECTIVE: real history read is scoped, read-only, ambiguity blocks association and changed history regenerates tasks',async()=>{
 await ensureHistorySalarySchema(state.db as never);seedAuditHistory(state.db!)
 const before=state.db!.prepare('SELECT total_changes() n').get()
 state.db!.exec('PRAGMA query_only=ON')
 const audit=await previewHrSalaryGradeAudit(),row=JSON.parse(JSON.stringify(audit.rows[0]))
 expect(row.historySource.status).toBe('available')
 expect(row.historySource.periods.map((p:{period:string})=>p.period)).toEqual(['2026-09','2026-10'])
 expect(row.historySource.periods.map((p:{sealed:boolean})=>p.sealed)).toEqual([true,false])
 expect(JSON.stringify(row.historySource)).not.toContain('values_json')
 expect(state.db!.prepare('SELECT total_changes() n').get()).toEqual(before)
 state.db!.exec('PRAGMA query_only=OFF')
 expect((await call({action:'collect'})).generated).toBe(1)
 state.db!.exec("UPDATE history_salary_periods SET sealed=1 WHERE id=2")
 expect((await call({action:'collect'})).generated).toBe(1)
 expect((await call({action:'collect'})).generated).toBe(0)
 state.db!.exec("UPDATE history_salary_records SET name='另一虚构人员' WHERE period_id=1")
 const ambiguous=JSON.parse(JSON.stringify((await previewHrSalaryGradeAudit()).rows[0]))
 expect(ambiguous.historySource).toMatchObject({status:'ambiguous',periods:[]})
 state.db!.exec("INSERT INTO sync_conflicts(table_name,sync_uid,source_node_id,sequence,status) VALUES('history_salary_records','fixture','peer',1,'open')")
 await expect(call({action:'export'})).rejects.toThrow('双机冲突')
})
it('local integer ID remapping does not create another task; actual standard changes do',async()=>{
 const insert=(table:string,row:Record<string,string|number>)=>{const keys=Object.keys(row);state.db!.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(row))}
 const {fingerprint:af,...am}=evidenceMeta('fixture-appointment'),{fingerprint:sf,...sm}=evidenceMeta('fixture-standard'),{rates,...standard}=standardFixture()
 insert('hr_post_appointments',{...appointmentFixture(),identity_snapshot:'TEST-A',...am})
 insert('salary_post_standard_versions',{...standard,applicable_scope:'999991',rates_json:JSON.stringify(rates),...sm})
 state.db!.exec("UPDATE 在职工资 SET 工资类别编码='TEST-C'")
 expect((await call({action:'collect'})).generated).toBe(1)
 state.db!.exec('BEGIN;PRAGMA defer_foreign_keys=ON;UPDATE 人事信息 SET id=101;UPDATE hr_post_appointments SET id=201,personnel_id=101;UPDATE salary_post_standard_versions SET id=301;UPDATE 在职工资 SET id=401;COMMIT')
 expect((await call({action:'collect'})).generated).toBe(0)
 state.db!.prepare('UPDATE salary_post_standard_versions SET rates_json=?').run(JSON.stringify([{level:7,amount_cents:399900},{level:8,amount_cents:293500}]))
 expect((await call({action:'collect'})).generated).toBe(1)
})
