/**
 * 受控字段规整的 DB 胶水：加载岗位工资对照表的预算口径查询表 + 整表扫描三张预算表。
 * 纯规整逻辑见 controlledFieldNormalize（无 DB，可单测）。
 */

import { all, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { getWorksheetByName } from './worksheetTable'
import {
  BUDGET_CONTROLLED_COLUMNS,
  buildJobBudgetLookup,
  normalizeBudgetRowControlledFields,
  type JobBudgetLookup
} from './controlledFieldNormalize'

const BUDGET_WORKSHEETS = ['预算在职', '预算退休', '预算其他']

function safeWorksheet(name: string): ReturnType<typeof getWorksheetByName> | undefined {
  try {
    return getWorksheetByName(name)
  } catch {
    return undefined
  }
}

export async function loadJobBudgetLookup(
  database: Awaited<ReturnType<typeof getDatabase>>
): Promise<JobBudgetLookup> {
  const worksheet = safeWorksheet('岗位工资对照')
  if (!worksheet) return new Map()
  try {
    const rows = await all<Record<string, unknown>>(
      database,
      `SELECT * FROM ${quoteIdentifier(worksheet.name)}`
    )
    return buildJobBudgetLookup(rows)
  } catch {
    return new Map()
  }
}

/**
 * 更新预算收尾：整表扫描三张预算表，把受控字段（民族/学历/薪级/岗位）统一成预算口径，
 * 继承来的旧值也一起收口，消除「有的汉、有的汉族」这类混写。幂等，认不出保留原值，绝不回写人事。
 */
export async function sweepBudgetTablesControlledFields(
  database: Awaited<ReturnType<typeof getDatabase>>
): Promise<{ rows: number; fields: number }> {
  const jobLookup = await loadJobBudgetLookup(database)
  let rows = 0
  let fields = 0
  for (const name of BUDGET_WORKSHEETS) {
    const worksheet = safeWorksheet(name)
    if (!worksheet) continue
    const columnNames = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
    const controlled = BUDGET_CONTROLLED_COLUMNS.filter((column) => columnNames.has(column))
    if (controlled.length === 0) continue

    const table = quoteIdentifier(worksheet.name)
    const selectCols = ['id', ...controlled].map(quoteIdentifier).join(', ')
    const dbRows = await all<Record<string, unknown>>(database, `SELECT ${selectCols} FROM ${table}`)
    for (const dbRow of dbRows) {
      const working: Record<string, unknown> = {}
      for (const column of controlled) working[column] = dbRow[column]
      const changedCount = normalizeBudgetRowControlledFields(working, jobLookup)
      if (changedCount === 0) continue
      const changedColumns = controlled.filter((column) => working[column] !== dbRow[column])
      const assignments = changedColumns.map((column) => `${quoteIdentifier(column)} = ?`).join(', ')
      const params = [
        ...changedColumns.map((column) => working[column]),
        new Date().toISOString(),
        dbRow.id
      ]
      await run(
        database,
        `UPDATE ${table} SET ${assignments}, "md_updated_at" = ? WHERE "id" = ?`,
        params
      )
      rows += 1
      fields += changedColumns.length
    }
  }
  return { rows, fields }
}
