export type PostCategory = 'professional' | 'management' | 'worker'
export type EvidenceStatus = 'draft' | 'confirmed' | 'void'
export type EvidenceKind = 'appointment' | 'standard'
export const postCategoryLabels: Record<PostCategory, string> = { professional: '专技', management: '管理', worker: '工勤' }

export type EvidenceCommon = {
  post_category: PostCategory
  basis_document: string
  confirmed_by: string
  confirmed_at: string
  status: EvidenceStatus
  change_reason: string
}
export type AppointmentData = EvidenceCommon & {
  personnel_id: number
  identity_snapshot: string
  name_snapshot: string
  post_level: number
  effective_date: string
  salary_from_period: string
  salary_to_period: string
}
export type StandardRate = { level: number; amount_cents: number }
export type StandardData = EvidenceCommon & {
  version_code: string
  version_name: string
  salary_category_code: string
  salary_category_name: string
  applicable_scope: string
  valid_from_period: string
  valid_to_period: string
  rates: StandardRate[]
}
export type EvidenceMeta = {
  sync_uid: string
  fingerprint: string
  recorded_by: string
  created_at: string
  updated_at: string
  supersedes_uid: string
  voided_by: string
  voided_at: string
  void_reason: string
}
export type AppointmentRecord = AppointmentData & EvidenceMeta
export type StandardRecord = StandardData & EvidenceMeta
export type EvidenceReference = { sync_uid: string; fingerprint: string }
export type EvidenceSave<T> = { data: T; current?: EvidenceReference; replaces?: EvidenceReference; webSubmission?: WebEvidencePackage }
export type EvidenceVoid = { kind: EvidenceKind; current: EvidenceReference; reason: string }
export type EvidencePerson = { personnel_id: number; identity_snapshot: string; name_snapshot: string }
export type GradeEvidenceList = {
  hasSyncConflicts: boolean
  appointments: AppointmentRecord[]
  standards: StandardRecord[]
  people: EvidencePerson[]
  canManage: boolean
}

