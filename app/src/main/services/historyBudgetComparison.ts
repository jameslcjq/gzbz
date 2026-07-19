import { all, getDatabase, refreshAllPersonnelStatuses, run, runWithLastId } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { listHistorySalaryPeriods, listHistorySalaryRecords } from './historySalary'
import { readUnitSettings } from './unitSettings'
import type {
  HistoryBudgetCompareApplyInput,
  HistoryBudgetCompareApplyResult,
  HistoryBudgetCompareField,
  HistoryBudgetComparePreviewInput,
  HistoryBudgetComparePreview,
  HistoryBudgetCompareRow,
  HistoryBudgetPeriod,
  HistoryBudgetUpdateResult
} from '../../shared/historyBudgetComparison'
import {
  allocateActiveHousingSubsidy,
  birthDateFromIdCard,
  calculateRetiredHousingSubsidyAmount,
  defaultHistoryBudgetPeriod,
  genderFromIdCard,
  formatFiscalEffectivePeriod,
  formatHistoryBudgetPeriod,
  resolveHistoryBudgetCategoryLabel,
  resolveHistoryBudgetWorksheet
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
  recalculateHousingSubsidy: boolean,
  budgetRow?: Row
): HistoryBudgetCompareField[] {
  const value = (name: string) => history.values[name] ?? 0
  const monthlyTotal =
    value('应发工资小计') || value('应发工资') || value('实发合计') || value('实发工资合计')
  if (worksheet === '预算在职') {
    const housing = allocateActiveHousingSubsidy(
      value('住房补贴'),
      firstValue(budgetRow ?? {}, ['参加工作时间*', '参加工作时间'])
    )
    const fields: HistoryBudgetCompareField[] = [
      { key: '岗位工资', label: '岗位工资', budgetValue: 0, historyValue: value('岗位工资') },
      { key: '薪级工资', label: '薪级工资', budgetValue: 0, historyValue: value('薪级工资') },
      { key: '基本工资*', label: '基本工资（岗位工资+薪级工资）', budgetValue: 0, historyValue: value('岗位工资') + value('薪级工资') },
      { key: '基础性绩效工资', label: '基础性绩效工资（岗位津贴+生活补贴）', budgetValue: 0, historyValue: value('岗位津贴') + value('生活补贴') },
      { key: '教龄津贴', label: '教龄津贴', budgetValue: 0, historyValue: value('教（工）龄补贴') || value('教龄津贴') },
      { key: '交通费', label: '交通费', budgetValue: 0, historyValue: value('交通费') || value('公车补贴') || 300 },
      { key: '上年提租补贴月发放额', label: '上年提租补贴月发放额', budgetValue: 0, historyValue: housing.previousHousing },
      { key: '基础绩效奖（教师奖励性补贴）', label: '基础绩效奖', budgetValue: 0, historyValue: value('基础绩效奖') },
      { key: '奖励性绩效工资', label: '奖励性绩效工资', budgetValue: 0, historyValue: value('绩效工资') },
      { key: '实际执行工资', label: '实际执行工资', budgetValue: 0, historyValue: monthlyTotal }
    ]
    if (housing.oldEmployeeHousing !== undefined) {
      fields.push({
        key: '老职工提租补贴',
        label: '老职工提租补贴',
        budgetValue: 0,
        historyValue: housing.oldEmployeeHousing
      })
    }
    if (housing.newEmployeeHousing !== undefined) {
      fields.push({
        key: '新职工提租补贴',
        label: '新职工提租补贴',
        budgetValue: 0,
        historyValue: housing.newEmployeeHousing
      })
    }
    return fields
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
    if (history.sourceKinds.includes('integrated-history')) {
      const previousHousing = value('住房补贴')
      const shouldRecalculateHousing =
        recalculateHousingSubsidy && history.sourceKinds.includes('pension-detail')
      const recalculatedHousing =
        shouldRecalculateHousing
          ? calculateRetiredHousingSubsidyAmount(value('退休费'), previousHousing)
          : previousHousing
      fields.unshift(
        {
          key: '提租补贴',
          label: shouldRecalculateHousing ? '提租补贴（重新计算）' : '提租补贴',
          budgetValue: 0,
          historyValue: recalculatedHousing
        },
        { key: '上年提租补贴月发放额', label: '上年提租补贴月发放额', budgetValue: 0, historyValue: previousHousing },
        {
          key: '改革性补贴',
          label: shouldRecalculateHousing ? '改革性补贴（重新计算房补）' : '改革性补贴',
          budgetValue: 0,
          historyValue: recalculatedHousing
        }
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

/**
 * 人事信息主表按身份证建索引（人事数据一律取当前最新值）。
 * 主表缺失时返回空表，不影响更新预算主流程。
 */
async function loadHrInfoByIdCard(): Promise<Map<string, Row>> {
  try {
    const worksheet = getWorksheetByName('人事信息')
    const idColumn = getWorksheetLocalColumns(worksheet).find((column) =>
      ['身份证号码', '身份证号', '证件号码', '证件号码*'].includes(column.field.name)
    )?.columnName
    if (!idColumn) return new Map()
    const database = await getDatabase()
    const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
    const result = new Map<string, Row>()
    for (const row of rows) {
      const idCard = normalizeIdCard(row[idColumn])
      if (idCard) result.set(idCard, row)
    }
    return result
  } catch {
    return new Map()
  }
}

/**
 * 基础对照表按金额建索引（岗位工资对照/薪级工资对照），用于金额反查级别、职称等文本列。
 * 对照表缺失时返回空表，不影响更新预算主流程。
 */
async function loadLookupByAmount(worksheetName: string, amountField: string): Promise<Map<number, Row>> {
  try {
    const worksheet = getWorksheetByName(worksheetName)
    const amountColumn = getWorksheetLocalColumns(worksheet).find(
      (column) => column.field.name === amountField
    )?.columnName
    if (!amountColumn) return new Map()
    const database = await getDatabase()
    const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
    const result = new Map<number, Row>()
    for (const row of rows) {
      const value = amount(row[amountColumn])
      if (value > 0) result.set(value, row)
    }
    return result
  } catch {
    return new Map()
  }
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
  const unitSettings = await readUnitSettings()
  const fallbackUnitCode = text(unitSettings.unitImportCode)
  const fallbackUnitName = text(unitSettings.unitFullName)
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
    // salary_category 可能只是工资类别代码（如 "5"），归类要用原始行里带
    // “退休/离休/其他”语义的工资类别名称（saltype_name / saltype_codename）。
    const categoryLabel = resolveHistoryBudgetCategoryLabel(record.salaryCategory, record.rawValues)
    return {
      idCard: normalizeIdCard(record.idCard),
      name: record.name,
      unitCode: text(record.unitCode) || fallbackUnitCode,
      unitName: text(record.unitName) || fallbackUnitName,
      salaryCategory: categoryLabel,
      period,
      values,
      targetWorksheet: resolveHistoryBudgetWorksheet(categoryLabel, values),
      sourceKinds: ['integrated-history']
    }
  })
  if (pensionRows.length) historyRows.push(...mergeHistoryRows(pensionRows))
  const rows = mergeHistoryRows(historyRows).map((row) => ({
    ...row,
    unitCode: text(row.unitCode) || fallbackUnitCode,
    unitName: text(row.unitName) || fallbackUnitName
  }))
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
  recalculateHousingSubsidy = false,
  fiscalEffectivePeriod?: HistoryBudgetPeriod
): Promise<HistoryBudgetUpdateResult> {
  const preview = await previewHistoryBudgetComparison({ period, recalculateHousingSubsidy })
  const changedRows = preview.rows.filter((row) => row.status === 'changed' && row.budgetRecordId)
  const nameMatched = preview.rows
    .filter((row) => row.matchMode === 'name')
    .map((row) => ({ budgetWorksheet: row.budgetWorksheet, name: row.name, idCard: row.idCard }))
  const historyOnlyRows = preview.rows.filter((row) => row.status === 'history-only')
  const budgetOnlyRows = preview.rows.filter((row) => row.status === 'budget-only' && row.budgetRecordId)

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
    adjustmentMarkedRows: 0,
    insertedRows: 0,
    deletionMarkedRows: 0,
    unitFilledRows: 0,
    unitFilledFields: 0,
    fiscalEffectivePeriod,
    fiscalEffectiveRows: 0,
    fiscalEffectiveFields: 0,
    lookupFilledRows: 0,
    lookupFilledFields: 0,
    hrFilledRows: 0,
    hrFilledFields: 0,
    reviewRows: preview.rows.filter((row) => row.status === 'worksheet-mismatch' || row.matchMode === 'name').length,
    historyOnlyRows: preview.historyOnlyRows,
    budgetOnlyRows: preview.budgetOnlyRows,
    nameMatched,
    details: preview.rows.filter((row) => row.status !== 'matched' || row.matchMode === 'name'),
    warnings: preview.warnings
  }
  const applied = await applyHistoryBudgetComparison({
    period,
    recalculateHousingSubsidy,
    insertHistoryOnly: true,
    markBudgetOnlyDeleted: true,
    fillMissingUnitInfo: true,
    fiscalEffectivePeriod,
    selections: changedRows.map((row) => ({
      budgetWorksheet: row.budgetWorksheet,
      budgetRecordId: row.budgetRecordId as number,
      fieldKeys: row.fields.map((field) => field.key)
    }))
  })
  base.updatedRows = applied.updatedRows
  base.updatedFields = applied.updatedFields
  base.adjustmentMarkedRows = applied.adjustmentMarkedRows
  base.insertedRows = applied.insertedRows
  base.deletionMarkedRows = applied.deletionMarkedRows
  base.unitFilledRows = applied.unitFilledRows
  base.unitFilledFields = applied.unitFilledFields
  base.fiscalEffectiveRows = applied.fiscalEffectiveRows
  base.fiscalEffectiveFields = applied.fiscalEffectiveFields
  base.lookupFilledRows = applied.lookupFilledRows
  base.lookupFilledFields = applied.lookupFilledFields
  base.hrFilledRows = applied.hrFilledRows
  base.hrFilledFields = applied.hrFilledFields
  if (applied.unitFilledRows) {
    base.warnings.push(
      `已使用系统设置补全 ${applied.unitFilledRows} 人的单位代码或单位名称，共 ${applied.unitFilledFields} 个字段`
    )
  }
  if (fiscalEffectivePeriod) {
    base.warnings.push(
      `财政生效年月已按 ${fiscalEffectivePeriod.year}${String(fiscalEffectivePeriod.month).padStart(2, '0')} 写入三张预算表，本次实际更新 ${applied.fiscalEffectiveRows} 人`
    )
  }
  return base
}

/** 工作流入口：预算模块「更新预算」按钮。 */
export async function runBudgetUpdateWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  const period = payload?.budgetUpdate?.period ?? defaultHistoryBudgetPeriod()
  const recalculateHousingSubsidy = payload?.budgetUpdate?.recalculateHousingSubsidy === true
  const fiscalEffectivePeriod = payload?.budgetUpdate?.fiscalEffectivePeriod
  const result = await runBudgetUpdate(period, recalculateHousingSubsidy, fiscalEffectivePeriod)
  const messages = [
    `基准期间 ${formatHistoryBudgetPeriod(result.period)}：历史工资 ${result.historyRows} 人，匹配 ${result.matchedRows} 人，` +
      `金额已更新 ${result.updatedRows} 人 ${result.updatedFields} 个字段，` +
      `无金额差异人员标记信息调整 ${result.adjustmentMarkedRows} 人，` +
      `新增待补全 ${result.insertedRows} 人，标记信息删除 ${result.deletionMarkedRows} 人；` +
      `补全单位信息 ${result.unitFilledRows} 人 ${result.unitFilledFields} 个字段；` +
      `财政生效年月更新 ${result.fiscalEffectiveRows} 人；` +
      `对照表回填级别/职称 ${result.lookupFilledRows} 人 ${result.lookupFilledFields} 个字段；` +
      `人事信息/身份证回填 ${result.hrFilledRows} 人 ${result.hrFilledFields} 个字段；` +
      `房补处理：${result.recalculateHousingSubsidy ? '重新计算退休房补' : '保留预算现有房补'}。`
  ]
  if (result.nameMatched.length) {
    messages.push(
      `姓名兜底匹配并已更新（核对情况已标注）：${result.nameMatched.map((item) => `${item.budgetWorksheet} ${item.name}`).join('、')}`
    )
  }
  const warnings = [...result.warnings]
  return {
    ok: true,
    affectedRows:
      result.updatedRows +
      result.adjustmentMarkedRows +
      result.insertedRows +
      result.deletionMarkedRows +
      result.unitFilledRows +
      result.fiscalEffectiveRows +
      result.lookupFilledRows +
      result.hrFilledRows,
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
  const reviewedBudgetKeys = new Set<string>()
  const allBudgetRows = Array.from(budgetRowsByWorksheet.entries()).flatMap(([budgetWorksheet, records]) =>
    records.map((record) => ({ budgetWorksheet, record }))
  )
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
      const crossIdMatches = allBudgetRows.filter(
        (candidate) =>
          candidate.budgetWorksheet !== budgetWorksheet &&
          normalizeIdCard(candidate.record[idColumnFor(candidate.budgetWorksheet)]) === history.idCard
      )
      const crossNameMatches = allBudgetRows.filter(
        (candidate) =>
          candidate.budgetWorksheet !== budgetWorksheet &&
          normalizeName(budgetName(candidate.record)) === normalizeName(history.name)
      )
      const related = crossIdMatches.length === 1
        ? crossIdMatches[0]
        : crossNameMatches.length === 1
          ? crossNameMatches[0]
          : undefined
      if (related) {
        reviewedBudgetKeys.add(`${related.budgetWorksheet}:${Number(related.record.id)}`)
        rows.push({
          key: `${budgetWorksheet}:${history.idCard}`,
          budgetWorksheet,
          name: history.name,
          idCard: history.idCard,
          salaryCategory: history.salaryCategory,
          status: 'worksheet-mismatch',
          reason: `历史工资应归入${budgetWorksheet}，现有记录位于${related.budgetWorksheet}，本次不自动跨表移动`,
          relatedBudgetWorksheet: related.budgetWorksheet,
          fields: []
        })
        continue
      }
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
    const fields = mappedFields(budgetWorksheet, history, recalculateHousingSubsidy, budgetRow)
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
      const recordKey = `${worksheetName}:${recordId}`
      if (!idCard || matchedBudgetKeys.has(recordKey) || reviewedBudgetKeys.has(recordKey)) continue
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
  const worksheetMismatchRows = rows.filter((row) => row.status === 'worksheet-mismatch').length
  if (historyOnlyRows) warnings.push(`历史工资有 ${historyOnlyRows} 人需要新增到预算其他；已新增基础信息，请补全人员信息`)
  if (budgetOnlyRows) warnings.push(`预算三表有 ${budgetOnlyRows} 人在历史工资中未匹配到；已将变动类型标记为“信息删除”，请核对`)
  if (worksheetMismatchRows) warnings.push(`有 ${worksheetMismatchRows} 人的历史工资归类与现有预算表不一致；本次未自动跨表移动，请核对`)
  const nameMatchedRows = rows.filter((row) => row.matchMode === 'name').length
  if (nameMatchedRows) warnings.push(`有 ${nameMatchedRows} 人因身份证未匹配而按唯一姓名匹配，请核对身份证信息`)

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
  const additions = input.insertHistoryOnly
    ? preview.rows.filter((row) => row.status === 'history-only' && row.budgetWorksheet === '预算其他')
    : []
  const deletionMarks = input.markBudgetOnlyDeleted
    ? preview.rows.filter((row) => row.status === 'budget-only' && row.budgetRecordId)
    : []
  const validated = additions.length ? await validateLocalHistorySalary(input.period) : undefined
  const historyByKey = new Map(
    (validated?.rows ?? []).map((row) => [`${row.targetWorksheet}:${row.idCard}`, row] as const)
  )

  const database = await getDatabase()
  const adjustmentCandidateKeys = new Set(
    preview.rows
      .filter((row) => row.status === 'matched' && row.budgetRecordId)
      .map((row) => `${row.budgetWorksheet}:${row.budgetRecordId}`)
  )
  const adjustmentMarks: Array<{
    budgetWorksheet: BudgetWorksheetName
    budgetRecordId: number
  }> = []
  for (const budgetWorksheet of budgetWorksheets) {
    const worksheet = getWorksheetByName(budgetWorksheet)
    const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
    if (!availableColumns.has('变动类型*')) continue
    const records = await all<Row>(
      database,
      `SELECT "id", ${quoteIdentifier('变动类型*')} FROM ${tableNameOf(worksheet)}`
    )
    for (const record of records) {
      const recordId = Number(record.id)
      if (
        adjustmentCandidateKeys.has(`${budgetWorksheet}:${recordId}`) &&
        text(record['变动类型*']) !== '信息调整'
      ) {
        adjustmentMarks.push({ budgetWorksheet, budgetRecordId: recordId })
      }
    }
  }
  const unitSettings = input.fillMissingUnitInfo ? await readUnitSettings() : undefined
  const unitFillPlans: Array<{
    budgetWorksheet: BudgetWorksheetName
    budgetRecordId: number
    values: Record<string, string>
  }> = []
  if (unitSettings) {
    for (const budgetWorksheet of budgetWorksheets) {
      const worksheet = getWorksheetByName(budgetWorksheet)
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      if (!availableColumns.has('单位代码*') && !availableColumns.has('单位名称*')) continue
      const records = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
      for (const record of records) {
        const values: Record<string, string> = {}
        if (availableColumns.has('单位代码*') && !text(record['单位代码*']) && text(unitSettings.unitImportCode)) {
          values['单位代码*'] = text(unitSettings.unitImportCode)
        }
        if (availableColumns.has('单位名称*') && !text(record['单位名称*']) && text(unitSettings.unitFullName)) {
          values['单位名称*'] = text(unitSettings.unitFullName)
        }
        if (Object.keys(values).length) {
          unitFillPlans.push({
            budgetWorksheet,
            budgetRecordId: Number(record.id),
            values
          })
        }
      }
    }
  }
  const fiscalEffectivePeriod = input.fiscalEffectivePeriod
  if (
    fiscalEffectivePeriod &&
    (!Number.isInteger(fiscalEffectivePeriod.year) ||
      !Number.isInteger(fiscalEffectivePeriod.month) ||
      fiscalEffectivePeriod.month < 1 ||
      fiscalEffectivePeriod.month > 12)
  ) {
    throw new Error('请选择有效的财政生效年月')
  }
  const fiscalEffectiveValue = fiscalEffectivePeriod
    ? formatFiscalEffectivePeriod(fiscalEffectivePeriod)
    : undefined
  const fiscalEffectivePlans: Array<{
    budgetWorksheet: BudgetWorksheetName
    budgetRecordId: number
    field: string
  }> = []
  if (fiscalEffectiveValue) {
    for (const budgetWorksheet of budgetWorksheets) {
      const worksheet = getWorksheetByName(budgetWorksheet)
      const fiscalField = budgetWorksheet === '预算退休' ? '财政生效年月*' : '财政生效年月'
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      if (!availableColumns.has(fiscalField)) continue
      const records = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
      for (const record of records) {
        if (text(record[fiscalField]) === fiscalEffectiveValue) continue
        fiscalEffectivePlans.push({
          budgetWorksheet,
          budgetRecordId: Number(record.id),
          field: fiscalField
        })
      }
    }
  }
  // 预算在职：用本次要写入的岗位工资/薪级工资金额反查基础对照表，
  // 回填级别、职称类文本列，避免金额变了而级别没跟着变。「工资级别」按业务要求不动。
  const lookupFillPlans: Array<{
    budgetWorksheet: BudgetWorksheetName
    budgetRecordId: number
    values: Record<string, string>
  }> = []
  {
    const worksheet = getWorksheetByName('预算在职')
    const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
    const jobByAmount = await loadLookupByAmount('岗位工资对照', '金额')
    const salaryByAmount = await loadLookupByAmount('薪级工资对照', '薪级工资')
    if (jobByAmount.size || salaryByAmount.size) {
      const records = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
      const recordById = new Map(records.map((record) => [Number(record.id), record]))
      for (const row of preview.rows) {
        if (row.budgetWorksheet !== '预算在职' || !row.budgetRecordId) continue
        const record = recordById.get(row.budgetRecordId)
        if (!record) continue
        const historyAmount = (key: string) => row.fields.find((field) => field.key === key)?.historyValue ?? 0
        const job = jobByAmount.get(historyAmount('岗位工资'))
        const salary = salaryByAmount.get(historyAmount('薪级工资'))
        const values: Record<string, string> = {}
        const put = (column: string, next: unknown) => {
          const value = text(next)
          if (!value || !availableColumns.has(column)) return
          if (text(record[column]) === value) return
          values[column] = value
        }
        if (job) {
          put('事业人员岗位工资级别', job['事业人员岗位工资级别'])
          put('职称类别', job['职称类别'])
          put('岗位工资级别*', job['岗位工资级别'])
          put('技术职称', job['职称'])
        }
        if (salary) put('工资薪级', salary['工资薪级'])
        if (Object.keys(values).length) {
          lookupFillPlans.push({
            budgetWorksheet: '预算在职',
            budgetRecordId: row.budgetRecordId,
            values
          })
        }
      }
    }
  }
  // 人事类字段：性别/出生日期由身份证推导，民族/学历/参加工作时间/工龄取人事信息主表当前值。
  // 一律「查不到保留原值」——推导不出或人事为空时不覆盖库里已有值。
  const hrFillPlans: Array<{
    budgetWorksheet: BudgetWorksheetName
    budgetRecordId: number
    values: Record<string, string>
  }> = []
  {
    const hrByIdCard = await loadHrInfoByIdCard()
    for (const budgetWorksheet of budgetWorksheets) {
      const worksheet = getWorksheetByName(budgetWorksheet)
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      const idColumn = idColumnFor(budgetWorksheet)
      if (!availableColumns.has(idColumn)) continue
      const records = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
      for (const record of records) {
        const idCard = normalizeIdCard(record[idColumn])
        if (!idCard) continue
        const hr = hrByIdCard.get(idCard)
        const values: Record<string, string> = {}
        // 同一语义在三张预算表里列名可能带或不带星号，存在哪个就写哪个
        const put = (base: string, next: unknown) => {
          const value = text(next)
          if (!value) return
          for (const column of [`${base}*`, base]) {
            if (!availableColumns.has(column)) continue
            if (text(record[column]) === value) continue
            values[column] = value
          }
        }
        put('性别', genderFromIdCard(idCard))
        put('出生日期', birthDateFromIdCard(idCard))
        if (hr) {
          put('民族', hr['民族'])
          put('学历', hr['最高学历'])
          put('参加工作时间', hr['参加工作时间'])
          put('工龄（年）', hr['工龄'])
        }
        if (Object.keys(values).length) {
          hrFillPlans.push({
            budgetWorksheet,
            budgetRecordId: Number(record.id),
            values
          })
        }
      }
    }
  }
  if (
    !selections.length &&
    !adjustmentMarks.length &&
    !additions.length &&
    !deletionMarks.length &&
    !unitFillPlans.length &&
    !fiscalEffectivePlans.length &&
    !lookupFillPlans.length &&
    !hrFillPlans.length
  ) {
    return {
      batchId: 0,
      updatedRows: 0,
      updatedFields: 0,
      adjustmentMarkedRows: 0,
      insertedRows: 0,
      deletionMarkedRows: 0,
      unitFilledRows: 0,
      unitFilledFields: 0,
      fiscalEffectiveRows: 0,
      fiscalEffectiveFields: 0,
      lookupFilledRows: 0,
      lookupFilledFields: 0,
      hrFilledRows: 0,
      hrFilledFields: 0,
      changes: []
    }
  }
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
      recalculateHousingSubsidy: preview.recalculateHousingSubsidy,
      fiscalEffectivePeriod
    }
  })
  const changes: HistoryBudgetCompareApplyResult['changes'] = []
  let updatedFields = 0
  let adjustmentMarkedRows = 0
  let insertedRows = 0
  let deletionMarkedRows = 0
  let unitFilledRows = 0
  let unitFilledFields = 0
  let fiscalEffectiveRows = 0
  let fiscalEffectiveFields = 0
  let lookupFilledRows = 0
  let lookupFilledFields = 0
  let hrFilledRows = 0
  let hrFilledFields = 0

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
        fieldKeys: Object.keys(afterValues),
        action: 'update'
      })
      updatedFields += fields.length
    }

    for (const adjustment of adjustmentMarks) {
      const worksheet = getWorksheetByName(adjustment.budgetWorksheet)
      const before = await all<Row>(
        database,
        `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
        [adjustment.budgetRecordId]
      )
      if (!before[0]) continue
      await logRecordSnapshots(database, {
        batchId,
        tableName: adjustment.budgetWorksheet,
        worksheetName: adjustment.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues: { '变动类型*': '信息调整' }
      })
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${quoteIdentifier('变动类型*')} = ?, "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        ['信息调整', adjustment.budgetRecordId]
      )
      changes.push({
        budgetWorksheet: adjustment.budgetWorksheet,
        budgetRecordId: adjustment.budgetRecordId,
        fieldKeys: ['变动类型*'],
        action: 'adjustment-mark'
      })
      adjustmentMarkedRows += 1
    }

    if (additions.length) {
      const worksheet = getWorksheetByName('预算其他')
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      const existingSequences = await all<{ value: number }>(
        database,
        `SELECT MAX(CAST(${quoteIdentifier('序号')} AS INTEGER)) AS value FROM ${tableNameOf(worksheet)}`
      )
      let nextSequence = Number(existingSequences[0]?.value ?? 0) + 1
      // 人员序号沿用表内既有的四位补零编号（0001、0002…），从最大值继续顺延
      const existingPersonNumbers = await all<{ value: number }>(
        database,
        `SELECT MAX(CAST(${quoteIdentifier('人员序号')} AS INTEGER)) AS value FROM ${tableNameOf(worksheet)}`
      )
      let nextPersonNumber = Number(existingPersonNumbers[0]?.value ?? 0) + 1
      for (const addition of additions) {
        const history = historyByKey.get(`${addition.budgetWorksheet}:${addition.idCard}`)
        if (!history) continue
        const values: Record<string, unknown> = {
          '序号': nextSequence,
          '人员序号': String(nextPersonNumber).padStart(4, '0'),
          '单位代码*': history.unitCode,
          '单位名称*': history.unitName,
          '变动类型*': '信息新增',
          '姓名*': history.name,
          '证件类型': '居民身份证',
          '证件号码': history.idCard,
          '人员状态': '正常'
        }
        if (fiscalEffectiveValue) values['财政生效年月'] = fiscalEffectiveValue
        for (const field of mappedFields('预算其他', history, false)) values[field.key] = field.historyValue
        const writableEntries = Object.entries(values).filter(([column]) => availableColumns.has(column))
        const now = new Date().toISOString()
        const columns = writableEntries.map(([column]) => column)
        const params = writableEntries.map(([, value]) => value)
        const { lastId } = await runWithLastId(
          database,
          `INSERT INTO ${tableNameOf(worksheet)}
            (${columns.map(quoteIdentifier).join(', ')}, "md_created_at", "md_updated_at")
           VALUES (${columns.map(() => '?').join(', ')}, ?, ?)`,
          [...params, now, now]
        )
        const inserted = await all<Row>(
          database,
          `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
          [lastId]
        )
        await logRecordSnapshots(database, {
          batchId,
          tableName: '预算其他',
          worksheetName: '预算其他',
          action: 'insert',
          rows: inserted,
          afterValues: inserted[0]
        })
        changes.push({
          budgetWorksheet: '预算其他',
          budgetRecordId: lastId,
          fieldKeys: columns,
          action: 'insert'
        })
        insertedRows += 1
        if (fiscalEffectiveValue && columns.includes('财政生效年月')) {
          fiscalEffectiveRows += 1
          fiscalEffectiveFields += 1
        }
        nextSequence += 1
        nextPersonNumber += 1
      }
    }

    for (const deletion of deletionMarks) {
      const worksheet = getWorksheetByName(deletion.budgetWorksheet)
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      if (!availableColumns.has('变动类型*')) continue
      const before = await all<Row>(
        database,
        `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
        [deletion.budgetRecordId]
      )
      if (!before[0]) continue
      await logRecordSnapshots(database, {
        batchId,
        tableName: deletion.budgetWorksheet,
        worksheetName: deletion.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues: { '变动类型*': '信息删除' }
      })
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${quoteIdentifier('变动类型*')} = ?, "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        ['信息删除', deletion.budgetRecordId]
      )
      changes.push({
        budgetWorksheet: deletion.budgetWorksheet,
        budgetRecordId: deletion.budgetRecordId as number,
        fieldKeys: ['变动类型*'],
        action: 'delete-mark'
      })
      deletionMarkedRows += 1
    }

    for (const unitFill of unitFillPlans) {
      const worksheet = getWorksheetByName(unitFill.budgetWorksheet)
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      const before = await all<Row>(
        database,
        `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
        [unitFill.budgetRecordId]
      )
      if (!before[0]) continue
      const unitFields = Object.keys(unitFill.values)
      const afterValues: Record<string, unknown> = { ...unitFill.values }
      const existingChangeType = text(before[0]['变动类型*'])
      if (
        availableColumns.has('变动类型*') &&
        existingChangeType !== '信息新增' &&
        existingChangeType !== '信息删除'
      ) {
        afterValues['变动类型*'] = '信息调整'
      }
      await logRecordSnapshots(database, {
        batchId,
        tableName: unitFill.budgetWorksheet,
        worksheetName: unitFill.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues
      })
      const fields = Object.keys(afterValues)
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${fields.map((field) => `${quoteIdentifier(field)} = ?`).join(', ')},
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        [...fields.map((field) => afterValues[field]), unitFill.budgetRecordId]
      )
      changes.push({
        budgetWorksheet: unitFill.budgetWorksheet,
        budgetRecordId: unitFill.budgetRecordId,
        fieldKeys: fields,
        action: 'unit-fill'
      })
      unitFilledRows += 1
      unitFilledFields += unitFields.length
    }

    for (const fiscalPlan of fiscalEffectivePlans) {
      const worksheet = getWorksheetByName(fiscalPlan.budgetWorksheet)
      const availableColumns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
      const before = await all<Row>(
        database,
        `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
        [fiscalPlan.budgetRecordId]
      )
      if (!before[0] || !fiscalEffectiveValue) continue
      const afterValues: Record<string, unknown> = { [fiscalPlan.field]: fiscalEffectiveValue }
      const existingChangeType = text(before[0]['变动类型*'])
      if (
        availableColumns.has('变动类型*') &&
        existingChangeType !== '信息新增' &&
        existingChangeType !== '信息删除'
      ) {
        afterValues['变动类型*'] = '信息调整'
      }
      await logRecordSnapshots(database, {
        batchId,
        tableName: fiscalPlan.budgetWorksheet,
        worksheetName: fiscalPlan.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues
      })
      const fields = Object.keys(afterValues)
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${fields.map((field) => `${quoteIdentifier(field)} = ?`).join(', ')},
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        [...fields.map((field) => afterValues[field]), fiscalPlan.budgetRecordId]
      )
      changes.push({
        budgetWorksheet: fiscalPlan.budgetWorksheet,
        budgetRecordId: fiscalPlan.budgetRecordId,
        fieldKeys: fields,
        action: 'fiscal-period'
      })
      fiscalEffectiveRows += 1
      fiscalEffectiveFields += 1
    }

    for (const lookupFill of lookupFillPlans) {
      const worksheet = getWorksheetByName(lookupFill.budgetWorksheet)
      const before = await all<Row>(
        database,
        `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
        [lookupFill.budgetRecordId]
      )
      if (!before[0]) continue
      const fields = Object.keys(lookupFill.values)
      await logRecordSnapshots(database, {
        batchId,
        tableName: lookupFill.budgetWorksheet,
        worksheetName: lookupFill.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues: lookupFill.values
      })
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${fields.map((field) => `${quoteIdentifier(field)} = ?`).join(', ')},
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        [...fields.map((field) => lookupFill.values[field]), lookupFill.budgetRecordId]
      )
      changes.push({
        budgetWorksheet: lookupFill.budgetWorksheet,
        budgetRecordId: lookupFill.budgetRecordId,
        fieldKeys: fields,
        action: 'lookup-fill'
      })
      lookupFilledRows += 1
      lookupFilledFields += fields.length
    }

    for (const hrFill of hrFillPlans) {
      const worksheet = getWorksheetByName(hrFill.budgetWorksheet)
      const before = await all<Row>(
        database,
        `SELECT * FROM ${tableNameOf(worksheet)} WHERE "id" = ?`,
        [hrFill.budgetRecordId]
      )
      if (!before[0]) continue
      const fields = Object.keys(hrFill.values)
      await logRecordSnapshots(database, {
        batchId,
        tableName: hrFill.budgetWorksheet,
        worksheetName: hrFill.budgetWorksheet,
        action: 'update',
        rows: before,
        afterValues: hrFill.values
      })
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${fields.map((field) => `${quoteIdentifier(field)} = ?`).join(', ')},
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        [...fields.map((field) => hrFill.values[field]), hrFill.budgetRecordId]
      )
      changes.push({
        budgetWorksheet: hrFill.budgetWorksheet,
        budgetRecordId: hrFill.budgetRecordId,
        fieldKeys: fields,
        action: 'hr-fill'
      })
      hrFilledRows += 1
      hrFilledFields += fields.length
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  if (changes.length) await refreshAllPersonnelStatuses(database)
  return {
    batchId,
    updatedRows: changes.filter((change) => change.action === 'update').length,
    updatedFields,
    adjustmentMarkedRows,
    insertedRows,
    deletionMarkedRows,
    unitFilledRows,
    unitFilledFields,
    fiscalEffectiveRows,
    fiscalEffectiveFields,
    lookupFilledRows,
    lookupFilledFields,
    hrFilledRows,
    hrFilledFields,
    changes
  }
}
