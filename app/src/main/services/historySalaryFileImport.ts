import { dialog } from 'electron'
import { getWorksheetLocalColumns } from '../db/schema'
import type {
  HistorySalaryFieldConfig,
  HistorySalaryPeriod,
  HistorySalarySyncResult
} from '../../shared/historySalary'
import type { HistorySalarySnapshotRecord } from './historySalarySnapshot'
import { readWorkbookRows } from './excelWorkbookRows'
import { inferWorksheet } from './worksheetInference'
import { getWorksheetByName } from './worksheetTable'
import {
  assertHistoryPeriodsWritable,
  historyUnitKey,
  listHistorySalaryPeriods,
  savePeriod
} from './historySalary'
import { readUnitSettings } from './unitSettings'

const supportedWorksheetNames = new Set(['在职工资', '退休工资', '其他工资'])
const yearFieldNames = ['业务年度', '年度']
const monthFieldNames = ['月份']
const nameFieldNames = ['姓名', '姓名*']
const idCardFieldNames = ['证件号码', '证件号码*', '身份证号', '身份证号码']
const categoryFieldNames = ['工资类别名称', '工资类别']
const unitCodeFieldNames = ['单位编码', '单位代码', '单位编码*', '单位代码*']
const unitNameFieldNames = ['单位名称', '单位名称*']
const batchCodeFieldNames = ['工资批次编码']
const batchNameFieldNames = ['工资批次名称']

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function pick(record: Record<string, unknown>, candidates: string[]): unknown {
  for (const candidate of candidates) {
    if (record[candidate] !== undefined && record[candidate] !== null) return record[candidate]
  }
  return undefined
}

function rowPeriod(row: Record<string, unknown>): HistorySalaryPeriod | undefined {
  const year = Number(text(pick(row, yearFieldNames)))
  const month = Number(text(pick(row, monthFieldNames)))
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return undefined
  return { year, month }
}

export async function importHistorySalaryFiles(): Promise<HistorySalarySyncResult> {
  const selected = await dialog.showOpenDialog({
    title: '选择一体化导出的历史工资文件',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Excel 文件', extensions: ['xlsx', 'xls', 'xlsm'] }]
  })
  if (selected.canceled || selected.filePaths.length === 0) {
    throw new Error('未选择历史工资文件')
  }

  const unit = await readUnitSettings()
  const unitKey = historyUnitKey(unit.unitImportCode, unit.unitFullName)
  const existing = await listHistorySalaryPeriods()
  const grouped = new Map<
    string,
    { period: HistorySalaryPeriod; records: HistorySalarySnapshotRecord[]; configs: HistorySalaryFieldConfig[] }
  >()
  const warnings: string[] = []
  let invalidRows = 0

  for (const filePath of selected.filePaths) {
    const inferred = (await inferWorksheet(filePath))
    if (!inferred.worksheet || !supportedWorksheetNames.has(inferred.worksheet.name)) {
      warnings.push(`${filePath}：未识别为在职工资、退休工资或其他工资，已跳过`)
      continue
    }
    const worksheet = getWorksheetByName(inferred.worksheet.name)
    const columns = getWorksheetLocalColumns(worksheet)
    const rows = await readWorkbookRows(filePath, worksheet, { allowUnknownHeaders: true })
    const config: HistorySalaryFieldConfig = {
      salaryTypeId: `file-${worksheet.name}`,
      salaryCategory: worksheet.name,
      columns: columns
        .filter((column) => column.columnName !== 'id')
        .map((column, index) => ({
          code: column.columnName,
          name: column.field.name,
          order: index,
          raw: {}
        }))
    }

    for (const row of rows) {
      const period = rowPeriod(row)
      if (!period) {
        invalidRows += 1
        continue
      }
      const key = `${period.year}-${period.month}`
      const target = grouped.get(key) ?? { period, records: [], configs: [] }
      if (!target.configs.some((item) => item.salaryTypeId === config.salaryTypeId)) {
        target.configs.push(config)
      }
      const values: Record<string, unknown> = {}
      const rawValues: Record<string, unknown> = {}
      for (const column of columns) {
        if (column.columnName === 'id') continue
        const value = row[column.columnName] ?? row[column.field.name] ?? ''
        values[column.field.name] = value
        rawValues[column.columnName] = value
      }
      const name = text(pick(row, nameFieldNames))
      const idCard = text(pick(row, idCardFieldNames)).replace(/\s+/g, '').toUpperCase()
      if (!name || !idCard) invalidRows += 1
      target.records.push({
        year: period.year,
        month: period.month,
        salaryTypeId: config.salaryTypeId,
        salaryCategory: text(pick(row, categoryFieldNames)) || worksheet.name,
        batchId: text(pick(row, batchCodeFieldNames)),
        batchName: text(pick(row, batchNameFieldNames)),
        unitCode: text(pick(row, unitCodeFieldNames)) || unit.unitImportCode,
        unitName: text(pick(row, unitNameFieldNames)) || unit.unitFullName,
        name,
        idCard,
        values,
        rawValues
      })
      grouped.set(key, target)
    }
  }

  const syncedPeriods: HistorySalaryPeriod[] = []
  let syncedRows = 0
  const targets = Array.from(grouped.values()).filter((target) => target.records.length > 0)
  await assertHistoryPeriodsWritable(
    unitKey,
    targets.map((target) => target.period),
    'integrated'
  )
  for (const target of targets) {
    await savePeriod(unitKey, target.period, target.records, target.configs, 'integrated', false, {
      replaceSalaryTypeIds: target.configs.map((config) => config.salaryTypeId)
    })
    syncedPeriods.push(target.period)
    syncedRows += target.records.length
  }
  if (syncedPeriods.length === 0) {
    throw new Error(warnings[0] || '所选文件中没有可导入的历史工资明细')
  }
  return {
    availablePeriods: grouped.size,
    existingPeriods: existing.length,
    syncedPeriods,
    syncedRows,
    invalidRows,
    warnings
  }
}
