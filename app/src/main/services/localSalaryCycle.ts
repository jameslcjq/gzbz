/**
 * 本地主本改造 · 阶段 2：月度闭环。
 *
 * 月初滚动：把三张工资表的上月数据复制为新月份，作为本月工作起点。
 * 月结验收：从一体化导出当月工资，与本地三张表逐人逐字段比对，出报告不覆盖本地。
 *
 * 两者都受切换月开关约束：未设置切换月时拒绝执行，保证改造前行为不受影响。
 */

import { all, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { readUnitSettings } from './unitSettings'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { readWorkbookRows } from './excelWorkbookRows'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import {
  isLocalMasterPeriod,
  nextPeriod,
  parseCutoverPeriod,
  type CutoverPeriod
} from '../../shared/localMasterCutover'
import {
  reconcileSalaryRows,
  summarizeReconcile,
  type ReconcileResult,
  type ReconcileRow
} from '../../shared/salaryReconcile'
import { failRule, okRule } from './ruleResult'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'

type Row = Record<string, unknown>

const salaryWorksheetNames = ['在职工资', '退休工资', '其他工资'] as const

const yearFieldNames = ['业务年度', '年度']
const monthFieldNames = ['月份']
const idCardFieldNames = ['证件号码', '证件号码*', '身份证号', '身份证号码']
const nameFieldNames = ['姓名', '姓名*']

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function samePeriodValue(value: unknown, expected: number): boolean {
  const parsed = Number(text(value))
  return Number.isFinite(parsed) && parsed === expected
}

function pickColumn(columnNames: string[], candidates: string[]): string | undefined {
  return candidates.find((candidate) => columnNames.includes(candidate))
}

async function readCutover(): Promise<CutoverPeriod> {
  const unit = await readUnitSettings()
  const cutover = parseCutoverPeriod(unit.localMasterCutoverPeriod)
  if (!cutover) {
    throw new Error(
      '尚未设置「本地主本切换月」。请先在单位设置中填写切换月（YYYYMM）后再使用月度闭环功能。'
    )
  }
  return cutover
}

function assertLocalMaster(period: CutoverPeriod, cutover: CutoverPeriod): void {
  if (isLocalMasterPeriod(period, cutover)) return
  throw new Error(
    `${period.year}年${period.month}月 早于切换月 ${cutover.year}年${cutover.month}月，仍按一体化为准，不能使用本地主本流程。`
  )
}

// ---------------------------------------------------------------- 月份滚动

export type RollForwardResult = {
  from: CutoverPeriod
  to: CutoverPeriod
  perWorksheet: Array<{ worksheetName: string; copied: number }>
  totalCopied: number
}

/** 把 from 月的三张表复制为下一个月，作为新月份的工作起点。 */
export async function rollForwardSalaryMonth(from: CutoverPeriod): Promise<RollForwardResult> {
  const cutover = await readCutover()
  const to = nextPeriod(from)
  assertLocalMaster(to, cutover)

  const database = await getDatabase()
  const perWorksheet: Array<{ worksheetName: string; copied: number }> = []
  let totalCopied = 0

  const batchId = await createOperationBatch(database, {
    kind: 'local-master.roll-forward',
    targetType: 'salary-worksheets',
    targetName: `${to.year}-${String(to.month).padStart(2, '0')}`,
    reason: `月份滚动：${from.year}年${from.month}月 → ${to.year}年${to.month}月`,
    meta: { from, to }
  })

  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const worksheetName of salaryWorksheetNames) {
      let worksheet: ReturnType<typeof getWorksheetByName>
      try {
        worksheet = getWorksheetByName(worksheetName)
      } catch {
        continue
      }
      const columns = getWorksheetLocalColumns(worksheet)
      const columnNames = columns.map((column) => column.columnName)
      const yearColumn = pickColumn(columnNames, yearFieldNames)
      const monthColumn = pickColumn(columnNames, monthFieldNames)
      if (!yearColumn || !monthColumn) continue

      const table = tableNameOf(worksheet)
      const existing = await all<{ total: number }>(
        database,
        `SELECT COUNT(*) AS total FROM ${table}
          WHERE ${quoteIdentifier(yearColumn)} = ? AND ${quoteIdentifier(monthColumn)} = ?`,
        [String(to.year), String(to.month)]
      )
      if (Number(existing[0]?.total ?? 0) > 0) {
        throw new Error(
          `${worksheetName} 已存在 ${to.year}年${to.month}月 的数据，滚动已取消；如需重做请先清理该月数据。`
        )
      }

      const sourceRows = await all<Row>(database, `SELECT * FROM ${table}`)
      const rows = sourceRows.filter(
        (row) => samePeriodValue(row[yearColumn], from.year) && samePeriodValue(row[monthColumn], from.month)
      )
      const writable = columnNames.filter((name) => name !== 'id')
      for (const source of rows) {
        const values = writable.map((name) => {
          if (name === yearColumn) return String(to.year)
          if (name === monthColumn) return String(to.month)
          return source[name] ?? null
        })
        await run(
          database,
          `INSERT INTO ${table} (${writable.map(quoteIdentifier).join(', ')}, "md_created_at", "md_updated_at")
           VALUES (${writable.map(() => '?').join(', ')}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          values
        )
      }
      if (rows.length) {
        // 记录新月份的行，滚动错了可整批回滚
        const created = await all<Row>(
          database,
          `SELECT * FROM ${table}
            WHERE ${quoteIdentifier(yearColumn)} = ? AND ${quoteIdentifier(monthColumn)} = ?`,
          [String(to.year), String(to.month)]
        )
        await logRecordSnapshots(database, {
          batchId,
          tableName: worksheetName,
          worksheetName,
          action: 'insert',
          rows: created
        })
      }
      perWorksheet.push({ worksheetName, copied: rows.length })
      totalCopied += rows.length
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { from, to, perWorksheet, totalCopied }
}

// ---------------------------------------------------------------- 月结验收比对

export type SalaryReconcileReport = ReconcileResult & {
  period: CutoverPeriod
  summary: string
  localRows: number
  integratedRows: number
}

/** 读取三张表某月数据，转成比对用的行。 */
export async function loadLocalReconcileRows(period: CutoverPeriod): Promise<ReconcileRow[]> {
  const database = await getDatabase()
  const output: ReconcileRow[] = []
  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    const columns = getWorksheetLocalColumns(worksheet)
    const columnNames = columns.map((column) => column.columnName)
    const yearColumn = pickColumn(columnNames, yearFieldNames)
    const monthColumn = pickColumn(columnNames, monthFieldNames)
    const idCardColumn = pickColumn(columnNames, idCardFieldNames)
    const nameColumn = pickColumn(columnNames, nameFieldNames)
    if (!yearColumn || !monthColumn || !idCardColumn) continue

    const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
    for (const row of rows) {
      if (!samePeriodValue(row[yearColumn], period.year)) continue
      if (!samePeriodValue(row[monthColumn], period.month)) continue
      const values: Record<string, unknown> = {}
      for (const column of columns) {
        if (column.columnName === 'id') continue
        values[column.field.name] = row[column.columnName]
      }
      output.push({
        idCard: text(row[idCardColumn]),
        name: text(nameColumn ? row[nameColumn] : ''),
        values
      })
    }
  }
  return output
}

/**
 * 月结验收：把一体化导出的当月工资文件与本地三张表比对。
 * 只出报告，不写任何业务表 —— 这正是「导出降级为比对」的落点。
 */
export async function reconcileMonthFromWorkbook(
  period: CutoverPeriod,
  filePath: string
): Promise<SalaryReconcileReport> {
  const cutover = await readCutover()
  assertLocalMaster(period, cutover)

  const localRows = await loadLocalReconcileRows(period)
  if (localRows.length === 0) {
    throw new Error(`三张工资表中没有 ${period.year}年${period.month}月 的数据，无法比对。`)
  }

  const integratedRows: ReconcileRow[] = []
  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    let rows: Array<Record<string, unknown>>
    try {
      rows = await readWorkbookRows(filePath, worksheet, { allowUnknownHeaders: true })
    } catch {
      continue
    }
    const columnNames = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
    const idCardColumn = pickColumn(columnNames, idCardFieldNames)
    const nameColumn = pickColumn(columnNames, nameFieldNames)
    if (!idCardColumn) continue
    for (const row of rows) {
      const idCard = text(row[idCardColumn])
      if (!idCard) continue
      integratedRows.push({
        idCard,
        name: text(nameColumn ? row[nameColumn] : ''),
        values: { ...row }
      })
    }
    if (integratedRows.length) break
  }

  if (integratedRows.length === 0) {
    throw new Error('导出文件中没有读到可比对的工资明细，请确认选择的是一体化当月工资导出文件。')
  }

  const result = reconcileSalaryRows(localRows, integratedRows)
  return {
    ...result,
    period,
    summary: summarizeReconcile(result),
    localRows: localRows.length,
    integratedRows: integratedRows.length
  }
}

// ---------------------------------------------------------------- 工作流入口

export async function runRollForwardWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    const input = payload?.localSnapshot
    if (!input?.year || !input?.month) {
      throw new Error('请先选择要滚动的起始月份（把该月复制为下一个月）')
    }
    const result = await rollForwardSalaryMonth({ year: input.year, month: input.month })
    const detail = result.perWorksheet
      .filter((item) => item.copied > 0)
      .map((item) => `${item.worksheetName} ${item.copied} 行`)
      .join('、')
    return okRule('月份滚动', result.totalCopied, [
      `已把 ${result.from.year}年${result.from.month}月 复制为 ${result.to.year}年${result.to.month}月`,
      detail ? `明细：${detail}` : '明细：无'
    ])
  } catch (error) {
    return failRule('月份滚动', error)
  }
}
