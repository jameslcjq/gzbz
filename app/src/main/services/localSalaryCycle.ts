/**
 * 本地主本改造 · 阶段 2：月度闭环。
 *
 * 月份推进：把三张工资表的月份就地改到下月，作为本月工作起点（三张表只放当月）。
 * 月结验收：从一体化导出当月工资，与本地三张表逐人逐字段比对，出报告不覆盖本地。
 *
 * 两者都受切换月开关约束：未设置切换月时拒绝执行，保证改造前行为不受影响。
 */

import { all, get, getDatabase, run } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { readUnitSettings } from './unitSettings'
import { historyUnitKey } from './historySalary'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { readWorkbookRows } from './excelWorkbookRows'
import { createOperationBatch, logRecordSnapshots } from './operationLog'
import {
  isLocalMasterPeriod,
  nextPeriod,
  parseCutoverPeriod,
  type CutoverPeriod
} from '../../shared/localMasterCutover'
import {
  reconcileSalaryRows,
  summarizeReconcile,
  type ReconcileResult,
  type ReconcileRow
} from '../../shared/salaryReconcile'
import { failRule, okRule } from './ruleResult'
import { chooseExcelFile } from './excelImport'
import type { RuleResult, WorkflowRunPayload } from '../../shared/types'
import {
  parseLocalMonthCloseBatchMeta,
  selectLatestUnreversedAdvanceBatch,
  type LocalMonthCloseBatch
} from '../../shared/localMonthCloseState'
import {
  computeLocalReconcileFingerprint,
  evaluateSealReconcileGate,
  parseReconcileBatchMeta,
  type ReconcileBatchMeta
} from '../../shared/localReconcileState'
import {
  applyTaxAndRecomputeIntegratedActive,
  recomputeIntegratedOtherLikeWorksheet
} from './monthly-payroll/integratedPayroll'

type Row = Record<string, unknown>

const salaryWorksheetNames = ['在职工资', '退休工资', '其他工资'] as const
const carriedAdjustmentFieldNames = ['补发工资', '补扣工资'] as const

const yearFieldNames = ['业务年度', '年度']
const monthFieldNames = ['月份']
const idCardFieldNames = ['证件号码', '证件号码*', '身份证号', '身份证号码']
const nameFieldNames = ['姓名', '姓名*']

function text(value: unknown): string {
  return String(value ?? '').trim()
}

/** 证件号码比对前统一去空格、转大写（末位 X 大小写不一致很常见）。 */
function normalizeIdCard(value: unknown): string {
  return text(value).replace(/\s+/g, '').toUpperCase()
}

function samePeriodValue(value: unknown, expected: number): boolean {
  const parsed = Number(text(value))
  return Number.isFinite(parsed) && parsed === expected
}

function pickColumn(columnNames: string[], candidates: string[]): string | undefined {
  return candidates.find((candidate) => columnNames.includes(candidate))
}

/** 读切换月；未设置直接报错。用于那些"没有切换月就无从谈起"的主动动作。 */
async function readCutover(): Promise<CutoverPeriod> {
  const cutover = await tryReadCutover()
  if (!cutover) {
    throw new Error(
      '尚未设置「本地主本切换月」。请先在单位设置中填写切换月（YYYYMM）后再使用月度闭环功能。'
    )
  }
  return cutover
}

/**
 * 读切换月，未设置返回 undefined。
 *
 * 供**门禁类**函数使用：门禁挂在通用路径上，未设切换月时必须彻底不生效
 * （"未设置 = 旧行为"这条铁律）。用 readCutover 会变成"未设切换月反而报错"，
 * 那是把回退保险变成了绊脚石。
 */
async function tryReadCutover(): Promise<CutoverPeriod | undefined> {
  const unit = await readUnitSettings()
  return parseCutoverPeriod(unit.localMasterCutoverPeriod)
}

function assertLocalMaster(period: CutoverPeriod, cutover: CutoverPeriod): void {
  if (isLocalMasterPeriod(period, cutover)) return
  throw new Error(
    `${period.year}年${period.month}月 早于切换月 ${cutover.year}年${cutover.month}月，仍按一体化为准，不能使用本地主本流程。`
  )
}

// ---------------------------------------------------------------- 月份推进

export type AdvanceMonthResult = {
  from: CutoverPeriod
  to: CutoverPeriod
  perWorksheet: Array<{
    worksheetName: (typeof salaryWorksheetNames)[number]
    moved: number
  }>
  totalMoved: number
}

/**
 * 把三张表的月份就地推进到下一个月，作为新月份的工作起点。
 *
 * 三张表只放当月（历史在「历史工资信息表」和一体化里），所以推进是改月份、
 * 不是复制加删除：全程不会出现两个月并存，匹配键（证件号码+工资批次编码）始终唯一；
 * 行的 sync_uid 不变，对端同步看到的是"这些行的月份变了"，
 * 而不是"删了 N 行又加了 N 行"，冲突面小得多。
 *
 * 前置：源月必须已封存进历史工资信息表。推进之后三张表里就没有源月了，
 * 没封存就推进等于把这个月的档案弄丢，也没法再跟一体化导出做验收比对。
 */
