import { getDatabase, type DatabaseConnection } from '../db/connection'
import { writeFile } from 'node:fs/promises'
import { assertPermission } from '../core/permissions/permissions'
import { quoteIdentifier } from '../db/schema'
import { findColumnByName, getWorksheetByName, tableNameOf } from './worksheetTable'
import { resolveCurrentSalaryPeriod } from './localSalaryCycle'
import { readGradeEvidence } from './hrSalaryGradeEvidence'
import { compareHrSalaryGrades, type GradeAuditRecord, type HrSalaryGradeAuditResult } from '../../shared/hrSalaryGradeAudit'

export async function exportHrSalaryGradeAudit() {
  assertPermission('payroll.export')
  const { getUniqueDataOutputPath } = await import('../config/paths')
  const db = await getDatabase()
  const setting = db.prepare("SELECT value FROM app_settings WHERE key='unit'").get() as { value?: string } | undefined
  const unit = JSON.parse(setting?.value || '{}')
  if (!/^\d{6}$/.test(unit.unitImportCode) || typeof unit.unitFullName !== 'string' || !unit.unitFullName.trim()) throw Error('请先设置本机学校名称及六位财政编码')
  const audit = await previewHrSalaryGradeAudit()
  if (audit.rows.some(row => row.salary.some(record => record.values['单位编码'] !== unit.unitImportCode))) throw Error('核对结果含其他单位工资，不能导出到当前学校')
  const data = { format: 'gongzi.hr-grade-audit', version: 1, schoolCode: unit.unitImportCode, schoolName: unit.unitFullName, ...audit }
  const filePath = getUniqueDataOutputPath(`${data.schoolCode}-岗位差异核对-${data.generatedAt.replace(/[:.]/g, '-')}.json`)
  await writeFile(filePath, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' })
  return { filePath, rowCount: audit.rows.length }
}

export async function previewHrSalaryGradeAudit(): Promise<HrSalaryGradeAuditResult> {
  const database = await getDatabase()
  const period = await resolveCurrentSalaryPeriod()
  // 期间解析完成后，同步读取所需列；不调用任何现存同步/回写服务。
  const hr = read('人事信息', ['身份证号码', '姓名', '职称', '职级'], '身份证号码')
  const salary = read('在职工资', ['证件号码', '姓名', '业务年度', '月份', '单位编码', '工资类别编码', '工资类别名称', '工资批次编码', '工资批次名称', '岗位工资'], '证件号码')
  const lookup = read('岗位工资对照', ['金额', '级别', '工资类别', '事业人员岗位工资级别', '岗位工资级别', '执行基本工资对应岗位', '职称'])
  if (salary.some(row => Number(row.values['业务年度']) !== period.year || Number(row.values['月份']) !== period.month)) {
    throw new Error('读取期间工资月份发生变化，请重新核对。')
  }
  const evidence = readGradeEvidence(database)
  const rows = compareHrSalaryGrades(hr, salary, lookup, { period, ...evidence })
  const history = readAuditHistory(database, period.year * 100 + period.month)
  for (const row of rows) {
    const matching = history.records.filter(record => record.identity === row.identity)
    const ambiguous = new Set([...row.hr, ...row.salary].map(record => record.name.trim())).size > 1 || matching.some(record => record.name !== row.name.trim())
    Object.assign(row, { historySource: {
      status: ambiguous ? 'ambiguous' : history.status,
      periods: ambiguous ? [] : matching.map(({ identity, name, ...record }) => record),
      notice: ambiguous ? '历史身份或姓名不一致，未自动关联；请财务核实。' : '仅列实际存在的历史记录；没有记录不代表未发工资。历史批次不能证明某次人事变动已处理，须财务核对。'
    } })
  }
  return { generatedAt: new Date().toISOString(), period, rows }

  function read(name: string, fields: string[], identityField?: string): GradeAuditRecord[] {
    const worksheet = getWorksheetByName(name)
    const columns = fields.map(field => `${quoteIdentifier(findColumnByName(worksheet, field))} AS ${quoteIdentifier(field)}`)
    const records = database.prepare(`SELECT "id", "md_updated_at", ${columns.join(', ')} FROM ${tableNameOf(worksheet)} ORDER BY "id"`).all()
    return records.map(raw => {
      if (!raw || typeof raw !== 'object') throw new Error(`无法读取${name}记录`)
      const values: Record<string, string> = {}
      for (const field of [...fields, 'id', 'md_updated_at']) {
        const value = Reflect.get(raw, field)
        if (value !== null && typeof value !== 'string' && typeof value !== 'number') throw new Error(`${name}的${field}格式无效`)
        values[field] = value === null ? '' : String(value)
      }
      const recordId = Number(values.id)
      if (!Number.isSafeInteger(recordId) || recordId <= 0) throw new Error(`${name}记录标识无效`)
      const updatedAt = values.md_updated_at
      delete values.id
      delete values.md_updated_at
      return { recordId, identity: identityField ? values[identityField] : '', name: values['姓名'] ?? '', updatedAt, values }
    })
  }
}

type AuditHistoryRecord = { identity: string; name: string; period: string; sealed: boolean; source: string; updatedAt: string; batch: string }
function readAuditHistory(db: DatabaseConnection, currentPeriod: number): { status: string; records: AuditHistoryRecord[] } {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('app_settings','history_salary_periods','history_salary_records')").all()
  if (tables.length !== 3) return { status: 'unknown', records: [] }
  const setting = db.prepare("SELECT value FROM app_settings WHERE key='unit'").get() as { value: string } | undefined
  if (!setting) return { status: 'unknown', records: [] }
  const unit = JSON.parse(setting.value)
  if (typeof unit.unitImportCode !== 'string' || !/^\d{6}$/.test(unit.unitImportCode) || typeof unit.unitFullName !== 'string' || !unit.unitFullName.trim()) return { status: 'unknown', records: [] }
  if (db.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN ('history_salary_periods','history_salary_records') LIMIT 1").get()) throw Error('历史工资存在双机冲突，请先处理后追溯')
  const records = db.prepare(`SELECT p.year,p.month,p.sealed,p.snapshot_source,p.synced_at,r.id_card,r.name,r.batch_name
    FROM history_salary_periods p JOIN history_salary_records r ON r.period_id=p.id
    WHERE p.unit_key=? AND r.unit_code=? AND p.year*100+p.month<? AND r.salary_type_id<>'local-temporary'
    ORDER BY p.year,p.month,r.batch_name,r.id_card,r.name`).all(`${unit.unitImportCode}|${unit.unitFullName.replace(/\s+/g,'')}`, unit.unitImportCode, currentPeriod)
  return { status: 'available', records: records.map(raw => {
    if (!raw || typeof raw !== 'object') throw Error('历史工资来源格式无效')
    const r = Object.fromEntries(Object.entries(raw))
    if (!Number.isInteger(r.year) || Number(r.year)<1900 || !Number.isInteger(r.month) || Number(r.month)<1 || Number(r.month)>12 || ![0,1].includes(Number(r.sealed))) throw Error('历史工资月份或封存状态无效')
    for (const key of ['id_card','name','snapshot_source','synced_at','batch_name']) if(typeof r[key] !== 'string') throw Error(`历史工资${key}格式无效`)
    return { identity: String(r.id_card).replace(/\s/g,'').toUpperCase(), name: String(r.name).trim(), period: `${r.year}-${String(r.month).padStart(2,'0')}`, sealed: Number(r.sealed)===1, source: String(r.snapshot_source), updatedAt: String(r.synced_at), batch: String(r.batch_name) }
  }) }
}
