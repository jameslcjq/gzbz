// 工资业务期间（年 + 月）的纯函数工具与“一体化自动入库”期间护栏的决策逻辑。
// 抽成无副作用模块，便于单测钉住护栏行为（旧文件回灌拦截 / 月结前滚放行 / 跨年比较）。

export type PayrollPeriod = { year: number; month: number }

export function comparePayrollPeriod(left: PayrollPeriod, right: PayrollPeriod): number {
  if (left.year !== right.year) return left.year - right.year
  return left.month - right.month
}

export function nextNaturalMonth(now: Date = new Date()): PayrollPeriod {
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  return month >= 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }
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
// 上界通常传“下一个自然月”，为“先报账后月结”导致的账期前滚留口子。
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