export async function advanceSalaryMonth(from: CutoverPeriod): Promise<AdvanceMonthResult> {
  const cutover = await readCutover()
  const to = nextPeriod(from)
  assertLocalMaster(to, cutover)
  await assertPeriodSealed(from)

  const database = await getDatabase()
  const perWorksheet: AdvanceMonthResult['perWorksheet'] = []
  let totalMoved = 0

  await run(database, 'BEGIN TRANSACTION')
  try {
    const batchId = await createOperationBatch(database, {
      kind: 'local-master.advance-month',
      targetType: 'salary-worksheets',
      targetName: `${to.year}-${String(to.month).padStart(2, '0')}`,
      reason: `月份推进：${from.year}年${from.month}月 → ${to.year}年${to.month}月`,
      meta: { from, to }
    })
    for (const worksheetName of salaryWorksheetNames) {
      let worksheet: ReturnType<typeof getWorksheetByName>
      try {
        worksheet = getWorksheetByName(worksheetName)
      } catch {
        continue
      }
      const columns = getWorksheetLocalColumns(worksheet)
      const columnNames = columns.map((column) => column.columnName)
      const yearColumn = pickColumn(columnNames, yearFieldNames)
      const monthColumn = pickColumn(columnNames, monthFieldNames)
      if (!yearColumn || !monthColumn) continue

      const table = tableNameOf(worksheet)
      const existing = await all<{ total: number }>(
        database,
        `SELECT COUNT(*) AS total FROM ${table}
          WHERE ${quoteIdentifier(yearColumn)} = ? AND ${quoteIdentifier(monthColumn)} = ?`,
        [String(to.year), String(to.month)]
      )
      if (Number(existing[0]?.total ?? 0) > 0) {
        throw new Error(
          `${worksheetName} 已存在 ${to.year}年${to.month}月 的数据，推进已取消；如需重做请先清理该月数据。`
        )
      }

      const sourceRows = (await all<Row>(database, `SELECT * FROM ${table}`)).filter(
        (row) => samePeriodValue(row[yearColumn], from.year) && samePeriodValue(row[monthColumn], from.month)
      )
      if (sourceRows.length) {
        // 先记改动前的行，推错了可整批还原
        // 用预留的 period-advance 动作，反月结要按它回捞改动前的整行
        await logRecordSnapshots(database, {
          batchId,
          tableName: worksheetName,
          worksheetName,
          action: 'period-advance',
          rows: sourceRows
        })
        await run(
          database,
          `UPDATE ${table}
              SET ${quoteIdentifier(yearColumn)} = ?, ${quoteIdentifier(monthColumn)} = ?,
                  "md_updated_at" = CURRENT_TIMESTAMP
            WHERE ${quoteIdentifier(yearColumn)} = ? AND ${quoteIdentifier(monthColumn)} = ?`,
          [String(to.year), String(to.month), String(from.year), String(from.month)]
        )
      }
      perWorksheet.push({ worksheetName, moved: sourceRows.length })
      totalMoved += sourceRows.length
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { from, to, perWorksheet, totalMoved }
}


/** 推进前置：该月必须已封存进历史工资信息表，否则档案会随推进丢失。 */
async function assertPeriodSealed(period: CutoverPeriod): Promise<void> {
  const database = await getDatabase()
  const unit = await readUnitSettings()
  const unitKey = historyUnitKey(unit.unitImportCode, unit.unitFullName)
  const rows = await all<{ sealed: number }>(
    database,
    'SELECT sealed FROM history_salary_periods WHERE unit_key = ? AND year = ? AND month = ?',
    [unitKey, period.year, period.month]
  )
  if (!rows.length) {
    throw new Error(
      `${period.year}年${period.month}月 还没有月结快照，不能推进月份：` +
        '三张表只放当月，推进后该月数据就不在表里了，必须先封存进历史工资信息表。'
    )
  }
  if (Number(rows[0].sealed) !== 1) {
    throw new Error(`${period.year}年${period.month}月 的月结快照尚未封存，不能推进月份。`)
  }
}

/** 三张表里还有没有该月的行（用于判断是否已经推进过）。 */
async function periodHasSalaryRows(period: CutoverPeriod): Promise<boolean> {
  const database = await getDatabase()
  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    const columns = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
    const yearColumn = pickColumn(columns, yearFieldNames)
    const monthColumn = pickColumn(columns, monthFieldNames)
    if (!yearColumn || !monthColumn) continue
    const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
    if (rows.some((row) => samePeriodValue(row[yearColumn], period.year) && samePeriodValue(row[monthColumn], period.month))) {
      return true
    }
  }
  return false
}

/**
 * 月结快照已经保留了本月完整金额；推进到下月后，补发/补扣属于上月临时调整，必须清零。
 * 这个步骤可重复执行，推进中途失败后重新点“月结快照”也能补做。
 */
async function clearAdvancedMonthAdjustments(period: CutoverPeriod): Promise<void> {
  const database = await getDatabase()
  let touched = false
  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const worksheetName of salaryWorksheetNames) {
      let worksheet: ReturnType<typeof getWorksheetByName>
      try {
        worksheet = getWorksheetByName(worksheetName)
      } catch {
        continue
      }
      const columns = getWorksheetLocalColumns(worksheet)
      const columnNames = columns.map((column) => column.columnName)
      const yearColumn = pickColumn(columnNames, yearFieldNames)
      const monthColumn = pickColumn(columnNames, monthFieldNames)
      if (!yearColumn || !monthColumn) continue
      const adjustmentColumns = carriedAdjustmentFieldNames
        .map((fieldName) => columns.find((column) => column.field.name === fieldName)?.columnName)
        .filter((column): column is string => Boolean(column))
      if (adjustmentColumns.length === 0) continue
      const table = tableNameOf(worksheet)
      const whereAdjustment = adjustmentColumns
        .map((column) => `CAST(COALESCE(${quoteIdentifier(column)}, 0) AS REAL) <> 0`)
        .join(' OR ')
      const affected = await get<{ total: number }>(
        database,
        `SELECT COUNT(*) AS total FROM ${table}
          WHERE ${quoteIdentifier(yearColumn)} = ?
            AND ${quoteIdentifier(monthColumn)} = ?
            AND (${whereAdjustment})`,
        [String(period.year), String(period.month)]
      )
      if (Number(affected?.total ?? 0) === 0) continue
      await run(
        database,
        `UPDATE ${table}
            SET ${adjustmentColumns.map((column) => `${quoteIdentifier(column)} = 0`).join(', ')},
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE ${quoteIdentifier(yearColumn)} = ?
            AND ${quoteIdentifier(monthColumn)} = ?
            AND (${whereAdjustment})`,
        [String(period.year), String(period.month)]
      )
      touched = true
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK').catch(() => undefined)
    throw error
  }

  if (!touched) return
  await applyTaxAndRecomputeIntegratedActive({})
  await recomputeIntegratedOtherLikeWorksheet('退休工资')
  await recomputeIntegratedOtherLikeWorksheet('其他工资')
}

