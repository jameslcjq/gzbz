import { dialog } from 'electron'
import { all, getDatabase } from '../db/connection'
import { getWorksheetLocalColumns } from '../db/schema'
import { writeAoaWorkbook } from './excelIo'
import { getWorksheetById, tableNameOf } from './worksheetTable'
import { getViewCondition } from './worksheetRecords'
import { isBudgetWorksheetName } from '../../shared/budgetImportPolicy'

export async function exportWorksheetToExcel(
  worksheetId: string,
  view = ''
): Promise<{ filePath: string; rowCount: number } | null> {
  const worksheet = getWorksheetById(worksheetId)
  const localColumns = getWorksheetLocalColumns(worksheet)
  const columns = worksheet.fields
    .map((field, index) => ({
      field,
      column: localColumns[index],
      displayOrder: field.displayOrder ?? index
    }))
    .filter((item) => !item.field.hidden)
    .sort((left, right) => left.displayOrder - right.displayOrder)
    .map((item) => item.column)
    .filter((column): column is NonNullable<typeof column> => Boolean(column))
  const dialogResult = await dialog.showSaveDialog({
    title: `导出${worksheet.name}`,
    defaultPath: `${worksheet.name}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }]
  })
  if (dialogResult.canceled || !dialogResult.filePath) return null

  const database = await getDatabase()
  const viewCondition = getViewCondition(worksheet, view.trim())
  const whereClause = viewCondition ? ` WHERE ${viewCondition}` : ''
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM ${tableNameOf(worksheet)}${whereClause} ORDER BY "id" ASC`
  )
  writeAoaWorkbook(
    dialogResult.filePath,
    worksheet.name,
    [
      columns.map(({ field }) => isBudgetWorksheetName(worksheet.name) &&
        worksheet.fields.filter((candidate) => candidate.name === field.name).length > 1
        ? field.importSource ?? field.name
        : field.name),
      ...rows.map((row) => columns.map((column) => row[column.columnName] ?? ''))
    ]
  )

  return { filePath: dialogResult.filePath, rowCount: rows.length }
}
