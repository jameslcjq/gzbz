import { describe, expect, it } from 'vitest'
import {
  formatCutoverPeriod,
  integratedImportRole,
  isLocalMasterPeriod,
  nextPeriod,
  normalizeCutoverPeriodSetting,
  parseCutoverPeriod
} from '../../src/shared/localMasterCutover'
import {
  reconcileSalaryRows,
  sameReconcileValue,
  summarizeReconcile,
  type ReconcileRow
} from '../../src/shared/salaryReconcile'

// 本地主本改造 · 阶段 2 回归。
// 切换开关是整个改造的回退保险：未设置时必须完全等同改造前行为。

describe('切换月开关', () => {
  it('未设置切换月时，任何期间都不进入本地主本模式（保持改造前行为）', () => {
    expect(parseCutoverPeriod(undefined)).toBeUndefined()
    expect(parseCutoverPeriod('')).toBeUndefined()
    expect(isLocalMasterPeriod({ year: 2026, month: 8 }, undefined)).toBe(false)
    // ★关键：未设置时一体化导出仍直落，绝不变成比对
    expect(integratedImportRole({ year: 2026, month: 8 }, undefined)).toBe('import')
  })

  it('非法切换月一律按未设置处理', () => {
    for (const bad of ['2026', '202613', '202600', 'abc', '19991', '2026-08']) {
      expect(parseCutoverPeriod(bad), bad).toBeUndefined()
    }
  })

  it('保存设置时只接受6位年月，空值仍可关闭开关', () => {
    expect(normalizeCutoverPeriodSetting(' 202608 ')).toBe('202608')
    expect(normalizeCutoverPeriodSetting('')).toBe('')
    expect(normalizeCutoverPeriodSetting(undefined)).toBe('')
    expect(() => normalizeCutoverPeriodSetting('2026-08')).toThrow('6位年月')
    expect(() => normalizeCutoverPeriodSetting('202613')).toThrow('6位年月')
  })

  it('切换月当月及以后进入本地主本，之前保持旧行为', () => {
    const cutover = parseCutoverPeriod('202608')
    expect(cutover).toEqual({ year: 2026, month: 8 })
    expect(isLocalMasterPeriod({ year: 2026, month: 7 }, cutover)).toBe(false)
    expect(isLocalMasterPeriod({ year: 2026, month: 8 }, cutover)).toBe(true)
    expect(isLocalMasterPeriod({ year: 2026, month: 9 }, cutover)).toBe(true)
    expect(isLocalMasterPeriod({ year: 2027, month: 1 }, cutover)).toBe(true)
    expect(isLocalMasterPeriod({ year: 2025, month: 12 }, cutover)).toBe(false)
  })

  it('导出角色随切换月翻转', () => {
    const cutover = parseCutoverPeriod('202608')
    expect(integratedImportRole({ year: 2026, month: 7 }, cutover)).toBe('import')
    expect(integratedImportRole({ year: 2026, month: 8 }, cutover)).toBe('reconcile')
  })

  it('月份滚动跨年正确', () => {
    expect(nextPeriod({ year: 2026, month: 7 })).toEqual({ year: 2026, month: 8 })
    expect(nextPeriod({ year: 2026, month: 12 })).toEqual({ year: 2027, month: 1 })
    expect(formatCutoverPeriod({ year: 2026, month: 8 })).toBe('202608')
  })
})

function row(idCard: string, name: string, values: Record<string, unknown>): ReconcileRow {
  return { idCard, name, values }
}

const LOCAL: ReconcileRow[] = [
  row('320823196110010817', '鲍俊峰', { 岗位工资: 2669, 薪级工资: 1033, 实发合计: 3702 }),
  row('321322198903100085', '金玲', { 岗位工资: 2935, 薪级工资: 1980, 实发合计: 4915 })
]

describe('月结验收比对', () => {
  it('完全一致时可放行封存', () => {
    const result = reconcileSalaryRows(LOCAL, LOCAL.map((r) => ({ ...r })))
    expect(result.consistent).toBe(true)
    expect(result.matched).toBe(2)
    expect(result.diffs).toHaveLength(0)
    expect(summarizeReconcile(result)).toContain('可以封存')
  })

  it('金额不一致能逐字段指出', () => {
    const integrated = [
      row('320823196110010817', '鲍俊峰', { 岗位工资: 2669, 薪级工资: 1033, 实发合计: 3702 }),
      row('321322198903100085', '金玲', { 岗位工资: 2935, 薪级工资: 1980, 实发合计: 4900 })
    ]
    const result = reconcileSalaryRows(LOCAL, integrated)
    expect(result.consistent).toBe(false)
    expect(result.valueDiff).toBe(1)
    const diff = result.diffs.find((d) => d.name === '金玲')!
    expect(diff.kind).toBe('value-diff')
    expect(diff.fields).toEqual([{ field: '实发合计', localValue: '4915', integratedValue: '4900' }])
  })

  it('缺人/多人两个方向都能识别', () => {
    const integrated = [
      LOCAL[0],
      row('320000199001010000', '新来的', { 岗位工资: 1000, 薪级工资: 500, 实发合计: 1500 })
    ]
    const result = reconcileSalaryRows(LOCAL, integrated)
    expect(result.localOnly).toBe(1)
    expect(result.integratedOnly).toBe(1)
    expect(result.diffs.find((d) => d.name === '金玲')?.kind).toBe('local-only')
    expect(result.diffs.find((d) => d.name === '新来的')?.kind).toBe('integrated-only')
    const summary = summarizeReconcile(result)
    expect(summary).toContain('本地有、一体化无')
    expect(summary).toContain('一体化有、本地无')
  })

  it('金额容差吸收四舍五入，但真实差额仍报出', () => {
    expect(sameReconcileValue(3702, '3702.00')).toBe(true)
    expect(sameReconcileValue(3702, 3702.004)).toBe(true)
    expect(sameReconcileValue('1,670.00', 1670)).toBe(true)
    expect(sameReconcileValue(3702, 3702.01)).toBe(false)
    expect(sameReconcileValue('汉族', ' 汉族 ')).toBe(true)
    expect(sameReconcileValue('汉族', '回族')).toBe(false)
  })

  it('一体化没有的本地扩展列不算差异', () => {
    const local = [row('320823196110010817', '鲍俊峰', { 岗位工资: 2669, 本地备注: '仅本地有' })]
    const integrated = [row('320823196110010817', '鲍俊峰', { 岗位工资: 2669 })]
    expect(reconcileSalaryRows(local, integrated).consistent).toBe(true)
  })

  it('证件号码大小写与空格不影响配对', () => {
    const local = [row(' 32082319700610202x ', '马玉英', { 岗位工资: 100 })]
    const integrated = [row('32082319700610202X', '马玉英', { 岗位工资: 100 })]
    const result = reconcileSalaryRows(local, integrated)
    expect(result.matched).toBe(1)
    expect(result.consistent).toBe(true)
  })
})