// ---------------------------------------------------------------- 月结验收比对

export type SalaryReconcileReport = ReconcileResult & {
  period: CutoverPeriod
  summary: string
  localRows: number
  integratedRows: number
}

/** 读取三张表某月数据，转成比对用的行。 */
export async function loadLocalReconcileRows(period: CutoverPeriod): Promise<ReconcileRow[]> {
  const database = await getDatabase()
  const output: ReconcileRow[] = []
  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    const columns = getWorksheetLocalColumns(worksheet)
    const columnNames = columns.map((column) => column.columnName)
    const yearColumn = pickColumn(columnNames, yearFieldNames)
    const monthColumn = pickColumn(columnNames, monthFieldNames)
    const idCardColumn = pickColumn(columnNames, idCardFieldNames)
    const nameColumn = pickColumn(columnNames, nameFieldNames)
    if (!yearColumn || !monthColumn || !idCardColumn) continue

    const rows = await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)
    for (const row of rows) {
      if (!samePeriodValue(row[yearColumn], period.year)) continue
      if (!samePeriodValue(row[monthColumn], period.month)) continue
      const values: Record<string, unknown> = {}
      for (const column of columns) {
        if (column.columnName === 'id') continue
        values[column.field.name] = row[column.columnName]
      }
      output.push({
        idCard: text(row[idCardColumn]),
        name: text(nameColumn ? row[nameColumn] : ''),
        values
      })
    }
  }
  return output
}

/**
 * 月结验收：把一体化导出的当月工资文件与本地三张表比对。
 * 只出报告，不写任何业务表 —— 这正是「导出降级为比对」的落点。
 */
export async function reconcileMonthFromWorkbook(
  period: CutoverPeriod,
  filePath: string
): Promise<SalaryReconcileReport> {
  const cutover = await readCutover()
  assertLocalMaster(period, cutover)

  const localRows = await loadLocalReconcileRows(period)
  if (localRows.length === 0) {
    throw new Error(`三张工资表中没有 ${period.year}年${period.month}月 的数据，无法比对。`)
  }

  const integratedRows: ReconcileRow[] = []
  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    let rows: Array<Record<string, unknown>>
    try {
      rows = await readWorkbookRows(filePath, worksheet, { allowUnknownHeaders: true })
    } catch {
      continue
    }
    const columnNames = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
    const idCardColumn = pickColumn(columnNames, idCardFieldNames)
    const nameColumn = pickColumn(columnNames, nameFieldNames)
    if (!idCardColumn) continue
    for (const row of rows) {
      const idCard = text(row[idCardColumn])
      if (!idCard) continue
      integratedRows.push({
        idCard,
        name: text(nameColumn ? row[nameColumn] : ''),
        values: { ...row }
      })
    }
    if (integratedRows.length) break
  }

  if (integratedRows.length === 0) {
    throw new Error('导出文件中没有读到可比对的工资明细，请确认选择的是一体化当月工资导出文件。')
  }

  const result = reconcileSalaryRows(localRows, integratedRows)
  // 结果必须落库：关掉页面就没了的话，月结时无从判断"验收过没有"。
  await recordReconcileOutcome(period, filePath, {
    consistent: result.consistent,
    diffCount: result.diffs.length,
    fingerprint: computeLocalReconcileFingerprint(localRows)
  })
  return {
    ...result,
    period,
    summary: summarizeReconcile(result),
    localRows: localRows.length,
    integratedRows: integratedRows.length
  }
}

