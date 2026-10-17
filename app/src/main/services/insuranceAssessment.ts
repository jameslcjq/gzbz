import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, mkdirSync, renameSync, existsSync, unlinkSync } from 'node:fs'
import * as XLSX from 'xlsx'
import type { AssessmentInput, AssessmentPreview, AssessmentToken, AssessmentRow, InsuranceFinalResult, InsuranceResultAction } from '../../shared/insuranceAssessment'
import { all, getDatabase, run } from '../db/connection'
import { getDataOutputPath, getUniqueDataOutputPath } from '../config/paths'
import { readUnitSettings } from './unitSettings'
import { readMonthlyPayrollSettings } from './monthly-payroll/monthlyPayrollSettings'
import { readSocialBaseTargetSnapshot, applyIntegratedPlan, type IntegratedChange } from './annualAdjustmentHelpers'
import { withExclusiveBusinessOperation } from './businessOperationGate'
import { insuranceFields, parseAssessmentFiles, assessmentMonth, personalMoney, v7Money } from './insuranceAssessmentRules'
import { readFinalInsuranceResults, parseInsuranceSnapshot, overlayInsuranceBackpay } from './insuranceFinalResults'
import { historyUnitKey } from './historySalary'
import { readLastBusinessRestoreAt } from './restoreMarker'
import { createOperationBatch, logRecordSnapshots } from './operationLog'

