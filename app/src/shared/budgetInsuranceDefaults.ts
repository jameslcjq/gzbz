/**
 * 预算三张表「人员属性 → 4 个参保属性」的硬规则（国家政策口径，全单位一致）。
 * 无临休：预算其他即遗补人员。这是这 4 个字段的唯一权威来源——
 * 导入预算三张表时覆盖（excelImport.applyBudgetInsuranceDefaultsToRows），
 * 更新预算新增人员预填时以 fixed 最高优先级填入（historyBudgetComparison 的 newRowFixedValues），
 * 两处都读这里，避免分叉。
 *
 * | 表        | 保民生及其他刚性 | 养老 | 医疗 | 工伤 |
 * | 预算在职   | 否            | 是  | 是  | 是  |
 * | 预算退休   | 否            | 否  | 是  | 否  |
 * | 预算其他   | 是            | 否  | 否  | 否  |
 */

/** 4 个参保属性字段名（不带 * ）。 */
export const BUDGET_INSURANCE_FIELDS = [
  '是否保民生及其他刚性支出人员',
  '是否参加养老保险',
  '是否参加医疗保险',
  '是否参加工伤保险'
] as const

// 值顺序同 BUDGET_INSURANCE_FIELDS。
const RAW: Record<string, readonly [string, string, string, string]> = {
  预算在职: ['否', '是', '是', '是'],
  预算退休: ['否', '否', '是', '否'],
  预算其他: ['是', '否', '否', '否']
}

/** 规范字段名（不带 * ）→ 值；非预算三表返回 undefined。 */
export function budgetInsuranceDefaults(worksheetName: string): Record<string, string> | undefined {
  const row = RAW[worksheetName]
  if (!row) return undefined
  const output: Record<string, string> = {}
  BUDGET_INSURANCE_FIELDS.forEach((field, index) => {
    output[field] = row[index]
  })
  return output
}

/**
 * 供 BudgetRowBuilder.putAll 用：带星与不带星两种写法都给，
 * 覆盖列名可能带 * 或不带 * 的情况；非预算三表返回空对象。
 */
export function budgetInsuranceFixedValues(worksheetName: string): Record<string, string> {
  const base = budgetInsuranceDefaults(worksheetName)
  if (!base) return {}
  const output: Record<string, string> = {}
  for (const [field, value] of Object.entries(base)) {
    output[field] = value
    output[`${field}*`] = value
  }
  return output
}
