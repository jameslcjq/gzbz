import { all, run, type DatabaseConnection } from '../../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../../db/schema'
import { isIntegratedSalaryWorksheet } from '../../../shared/integratedSalaryImportMode'
import type { WorksheetMeta } from '../../../shared/types'
import { toPayrollPeriod } from './payrollPeriod'

/** 在工资写事务内调用；删除/改期间之前也要调用，保留原期间的失效范围。 */
export async function invalidateWorksheetPayrollRuns(
  database: DatabaseConnection,
  worksheet: WorksheetMeta,
  whereSql = '1 = 1',
  params: unknown[] = []
): Promise<void> {
  if (!isIntegratedSalaryWorksheet(worksheet.name)) return
  const columns = getWorksheetLocalColumns(worksheet)
  const year = columns.find(column => column.field.name === '业务年度')?.columnName
  const month = columns.find(column => column.field.name === '月份')?.columnName
  if (!year || !month) throw new Error(`${worksheet.name}缺少业务年度或月份，不能安全修改工资`)
  const rows = await all<{ year: unknown; month: unknown }>(database,
    `SELECT DISTINCT ${quoteIdentifier(year)} AS year, ${quoteIdentifier(month)} AS month
     FROM ${quoteIdentifier(worksheet.name)} WHERE ${whereSql}`, params)
  if (!rows.length) return
  const periods = rows.map(row => toPayrollPeriod(row.year, row.month))
  // 无效期间不能证明哪些未归档报表仍有效，保守要求重新生成。
  const valid = periods.filter((period): period is NonNullable<typeof period> => Boolean(period))
  const allPeriods = valid.length !== periods.length
  await run(database,
    `UPDATE monthly_payroll_runs SET
       is_outdated = 1, outdated_at = COALESCE(outdated_at, ?),
       outdated_reason = COALESCE(outdated_reason, '本地工资数据已修改，请重新生成报表'),
       insurance_push_status = CASE WHEN insurance_push_status = 'success' THEN 'needs-repush' ELSE insurance_push_status END,
       voucher_push_status = CASE WHEN voucher_push_status = 'success' THEN 'needs-repush' ELSE voucher_push_status END,
       salary_push_status = CASE WHEN salary_push_status = 'success' THEN 'needs-repush' ELSE salary_push_status END
     WHERE archived_at IS NULL AND COALESCE(is_outdated, 0) = 0
       AND (${allPeriods ? '1 = 1' : valid.map(() => '(year = ? AND month = ?)').join(' OR ')})`,
    [new Date().toISOString(), ...(allPeriods ? [] : valid.flatMap(period => [period.year, period.month]))])
}
