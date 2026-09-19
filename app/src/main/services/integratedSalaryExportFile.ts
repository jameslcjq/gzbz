/**
 * 本地主本改造 · 阶段 4：把本地三张表的当月数据导出为一体化可导入的工资文件。
 *
 * 本模块【只做数据源适配】，文件生成一律复用既有的 writeSalaryImportWorkbook —— 那份实现
 * 由原 VBS 脚本逐条移植，已经处理好一体化导入的全部格式细节：
 *   - sheet 名取工资类别编码（如 002）
 *   - 附带 单位 / 工资类别 / 工资批次 / 备注一二三 六张下拉参照表
 *   - 输出 .xls，列头优先取 importSource
 *   - A-F、I-J、K-L 单位与批次列沿用库中真实模板行
 *   - 其他一有金额时自动在备注一写「乡镇补贴」
 * 上述细节已被真实样例 `工资-019036-事业-20260720160657.xls` 印证。
 *
 * 因此这里绝不另写一套导出逻辑：只把「三张表的某个月」整理成 SalarySummary 形状。
 * 月度报账与年度调资的既有调用方完全不受影响。
 */

import { all, getDatabase } from '../db/connection'
import { getWorksheetLocalColumns } from '../db/schema'
import { getDataOutputPath, getUniqueDataOutputPath } from '../config/paths'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { readUnitSettings } from './unitSettings'
import { writeSalaryImportWorkbook } from './monthly-payroll/salaryImportWorkbook'
import type { PayrollPerson, SalarySummary } from './monthly-payroll/monthlyPayrollTypes'
import type { SalaryPeriod } from '../../shared/salaryPeriod'
import { resolveCurrentSalaryPeriod } from './localSalaryCycle'
import { mkdirSync, rmSync } from 'node:fs'

type Row = Record<string, unknown>

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function samePeriodValue(value: unknown, expected: number): boolean {
  const parsed = Number(text(value))
  return Number.isFinite(parsed) && parsed === expected
}

export type IntegratedExportResult = {
  period: SalaryPeriod
  filePath: string
  /** 实际写入的人数（由 writeSalaryImportWorkbook 返回） */
  rowCount: number
  /** 缺姓名或证件号码、一体化导入时可能被拒的行 */
  invalidRows: number
  warnings: string[]
}

/**
 * 把「在职工资」表在指定月份的行整理成 SalarySummary。
 * 只填 activePeople —— writeSalaryImportWorkbook 仅使用该字段。
 */
async function loadActiveSalarySummary(period: SalaryPeriod): Promise<{
  summary: SalarySummary
  invalidRows: number
}> {
  const database = await getDatabase()
  const worksheet = getWorksheetByName('在职工资')
  const columns = getWorksheetLocalColumns(worksheet)
  const columnNames = columns.map((column) => column.columnName)
  const pick = (candidates: string[]) => candidates.find((name) => columnNames.includes(name))

  const yearColumn = pick(['业务年度', '年度'])
  const monthColumn = pick(['月份'])
  const nameColumn = pick(['姓名', '姓名*'])
  const idColumn = pick(['证件号码', '证件号码*', '身份证号', '身份证号码'])
  if (!yearColumn || !monthColumn || !nameColumn || !idColumn) {
    throw new Error('在职工资缺少业务年度/月份/姓名/证件号码列，无法生成回传文件')
  }
  const sequenceColumn = pick(['部门内序号', '序号'])

  const rows = (await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)).filter(
    (row) => samePeriodValue(row[yearColumn], period.year) && samePeriodValue(row[monthColumn], period.month)
  )
  if (!rows.length) {
    throw new Error(`在职工资中没有 ${period.year}年${period.month}月 的数据，无法生成回传文件。`)
  }

  let invalidRows = 0
  const activePeople: PayrollPerson[] = rows.map((row, index) => {
    const name = text(row[nameColumn])
    const idCard = text(row[idColumn])
    if (!name || !idCard) invalidRows += 1
    // values 以「字段名」为键：writeSalaryImportWorkbook 按字段名取岗位工资等金额
    const values: Record<string, number | string> = {}
    for (const column of columns) {
      if (column.columnName === 'id') continue
      const raw = row[column.columnName]
      values[column.field.name] = (raw === null || raw === undefined ? '' : raw) as number | string
    }
    if (sequenceColumn) values['序号'] = text(row[sequenceColumn])
    return {
      idCard,
      name,
      account: '',
      rowNumber: index + 1,
      values
    }
  })

  return {
    summary: { active: {}, survivor: {}, activePeople, survivorPeople: [] },
    invalidRows
  }
}

/** 生成一体化回传文件（格式细节全部由 writeSalaryImportWorkbook 负责）。 */
export async function exportIntegratedSalaryFile(period: SalaryPeriod): Promise<IntegratedExportResult> {
  const unit = await readUnitSettings()
  const current = await resolveCurrentSalaryPeriod()
  if (current.year !== period.year || current.month !== period.month) {
    throw new Error(
      `只能为三张工资表当前所在的 ${current.year}年${current.month}月 生成回传文件。`
    )
  }

  const { summary, invalidRows } = await loadActiveSalarySummary(period)
  const warnings: string[] = []
  if (invalidRows) {
    warnings.push(`有 ${invalidRows} 行缺姓名或证件号码，一体化导入时可能被拒，请先补全`)
  }

  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const stamp = `${period.year}${String(period.month).padStart(2, '0')}`
  // 沿用既有实现的 .xls 输出格式；重复生成同一期间时保留旧文件并自动加序号。
  const filePath = getUniqueDataOutputPath(
    `回传一体化_工资-${text(unit.unitImportCode) || '单位'}-${stamp}.xls`
  )
  const rowCount = await writeSalaryImportWorkbook(filePath, summary)
  if (!rowCount) {
    // 写入是先落盘再数行数的。一行都没有时必须把这个空壳删掉：否则「数据输出」里
    // 躺着一个 0 行的回传文件，而用户收到的提示是"未生成"——下次很容易被当成好的那份发出去。
    rmSync(filePath, { force: true })
    throw new Error('没有可写入的人员，回传文件未生成。')
  }

  return { period, filePath, rowCount, invalidRows, warnings }
}
