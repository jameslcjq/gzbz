import { all, get, getDatabase, run, runWithLastId } from '../../db/connection'
import { ensureTemporaryPayrollSchema } from '../../db/temporaryPayrollSchema'
import { historyUnitKey } from '../historySalary'
import { readUnitSettings } from '../unitSettings'
import { loadActiveSideTotals } from './activeSideTotals'
import { parseTemporaryPayrollWorkbook } from './temporaryPayrollWorkbook'
import {
  computeTemporaryPayrollRowTotals,
  findDuplicatePeople,
  findOverlapWithActive,
  summarizeTemporaryPayroll,
  type CoverageFlagKey,
  type InsuranceItemKey,
  type TemporaryPayrollImportPreview,
  type TemporaryPayrollImportResult,
  type TemporaryPayrollPeriodSummary,
  type TemporaryPayrollRow,
  type TemporaryPayrollStatus
} from '../../../shared/temporaryPayroll'

export type {
  TemporaryPayrollImportPreview,
  TemporaryPayrollImportResult,
  TemporaryPayrollPeriodSummary,
  TemporaryPayrollStatus
}

/**
 * 临时人员月度工资表的落库。
 *
 * **整月替换，保留版本。** 同一个月再次导入时，新建一个 `import_version`，把旧版本的
 * `is_current` 清掉，旧明细原样留着。这与三张工资表的「非空只增不改」正好相反，是故意的：
 * 三张表是本地主本、人工直接在上面改，覆盖会毁掉手工调整；临时表是外部核定结果的导入件，
 * 本地不改它，所以整月替换才对。不要「统一」这两条规则。
 */

