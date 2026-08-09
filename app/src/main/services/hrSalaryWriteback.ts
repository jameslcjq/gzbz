/**
 * 本地主本改造 · 阶段 3：把当月工资驱动的③区字段回写人事信息主表。
 *
 * 触发点严格限定为「当月工资数据」——只有最新期间的工资才有资格更新
 * 「最新」的人事信息。更新预算 / 生成工资年报按历史月份取数，绝不调用本模块。
 *
 * 安全性：空值不覆盖、值相同不写、全程操作日志可回滚。
 */

import { all, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import { readUnitSettings } from './unitSettings'
import type { SalaryPeriod } from '../../shared/salaryPeriod'
import { resolveCurrentSalaryPeriod } from './localSalaryCycle'
import {
  deriveHrFieldsFromSalary,
  planHrWrite,
  type HrDerivationLookups
} from '../../shared/hrSalaryDerivation'
import { failRule, okRule } from './ruleResult'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'

type Row = Record<string, unknown>

const idCardFieldNames = ['证件号码', '证件号码*', '身份证号', '身份证号码']

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function normalizeIdCard(value: unknown): string {
  return text(value).replace(/\s+/g, '').toUpperCase()
}

function amount(value: unknown): number {
  const raw = text(value).replace(/,/g, '')
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0
}

function samePeriodValue(value: unknown, expected: number): boolean {
  const parsed = Number(text(value))
  return Number.isFinite(parsed) && parsed === expected
}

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

async function loadLookups(): Promise<HrDerivationLookups> {
  return {
    jobByAmount: await loadLookupByAmount('岗位工资对照', '金额'),
    salaryByAmount: await loadLookupByAmount('薪级工资对照', '薪级工资'),
    townshipByAmount: await loadLookupByAmount('乡镇工作年限对照', '金额')
  }
}

export type HrWritebackResult = {
  period: SalaryPeriod
  matchedPeople: number
  updatedRows: number
  updatedFields: number
  skippedNoHrRecord: number
  warnings: string[]
}

/**
 * 用指定月份（应为当月）的在职工资，回写人事信息的③区字段。
 * 仅在该期间已进入本地主本模式时允许 —— 保证只有「最新」工资参与。
 */
export async function writeBackHrFromSalary(period: SalaryPeriod): Promise<HrWritebackResult> {
  const unit = await readUnitSettings()
  const current = await resolveCurrentSalaryPeriod()
  if (current.year !== period.year || current.month !== period.month) {
    throw new Error(
      '仅当月（本地主本模式下的期间）的工资可以回写人事信息。' +
        '历史月份只读：更新预算与工资年报按历史月份取数，不回写人事信息。'
    )
  }

  const database = await getDatabase()
  const warnings: string[] = []
  const lookups = await loadLookups()
  if (!lookups.jobByAmount.size && !lookups.salaryByAmount.size) {
    warnings.push('岗位工资对照与薪级工资对照均为空，本次没有可反查的依据')
  }

  const salaryWorksheet = getWorksheetByName('在职工资')
  const salaryColumns = getWorksheetLocalColumns(salaryWorksheet)
  const salaryNames = salaryColumns.map((column) => column.columnName)
  const pick = (candidates: string[]) => candidates.find((item) => salaryNames.includes(item))
  const yearColumn = pick(['业务年度', '年度'])
  const monthColumn = pick(['月份'])
  const idColumn = pick(idCardFieldNames)
  if (!yearColumn || !monthColumn || !idColumn) {
    throw new Error('在职工资缺少业务年度/月份/证件号码列，无法回写人事信息')
  }
  const postColumn = pick(['岗位工资'])
  const gradeColumn = pick(['薪级工资'])
  const townshipColumn = pick(['乡镇工作补贴', '乡镇补贴'])

  const salaryRows = (await all<Row>(database, `SELECT * FROM ${tableNameOf(salaryWorksheet)}`)).filter(
    (row) => samePeriodValue(row[yearColumn], period.year) && samePeriodValue(row[monthColumn], period.month)
  )
  if (!salaryRows.length) {
    throw new Error(`在职工资中没有 ${period.year}年${period.month}月 的数据`)
  }

  const hrWorksheet = getWorksheetByName('人事信息')
  const hrColumns = getWorksheetLocalColumns(hrWorksheet)
  const hrColumnNames = new Set(hrColumns.map((column) => column.columnName))
  const hrIdColumn = hrColumns.find((column) =>
    ['身份证号码', '身份证号', '证件号码'].includes(column.field.name)
  )?.columnName
  if (!hrIdColumn) throw new Error('人事信息缺少身份证号码列，无法回写')

  const hrRows = await all<Row>(database, `SELECT * FROM ${tableNameOf(hrWorksheet)}`)
  const hrByIdCard = new Map<string, Row>()
  for (const row of hrRows) {
    const key = normalizeIdCard(row[hrIdColumn])
    if (key) hrByIdCard.set(key, row)
  }

  const plans: Array<{ recordId: number; values: Record<string, string> }> = []
  let matchedPeople = 0
  let skippedNoHrRecord = 0

  for (const salaryRow of salaryRows) {
    const idCard = normalizeIdCard(salaryRow[idColumn])
    if (!idCard) continue
    const hrRow = hrByIdCard.get(idCard)
    if (!hrRow) {
      skippedNoHrRecord += 1
      continue
    }
    matchedPeople += 1
    const derived = deriveHrFieldsFromSalary(
      {
        postSalary: postColumn ? salaryRow[postColumn] : undefined,
        salaryGrade: gradeColumn ? salaryRow[gradeColumn] : undefined,
        townshipAllowance: townshipColumn ? salaryRow[townshipColumn] : undefined
      },
      lookups
    )
    // 只保留人事信息里真实存在的列
    const writable: Record<string, string> = {}
    for (const [field, value] of Object.entries(derived)) {
      if (hrColumnNames.has(field)) writable[field] = value
    }
    const planned = planHrWrite(writable, hrRow)
    if (Object.keys(planned).length) {
      plans.push({ recordId: Number(hrRow.id), values: planned })
    }
  }

  if (skippedNoHrRecord) {
    warnings.push(`有 ${skippedNoHrRecord} 人在人事信息中没有对应记录，已跳过`)
  }
  if (!plans.length) {
    return { period, matchedPeople, updatedRows: 0, updatedFields: 0, skippedNoHrRecord, warnings }
  }

  const batchId = await createOperationBatch(database, {
    kind: 'local-master.hr-writeback',
    targetType: 'hr-info',
    targetName: `${period.year}-${String(period.month).padStart(2, '0')}`,
    reason: `按 ${period.year}年${period.month}月 在职工资回写人事信息（薪级/职称/职级/岗位职务/乡镇工作年限）`,
    meta: { period }
  })

  let updatedRows = 0
  let updatedFields = 0
  const table = tableNameOf(hrWorksheet)
  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const plan of plans) {
      const before = await all<Row>(database, `SELECT * FROM ${table} WHERE "id" = ?`, [plan.recordId])
      if (!before[0]) continue
      const fields = Object.keys(plan.values)
      await logRecordSnapshots(database, {
        batchId,
        tableName: '人事信息',
        worksheetName: '人事信息',
        action: 'update',
        rows: before,
        afterValues: plan.values
      })
      await run(
        database,
        `UPDATE ${table}
            SET ${fields.map((field) => `${quoteIdentifier(field)} = ?`).join(', ')},
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = ?`,
        [...fields.map((field) => plan.values[field]), plan.recordId]
      )
      updatedRows += 1
      updatedFields += fields.length
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { period, matchedPeople, updatedRows, updatedFields, skippedNoHrRecord, warnings }
}

/** 工作流入口：人事管理模块「按当月工资更新人事信息」。 */
export async function runHrSalaryWritebackWorkflow(
  payload?: WorkflowRunPayload
): Promise<RuleResult> {
  try {
    const input = payload?.localSnapshot
    if (!input?.year || !input?.month) {
      throw new Error('请先选择当月月份')
    }
    const result = await writeBackHrFromSalary({ year: input.year, month: input.month })
    return okRule(
      '按当月工资更新人事信息',
      result.updatedRows,
      [
        `匹配 ${result.matchedPeople} 人，更新 ${result.updatedRows} 人 ${result.updatedFields} 个字段`,
        '回写字段：薪级 / 职称 / 职级 / 岗位职务 / 乡镇工作年限（空值不覆盖）'
      ],
      result.warnings
    )
  } catch (error) {
    return failRule('按当月工资更新人事信息', error)
  }
}
