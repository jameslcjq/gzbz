/**
 * 本地主本改造 · 阶段 3：工资驱动字段回写人事信息（③区）。
 *
 * 金标模型：工资看期间，人事看最新。因此只有「当月」的工资数据才有资格更新
 * 「最新」的人事信息 —— 历史月份的工作流（更新预算、生成工资年报）永远只读，
 * 绝不回写人事信息，否则会拿去年 12 月的金额把今年已晋级的人打回旧级别。
 *
 * ③区字段（业务已确认）：薪级、职称、职级、岗位职务、乡镇工作年限。
 * 均由当月工资金额反查基础对照表得出。
 *
 * 铁律：空值不覆盖（查不到保留原值）。
 */

export type HrDerivationLookups = {
  /** 岗位工资金额 → 岗位工资对照行 */
  jobByAmount: Map<number, Record<string, unknown>>
  /** 薪级工资金额 → 薪级工资对照行 */
  salaryByAmount: Map<number, Record<string, unknown>>
  /** 乡镇补贴金额 → 乡镇工作年限对照行 */
  townshipByAmount: Map<number, Record<string, unknown>>
}

export type HrDerivationInput = {
  /** 当月工资金额 */
  postSalary: unknown
  salaryGrade: unknown
  townshipAllowance: unknown
}

function amount(value: unknown): number {
  const raw = String(value ?? '').replace(/,/g, '').trim()
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

/**
 * 由当月工资金额推导出应写入人事信息的③区字段。
 * 只返回有值的字段；反查不到一律不返回（调用方据此保留原值）。
 */
export function deriveHrFieldsFromSalary(
  input: HrDerivationInput,
  lookups: HrDerivationLookups
): Record<string, string> {
  const output: Record<string, string> = {}
  const put = (field: string, value: unknown) => {
    const normalized = text(value)
    if (normalized) output[field] = normalized
  }

  const job = lookups.jobByAmount.get(amount(input.postSalary))
  if (job) {
    put('职称', job['职称'])
    put('职级', job['级别'])
    put('岗位职务', job['执行基本工资对应岗位'])
  }

  const grade = lookups.salaryByAmount.get(amount(input.salaryGrade))
  if (grade) put('薪级', grade['薪级'])

  const township = lookups.townshipByAmount.get(amount(input.townshipAllowance))
  if (township) put('乡镇工作年限', township['乡镇工作年限'])

  return output
}

/**
 * 与人事信息现值比对，得出真正需要写入的字段。
 * 空值不覆盖已在 derive 阶段保证；此处再滤掉值相同的，避免无意义写库。
 */
export function planHrWrite(
  derived: Record<string, string>,
  current: Record<string, unknown>
): Record<string, string> {
  const output: Record<string, string> = {}
  for (const [field, value] of Object.entries(derived)) {
    if (text(current[field]) === value) continue
    output[field] = value
  }
  return output
}