export function evidenceObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('依据内容必须为对象')
  return Object.fromEntries(Object.entries(value))
}
function field(row: Record<string, unknown>, key: string, required = false): string {
  const value = row[key]
  if (typeof value !== 'string' || value.length > 2000 || (required && !value.trim())) throw new Error(`依据字段 ${key} 为空或格式无效`)
  return value.trim()
}
function integer(row: Record<string, unknown>, key: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw new Error(`依据字段 ${key} 必须为正整数`)
  return value
}
export function validateEvidenceDate(value: string, label: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${label}必须为YYYY-MM-DD`)
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || Number(value.slice(0, 4)) < 1900) throw new Error(`${label}无效`)
}
export function validateEvidencePeriod(value: string): void {
  if (!/^(19|20|21)\d{2}(0[1-9]|1[0-2])$/.test(value)) throw new Error('工资期间必须为有效的YYYYMM')
}
export function evidencePeriodsOverlap(fromA: string, toA: string, fromB: string, toB: string): boolean {
  return Boolean(fromA && fromB && fromA <= (toB || '999912') && fromB <= (toA || '999912'))
}
function periodRange(from: string, to: string): void {
  if (from) validateEvidencePeriod(from)
  if (to) validateEvidencePeriod(to)
  if (to && (!from || to < from)) throw new Error('截止月不能早于起始月，也不能单独填写')
}
function common(row: Record<string, unknown>): EvidenceCommon {
  const category = row.post_category
  if (category !== 'professional' && category !== 'management' && category !== 'worker') throw new Error('岗位类别无效')
  const status = row.status
  if (status !== 'draft' && status !== 'confirmed' && status !== 'void') throw new Error('依据状态无效')
  const confirmed = status === 'confirmed'
  const confirmed_at = field(row, 'confirmed_at', confirmed)
  if (confirmed_at) validateEvidenceDate(confirmed_at, '业务确认日期')
  return { post_category: category, status, basis_document: field(row, 'basis_document', confirmed),
    confirmed_by: field(row, 'confirmed_by', confirmed), confirmed_at, change_reason: field(row, 'change_reason') }
}
function checkLevel(category: PostCategory, level: number): void {
  if (level > (category === 'professional' ? 13 : category === 'management' ? 10 : 5)) throw new Error('岗位等级超出类别范围')
}
export function parseAppointmentData(value: unknown): AppointmentData {
  const row = evidenceObject(value), base = common(row)
  const level = integer(row, 'post_level'); checkLevel(base.post_category, level)
  const effective_date = field(row, 'effective_date', base.status === 'confirmed')
  if (effective_date) validateEvidenceDate(effective_date, '岗位生效日期')
  const from = field(row, 'salary_from_period'), to = field(row, 'salary_to_period')
  periodRange(from, to)
  return { ...base, personnel_id: integer(row, 'personnel_id'), identity_snapshot: field(row, 'identity_snapshot', true),
    name_snapshot: field(row, 'name_snapshot', true), post_level: level, effective_date, salary_from_period: from, salary_to_period: to }
}
export function parseStandardData(value: unknown): StandardData {
  const row = evidenceObject(value), base = common(row)
  const confirmed = base.status === 'confirmed'
  const from = field(row, 'valid_from_period', confirmed), to = field(row, 'valid_to_period')
  periodRange(from, to)
  if (!Array.isArray(row.rates) || row.rates.length > 13 || (confirmed && row.rates.length === 0)) throw new Error('标准清单必须包含1至13条有效等级金额')
  const rates = row.rates.map(value => {
    const rate = evidenceObject(value), level = integer(rate, 'level')
    checkLevel(base.post_category, level)
    return { level, amount_cents: integer(rate, 'amount_cents') }
  }).sort((a, b) => a.level - b.level)
  if (new Set(rates.map(rate => rate.level)).size !== rates.length) throw new Error('同一版标准不能重复登记等级')
  return { ...base, version_code: field(row, 'version_code', true), version_name: field(row, 'version_name', true),
    salary_category_code: field(row, 'salary_category_code', confirmed), salary_category_name: field(row, 'salary_category_name', confirmed),
    applicable_scope: field(row, 'applicable_scope', confirmed), valid_from_period: from, valid_to_period: to, rates }
}

type WebEvidenceCommon = { format: 'gongzi.hr-submission'; version: 1; id: string; schoolCode: string; schoolName: string; submittedBy: string; reviewedBy: string; reviewedAt: string; reviewNote: string }
export type WebEvidencePackage = WebEvidenceCommon & ({ kind: 'appointment'; data: Omit<AppointmentData, 'personnel_id'> } | { kind: 'standard'; data: StandardData })
export function parseWebEvidencePackage(value: unknown): WebEvidencePackage {
  const row = evidenceObject(value)
  if (row.format !== 'gongzi.hr-submission' || row.version !== 1) throw new Error('不是受支持的网页采纳文件')
  const id = field(row, 'id', true).toLowerCase()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Error('网页申报编号无效')
  const base: WebEvidenceCommon = { format: 'gongzi.hr-submission', version: 1, id, schoolCode: field(row, 'schoolCode', true), schoolName: field(row, 'schoolName', true), submittedBy: field(row, 'submittedBy', true), reviewedBy: field(row, 'reviewedBy', true), reviewedAt: field(row, 'reviewedAt', true), reviewNote: field(row, 'reviewNote', true) }
  if (base.submittedBy === base.reviewedBy || !Number.isFinite(Date.parse(base.reviewedAt))) throw new Error('网页核对记录无效')
  const raw = evidenceObject(row.data)
  if (raw.status !== 'confirmed') throw new Error('采纳文件缺少已确认依据')
  if (row.kind === 'appointment') {
    const { personnel_id, ...data } = parseAppointmentData({ ...raw, personnel_id: 1 })
    return { ...base, kind: 'appointment', data }
  }
  if (row.kind === 'standard') {
    const data = parseStandardData(raw)
    if (data.applicable_scope !== base.schoolCode) throw new Error('文件标准适用单位不一致')
    return { ...base, kind: 'standard', data }
  }
  throw new Error('网页依据类别无效')
}

export type PeriodGradeCheck = {
  status: '依据不足' | '人事依据冲突' | '标准适用冲突' | '尚未到执行月份' | '等级金额相符' | '等级或金额存在差异'
  messages: string[]
  appointments: AppointmentRecord[]
  standards: StandardRecord[]
  expectedAmountCents?: number
  executionLevels: number[]
}
export function checkPeriodGrade(input: {
  period: string; personnelId: number; identity: string; name: string; unitCode: string; salaryCategoryCode: string; amountCents?: number
}, appointments: AppointmentRecord[], standards: StandardRecord[]): PeriodGradeCheck {
  const result: PeriodGradeCheck = { status: '依据不足', messages: [], appointments: [], standards: [], executionLevels: [] }
  const owned = appointments.filter(item => item.personnel_id === input.personnelId && item.status === 'confirmed')
  const normalize = (value: string) => value.replace(/[\s,]/g, '').toUpperCase()
  if (owned.some(item => normalize(item.identity_snapshot) !== normalize(input.identity) || item.name_snapshot.trim() !== input.name.trim())) {
    result.appointments = owned; result.messages.push('人员身份或姓名与确认时不同，需重新核实岗位依据。'); return result
  }
  const unknownPeriod = owned.filter(item => !item.salary_from_period)
  const applicable = owned.filter(item => item.salary_from_period && item.salary_from_period <= input.period && (!item.salary_to_period || item.salary_to_period >= input.period))
  result.appointments = [...applicable, ...unknownPeriod]
  if (unknownPeriod.length) { result.messages.push('已登记岗位，但工资执行起始月尚未确认。'); return result }
  if (applicable.length > 1) { result.status = '人事依据冲突'; result.messages.push('同人同月存在多条有效岗位依据，不能按更新时间选择。'); return result }
  if (!applicable.length) {
    result.appointments = owned.filter(item => item.salary_from_period > input.period)
    if (result.appointments.length) { result.status = '尚未到执行月份'; result.messages.push('已登记后续变动，当前月没有可用岗位依据。') }
    else result.messages.push('本月没有已确认的岗位依据。')
    return result
  }
  if (!input.unitCode || !input.salaryCategoryCode) { result.messages.push('工资记录缺少单位编码或工资类别编码，不能确定标准范围。'); return result }
  const post = applicable[0]
  if (post.salary_from_period < input.period) result.messages.push(`本依据从${post.salary_from_period}执行；如属追溯更正，请另行核对既有历史，本次不改写封存或生成补发。`)
  result.standards = standards.filter(item => item.status === 'confirmed' && item.post_category === post.post_category &&
    item.applicable_scope === input.unitCode && item.salary_category_code === input.salaryCategoryCode &&
    item.valid_from_period <= input.period && (!item.valid_to_period || item.valid_to_period >= input.period))
  if (result.standards.length > 1) { result.status = '标准适用冲突'; result.messages.push('本月存在多版适用标准，不能自动选新版或拼接。'); return result }
  if (!result.standards.length) { result.messages.push('本月没有适用的已确认标准。'); return result }
  const rates = result.standards[0].rates
  result.expectedAmountCents = rates.find(rate => rate.level === post.post_level)?.amount_cents
  if (result.expectedAmountCents === undefined || input.amountCents === undefined) { result.messages.push('标准未包含聘用等级或工资金额无效。'); return result }
  result.executionLevels = rates.filter(rate => rate.amount_cents === input.amountCents).map(rate => rate.level)
  if (result.executionLevels.length > 1) { result.messages.push('同金额对应多个执行等级，不能唯一反推。'); return result }
  result.status = result.expectedAmountCents === input.amountCents && result.executionLevels[0] === post.post_level ? '等级金额相符' : '等级或金额存在差异'
  result.messages.push('执行等级为金额反推；结论仅限已确认单位、类别、期间和岗位工资标准，不代表全部待遇核定。')
  return result
}
