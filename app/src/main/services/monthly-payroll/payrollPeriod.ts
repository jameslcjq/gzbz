// 工资业务期间（年 + 月）的纯函数工具与“一体化自动入库”期间护栏的决策逻辑。
// 抽成无副作用模块，便于单测钉住护栏行为（旧文件回灌拦截 / 月结前滚放行 / 跨年比较）。

export type PayrollPeriod = { year: number; month: number }

export function comparePayrollPeriod(left: PayrollPeriod, right: PayrollPeriod): number {
  if (left.year !== right.year) return left.year - right.year
  return left.month - right.month
}

export function nextNaturalMonth(now: Date = new Date()): PayrollPeriod {
  return nextPayrollPeriod({ year: now.getFullYear(), month: now.getMonth() + 1 })
}

/** 由明确业务期间前滚一个自然月；不依赖电脑当前日期。 */
export function nextPayrollPeriod(period: PayrollPeriod): PayrollPeriod {
  return period.month >= 12
    ? { year: period.year + 1, month: 1 }
    : { year: period.year, month: period.month + 1 }
}

export function formatPayrollPeriod(period: PayrollPeriod): string {
  return `${period.year}年${period.month}月`
}

export function parsePeriodInt(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number(String(value).replace(/[^\d]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

export function toPayrollPeriod(yearValue: unknown, monthValue: unknown): PayrollPeriod | undefined {
  const year = parsePeriodInt(yearValue)
  const month = parsePeriodInt(monthValue)
  if (!year || !month || month < 1 || month > 12) return undefined
  return { year, month }
}

export type MonthCloseWorksheetPeriodState = {
  worksheetName: string
  totalRows: number
  fromRows: number
  toRows: number
}

/**
 * 判断月结时三张表整体处在哪个期间。
 * 本地主本只允许“全部仍在本月”或“已经全部推进到下月”，混月和空表都不能假装月结成功。
 */
export function decideMonthCloseWorksheetState(
  states: MonthCloseWorksheetPeriodState[]
): 'empty' | 'from' | 'to' | 'mixed' {
  const totalRows = states.reduce((sum, item) => sum + item.totalRows, 0)
  if (totalRows === 0) return 'empty'
  const fromRows = states.reduce((sum, item) => sum + item.fromRows, 0)
  if (fromRows === totalRows) return 'from'
  const toRows = states.reduce((sum, item) => sum + item.toRows, 0)
  if (toRows === totalRows) return 'to'
  return 'mixed'
}

export type IntegratedAutoImportDecision =
  | { status: 'ok'; period: PayrollPeriod }
  | { status: 'no-period' }
  | { status: 'multi-period'; periods: PayrollPeriod[] }
  | { status: 'future'; period: PayrollPeriod; upperBound: PayrollPeriod }
  | { status: 'stale'; period: PayrollPeriod; tableMax: PayrollPeriod }

// 一体化三张工资表自动入库的期间护栏（纯决策）：
// - 文件必须能识别出单一业务期间（no-period / multi-period 拒绝）；
// - 不得晚于允许的最新期间（future 拒绝，挡异常未来数据）；
// - 不得早于目标表已有的最新期间（stale 拒绝，挡旧文件回灌）。
// 上界通常传“下一个自然月”，为月结后中转数据前滚、再导入下月初始化文件留口子。
export function decideIntegratedAutoImport(
  filePeriods: PayrollPeriod[],
  tableMax: PayrollPeriod | undefined,
  upperBound: PayrollPeriod
): IntegratedAutoImportDecision {
  if (filePeriods.length === 0) return { status: 'no-period' }
  if (filePeriods.length > 1) return { status: 'multi-period', periods: filePeriods }
  const period = filePeriods[0]
  if (comparePayrollPeriod(period, upperBound) > 0) {
    return { status: 'future', period, upperBound }
  }
  if (tableMax && comparePayrollPeriod(period, tableMax) < 0) {
    return { status: 'stale', period, tableMax }
  }
  return { status: 'ok', period }
}
