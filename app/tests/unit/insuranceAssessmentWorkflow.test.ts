import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined, root: '', failExport: false, failWrite: false, failReview: false,
  unit: '虚构学校', amount: 100, missing: false, empty: false,
  tamperPath: '', tamperAt: '', swapSource: ''
}))
const fields = ['业务年度', '月份', '姓名', '证件号码', '工资批次编码', '公积金', '养老保险缴费',
  '职业年金缴费', '医疗保险', '失业保险', '岗位工资', '应发工资', '代扣工资', '实发合计']
vi.mock('electron', () => ({ app: { isPackaged: true, getName: () => 'test', getPath: () => '' }, dialog: {} }))
vi.mock('../../src/main/services/excelImportWatcher', () => ({}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, args: any[] = []) => state.db!.prepare(sql).all(...args),
  get: async (_db: unknown, sql: string, args: any[] = []) => state.db!.prepare(sql).get(...args),
  run: async (_db: unknown, sql: string, args: any[] = []) => {
    if (state.failWrite && sql.startsWith('UPDATE "在职工资"') && args.at(-1) === 2) throw new Error('simulated second row failure')
    state.db!.prepare(sql).run(...args)
    if (state.tamperPath && ((state.tamperAt === 'begin' && sql === 'BEGIN TRANSACTION') ||
        (state.tamperAt === 'update' && sql.startsWith('UPDATE "在职工资"')))) {
      writeFileSync(state.tamperPath, 'changed during apply')
      state.tamperPath = ''
    }
  },
  runWithLastId: async () => { throw new Error('unexpected insert') },
  refreshAllPersonnelStatuses: async () => undefined
}))
vi.mock('../../src/main/db/schema', () => ({
  quoteIdentifier: (name: string) => '"' + name + '"',
  getWorksheetLocalColumns: () => fields.map(name => ({ columnName: name, field: { name } }))
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => ({ name, fields: fields.map(name => ({ name })) }),
  tableNameOf: (sheet: { name: string }) => '"' + sheet.name + '"'
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: 'fictional', unitFullName: state.unit })
}))
vi.mock('../../src/main/services/monthly-payroll/monthlyPayrollSettings', () => ({
  readMonthlyPayrollSettings: async () => ({ taxField: '补扣工资', dataSourceMode: 'integrated' })
}))
vi.mock('../../src/main/config/paths', () => ({
  getDataOutputPath: () => state.root,
  getUniqueDataOutputPath: (name: string) => join(state.root, ...(state.failReview && name.includes('年度调整核对') ? ['missing-folder'] : []), name),
  getDataPath: (...parts: string[]) => join(state.root, ...parts)
}))
vi.mock('../../src/main/services/operationLog', () => ({ createOperationBatch: async () => 1, logRecordSnapshots: async () => undefined }))
vi.mock('../../src/main/services/restoreMarker', () => ({ readLastBusinessRestoreAt: () => null }))
import { previewInsuranceAssessment, exportInsuranceAssessment, applyInsuranceAssessment, listInsuranceFinalResults, changeInsuranceFinalResult } from '../../src/main/services/insuranceAssessment'
import { overlayInsuranceBackpay, assertInsuranceResultDeletable, preserveInsuranceResults } from '../../src/main/services/insuranceFinalResults'
import type { AssessmentInput, InsuranceKind } from '../../src/shared/insuranceAssessment'
beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'annual-safe-test-'))
  state.db = new DatabaseSync(':memory:')
  state.failExport = false; state.failWrite = false; state.failReview = false; state.unit = '虚构学校'; state.amount = 100; state.missing = false
  state.tamperPath = ''; state.tamperAt = ''
  state.swapSource = ''
  for (const name of ['在职工资', '退休工资', '其他工资']) {
    state.db.exec('CREATE TABLE "' + name + '" (id INTEGER PRIMARY KEY, ' + fields.map(f => '"' + f + '" TEXT').join(',') + ', md_updated_at TEXT)')
  }
  for (const [id, batch] of [[1, '001'], [2, '002']]) {
    state.db.prepare('INSERT INTO "在职工资" (id,"业务年度","月份","姓名","证件号码","工资批次编码","公积金","养老保险缴费","职业年金缴费","医疗保险","失业保险","岗位工资") VALUES (?,2026,10,?,?,?,?,10,0,0,0,1000)')
      .run(id, '虚构人员', '110101199001010011', batch, '25')
  }
  state.db.exec(`
    CREATE TABLE history_salary_periods (id INTEGER PRIMARY KEY, raw_complete INTEGER, unit_key TEXT, year INTEGER, month INTEGER, sealed INTEGER);
    CREATE TABLE monthly_payroll_runs (id INTEGER PRIMARY KEY, year INTEGER, month INTEGER, is_outdated INTEGER,
      unit_full_name TEXT, report_snapshot TEXT, payroll_backpay_path TEXT, outdated_at TEXT, outdated_reason TEXT, insurance_push_status TEXT, voucher_push_status TEXT, salary_push_status TEXT, archived_at TEXT);
    INSERT INTO monthly_payroll_runs (id,year,month,is_outdated) VALUES (1,2026,10,0);
  `)
  state.db.exec(`CREATE TABLE history_salary_records (id INTEGER PRIMARY KEY, period_id INTEGER, id_card TEXT, name TEXT, values_json TEXT); CREATE TABLE monthly_payroll_backpay_push_ledger(id INTEGER PRIMARY KEY,year INTEGER,month INTEGER,outcome TEXT)` )
  state.db.prepare('UPDATE monthly_payroll_runs SET unit_full_name=?, report_snapshot=?').run(state.unit, JSON.stringify({ok:true,message:'',sheets:[]}))
})
afterEach(() => { state.db?.close(); rmSync(state.root, { recursive: true, force: true }) })
const values = () => state.db!.prepare('SELECT * FROM "在职工资" ORDER BY id').all()
const personId='110101199001010011'
function files(months=['2026-10'], pension=100): AssessmentInput {
  const kinds:InsuranceKind[]=['pension-established','annuity','medical','unemployment']
  const files=kinds.map(kind=>{
    const path=join(state.root,kind+'.xlsx'), book=XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
      ['姓名','证件号码','个人应缴费额','费款所属期起','费款所属期止','单位名称'],
      ...months.map(month=>['虚构人员',personId,kind==='pension-established'?pension:kind==='medical'?10:5,month,month,state.unit])
    ]),'核定')
    XLSX.writeFile(book,path)
    return {path,kind,medicalMode:'excluded' as const}
  })
  return {files,employment:'established',batchCode:'001',excludedIds:[],action:'normal',historyMonths:[],priorHandlingVerified:false}
}
function addHistory(){
  state.db!.prepare('INSERT INTO history_salary_periods VALUES (1,1,?,2026,9,1)').run('fictional|'+state.unit)
  state.db!.prepare('INSERT INTO history_salary_records VALUES (1,1,?,?,?)').run(personId,'虚构人员',JSON.stringify({'养老保险缴费':20,'职业年金缴费':5,'医疗保险':15,'失业保险':5}))
}
it('normal preview/export is read-only; confirmation clears other batch and retries once',async()=>{
  const input=files(),before=values(),p=await previewInsuranceAssessment(input)
  expect(p.blockers).toEqual([]);expect(values()).toEqual(before)
  await expect(applyInsuranceAssessment(p)).rejects.toThrow('先生成')
  const exported=await exportInsuranceAssessment(p);expect(values()).toEqual(before)
  expect(exported.canApply).toBe(true)
  const result=await applyInsuranceAssessment(exported)
  expect(result.applied).toBe(true)
  expect(values().map(row=>Number(row['养老保险缴费']))).toEqual([100,0])
  expect(values().map(row=>Number(row['医疗保险']))).toEqual([15,0])
  expect(values().map(row=>Number(row['公积金']))).toEqual([25,25])
  expect(await applyInsuranceAssessment(exported)).toEqual(result)
  const repeat=await exportInsuranceAssessment(await previewInsuranceAssessment(input))
  expect(repeat.canApply).toBe(false)
})
it.each(['', '   '])('R-GZ-20261017-01: an unselected batch cannot select a blank-coded row (%j)', async batchCode => {
  state.db!.prepare('UPDATE "在职工资" SET "工资批次编码"=? WHERE id=1').run(batchCode)
  const before = values()
  const preview = await previewInsuranceAssessment({ ...files(), batchCode })
  const exported = await exportInsuranceAssessment(preview)

  expect(preview.blockers).toContain('虚构人员 需选择唯一扣款批次')
  expect(exported.canApply).toBe(false)
  await expect(applyInsuranceAssessment(exported)).rejects.toThrow('先生成')
  expect(values()).toEqual(before)
})
it('R-GZ-20261017-01: a single current row still selects automatically without a batch code', async () => {
  state.db!.exec('DELETE FROM "在职工资" WHERE id=2')
  state.db!.exec('UPDATE "在职工资" SET "工资批次编码"=\'\' WHERE id=1')
  const exported = await exportInsuranceAssessment(await previewInsuranceAssessment({ ...files(), batchCode: '' }))

  expect(exported.blockers).toEqual([])
  await applyInsuranceAssessment(exported)
  expect(Number(values()[0]['养老保险缴费'])).toBe(100)
})
it('history-only persists final result, produces negative expenditure, blocks duplicate schedule',async()=>{
  addHistory();const input={...files(['2026-09']),action:'arrears' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  const before=values(),p=await exportInsuranceAssessment(await previewInsuranceAssessment(input))
  expect(p.blockers).toEqual([]);await applyInsuranceAssessment(p);expect(values()).toEqual(before)
  const results=await listInsuranceFinalResults();expect(results).toHaveLength(1);expect(results[0].amount).toBe(80)
  const snapshot=JSON.parse(String(state.db!.prepare('SELECT report_snapshot FROM monthly_payroll_runs').get()!.report_snapshot))
  expect(()=>assertInsuranceResultDeletable(snapshot)).toThrow('不能普通删除')
  expect(JSON.parse(preserveInsuranceResults(snapshot,{ok:true,message:'regenerated',sheets:[]})!).insuranceFinalResults).toHaveLength(1)
  const output=overlayInsuranceBackpay(snapshot,results,'2026-10')
  expect(output.sheets[0].rows[0][23]).toBe(-80)
  expect(overlayInsuranceBackpay(output,results,'2026-10').sheets[0].rows[0][23]).toBe(-80)
  expect((await exportInsuranceAssessment(await previewInsuranceAssessment(input))).canApply).toBe(false)
  await changeInsuranceFinalResult({key:results[0].key,action:'execute',evidence:'虚构实扣凭证'})
  await expect(changeInsuranceFinalResult({key:results[0].key,action:'cancel',evidence:'不能取消已扣'})).rejects.toThrow('不能普通重来')
})
it('current source mutation after export blocks all writes',async()=>{
  const input=files(),p=await exportInsuranceAssessment(await previewInsuranceAssessment(input)),before=values()
  writeFileSync(input.files[0].path,'changed')
  await expect(applyInsuranceAssessment(p)).rejects.toThrow('源文件已变化');expect(values()).toEqual(before)
})
it('second payroll update failure rolls back normal and final results together',async()=>{
  addHistory();const input={...files(['2026-09','2026-10']),action:'both' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  const p=await exportInsuranceAssessment(await previewInsuranceAssessment(input)),before=values();expect(p.blockers).toEqual([])
  state.failWrite=true
  await expect(applyInsuranceAssessment(p)).rejects.toThrow('second row failure')
  expect(values()).toEqual(before);expect(await listInsuranceFinalResults()).toEqual([])
})
it('missing historical month never becomes zero; execution period cannot be historical',async()=>{
  const input={...files(),action:'arrears' as const,historyMonths:['2026-09','2026-10'],priorHandlingVerified:true}
  const p=await previewInsuranceAssessment(input)
  expect(p.blockers.join()).toContain('缺完整历史');expect(p.blockers.join()).toContain('早于执行')
})
it('existing expenditure is not overwritten and cancellation with upload uncertainty is blocked',async()=>{
  addHistory();const input={...files(['2026-09']),action:'arrears' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  const p=await exportInsuranceAssessment(await previewInsuranceAssessment(input));await applyInsuranceAssessment(p)
  const results=await listInsuranceFinalResults()
  const row=Array.from({length:24},()=>'' as string|number);row[0]=personId;row[23]=-3
  expect(()=>overlayInsuranceBackpay({ok:true,message:'',sheets:[{name:'补发工资',columns:[],rows:[row]}]},results,'2026-10')).toThrow('禁止覆盖')
  state.db!.exec("INSERT INTO monthly_payroll_backpay_push_ledger VALUES(1,2026,10,'unknown')")
  await expect(changeInsuranceFinalResult({key:results[0].key,action:'cancel',evidence:'虚构'})).rejects.toThrow('结果不明')
})
it('changed report snapshot after review blocks scheduling',async()=>{
  addHistory();const input={...files(['2026-09']),action:'arrears' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  const p=await exportInsuranceAssessment(await previewInsuranceAssessment(input))
  state.db!.prepare('UPDATE monthly_payroll_runs SET report_snapshot=?').run(JSON.stringify({ok:true,message:'edited',sheets:[]}))
  await expect(applyInsuranceAssessment(p)).rejects.toThrow('报账结果已变化');expect(await listInsuranceFinalResults()).toEqual([])
})
it('changed historical deduction cannot double-subtract an executed supplement',async()=>{
  addHistory();const input={...files(['2026-09']),action:'arrears' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  await applyInsuranceAssessment(await exportInsuranceAssessment(await previewInsuranceAssessment(input)))
  const row=JSON.parse(String(state.db!.prepare('SELECT values_json FROM history_salary_records').get()!.values_json));row['养老保险缴费']=100
  state.db!.prepare('UPDATE history_salary_records SET values_json=?').run(JSON.stringify(row))
  expect((await previewInsuranceAssessment(input)).blockers.join()).toContain('历史金额缺失或异常')
})
it('cancelling an unexecuted final result releases its amount without deleting evidence',async()=>{
  addHistory();const input={...files(['2026-09']),action:'arrears' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  await applyInsuranceAssessment(await exportInsuranceAssessment(await previewInsuranceAssessment(input)))
  const [result]=await listInsuranceFinalResults();await changeInsuranceFinalResult({key:result.key,action:'cancel',evidence:'虚构取消依据'})
  expect((await listInsuranceFinalResults())[0].status).toBe('cancelled')
  expect((await exportInsuranceAssessment(await previewInsuranceAssessment(input))).canApply).toBe(true)
})
it('final result save failure rolls back normal payroll updates',async()=>{
  addHistory();const input={...files(['2026-09','2026-10']),action:'both' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  const p=await exportInsuranceAssessment(await previewInsuranceAssessment(input)),before=values()
  state.db!.exec("CREATE TRIGGER reject_final BEFORE UPDATE OF report_snapshot ON monthly_payroll_runs BEGIN SELECT RAISE(ABORT,'final rejected'); END")
  await expect(applyInsuranceAssessment(p)).rejects.toThrow('final rejected');expect(values()).toEqual(before);expect(await listInsuranceFinalResults()).toEqual([])
})
it('sealed period after export blocks confirmation',async()=>{
  const p=await exportInsuranceAssessment(await previewInsuranceAssessment(files()))
  state.db!.prepare('INSERT INTO history_salary_periods VALUES(1,1,?,2026,10,1)').run('fictional|'+state.unit)
  await expect(applyInsuranceAssessment(p)).rejects.toThrow('封存状态已变化')
})
it('signed historical differences offset only within the same person',async()=>{
  addHistory();const values=JSON.parse(String(state.db!.prepare('SELECT values_json FROM history_salary_records').get()!.values_json));values['失业保险']=10
  state.db!.prepare('UPDATE history_salary_records SET values_json=?').run(JSON.stringify(values))
  const input={...files(['2026-09']),action:'arrears' as const,historyMonths:['2026-09'],priorHandlingVerified:true}
  const p=await exportInsuranceAssessment(await previewInsuranceAssessment(input));await applyInsuranceAssessment(p)
  const [result]=await listInsuranceFinalResults();expect(result.amount).toBe(75);expect(result.details.some(detail=>detail.amount===-5)).toBe(true)
})
it('explicit temporary identity exports separately without inserting formal salary',async()=>{
  const input={...files(),employment:'temporary' as const};input.files[0].kind='pension-employee'
  const before=values(),p=await exportInsuranceAssessment(await previewInsuranceAssessment(input))
  expect(p.canApply).toBe(false);expect(values()).toEqual(before)
  expect(XLSX.read(readFileSync(p.reviewPath!),{type:'buffer'}).SheetNames).toContain('临时人员单独核对')
})
