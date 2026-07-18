import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import * as XLSX from 'xlsx'
import { all, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { budgetExportFolder, outputRoot } from '../config/paths'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { listHistorySalaryPeriods, listHistorySalaryRecords } from './historySalary'
import type {
  HistoryBudgetCompareApplyInput,
  HistoryBudgetCompareApplyResult,
  HistoryBudgetCompareField,
  HistoryBudgetComparePreviewInput,
  HistoryBudgetComparePreview,
  HistoryBudgetCompareRow,
  HistoryBudgetPeriod,
  HistoryBudgetReturnWorkbookResult,
  HistoryBudgetUpdateResult
} from '../../shared/historyBudgetComparison'
import {
  calculateRetiredHousingSubsidyAmount,
  defaultHistoryBudgetPeriod,
  formatHistoryBudgetPeriod
} from '../../shared/historyBudgetComparison'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'

type BudgetWorksheetName = '预算在职' | '预算退休' | '预算其他'
type Row = Record<string, unknown>
type HistorySourceKind = 'integrated-history' | 'pension-detail'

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

function mappedFields(
  worksheet: BudgetWorksheetName,
  history: HistoryRow,
  recalculateHousingSubsidy: boolean
): HistoryBudgetCompareField[] {
  const value = (name: string) => history.values[name] ?? 0
  const monthlyTotal =
    value('应发工资小计') || value('应发工资') || value('实发合计') || value('实发工资合计')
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
    if (
      history.sourceKinds.includes('pension-detail') &&
      !history.sourceKinds.includes('integrated-history')
    ) {
      return [{
        key: '退休费',
        label: '退休费（人员明细导出：基本养老金）',
        budgetValue: 0,
        historyValue: value('退休费')
      }]
    }
    const payable = monthlyTotal
    const fields: HistoryBudgetCompareField[] = [
      { key: '其他补贴加基础绩效奖', label: '其他补贴加基础绩效奖', budgetValue: 0, historyValue: value('补发工资') + value('其他一') },
      { key: '月合计（元）', label: '月合计（元）', budgetValue: 0, historyValue: payable },
      { key: '小计', label: '小计', budgetValue: 0, historyValue: payable },
      { key: '国家规定工资津补贴', label: '国家规定工资津补贴', budgetValue: 0, historyValue: payable },
      { key: '实际执行工资', label: '实际执行工资', budgetValue: 0, historyValue: payable }
    ]
    if (
      recalculateHousingSubsidy &&
      history.sourceKinds.includes('integrated-history') &&
      history.sourceKinds.includes('pension-detail')
    ) {
      const previousHousing = value('住房补贴')
      const recalculatedHousing = calculateRetiredHousingSubsidyAmount(
        value('退休费'),
        previousHousing
      )
      fields.unshift(
        { key: '提租补贴', label: '提租补贴（重新计算）', budgetValue: 0, historyValue: recalculatedHousing },
        { key: '上年提租补贴月发放额', label: '上年提租补贴月发放额', budgetValue: 0, historyValue: previousHousing },
        { key: '改革性补贴', label: '改革性补贴（重新计算房补）', budgetValue: 0, historyValue: recalculatedHousing }
      )
    }
    if (history.sourceKinds.includes('pension-detail')) {
      fields.unshift({
        key: '退休费',
        label: '退休费（人员明细导出：基本养老金）',
        budgetValue: 0,
        historyValue: value('退休费')
      })
    }
    return fields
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

/** 本地历史工资信息表中可用于预算核对的月份清单（YYYY-MM，倒序）。 */
export async function listHistoryBudgetPeriods(): Promise<string[]> {
  const periods = await listHistorySalaryPeriods()
  return periods.map(periodKey).sort((left, right) => right.localeCompare(left))
}

/**
 * 更新预算：读取用户选定月份的“历史工资信息表”，
 * 比对后把身份证/唯一姓名匹配到且有差异的人全部更新（姓名匹配的在核对情况里标注），
 * 再按最近的预算原始导出表生成回传 Excel。
 */
export async function runBudgetUpdate(
  period: HistoryBudgetPeriod,
  recalculateHousingSubsidy = false
): Promise<HistoryBudgetUpdateResult> {
  const preview = await previewHistoryBudgetComparison({ period, recalculateHousingSubsidy })
  const changedRows = preview.rows.filter((row) => row.status === 'changed' && row.budgetRecordId)
  const nameMatched = changedRows
    .filter((row) => row.matchMode === 'name')
    .map((row) => ({ budgetWorksheet: row.budgetWorksheet, name: row.name, idCard: row.idCard }))

  const base: HistoryBudgetUpdateResult = {
    period,
    recalculateHousingSubsidy,
    sourceNames: recalculateHousingSubsidy
      ? ['历史工资信息表', '人员明细导出（待遇标准）']
      : ['历史工资信息表'],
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
    period,
    recalculateHousingSubsidy,
    selections: changedRows.map((row) => ({
      budgetWorksheet: row.budgetWorksheet,
      budgetRecordId: row.budgetRecordId as number,
      fieldKeys: row.fields.map((field) => field.key)
    }))
  })
  base.updatedRows = applied.updatedRows
  base.updatedFields = applied.updatedFields
  try {
    base.returnWorkbook = await generateHistoryBudgetReturnWorkbook(applied.changes, period)
  } catch (error) {
    base.returnWorkbookError = error instanceof Error ? error.message : String(error)
  }
  return base
}

/** 工作流入口：预算模块「更新预算」按钮。 */
export async function runBudgetUpdateWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  const period = payload?.budgetUpdate?.period ?? defaultHistoryBudgetPeriod()
  const recalculateHousingSubsidy = payload?.budgetUpdate?.recalculateHousingSubsidy === true
  const result = await runBudgetUpdate(period, recalculateHousingSubsidy)
  const messages = [
    `基准期间 ${formatHistoryBudgetPeriod(result.period)}：历史工资 ${result.historyRows} 人，匹配 ${result.matchedRows} 人，` +
      `差异 ${result.changedRows} 人，已更新 ${result.updatedRows} 人 ${result.updatedFields} 个字段；` +
      `房补处理：${result.recalculateHousingSubsidy ? '重新计算退休房补' : '保留预算现有房补'}。`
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
    budgetUpdate: result
  }
}

