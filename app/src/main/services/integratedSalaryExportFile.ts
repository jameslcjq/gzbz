/**
 * 本地主本改造 · 阶段 4：把本地三张表的当月数据导出为一体化可导入的工资文件。
 *
 * 0.3 已确认一体化同时支持工资的导入与导出，故回传以「文件导入」为主路径，
 * 比逐人网页自动化可靠得多（门户改版不影响文件格式）。
 *
 * ⚠️ 列模板尚未从一体化取回样例，当前按「本地三张表列名原样导出」，
 * 与一体化导出文件的列结构一致（这三张表本就是从一体化导出建的）。
 * 待取回真实导入模板后，只需替换 buildExportColumns 的列名映射即可。
 */

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { all, getDatabase } from '../db/connection'
import { getWorksheetLocalColumns } from '../db/schema'
import { getOutputPath } from '../config/paths'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { readUnitSettings } from './unitSettings'
import { isLocalMasterPeriod, parseCutoverPeriod, type CutoverPeriod } from '../../shared/localMasterCutover'
import { failRule, okRule } from './ruleResult'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'

type Row = Record<string, unknown>

const salaryWorksheetNames = ['在职工资', '退休工资', '其他工资'] as const

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function samePeriodValue(value: unknown, expected: number): boolean {
  const parsed = Number(text(value))
  return Number.isFinite(parsed) && parsed === expected
}

export type IntegratedExportSheetResult = {
  worksheetName: string
  rowCount: number
  /** 未通过基本校验、需人工处理的行（缺姓名或证件号码） */
  invalidRows: number
}

export type IntegratedExportResult = {
  period: CutoverPeriod
  filePath: string
  sheets: IntegratedExportSheetResult[]
  totalRows: number
  warnings: string[]
}

/**
 * 生成一体化导入文件。每张工资表一个 sheet，列名取本地列名。
 * 同时产出「完成清单」所需的行级校验结果，缺关键字段的行会被计入 invalidRows。
 */
export async function exportIntegratedSalaryFile(period: CutoverPeriod): Promise<IntegratedExportResult> {
  const unit = await readUnitSettings()
  const cutover = parseCutoverPeriod(unit.localMasterCutoverPeriod)
  if (!isLocalMasterPeriod(period, cutover)) {
    throw new Error(
      '仅本地主本模式下的期间可以生成回传文件。请先设置切换月，或改用一体化原有流程。'
    )
  }

  const database = await getDatabase()
  const workbook = XLSX.utils.book_new()
  const sheets: IntegratedExportSheetResult[] = []
  const warnings: string[] = []
  let totalRows = 0

  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    const columns = getWorksheetLocalColumns(worksheet).filter((column) => column.columnName !== 'id')
    const columnNames = columns.map((column) => column.columnName)
    const yearColumn = columnNames.find((name) => name === '业务年度' || name === '年度')
    const monthColumn = columnNames.find((name) => name === '月份')
    if (!yearColumn || !monthColumn) {
      warnings.push(`${worksheetName} 缺少业务年度/月份列，未纳入回传文件`)
      continue
    }
    const nameColumn = columnNames.find((name) => name === '姓名' || name === '姓名*')
    const idColumn = columnNames.find((name) =>
      ['证件号码', '证件号码*', '身份证号', '身份证号码'].includes(name)
    )

    const rows = (await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)).filter(
      (row) => samePeriodValue(row[yearColumn], period.year) && samePeriodValue(row[monthColumn], period.month)
    )
    if (!rows.length) {
      sheets.push({ worksheetName, rowCount: 0, invalidRows: 0 })
      continue
    }

    let invalidRows = 0
    const aoa: unknown[][] = [columns.map((column) => column.field.name)]
    for (const row of rows) {
      if (nameColumn && idColumn && (!text(row[nameColumn]) || !text(row[idColumn]))) invalidRows += 1
      aoa.push(columns.map((column) => row[column.columnName] ?? ''))
    }
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), worksheetName)
    sheets.push({ worksheetName, rowCount: rows.length, invalidRows })
    totalRows += rows.length
    if (invalidRows) {
      warnings.push(`${worksheetName} 有 ${invalidRows} 行缺姓名或证件号码，一体化导入时可能被拒，请先补全`)
    }
  }

  if (!totalRows) {
    throw new Error(`三张工资表中没有 ${period.year}年${period.month}月 的数据，无法生成回传文件。`)
  }

  const outputDir = getOutputPath('回传一体化')
  mkdirSync(outputDir, { recursive: true })
  const stamp = `${period.year}${String(period.month).padStart(2, '0')}`
  const filePath = join(outputDir, `一体化工资回传-${text(unit.unitImportCode) || '单位'}-${stamp}.xlsx`)
  XLSX.writeFile(workbook, filePath)

  return { period, filePath, sheets, totalRows, warnings }
}

/** 工作流入口：工资报账模块「生成一体化回传文件」。 */
export async function runIntegratedExportWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    const input = payload?.localSnapshot
    if (!input?.year || !input?.month) {
      throw new Error('请先选择要回传的月份')
    }
    const result = await exportIntegratedSalaryFile({ year: input.year, month: input.month })
    const detail = result.sheets
      .filter((sheet) => sheet.rowCount > 0)
      .map((sheet) => `${sheet.worksheetName} ${sheet.rowCount} 行`)
      .join('、')
    return okRule(
      '生成一体化回传文件',
      result.totalRows,
      [
        `已生成：${result.filePath}`,
        `明细：${detail}`,
        '导入一体化后请用「月结验收比对」核对，一致方可封存'
      ],
      result.warnings
    )
  } catch (error) {
    return failRule('生成一体化回传文件', error)
  }
}
