import { all, getDatabase } from '../../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../../db/schema'
import { readUnitSettings } from '../unitSettings'
import { isLocalMasterPeriod, parseCutoverPeriod } from '../../../shared/localMasterCutover'
import type { WorksheetMeta } from '../../../shared/types'
import type { SplitConfig } from '../worksheetInference'
import {
  comparePayrollPeriod,
  decideIntegratedAutoImport,
  formatPayrollPeriod,
  nextNaturalMonth,
  toPayrollPeriod,
  type PayrollPeriod
} from './payrollPeriod'

// 一体化三张工资表自动入库的期间护栏（DB 侧胶水）。纯决策见 payrollPeriod.decideIntegratedAutoImport。
// 返回文件的业务期间，供落库后标记本月报账过期。三张表作为当前业务期中转数据，
// 月结后会前滚至下月；因此下月一体化导出的初始化文件属正常，上界放到下一个自然月。
export async function assertIntegratedAutoImportPeriod(
  database: Awaited<ReturnType<typeof getDatabase>>,
  worksheet: WorksheetMeta,
  worksheets: WorksheetMeta[],
  rows: Array<Record<string, unknown>>,
  splitConfig: SplitConfig | undefined
): Promise<PayrollPeriod> {
  const filePeriods = collectDistinctPeriods(rows)

  // 覆盖主表与分流目标表：文件期间必须不早于任一目标表已有的最新期间，避免旧文件把某张表倒退。
  const targetNames = new Set<string>([worksheet.name])
  for (const rule of splitConfig?.rules ?? []) targetNames.add(rule.target)
  let tableMax: PayrollPeriod | undefined
  for (const name of targetNames) {
    const target = worksheets.find((item) => item.name === name)
    if (!target) continue
    const max = await loadWorksheetMaxPeriod(database, target)
    if (max) tableMax = tableMax ? maxPeriod(tableMax, max) : max
  }

  const decision = decideIntegratedAutoImport(filePeriods, tableMax, nextNaturalMonth())
  switch (decision.status) {
    case 'ok':
      // 本地主本改造：切换月及以后，三张表是工作主本，一体化导出只能做验收比对，
      // 绝不能直落覆盖。切换月未设置时 isLocalMasterPeriod 恒为 false，此处不生效。
      await assertNotLocalMasterPeriod(worksheet, decision.period)
      return decision.period
    case 'no-period':
      throw new Error(`${worksheet.name} 自动入库已暂停：文件缺少可识别的业务年度/月份，无法确认是否为最新一期。请从导入预览人工确认。`)
    case 'multi-period':
      throw new Error(
        `${worksheet.name} 自动入库已暂停：文件含多个业务期间（${decision.periods.map(formatPayrollPeriod).join('、')}），请分期导入或从导入预览人工确认。`
      )
    case 'future':
      throw new Error(
        `${worksheet.name} 自动入库已暂停：文件期间 ${formatPayrollPeriod(decision.period)} 晚于当前允许的最新期间 ${formatPayrollPeriod(decision.upperBound)}，疑似异常数据。请核对后从导入预览人工确认。`
      )
    case 'stale':
      throw new Error(
        `${worksheet.name} 自动入库已暂停：文件期间 ${formatPayrollPeriod(decision.period)} 早于本地已有的 ${formatPayrollPeriod(decision.tableMax)}，已阻止旧数据回灌。如确需覆盖请从导入预览人工确认。`
      )
  }
}

/**
 * 切换月及以后拒绝一体化直落，引导改走月结验收比对。
 * 切换月未设置（改造未启用）时不做任何限制，保持原有行为。
 */
async function assertNotLocalMasterPeriod(
  worksheet: WorksheetMeta,
  period: PayrollPeriod
): Promise<void> {
  const unit = await readUnitSettings()
  const cutover = parseCutoverPeriod(unit.localMasterCutoverPeriod)
  if (!isLocalMasterPeriod({ year: period.year, month: period.month }, cutover)) return
  throw new Error(
    `${worksheet.name} 自动入库已暂停：${formatPayrollPeriod(period)} 已进入本地主本模式` +
      `（切换月 ${unit.localMasterCutoverPeriod}），三张工资表以本地为准。` +
      '一体化导出请改用「月结验收比对」核对差异，不再直接覆盖本地数据。'
  )
}

function maxPeriod(left: PayrollPeriod, right: PayrollPeriod): PayrollPeriod {
  return comparePayrollPeriod(left, right) >= 0 ? left : right
}

function collectDistinctPeriods(rows: Array<Record<string, unknown>>): PayrollPeriod[] {
  const seen = new Map<string, PayrollPeriod>()
  for (const row of rows) {
    const period = toPayrollPeriod(pickRowFieldValue(row, '业务年度'), pickRowFieldValue(row, '月份'))
    if (period) seen.set(`${period.year}-${period.month}`, period)
  }
  return Array.from(seen.values())
}

function pickRowFieldValue(row: Record<string, unknown>, fieldName: string): unknown {
  if (row[fieldName] !== undefined) return row[fieldName]
  const target = normalizeHeader(fieldName)
  for (const [key, value] of Object.entries(row)) {
    if (normalizeHeader(key) === target) return value
  }
  return undefined
}

function normalizeHeader(value: string): string {
  return value.trim().replace(/\s+/g, '').toLowerCase()
}

async function loadWorksheetMaxPeriod(
  database: Awaited<ReturnType<typeof getDatabase>>,
  worksheet: WorksheetMeta
): Promise<PayrollPeriod | undefined> {
  const columns = getWorksheetLocalColumns(worksheet)
  const yearColumn = columns.find((column) => column.field.name === '业务年度')?.columnName
  const monthColumn = columns.find((column) => column.field.name === '月份')?.columnName
  if (!yearColumn || !monthColumn) return undefined
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT DISTINCT ${quoteIdentifier(yearColumn)} AS y, ${quoteIdentifier(monthColumn)} AS m FROM ${quoteIdentifier(worksheet.name)}`
  )
  let max: PayrollPeriod | undefined
  for (const row of rows) {
    const period = toPayrollPeriod(row.y, row.m)
    if (!period) continue
    max = max ? maxPeriod(max, period) : period
  }
  return max
}