// ------------------------------------------------ 验收留痕 + 封存门禁

const RECONCILE_BATCH_KIND = 'local-master.reconcile'

function periodTag(period: CutoverPeriod): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

/** 把一次验收比对的结论写进操作日志——既是留痕，也是月结门禁的依据。 */
async function recordReconcileOutcome(
  period: CutoverPeriod,
  filePath: string,
  outcome: {
    consistent: boolean
    diffCount: number
    fingerprint: string
    bySignoff?: boolean
    signoffNote?: string
  }
): Promise<void> {
  const database = await getDatabase()
  const how = outcome.bySignoff ? '人工核对确认' : '机器逐字段比对'
  await createOperationBatch(database, {
    kind: RECONCILE_BATCH_KIND,
    targetType: 'salary-worksheets',
    targetName: periodTag(period),
    reason:
      `月结验收（${how}）：${period.year}年${period.month}月 ` +
      (outcome.consistent ? '通过' : `${outcome.diffCount} 人存在差异`),
    meta: {
      period,
      filePath,
      consistent: outcome.consistent,
      diffCount: outcome.diffCount,
      fingerprint: outcome.fingerprint,
      checkedAt: new Date().toISOString(),
      bySignoff: outcome.bySignoff === true,
      signoffNote: outcome.signoffNote
    }
  })
}

/**
 * 人工核对确认：不跑机器比对，直接把"已在一体化核对无误"记为该月的验收通过。
 *
 * 为什么需要这条路：内外网隔离部署下，外网根本拿不到一体化导出文件——拿得到就说明
 * 反向回传通道还在。核对是内网那个人在一体化界面上做的，事后没有文件可比。
 * 这时候要么承认人工核对算数，要么外网永远封不了月。
 *
 * 它比机器比对弱：整表漏导、人数不符、总额差一截，人眼看得见；三百人里某人某字段
 * 差几毛钱，人眼看不见。所以 `bySignoff` 必须留痕，事后要分得清这个月验到什么程度。
 *
 * 但**指纹照记**：签完字再改工资，这次签字一样作废——门禁最值钱的那一半对两条路
 * 一视同仁。
 */
export async function confirmReconciledBySignoff(
  period: CutoverPeriod,
  note?: string
): Promise<{ period: CutoverPeriod; rowCount: number }> {
  const cutover = await readCutover()
  assertLocalMaster(period, cutover)

  const localRows = await loadLocalReconcileRows(period)
  if (localRows.length === 0) {
    throw new Error(`三张工资表中没有 ${period.year}年${period.month}月 的数据，无从确认。`)
  }
  await recordReconcileOutcome(period, '', {
    consistent: true,
    diffCount: 0,
    fingerprint: computeLocalReconcileFingerprint(localRows),
    bySignoff: true,
    signoffNote: (note ?? '').trim() || undefined
  })
  return { period, rowCount: localRows.length }
}

/** 该月最近一次验收比对记录。 */
export async function readLatestReconcileMeta(
  period: CutoverPeriod
): Promise<ReconcileBatchMeta | undefined> {
  const database = await getDatabase()
  const row = await get<{ meta_json: string | null }>(
    database,
    `SELECT meta_json FROM operation_batches
      WHERE kind = ? AND target_name = ?
      ORDER BY id DESC
      LIMIT 1`,
    [RECONCILE_BATCH_KIND, periodTag(period)]
  )
  if (!row) return undefined
  return parseReconcileBatchMeta(row.meta_json)
}

/**
 * 封存前的验收门禁：没比对过、比对没通过、或比对之后又改过数据，一律拦下。
 *
 * 切换月未设置、或该月不属于本地主本期间时**完全不生效**——改造前的历史回补路径
 * 不受影响，这是"未设置切换月 = 旧行为"这条铁律的一部分。
 */
/**
 * 月结封存的前置：该月必须已进入本地主本模式。
 *
 * 封存会把该月档案标成 `local`，而 local 月份**永远拒绝一体化同步覆盖**
 * （`historyPeriodWriteRejection`）。改造未启用时封一个 local 月份，就是凭空造出
 * 一个再也回补不了的黑洞——所以这里不是"门禁不生效"，而是"这个动作压根不该发生"。
 */
export async function assertLocalMasterEnabledForSeal(period: CutoverPeriod): Promise<void> {
  const cutover = await tryReadCutover()
  if (!cutover) {
    throw new Error(
      '尚未设置「本地主本切换月」，不能生成月结快照。' +
        '月结快照会把该月档案标记为本地来源，此后一体化同步不再覆盖该月；' +
        '改造未启用时封存会造成该月无法回补。请先在单位设置中填写切换月。'
    )
  }
  assertLocalMaster(period, cutover)
}

export async function assertReconcilePassedBeforeSeal(period: CutoverPeriod): Promise<void> {
  const cutover = await tryReadCutover()
  if (!cutover || !isLocalMasterPeriod(period, cutover)) return

  const localRows = await loadLocalReconcileRows(period)
  const rejection = evaluateSealReconcileGate(
    await readLatestReconcileMeta(period),
    computeLocalReconcileFingerprint(localRows)
  )
  if (rejection) throw new Error(rejection.message)
}

