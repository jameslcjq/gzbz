import { all, getDatabase, run } from '../../db/connection'
import { quoteIdentifier } from '../../db/schema'
import type { RuleResult, WorkflowRunPayload, WorksheetMeta } from '../../../shared/types'
import {
  decideAnnualHousing,
  decideHousingExecution,
  parseHousingAmount,
  type HousingAmount
} from '../../../shared/retireeHousing'
import type { SalaryPeriod } from '../../../shared/salaryPeriod'
import { failRule, okRule } from '../ruleResult'
import { findColumnByName, getWorksheetByName, tableNameOf } from '../worksheetTable'
import { readWorkbookRows } from '../excelWorkbookRows'
import { resolveCurrentSalaryPeriod } from '../localSalaryCycle'
import { loadRetiredTableRows, loadRetireeHistoryRows, normalizeIdCard } from './retireeHousingData'

type Row = Record<string, string | number | null>

type SheetCtx = {
  worksheet: WorksheetMeta
  table: string
}

/**
 * 退休房补年度调整。
 *
 * 口径（`docs/待审核方案-退休转换与一体化回传.md` 第三节）：
 *   新退休房补 = ⌈（上年12月房补 + 新的基本养老金）× 0.2⌉，见分进元。
 *
 * 上年房补取**上年 12 月历史工资**，不读退休工资里的当前住房补贴。
 * 旧实现读的正是「执行」要写的那个字段：执行后清空结果再核算，基数就成了调整后的金额，
 * 越算越多。改读历史后，核算的输入只有上年 12 月值和养老金，执行只改当月，
 * 同一轮核算、执行多少遍结果都一样。
 */
const workflowName = '核算新房补'
const writeBackWorkflowName = '执行新退休房补'
const PENSION_CATEGORY = '基本养老金'

export async function prepareNewHousingSubsidy(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    return await calculateRetiredHousingSubsidy(payload?.housingSubsidy?.filePath)
  } catch (error) {
    return failRule(workflowName, error)
  }
}

export async function writeBackNewHousingSubsidyToRetired(): Promise<RuleResult> {
  try {
    return await writeBackRetiredHousingSubsidy()
  } catch (error) {
    return failRule(writeBackWorkflowName, error)
  }
}

/** 「费款所属期」形如 2026-07 / 202607 / 2026年7月，统一成 YYYY-MM 比较。 */
function normalizePeriodText(value: unknown): string {
  const matched = text(value).match(/(20\d{2})\D*(\d{1,2})/)
  if (!matched) return ''
  return `${matched[1]}-${matched[2].padStart(2, '0')}`
}

function periodKey(period: SalaryPeriod): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

type PensionSource = {
  /** 实际采用的费款所属期（YYYY-MM）；表里没有所属期列时为空。 */
  period: string
  byIdCard: Map<string, HousingAmount[]>
  names: Map<string, string>
}

/**
 * 基本养老金直接从下载的「人员明细导出」电子表格读，不再先导入数据库：
 * 一年只用一次，文件本身就是那一期，核算用了哪个数、哪一期都记在「新房补」结果里。
 */
async function loadPensionSource(filePath: string): Promise<PensionSource> {
  if (!/\.(xls|xlsx)$/i.test(filePath)) throw new Error('请选择人员明细导出的 Excel 文件（.xls / .xlsx）')
  const rawRows = await readWorkbookRows(filePath, getWorksheetByName('人员明细导出'))
  const rows = rawRows.map(normalizeRowKeys)
  if (!rows.some((row) => text(row['证件号码']) && text(row['待遇标准']))) {
    throw new Error('这个文件不像人员明细导出：没有读到「证件号码」「待遇标准」列，无法核算新房补。')
  }
  const hasCategory = rows.some((row) => '待遇类别' in row)
  const hasPeriod = rows.some((row) => '费款所属期' in row || '费款所属期起' in row)

  // 待遇类别只认「基本养老金」。样例里一人一行，但表里有这一列就说明可能有多种待遇，
  // 不能把职业年金之类的行混进公式。
  const pensionRows = hasCategory ? rows.filter((row) => text(row['待遇类别']) === PENSION_CATEGORY) : rows
  if (!pensionRows.length) {
    throw new Error(`人员明细导出中没有待遇类别为「${PENSION_CATEGORY}」的行，无法核算新房补。`)
  }

  let period = ''
  let selected = pensionRows
  if (hasPeriod) {
    const periodOf = (row: Record<string, unknown>) => normalizePeriodText(row['费款所属期'] ?? row['费款所属期起'])
    const periods = [...new Set(pensionRows.map(periodOf).filter(Boolean))].sort()
    period = periods[periods.length - 1] ?? ''
    if (!period) throw new Error('人员明细导出的费款所属期无法识别，无法确定养老金月份。')
    // 只用最新一期；某人这一期没有数据就跳过，不悄悄退回更早的月份。
    selected = pensionRows.filter((row) => periodOf(row) === period)
  }

  const byIdCard = new Map<string, HousingAmount[]>()
  const names = new Map<string, string>()
  for (const row of selected) {
    const idCard = normalizeIdCard(row['证件号码'])
    if (!idCard) continue
    const list = byIdCard.get(idCard) ?? []
    list.push(parseHousingAmount(row['待遇标准']))
    byIdCard.set(idCard, list)
    if (!names.has(idCard)) names.set(idCard, text(row['姓名']))
  }
  return { period, byIdCard, names }
}

