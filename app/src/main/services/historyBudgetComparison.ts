import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import * as XLSX from 'xlsx'
import { all, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { budgetExportFolder, outputRoot, portalDownloadStagingFolder } from '../config/paths'
import { assertInsideBusinessRoots } from '../config/paths'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { classifyPortalDownloadWorkbook } from './portalDownloadClassifier'
import { inspectFiscalPersonnelSalarySlip, readFiscalPersonnelSalarySlip } from './fiscalPersonnelSalarySlip'
import { listHistorySalaryPeriods, listHistorySalaryRecords } from './historySalary'
import type {
  HistoryBudgetCompareApplyInput,
  HistoryBudgetCompareApplyResult,
  HistoryBudgetCompareField,
  HistoryBudgetComparePreviewInput,
  HistoryBudgetComparePreview,
  HistoryBudgetCompareRow,
  HistoryBudgetPeriod,
  HistoryBudgetSourceFile,
  HistoryBudgetReturnWorkbookResult,
  HistoryBudgetUpdateResult
} from '../../shared/historyBudgetComparison'
import {
  defaultHistoryBudgetPeriod,
  formatHistoryBudgetPeriod
} from '../../shared/historyBudgetComparison'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'

type BudgetWorksheetName = '预算在职' | '预算退休' | '预算其他'
type Row = Record<string, unknown>
type HistorySourceKind = 'integrated-history' | 'fiscal-active' | 'fiscal-other' | 'fiscal-retired-housing' | 'pension-detail'

type HistoryRow = {
  idCard: string
  name: string
  unitCode: string
  unitName: string
  salaryCategory: string
  period: { year: number; month: number }
  values: Record<string, number>
  targetWorksheet: BudgetWorksheetName
  sourceKinds: HistorySourceKind[]
}

const budgetWorksheets: BudgetWorksheetName[] = ['预算在职', '预算退休', '预算其他']
const budgetSourceSheetMap: Record<string, BudgetWorksheetName> = {
  '事业在职在编人员信息情况表': '预算在职',
  '事业退休人员信息情况表': '预算退休',
  '其他人员表': '预算其他'
}

const requiredHistoryHeaders = [
  '单位编码',
  '单位名称',
  '工资类别名称',
  '业务年度',
  '月份',
  '姓名',
  '证件号码'
]

const knownHistoryAmountFields = [
  '岗位工资', '薪级工资', '岗位津贴', '生活补贴', '教（工）龄补贴', '教龄津贴', '交通费',
  '基础绩效奖', '绩效工资', '住房补贴', '补发工资', '其他一', '应发工资小计', '应发工资', '实发合计', '实发工资合计'
]

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function normalize(value: unknown): string {
  return text(value).replace(/\s+/g, '')
}

function normalizeIdCard(value: unknown): string {
  return text(value).replace(/\s+/g, '').toUpperCase()
}

function normalizeName(value: unknown): string {
  return normalize(value).replace(/[（(].*?[）)]/g, '')
}

function amount(value: unknown): number {
  const normalized = String(value ?? '').replace(/,/g, '').trim()
  const result = Number(normalized)
  return Number.isFinite(result) ? Math.round(result * 100) / 100 : 0
}

function sameAmount(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.005
}

function targetWorksheetForSalaryCategory(category: string): BudgetWorksheetName {
  if (/其他|遗属|遗补/.test(category)) return '预算其他'
  if (/退休|离休/.test(category)) return '预算退休'
  return '预算在职'
}

function findHistoryHeader(rows: unknown[][]): { rowIndex: number; indexes: Map<string, number> } | undefined {
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 20); rowIndex += 1) {
    const headers = (rows[rowIndex] ?? []).map(normalize)
    if (!requiredHistoryHeaders.every((name) => headers.includes(name))) continue
    if (!['岗位工资', '薪级工资', '应发工资', '实发合计', '实发工资合计'].some((name) => headers.includes(name))) continue
    return { rowIndex, indexes: new Map(headers.map((name, index) => [name, index])) }
  }
  return undefined
}

function valueAt(row: unknown[], indexes: Map<string, number>, header: string): unknown {
  const index = indexes.get(header)
  return index === undefined ? undefined : row[index]
}

