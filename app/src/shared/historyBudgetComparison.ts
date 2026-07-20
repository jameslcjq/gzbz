export type HistoryBudgetCompareField = {
  key: string
  label: string
  budgetValue: number
  historyValue: number
}

export type HistoryBudgetCompareRow = {
  key: string
  budgetWorksheet: '预算在职' | '预算退休' | '预算其他'
  budgetRecordId?: number
  name: string
  idCard: string
  salaryCategory: string
  matchMode?: 'id-card' | 'name'
  status: 'changed' | 'matched' | 'history-only' | 'budget-only' | 'worksheet-mismatch'
  reason?: string
  relatedBudgetWorksheet?: '预算在职' | '预算退休' | '预算其他'
  /** 跨表迁移时的原记录 id：迁移会在目标表新增并把原记录标为信息删除 */
  relatedBudgetRecordId?: number
  fields: HistoryBudgetCompareField[]
}

export type HistoryBudgetComparePreview = {
  period: { year: number; month: number }
  recalculateHousingSubsidy: boolean
  unitName: string
  unitCode: string
  historyRows: number
  budgetRows: number
  matchedRows: number
  changedRows: number
  historyOnlyRows: number
  budgetOnlyRows: number
  rows: HistoryBudgetCompareRow[]
  warnings: string[]
}

export type HistoryBudgetComparePreviewInput = {
  period: { year: number; month: number }
  recalculateHousingSubsidy?: boolean
}

export type HistoryBudgetCompareApplyInput = {
  period: { year: number; month: number }
  recalculateHousingSubsidy?: boolean
  insertHistoryOnly?: boolean
  markBudgetOnlyDeleted?: boolean
  fillMissingUnitInfo?: boolean
  fiscalEffectivePeriod?: HistoryBudgetPeriod
  selections: Array<{
    budgetWorksheet: '预算在职' | '预算退休' | '预算其他'
    budgetRecordId: number
    fieldKeys: string[]
  }>
}

export type HistoryBudgetCompareApplyResult = {
  batchId: number
  updatedRows: number
  updatedFields: number
  adjustmentMarkedRows: number
  insertedRows: number
  deletionMarkedRows: number
  unitFilledRows: number
  unitFilledFields: number
  fiscalEffectiveRows: number
  fiscalEffectiveFields: number
  /** 岗位工资/薪级工资金额反查基础对照表回填的级别、职称等文本列 */
  lookupFilledRows: number
  lookupFilledFields: number
  /** 身份证推导（性别/出生日期）+ 人事信息当前值回填的人事类列 */
  hrFilledRows: number
  hrFilledFields: number
  /** 跨表迁移人数（在目标表新增 + 原表标信息删除） */
  migratedRows: number
  /** 新增人员仍缺必填项的提示，需人工补全 */
  insertWarnings: string[]
  changes: Array<{
    budgetWorksheet: '预算在职' | '预算退休' | '预算其他'
    budgetRecordId: number
    fieldKeys: string[]
    action: 'update' | 'adjustment-mark' | 'insert' | 'delete-mark' | 'unit-fill' | 'fiscal-period' | 'lookup-fill' | 'hr-fill'
  }>
}

export type HistoryBudgetPeriod = { year: number; month: number }

export type HistoryBudgetUpdateInput = {
  period: HistoryBudgetPeriod
  recalculateHousingSubsidy?: boolean
  fiscalEffectivePeriod?: HistoryBudgetPeriod
}

/** 一键更新的完整结果：比对汇总 + 实际更新。 */
export type HistoryBudgetUpdateResult = {
  period: HistoryBudgetPeriod
  recalculateHousingSubsidy: boolean
  sourceNames: string[]
  historyRows: number
  matchedRows: number
  changedRows: number
  updatedRows: number
  updatedFields: number
  adjustmentMarkedRows: number
  insertedRows: number
  deletionMarkedRows: number
  unitFilledRows: number
  unitFilledFields: number
  fiscalEffectivePeriod?: HistoryBudgetPeriod
  fiscalEffectiveRows: number
  fiscalEffectiveFields: number
  lookupFilledRows: number
  lookupFilledFields: number
  hrFilledRows: number
  hrFilledFields: number
  migratedRows: number
  reviewRows: number
  historyOnlyRows: number
  budgetOnlyRows: number
  nameMatched: Array<{ budgetWorksheet: string; name: string; idCard: string }>
  details: HistoryBudgetCompareRow[]
  warnings: string[]
}

