import { describe, expect, it } from 'vitest'
import { historyPeriodWriteRejection, historySalaryFieldDisplayValue } from '../../src/shared/historySalary'
import { resolveHistoryBudgetCategoryLabel, resolveHistoryBudgetWorksheet } from '../../src/shared/historyBudgetComparison'
import type { HistorySalaryFieldColumn, HistorySalaryRecord } from '../../src/shared/historySalary'

// 本地主本改造 · 阶段 1 回归。
//
// 本地三张表的快照没有一体化内部字段（hold/sf/saltype 等原始列），因此必须验证
// docs/raw_json消费者盘点.md 里认定的两条兜底确实成立，否则历史页会整片空白、
// 预算归类会误判：
//   1. 展示层 historySalaryFieldDisplayValue 的「rawValues[code] → values[列名]」回退；
//   2. 预算归类 resolveHistoryBudgetCategoryLabel 的「saltype_name → salary_category」回退。

/** 复刻 localSalarySnapshot 的映射：code 取本地列名，values 以字段名为键。 */
function buildLocalSnapshotRecord(row: Record<string, unknown>): {
  record: HistorySalaryRecord
  columns: HistorySalaryFieldColumn[]
} {
  const columns: HistorySalaryFieldColumn[] = Object.keys(row).map((name, index) => ({
    code: name,
    name,
    order: index,
    raw: {}
  }))
  const values: Record<string, unknown> = {}
  const rawValues: Record<string, unknown> = {}
  for (const name of Object.keys(row)) {
    values[name] = row[name]
    rawValues[name] = row[name]
  }
  const record = {
    id: 1,
    year: 2026,
    month: 7,
    salaryTypeId: 'local-retired',
    salaryCategory: String(row['工资类别名称'] ?? ''),
    batchId: '1',
    batchName: '[001]工资',
    unitCode: '019052',
    unitName: '某某小学',
    name: String(row['姓名'] ?? ''),
    idCard: String(row['证件号码'] ?? ''),
    values,
    rawValues,
    fieldColumns: columns,
    rawComplete: true
  } as unknown as HistorySalaryRecord
  return { record, columns }
}

const LOCAL_ROW = {
  单位编码: '019052',
  单位名称: '某某小学',
  工资类别名称: '006事业退休',
  业务年度: 2026,
  月份: 7,
  姓名: '鲍俊峰',
  证件号码: '320823196110010817',
  住房补贴: 320,
  其他一: 0,
  应发工资小计: 1670
}

describe('本地快照映射：无一体化原始字段时的兜底', () => {
  it('展示层能取到每一列的值（rawValues 命中，且与 values 一致）', () => {
    const { record, columns } = buildLocalSnapshotRecord(LOCAL_ROW)
    for (const column of columns) {
      const shown = historySalaryFieldDisplayValue(record, column)
      expect(shown, `列 ${column.name} 不应为空`).not.toBe('')
    }
    expect(historySalaryFieldDisplayValue(record, columns.find((c) => c.name === '姓名')!)).toBe('鲍俊峰')
  })

  it('即使 rawValues 整体缺失，也能回退到 values[列名]', () => {
    const { record, columns } = buildLocalSnapshotRecord(LOCAL_ROW)
    const stripped = { ...record, rawValues: {} } as HistorySalaryRecord
    const nameColumn = columns.find((c) => c.name === '姓名')!
    const housingColumn = columns.find((c) => c.name === '住房补贴')!
    expect(historySalaryFieldDisplayValue(stripped, nameColumn)).toBe('鲍俊峰')
    expect(historySalaryFieldDisplayValue(stripped, housingColumn)).not.toBe('')
  })

  it('预算归类靠 salary_category 回退，无 saltype_name 也能判对', () => {
    const { record } = buildLocalSnapshotRecord(LOCAL_ROW)
    // 本地快照没有 saltype_name / saltype_codename
    const label = resolveHistoryBudgetCategoryLabel(record.salaryCategory, record.rawValues)
    expect(label).toBe('006事业退休')
    expect(resolveHistoryBudgetWorksheet(label, { 其他一: 0 })).toBe('预算退休')
    // 其他一有金额时仍按既有规则拆到预算其他
    expect(resolveHistoryBudgetWorksheet(label, { 其他一: 1050 })).toBe('预算其他')
  })

  it('在职类别的本地快照归入预算在职', () => {
    const { record } = buildLocalSnapshotRecord({ ...LOCAL_ROW, 工资类别名称: '002事业' })
    const label = resolveHistoryBudgetCategoryLabel(record.salaryCategory, record.rawValues)
    expect(resolveHistoryBudgetWorksheet(label, { 其他一: 0 })).toBe('预算在职')
  })
})

describe('历史工资写入门禁：本地主本不被覆盖、封存月只读', () => {
  it('新月份任何来源都可写入', () => {
    expect(historyPeriodWriteRejection(undefined, 'local')).toBeUndefined()
    expect(historyPeriodWriteRejection(undefined, 'integrated')).toBeUndefined()
  })

  it('★核心陷阱：本地快照月份不得被一体化同步覆盖', () => {
    const local = { snapshotSource: 'local' as const, sealed: false }
    expect(historyPeriodWriteRejection(local, 'integrated')).toBe('local-owned')
    // 本地自己重做快照是允许的
    expect(historyPeriodWriteRejection(local, 'local')).toBeUndefined()
  })

  it('一体化来源的月份可被一体化重新同步（保持现状行为）', () => {
    const integrated = { snapshotSource: 'integrated' as const, sealed: false }
    expect(historyPeriodWriteRejection(integrated, 'integrated')).toBeUndefined()
    expect(historyPeriodWriteRejection(integrated, 'local')).toBeUndefined()
  })

  it('已封存月份一律只读，两种来源都拒绝', () => {
    for (const source of ['integrated', 'local'] as const) {
      expect(historyPeriodWriteRejection({ snapshotSource: source, sealed: true }, 'integrated')).toBe('sealed')
      expect(historyPeriodWriteRejection({ snapshotSource: source, sealed: true }, 'local')).toBe('sealed')
    }
  })
})