// ---------------------------------------------------------------- 工作流入口

/**
 * 月结时调用：若该月已封存且三张表仍停在该月，就把月份推进到下月。
 *
 * 做成幂等的而不是塞进封存的事务里——历史表的写入自带事务，SQLite 不能嵌套；
 * 而且文件归档是文件系统操作，本来也进不了事务。所以拆成两个各自原子的步骤，
 * 中途失败重跑月结即可：已封存的跳过封存，已推进的跳过推进。
 */
export async function advanceMonthAfterSeal(sealed: CutoverPeriod): Promise<AdvanceMonthResult | null> {
  const cutover = await tryReadCutover()
  if (!cutover || !isLocalMasterPeriod(sealed, cutover)) return null
  const advanced = (await periodHasSalaryRows(sealed)) ? await advanceSalaryMonth(sealed) : null
  // 即使月份已在上一次尝试中推进成功，也要重试下月临时调整项清理和金额重算；
  // 这样“封存成功、后续步骤失败”不会留下只能手工修的数据。
  await clearAdvancedMonthAdjustments(nextPeriod(sealed))
  return advanced
}

/**
 * 工作流入口：工资报账模块「人工核对确认」。
 *
 * 用在拿不到一体化导出文件的场合（内外网隔离部署）：核对在一体化界面上已经做过，
 * 这里只是把结论记下来，让月结门禁认账。留痕明确标注是人工确认而非机器比对。
 */
export async function runConfirmReconciledWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    const input = payload?.localReconcile
    if (!input?.year || !input?.month) {
      throw new Error('请先选择要确认的月份')
    }
    const period = { year: input.year, month: input.month }
    const result = await confirmReconciledBySignoff(period, input.signoffNote)
    return okRule('人工核对确认', result.rowCount, [
      `已记下 ${period.year}年${period.month}月 的人工核对结论：已在一体化核对无误（${result.rowCount} 人），可以进行月结封存。`,
      '留痕方式记为「人工核对确认」，与机器逐字段比对区分。',
      '注意：确认之后如果再修改三张工资表，这次确认自动作废，需要重新确认或改用月结验收比对。'
    ])
  } catch (error) {
    return failRule('人工核对确认', error)
  }
}

/**
 * 工作流入口：工资报账模块「月结验收比对」。
 *
 * 拿一体化当月工资导出与本地三张表逐人逐字段比对，**只出报告、不覆盖本地**——
 * 本地是主本，差异一律由人裁决。比对通过才应该去做月结封存。
 */
export async function runSalaryReconcileWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    const input = payload?.localReconcile
    if (!input?.year || !input?.month) {
      throw new Error('请先选择要做月结验收比对的月份')
    }
    let filePath = (input.filePath ?? '').trim()
    if (!filePath) {
      const chosen = await chooseExcelFile()
      if (!chosen) return failRule('月结验收比对', new Error('未选择一体化导出文件，已取消'))
      filePath = chosen.filePath
    }

    const report = await reconcileMonthFromWorkbook({ year: input.year, month: input.month }, filePath)
    const head =
      `${report.period.year}年${report.period.month}月：` +
      `本地 ${report.localRows} 人、一体化 ${report.integratedRows} 人，` +
      `一致 ${report.matched} 人`
    const lines = [head]

    if (report.consistent) {
      lines.push('两边完全一致，可以进行月结封存。')
      return okRule('月结验收比对', report.matched, lines)
    }

    lines.push(
      `差异：金额不符 ${report.valueDiff} 人、本地有一体化没有 ${report.localOnly} 人、` +
        `一体化有本地没有 ${report.integratedOnly} 人`
    )
    // 差异明细直接列出来，人才好裁决；太多时只列前若干条，避免刷屏。
    const shown = report.diffs.slice(0, 20)
    for (const diff of shown) {
      const label =
        diff.kind === 'local-only'
          ? '本地有、一体化没有'
          : diff.kind === 'integrated-only'
            ? '一体化有、本地没有'
            : diff.fields
                .slice(0, 6)
                .map((field) => `${field.field} 本地${field.localValue}/一体化${field.integratedValue}`)
                .join('；')
      lines.push(`  ${diff.name || diff.idCard}：${label}`)
    }
    if (report.diffs.length > shown.length) {
      lines.push(`  …另有 ${report.diffs.length - shown.length} 人存在差异，未全部列出`)
    }

    // 比对不通过不是"执行失败"，是业务结论：报告已经出来了，等人裁决。
    return {
      ok: true,
      affectedRows: report.matched,
      messages: lines,
      warnings: [
        `${report.period.year}年${report.period.month}月 验收比对未通过，共 ${report.diffs.length} 人存在差异，` +
          '请逐条裁决后重新比对；比对不一致时不要做月结封存。'
      ]
    }
  } catch (error) {
    return failRule('月结验收比对', error)
  }
}

// ---------------------------------------------------------------- 补入新增人员