function readIntegratedHistoryRows(filePath: string, selectedPeriod: { year: number; month: number }): HistoryRow[] {
  assertInsideBusinessRoots(filePath, '历史工资文件')
  const workbook = XLSX.read(readFileSync(filePath), { cellDates: false, type: 'buffer' })
  const rows: HistoryRow[] = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
    const header = findHistoryHeader(aoa)
    if (!header) continue
    for (const sourceRow of aoa.slice(header.rowIndex + 1)) {
      const idCard = normalizeIdCard(valueAt(sourceRow, header.indexes, '证件号码'))
      const name = text(valueAt(sourceRow, header.indexes, '姓名'))
      const year = amount(valueAt(sourceRow, header.indexes, '业务年度'))
      const month = amount(valueAt(sourceRow, header.indexes, '月份'))
      if (!idCard || !name || year !== selectedPeriod.year || month !== selectedPeriod.month) continue
      const values = Object.fromEntries(
        knownHistoryAmountFields.map((field) => [field, amount(valueAt(sourceRow, header.indexes, field))])
      )
      if (!values['应发工资']) {
        values['应发工资'] =
          values['应发工资小计'] || values['实发合计'] || values['实发工资合计']
      }
      rows.push({
        idCard,
        name,
        unitCode: text(valueAt(sourceRow, header.indexes, '单位编码')),
        unitName: text(valueAt(sourceRow, header.indexes, '单位名称')),
        salaryCategory: text(valueAt(sourceRow, header.indexes, '工资类别名称')),
        period: selectedPeriod,
        values,
        targetWorksheet: targetWorksheetForSalaryCategory(text(valueAt(sourceRow, header.indexes, '工资类别名称'))),
        sourceKinds: ['integrated-history']
      })
    }
  }
  return rows
}

function isDependentSubsidy(value: number): boolean {
  if (value <= 0) return false
  return [1050, 1550].some((baseAmount) => Math.abs(value / baseAmount - Math.round(value / baseAmount)) < 0.005)
}

// 工资条是在职/退休/其他三类人员拼在一张表里，按人员类型互斥归一到某一张预算表：
//  1) 身份证在“人员明细导出”里 → 退休人员 → 预算退休（提租补贴取住房补贴；退休费另由养老金明细补）
//  2) 否则“其他一”是 1050/1550 的倍数 → 其他人员 → 预算其他（遗属生活补助取其他一）
//  3) 其余 → 在职人员 → 预算在职（整套工资明细）
function readFiscalSalarySlipRows(
  filePath: string,
  period: { year: number; month: number },
  retireeIds: Set<string>
): HistoryRow[] {
  assertInsideBusinessRoots(filePath, '财政供养人员工资条')
  return readFiscalPersonnelSalarySlip(filePath, period.month).map((row) => {
    const idCard = normalizeIdCard(row.idCard)
    const common = { idCard, name: row.name, unitCode: '', unitName: '', period }
    if (retireeIds.has(idCard)) {
      return {
        ...common,
        salaryCategory: '退休提租补贴',
        targetWorksheet: '预算退休' as BudgetWorksheetName,
        sourceKinds: ['fiscal-retired-housing'] as HistorySourceKind[],
        values: { 住房补贴: row.values['住房补贴'] ?? 0 }
      }
    }
    if (isDependentSubsidy(row.values['其他一'] ?? 0)) {
      return {
        ...common,
        salaryCategory: '遗属生活补助',
        targetWorksheet: '预算其他' as BudgetWorksheetName,
        sourceKinds: ['fiscal-other'] as HistorySourceKind[],
        values: { 其他一: row.values['其他一'] ?? 0 }
      }
    }
    return {
      ...common,
      salaryCategory: '财政供养工资条',
      targetWorksheet: '预算在职' as BudgetWorksheetName,
      sourceKinds: ['fiscal-active'] as HistorySourceKind[],
      values: row.values
    }
  })
}

async function readPensionDetailRows(period: { year: number; month: number }): Promise<HistoryRow[]> {
  const worksheet = getWorksheetByName('人员明细导出')
  const database = await getDatabase()
  const sourceRows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
  const grouped = new Map<string, HistoryRow>()
  for (const source of sourceRows) {
    if (normalizePeriod(firstValue(source, ['费款所属期', '费款所属期起'])) !== periodKey(period)) continue
    if (!/基本养老金/.test(text(firstValue(source, ['待遇类别'])))) continue
    const idCard = normalizeIdCard(firstValue(source, ['证件号码*', '证件号码', '身份证号']))
    const name = text(firstValue(source, ['姓名*', '姓名']))
    if (!idCard || !name) continue
    const existing = grouped.get(idCard)
    const pension = amount(firstValue(source, ['待遇标准']))
    if (existing) {
      existing.values['退休费'] = amount(existing.values['退休费']) + pension
      continue
    }
    grouped.set(idCard, {
      idCard,
      name,
      unitCode: '',
      unitName: '',
      salaryCategory: '基本养老金',
      period,
      values: { 退休费: pension },
      targetWorksheet: '预算退休',
      sourceKinds: ['pension-detail']
    })
  }
  return Array.from(grouped.values())
}

function firstValue(row: Row, keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null && text(row[key])) return row[key]
  }
  return undefined
}

function periodKey(period: { year: number; month: number }): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

function normalizePeriod(value: unknown): string {
  const normalized = text(value)
  const match = normalized.match(/(20\d{2})\D*(\d{1,2})/)
  if (!match) return ''
  return `${match[1]}-${match[2].padStart(2, '0')}`
}

