const budgetWorksheetNames = new Set(['预算在职', '预算退休', '预算其他'])

type BudgetImportField = {
  name: string
  importSource?: string
}

const budgetFinancialImportPrefixes = [
  '人员支出情况_',
  '退休人员支出情况_',
  '月发放工资_'
]

const standaloneBudgetFinancialFieldNames = new Set([
  '国家特岗津贴1',
  '国家特岗津贴2',
  '年合计（元）',
  '国家规定工资津贴',
  '国家规定工资津补贴',
  '岗位津贴',
  '地区津贴',
  '其余津贴',
  '规范津贴补贴',
  '改革性补贴',
  '自行出台的其他补贴',
  '基本工资*',
  '基本工资',
  '基本退职费',
  '基本退休金',
  '其他收入',
  '实际执行工资',
  '基础绩效奖',
  '年度考核奖',
  '年终一次性奖金',
  '立功受奖一次性奖金',
  '医疗保险退休人员一次性补缴经费'
])

export function isBudgetWorksheetName(worksheetName: string): boolean {
  return budgetWorksheetNames.has(worksheetName)
}

/**
 * 预算原始导出表中的人员、单位和财政属性是权威底稿；工资、津补贴、
 * 奖金、退休待遇、保险及金额合计由本系统重新核算，导入时统一清空。
 */
export function isBudgetFinancialImportField(
  worksheetName: string,
  field: BudgetImportField
): boolean {
  if (!isBudgetWorksheetName(worksheetName)) return false
  if (standaloneBudgetFinancialFieldNames.has(field.name)) return true
  const importSource = field.importSource ?? ''
  return budgetFinancialImportPrefixes.some((prefix) => importSource.startsWith(prefix))
}
