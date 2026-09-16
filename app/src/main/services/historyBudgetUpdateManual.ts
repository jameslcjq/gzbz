import { all, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import { runBudgetUpdate } from './historyBudgetComparison'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { calculateRetiredHousingSubsidyAmount, formatHistoryBudgetPeriod } from '../../shared/historyBudgetComparison'
import type { HistoryBudgetPeriod } from '../../shared/historyBudgetComparison'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'

type Row = Record<string, unknown>

type PensionDetailSnapshot = {
  period?: HistoryBudgetPeriod
  periodText?: string
  mode?: 'new' | 'legacy'
  pensionById: Map<string, number>
}

type RetiredHousingSnapshot = {
  id: number
  rentSubsidy?: unknown
  reformSubsidy?: unknown
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function amount(value: unknown): number {
  const normalized = text(value).replace(/,/g, '').replace(/￥/g, '')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0
}

function normalizeIdCard(value: unknown): string {
  return text(value).replace(/\s+/g, '').toUpperCase()
}

function periodFromValue(value: unknown): HistoryBudgetPeriod | undefined {
  const digits = text(value).replace(/\D/g, '')
  if (digits.length < 6) return undefined
  const year = Number(digits.slice(0, 4))
  const month = Number(digits.slice(4, 6))
  if (!Number.isInteger(year) || year < 2000 || year > 2099 || month < 1 || month > 12) return undefined
  return { year, month }
}

function periodCompact(period: HistoryBudgetPeriod): string {
  return `${period.year}${String(period.month).padStart(2, '0')}`
}

function firstValue(row: Row, names: string[]): unknown {
  for (const name of names) {
    const value = row[name]
    if (value !== undefined && value !== null && text(value)) return value
  }
  return undefined
}

async function loadLatestPensionDetail(): Promise<PensionDetailSnapshot> {
  const worksheet = getWorksheetByName('人员明细导出')
  const database = await getDatabase()
  const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)

  const newPeriods = rows
    .map((row) => periodFromValue(firstValue(row, ['对应费款所属期'])))
    .filter((period): period is HistoryBudgetPeriod => Boolean(period))
  const mode: 'new' | 'legacy' = newPeriods.length ? 'new' : 'legacy'
  const periodNames = mode === 'new' ? ['对应费款所属期'] : ['费款所属期', '费款所属期起']
  const periods = rows
    .map((row) => periodFromValue(firstValue(row, periodNames)))
    .filter((period): period is HistoryBudgetPeriod => Boolean(period))

  if (!periods.length) return { pensionById: new Map() }
  periods.sort((left, right) => periodCompact(right).localeCompare(periodCompact(left)))
  const latest = periods[0]
  const latestKey = periodCompact(latest)
  const pensionById = new Map<string, number>()

  for (const row of rows) {
    const rowPeriod = periodFromValue(firstValue(row, periodNames))
    if (!rowPeriod || periodCompact(rowPeriod) !== latestKey) continue
    if (mode === 'legacy' && !/基本养老金/.test(text(firstValue(row, ['待遇类别'])))) continue
    const idCard = normalizeIdCard(firstValue(row, ['证件号码*', '证件号码', '身份证号']))
    if (!idCard) continue
    const pension = amount(firstValue(row, mode === 'new' ? ['金额'] : ['待遇标准']))
    pensionById.set(idCard, (pensionById.get(idCard) ?? 0) + pension)
  }

  return {
    period: latest,
    periodText: `${latest.year}-${String(latest.month).padStart(2, '0')}`,
    mode,
    pensionById
  }
}

async function snapshotRetiredHousing(): Promise<RetiredHousingSnapshot[]> {
  const worksheet = getWorksheetByName('预算退休')
  const columns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
  const database = await getDatabase()
  const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
  return rows.map((row) => ({
    id: Number(row.id),
    rentSubsidy: columns.has('提租补贴') ? row['提租补贴'] : undefined,
    reformSubsidy: columns.has('改革性补贴') ? row['改革性补贴'] : undefined
  }))
}

async function applyLatestPensionAndHousing(
  salaryPeriod: HistoryBudgetPeriod,
  recalculateHousingSubsidy: boolean,
  previousHousingValues: RetiredHousingSnapshot[]
): Promise<{ updated: number; pensionMatched: number; pensionMissing: number; detail: PensionDetailSnapshot }> {
  const detail = await loadLatestPensionDetail()
  const worksheet = getWorksheetByName('预算退休')
  const columns = new Set(getWorksheetLocalColumns(worksheet).map((column) => column.columnName))
  const idColumn = columns.has('证件号码*') ? '证件号码*' : '证件号码'
  const database = await getDatabase()
  const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
  const previousById = new Map(previousHousingValues.map((row) => [row.id, row]))
  const changes: Array<{ row: Row; values: Record<string, unknown> }> = []
  let pensionMatched = 0
  let pensionMissing = 0

  for (const row of rows) {
    const idCard = normalizeIdCard(row[idColumn])
    if (!idCard) continue
    const pension = detail.pensionById.get(idCard)
    const values: Record<string, unknown> = {}

    if (pension !== undefined) {
      pensionMatched += 1
      if (columns.has('退休费') && amount(row['退休费']) !== pension) values['退休费'] = pension
    } else {
      pensionMissing += 1
    }

    if (recalculateHousingSubsidy && pension !== undefined) {
      const previousHousing = amount(row['上年提租补贴月发放额'])
      const nextHousing = calculateRetiredHousingSubsidyAmount(pension, previousHousing)
      if (columns.has('提租补贴') && amount(row['提租补贴']) !== nextHousing) values['提租补贴'] = nextHousing
      if (columns.has('改革性补贴') && amount(row['改革性补贴']) !== nextHousing) values['改革性补贴'] = nextHousing
    } else {
      // 未勾选重算，或该退休人员在最新人员明细中没有养老金：房补必须恢复更新前原值，绝不误覆盖。
      const original = previousById.get(Number(row.id))
      if (original) {
        if (columns.has('提租补贴') && original.rentSubsidy !== undefined && row['提租补贴'] !== original.rentSubsidy) {
          values['提租补贴'] = original.rentSubsidy
        }
        if (columns.has('改革性补贴') && original.reformSubsidy !== undefined && row['改革性补贴'] !== original.reformSubsidy) {
          values['改革性补贴'] = original.reformSubsidy
        }
      }
    }

    if (Object.keys(values).length) changes.push({ row, values })
  }

  if (!changes.length) return { updated: 0, pensionMatched, pensionMissing, detail }

  const batchId = await createOperationBatch(database, {
    kind: 'budget-retired.latest-pension',
    targetType: 'budget-worksheets',
    targetName: `预算退休-${formatHistoryBudgetPeriod(salaryPeriod)}`,
    reason: recalculateHousingSubsidy
      ? '按人员明细最新所属期更新退休费并重新计算退休房补'
      : '按人员明细最新所属期更新退休费，保留现有退休房补',
    meta: {
      salaryPeriod,
      pensionDetailPeriod: detail.period,
      pensionDetailMode: detail.mode,
      recalculateHousingSubsidy
    }
  })

  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const change of changes) {
      const afterValues: Record<string, unknown> = { ...change.values }
      const existingChangeType = text(change.row['变动类型*'])
      if (columns.has('变动类型*') && existingChangeType !== '信息新增' && existingChangeType !== '信息删除') {
        afterValues['变动类型*'] = '信息调整'
      }
      await logRecordSnapshots(database, {
        batchId,
        tableName: '预算退休',
        worksheetName: '预算退休',
        action: 'update',
        rows: [change.row],
        afterValues
      })
      const fields = Object.keys(afterValues)
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)} SET ${fields.map((field) => `${quoteIdentifier(field)} = ?`).join(', ')}, "md_updated_at" = CURRENT_TIMESTAMP WHERE "id" = ?`,
        [...fields.map((field) => afterValues[field]), change.row.id]
      )
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { updated: changes.length, pensionMatched, pensionMissing, detail }
}

function validPeriod(period: HistoryBudgetPeriod | undefined): period is HistoryBudgetPeriod {
  return Boolean(
    period &&
      Number.isInteger(period.year) &&
      period.year >= 2000 &&
      period.year <= 2099 &&
      Number.isInteger(period.month) &&
      period.month >= 1 &&
      period.month <= 12
  )
}

/** 预算模块「更新预算」入口：工资月份必须由用户手工输入 YYYYMM。 */
export async function runBudgetUpdateWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  const period = payload?.budgetUpdate?.period
  if (!validPeriod(period)) throw new Error('工资月份必须填写6位数字，例如202609')

  const recalculateHousingSubsidy = payload?.budgetUpdate?.recalculateHousingSubsidy === true
  const fiscalEffectivePeriod = payload?.budgetUpdate?.fiscalEffectivePeriod
  const retiredHousingBefore = await snapshotRetiredHousing()

  // 原预算更新负责工资字段、人员新增/删除/迁移、财政生效年月等。
  // 退休费与退休房补在其后统一按“人员明细最新所属期”校正，避免县级明细与工资月份不同步。
  const result = await runBudgetUpdate(period, false, fiscalEffectivePeriod)
  const retirement = await applyLatestPensionAndHousing(
    period,
    recalculateHousingSubsidy,
    retiredHousingBefore
  )

  result.recalculateHousingSubsidy = recalculateHousingSubsidy
  result.sourceNames = ['历史工资信息表']
  if (retirement.detail.period) result.sourceNames.push(`人员明细导出（最新 ${retirement.detail.periodText}）`)
  result.warnings = result.warnings.filter(
    (warning) => !warning.includes('人员明细导出中没有') && !warning.includes('未能读取人员明细导出')
  )
  if (!retirement.detail.period) {
    result.warnings.push('人员明细导出中没有可识别的所属期，退休费未更新')
  } else {
    result.warnings.push(
      `退休费已按人员明细导出最新所属期 ${retirement.detail.periodText} 更新：匹配 ${retirement.pensionMatched} 人` +
        (retirement.pensionMissing ? `，另有 ${retirement.pensionMissing} 名预算退休人员未匹配，保留原退休费` : '')
    )
  }
  if (recalculateHousingSubsidy) {
    result.warnings.push('退休房补按（上年提租补贴月发放额 + 退休费）×20% 重新计算，并按见分进元处理')
  }

  const messages = [
    `工资月份 ${periodCompact(period)}：历史工资 ${result.historyRows} 人，匹配 ${result.matchedRows} 人，` +
      `金额已更新 ${result.updatedRows} 人 ${result.updatedFields} 个字段，` +
      `无金额差异人员标记信息调整 ${result.adjustmentMarkedRows} 人，` +
      `新增待补全 ${result.insertedRows} 人（含跨表迁移 ${result.migratedRows} 人），` +
      `标记信息删除 ${result.deletionMarkedRows} 人；` +
      `退休费/房补校正 ${retirement.updated} 人；` +
      `房补处理：${recalculateHousingSubsidy ? '重新计算退休房补（见分进元）' : '保留预算现有房补'}。`
  ]
  if (result.nameMatched.length) {
    messages.push(
      `姓名兜底匹配并已更新（核对情况已标注）：${result.nameMatched.map((item) => `${item.budgetWorksheet} ${item.name}`).join('、')}`
    )
  }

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
      result.hrFilledRows +
      retirement.updated,
    messages,
    warnings: result.warnings,
    budgetUpdate: result
  }
}
