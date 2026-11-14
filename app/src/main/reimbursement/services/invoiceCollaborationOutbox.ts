import { invoiceProgress } from '../../../shared/invoiceInstallments'
import { randomUUID, createHash } from 'node:crypto'
import { getCurrentAuthSession } from '../../core/auth/authService'
import { getDb } from '../db/client'

const fieldMap: Record<string,string> = {invoice_type:'invoice_type',invoice_code:'invoice_code',invoice_no:'invoice_no',invoice_date:'issue_date',check_code:'check_code',total_amount:'total_amount',amount:'amount_without_tax',tax_amount:'tax_amount',seller_name:'seller_name',seller_tax_no:'seller_tax_no',buyer_name:'buyer_name',buyer_tax_no:'buyer_tax_no',remark:'remark',reimbursement_subject:'account_subject',payee_type:'payee_type',payee_name:'payee_name',payee_bank:'payee_bank',payee_account:'payee_account',reimburser_name:'reimburser_name',pay_amount:'pay_amount',summary:'summary',notes:'notes'}

export function queueInvoiceImportReceipt(capture:any,invoiceUid:string,values:Record<string,unknown>):string {
  const db=getDb(),existing:any=db.prepare("SELECT id FROM invoice_collaboration_outbox WHERE tenant_id=? AND capture_id=? AND operation='import-ack' ORDER BY rowid LIMIT 1").get(capture.tenant_id,capture.id)
  if(existing)return existing.id
  const actor=getCurrentAuthSession(),node:any=db.prepare("SELECT node_id FROM sync_nodes WHERE role='self'").get()
  if(!actor.authenticated||!actor.username||!node?.node_id||!invoiceUid)throw Error('缺少登录账号或发票同步身份，入库回执尚未发送')
  const parent:any=db.prepare('SELECT id FROM invoice_collaboration_outbox WHERE tenant_id=? AND capture_id=? ORDER BY rowid DESC LIMIT 1').get(capture.tenant_id,capture.id),id=randomUUID()
  db.prepare('INSERT INTO invoice_collaboration_outbox(id,tenant_id,capture_id,invoice_sync_uid,base_version,parent_request_id,operation,values_json,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,capture.tenant_id,capture.id,invoiceUid,capture.version,parent?.id??null,'import-ack',JSON.stringify(values),actor.username,node.node_id,new Date().toISOString())
  return id
}

// Called inside the same transaction as the local invoice write.
export function queueInvoiceCollaborationChange(before: any, changes: Record<string,unknown>): void {
  const values: Record<string,unknown> = {}
  for(const [local,remote] of Object.entries(fieldMap))if(local in changes && (changes[local]??null)!==(before?.[local]??null))values[remote]=changes[local]??null
  if(!Object.keys(values).length)return
  enqueue(before,'finance-save',values)
}
export function queueInvoiceReimbursementStatus(invoice:any):void {
  if(!invoice?.ocr_raw)return
  const original=JSON.parse(invoice.ocr_raw)
  if(original.source!=='mobile_sync'||!original.remote_capture?.workflow)return
  const progress=invoiceProgress(invoice)
  enqueue(invoice,'report-status',{state:progress.used===0?'pending':progress.remaining===0?'completed':'partial',totalCents:progress.total,usedCents:progress.used,remainingCents:progress.remaining,batches:progress.entries.map(entry=>({batchNo:entry.batchNo,date:entry.date,cents:entry.cents,cancelled:Boolean(entry.cancelled)}))})
}
function enqueue(before:any,operation:string,values:Record<string,unknown>):void {
  if(!before?.ocr_raw)return
  const original=JSON.parse(before.ocr_raw)
  if(original.source!=='mobile_sync'||!original.remote_capture?.workflow)return
  const captureId=original.remote_capture.id,db=getDb()
  const capture:any=db.prepare('SELECT * FROM mobile_invoice_captures WHERE id=?').get(captureId)
  if(!capture)throw Error('缺少云端发票基础记录，不能保存协作修改')
  const received=JSON.parse(capture.raw_json)
  if(operation==='finance-save'&&received.workflow?.stage==='finalized')throw Error('云端已终审，请先按更正规则办理')
  const actor=getCurrentAuthSession(),node:any=db.prepare("SELECT node_id FROM sync_nodes WHERE role='self'").get()
  if(!actor.authenticated||!actor.username||!node?.node_id||!before.sync_uid)throw Error('缺少登录账号或同步身份，不能保存协作修改')
  const parent:any=db.prepare('SELECT id FROM invoice_collaboration_outbox WHERE tenant_id=? AND capture_id=? ORDER BY rowid DESC LIMIT 1').get(capture.tenant_id,captureId)
  db.prepare('INSERT INTO invoice_collaboration_outbox(id,tenant_id,capture_id,invoice_sync_uid,base_version,parent_request_id,operation,values_json,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),capture.tenant_id,captureId,before.sync_uid,capture.version,parent?.id??null,operation,JSON.stringify(values),actor.username,node.node_id,new Date().toISOString())
}

export async function flushInvoiceCollaborationOutbox(send:(row:any,baseVersion:number)=>Promise<{applied:boolean;version?:number;conflictId?:string;unchanged?:boolean}>){
  const db=getDb(),pending:any[]=db.prepare('SELECT * FROM invoice_collaboration_outbox WHERE receipt_json IS NULL ORDER BY rowid').all()
  let sent=0,conflicts=0,deferred=0;const failures:Array<{id:string;message:string}>=[]
  for(const row of pending){
    const conflict=db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND ((table_name='invoice_collaboration_outbox' AND sync_uid=?) OR (table_name='invoice' AND sync_uid=?)) LIMIT 1").get(row.sync_uid??'',row.invoice_sync_uid)
    if(conflict){failures.push({id:row.id,message:'双机同步冲突尚未处理，禁止向云端发布'});continue}

    let version=row.base_version
    if(row.parent_request_id){
      const parent:any=db.prepare('SELECT receipt_json FROM invoice_collaboration_outbox WHERE id=?').get(row.parent_request_id)
      const receipt=parent?.receipt_json?JSON.parse(parent.receipt_json):null
      // A reviewed replacement does not authorize replaying later, older decisions.
      if(!receipt||receipt.supersededBy||(!receipt.applied&&!receipt.unchanged)||!Number.isSafeInteger(receipt.version)){deferred++;continue}
      version=receipt.version
    }
    try{
      const receipt=await send(row,version)
      if(receipt.applied!==true&&receipt.unchanged!==true&&typeof receipt.conflictId!=='string')throw Error('云端回执格式无效')
      if((receipt.applied||receipt.unchanged)&&(!Number.isSafeInteger(receipt.version)||Number(receipt.version)<1))throw Error('云端回执缺少版本')
      const stableReceipt={applied:receipt.applied, ...(receipt.version!==undefined?{version:receipt.version}:{}), ...(receipt.conflictId?{conflictId:receipt.conflictId}:{}), ...(receipt.unchanged?{unchanged:true}:{})}
      db.transaction(()=>{
        db.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=? AND receipt_json IS NULL').run(JSON.stringify(stableReceipt),row.id)
        if(row.operation==='import-ack'&&(receipt.applied||receipt.unchanged)){
          const capture:any=db.prepare('SELECT version,raw_json FROM mobile_invoice_captures WHERE id=? AND tenant_id=?').get(row.capture_id,row.tenant_id)
          if(capture){
            const original=JSON.parse(capture.raw_json),version=Math.max(capture.version,Number(receipt.version));original.version=version
            if(original.workflow)original.workflow.captureVersion=version
            db.prepare("UPDATE mobile_invoice_captures SET version=?,raw_json=?,sync_state='imported' WHERE id=? AND tenant_id=?").run(version,JSON.stringify(original),row.capture_id,row.tenant_id)
          }
        }
      })()
      if(receipt.conflictId)conflicts++;else sent++
    }catch(error){failures.push({id:row.id,message:error instanceof Error?error.message:String(error)})}
  }
  return {sent,conflicts,deferred,failures}
}

export function listInvoiceCollaborationRequests(tenantId:string){
  return getDb().prepare('SELECT * FROM invoice_collaboration_outbox WHERE tenant_id=? ORDER BY rowid DESC LIMIT 200').all(tenantId).map((row:any)=>({...row,values:JSON.parse(row.values_json),receipt:row.receipt_json?JSON.parse(row.receipt_json):null}))
}

export function previewInvoiceCollaborationRetry(tenantId:string,id:string,cloud:any){
  const db=getDb(),row:any=db.prepare('SELECT * FROM invoice_collaboration_outbox WHERE id=? AND tenant_id=?').get(id,tenantId)
  if(!row)throw Error('待发送记录不存在')
  if(row.operation==='import-ack')throw Error('入库回执按原请求自动重试，不能改成新的入库请求')
  const receipt=row.receipt_json?JSON.parse(row.receipt_json):null
  if(receipt?.applied||receipt?.unchanged||receipt?.supersededBy)throw Error('该请求已完成或已有后续请求，请刷新')
  if(cloud?.registration?.id!==row.capture_id||cloud.registration.tenant_id!==tenantId||!Number.isSafeInteger(cloud.version)||cloud.version<1||!Array.isArray(cloud.conflicts))throw Error('云端核对资料无效')
  if(cloud.conflicts.some((c:any)=>!c.resolved_version))throw Error('请先在网页处理该发票的未解决冲突，再核对重发')
  if(row.operation==='finance-save'&&cloud.stage==='finalized')throw Error('云端已终审，不能重新发送财务修改')
  if(db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND ((table_name='invoice_collaboration_outbox' AND sync_uid=?) OR (table_name='invoice' AND sync_uid=?))").get(row.sync_uid??'',row.invoice_sync_uid))throw Error('双机同步冲突尚未处理')
  const fingerprint=createHash('sha256').update(JSON.stringify({row,cloud})).digest('hex')
  return {id,captureId:row.capture_id,operation:row.operation,values:JSON.parse(row.values_json),cloud,fingerprint}
}

export function rebaseInvoiceCollaborationRequest(tenantId:string,id:string,cloud:any,expected:string){
  const db=getDb()
  return db.transaction(()=>{
    const plan=previewInvoiceCollaborationRetry(tenantId,id,cloud)
    if(plan.fingerprint!==expected)throw Error('预览后请求或云端内容已变化，请重新核对')
    const row:any=db.prepare('SELECT * FROM invoice_collaboration_outbox WHERE id=?').get(id),actor=getCurrentAuthSession(),node:any=db.prepare("SELECT node_id FROM sync_nodes WHERE role='self'").get()
    if(!actor.authenticated||!actor.username||!node?.node_id)throw Error('请登录后确认重新发送')
    const next=randomUUID(),receipt=row.receipt_json?JSON.parse(row.receipt_json):{}
    db.prepare('INSERT INTO invoice_collaboration_outbox(id,tenant_id,capture_id,invoice_sync_uid,base_version,parent_request_id,operation,values_json,original_actor,origin_node,created_at) VALUES(?,?,?,?,?,NULL,?,?,?,?,?)').run(next,tenantId,row.capture_id,row.invoice_sync_uid,cloud.version,row.operation,row.values_json,actor.username,node.node_id,new Date().toISOString())
    db.prepare('UPDATE invoice_collaboration_outbox SET receipt_json=? WHERE id=?').run(JSON.stringify({...receipt,supersededBy:next,reviewedBy:actor.username,reviewedAt:new Date().toISOString()}),id)
    return {requestId:next}
  })()
}
