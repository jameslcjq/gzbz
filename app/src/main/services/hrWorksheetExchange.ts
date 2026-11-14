import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { getUniqueDataOutputPath } from '../config/paths'
import { getDatabase, type DatabaseConnection } from '../db/connection'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { assertPermission } from '../core/permissions/permissions'
import { withExclusiveBusinessOperation } from './businessOperationGate'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import { hrTables, hrDefinition, hrValues, hrEqual, hrObject, parseHrExchange, derivedFields, type HrValues, type HrExchange } from '../../shared/hrWorksheets'
import {canonicalizeForHash} from '../../shared/sync/changeLog'
import {getCurrentAuthSession} from '../core/auth/authService'

const profilePackageHash=(pkg:HrExchange)=>createHash('sha256').update(canonicalizeForHash(pkg)).digest('hex')
const hasProfileSchema=(db:DatabaseConnection)=>Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_profile_links'").get())

function unit(db: DatabaseConnection) {
  const row = hrObject(db.prepare("SELECT value FROM app_settings WHERE key='unit'").get())
  const value = hrObject(JSON.parse(String(row.value)))
  if (typeof value.unitImportCode !== 'string' || !/^\d{6}$/.test(value.unitImportCode) || typeof value.unitFullName !== 'string' || !value.unitFullName) throw Error('请先设置本机学校名称及六位财政编码')
  return {schoolCode:value.unitImportCode,schoolName:value.unitFullName}
}
function context(name: string) { const sheet=getWorksheetByName(name);return {sheet,table:tableNameOf(sheet),columns:getWorksheetLocalColumns(sheet)} }
function values(name: string, row: Record<string, unknown>): HrValues {
  const {columns}=context(name), result: Record<string,unknown>={}
  for(const field of hrDefinition(name).fields){const column=columns.find(c=>c.field.name===field);if(!column)throw Error(`本机缺少字段：${name}/${field}`);result[field]=row[column.columnName]??null}
  return hrValues(name,result)
}
function uid(row: Record<string, unknown>): string {if(typeof row.sync_uid!=='string'||!row.sync_uid)throw Error('记录缺少同步标识，请先完成同步初始化');return row.sync_uid}
function assertNoConflict(db:DatabaseConnection){
  if(db.prepare(`SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN (${hrTables.map(()=>'?').join(',')}) LIMIT 1`).get(...hrTables.map(t=>t.name)))throw Error('人事表存在未解决的同步冲突，请先处理')
}
export function buildHrDesktopExport(db:DatabaseConnection):HrExchange {
  assertNoConflict(db);const school=unit(db)
  const rows=hrTables.flatMap(t=>db.prepare(`SELECT * FROM ${context(t.name).table} ORDER BY id`).all().map(raw=>{const row=hrObject(raw),v=values(t.name,row);if(v['单位名称']&&v['单位名称']!==school.schoolName)throw Error('本机含其他单位资料，须先核对，禁止自动上传');return {table:t.name,uid:uid(row),base:v,values:v}}))
  return parseHrExchange({format:'gongzi.hr-worksheets',version:1,...school,rows})
}
export function planHrDesktopImport(db:DatabaseConnection,input:unknown) {
  const pkg=parseHrExchange(input),school=unit(db);assertNoConflict(db)
  if(pkg.profile&&!hasProfileSchema(db))throw Error('本机缺少统一档案结构，请升级后再采纳')
  if(hasProfileSchema(db)&&db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN ('hr_profile_links','hr_profile_adoptions')").get())throw Error('统一档案采纳存在未解决同步冲突')
  if(pkg.schoolCode!==school.schoolCode||pkg.schoolName!==school.schoolName)throw Error('文件学校与本机不一致')
  const changes=pkg.rows.map(r=>{
    const ctx=context(r.table), raw=db.prepare(`SELECT * FROM ${ctx.table} WHERE sync_uid=?`).get(r.uid),old=raw?hrObject(raw):null,before=old?values(r.table,old):null
    let action:'insert'|'update'|'same'|'conflict'=before?(hrEqual(before,r.values)?'same':hrEqual(before,r.base)?'update':'conflict'):r.base===null?'insert':'conflict'
    let reason=action==='conflict'?'本地记录已变化或原记录不存在':''
    if(action==='insert'){
      const t=hrDefinition(r.table),idColumn=ctx.columns.find(c=>c.field.name===t.identity)
      if(!idColumn)throw Error('人员身份字段缺失')
      if(t.single&&db.prepare(`SELECT 1 FROM ${ctx.table} WHERE ${quoteIdentifier(idColumn.columnName)}=?`).get(r.values[t.identity])){action='conflict';reason='同一人员已存在其他标识的记录，须核对关联'}
    }
    const identityField=hrDefinition(r.table).identity
    if(before&&before[identityField]!==r.values[identityField]){
      for(const salaryName of ['在职工资','退休工资','其他工资']){
        const salary=context(salaryName),identityColumn=salary.columns.find(c=>c.field.name==='证件号码')
        if(!identityColumn)throw Error(`工资表缺少证件号码：${salaryName}`)
        if(db.prepare(`SELECT 1 FROM ${salary.table} WHERE UPPER(TRIM(${quoteIdentifier(identityColumn.columnName)}))=? LIMIT 1`).get(String(r.values[identityField]).trim().toUpperCase())){action='conflict';reason=`更正后身份已在${salaryName}使用，须先核实，不能自动合并`}
      }
    }
    for(const key of derivedFields)if((r.values[key]??null)!==(before?.[key]??null)){action='conflict';reason=`不能通过网页覆盖派生字段：${key}`}
    if(hasProfileSchema(db)){
      const linkRaw=db.prepare('SELECT * FROM hr_profile_links WHERE school_code=? AND worksheet_uid=?').get(school.schoolCode,r.uid),link=linkRaw?hrObject(linkRaw):null
      if(link&&!pkg.profile){action='conflict';reason='该记录已由统一档案管理，不能使用旧七表文件覆盖'}
      if(pkg.profile){const source=pkg.profile.people.find(p=>p.rowUid===r.uid)!;const personLinkRaw=db.prepare('SELECT * FROM hr_profile_links WHERE school_code=? AND person_uid=?').get(school.schoolCode,source.personUid),personLink=personLinkRaw?hrObject(personLinkRaw):null
        if((link&&link.person_uid!==source.personUid)||(personLink&&personLink.worksheet_uid!==r.uid)||(personLink&&Number(personLink.source_revision)>source.revision)){action='conflict';reason='稳定人员关联或来源版本冲突'}
      }
    }
    return {table:r.table,uid:r.uid,action,reason,before,after:r.values,localSnapshot:old}
  })
  // 子表依赖按整个采纳包核对，不能靠本机整数ID或姓名单独关联。
  const people=new Map<string,string>(), duplicates=new Set<string>()
  for(const t of hrTables.filter(t=>t.single)){
    const final=new Map(db.prepare(`SELECT * FROM ${context(t.name).table}`).all().map(raw=>{const row=hrObject(raw);return [uid(row),values(t.name,row)]}))
    for(const c of changes.filter(c=>c.table===t.name&&c.action!=='conflict'))final.set(c.uid,c.after)
    const ids=new Set<string>();for(const v of final.values()){const id=String(v[t.identity]).trim().toUpperCase(),name=String(v['姓名']);if(ids.has(id)||(people.has(id)&&people.get(id)!==name))duplicates.add(id);ids.add(id);people.set(id,name)}
  }
  for(const c of changes){const t=hrDefinition(c.table),id=String(c.after[t.identity]).trim().toUpperCase();if(duplicates.has(id)||(!t.single&&people.get(id)!==String(c.after['姓名']))){c.action='conflict';c.reason='主表身份不唯一或子表人员关联不一致'}}
  const fingerprint=createHash('sha256').update(JSON.stringify({pkg,changes})).digest('hex')
  return {fingerprint,changes,schoolName:school.schoolName,identityCorrections:pkg.identityCorrections??[]}
}
export async function exportHrWorksheets(){assertPermission('system.admin');return buildHrDesktopExport(await getDatabase())}
export async function writeHrWorksheetExport(){
  const data=await exportHrWorksheets()
  const filePath=getUniqueDataOutputPath(`${data.schoolCode}-人事七表-${new Date().toISOString().replace(/[:.]/g,'-')}.json`)
  await writeFile(filePath,JSON.stringify(data,null,2),{encoding:'utf8',flag:'wx'})
  const db=await getDatabase(),receiptFiles:string[]=[]
  if(hasProfileSchema(db))for(const raw of db.prepare('SELECT receipt_json,sync_uid FROM hr_profile_adoptions WHERE school_code=? ORDER BY adopted_at').all(data.schoolCode)){
    const row=hrObject(raw)
    const receiptPath=getUniqueDataOutputPath(`${data.schoolCode}-人事采纳回执-${String(row.sync_uid)}.json`)
    await writeFile(receiptPath,String(row.receipt_json),{encoding:'utf8',flag:'wx'});receiptFiles.push(receiptPath)
  }
  return {filePath,rowCount:data.rows.length,receiptFiles}
}
export async function previewHrWorksheets(input:unknown){assertPermission('system.admin');return planHrDesktopImport(await getDatabase(),input)}
export async function applyHrWorksheets(input:unknown,expected:string){
  assertPermission('system.admin')
  return withExclusiveBusinessOperation('采纳网页人事资料',async()=>{
    const db=await getDatabase();db.exec('BEGIN IMMEDIATE')
    try{
      const pkg=parseHrExchange(input)
      if(pkg.profile){
        if(!hasProfileSchema(db))throw Error('本机缺少统一档案结构')
        const previous=db.prepare('SELECT * FROM hr_profile_adoptions WHERE sync_uid=?').get(pkg.profile.exchangeUid)
        if(previous){if(hrObject(previous).package_hash!==profilePackageHash(pkg))throw Error('采纳编号已用于其他内容');assertNoConflict(db);if(db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN ('hr_profile_links','hr_profile_adoptions')").get())throw Error('采纳记录存在同步冲突');db.exec('COMMIT');return {changed:0}}
      }
      const plan=planHrDesktopImport(db,input)
      if(plan.fingerprint!==expected)throw Error('预览后数据发生变化，请重新预览')
      if(plan.changes.some(c=>c.action==='conflict'))throw Error('存在冲突，未写入任何记录')
      const pending=plan.changes.filter(c=>c.action!=='same')
      if(!pending.length&&!pkg.profile){db.exec('COMMIT');return {changed:0}}
      const batch=await createOperationBatch(db,{kind:'hr-web.adopt',targetType:'worksheet',targetName:'人事七表',reason:'人工核对采纳网页资料',meta:{identityCorrections:plan.identityCorrections}})
      for(const c of pending){
        const ctx=context(c.table),data:Record<string,string|number|null>={},raw=c.localSnapshot?.raw_json?hrObject(JSON.parse(String(c.localSnapshot.raw_json))):{}
        for(const col of ctx.columns)if(Object.hasOwn(c.after,col.field.name)){data[col.columnName]=c.after[col.field.name];raw[col.field.fieldId]=c.after[col.field.name]}
        data.raw_json=JSON.stringify(raw);data.md_updated_at=new Date().toISOString()
        if(c.action==='insert'){
          data.sync_uid=c.uid;data.md_created_at=data.md_updated_at
          const keys=Object.keys(data);db.prepare(`INSERT INTO ${ctx.table} (${keys.map(quoteIdentifier).join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>data[k]))
          const inserted=hrObject(db.prepare(`SELECT * FROM ${ctx.table} WHERE sync_uid=?`).get(c.uid))
          await logRecordSnapshots(db,{batchId:batch,tableName:c.table,worksheetName:c.table,action:'insert',rows:[inserted],afterValues:data})
        }else{
          if(!c.localSnapshot)throw Error('更新快照缺失')
          await logRecordSnapshots(db,{batchId:batch,tableName:c.table,worksheetName:c.table,action:'update',rows:[c.localSnapshot],afterValues:data})
          db.prepare(`UPDATE ${ctx.table} SET ${Object.keys(data).map(k=>`${quoteIdentifier(k)}=?`).join(',')} WHERE sync_uid=?`).run(...Object.values(data),c.uid)
        }
      }
      if(pkg.profile){
        const actor=getCurrentAuthSession().username
        if(!actor)throw Error('缺少采纳操作人，未写入任何记录')
        const adoptedAt=new Date().toISOString(),packageHash=profilePackageHash(pkg)
        const receipt={format:'gongzi.hr-profile-receipt',version:1,exchangeUid:pkg.profile.exchangeUid,schoolCode:pkg.schoolCode,sourceHash:pkg.profile.sourceHash,packageHash,actor,adoptedAt,changed:pending.length,people:pkg.profile.people}
        db.prepare('INSERT INTO hr_profile_adoptions VALUES(?,?,?,?,?,?,?,?)').run(pkg.profile.exchangeUid,pkg.schoolCode,pkg.schoolName,pkg.profile.sourceHash,packageHash,JSON.stringify(receipt),actor,adoptedAt)
        for(const p of pkg.profile.people)db.prepare('INSERT INTO hr_profile_links VALUES(?,?,?,?,?,?,?) ON CONFLICT(school_code,person_uid) DO UPDATE SET worksheet_uid=excluded.worksheet_uid,source_fingerprint=excluded.source_fingerprint,source_revision=excluded.source_revision,adoption_uid=excluded.adoption_uid').run(`${pkg.schoolCode}:${p.personUid}`,pkg.schoolCode,p.personUid,p.rowUid,p.sourceFingerprint,p.revision,pkg.profile.exchangeUid)
      }
      db.exec('COMMIT');return {changed:pending.length}
    }catch(error){db.exec('ROLLBACK');throw error}
  })
}
