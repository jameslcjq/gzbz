import { randomUUID } from 'node:crypto'
import { getDb, runInTransaction } from '../db/client'
import { getSetting } from './settingsService'
import { getCurrentAuthSession } from '../../core/auth/authService'
import { assertPermission } from '../../core/permissions/permissions'

type Values = { payee_name: string; payee_bank: string; payee_account: string }
type Account = Values & { id:number;sync_uid:string;directory_uid:string|null;directory_state:string;directory_version:number;directory_conflict:number;directory_snapshot_json:string|null }
type Remote = Values & { source_uid:string;state:string;version:number;updated_at:string;merged_into:string|null;conflict:number }
type Receipt = { applied:boolean; row?:Remote & {merged?:Remote[]}; conflictId?:string; current?:Remote; incoming?:unknown }

function valuesOf(input:Record<string,unknown>):Values {
  if(typeof input.payee_name!=='string'||!input.payee_name.trim()||typeof input.payee_account!=='string'||!input.payee_account.trim()||(input.payee_bank!==undefined&&typeof input.payee_bank!=='string'))throw Error('请填写收款人和文本银行账号')
  const values={payee_name:input.payee_name.trim(),payee_bank:String(input.payee_bank??'').trim(),payee_account:input.payee_account.trim()}
  if(Object.values(values).some(value=>value.length>4000))throw Error('账户字段过长')
  return values
}
function pending(uid:string){return getDb().prepare('SELECT request_id FROM payee_directory_outbox WHERE account_sync_uid=? AND receipt_json IS NULL').get(uid)}
function enqueue(account:Account,operation:string,values:Record<string,unknown>,reason:string):void {
  const db=getDb(),actor=getCurrentAuthSession(),node=db.prepare("SELECT node_id FROM sync_nodes WHERE role='self'").get() as {node_id:string}|undefined
  const unitCode=(getSetting('unit_code')||getSetting('mobile.sync.tenantCode')).trim().replace(/[^0-9A-Za-z_-]/g,'').slice(0,48)
  const tenant=getSetting('mobile.sync.tenantId')||process.env.FPGL_DESKTOP_TENANT_ID||(unitCode?`unt_${unitCode}`:'')
  if(!actor.authenticated||!actor.username||!node?.node_id||!account.sync_uid||!tenant)throw Error('缺少本校配置、登录身份或同步标识，不能保存账户操作')
  if(pending(account.sync_uid))throw Error('该账户有待发送操作，请先同步并核对回执')
  const payload={payee_name:account.payee_name,payee_bank:account.payee_bank,payee_account:account.payee_account,...values}
  db.prepare('INSERT INTO payee_directory_outbox(request_id,tenant_id,account_sync_uid,cloud_uid,base_version,operation,values_json,reason,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),tenant,account.sync_uid,account.directory_uid||account.sync_uid,account.directory_version,operation,JSON.stringify(payload),reason,actor.username,node.node_id,new Date().toISOString())
}
export function listManagedPayees():unknown[] {
  return (getDb().prepare('SELECT * FROM bank_account ORDER BY payee_name,id').all() as Account[]).map(row=>{
    const latest=getDb().prepare('SELECT operation,receipt_json FROM payee_directory_outbox WHERE account_sync_uid=? ORDER BY rowid DESC LIMIT 1').get(row.sync_uid) as {operation:string;receipt_json:string|null}|undefined
    const receipt=latest?.receipt_json?JSON.parse(latest.receipt_json):null
    return {...row,directory_pending:Boolean(pending(row.sync_uid)),directory_receipt:receipt?.conflictId?receipt:row.directory_snapshot_json?JSON.parse(row.directory_snapshot_json):receipt}
  })
}
export function assertPayeeActive(account:unknown):void {
  if(typeof account!=='string'||!account.trim())return
  if(getDb().prepare("SELECT 1 FROM bank_account WHERE payee_account=? AND (directory_state!='active' OR directory_conflict!=0)").get(account.trim()))throw Error('收款账号已停用、删除或存在冲突，请先核对账户')
}
export function insertPayee(input:Record<string,unknown>):number {
  assertPermission('reimbursement.edit')
  const values=valuesOf(input)
  return runInTransaction(()=>{
    const db=getDb(),existing=db.prepare('SELECT * FROM bank_account WHERE payee_account=?').get(values.payee_account) as Account|undefined
    if(existing){
      if(existing.directory_state!=='active'||existing.directory_conflict)throw Error('账号已停用、删除或存在冲突，不能通过新增恢复')
      if(existing.payee_name===values.payee_name&&existing.payee_bank===values.payee_bank)return existing.id
      throw Error('账号已存在且资料不同，请在账号管理中核对修改')
    }
    const uid=randomUUID(),id=Number(db.prepare("INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account,created_at,source) VALUES(?,?,?,?,?,'manual')").run(uid,values.payee_name,values.payee_bank,values.payee_account,new Date().toISOString()).lastInsertRowid)
    enqueue(db.prepare('SELECT * FROM bank_account WHERE id=?').get(id) as Account,'create',values,'本地新增账户')
    return id
  })
}
export function changePayee(id:number,input:Record<string,unknown>):void {
  assertPermission('reimbursement.manage')
  const operation=String(input.operation||'edit'),reason=String(input.reason||'').trim()
  if(!['edit','disable','delete','restore','resolve'].includes(operation)||!reason||reason.length>1000)throw Error('请选择账户操作并填写理由')
  runInTransaction(()=>{
    const db=getDb(),row=db.prepare('SELECT * FROM bank_account WHERE id=?').get(id) as Account|undefined
    if(!row)throw Error('账户不存在')
    if(row.directory_conflict&&operation!=='resolve')throw Error('账户存在冲突，请先核对双方资料')
    if(operation==='edit'&&row.directory_state!=='active')throw Error('账户已停用或删除，请先明确恢复')
    const values:Record<string,unknown>=['edit','resolve'].includes(operation)?valuesOf(input):{}
    if(operation==='resolve'){
      if(!['active','disabled','deleted'].includes(String(input.state))||typeof input.conflictId!=='string'||!Number.isSafeInteger(input.baseVersion)||!Array.isArray(input.alternatives))throw Error('缺少最新冲突版本，请先同步后核对')
      const prior=db.prepare('SELECT receipt_json FROM payee_directory_outbox WHERE account_sync_uid=? AND receipt_json IS NOT NULL ORDER BY rowid DESC LIMIT 1').get(row.sync_uid) as {receipt_json:string}|undefined
      const priorReceipt=prior?JSON.parse(prior.receipt_json):null
      const receipt=priorReceipt?.conflictId?priorReceipt:row.directory_snapshot_json?JSON.parse(row.directory_snapshot_json):null
      if((receipt?.conflictId||'')!==input.conflictId||receipt?.current?.version!==input.baseVersion)throw Error('冲突依据已变化，请重新核对')
      values.state=input.state;values.conflictId=input.conflictId;values.alternatives=input.alternatives
      row.directory_version=Number(input.baseVersion);row.directory_uid=receipt.current.source_uid
    }
    if(operation==='edit'&&Object.entries(values).every(([key,value])=>row[key as keyof Account]===value))return
    enqueue(row,operation,values,reason)
    if(operation==='edit')db.prepare('UPDATE bank_account SET payee_name=?,payee_bank=?,payee_account=? WHERE id=?').run(values.payee_name,values.payee_bank,values.payee_account,id)
    // Restore/resolve wait for the accepted cloud result; an offline edit cannot revive a tombstone.
    if(operation==='disable'||operation==='delete')db.prepare('UPDATE bank_account SET directory_state=?,directory_updated_at=? WHERE id=?').run(operation==='disable'?'disabled':'deleted',new Date().toISOString(),id)
  })
}
export function parsePayeeRows(input:unknown):Remote[] {
  if(!Array.isArray(input)||input.length>20000)throw Error('服务器账户目录格式无效')
  const seen=new Set<string>()
  return input.map(value=>{
    if(!value||typeof value!=='object')throw Error('服务器账户目录格式无效')
    const row=value as Record<string,unknown>,values=valuesOf(row)
    if(typeof row.source_uid!=='string'||!/^[a-zA-Z0-9:_-]{1,160}$/.test(row.source_uid)||seen.has(row.source_uid)||!['active','disabled','deleted'].includes(String(row.state))||!Number.isSafeInteger(row.version)||Number(row.version)<1||typeof row.updated_at!=='string'||(row.merged_into!==null&&typeof row.merged_into!=='string')||(row.conflict!==0&&row.conflict!==1))throw Error('服务器账户版本或状态格式无效')
    seen.add(row.source_uid)
    return {...values,source_uid:row.source_uid,state:String(row.state),version:Number(row.version),updated_at:row.updated_at,merged_into:row.merged_into,conflict:row.conflict} as Remote
  })
}
export function receivePayees(rows:Remote[]):{received:number;conflicts:string[]} {
  return runInTransaction(()=>{
    const db=getDb(),conflicts=new Set<string>();let received=0
    // Canonical entries precede merged tombstones sharing the same unique bank account.
    for(const row of [...rows].sort((a,b)=>Number(Boolean(a.merged_into))-Number(Boolean(b.merged_into)))){
      let existing=db.prepare('SELECT * FROM bank_account WHERE directory_uid=? OR sync_uid=? OR payee_account=? ORDER BY CASE WHEN directory_uid=? THEN 0 ELSE 1 END LIMIT 1').get(row.source_uid,row.source_uid,row.payee_account,row.source_uid) as Account|undefined
      if(row.merged_into){if(existing?.directory_uid===row.source_uid)db.prepare("UPDATE bank_account SET directory_state='deleted',directory_version=?,directory_updated_at=? WHERE id=?").run(row.version,row.updated_at,existing.id);continue}
      if(existing&&row.version<existing.directory_version&&existing.directory_uid===row.source_uid)continue
      if(existing&&pending(existing.sync_uid)){
        // Even pending edits cannot keep a cloud-disabled account selectable.
        if(row.state!=='active')db.prepare('UPDATE bank_account SET directory_state=? WHERE id=?').run(row.state,existing.id)
        continue
      }
      const snapshot=JSON.stringify({current:row,alternatives:rows.filter(other=>other.payee_account===row.payee_account&&other.source_uid!==row.source_uid&&!other.merged_into)})
      if(row.conflict){
        conflicts.add(row.payee_name)
        if(existing)db.prepare('UPDATE bank_account SET directory_conflict=1,directory_snapshot_json=? WHERE id=?').run(snapshot,existing.id)
        else db.prepare("INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account,created_at,source,directory_uid,directory_state,directory_version,directory_conflict,directory_snapshot_json) VALUES(?,?,?,?,?,'cloud',?,?,?,1,?)").run(row.source_uid,row.payee_name,row.payee_bank,row.payee_account,row.updated_at,row.source_uid,row.state,row.version,snapshot)
        continue
      }
      if(existing&&!existing.directory_uid&&(existing.payee_name!==row.payee_name||existing.payee_bank!==row.payee_bank||existing.payee_account!==row.payee_account)){
        conflicts.add(row.payee_name);db.prepare('UPDATE bank_account SET directory_conflict=1,directory_snapshot_json=? WHERE id=?').run(snapshot,existing.id);continue
      }
      const occupied=db.prepare('SELECT * FROM bank_account WHERE payee_account=?').get(row.payee_account) as Account|undefined
      if(existing&&occupied&&existing.id!==occupied.id){
        if(!rows.some(other=>other.source_uid===(occupied.directory_uid||occupied.sync_uid)&&other.merged_into===row.source_uid)||pending(occupied.sync_uid)){
          conflicts.add(row.payee_name);db.prepare('UPDATE bank_account SET directory_conflict=1,directory_snapshot_json=? WHERE id=?').run(snapshot,existing.id);continue
        }
        db.prepare("UPDATE bank_account SET directory_state='deleted',directory_uid=NULL,directory_conflict=0,directory_snapshot_json=NULL WHERE id=?").run(existing.id)
        existing=occupied
      }
      if(existing){
        db.prepare('UPDATE bank_account SET payee_name=?,payee_bank=?,payee_account=?,directory_uid=?,directory_state=?,directory_version=?,directory_updated_at=?,directory_conflict=0,directory_snapshot_json=NULL WHERE id=?').run(row.payee_name,row.payee_bank,row.payee_account,row.source_uid,row.state,row.version,row.updated_at,existing.id)
      }else{
        db.prepare("INSERT INTO bank_account(sync_uid,payee_name,payee_bank,payee_account,created_at,source,directory_uid,directory_state,directory_version,directory_updated_at) VALUES(?,?,?,?,?,'cloud',?,?,?,?)").run(row.source_uid,row.payee_name,row.payee_bank,row.payee_account,row.updated_at,row.source_uid,row.state,row.version,row.updated_at);received++
      }
    }
    return {received,conflicts:[...conflicts]}
  })
}
export async function flushPayeeOperations(tenant:string,send:(input:Record<string,unknown>,actor:string,node:string)=>Promise<unknown>):Promise<string[]> {
  const db=getDb(),failures:string[]=[]
  const rows=db.prepare('SELECT * FROM payee_directory_outbox WHERE tenant_id=? AND receipt_json IS NULL ORDER BY rowid').all(tenant) as Array<{request_id:string;sync_uid:string;account_sync_uid:string;cloud_uid:string;base_version:number;operation:string;values_json:string;reason:string;original_actor:string;origin_node:string}>
  for(const row of rows){
    if(db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND ((table_name='bank_account' AND sync_uid=?) OR (table_name='payee_directory_outbox' AND sync_uid=?))").get(row.account_sync_uid,row.sync_uid)){failures.push('账户有双机冲突，未发送');continue}
    try{
      const {conflictId,alternatives,...values}=JSON.parse(row.values_json)
      const result=await send({requestId:row.request_id,source_uid:row.cloud_uid,baseVersion:row.base_version,operation:row.operation,values,reason:row.reason,...(row.operation==='resolve'?{...(conflictId?{conflictId}:{}),alternatives}:{})},row.original_actor,row.origin_node) as Receipt
      if(!result||typeof result.applied!=='boolean')throw Error('账户回执无效')
      const accepted=result.applied?parsePayeeRows([{...result.row,conflict:0},...(result.row?.merged||[]).map(row=>({...row,conflict:0}))]):[]
      if(!result.applied&&(!result.conflictId||!result.current))throw Error('账户冲突回执缺少依据')
      if(!result.applied)parsePayeeRows([{...result.current,conflict:1}])
      runInTransaction(()=>{
        db.prepare('UPDATE payee_directory_outbox SET receipt_json=? WHERE request_id=? AND receipt_json IS NULL').run(JSON.stringify(result),row.request_id)
        if(result.applied){
          db.prepare('UPDATE bank_account SET directory_uid=? WHERE sync_uid=?').run(accepted[0].source_uid,row.account_sync_uid)
          receivePayees(accepted)
        }else db.prepare('UPDATE bank_account SET directory_conflict=1 WHERE sync_uid=?').run(row.account_sync_uid)
      })
      if(!result.applied)failures.push('账户操作存在云端版本冲突，请核对回执')
    }catch(error){failures.push(error instanceof Error?error.message:String(error))}
  }
  return failures
}
