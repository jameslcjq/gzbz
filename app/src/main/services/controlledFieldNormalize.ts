/**
 * 受控字段·按目标口径统一规整（纯逻辑，无 DB 依赖，便于单测）。
 *
 * 背景：同一个值在不同报表要求不同写法（民族 年报=汉/预算=汉族；学历 年报=大学本科/预算=大学毕业；
 * 薪级 年报=23/预算=23档；岗位 年报=专技八级/预算=专业技术岗位普八级）。数据从继承旧预算 / 人事反查 /
 * 导入 三条路进预算表，口径不统一就会出现「有的汉、有的汉族」。这里在预算表落库前统一过一遍。
 *
 * 四条红线：
 *   A 幂等 + 认不出保留原值：认得出才转目标口径，认不出（管理岗、无薪级、生僻民族）原样不动。
 *   B 两条写入路径都过：更新预算（整表扫描）+ 直接导入（导入行规整）。见 budgetControlledFieldSweep。
 *   C 绝不回写人事：只作用于预算输出表，人事金标源不碰。
 *   D 与 batch① 参保4字段不重叠：那4个是按表硬填，这里是按人转口径，字段不交叉。
 *
 * 词汇任意的走对照表（岗位→岗位工资对照表列，由调用方注入 lookup）；有规则/官方码表的走代码。
 */

import { normalizeEducationForBudget } from './educationNormalize'
import { normalizeSalaryGradeForBudget, parseJobLevel, normalizeJobLevelForCompare } from './salaryLevelNormalize'

// 各受控字段在预算表里可能出现的列名（带星与不带星都要处理）。
const ETHNICITY_COLUMNS = ['民族*', '民族']
const EDUCATION_COLUMNS = ['学历*', '学历']
const SALARY_GRADE_COLUMNS = ['工资薪级*', '工资薪级', '薪级']
const JOB_LEVEL_COLUMNS = ['事业人员岗位工资级别*', '事业人员岗位工资级别']

/** 三张预算表受控字段涉及的全部列名（供 DB 扫描筛选）。 */
export const BUDGET_CONTROLLED_COLUMNS = [
  ...ETHNICITY_COLUMNS,
  ...EDUCATION_COLUMNS,
  ...SALARY_GRADE_COLUMNS,
  ...JOB_LEVEL_COLUMNS
]

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

/** 民族补全称：56 个民族名都以「族」结尾，预算口径要全称（汉→汉族、回→回族…）。 */
export function toFullEthnicity(value: unknown): string {
  const raw = text(value)
  if (!raw) return raw
  return raw.endsWith('族') ? raw : `${raw}族`
}

/** 岗位预算口径查询表：级别标准键（professional:8 …）→ 事业人员岗位工资级别（专业技术岗位普八级）。 */
export type JobBudgetLookup = Map<string, string>

export function buildJobBudgetLookup(rows: Array<Record<string, unknown>>): JobBudgetLookup {
  const map: JobBudgetLookup = new Map()
  for (const row of rows) {
    const key = normalizeJobLevelForCompare(row['级别'])
    const budgetForm = text(row['事业人员岗位工资级别'])
    if (key && budgetForm && !map.has(key)) map.set(key, budgetForm)
  }
  return map
}

// 岗位转预算口径：解析出 {kind,level} 后按对照表取「事业人员岗位工资级别」；认不出/查不到保留原值。
function budgetJobLevel(value: unknown, lookup: JobBudgetLookup): string {
  const raw = text(value)
  if (!raw) return raw
  const parsed = parseJobLevel(raw)
  if (!parsed || parsed.kind === 'unknown') return raw
  return lookup.get(normalizeJobLevelForCompare(raw)) || raw
}

/**
 * 就地把一行预算记录的受控字段规整成预算口径。返回改动的字段数。
 * 只改「非空且识别得出」的列（红线 A）；星号与非星号列都覆盖。
 */
export function normalizeBudgetRowControlledFields(
  row: Record<string, unknown>,
  jobLookup: JobBudgetLookup
): number {
  let changed = 0
  const apply = (columns: string[], transform: (value: unknown) => string): void => {
    for (const column of columns) {
      if (!(column in row)) continue
      const current = row[column]
      if (current === null || text(current) === '') continue
      const next = transform(current)
      if (next && next !== text(current)) {
        row[column] = next
        changed += 1
      }
    }
  }
  apply(ETHNICITY_COLUMNS, toFullEthnicity)
  apply(EDUCATION_COLUMNS, (value) => normalizeEducationForBudget(value))
  apply(SALARY_GRADE_COLUMNS, (value) => normalizeSalaryGradeForBudget(value))
  apply(JOB_LEVEL_COLUMNS, (value) => budgetJobLevel(value, jobLookup))
  return changed
}