export async function previewHistoryBudgetComparison(input: HistoryBudgetComparePreviewInput): Promise<HistoryBudgetComparePreview> {
  const validated = await validateLocalHistorySalary(input.period)
  const historyRows = validated.rows
  const budgetRowsByWorksheet = await loadBudgetRows()
  const period = input.period
  const recalculateHousingSubsidy = input.recalculateHousingSubsidy === true
  const unitName = historyRows.find((row) => row.unitName)?.unitName ?? ''
  const unitCode = historyRows.find((row) => row.unitCode)?.unitCode ?? ''
  const warnings: string[] = [...validated.warnings]
  const rows: HistoryBudgetCompareRow[] = []
  const matchedBudgetKeys = new Set<string>()
  if (recalculateHousingSubsidy) {
    const missingPensionStandard = historyRows.filter(
      (row) =>
        row.targetWorksheet === '预算退休' &&
        row.sourceKinds.includes('integrated-history') &&
        !row.sourceKinds.includes('pension-detail')
    ).length
    if (missingPensionStandard) {
      warnings.push(
        `有 ${missingPensionStandard} 名退休人员缺少所选月份的待遇标准，无法重新计算房补；这些人员将保留预算原房补`
      )
    }
  }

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
    const fields = mappedFields(budgetWorksheet, history, recalculateHousingSubsidy)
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
    period,
    recalculateHousingSubsidy,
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
  const preview = await previewHistoryBudgetComparison({
    period: input.period,
    recalculateHousingSubsidy: input.recalculateHousingSubsidy
  })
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
    reason: preview.recalculateHousingSubsidy
      ? '按指定历史工资月份核对更新预算三表并重新计算退休房补'
      : '按指定历史工资月份核对更新预算三表（保留现有房补）',
    meta: {
      source: '历史工资信息表',
      unitName: preview.unitName,
      unitCode: preview.unitCode,
      period: input.period,
      recalculateHousingSubsidy: preview.recalculateHousingSubsidy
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
      const assignments = fields.map((field) => `${quoteIdentifier(field.key)} = ?`)
      const values: unknown[] = fields.map((field) => field.historyValue)
      const afterValues: Record<string, unknown> = Object.fromEntries(
        fields.map((field) => [field.key, field.historyValue])
      )
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      if (availableColumns.has('变动类型*')) {
        assignments.push(`${quoteIdentifier('变动类型*')} = ?`)
        values.push('信息调整')
        afterValues['变动类型*'] = '信息调整'
      }
      if (availableColumns.has('核对情况')) {
        const housingNote = preview.recalculateHousingSubsidy ? '，含重新计算退休房补' : '，保留原房补'
        const checkNote =
          selection.row.matchMode === 'name'
            ? `人员信息待确认（姓名匹配）：历史工资${preview.period.year}年${preview.period.month}月预算核对更新${housingNote}`
            : `历史工资${preview.period.year}年${preview.period.month}月预算核对更新${housingNote}`
        assignments.push(`${quoteIdentifier('核对情况')} = ?`)
        values.push(checkNote)
        afterValues['核对情况'] = checkNote
      }
      await logRecordSnapshots(database, {
        batchId,
        tableName: selection.budgetWorksheet,
        worksheetName: selection.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues
      })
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
  changes: HistoryBudgetCompareApplyResult['changes'],
  period: HistoryBudgetPeriod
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
  const folder = join(outputRoot, '预算更新')
  mkdirSync(folder, { recursive: true })
  const extension = extname(templatePath).toLowerCase() === '.xls' ? 'xlsx' : extname(templatePath).slice(1) || 'xlsx'
  const periodLabel = formatHistoryBudgetPeriod(period)
  const filePath = join(folder, `预算回传_${periodLabel}_${new Date().toISOString().slice(0, 10)}.${extension}`)
  XLSX.writeFile(workbook, filePath, { bookType: extension === 'xls' ? 'biff8' : 'xlsx' })
  return { filePath, updatedRows, message: `已按预算原始导出表结构更新 ${updatedRows} 行` }
}
