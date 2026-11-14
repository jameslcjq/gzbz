import { createHash, randomUUID } from 'node:crypto'
import { getDatabase, type DatabaseConnection } from '../db/connection'
import { quoteIdentifier } from '../db/schema'
import { getCurrentAuthSession } from '../core/auth/authService'
import { assertPermission, hasPermission } from '../core/permissions/permissions'
import { writeAuditLog } from '../core/audit/auditLog'
import { withExclusiveBusinessOperation } from './businessOperationGate'
import {
  evidenceObject, evidencePeriodsOverlap, parseAppointmentData, parseStandardData, parseWebEvidencePackage,
  type AppointmentRecord, type StandardRecord, type EvidenceKind, type EvidenceMeta,
  type EvidenceReference, type GradeEvidenceList, type EvidencePerson
} from '../../shared/hrSalaryGradeEvidence'

const tables = { appointment: 'hr_post_appointments', standard: 'salary_post_standard_versions' } as const

function requiredText(row: Record<string, unknown>, key: string, allowEmpty = false): string {
  const value = row[key]
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) throw new Error(`依据${key}格式无效`)
  return value
}
function reference(value: unknown): EvidenceReference {
  const row = evidenceObject(value)
  return { sync_uid: requiredText(row, 'sync_uid'), fingerprint: requiredText(row, 'fingerprint') }
}
function fingerprint(row: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(Object.keys(row).sort().map(key => [key, row[key]]))).digest('hex')
}
function meta(row: Record<string, unknown>): EvidenceMeta {
  return { sync_uid: requiredText(row, 'sync_uid'), fingerprint: fingerprint(row), recorded_by: requiredText(row, 'recorded_by'),
    created_at: requiredText(row, 'created_at'), updated_at: requiredText(row, 'updated_at'), supersedes_uid: requiredText(row, 'supersedes_uid', true),
    voided_by: requiredText(row, 'voided_by', true), voided_at: requiredText(row, 'voided_at', true), void_reason: requiredText(row, 'void_reason', true) }
}
export function readGradeEvidence(database: DatabaseConnection): Pick<GradeEvidenceList, 'appointments' | 'standards' | 'hasSyncConflicts'> {
  const appointments = database.prepare(`SELECT * FROM ${tables.appointment} ORDER BY id`).all().map(raw => {
    const row = evidenceObject(raw)
    return { ...parseAppointmentData(row), ...meta(row) }
  })
  const standards = database.prepare(`SELECT * FROM ${tables.standard} ORDER BY id`).all().map(raw => {
    const row = evidenceObject(raw)
    return { ...parseStandardData({ ...row, rates: JSON.parse(requiredText(row, 'rates_json')) }), ...meta(row) }
  })
  const hasSyncConflicts = Boolean(database.prepare("SELECT 1 FROM sync_conflicts WHERE status='open' AND table_name IN ('hr_post_appointments','salary_post_standard_versions','人事信息','在职工资') LIMIT 1").get())
  return { appointments, standards, hasSyncConflicts }
}
function people(database: DatabaseConnection): EvidencePerson[] {
  return database.prepare('SELECT id, "身份证号码", "姓名" FROM "人事信息" ORDER BY id').all().map(raw => {
    const row = evidenceObject(raw)
    if (typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || row.id <= 0) throw new Error('人事记录标识无效')
    return { personnel_id: row.id, identity_snapshot: row['身份证号码'] === null ? '' : requiredText(row, '身份证号码', true), name_snapshot: row['姓名'] === null ? '' : requiredText(row, '姓名', true) }
  })
}
export async function listHrSalaryGradeEvidence(): Promise<GradeEvidenceList> {
  assertPermission('payroll.view')
  const database = await getDatabase()
  return { ...readGradeEvidence(database), people: people(database), canManage: hasPermission('system.admin') }
}
function actor(): string {
  assertPermission('system.admin')
  const session = getCurrentAuthSession()
  if (!session.authenticated || !session.username) throw new Error('请先登录后登记依据')
  return session.username
}
function selected<T extends AppointmentRecord | StandardRecord>(rows: T[], expected: EvidenceReference): T {
  const row = rows.find(item => item.sync_uid === expected.sync_uid)
  if (!row || row.fingerprint !== expected.fingerprint) throw new Error('依据已变化，请重新加载后确认，本次未写入')
  return row
}