function mergeHistoryRows(rows: HistoryRow[]): HistoryRow[] {
  const byBudgetSheetAndId = new Map<string, HistoryRow>()
  for (const row of rows) {
    const key = `${row.targetWorksheet}:${row.idCard}`
    const previous = byBudgetSheetAndId.get(key)
    if (!previous) {
      byBudgetSheetAndId.set(key, row)
      continue
    }
    for (const [field, value] of Object.entries(row.values)) {
      if (Math.abs(value) >= Math.abs(previous.values[field] ?? 0)) previous.values[field] = value
    }
    previous.sourceKinds = Array.from(new Set([...previous.sourceKinds, ...row.sourceKinds]))
    if (!previous.name && row.name) previous.name = row.name
    if (!previous.salaryCategory && row.salaryCategory) previous.salaryCategory = row.salaryCategory
  }
  return Array.from(byBudgetSheetAndId.values())
}

function mappedFields(worksheet: BudgetWorksheetName, history: HistoryRow): HistoryBudgetCompareField[] {
  const value = (name: string) => history.values[name] ?? 0
  const monthlyTotal =
    value('应发工资小计') || value('应发工资') || value('实发合计') || value('实发工资合计')
  if (history.sourceKinds.includes('fiscal-other')) {
    const dependentSubsidy = value('其他一')
    return [
      { key: '遗属生活补助', label: '遗属生活补助（工资条其他一）', budgetValue: 0, historyValue: dependentSubsidy },
      { key: '小计', label: '小计', budgetValue: 0, historyValue: dependentSubsidy },
      { key: '年合计（元）', label: '年合计（元）', budgetValue: 0, historyValue: dependentSubsidy * 12 }
    ]
  }
  if (worksheet === '预算退休' && !history.sourceKinds.includes('integrated-history')) {
    const result: HistoryBudgetCompareField[] = []
    if (history.sourceKinds.includes('pension-detail')) {
      result.push({ key: '退休费', label: '退休费（人员明细导出：基本养老金）', budgetValue: 0, historyValue: value('退休费') })
    }
    if (history.sourceKinds.includes('fiscal-retired-housing')) {
      result.push({ key: '提租补贴', label: '提租补贴（工资条住房补贴）', budgetValue: 0, historyValue: value('住房补贴') })
    }
    return result
  }
  if (worksheet === '预算在职') {
    return [
      { key: '岗位工资', label: '岗位工资', budgetValue: 0, historyValue: value('岗位工资') },
      { key: '薪级工资', label: '薪级工资', budgetValue: 0, historyValue: value('薪级工资') },
      { key: '基础性绩效工资', label: '基础性绩效工资（岗位津贴+生活补贴）', budgetValue: 0, historyValue: value('岗位津贴') + value('生活补贴') },
      { key: '教龄津贴', label: '教龄津贴', budgetValue: 0, historyValue: value('教（工）龄补贴') || value('教龄津贴') },
      { key: '交通费', label: '交通费', budgetValue: 0, historyValue: value('交通费') },
      { key: '基础绩效奖（教师奖励性补贴）', label: '基础绩效奖', budgetValue: 0, historyValue: value('基础绩效奖') },
      { key: '奖励性绩效工资', label: '奖励性绩效工资', budgetValue: 0, historyValue: value('绩效工资') },
      { key: '实际执行工资', label: '实际执行工资', budgetValue: 0, historyValue: monthlyTotal }
    ]
  }
  if (worksheet === '预算退休') {
    const payable = monthlyTotal
    return [
      { key: '提租补贴', label: '提租补贴', budgetValue: 0, historyValue: value('住房补贴') },
      { key: '其他补贴加基础绩效奖', label: '其他补贴加基础绩效奖', budgetValue: 0, historyValue: value('补发工资') + value('其他一') },
      { key: '月合计（元）', label: '月合计（元）', budgetValue: 0, historyValue: payable },
      { key: '小计', label: '小计', budgetValue: 0, historyValue: payable },
      { key: '国家规定工资津补贴', label: '国家规定工资津补贴', budgetValue: 0, historyValue: payable },
      { key: '实际执行工资', label: '实际执行工资', budgetValue: 0, historyValue: payable }
    ]
  }
  const payable = monthlyTotal
  return [
    { key: '遗属生活补助', label: '遗属生活补助', budgetValue: 0, historyValue: payable },
    { key: '小计', label: '小计', budgetValue: 0, historyValue: payable },
    { key: '国家规定工资津贴', label: '国家规定工资津贴', budgetValue: 0, historyValue: payable },
    { key: '实际执行工资', label: '实际执行工资', budgetValue: 0, historyValue: payable }
  ]
}

function idColumnFor(worksheet: BudgetWorksheetName): string {
  return worksheet === '预算其他' ? '证件号码' : '证件号码*'
}

function budgetName(row: Row): string {
  return text(firstValue(row, ['姓名*', '姓名']))
}