type Snapshot = Awaited<ReturnType<typeof readSocialBaseTargetSnapshot>>
type Draft = { input: AssessmentInput; preview: AssessmentPreview; target: Snapshot; sourceHashes: Map<string,string>; historyHash: string; finalHash: string; changes: IntegratedChange[]; finalResults: InsuranceFinalResult[]; reviewHash?: string; runId?: number }
const drafts = new Map<string,Draft>()
const hash = (value: unknown) => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex')
const monthOf = (year: number, month: number) => `${year}-${String(month).padStart(2,'0')}`
const idOf = (values: Record<string,unknown>) => String(values['证件号码'] ?? values['身份证号'] ?? '').trim().toUpperCase()
async function historyRows(unitKey: string) {
  const db = await getDatabase()
  const tables = await all(db, "SELECT name FROM sqlite_master WHERE name='history_salary_records'")
  if (!tables.length) return []
  return all<{ id: number; year: number; month: number; id_card: string; name: string; values_json: string; raw_complete: number }>(db,
    'SELECT r.id, p.year, p.month, r.id_card, r.name, r.values_json, p.raw_complete FROM history_salary_records r JOIN history_salary_periods p ON r.period_id=p.id WHERE p.unit_key=? ORDER BY r.id', [unitKey])
}
function token(input: AssessmentToken): Draft {
  const draft = drafts.get(input?.previewId)
  if (!draft || draft.preview.version !== input.version) throw new Error('预览已失效，请重新预览并生成核对表')
  return draft
}
function assertSources(draft: Draft) {
  for (const [path, fingerprint] of draft.sourceHashes) if (hash(readFileSync(path)) !== fingerprint) throw new Error('核定源文件已变化，请重新预览')
  if (draft.preview.reviewPath && hash(readFileSync(draft.preview.reviewPath)) !== draft.reviewHash) throw new Error('核对表已变化，请重新生成预览')
}
async function assertCurrent(draft: Draft) {
  assertSources(draft)
  const unit = await readUnitSettings()
  if ((await readSocialBaseTargetSnapshot()).fingerprint !== draft.target.fingerprint) throw new Error('工资、批次、单位或封存状态已变化')
  if (hash(await historyRows(historyUnitKey(unit.unitImportCode,unit.unitFullName))) !== draft.historyHash) throw new Error('历史依据已变化')
  if (hash((await readFinalInsuranceResults(unit.unitFullName)).rows) !== draft.finalHash) throw new Error('最终补扣或报账结果已变化，请重新核对')
}
export async function previewInsuranceAssessment(input: AssessmentInput): Promise<AssessmentPreview> {
  return withExclusiveBusinessOperation('核定预览', async () => {
    if (!input || !Array.isArray(input.files) || !Array.isArray(input.historyMonths) || !Array.isArray(input.excludedIds) || !['normal','arrears','both'].includes(input.action) || !['established','employee','temporary'].includes(input.employment)) throw new Error('核定范围格式无效')
    if (!input.files.length || input.files.length > 100 || drafts.size >= 100) throw new Error('请选择核定文件；会话最多100个预览')
    const copy = structuredClone(input)
    copy.excludedIds = copy.excludedIds.map(id => id.trim().toUpperCase())
    copy.historyMonths = [...new Set(copy.historyMonths.map(assessmentMonth))].sort()
    const target = await readSocialBaseTargetSnapshot()
    const unit = await readUnitSettings()
    const settings = await readMonthlyPayrollSettings()
    const unitKey = historyUnitKey(unit.unitImportCode,unit.unitFullName)
    const historical = await historyRows(unitKey)
    const final = await readFinalInsuranceResults(unit.unitFullName)
    if (final.items.some(item => item.result.unitKey !== unitKey)) throw new Error('同名单位最终补扣来源不一致，请核查单位代码')
    const bytes = new Map(copy.files.map(file => [file.path, readFileSync(file.path)]))
    const parsed = parseAssessmentFiles(copy,bytes,unit.unitFullName,unit.unitImportCode)
    const blockers = [...parsed.blockers]
    const executionMonth = target.period ? monthOf(target.period.year,target.period.month) : ''
    if (!executionMonth || !target.activeRows.length) blockers.push('当前工资期或在职工资为空')
    if (target.sealed) blockers.push('当前工资期已封存')
    if (settings.dataSourceMode !== 'integrated') blockers.push('工资表兼容模式只核对，不自动切换数据库模式')
    if (insuranceFields.some(field => !target.activeFields.includes(field))) blockers.push('当前工资缺四项扣款字段')
    const wantsArrears = copy.action !== 'normal'
    if (wantsArrears && (!copy.priorHandlingVerified || !copy.historyMonths.length)) blockers.push('补扣需明确历史月份并核实既往VBS/人工办理结果')
    if (wantsArrears && readLastBusinessRestoreAt()) blockers.push('检测到业务数据库恢复记录，补扣需先核实恢复后的最终结果，禁止自动重复安排')
    if (copy.historyMonths.some(month => month >= executionMonth)) blockers.push('历史补扣月份必须早于执行工资期，当前未发工资不得重复补扣')
    const changes: IntegratedChange[] = [], rows: AssessmentRow[] = []
    const ids = [...new Set(parsed.people.map(person => person.idCard))]
    for (const id of ids) {
      const current = target.activeRows.filter(row => idOf(row.values) === id)
      const people = parsed.people.filter(person => person.idCard === id)
      const name = people[0].name
      if (copy.employment === 'temporary') {
        for (const person of people) for (const field of insuranceFields) {
          const value = person.values[field]
          if (value !== undefined) rows.push({idCard:id,name,month:person.month,field,oldValue:0,newValue:value,difference:0,remaining:0,batchCode:'临时人员个人额核对（不代表完整工资）',historical:false})
        }
        continue
      }
      if (!current.length) { blockers.push(`${name} 不在当前正式工资中，不能自动判为临时人员或安排正式补发`); continue }
      if (current.some(row => String(row.values['姓名']).trim() !== name)) { blockers.push(`${name} 证件与当前工资姓名不一致`); continue }
      if (copy.action !== 'arrears') {
        const standard = people.find(person => person.month === executionMonth)
        if (!standard) blockers.push(`${name} 缺执行工资期核定标准`)
        else {
          const batchCode = String(copy.batchCode ?? '').trim()
          const candidates = current.length === 1 ? current : batchCode
            ? current.filter(row => String(row.values['工资批次编码'] ?? '').trim() === batchCode)
            : []
          const chosen = candidates.length === 1 ? candidates[0] : undefined
          if (!chosen) blockers.push(`${name} 需选择唯一扣款批次`)
          else for (const field of insuranceFields) {
            const updates: Array<{rowId:number;value:number}> = []
            for (const row of current) {
              let oldValue: number
              try { oldValue = personalMoney(row.values[field]) } catch { blockers.push(`${name} 当前${field}缺失或异常`); continue }
              const newValue = row.id === chosen.id ? standard.values[field]! : 0
              const difference = v7Money(newValue-oldValue)
              rows.push({idCard:id,name,month:executionMonth,field,oldValue,newValue,difference,batchCode:String(row.values['工资批次编码'] ?? ''),historical:false,remaining:difference})
              if (difference) updates.push({rowId:row.id,value:newValue})
            }
            if (updates.length) changes.push({idCard:id,name,fieldName:field,sourceValue:standard.values[field]!,targetValue:0,reason:'正式核定；选定批次扣款，其他批次清零',updates})
          }
        }
      }
      if (wantsArrears) for (const month of copy.historyMonths) {
        const standard = people.find(person => person.month === month)
        const old = historical.filter(row => row.id_card.trim().toUpperCase() === id && monthOf(row.year,row.month) === month)
        if (!standard || !old.length || old.some(row => !row.raw_complete || row.name.trim() !== name)) { blockers.push(`${name} ${month} 缺完整历史工资或该月核定标准`); continue }
        for (const field of insuranceFields) {
          try {
            const oldValue = v7Money(old.reduce((sum,row) => sum + personalMoney(JSON.parse(row.values_json)[field]),0))
            const newValue = standard.values[field]!
            const priorDetails = final.items.filter(item => item.result.idCard === id && item.result.status !== 'cancelled').flatMap(item => item.result.details).filter(item => item.month === month && item.field === field)
            if (priorDetails.some(item => item.historyDeducted !== oldValue)) throw new Error('历史已扣与最终补扣依据不同，须核查是否已包含追加扣款')
            const consumed = priorDetails.reduce((sum,item) => sum+item.amount,0)
            const difference = v7Money(newValue-oldValue)
            rows.push({idCard:id,name,month,field,oldValue,newValue,difference,batchCode:'历史所有批次合计',historical:true,remaining:v7Money(difference-consumed)})
          } catch { blockers.push(`${name} ${month} ${field}历史金额缺失或异常`) }
        }
      }
    }
    const finalResults: InsuranceFinalResult[] = []
    const previewId = randomUUID()
    for (const id of ids) {
      const details = rows.filter(row => row.idCard===id && row.historical).map(row => ({month:row.month,field:row.field,amount:row.remaining,historyDeducted:row.oldValue})).filter(row=>row.amount!==0)
      const amount = v7Money(details.reduce((sum,row)=>sum+row.amount,0))
      if (amount>0) finalResults.push({key:previewId+'|'+id,unitKey,idCard:id,name:parsed.people.find(person=>person.idCard===id)!.name,executionMonth,details,amount,status:'scheduled',createdAt:new Date().toISOString(),evidence:'经办确认逐月核定、历史已扣和既往外部办理结果'})
    }
    const candidates = final.rows.filter(row=>!row.archived_at && monthOf(row.year,row.month)===executionMonth && row.report_snapshot)
    const owner = candidates.at(-1)
    if (finalResults.length && !owner) blockers.push('请先生成本期工资报账结果，以保存最终补发结果')
    if (finalResults.length && owner) {
      try { overlayInsuranceBackpay(parseInsuranceSnapshot(owner.report_snapshot)!, [...final.items.map(item=>item.result),...finalResults],executionMonth) } catch(error) { blockers.push((error as Error).message) }
    }
    const preview: AssessmentPreview = {previewId,version:1,unitName:unit.unitFullName,executionMonth,rows,blockers:[...new Set(blockers)],warnings:['仅本机顺序操作防重；两台电脑同时离线安排不能保证防重','核对表不是已执行扣款；补发支出一为负数，正常工资支出一不变','同人逐月正负差额净额核对；应退单独显示，不跨人抵销'],canApply:false,applied:false}
    const draft: Draft = {input:copy,preview,target,sourceHashes:new Map([...bytes].map(([path,data])=>[path,hash(data)])),historyHash:hash(historical),finalHash:hash(final.rows),changes,finalResults,runId:owner?.id}
    await assertCurrent(draft)
    drafts.set(previewId,draft)
    return structuredClone(preview)
  })
}
export async function exportInsuranceAssessment(input: AssessmentToken): Promise<AssessmentPreview> {
  return withExclusiveBusinessOperation('导出核定',async()=>{
    const draft=token(input)
    if(draft.preview.applied) return structuredClone(draft.preview)
    await assertCurrent(draft)
    draft.preview.canApply=false; draft.preview.reviewPath=undefined; draft.reviewHash=undefined
    mkdirSync(getDataOutputPath(),{recursive:true})
    const path=getUniqueDataOutputPath('五险核定_'+draft.preview.previewId+'.xlsx')
    const temp=path+'.tmp.xlsx'
    const book=XLSX.utils.book_new()
    const rows=draft.preview.rows
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['调整编号',draft.preview.previewId],['预览版本',draft.preview.version],['单位',draft.preview.unitName],['执行期',draft.preview.executionMonth],['状态','尚未写入工资数据库'],['规则','V7 Double/Int两位；医疗明确选择'],['应补扣参考',v7Money(rows.filter(r=>r.historical&&r.remaining>0).reduce((s,r)=>s+r.remaining,0))],['应退参考',v7Money(rows.filter(r=>r.historical&&r.remaining<0).reduce((s,r)=>s-r.remaining,0))],['本次净安排',v7Money(draft.finalResults.reduce((s,r)=>s+r.amount,0))]]),'说明')
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['姓名','证件号码','月份','险种','原已扣','核定','差额','已安排后剩余','批次','历史'],...rows.map(r=>[r.name,r.idCard,r.month,r.field,r.oldValue,r.newValue,r.difference,r.remaining,r.batchCode,r.historical?'是':'否'])]),'逐项核对')
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['异常与限制'],...draft.preview.blockers.map(s=>[s]),...draft.preview.warnings.map(s=>[s]),['排除人员'],...draft.input.excludedIds.map(s=>[s])]),'待核查')
    if(draft.input.employment==='temporary') XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['临时人员','证件号码','月份','险种','个人核定额'],...rows.map(r=>[r.name,r.idCard,r.month,r.field,r.newValue])]),'临时人员单独核对')
    try { XLSX.writeFile(book,temp); if(!XLSX.read(readFileSync(temp),{type:'buffer'}).SheetNames.length) throw new Error('核对文件校验失败'); if(existsSync(path))throw new Error('目标文件已存在'); renameSync(temp,path) } finally {if(existsSync(temp))unlinkSync(temp)}
    await assertCurrent(draft)
    draft.preview.reviewPath=path; draft.reviewHash=hash(readFileSync(path))
    draft.preview.canApply=!draft.preview.blockers.length && Boolean(draft.changes.length||draft.finalResults.length)
    return structuredClone(draft.preview)
  })
}
export async function applyInsuranceAssessment(input: AssessmentToken): Promise<AssessmentPreview> {
  return withExclusiveBusinessOperation('确认核定',async()=>{
    const draft=token(input)
    if(draft.preview.applied)return structuredClone(draft.preview)
    if(!draft.preview.canApply||!draft.reviewHash)throw new Error('请先生成核对表并解决阻断异常；无差异无需写入')
    await assertCurrent(draft)
    const db=await getDatabase()
    await applyIntegratedPlan({changes:draft.changes,manual:[],missing:[],existingRowCount:draft.target.activeRows.length},()=>assertCurrent(draft),()=>assertSources(draft),async()=>{
      const unit=await readUnitSettings()
      const batchId=await createOperationBatch(db,{kind:'insurance-assessment.apply',targetType:'payroll',targetName:draft.preview.executionMonth,reason:'确认核定四项及最终补扣结果',meta:{unitKey:historyUnitKey(unit.unitImportCode,unit.unitFullName),normalIds:[...new Set(draft.changes.map(change=>change.idCard))]}})
      await logRecordSnapshots(db,{batchId,tableName:'在职工资',action:'update',rows:draft.target.activeRows.filter(row=>draft.changes.some(change=>change.updates.some(update=>update.rowId===row.id))).map(row=>({id:row.id,...row.values}))})
      if(draft.finalResults.length){
        const existing=await all<Record<string,unknown>>(db,'SELECT * FROM monthly_payroll_runs WHERE id=?',[draft.runId!])
        const snapshot=parseInsuranceSnapshot(existing[0]?.report_snapshot)
        if(!snapshot)throw new Error('最终报账结果已不存在')
        await logRecordSnapshots(db,{batchId,tableName:'monthly_payroll_runs',action:'update',rows:existing})
        snapshot.insuranceFinalResults=[...(snapshot.insuranceFinalResults??[]),...draft.finalResults]
        await run(db,'UPDATE monthly_payroll_runs SET report_snapshot=? WHERE id=?',[JSON.stringify(snapshot),draft.runId!])
      }
      if(draft.target.period)await run(db,'UPDATE monthly_payroll_runs SET is_outdated=1, outdated_reason=?, payroll_backpay_path=NULL WHERE year=? AND month=? AND archived_at IS NULL',['核定工资或一次性补扣已确认，请重生成本期报表',draft.target.period.year,draft.target.period.month])
    })
    draft.preview.applied=true;draft.preview.canApply=false;draft.preview.message='最终结果已保存。补扣已安排，不代表实际执行；请在工资报账重新生成本期文件。'
    return structuredClone(draft.preview)
  })
}
export async function listInsuranceFinalResults(){const unit=await readUnitSettings();return (await readFinalInsuranceResults(unit.unitFullName)).items.map(item=>item.result)}
export async function changeInsuranceFinalResult(input: InsuranceResultAction){
  return withExclusiveBusinessOperation('更新补扣执行状态',async()=>{
    if(!input?.evidence?.trim()||!['execute','cancel'].includes(input.action))throw new Error('需提供实际执行或取消依据')
    const unit=await readUnitSettings();const db=await getDatabase()
    await run(db,'BEGIN IMMEDIATE')
    try{
      const final=await readFinalInsuranceResults(unit.unitFullName);const owner=final.items.find(item=>item.result.key===input.key)
      if(!owner)throw new Error('最终补扣结果不存在')
      if(owner.result.status===(input.action==='execute'?'executed':'cancelled')){await run(db,'COMMIT');return owner.result}
      const target=await readSocialBaseTargetSnapshot()
      if(owner.archived||target.sealed||!target.period||owner.result.executionMonth!==monthOf(target.period.year,target.period.month))throw new Error('执行期已变更或封存，需专门核实，不可普通修改')
      if(owner.result.status!=='scheduled')throw new Error('已执行或已取消结果不能普通重来')
      const [year,month]=owner.result.executionMonth.split('-').map(Number)
      const pushes=await all(db,"SELECT id FROM monthly_payroll_backpay_push_ledger WHERE year=? AND month=? AND outcome IN ('success','unknown')",[year,month])
      if(input.action==='cancel'&&pushes.length)throw new Error('本期存在已上传或结果不明补发，不能普通取消')
      const row=final.rows.find(row=>row.id===owner.runId)!
      const snapshot=parseInsuranceSnapshot(row.report_snapshot)!
      const item=snapshot.insuranceFinalResults!.find(item=>item.key===input.key)!
      item.status=input.action==='execute'?'executed':'cancelled';item.evidence=input.evidence.trim()
      if(input.action==='execute')item.executedAt=new Date().toISOString();else item.cancelledAt=new Date().toISOString()
      const batchId=await createOperationBatch(db,{kind:'insurance-assessment.'+input.action,targetType:'monthly-payroll-run',targetName:String(owner.runId),reason:input.evidence.trim()})
      await logRecordSnapshots(db,{batchId,tableName:'monthly_payroll_runs',action:'update',rows:[row]})
      await run(db,'UPDATE monthly_payroll_runs SET report_snapshot=? WHERE id=?',[JSON.stringify(snapshot),owner.runId])
      await run(db,'UPDATE monthly_payroll_runs SET is_outdated=1, payroll_backpay_path=NULL WHERE year=? AND month=? AND archived_at IS NULL',[year,month])
      await run(db,'COMMIT');return item
    }catch(error){await run(db,'ROLLBACK');throw error}
  })
}