export function saveHrPostAppointment(value: unknown): Promise<GradeEvidenceList> { return save('appointment', value) }
export function saveSalaryPostStandard(value: unknown): Promise<GradeEvidenceList> { return save('standard', value) }

async function save(kind: EvidenceKind, value: unknown): Promise<GradeEvidenceList> {
  const username = actor()
  const request = evidenceObject(value)
  const data = kind === 'appointment' ? parseAppointmentData(request.data) : parseStandardData(request.data)
  if (data.status === 'void') throw new Error('请通过作废操作保留原因')
  const current = request.current === undefined ? undefined : reference(request.current)
  const replaces = request.replaces === undefined ? undefined : reference(request.replaces)
  const web = request.webSubmission === undefined ? undefined : parseWebEvidencePackage(request.webSubmission)
  if (web && (current || replaces || web.kind !== kind || data.status !== 'confirmed')) throw new Error('网页采纳须作为新的已确认依据登记')
  if (current && replaces) throw new Error('不能同时编辑草稿和替代已确认记录')
  if (replaces && (data.status !== 'confirmed' || !data.change_reason)) throw new Error('更正须确认新依据并填写原因')
  await withExclusiveBusinessOperation('保存岗位核对依据', async () => {
    const database = await getDatabase()
    database.exec('BEGIN IMMEDIATE')
    try {
      const all = readGradeEvidence(database)
      if (all.hasSyncConflicts) throw new Error('存在未解决的同步冲突，请先处理后再登记依据')
      if (web) {
        const unitRow = evidenceObject(database.prepare("SELECT value FROM app_settings WHERE key='unit'").get())
        const unit = evidenceObject(JSON.parse(requiredText(unitRow, 'value')))
        if (unit.unitImportCode !== web.schoolCode || unit.unitFullName !== web.schoolName) throw new Error('采纳文件的单位编码或名称与本机设置不一致，禁止跨单位采纳')
        const expected = 'personnel_id' in data ? { ...web.data, personnel_id: data.personnel_id } : web.data
        if (fingerprint(expected) !== fingerprint(data)) throw new Error('预填内容已改变，请取消文件关联后人工登记，或重新读取采纳文件')
        const uid = `web:${web.id}`
        if (all.appointments.some(row => row.sync_uid === uid) || all.standards.some(row => row.sync_uid === uid)) throw new Error('该网页申报已采纳，请同步并核对已有依据，不重复保存')
        data.change_reason = [data.change_reason, `网页文件登记 ${web.id}；填报 ${web.submittedBy}；核对 ${web.reviewedBy} ${web.reviewedAt}；${web.reviewNote}`].filter(Boolean).join('\n')
        if (data.change_reason.length > 2000) throw new Error('文件说明与核对留痕过长，请先在网页精简说明后重新申报')
      }
      const records: Array<AppointmentRecord | StandardRecord> = kind === 'appointment' ? all.appointments : all.standards
      const editing = current ? selected(records, current) : undefined
      const old = replaces ? selected(records, replaces) : undefined
      if (editing && editing.status !== 'draft') throw new Error('已确认或已作废依据不可直接编辑，请新增更正记录')
      if (old && old.status !== 'confirmed') throw new Error('只能替代已确认依据')
      if ('personnel_id' in data) {
        const person = people(database).find(item => item.personnel_id === data.personnel_id)
        if (!person || person.identity_snapshot !== data.identity_snapshot || person.name_snapshot !== data.name_snapshot) throw new Error('人事身份已变化，请重新选择人员')
        const normalize = (identity: string) => identity.replace(/[\s,]/g, '').toUpperCase()
        if (people(database).filter(item => normalize(item.identity_snapshot) === normalize(data.identity_snapshot)).length !== 1) throw new Error('人事证件号码重复，不能确认关联')
        if (old && (!('personnel_id' in old) || old.personnel_id !== data.personnel_id)) throw new Error('更正不得更换人员')
        if (data.status === 'confirmed' && all.appointments.some(item => item.sync_uid !== editing?.sync_uid && item.sync_uid !== old?.sync_uid && item.status === 'confirmed' && item.personnel_id === data.personnel_id &&
          evidencePeriodsOverlap(data.salary_from_period, data.salary_to_period, item.salary_from_period, item.salary_to_period))) throw new Error('岗位工资适用期间重叠，请先核对已有依据')
      } else {
        if (old && (!('version_code' in old) || old.applicable_scope !== data.applicable_scope || old.salary_category_code !== data.salary_category_code || old.post_category !== data.post_category)) throw new Error('更正不得更换标准适用单位或类别')
        if (data.status === 'confirmed' && all.standards.some(item => item.sync_uid !== editing?.sync_uid && item.sync_uid !== old?.sync_uid && item.status === 'confirmed' &&
          item.applicable_scope === data.applicable_scope && item.salary_category_code === data.salary_category_code && item.post_category === data.post_category &&
          (item.version_code === data.version_code || evidencePeriodsOverlap(data.valid_from_period, data.valid_to_period, item.valid_from_period, item.valid_to_period)))) throw new Error('标准版本重复或适用期间重叠，请先核对已有标准')
      }
      const now = new Date().toISOString(), uid = web ? `web:${web.id}` : editing?.sync_uid ?? randomUUID()
      let fields: Record<string, string | number>
      if ('rates' in data) {
        const { rates, ...values } = data
        fields = { ...values, rates_json: JSON.stringify(rates) }
      } else fields = { ...data }
      Object.assign(fields, { recorded_by: username, updated_at: now })
      if (old) markVoid(database, kind, old.sync_uid, username, now, data.change_reason)
      if (editing) {
        const keys = Object.keys(fields)
        database.prepare(`UPDATE ${tables[kind]} SET ${keys.map(key => `${quoteIdentifier(key)}=?`).join(',')} WHERE sync_uid=?`).run(...keys.map(key => fields[key]), uid)
      } else {
        Object.assign(fields, { sync_uid: uid, created_at: now, supersedes_uid: old?.sync_uid ?? '' })
        const keys = Object.keys(fields)
        database.prepare(`INSERT INTO ${tables[kind]} (${keys.map(quoteIdentifier).join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map(key => fields[key]))
      }
      database.exec('COMMIT')
      // 审计仅记录动作和稳定标识；完整人事、工资依据保存在业务表，不把IPC原始载荷写入日志。
      writeAuditLog({ channel: 'grade-evidence:save', module: 'payroll', action: `${kind}:${old ? 'replace' : 'save'}`, success: true, args: [uid] })
    } catch (error) {
      if (database.inTransaction) database.exec('ROLLBACK')
      throw error
    }
  })
  return listHrSalaryGradeEvidence()
}
function markVoid(database: DatabaseConnection, kind: EvidenceKind, uid: string, username: string, now: string, reason: string): void {
  database.prepare(`UPDATE ${tables[kind]} SET status='void', voided_by=?, voided_at=?, void_reason=?, updated_at=? WHERE sync_uid=?`).run(username, now, reason, now, uid)
}
export async function voidHrSalaryGradeEvidence(value: unknown): Promise<GradeEvidenceList> {
  const username = actor(), request = evidenceObject(value)
  const kind = request.kind
  if (kind !== 'appointment' && kind !== 'standard') throw new Error('依据类别无效')
  const expected = reference(request.current), reason = requiredText(request, 'reason').trim()
  if (reason.length > 2000) throw new Error('作废原因过长')
  await withExclusiveBusinessOperation('作废岗位核对依据', async () => {
    const database = await getDatabase()
    database.exec('BEGIN IMMEDIATE')
    try {
      const all = readGradeEvidence(database)
      if (all.hasSyncConflicts) throw new Error('存在未解决的同步冲突，请先处理后再作废依据')
      const rows: Array<AppointmentRecord | StandardRecord> = kind === 'appointment' ? all.appointments : all.standards
      const row = selected(rows, expected)
      if (row.status === 'void') throw new Error('依据已经作废，请刷新')
      markVoid(database, kind, row.sync_uid, username, new Date().toISOString(), reason)
      database.exec('COMMIT')
      writeAuditLog({ channel: 'grade-evidence:void', module: 'payroll', action: kind, success: true, args: [row.sync_uid] })
    } catch (error) {
      if (database.inTransaction) database.exec('ROLLBACK')
      throw error
    }
  })
  return listHrSalaryGradeEvidence()
}