/** 默认基准期间：更新当年预算按上一年度 12 月的历史工资快照核对。 */
export function defaultHistoryBudgetPeriod(now: Date = new Date()): HistoryBudgetPeriod {
  return { year: now.getFullYear() - 1, month: 12 }
}

/** 退休提租补贴：沿用“核算新房补”的（待遇标准 + 原住房补贴）× 20%，见分进元。 */
export function calculateRetiredHousingSubsidyAmount(
  pensionStandard: number,
  previousHousingSubsidy: number
): number {
  const standard = Number.isFinite(pensionStandard) ? pensionStandard : 0
  const previousHousing = Number.isFinite(previousHousingSubsidy) ? previousHousingSubsidy : 0
  return Math.ceil((standard + previousHousing) * 0.2)
}

function normalizeIdCardValue(idCard: string): string {
  return String(idCard ?? '').replace(/\s+/g, '').toUpperCase()
}

/** 性别由身份证第 17 位推导：奇数男、偶数女；不是合法身份证返回空串（调用方据此保留原值）。 */
export function genderFromIdCard(idCard: string): string {
  const value = normalizeIdCardValue(idCard)
  if (!/^\d{17}[\dX]$/.test(value)) return ''
  return Number(value[16]) % 2 === 1 ? '男' : '女'
}

/** 出生日期由身份证 7~14 位推导，格式 YYYYMMDD，与预算三表现有格式一致。 */
export function birthDateFromIdCard(idCard: string): string {
  const value = normalizeIdCardValue(idCard)
  if (!/^\d{17}[\dX]$/.test(value)) return ''
  return value.slice(6, 14)
}

/**
 * 一体化历史工资里，salary_category 可能只是工资类别代码（如 "5"），
 * 真正带“退休/离休/其他”语义的工资类别名称在原始行的
 * saltype_name（如 "事业退休"）/ saltype_codename（如 "006事业退休"）里。
 * 预算归类要用带语义的名称，优先取原始名称，取不到再回退到 salary_category。
 */
export function resolveHistoryBudgetCategoryLabel(
  salaryCategory: string,
  rawValues: Record<string, unknown> | undefined | null
): string {
  const raw = rawValues ?? {}
  const pick = (key: string): string => String(raw[key] ?? '').trim()
  return pick('saltype_name') || pick('saltype_codename') || String(salaryCategory ?? '').trim()
}

/** “事业退休”中由“其他一”承载工资的人员，预算口径属于“预算其他”。 */
export function resolveHistoryBudgetWorksheet(
  salaryCategory: string,
  values: Record<string, unknown>
): '预算在职' | '预算退休' | '预算其他' {
  const otherOne = Number(String(values['其他一'] ?? 0).replace(/,/g, '').trim())
  if (/退休|离休/.test(salaryCategory) && Number.isFinite(otherOne) && Math.abs(otherOne) >= 0.005) {
    return '预算其他'
  }
  if (/其他|遗属|遗补/.test(salaryCategory)) return '预算其他'
  if (/退休|离休/.test(salaryCategory)) return '预算退休'
  return '预算在职'
}

export function formatHistoryBudgetPeriod(period: HistoryBudgetPeriod): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

export function formatFiscalEffectivePeriod(period: HistoryBudgetPeriod): string {
  return `${period.year}${String(period.month).padStart(2, '0')}`
}

export function parseFiscalEffectivePeriod(value: string): HistoryBudgetPeriod | undefined {
  const match = String(value || '').match(/^(20\d{2})(0[1-9]|1[0-2])$/)
  if (!match) return undefined
  return { year: Number(match[1]), month: Number(match[2]) }
}

export function allocateActiveHousingSubsidy(
  housingSubsidy: number,
  employmentStart: unknown
): {
  oldEmployeeHousing?: number
  newEmployeeHousing?: number
  previousHousing: number
} {
  const housing = Number.isFinite(housingSubsidy) ? housingSubsidy : 0
  const period = String(employmentStart ?? '').replace(/\D/g, '').slice(0, 6)
  if (!/^\d{6}$/.test(period)) return { previousHousing: housing }
  return Number(period) < 199812
    ? { oldEmployeeHousing: housing, newEmployeeHousing: 0, previousHousing: housing }
    : { oldEmployeeHousing: 0, newEmployeeHousing: housing, previousHousing: housing }
}

export function parseHistoryBudgetPeriod(value: string): HistoryBudgetPeriod | undefined {
  const match = String(value || '').match(/^(20\d{2})-(0?[1-9]|1[0-2])$/)
  if (!match) return undefined
  return { year: Number(match[1]), month: Number(match[2]) }
}
