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
  status: 'changed' | 'matched' | 'history-only' | 'budget-only'
  fields: HistoryBudgetCompareField[]
}

export type HistoryBudgetComparePreview = {
  sourceFilePaths: string[]
  period: { year: number; month: number }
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

export type HistoryBudgetSourceFile = {
  filePath: string
  fileName: string
  sourceType: 'integrated-history' | 'fiscal-salary-slip'
  period?: { year: number; month: number }
  months?: number[]
  reason: string
}

export type HistoryBudgetComparePreviewInput = {
  sourceFilePaths: string[]
  period: { year: number; month: number }
}

export type HistoryBudgetCompareApplyInput = {
  sourceFilePaths: string[]
  period: { year: number; month: number }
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
  changes: Array<{
    budgetWorksheet: '预算在职' | '预算退休' | '预算其他'
    budgetRecordId: number
    fieldKeys: string[]
  }>
}

export type HistoryBudgetReturnWorkbookResult = {
  filePath: string
  updatedRows: number
  message: string
}

export type HistoryBudgetPeriod = { year: number; month: number }

export type HistoryBudgetUpdateInput = {
  period: HistoryBudgetPeriod
}

/** 一键更新的完整结果：比对汇总 + 实际更新 + 回传表。 */
export type HistoryBudgetUpdateResult = {
  period: HistoryBudgetPeriod
  sourceFileNames: string[]
  historyRows: number
  matchedRows: number
  changedRows: number
  updatedRows: number
  updatedFields: number
  historyOnlyRows: number
  budgetOnlyRows: number
  nameMatched: Array<{ budgetWorksheet: string; name: string; idCard: string }>
  warnings: string[]
  returnWorkbook?: HistoryBudgetReturnWorkbookResult
  returnWorkbookError?: string
}

/** 默认基准期间：更新当年预算按上一年度 12 月的工资条和人员明细。 */
export function defaultHistoryBudgetPeriod(now: Date = new Date()): HistoryBudgetPeriod {
  return { year: now.getFullYear() - 1, month: 12 }
}

export function formatHistoryBudgetPeriod(period: HistoryBudgetPeriod): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

export function parseHistoryBudgetPeriod(value: string): HistoryBudgetPeriod | undefined {
  const match = String(value || '').match(/^(20\d{2})-(0?[1-9]|1[0-2])$/)
  if (!match) return undefined
  return { year: Number(match[1]), month: Number(match[2]) }
}
