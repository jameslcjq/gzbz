import { writeFile } from 'node:fs/promises'
import { getDatabase, type DatabaseConnection } from '../db/connection'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { getWorksheetLocalColumns } from '../db/schema'
import { getUniqueDataOutputPath } from '../config/paths'
import { assertPermission } from '../core/permissions/permissions'
import { assertInitialSyncComplete } from './sync/syncBusinessGuard'
import { withExclusiveBusinessOperation } from './businessOperationGate'
import { hrObject } from '../../shared/hrWorksheets'

export function buildPayrollPublication(db: DatabaseConnection, period: string) {
  if(typeof period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw Error('请选择有效工资月份')
  assertInitialSyncComplete(db)
  if(db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN ('在职工资','退休工资','其他工资','history_salary_periods','history_salary_records') LIMIT 1").get())throw Error('工资存在双机同步冲突，请先处理')
  const setting=hrObject(db.prepare("SELECT value FROM app_settings WHERE key='unit'").get()),unit=hrObject(JSON.parse(String(setting.value)))
  if(typeof unit.unitImportCode!=='string'||!/^\d{6}$/.test(unit.unitImportCode)||typeof unit.unitFullName!=='string'||!unit.unitFullName.trim())throw Error('请先设置学校财政编码和名称')
  const currentPeriods=new Set<string>()
  const rows:{identity:string;name:string;category:string;batch:string;values:Record<string,unknown>}[]=[]
  const history=db.prepare('SELECT * FROM history_salary_periods WHERE unit_key=? AND year=? AND month=?').get(`${unit.unitImportCode}|${unit.unitFullName.replace(/\s+/g,'')}`,Number(period.slice(0,4)),Number(period.slice(5)))
  if(history){const h=hrObject(history);if(!h.sealed)throw Error('该月历史尚未封存，请完成核对后再发布');for(const raw of db.prepare('SELECT * FROM history_salary_records WHERE period_id=? ORDER BY id').all(Number(h.id))){const r=hrObject(raw);if(r.unit_code!==unit.unitImportCode)throw Error('工资资料包含其他学校');rows.push({identity:String(r.id_card),name:String(r.name),category:String(r.salary_category),batch:String(r.batch_id),values:hrObject(JSON.parse(String(r.values_json)))})}}
  else{for(const name of ['在职工资','退休工资','其他工资']){const sheet=getWorksheetByName(name),columns=getWorksheetLocalColumns(sheet);for(const raw of db.prepare(`SELECT * FROM ${tableNameOf(sheet)} ORDER BY id`).all()){const row=hrObject(raw),values=Object.fromEntries(columns.map(c=>[c.field.name,row[c.columnName]??null]));const rowPeriod=`${values.业务年度}-${String(values.月份).padStart(2,'0')}`;currentPeriods.add(rowPeriod);if(rowPeriod!==period)continue;if(String(values.单位编码)!==unit.unitImportCode)throw Error('工资资料包含其他学校');rows.push({identity:String(values.证件号码??''),name:String(values.姓名??''),category:name,batch:String(values.工资批次编码??''),values})}}}
  if(!history&&currentPeriods.size>1)throw Error('三张工资表月份不一致，不能发布不完整期间')
  if(!rows.length)throw Error('所选月份没有可发布工资')
  const references=db.prepare('SELECT 身份证号码,人员编号 FROM payroll_personnel_snapshots WHERE 单位编码=? AND 所属月份<=? AND 人员编号<>? ORDER BY 所属月份 DESC,id').all(unit.unitImportCode,period,'');const codes=new Map<string,string>();for(const raw of references){const r=hrObject(raw);if(!codes.has(String(r.身份证号码)))codes.set(String(r.身份证号码),String(r.人员编号))}for(const row of rows)if(codes.has(row.identity))row.values.人员编号=codes.get(row.identity)!
  const keys=new Set<string>();for(const r of rows){if(!r.identity.trim()||!r.name.trim()||!r.category.trim())throw Error('工资记录缺少姓名或证件号码');const key=JSON.stringify([r.identity,r.category,r.batch]);if(keys.has(key))throw Error('同一人员、类别和批次存在重复记录');keys.add(key)}
  return {format:'gongzi.payroll-publication',version:1,schoolCode:unit.unitImportCode,schoolName:unit.unitFullName,period,source:history?'sealed-history':'current',generatedAt:new Date().toISOString(),rows}
}
export async function exportPayrollPublication(period:string){assertPermission('payroll.export');return withExclusiveBusinessOperation('导出网页工资资料',async()=>{const db=await getDatabase(),pkg=db.transaction(()=>buildPayrollPublication(db,period))(),filePath=getUniqueDataOutputPath(`${pkg.schoolCode}-${period}-网页工资资料.json`);await writeFile(filePath,JSON.stringify(pkg),{encoding:'utf8',flag:'wx'});return {filePath,rowCount:pkg.rows.length}})}
