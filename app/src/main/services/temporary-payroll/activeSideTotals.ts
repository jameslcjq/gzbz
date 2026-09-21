import { all, getDatabase } from '../../db/connection'
import { num, roundMoney } from '../monthly-payroll/monthlyPayrollUtils'
import { resolveCurrentSalaryPeriod } from '../localSalaryCycle'
import { historyUnitKey } from '../historySalary'
import { readUnitSettings } from '../unitSettings'
import type { InsuranceItemKey } from '../../../shared/temporaryPayroll'

/**
 * 在职人员那一侧的个人代扣与人数，按期间取。
 *
 * 取数来源随期间走，这是「工资看期间」的直接后果：
 *
 *   - 期间就是三张表当前停的那个月 → 读 `在职工资`；
 *   - 更早的月份 → 读 `历史工资信息表`（三张表只留当月，月结后已经结转过去了）。
 *
 * **医疗只给合并值。** `在职工资` 的「医疗保险」字段本身就是基本医疗与大额医疗合在一起的
 * 一个数，没有任何字段能把它拆开。想按人数 × 单价去拆是错的——大额的每人单价是该期
 * 该地的计费标准，不是常数。所以这里如实返回合并值，由核对那层按合并口径比。
 */
export interface ActiveSideTotals {
  /** 数据来自哪儿，写进核对结果，界面要如实标注。 */
  source: 'current-tables' | 'history'
  /** 在职工资行数（人数关卡用）。 */
  rowCount: number
  /** 逐险种个人代扣。医疗不在这里，见 medicalPersonalMerged。 */
  personal: Partial<Record<InsuranceItemKey, number>>
  /** 基本医疗 + 大额医疗的个人代扣合计，拆不开。 */
  medicalPersonalMerged: number
  /** 住房公积金个人。社保申报文件不含公积金，另走公积金汇缴核对。 */
  housingPersonal: number
  /** 当月个人所得税合计。 */
  personalTax: number
  /** 证件号码集合，用于与临时人员查重。 */
  idCards: string[]
  /** 姓名集合。临时表没填证件号码时只能按姓名比，重名区分不了。 */
  names: string[]
}

type ActiveRow = Record<string, unknown>

export async function loadActiveSideTotals(period: string): Promise<ActiveSideTotals> {
  const current = await resolveCurrentSalaryPeriod()
  const currentText = `${current.year}-${String(current.month).padStart(2, '0')}`
  return currentText === period ? await loadFromCurrentTables() : await loadFromHistory(period)
}

async function loadFromCurrentTables(): Promise<ActiveSideTotals> {
  const database = await getDatabase()
  const rows = await all<ActiveRow>(
    database,
    `SELECT 证件号码, 姓名, 养老保险缴费, 职业年金缴费, 医疗保险, 失业保险, 公积金, 当月个人所得税
     FROM 在职工资`
  )
  return summarize(rows, 'current-tables')
}

async function loadFromHistory(period: string): Promise<ActiveSideTotals> {
  const [year, month] = period.split('-').map((part) => Number(part))
  const unit = await readUnitSettings()
  const database = await getDatabase()
  const rows = await all<{ values_json: string }>(
    database,
    `SELECT r.values_json
     FROM history_salary_records r
     JOIN history_salary_periods p ON p.id = r.period_id
     WHERE p.unit_key = ? AND p.year = ? AND p.month = ? AND r.salary_type_id = 'local-active'`,
    [historyUnitKey(unit.unitImportCode, unit.unitFullName), year, month]
  )
  return summarize(
    rows.map((row) => safeParse(row.values_json)),
    'history'
  )
}

function safeParse(value: string): ActiveRow {
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as ActiveRow) : {}
  } catch {
    return {}
  }
}

function summarize(rows: readonly ActiveRow[], source: ActiveSideTotals['source']): ActiveSideTotals {
  const sum = (field: string): number => roundMoney(rows.reduce((total, row) => total + num(row[field]), 0))
  const idCards = rows
    .map((row) => String(row['证件号码'] ?? '').replace(/\s/g, '').toUpperCase())
    .filter(Boolean)
  const names = rows.map((row) => String(row['姓名'] ?? '').trim()).filter(Boolean)
  return {
    source,
    rowCount: rows.length,
    personal: {
      'pension-institution': sum('养老保险缴费'),
      annuity: sum('职业年金缴费'),
      unemployment: sum('失业保险')
    },
    medicalPersonalMerged: sum('医疗保险'),
    housingPersonal: sum('公积金'),
    personalTax: sum('当月个人所得税'),
    idCards,
    names
  }
}