function periodText(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

function splitPeriod(period: string): { year: number; month: number } {
  const matched = /^(\d{4})-(\d{2})$/.exec(period)
  if (!matched) throw new Error(`月份格式应为 YYYY-MM：${period}`)
  return { year: Number(matched[1]), month: Number(matched[2]) }
}

async function currentUnitKey(): Promise<{ unitKey: string; unitCode: string; unitName: string }> {
  const unit = await readUnitSettings()
  return {
    unitKey: historyUnitKey(unit.unitImportCode, unit.unitFullName),
    unitCode: unit.unitImportCode,
    unitName: unit.unitFullName
  }
}

async function ensureSchema(): Promise<void> {
  await ensureTemporaryPayrollSchema(await getDatabase())
}

/** 该月当前生效的版本，没有则返回 undefined。 */
async function findCurrentPeriodRow(
  unitKey: string,
  period: string
): Promise<{ id: number; import_version: number; status: string; has_coverage_flags: number } | undefined> {
  const { year, month } = splitPeriod(period)
  const database = await getDatabase()
  return await get<{ id: number; import_version: number; status: string; has_coverage_flags: number }>(
    database,
    `SELECT id, import_version, status, has_coverage_flags FROM temporary_payroll_periods
     WHERE unit_key = ? AND year = ? AND month = ? AND is_current = 1`,
    [unitKey, year, month]
  )
}

async function readPeopleOfPeriod(periodId: number): Promise<string[]> {
  const database = await getDatabase()
  const rows = await all<{ id_card: string; name: string }>(
    database,
    'SELECT id_card, name FROM temporary_payroll_records WHERE period_id = ?',
    [periodId]
  )
  return rows.map((row) => `${row.name}|${row.id_card}`)
}

/**
 * 解析结果 + 目标月份。
 *
 * 精简后的模板没有「所属月份」格位，月份只出现在标题里、还不带年份。所以期间以
 * **界面当前选中的月份**为准（工资月结本来就只处理当月），表里若确实填了所属月份则
 * 以表为准；两者都有但对不上，说明交回的是别的月份的表，直接拦住。
 */
function resolveImportPeriod(
  parsed: { period: string; titleMonth: number },
  fallbackPeriod: string | undefined,
  blockers: string[]
): string {
  const period = parsed.period || fallbackPeriod || ''
  if (!period) {
    blockers.push('无法确定这份表是哪个月的：表里没有「所属月份」，也没有指定目标月份')
    return ''
  }
  if (parsed.period && fallbackPeriod && parsed.period !== fallbackPeriod) {
    blockers.push(`表里写的是 ${parsed.period}，当前处理的是 ${fallbackPeriod}，请确认交回的是不是本月的表`)
  }
  // 标题里的月份不作为期间来源，只做交叉校验——挡住「上个月的表又交回来」。
  const month = Number(period.slice(5, 7))
  if (parsed.titleMonth && month && parsed.titleMonth !== month) {
    blockers.push(`标题写的是 ${parsed.titleMonth} 月，当前处理的是 ${month} 月，请确认交回的是不是本月的表`)
  }
  return period
}

export async function previewTemporaryPayrollImport(
  filePath: string,
  fallbackPeriod?: string,
  parsedOverride?: Awaited<ReturnType<typeof parseTemporaryPayrollWorkbook>>
): Promise<TemporaryPayrollImportPreview> {
  await ensureSchema()
  const parsed = parsedOverride ?? await parseTemporaryPayrollWorkbook(filePath)
  const blockers: string[] = []
  const period = resolveImportPeriod(parsed, fallbackPeriod, blockers)

  const warnings: string[] = []

  const duplicates = findDuplicatePeople(parsed.rows)
  for (const item of duplicates) {
    // 按姓名判定的重复可能是两个同名的人，不能直接当错误拦死，但必须让人去确认。
    if (item.byName) warnings.push(`「${item.label}」在本月出现多次，且没有证件号码可区分，请确认是不是两个同名的人`)
    else blockers.push(`同月证件号码重复：${item.label}`)
  }

  // 与当月在职人员身份重叠：同一个人两边都算会让金额重复计入。
  let overlap: ReturnType<typeof findOverlapWithActive> = []
  if (period) {
    const active = await loadActiveSideTotals(period)
    overlap = findOverlapWithActive(parsed.rows, active.idCards, active.names)
    for (const item of overlap) {
      if (item.byName) {
        warnings.push(`「${item.label}」与在职人员同名，且没有证件号码可区分，请确认是不是同一个人（同一个人两边都算会让社保金额重复计入）`)
      } else {
        blockers.push(`与当月在职人员身份重叠：${item.label}`)
      }
    }
  }

  if (parsed.issues.length) {
    blockers.push(`有 ${parsed.issues.length} 条数据不通过校验，需先在源表改正`)
  }
  if (!parsed.rows.length) {
    blockers.push('没有读到任何人员行；如果确实是空月，请不要导入空表')
  }

  const { unitKey } = await currentUnitKey()
  const existing = period ? await findCurrentPeriodRow(unitKey, period) : undefined
  const existingPeople = existing ? await readPeopleOfPeriod(existing.id) : []
  const incomingPeople = parsed.rows.map((row) => `${row.name}|${row.idCard}`)

  const summary = summarizeTemporaryPayroll(parsed.rows)
  if (summary.rowsWithoutIdCard > 0) {
    warnings.push(
      `有 ${summary.rowsWithoutIdCard} 人没有填证件号码，本月只能按姓名认人：` +
        '重名区分不了，与在职人员的身份重叠检测也随之降级'
    )
  }
  return {
    period,
    unitName: parsed.unitName,
    preparedBy: parsed.preparedBy,
    existingVersion: existing?.import_version ?? 0,
    existingPeopleCount: existingPeople.length,
    rowCount: summary.rowCount,
    peopleCount: summary.peopleCount,
    skippedBlankRows: parsed.skippedBlankRows,
    grossPay: summary.grossPay,
    deductionTotal: summary.deductionTotal,
    netPay: summary.netPay,
    employerTotal: summary.employerTotal,
    personalTax: summary.personalTax,
    addedPeople: incomingPeople.filter((item) => !existingPeople.includes(item)),
    removedPeople: existingPeople.filter((item) => !incomingPeople.includes(item)),
    rowsWithoutIdCard: summary.rowsWithoutIdCard,
    warnings,
    blockers,
    issues: parsed.issues
  }
}

/** 整月替换导入。已归档的月份不允许再导入。 */
export async function commitTemporaryPayrollImport(
  filePath: string,
  fallbackPeriod?: string
): Promise<TemporaryPayrollImportResult> {
  const parsed = await parseTemporaryPayrollWorkbook(filePath)
  const preview = await previewTemporaryPayrollImport(filePath, fallbackPeriod, parsed)
  if (preview.blockers.length) {
    throw new Error(`临时人员工资表不能导入：${preview.blockers.join('；')}`)
  }

  const { unitKey, unitCode, unitName } = await currentUnitKey()
  const { year, month } = splitPeriod(preview.period)
  const database = await getDatabase()

  const existing = await findCurrentPeriodRow(unitKey, preview.period)
  if (existing?.status === 'archived') {
    throw new Error(`${preview.period} 已归档，不能再导入；要改动请先撤销归档`)
  }

  const summary = summarizeTemporaryPayroll(parsed.rows)
  const nextVersionRow = await get<{ next: number }>(
    database,
    `SELECT COALESCE(MAX(import_version), 0) + 1 AS next FROM temporary_payroll_periods
     WHERE unit_key = ? AND year = ? AND month = ?`,
    [unitKey, year, month]
  )
  const importVersion = nextVersionRow?.next ?? 1

  await run(database, 'BEGIN IMMEDIATE')
  try {
    // 先让旧版本退位，部分唯一索引不允许同月存在两条 is_current。
    await run(
      database,
      `UPDATE temporary_payroll_periods SET is_current = 0, updated_at = CURRENT_TIMESTAMP
       WHERE unit_key = ? AND year = ? AND month = ? AND is_current = 1`,
      [unitKey, year, month]
    )
    const inserted = await runWithLastId(
      database,
      `INSERT INTO temporary_payroll_periods
         (unit_key, unit_code, unit_name, year, month, import_version, is_current, status,
          source_file_name, row_count, people_count, gross_pay, deduction_total, net_pay,
          employer_total, personal_tax, has_coverage_flags)
       VALUES (?, ?, ?, ?, ?, ?, 1, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        unitKey,
        unitCode,
        unitName,
        year,
        month,
        importVersion,
        basename(filePath),
        summary.rowCount,
        summary.peopleCount,
        summary.grossPay,
        summary.deductionTotal,
        summary.netPay,
        summary.employerTotal,
        summary.personalTax,
        parsed.hasCoverageFlags ? 1 : 0
      ]
    )
    for (const [index, row] of parsed.rows.entries()) {
      await insertRecord(
        inserted.lastId,
        row,
        parsed.basesByRow[index] ?? {},
        parsed.profilesByRow[index] ?? { department: '', bankAccount: '' }
      )
    }
    // 原始文件的绝对路径只留本机，不随业务数据包过机器。
    await run(
      database,
      'INSERT INTO temporary_payroll_local_files (period_id, role, absolute_path) VALUES (?, ?, ?)',
      [inserted.lastId, 'source', filePath]
    )
    await run(database, 'COMMIT')
    return {
      period: preview.period,
      importVersion,
      rowCount: summary.rowCount,
      peopleCount: summary.peopleCount,
      replacedVersion: existing?.import_version ?? 0
    }
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }
}

const PERSONAL_COLUMN: ReadonlyArray<[string, InsuranceItemKey]> = [
  ['pension_personal', 'pension-enterprise'],
  ['medical_basic_personal', 'medical-basic'],
  ['medical_large_personal', 'medical-large'],
  ['unemployment_personal', 'unemployment'],
  ['housing_personal', 'housing']
]

const EMPLOYER_COLUMN: ReadonlyArray<[string, InsuranceItemKey]> = [
  ['pension_employer', 'pension-enterprise'],
  ['medical_basic_employer', 'medical-basic'],
  ['medical_large_employer', 'medical-large'],
  ['unemployment_employer', 'unemployment'],
  ['injury_employer', 'injury'],
  ['maternity_employer', 'maternity'],
  ['housing_employer', 'housing']
]

const COVERAGE_COLUMN: ReadonlyArray<[string, CoverageFlagKey]> = [
  ['coverage_pension', 'pension'],
  ['coverage_medical', 'medical'],
  ['coverage_unemployment', 'unemployment'],
  ['coverage_injury', 'injury'],
  ['coverage_maternity', 'maternity'],
  ['coverage_housing', 'housing']
]

const coverageKnownMask = (row: TemporaryPayrollRow): number =>
  COVERAGE_COLUMN.reduce(
    (mask, [, key], index) => row.coverage[key] === undefined ? mask : mask | (1 << index),
    0
  )

const BASE_COLUMN: ReadonlyArray<[string, CoverageFlagKey]> = [
  ['base_pension', 'pension'],
  ['base_medical', 'medical'],
  ['base_unemployment', 'unemployment'],
  ['base_injury', 'injury'],
  ['base_maternity', 'maternity'],
  ['base_housing', 'housing']
]

async function insertRecord(
  periodId: number,
  row: TemporaryPayrollRow,
  bases: Partial<Record<CoverageFlagKey, number>>,
  profile: { department: string; bankAccount: string }
): Promise<void> {
  const database = await getDatabase()
  const totals = computeTemporaryPayrollRowTotals(row)
  const columns: Array<[string, unknown]> = [
    ['period_id', periodId],
    ['row_index', row.rowIndex],
    ['name', row.name],
    ['id_card', row.idCard],
    ['department', profile.department],
    ['bank_account', profile.bankAccount],
    ['basic_salary', row.earnings.basicSalary ?? 0],
    ['allowance', row.earnings.allowance ?? 0],
    ['performance', row.earnings.performance ?? 0],
    ['overtime', row.earnings.overtime ?? 0],
    ['other_salary', row.earnings.otherSalary ?? 0],
    ['back_pay', row.earnings.backPay ?? 0],
    ['gross_pay', totals.grossPay],
    ['personal_tax', row.otherDeductions.personalTax ?? 0],
    ['attendance_deduction', row.otherDeductions.attendanceDeduction ?? 0],
    ['back_deduction', row.otherDeductions.backDeduction ?? 0],
    ['other_deduction', row.otherDeductions.otherDeduction ?? 0],
    ['deduction_total', totals.deductionTotal],
    ['net_pay', totals.netPay],
    ['employer_total', totals.employerTotal],
    // 应发为零但有单位缴费的人：离职当月「仅缴社保」，必须留有位置。
    ['insurance_only', totals.grossPay === 0 && totals.employerTotal > 0 ? 1 : 0],
    ['coverage_known_mask', coverageKnownMask(row)],
    ['remark', row.remark ?? ''],
    ...PERSONAL_COLUMN.map(([column, key]) => [column, row.personalInsurance[key] ?? 0] as [string, unknown]),
    ...EMPLOYER_COLUMN.map(([column, key]) => [column, row.employerInsurance[key] ?? 0] as [string, unknown]),
    ...COVERAGE_COLUMN.map(([column, key]) => [column, row.coverage[key] ? 1 : 0] as [string, unknown]),
    ...BASE_COLUMN.map(([column, key]) => [column, bases[key] ?? 0] as [string, unknown])
  ]
  await run(
    database,
    `INSERT INTO temporary_payroll_records (${columns.map(([name]) => name).join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map(([, value]) => value)
  )
}

export async function listTemporaryPayrollPeriods(): Promise<TemporaryPayrollPeriodSummary[]> {
  await ensureSchema()
  const { unitKey } = await currentUnitKey()
  const database = await getDatabase()
  const rows = await all<Record<string, never>>(
    database,
    `SELECT year, month, import_version, status, source_file_name, row_count, people_count,
            gross_pay, deduction_total, net_pay, employer_total, personal_tax,
            salary_payment_status, insurance_payment_status, housing_payment_status, updated_at
     FROM temporary_payroll_periods
     WHERE unit_key = ? AND is_current = 1
     ORDER BY year DESC, month DESC`,
    [unitKey]
  )
  return rows.map((row: Record<string, never>) => {
    const value = row as unknown as Record<string, string | number>
    return {
      period: periodText(Number(value.year), Number(value.month)),
      year: Number(value.year),
      month: Number(value.month),
      importVersion: Number(value.import_version),
      status: String(value.status) as TemporaryPayrollStatus,
      sourceFileName: String(value.source_file_name ?? ''),
      rowCount: Number(value.row_count),
      peopleCount: Number(value.people_count),
      grossPay: Number(value.gross_pay),
      deductionTotal: Number(value.deduction_total),
      netPay: Number(value.net_pay),
      employerTotal: Number(value.employer_total),
      personalTax: Number(value.personal_tax),
      salaryPaymentStatus: String(value.salary_payment_status ?? 'unpaid'),
      insurancePaymentStatus: String(value.insurance_payment_status ?? 'unpaid'),
      housingPaymentStatus: String(value.housing_payment_status ?? 'unpaid'),
      updatedAt: String(value.updated_at ?? '')
    }
  })
}

/** 读某月当前版本的逐险种汇总，核对那一层要用。 */
export async function readTemporaryPayrollTotals(period: string): Promise<{
  found: boolean
  periodId: number
  personal: Partial<Record<InsuranceItemKey, number>>
  employer: Partial<Record<InsuranceItemKey, number>>
  headcount: Partial<Record<InsuranceItemKey, number>>
  personalTax: number
  peopleCount: number
}> {
  await ensureSchema()
  const { unitKey } = await currentUnitKey()
  const existing = await findCurrentPeriodRow(unitKey, period)
  const empty = {
    found: false,
    periodId: 0,
    personal: {},
    employer: {},
    headcount: {},
    personalTax: 0,
    peopleCount: 0
  }
  if (!existing) return empty

  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    'SELECT * FROM temporary_payroll_records WHERE period_id = ?',
    [existing.id]
  )
  const sum = (column: string): number =>
    Math.round(rows.reduce((total, row) => total + Number(row[column] ?? 0), 0) * 100) / 100

  const personal: Partial<Record<InsuranceItemKey, number>> = {}
  for (const [column, key] of PERSONAL_COLUMN) personal[key] = sum(column)
  const employer: Partial<Record<InsuranceItemKey, number>> = {}
  for (const [column, key] of EMPLOYER_COLUMN) employer[key] = sum(column)

  /**
   * 一行代表谁。**证件号码是选填的**，没填就退到姓名——和解析层 `personIdentity`
   * 同一口径。之前这里只统计非空证件号码，结果是「导入成功 1 人、核对显示 0 人，
   * 金额却照样算进去」。
   */
  const identityOf = (row: Record<string, unknown>): string => {
    const idCard = String(row.id_card ?? '').trim()
    if (idCard) return `id:${idCard}`
    const name = String(row.name ?? '').trim()
    return name ? `name:${name}` : ''
  }

  /**
   * 参保人数。有参保开关就以开关为准；**这份表没有开关时退回「该险种金额非零」**——
   * 与解析层 `isInsured` 的回退一致。不回退的话，没有开关的模板入库后开关全是 0，
   * 参保人数会变成零，人数关卡误报、大额医疗按人数推算也会漏算。
   */
  const headcount: Partial<Record<InsuranceItemKey, number>> = {}
  const coverageOf: ReadonlyArray<[InsuranceItemKey, string, number, readonly string[]]> = [
    ['pension-enterprise', 'coverage_pension', 0, ['pension_personal', 'pension_employer']],
    ['medical-basic', 'coverage_medical', 1, ['medical_basic_personal', 'medical_basic_employer']],
    ['medical-large', 'coverage_medical', 1, ['medical_large_personal', 'medical_large_employer']],
    ['unemployment', 'coverage_unemployment', 2, ['unemployment_personal', 'unemployment_employer']],
    ['injury', 'coverage_injury', 3, ['injury_employer']],
    ['maternity', 'coverage_maternity', 4, ['maternity_employer']],
    ['housing', 'coverage_housing', 5, ['housing_personal', 'housing_employer']]
  ]
  for (const [key, column, bit, amountColumns] of coverageOf) {
    const insured = new Set(
      rows
        .filter((row) => {
          const isKnown = (Number(row.coverage_known_mask ?? 0) & (1 << bit)) !== 0
          return isKnown
            ? Number(row[column] ?? 0) === 1
            : amountColumns.some((amount) => Number(row[amount] ?? 0) !== 0)
        })
        .map(identityOf)
    )
    insured.delete('')
    headcount[key] = insured.size
  }

  const people = new Set(rows.map(identityOf))
  people.delete('')
  return {
    found: true,
    periodId: existing.id,
    personal,
    employer,
    headcount,
    personalTax: sum('personal_tax'),
    peopleCount: people.size
  }
}

export async function setTemporaryPayrollStatus(period: string, status: TemporaryPayrollStatus): Promise<void> {
  await ensureSchema()
  const { unitKey } = await currentUnitKey()
  const { year, month } = splitPeriod(period)
  const database = await getDatabase()
  await run(
    database,
    `UPDATE temporary_payroll_periods SET status = ?, updated_at = CURRENT_TIMESTAMP
     WHERE unit_key = ? AND year = ? AND month = ? AND is_current = 1`,
    [status, unitKey, year, month]
  )
}

function basename(filePath: string): string {
  return String(filePath).split(/[\\/]/).pop() ?? ''
}
