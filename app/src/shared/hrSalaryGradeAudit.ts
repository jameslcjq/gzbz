import type { SalaryPeriod } from './salaryPeriod'
import { checkPeriodGrade, type AppointmentRecord, type StandardRecord, type PeriodGradeCheck } from './hrSalaryGradeEvidence'

export type GradeAuditRecord = {
  recordId: number
  identity: string
  name: string
  updatedAt: string
  values: Record<string, string>
}

export type GradeAuditRow = {
  key: string
  identity: string
  name: string
  hr: GradeAuditRecord[]
  salary: GradeAuditRecord[]
  candidates: Array<{ salaryRecordId: number; records: GradeAuditRecord[] }>
  observation: '原值相符（适用性待核实）' | '原值不同（需核对）' | '依据不足'
  reasons: string[]
  periodCheck?: PeriodGradeCheck
}

export type HrSalaryGradeAuditResult = {
  generatedAt: string
  period: SalaryPeriod
  rows: GradeAuditRow[]
}

const chineseLevels = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三']

// 只认可带岗位类别的完整等级，不把“七级”猜成专技七级。
function gradeKey(value: string): string | undefined {
  const match = value.replace(/\s/g, '').match(/^(专技|专业技术|管理|职员|技工|技术工|工勤)([一二三四五六七八九十]+|\d{1,2})级$/)
  if (!match) return undefined
  const level = /^\d+$/.test(match[2]) ? Number(match[2]) : chineseLevels.indexOf(match[2]) + 1
  const kind = /^(专技|专业技术)$/.test(match[1]) ? 'professional' : /^(管理|职员)$/.test(match[1]) ? 'management' : 'worker'
  const limit = kind === 'professional' ? 13 : kind === 'management' ? 10 : 5
  return level > 0 && level <= limit ? `${kind}:${level}` : undefined
}

function amountInCents(value: string): number | undefined {
  const plain = value.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(plain)) return undefined
  const amount = Number(plain.replace(/,/g, '')) * 100
  const cents = Math.round(amount)
  return Number.isSafeInteger(cents) && cents > 0 ? cents : undefined
}

export function compareHrSalaryGrades(
  hr: GradeAuditRecord[], salary: GradeAuditRecord[], lookup: GradeAuditRecord[],
  evidence?: { period: SalaryPeriod; appointments: AppointmentRecord[]; standards: StandardRecord[]; hasSyncConflicts?: boolean }
): GradeAuditRow[] {
  const rows = new Map<string, GradeAuditRow>()
  for (const [side, records] of [['hr', hr], ['salary', salary]] as const) {
    for (const record of records) {
      const identity = record.identity.replace(/[\s,]/g, '').toUpperCase()
      const key = identity ? `identity:${identity}` : `${side}:${record.recordId}`
      let row = rows.get(key)
      if (!row) {
        row = { key, identity, name: record.name, hr: [], salary: [], candidates: [], observation: '依据不足', reasons: [] }
        rows.set(key, row)
      }
      row[side].push(record)
    }
  }
  for (const row of rows.values()) {
    row.reasons.push('缺少独立岗位生效日期及工资标准版本、适用期间，不能判断应执行等级或是否已到生效月份。')
    if (!row.identity) row.reasons.push('缺少证件号码，未按姓名合并。')
    if (row.hr.length !== 1) row.reasons.push(row.hr.length ? '同一证件号码对应多条人事记录，未选择其中一条。' : '缺少人事记录。')
    if (!row.salary.length) row.reasons.push('当前在职工资没有对应记录，不据此认定调出。')
    if (row.salary.length > 1) row.reasons.push('存在多条工资记录或多个批次，逐条展示，未合并推导。')
    const names = new Set([...row.hr, ...row.salary].map(record => record.name.replace(/\s/g, '')).filter(Boolean))
    if (names.size > 1) row.reasons.push('同一证件号码姓名不同，请先核对身份。')
    for (const record of row.salary) {
      const batch = record.values['工资批次编码'].trim()
      const excluded = /^\d+$/.test(batch) && Number(batch) === 2
      const amount = amountInCents(record.values['岗位工资'])
      const category = record.values['工资类别名称'].replace(/\s/g, '')
      const candidates = excluded || amount === undefined ? [] : lookup.filter(item =>
        amountInCents(item.values['金额']) === amount &&
        (!category || item.values['工资类别'].replace(/\s/g, '') === category)
      )
      row.candidates.push({ salaryRecordId: record.recordId, records: candidates })
      if (excluded) row.reasons.push(`工资记录 ${record.recordId}：批次002不用于等级推导。`)
      else if (amount === undefined) row.reasons.push(`工资记录 ${record.recordId}：岗位工资为空、非正数或金额格式无效。`)
      else if (!candidates.length) row.reasons.push(`工资记录 ${record.recordId}：未找到金额和工资类别相符的对照。`)
      else if (candidates.length > 1) row.reasons.push(`工资记录 ${record.recordId}：对照命中多条，未强行推断等级。`)
      if (!category) row.reasons.push(`工资记录 ${record.recordId}：缺少工资类别，金额候选仅供核查。`)
    }
    if (!row.identity || row.hr.length !== 1 || row.salary.length !== 1 || names.size > 1) continue
    const candidates = row.candidates[0].records
    if (candidates.length !== 1 || !row.salary[0].values['工资类别名称'].trim()) continue
    const hrGrade = gradeKey(row.hr[0].values['职级'])
    // 对照的两个显式岗位字段若互相矛盾，也不能选其中之一作为结论。
    const gradeTexts = [candidates[0].values['级别'], candidates[0].values['执行基本工资对应岗位']].filter(value => value.trim())
    const keys = gradeTexts.map(gradeKey)
    if (!hrGrade || !keys.length || keys.some(key => !key) || new Set(keys).size !== 1) {
      row.reasons.push('人事职级或对照等级缺少明确岗位类别、无法识别或相互矛盾。')
      continue
    }
    row.observation = hrGrade === keys[0] ? '原值相符（适用性待核实）' : '原值不同（需核对）'
  }
  if (evidence) {
    const period = `${evidence.period.year}${String(evidence.period.month).padStart(2, '0')}`
    for (const row of rows.values()) {
      if (evidence.hasSyncConflicts) {
        row.periodCheck = { status: '依据不足', messages: ['岗位、标准、人事或在职工资存在未解决的同步冲突，请处理后重新核对。'], appointments: [], standards: [], executionLevels: [] }
        continue
      }
      const salaryRow = row.salary[0], hrRow = row.hr[0]
      if (!row.identity || row.hr.length !== 1 || row.salary.length !== 1 || salaryRow.name.trim() !== hrRow.name.trim() || Number(salaryRow.values['工资批次编码']) === 2) {
        row.periodCheck = { status: '依据不足', messages: ['身份缺失、不唯一、姓名不符、多批次或批次002，不进行确定等级核对。'], appointments: [], standards: [], executionLevels: [] }
        continue
      }
      row.periodCheck = checkPeriodGrade({ period, personnelId: hrRow.recordId, identity: row.identity, name: hrRow.name,
        unitCode: salaryRow.values['单位编码']?.trim() ?? '', salaryCategoryCode: salaryRow.values['工资类别编码']?.trim() ?? '',
        amountCents: amountInCents(salaryRow.values['岗位工资']) }, evidence.appointments, evidence.standards)
    }
  }
  return [...rows.values()]
}