/** 表头按字段名对齐：去掉空白和必填星号。 */
function normalizeRowKeys(row: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) output[key.replace(/[\s*＊]/g, '')] = value
  return output
}

async function calculateRetiredHousingSubsidy(filePath?: string): Promise<RuleResult> {
  if (!filePath) throw new Error('请选择人员明细导出文件（外网下载的退休人员待遇明细），再核算新房补。')
  const target = getSheetCtx('新房补')
  const targetColumns = resolveTargetColumns(target.worksheet)

  // 先认文件：选错文件时直接说清楚，不要先报一句不相干的历史缺失。
  const pension = await loadPensionSource(filePath)
  const currentPeriod = await resolveCurrentSalaryPeriod()
  const basePeriod: SalaryPeriod = { year: currentPeriod.year - 1, month: 12 }
  const baseRows = await loadRetireeHistoryRows(basePeriod)
  if (baseRows === null) {
    throw new Error(
      `历史工资中没有 ${basePeriod.year}年12月，无法取得上年房补基数。请先在「历史工资」页面对 ${basePeriod.year}年12月 执行回补，再核算新房补。`
    )
  }
  const retiredRows = await loadRetiredTableRows()
  if (!retiredRows.length) throw new Error('退休工资没有数据，无法核算新房补。')

  const baseByIdCard = new Map<string, HousingAmount[]>()
  for (const row of baseRows) {
    const list = baseByIdCard.get(row.idCard) ?? []
    list.push(row.housing)
    baseByIdCard.set(row.idCard, list)
  }
  const retiredByIdCard = new Map<string, typeof retiredRows>()
  for (const row of retiredRows) {
    const list = retiredByIdCard.get(row.housingRow.idCard) ?? []
    list.push(row)
    retiredByIdCard.set(row.housingRow.idCard, list)
  }

  const database = await getDatabase()
  const previousResults = await all<Row>(database, `SELECT * FROM ${target.table}`)
  const previousTargetByIdCard = new Map(
    previousResults.map((row) => [normalizeIdCard(row[targetColumns.idCard]), num(row[targetColumns.subsidy])])
  )

  const now = new Date().toISOString()
  const calcPeriod = periodKey(currentPeriod)
  let generated = 0
  let changedFromPrevious = 0
  const skippedByReason = new Map<string, number>()

  await run(database, `DELETE FROM lookup_failures WHERE workflow = ?`, [workflowName])
  await run(database, 'BEGIN TRANSACTION')
  try {
    // 基数固定在上年 12 月，重算与首次核算结果相同；这里整表替换为本轮结果。
    await run(database, `DELETE FROM ${target.table}`)
    await run(database, `DELETE FROM import_batch_rows WHERE worksheet_name = ?`, [target.worksheet.name])

    for (const [idCard, rows] of retiredByIdCard) {
      const current = rows[0]
      const decision = decideAnnualHousing({
        previousRecords: baseByIdCard.get(idCard) ?? [],
        pensionRecords: pension.byIdCard.get(idCard) ?? [],
        currentRowCount: rows.length
      })
      if (decision.kind === 'skip') {
        skippedByReason.set(decision.message, (skippedByReason.get(decision.message) ?? 0) + 1)
        await insertLookupFailure({
          worksheet: '退休工资',
          idCard,
          name: current.housingRow.name,
          lookupTable: decision.reason.startsWith('pension') || decision.reason === 'no-pension' ? '人员明细导出' : '历史工资信息表',
          lookupKey: '证件号码',
          lookupValue: idCard,
          reason: decision.message
        })
        continue
      }
      const before = current.housingRow.housing.state === 'value' ? current.housingRow.housing.value : 0
      const previousTarget = previousTargetByIdCard.get(idCard)
      if (previousTarget !== undefined && previousTarget !== decision.target) changedFromPrevious += 1
      await run(
        database,
        `INSERT INTO ${target.table}
          (${[
            targetColumns.name,
            targetColumns.idCard,
            targetColumns.subsidy,
            targetColumns.unitName,
            targetColumns.previousDecember,
            targetColumns.pension,
            targetColumns.pensionPeriod,
            targetColumns.before,
            targetColumns.difference,
            targetColumns.calcPeriod
          ].map(quoteIdentifier).join(', ')}, "md_created_at", "md_updated_at")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          current.housingRow.name || pension.names.get(idCard) || '',
          idCard,
          decision.target,
          text(current.fields['单位名称']),
          decision.previousHousing,
          decision.pension,
          pension.period,
          before,
          roundMoney(decision.target - before),
          calcPeriod,
          now,
          now
        ]
      )
      generated += 1
    }

    // 明细里有、退休工资里没有的人：只登记，不核算。
    for (const idCard of pension.byIdCard.keys()) {
      if (retiredByIdCard.has(idCard)) continue
      await insertLookupFailure({
        worksheet: '人员明细导出',
        idCard,
        name: pension.names.get(idCard) ?? '',
        lookupTable: '退休工资',
        lookupKey: '证件号码',
        lookupValue: idCard,
        reason: '人员明细导出中有该人员，但退休工资中未找到'
      })
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  const skipped = [...skippedByReason.values()].reduce((sum, value) => sum + value, 0)
  const warnings = [
    ...[...skippedByReason.entries()].map(([reason, count]) => `${count} 人跳过：${reason}`),
    ...(changedFromPrevious > 0
      ? [`${changedFromPrevious} 人的结果与上一次核算不同（通常是导入了新的养老金数据），请核对后再执行`]
      : [])
  ]
  return okRule(
    workflowName,
    generated,
    [
      `上年房补取 ${basePeriod.year}年12月 历史工资，基本养老金取人员明细导出 ${pension.period || '（文件没有费款所属期列，取全表）'}；按（上年12月房补 + 基本养老金）× 0.2 见分进元，生成 ${generated} 人`,
      skipped > 0 ? `${skipped} 人未自动核算，已写入查询失败日志，请人工核定后直接录入退休工资` : '',
      '重复核算结果不变：基数固定为上年12月，不读已执行过的住房补贴'
    ].filter(Boolean),
    warnings
  )
}

async function writeBackRetiredHousingSubsidy(): Promise<RuleResult> {
  const source = getSheetCtx('新房补')
  const retired = getSheetCtx('退休工资')
  const sourceColumns = resolveTargetColumns(source.worksheet)
  const housingColumn = findColumnByName(retired.worksheet, '住房补贴')

  const database = await getDatabase()
  const sourceRows = await all<Row>(database, `SELECT * FROM ${source.table}`)
  if (!sourceRows.length) throw new Error('新房补没有核算结果，请先核算新房补。')

  const currentPeriod = periodKey(await resolveCurrentSalaryPeriod())
  const calcPeriods = [...new Set(sourceRows.map((row) => text(row[sourceColumns.calcPeriod])))]
  if (calcPeriods.length !== 1 || calcPeriods[0] !== currentPeriod) {
    throw new Error(
      `新房补的核算期间（${calcPeriods.filter(Boolean).join('、') || '未记录'}）与三张工资表当前月份（${currentPeriod}）不一致。` +
        '已经月结到下月的，不能执行上月的核算结果；请重新核算后再执行。'
    )
  }

  const retiredRows = await loadRetiredTableRows()
  const retiredByIdCard = new Map<string, typeof retiredRows>()
  for (const row of retiredRows) {
    const list = retiredByIdCard.get(row.housingRow.idCard) ?? []
    list.push(row)
    retiredByIdCard.set(row.housingRow.idCard, list)
  }

  let updated = 0
  let alreadyApplied = 0
  let conflicts = 0
  let missing = 0
  const now = new Date().toISOString()

  await run(database, `DELETE FROM lookup_failures WHERE workflow = ?`, [writeBackWorkflowName])
  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const row of sourceRows) {
      const idCard = normalizeIdCard(row[sourceColumns.idCard])
      if (!idCard) continue
      const name = text(row[sourceColumns.name])
      const matches = retiredByIdCard.get(idCard) ?? []
      if (matches.length !== 1) {
        missing += 1
        await insertLookupFailure({
          workflow: writeBackWorkflowName,
          worksheet: source.worksheet.name,
          idCard,
          name,
          lookupTable: retired.worksheet.name,
          lookupKey: '证件号码',
          lookupValue: idCard,
          reason: matches.length ? '退休工资中该人员有多条记录，未回写' : '退休工资中未找到该证件号码，未回写'
        })
        continue
      }
      const target = num(row[sourceColumns.subsidy])
      const decision = decideHousingExecution({
        current: matches[0].housingRow.housing,
        before: num(row[sourceColumns.before]),
        target
      })
      if (decision === 'already-applied') {
        alreadyApplied += 1
        continue
      }
      if (decision === 'changed-since-calculation') {
        conflicts += 1
        await insertLookupFailure({
          workflow: writeBackWorkflowName,
          worksheet: retired.worksheet.name,
          idCard,
          name,
          lookupTable: source.worksheet.name,
          lookupKey: '证件号码',
          lookupValue: idCard,
          reason: `核算后住房补贴又被修改过（核算时 ${num(row[sourceColumns.before])}，现在 ${formatAmount(matches[0].housingRow.housing)}，本轮结果 ${target}），未覆盖，请人工核实`
        })
        continue
      }
      await run(
        database,
        `UPDATE ${retired.table}
         SET ${quoteIdentifier(housingColumn)} = ?, "md_updated_at" = ?
         WHERE "id" = ?`,
        [target, now, matches[0].id]
      )
      updated += 1
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  const warnings = [
    conflicts > 0 ? `${conflicts} 人核算后住房补贴又被修改过，未覆盖，已写入查询失败日志` : '',
    missing > 0 ? `${missing} 人在退休工资中找不到或不唯一，未回写，已写入查询失败日志` : ''
  ].filter(Boolean)
  return okRule(
    writeBackWorkflowName,
    updated,
    [
      `已将 ${updated} 人的新房补写入退休工资住房补贴`,
      alreadyApplied > 0 ? `${alreadyApplied} 人已是本轮结果，无需再写` : '',
      '追溯差额请按生效月份自行核算，填入退休工资的补发工资'
    ].filter(Boolean),
    warnings
  )
}

function resolveTargetColumns(worksheet: WorksheetMeta) {
  return {
    name: findColumnByName(worksheet, '姓名'),
    idCard: findColumnByName(worksheet, '证件号码'),
    subsidy: findColumnByName(worksheet, '退休提租补贴'),
    unitName: findColumnByName(worksheet, '单位名称'),
    previousDecember: findColumnByName(worksheet, '上年12月房补'),
    pension: findColumnByName(worksheet, '基本养老金'),
    pensionPeriod: findColumnByName(worksheet, '养老金所属期'),
    before: findColumnByName(worksheet, '调整前房补'),
    difference: findColumnByName(worksheet, '月差额'),
    calcPeriod: findColumnByName(worksheet, '核算期间')
  }
}

function getSheetCtx(name: string): SheetCtx {
  const worksheet = getWorksheetByName(name)
  return {
    worksheet,
    table: tableNameOf(worksheet)
  }
}

async function insertLookupFailure(args: {
  workflow?: string
  worksheet: string
  idCard: string
  name: string
  lookupTable: string
  lookupKey: string
  lookupValue: string
  reason: string
}): Promise<void> {
  const database = await getDatabase()
  await run(
    database,
    `
      INSERT INTO lookup_failures
        (workflow, worksheet, id_card, name, lookup_table, lookup_key, lookup_value, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      args.workflow ?? workflowName,
      args.worksheet,
      args.idCard,
      args.name,
      args.lookupTable,
      args.lookupKey,
      args.lookupValue,
      args.reason
    ]
  )
}

function formatAmount(amount: HousingAmount): string {
  if (amount.state === 'value') return String(amount.value)
  return amount.state === 'missing' ? '空' : amount.raw
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function num(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number(String(value).replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : 0
}