export type AppendNewPeopleResult = {
  period: CutoverPeriod
  perWorksheet: Array<{ worksheetName: string; appended: number; skipped: number }>
  totalAppended: number
  totalSkipped: number
  appendedNames: string[]
}

/**
 * 从一体化导出文件把**新增人员**补进当月三张表。
 *
 * 切换后一体化导出的自动入库被整体拒绝，防的是"一份导出把本地当月改过的金额整个盖回去"。
 * 但新人得先在一体化人员表建档才能发工资，建完之后本地也要有这一行——于是留这条窄通道。
 *
 * 硬约束：**只增不改**。证件号码在当月已存在的行一律跳过，绝不更新既有金额。
 * 所以就算误选了整月全量导出，也只会补进真正缺的人，一个已有的人都动不了。
 */
export async function appendNewPeopleFromWorkbook(filePath: string): Promise<AppendNewPeopleResult> {
  const cutover = await readCutover()
  const period = await resolveCurrentSalaryPeriod()
  assertLocalMaster(period, cutover)

  const database = await getDatabase()
  const perWorksheet: AppendNewPeopleResult['perWorksheet'] = []
  const appendedNames: string[] = []
  let totalAppended = 0
  let totalSkipped = 0

  const batchId = await createOperationBatch(database, {
    kind: 'local-master.append-new-people',
    targetType: 'salary-worksheets',
    targetName: `${period.year}-${String(period.month).padStart(2, '0')}`,
    reason: `从一体化补入新增人员：${period.year}年${period.month}月`,
    meta: { period, filePath }
  })

  await run(database, 'BEGIN TRANSACTION')
  try {
    for (const worksheetName of salaryWorksheetNames) {
      let worksheet: ReturnType<typeof getWorksheetByName>
      try {
        worksheet = getWorksheetByName(worksheetName)
      } catch {
        continue
      }
      let fileRows: Array<Record<string, unknown>>
      try {
        fileRows = await readWorkbookRows(filePath, worksheet, { allowUnknownHeaders: true })
      } catch {
        continue
      }
      if (!fileRows.length) continue

      const columnNames = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
      const idCardColumn = pickColumn(columnNames, idCardFieldNames)
      const nameColumn = pickColumn(columnNames, nameFieldNames)
      const yearColumn = pickColumn(columnNames, yearFieldNames)
      const monthColumn = pickColumn(columnNames, monthFieldNames)
      if (!idCardColumn || !yearColumn || !monthColumn) continue

      const table = tableNameOf(worksheet)
      const existing = new Set(
        (await all<Row>(database, `SELECT ${quoteIdentifier(idCardColumn)} AS k FROM ${table}`))
          .map((row) => normalizeIdCard(row.k))
          .filter(Boolean)
      )

      const writable = columnNames.filter((name) => name !== 'id')
      let appended = 0
      let skipped = 0
      for (const fileRow of fileRows) {
        const idCard = normalizeIdCard(fileRow[idCardColumn])
        if (!idCard) continue
        // 已存在就跳过——这是本通道的硬约束，绝不更新既有行
        if (existing.has(idCard)) {
          skipped += 1
          continue
        }
        const values = writable.map((name) => {
          if (name === yearColumn) return String(period.year)
          if (name === monthColumn) return String(period.month)
          const value = fileRow[name]
          return value === undefined ? null : (value as string | number | null)
        })
        await run(
          database,
          `INSERT INTO ${table} (${writable.map(quoteIdentifier).join(', ')}, "md_created_at", "md_updated_at")
           VALUES (${writable.map(() => '?').join(', ')}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          values
        )
        existing.add(idCard)
        appended += 1
        const personName = text(nameColumn ? fileRow[nameColumn] : '')
        appendedNames.push(personName ? `${personName}（${worksheetName}）` : `${idCard}（${worksheetName}）`)
      }

      if (appended) {
        const created = await all<Row>(
          database,
          `SELECT * FROM ${table} ORDER BY "id" DESC LIMIT ?`,
          [appended]
        )
        await logRecordSnapshots(database, {
          batchId,
          tableName: worksheetName,
          worksheetName,
          action: 'insert',
          rows: created
        })
      }
      perWorksheet.push({ worksheetName, appended, skipped })
      totalAppended += appended
      totalSkipped += skipped
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { period, perWorksheet, totalAppended, totalSkipped, appendedNames }
}

/** 三张表只放当月，所以"当前月份"是唯一的；取不到或不唯一都说明状态不对，直接报错。 */
async function resolveCurrentSalaryPeriod(): Promise<CutoverPeriod> {
  const database = await getDatabase()
  const found = new Map<string, CutoverPeriod>()
  for (const worksheetName of salaryWorksheetNames) {
    let worksheet: ReturnType<typeof getWorksheetByName>
    try {
      worksheet = getWorksheetByName(worksheetName)
    } catch {
      continue
    }
    const columns = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
    const yearColumn = pickColumn(columns, yearFieldNames)
    const monthColumn = pickColumn(columns, monthFieldNames)
    if (!yearColumn || !monthColumn) continue
    for (const row of await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)) {
      const year = Number(text(row[yearColumn]))
      const month = Number(text(row[monthColumn]))
      if (!Number.isFinite(year) || !Number.isFinite(month)) continue
      found.set(`${year}-${month}`, { year, month })
    }
  }
  const periods = Array.from(found.values())
  if (periods.length === 0) throw new Error('三张工资表里没有数据，无法判断当前月份。')
  if (periods.length > 1) {
    const list = periods.map((item) => `${item.year}年${item.month}月`).join('、')
    throw new Error(`三张工资表里同时存在多个月份（${list}），状态异常，请先处理后再补入人员。`)
  }
  return periods[0]
}

/** 工作流入口：工资报账模块「从一体化补入新增人员」。 */
export async function runAppendNewPeopleWorkflow(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    let filePath = (payload?.localReconcile?.filePath ?? '').trim()
    if (!filePath) {
      const chosen = await chooseExcelFile()
      if (!chosen) return failRule('补入新增人员', new Error('未选择一体化导出文件，已取消'))
      filePath = chosen.filePath
    }
    const result = await appendNewPeopleFromWorkbook(filePath)
    const lines = [
      `${result.period.year}年${result.period.month}月：补入 ${result.totalAppended} 人，` +
        `跳过 ${result.totalSkipped} 人（当月已存在，未做任何修改）`
    ]
    if (result.appendedNames.length) {
      lines.push(`补入名单：${result.appendedNames.slice(0, 30).join('、')}`)
      if (result.appendedNames.length > 30) {
        lines.push(`  …另有 ${result.appendedNames.length - 30} 人未全部列出`)
      }
    } else {
      lines.push('没有需要补入的人员——文件中的人当月都已存在。')
    }
    return okRule('补入新增人员', result.totalAppended, lines)
  } catch (error) {
    return failRule('补入新增人员', error)
  }
}

// ---------------------------------------------------------------- 反月结

export type ReverseMonthCloseResult = {
  from: CutoverPeriod
  to: CutoverPeriod
  restoredRows: number
  unsealedPeriod: CutoverPeriod
}

/** 最近一次尚未被反月结的月份推进。 */
async function findLatestUnreversedAdvanceBatch(): Promise<LocalMonthCloseBatch | undefined> {
  const database = await getDatabase()
  const batches = await all<LocalMonthCloseBatch>(
    database,
    `SELECT id, kind, meta_json
       FROM operation_batches
      WHERE kind IN ('local-master.advance-month', 'local-master.reverse-month-close')
      ORDER BY id DESC`
  )
  return selectLatestUnreversedAdvanceBatch(batches)
}

/**
 * 反月结：把最近一次月结撤回——三张表的月份退回上月，并删掉那个月的封存快照。
 *
 * 前提是**推进之后没动过新月份的数据**。推进是就地改月份、行还是那批行，
 * 如果已经在新月份加人调钱再往回退，那些改动会被算成上个月的，数据就串了。
 *
 * 判断"动没动过"不用时间戳（推进本身也会刷 md_updated_at，分不清），
 * 而是拿推进时记下的整行快照跟当前行逐字段比：除了年月，有一个字段不一样就拒绝。
 */
export async function reverseMonthClose(): Promise<ReverseMonthCloseResult> {
  const database = await getDatabase()
  const batch = await findLatestUnreversedAdvanceBatch()
  if (!batch) throw new Error('没有找到尚未撤销的月结记录；最近一次月结可能已经反月结。')

  const meta = parseLocalMonthCloseBatchMeta(batch.meta_json)
  const from = meta.from
  const to = meta.to
  if (!from?.year || !from?.month || !to?.year || !to?.month) {
    throw new Error('最近一次月结的记录不完整，无法自动撤销，请从备份恢复。')
  }

  const logs = await all<{ table_name: string; record_id: number; before_values: string }>(
    database,
    `SELECT table_name, record_id, before_values
       FROM record_change_logs
      WHERE batch_id = ? AND action = 'period-advance'`,
    [batch.id]
  )
  if (!logs.length) throw new Error('最近一次月结没有留下可还原的行快照，无法自动撤销。')

  // 先全部校验，一行不合格就整体拒绝——不做"改一半"
  const touched: string[] = []
  const restore: Array<{ table: string; id: number; before: Record<string, unknown> }> = []
  const expectedRowIds = new Map<string, Set<number>>()
  for (const log of logs) {
    let before: Record<string, unknown>
    try {
      before = JSON.parse(log.before_values) as Record<string, unknown>
    } catch {
      throw new Error('月结记录里的行快照已损坏，无法自动撤销，请从备份恢复。')
    }
    const worksheet = getWorksheetByName(log.table_name)
    const table = tableNameOf(worksheet)
    const current = await get<Row>(database, `SELECT * FROM ${table} WHERE "id" = ?`, [log.record_id])
    if (!current) {
      touched.push(`${log.table_name}：有行已被删除`)
      continue
    }
    const columns = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
    const yearColumn = pickColumn(columns, yearFieldNames)
    const monthColumn = pickColumn(columns, monthFieldNames)
    if (
      !yearColumn ||
      !monthColumn ||
      !samePeriodValue(current[yearColumn], to.year) ||
      !samePeriodValue(current[monthColumn], to.month)
    ) {
      touched.push(`${log.table_name}：有行已不在 ${to.year}年${to.month}月，可能已经反月结`)
      continue
    }
    for (const column of columns) {
      // 年月是推进本身改的，不算"被动过"
      if (column === yearColumn || column === monthColumn) continue
      if (text(current[column]) !== text(before[column])) {
        const name = text(current[pickColumn(columns, nameFieldNames) ?? ''])
        touched.push(`${log.table_name}·${name || log.record_id}：${column}`)
        break
      }
    }
    restore.push({ table, id: log.record_id, before })
    const ids = expectedRowIds.get(log.table_name) ?? new Set<number>()
    ids.add(log.record_id)
    expectedRowIds.set(log.table_name, ids)
  }

  // 推进后新加的行不在原批次快照里，也属于“已经动过新月份”，不能被退回上月。
  for (const worksheetName of salaryWorksheetNames) {
    const worksheet = getWorksheetByName(worksheetName)
    const columns = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
    const yearColumn = pickColumn(columns, yearFieldNames)
    const monthColumn = pickColumn(columns, monthFieldNames)
    if (!yearColumn || !monthColumn) continue
    const currentRows = (await all<Row>(database, `SELECT * FROM ${tableNameOf(worksheet)}`)).filter(
      (row) => samePeriodValue(row[yearColumn], to.year) && samePeriodValue(row[monthColumn], to.month)
    )
    const expected = expectedRowIds.get(worksheetName) ?? new Set<number>()
    const added = currentRows.filter((row) => !expected.has(Number(row.id)))
    if (added.length) touched.push(`${worksheetName}：月结后新增 ${added.length} 行`)
  }

  if (touched.length) {
    throw new Error(
      `${to.year}年${to.month}月 的数据在月结之后已被修改，不能自动反月结（否则这些改动会变成上月的）。` +
        `涉及：${touched.slice(0, 10).join('、')}${touched.length > 10 ? ` 等 ${touched.length} 处` : ''}。` +
        '请手工处理，或从月结前的备份恢复。'
    )
  }

  await run(database, 'BEGIN TRANSACTION')
  try {
    const reverseBatchId = await createOperationBatch(database, {
      kind: 'local-master.reverse-month-close',
      targetType: 'salary-worksheets',
      targetName: `${from.year}-${String(from.month).padStart(2, '0')}`,
      reason: `反月结：${to.year}年${to.month}月 退回 ${from.year}年${from.month}月`,
      meta: { from, to, sourceBatchId: batch.id }
    })
    for (const item of restore) {
      const current = await get<Row>(database, `SELECT * FROM ${item.table} WHERE "id" = ?`, [item.id])
      if (current) {
        await logRecordSnapshots(database, {
          batchId: reverseBatchId,
          tableName: item.table.replace(/"/g, ''),
          action: 'period-restore',
          rows: [current]
        })
      }
    }
    // 年月整体退回
    for (const worksheetName of salaryWorksheetNames) {
      let worksheet: ReturnType<typeof getWorksheetByName>
      try {
        worksheet = getWorksheetByName(worksheetName)
      } catch {
        continue
      }
      const columns = getWorksheetLocalColumns(worksheet).map((column) => column.columnName)
      const yearColumn = pickColumn(columns, yearFieldNames)
      const monthColumn = pickColumn(columns, monthFieldNames)
      if (!yearColumn || !monthColumn) continue
      await run(
        database,
        `UPDATE ${tableNameOf(worksheet)}
            SET ${quoteIdentifier(yearColumn)} = ?, ${quoteIdentifier(monthColumn)} = ?,
                "md_updated_at" = CURRENT_TIMESTAMP
          WHERE ${quoteIdentifier(yearColumn)} = ? AND ${quoteIdentifier(monthColumn)} = ?`,
        [String(from.year), String(from.month), String(to.year), String(to.month)]
      )
    }
    // 删掉该月封存快照，回到"可以重新月结"的状态
    const unit = await readUnitSettings()
    const unitKey = historyUnitKey(unit.unitImportCode, unit.unitFullName)
    const period = await get<{ id: number }>(
      database,
      'SELECT id FROM history_salary_periods WHERE unit_key = ? AND year = ? AND month = ?',
      [unitKey, from.year, from.month]
    )
    if (period) {
      await run(database, 'DELETE FROM history_salary_records WHERE period_id = ?', [period.id])
      await run(database, 'DELETE FROM history_salary_periods WHERE id = ?', [period.id])
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }

  return { from, to, restoredRows: restore.length, unsealedPeriod: from }
}

/** 工作流入口：工资报账模块「反月结」。 */
export async function runReverseMonthCloseWorkflow(): Promise<RuleResult> {
  try {
    const result = await reverseMonthClose()
    return okRule('反月结', result.restoredRows, [
      `三张工资表已从 ${result.to.year}年${result.to.month}月 退回 ${result.from.year}年${result.from.month}月（${result.restoredRows} 行）`,
      `${result.unsealedPeriod.year}年${result.unsealedPeriod.month}月 的月结快照已删除，可以重新月结`
    ])
  } catch (error) {
    return failRule('反月结', error)
  }
}