async function loadBudgetRows(): Promise<Map<BudgetWorksheetName, Row[]>> {
  const database = await getDatabase()
  const output = new Map<BudgetWorksheetName, Row[]>()
  for (const worksheetName of budgetWorksheets) {
    const worksheet = getWorksheetByName(worksheetName)
    output.set(worksheetName, await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`))
  }
  return output
}

async function validateSources(input: HistoryBudgetComparePreviewInput): Promise<{ rows: HistoryRow[]; warnings: string[] }> {
  const { sourceFilePaths, period } = input
  if (!sourceFilePaths.length) throw new Error('请先从“下载待识别”中选择至少一份历史工资文件')
  const normalizedStaging = portalDownloadStagingFolder.toLowerCase()
  for (const filePath of sourceFilePaths) {
    const normalizedPath = filePath.toLowerCase()
    if (
      normalizedPath !== normalizedStaging &&
      !normalizedPath.startsWith(`${normalizedStaging}\\`) &&
      !normalizedPath.startsWith(`${normalizedStaging}/`)
    ) {
      throw new Error('历史工资核对只允许使用“下载待识别”目录中的文件')
    }
  }
  const warnings: string[] = []
  // 先读养老金明细：它既是退休费的来源，也是“谁是退休人员”的权威判定依据
  // （只要在人员明细导出里就是退休人员），工资条据此把人归到预算退休。
  let pensionRows: HistoryRow[] = []
  try {
    pensionRows = await readPensionDetailRows(period)
    if (!pensionRows.length) {
      warnings.push(`人员明细导出中没有 ${periodKey(period)} 的“基本养老金”记录，退休费将保留预算原值`)
    }
  } catch (error) {
    warnings.push(`未能读取人员明细导出，退休费将保留预算原值：${error instanceof Error ? error.message : String(error)}`)
  }
  const retireeIds = new Set(pensionRows.map((row) => row.idCard))

  const sourceRows: HistoryRow[] = []
  for (const filePath of sourceFilePaths) {
    const integratedRows = readIntegratedHistoryRows(filePath, period)
    if (integratedRows.length) {
      sourceRows.push(...integratedRows)
      continue
    }
    const fiscalRows = readFiscalSalarySlipRows(filePath, period, retireeIds)
    if (fiscalRows.length) {
      sourceRows.push(...fiscalRows)
      continue
    }
    throw new Error(`${basename(filePath)} 中没有 ${periodKey(period)} 的财政供养工资数据`)
  }
  const rows = mergeHistoryRows(sourceRows)
  if (pensionRows.length) rows.push(...mergeHistoryRows(pensionRows))
  const units = new Set(rows.map((row) => `${row.unitCode}|${row.unitName}`).filter((value) => value !== '|'))
  if (units.size > 1) throw new Error(`历史工资文件单位不一致：${Array.from(units).join('、')}`)
  return { rows: mergeHistoryRows(rows), warnings }
}

/** 历史工资信息表是预算更新的主数据源；没有该月快照时才要求用户先同步。 */
async function validateLocalHistorySalary(period: HistoryBudgetPeriod): Promise<{ rows: HistoryRow[]; warnings: string[] }> {
  const stored = await listHistorySalaryRecords(period)
  if (!stored.length) {
    throw new Error(
      `历史工资信息表中没有 ${period.year}年${period.month}月 数据。请先进入“工资报账 → 历史工资信息表”同步缺少月份。`
    )
  }
  const warnings: string[] = []
  let pensionRows: HistoryRow[] = []
  try {
    pensionRows = await readPensionDetailRows(period)
    if (!pensionRows.length) {
      warnings.push(`人员明细导出中没有 ${periodKey(period)} 的“基本养老金”记录，退休费将保留预算原值`)
    }
  } catch (error) {
    warnings.push(`未能读取人员明细导出，退休费将保留预算原值：${error instanceof Error ? error.message : String(error)}`)
  }
  const historyRows: HistoryRow[] = stored.map((record) => {
    const values = Object.fromEntries(
      knownHistoryAmountFields.map((field) => [field, amount(record.values[field])])
    )
    if (!values['应发工资']) {
      values['应发工资'] = values['应发工资小计'] || values['实发合计'] || values['实发工资合计']
    }
    return {
      idCard: normalizeIdCard(record.idCard),
      name: record.name,
      unitCode: record.unitCode,
      unitName: record.unitName,
      salaryCategory: record.salaryCategory,
      period,
      values,
      targetWorksheet: targetWorksheetForSalaryCategory(record.salaryCategory),
      sourceKinds: ['integrated-history']
    }
  })
  if (pensionRows.length) historyRows.push(...mergeHistoryRows(pensionRows))
  const rows = mergeHistoryRows(historyRows)
  const units = new Set(rows.map((row) => `${row.unitCode}|${row.unitName}`).filter((value) => value !== '|'))
  if (units.size > 1) throw new Error(`历史工资信息表单位不一致：${Array.from(units).join('、')}`)
  return { rows, warnings }
}

/** 仅列出下载阶段已按内容确认为历史工资的文件；它们始终留在下载待识别中。 */
export async function listHistoryBudgetSourceFiles(): Promise<HistoryBudgetSourceFile[]> {
  if (!existsSync(portalDownloadStagingFolder)) return []
  const files: HistoryBudgetSourceFile[] = []
  for (const name of readdirSync(portalDownloadStagingFolder)) {
    if (!/\.(xls|xlsx|csv)$/i.test(name)) continue
    const filePath = join(portalDownloadStagingFolder, name)
    let isFile = false
    try {
      isFile = statSync(filePath).isFile()
    } catch {
      continue
    }
    if (!isFile) continue
    try {
      const classified = classifyPortalDownloadWorkbook(filePath)
      if (classified.kind === 'history-salary' && classified.period) {
        files.push({
          filePath,
          fileName: basename(filePath),
          sourceType: 'integrated-history',
          period: classified.period,
          reason: classified.reason
        })
        continue
      }
      const fiscal = inspectFiscalPersonnelSalarySlip(filePath)
      if (fiscal.isFiscalPersonnelSalarySlip) {
        files.push({
          filePath,
          fileName: basename(filePath),
          sourceType: 'fiscal-salary-slip',
          months: fiscal.months,
          reason: fiscal.reason
        })
      }
    } catch {
      // 待识别目录保留原文件；无法读取的文件不进入可核对清单。
    }
  }
  return files.sort((left, right) => {
    const leftPeriod = left.period ? left.period.year * 12 + left.period.month : Math.max(...(left.months ?? [0]))
    const rightPeriod = right.period ? right.period.year * 12 + right.period.month : Math.max(...(right.months ?? [0]))
    const periodDiff = rightPeriod - leftPeriod
    return periodDiff || right.fileName.localeCompare(left.fileName, 'zh-CN')
  })
}

/** 人员明细导出里实际存在“基本养老金”的费款所属期清单（YYYY-MM，倒序），供期间选择器候选。 */
export async function listHistoryBudgetPeriods(): Promise<string[]> {
  const worksheet = getWorksheetByName('人员明细导出')
  const database = await getDatabase()
  const sourceRows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
  const periods = new Set<string>()
  for (const source of sourceRows) {
    if (!/基本养老金/.test(text(firstValue(source, ['待遇类别'])))) continue
    const normalized = normalizePeriod(firstValue(source, ['费款所属期', '费款所属期起']))
    if (normalized) periods.add(normalized)
  }
  for (const period of await listHistorySalaryPeriods()) periods.add(periodKey(period))
  return Array.from(periods).sort((left, right) => right.localeCompare(left))
}

/**
 * 一键更新财政供养人员：读取已同步的“历史工资信息表”，
 * 比对后把身份证/唯一姓名匹配到且有差异的人全部更新（姓名匹配的在核对情况里标注），
 * 再按最近的预算原始导出表生成回传 Excel。
 */
export async function runHistoryBudgetUpdate(period: HistoryBudgetPeriod): Promise<HistoryBudgetUpdateResult> {
  const sourceFilePaths: string[] = []
  const preview = await previewHistoryBudgetComparison({ sourceFilePaths, period })
  const changedRows = preview.rows.filter((row) => row.status === 'changed' && row.budgetRecordId)
  const nameMatched = changedRows
    .filter((row) => row.matchMode === 'name')
    .map((row) => ({ budgetWorksheet: row.budgetWorksheet, name: row.name, idCard: row.idCard }))

  const base: HistoryBudgetUpdateResult = {
    period,
    sourceFileNames: ['历史工资信息表'],
    historyRows: preview.historyRows,
    matchedRows: preview.matchedRows,
    changedRows: changedRows.length,
    updatedRows: 0,
    updatedFields: 0,
    historyOnlyRows: preview.historyOnlyRows,
    budgetOnlyRows: preview.budgetOnlyRows,
    nameMatched,
    warnings: preview.warnings
  }
  if (!changedRows.length) return base

  const applied = await applyHistoryBudgetComparison({
    sourceFilePaths,
    period,
    selections: changedRows.map((row) => ({
      budgetWorksheet: row.budgetWorksheet,
      budgetRecordId: row.budgetRecordId as number,
      fieldKeys: row.fields.map((field) => field.key)
    }))
  })
  base.updatedRows = applied.updatedRows
  base.updatedFields = applied.updatedFields
  try {
    base.returnWorkbook = await generateHistoryBudgetReturnWorkbook(applied.changes)
  } catch (error) {
    base.returnWorkbookError = error instanceof Error ? error.message : String(error)
  }
  return base
}

/** 工作流入口：预算模块「更新财政供养人员」按钮。 */
export async function runHistoryBudgetUpdateWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  const period = payload?.historyBudget?.period ?? defaultHistoryBudgetPeriod()
  const result = await runHistoryBudgetUpdate(period)
  const messages = [
    `基准期间 ${formatHistoryBudgetPeriod(result.period)}：历史工资 ${result.historyRows} 人，匹配 ${result.matchedRows} 人，` +
      `差异 ${result.changedRows} 人，已更新 ${result.updatedRows} 人 ${result.updatedFields} 个字段。`
  ]
  if (result.nameMatched.length) {
    messages.push(
      `姓名兜底匹配并已更新（核对情况已标注）：${result.nameMatched.map((item) => `${item.budgetWorksheet} ${item.name}`).join('、')}`
    )
  }
  if (result.returnWorkbook) messages.push(`预算回传表已生成：${result.returnWorkbook.filePath}`)
  const warnings = [...result.warnings]
  if (result.returnWorkbookError) warnings.push(`回传表未生成：${result.returnWorkbookError}`)
  return {
    ok: true,
    affectedRows: result.updatedRows,
    messages,
    warnings,
    historyBudgetUpdate: result
  }
}

export async function previewHistoryBudgetComparison(input: HistoryBudgetComparePreviewInput): Promise<HistoryBudgetComparePreview> {
  const validated = input.sourceFilePaths.length
    ? await validateSources(input)
    : await validateLocalHistorySalary(input.period)
  const historyRows = validated.rows
  const budgetRowsByWorksheet = await loadBudgetRows()
  const period = input.period
  const unitName = historyRows.find((row) => row.unitName)?.unitName ?? ''
  const unitCode = historyRows.find((row) => row.unitCode)?.unitCode ?? ''
  const warnings: string[] = [...validated.warnings]
  const rows: HistoryBudgetCompareRow[] = []
  const matchedBudgetKeys = new Set<string>()

  for (const history of historyRows) {
    const budgetWorksheet = history.targetWorksheet
    const idColumn = idColumnFor(budgetWorksheet)
    const candidateRows = budgetRowsByWorksheet.get(budgetWorksheet) ?? []
    const idMatches = candidateRows.filter((row) => normalizeIdCard(row[idColumn]) === history.idCard)
    const nameMatches = candidateRows.filter((row) => normalizeName(budgetName(row)) === normalizeName(history.name))
    const budgetRow = idMatches.length === 1 ? idMatches[0] : nameMatches.length === 1 ? nameMatches[0] : undefined
    const matchMode = idMatches.length === 1 ? 'id-card' : nameMatches.length === 1 ? 'name' : undefined
    if (!budgetRow) {
      rows.push({
        key: `${budgetWorksheet}:${history.idCard}`,
        budgetWorksheet,
        name: history.name,
        idCard: history.idCard,
        salaryCategory: history.salaryCategory,
        status: 'history-only',
        fields: []
      })
      continue
    }

    matchedBudgetKeys.add(`${budgetWorksheet}:${Number(budgetRow.id)}`)
    const targetWorksheet = getWorksheetByName(budgetWorksheet)
    const availableColumns = new Set(getWorksheetLocalColumns(targetWorksheet).map((column) => column.columnName))
    const fields = mappedFields(budgetWorksheet, history)
      .filter((field) => availableColumns.has(field.key))
      .map((field) => ({
        ...field,
        budgetValue: amount(budgetRow[field.key])
      }))
    const changedFields = fields.filter((field) => !sameAmount(field.budgetValue, field.historyValue))
    rows.push({
      key: `${budgetWorksheet}:${history.idCard}`,
      budgetWorksheet,
      budgetRecordId: Number(budgetRow.id),
        name: history.name || budgetName(budgetRow),
      idCard: history.idCard,
      salaryCategory: history.salaryCategory,
      matchMode,
      status: changedFields.length ? 'changed' : 'matched',
      fields: changedFields
    })
  }

  for (const worksheetName of budgetWorksheets) {
    const idColumn = idColumnFor(worksheetName)
    for (const row of budgetRowsByWorksheet.get(worksheetName) ?? []) {
      const recordId = Number(row.id)
      const idCard = normalizeIdCard(row[idColumn])
      if (!idCard || matchedBudgetKeys.has(`${worksheetName}:${recordId}`)) continue
      rows.push({
        key: `${worksheetName}:${recordId}`,
        budgetWorksheet: worksheetName,
        budgetRecordId: recordId,
        name: budgetName(row),
        idCard,
        salaryCategory: '',
        status: 'budget-only',
        fields: []
      })
    }
  }

  const changedRows = rows.filter((row) => row.status === 'changed').length
  const historyOnlyRows = rows.filter((row) => row.status === 'history-only').length
  const budgetOnlyRows = rows.filter((row) => row.status === 'budget-only').length
  if (historyOnlyRows) warnings.push(`历史工资有 ${historyOnlyRows} 人在预算三表中未匹配到；本次不会自动新增人员`)
  if (budgetOnlyRows) warnings.push(`预算三表有 ${budgetOnlyRows} 人在历史工资中未匹配到；本次不会自动删除人员`)
  const nameMatchedRows = rows.filter((row) => row.matchMode === 'name').length
  if (nameMatchedRows) warnings.push(`有 ${nameMatchedRows} 人因身份证未匹配而按唯一姓名匹配，请确认人员信息后再更新`)
  if (!changedRows) warnings.push('已匹配人员的可回传字段没有金额差异')

  return {
    sourceFilePaths: input.sourceFilePaths,
    period,
    unitName,
    unitCode,
    historyRows: historyRows.length,
    budgetRows: Array.from(budgetRowsByWorksheet.values()).reduce((sum, records) => sum + records.length, 0),
    matchedRows: rows.filter((row) => row.status === 'matched' || row.status === 'changed').length,
    changedRows,
    historyOnlyRows,
    budgetOnlyRows,
    rows,
    warnings
  }
}

export async function applyHistoryBudgetComparison(
  input: HistoryBudgetCompareApplyInput
): Promise<HistoryBudgetCompareApplyResult> {
  const preview = await previewHistoryBudgetComparison({ sourceFilePaths: input.sourceFilePaths, period: input.period })
  const candidateByRecord = new Map(
    preview.rows
      .filter((row) => row.status === 'changed' && row.budgetRecordId)
      .map((row) => [`${row.budgetWorksheet}:${row.budgetRecordId}`, row] as const)
  )
  const selections = input.selections
    .map((selection) => ({ ...selection, row: candidateByRecord.get(`${selection.budgetWorksheet}:${selection.budgetRecordId}`) }))
    .filter((selection): selection is typeof selection & { row: HistoryBudgetCompareRow } => Boolean(selection.row && selection.fieldKeys.length))
  if (!selections.length) throw new Error('请至少选择一条有差异的预算记录')

  const database = await getDatabase()
  const batchId = await createOperationBatch(database, {
    kind: 'budget-history.compare-update',
    targetType: 'budget-worksheets',
    targetName: `${preview.period.year}-${String(preview.period.month).padStart(2, '0')}`,
    reason: '按历史工资信息和人员明细导出更新预算三表',
    meta: {
      source: input.sourceFilePaths.length ? '下载待识别历史工资文件' : '历史工资信息表',
      sourceFilePaths: input.sourceFilePaths,
      unitName: preview.unitName,
      unitCode: preview.unitCode,
      period: input.period
    }
  })
  const changes: HistoryBudgetCompareApplyResult['changes'] = []
  let updatedFields = 0

  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const selection of selections) {
      const worksheet = getWorksheetByName(selection.budgetWorksheet)
      const allowed = new Map(selection.row.fields.map((field) => [field.key, field]))
      const fields = selection.fieldKeys.map((key) => allowed.get(key)).filter((field): field is HistoryBudgetCompareField => Boolean(field))
      if (!fields.length) continue
      const before = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`, [selection.budgetRecordId])
      if (!before[0]) continue
      await logRecordSnapshots(database, {
        batchId,
        tableName: selection.budgetWorksheet,
        worksheetName: selection.budgetWorksheet,
        action: 'update',
        rows: before
      })
      const assignments = fields.map((field) => `${quoteIdentifier(field.key)} = ?`)
      const values: unknown[] = fields.map((field) => field.historyValue)
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      if (availableColumns.has('变动类型*')) {
        assignments.push(`${quoteIdentifier('变动类型*')} = ?`)
        values.push('信息调整')
      }
      if (availableColumns.has('核对情况')) {
        assignments.push(`${quoteIdentifier('核对情况')} = ?`)
        values.push(
          selection.row.matchMode === 'name'
            ? `人员信息待确认（姓名匹配）：财政供养人员${preview.period.year}年${preview.period.month}月核对更新`
            : `财政供养人员${preview.period.year}年${preview.period.month}月核对更新`
        )
      }
      assignments.push('"md_updated_at" = CURRENT_TIMESTAMP')
      await run(database, `UPDATE ${tableNameOf(worksheet)} SET ${assignments.join(', ')} WHERE "id" = ?`, [
        ...values,
        selection.budgetRecordId
      ])
      changes.push({
        budgetWorksheet: selection.budgetWorksheet,
        budgetRecordId: selection.budgetRecordId,
        fieldKeys: fields.map((field) => field.key)
      })
      updatedFields += fields.length
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { batchId, updatedRows: changes.length, updatedFields, changes }
}

function detectFirstDataRow(rows: unknown[][]): number {
  for (let rowIndex = 2; rowIndex < Math.min(rows.length, 20); rowIndex += 1) {
    const first = text(rows[rowIndex]?.[0])
    if (first === '合计' || /^\d+$/.test(first)) return rowIndex
  }
  return 6
}

function extractTemplateHeaders(rows: unknown[][], dataRow: number): string[] {
  const headerRows = rows.slice(2, dataRow)
  const width = Math.max(0, ...headerRows.map((row) => row.length))
  return Array.from({ length: width }, (_, columnIndex) => {
    const parts = headerRows
      .map((row) => text(row[columnIndex]))
      .filter(Boolean)
      .filter((part, index, all) => index === 0 || all[index - 1] !== part)
    return parts.join('_')
  })
}

function templateColumnIndex(headers: string[], importSource: string | undefined): number {
  if (!importSource) return -1
  const source = normalize(importSource)
  let index = headers.findIndex((header) => normalize(header) === source)
  if (index >= 0) return index
  const tail = source.split('_').pop() || source
  index = headers.findIndex((header) => normalize(header).split('_').pop() === tail)
  return index
}

function latestBudgetTemplatePath(): string | undefined {
  if (!existsSync(budgetExportFolder)) return undefined
  return readdirSync(budgetExportFolder)
    .filter((name) => /\.(xls|xlsx)$/i.test(name))
    .map((name) => ({ name, path: join(budgetExportFolder, name), time: statSync(join(budgetExportFolder, name)).mtimeMs }))
    .sort((left, right) => right.time - left.time)[0]?.path
}

export async function generateHistoryBudgetReturnWorkbook(
  changes: HistoryBudgetCompareApplyResult['changes']
): Promise<HistoryBudgetReturnWorkbookResult> {
  if (!changes.length) throw new Error('没有已确认更新的预算记录可生成回传表')
  const templatePath = latestBudgetTemplatePath()
  if (!templatePath) {
    throw new Error('未找到预算人员信息原始导出表。请先从预算系统导出一次并完成预算入库，再生成回传表。')
  }
  const workbook = XLSX.read(readFileSync(templatePath), { cellDates: false, type: 'buffer' })
  const changesByWorksheet = new Map<BudgetWorksheetName, typeof changes>()
  for (const change of changes) {
    const rows = changesByWorksheet.get(change.budgetWorksheet) ?? []
    rows.push(change)
    changesByWorksheet.set(change.budgetWorksheet, rows)
  }
  const database = await getDatabase()
  let updatedRows = 0

  for (const [sheetName, targetWorksheetName] of Object.entries(budgetSourceSheetMap)) {
    const sheet = workbook.Sheets[sheetName]
    const changesForWorksheet = changesByWorksheet.get(targetWorksheetName)
    if (!sheet || !changesForWorksheet?.length) continue
    const targetWorksheet = getWorksheetByName(targetWorksheetName)
    const sourceRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
    const dataStart = detectFirstDataRow(sourceRows)
    const headers = extractTemplateHeaders(sourceRows, dataStart)
    const sourceColumns = new Map(
      getWorksheetLocalColumns(targetWorksheet).map((column) => [
        column.field.name,
        templateColumnIndex(headers, column.field.importSource)
      ])
    )
    const idColumn = sourceColumns.get(idColumnFor(targetWorksheetName))
    if (idColumn === undefined || idColumn < 0) continue
    const changeById = new Map(changesForWorksheet.map((change) => [change.budgetRecordId, change]))
    const targetRows = await all<Row>(
      database,
      `SELECT * FROM ${tableNameOf(targetWorksheet)} WHERE "id" IN (${changesForWorksheet.map(() => '?').join(', ')})`,
      changesForWorksheet.map((change) => change.budgetRecordId)
    )
    const targetByIdCard = new Map(
      targetRows.map((row) => [normalizeIdCard(row[idColumnFor(targetWorksheetName)]), row])
    )
    for (let rowIndex = dataStart; rowIndex < sourceRows.length; rowIndex += 1) {
      const idCard = normalizeIdCard(sourceRows[rowIndex]?.[idColumn])
      const target = targetByIdCard.get(idCard)
      if (!target) continue
      const change = changeById.get(Number(target.id))
      if (!change) continue
      for (const fieldKey of change.fieldKeys) {
        const columnIndex = sourceColumns.get(fieldKey)
        if (columnIndex === undefined || columnIndex < 0) continue
        const cellRef = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex })
        const value = target[fieldKey] ?? ''
        const cell = sheet[cellRef] ?? { t: 'n', v: 0 }
        cell.v = value
        cell.t = typeof value === 'number' ? 'n' : 's'
        cell.w = String(value)
        sheet[cellRef] = cell
      }
      updatedRows += 1
    }
  }

  if (!updatedRows) throw new Error('预算原始导出表中没有匹配到本次已更新的人员，未生成回传表')
  const folder = join(outputRoot, '财政供养人员更新')
  mkdirSync(folder, { recursive: true })
  const extension = extname(templatePath).toLowerCase() === '.xls' ? 'xlsx' : extname(templatePath).slice(1) || 'xlsx'
  const filePath = join(folder, `预算回传_财政供养人员_${new Date().toISOString().slice(0, 10)}.${extension}`)
  XLSX.writeFile(workbook, filePath, { bookType: extension === 'xls' ? 'biff8' : 'xlsx' })
  return { filePath, updatedRows, message: `已按预算原始导出表结构更新 ${updatedRows} 行` }
}
