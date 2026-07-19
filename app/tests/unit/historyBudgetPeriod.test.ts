import { describe, expect, it } from 'vitest'
import {
  allocateActiveHousingSubsidy,
  birthDateFromIdCard,
  calculateRetiredHousingSubsidyAmount,
  defaultHistoryBudgetPeriod,
  genderFromIdCard,
  formatFiscalEffectivePeriod,
  formatHistoryBudgetPeriod,
  parseFiscalEffectivePeriod,
  parseHistoryBudgetPeriod,
  resolveHistoryBudgetCategoryLabel,
  resolveHistoryBudgetWorksheet
} from '../../src/shared/historyBudgetComparison'

describe('更新预算基准月份', () => {
  it('默认基准期间是上一年度 12 月', () => {
    expect(defaultHistoryBudgetPeriod(new Date(2026, 6, 16))).toEqual({ year: 2025, month: 12 })
    expect(defaultHistoryBudgetPeriod(new Date(2027, 0, 2))).toEqual({ year: 2026, month: 12 })
  })

  it('期间格式化与解析互逆', () => {
    expect(formatHistoryBudgetPeriod({ year: 2025, month: 12 })).toBe('2025-12')
    expect(formatHistoryBudgetPeriod({ year: 2026, month: 3 })).toBe('2026-03')
    expect(parseHistoryBudgetPeriod('2025-12')).toEqual({ year: 2025, month: 12 })
    expect(parseHistoryBudgetPeriod('2026-03')).toEqual({ year: 2026, month: 3 })
    expect(parseHistoryBudgetPeriod('2026-13')).toBeUndefined()
    expect(parseHistoryBudgetPeriod('202512')).toBeUndefined()
    expect(formatFiscalEffectivePeriod({ year: 2026, month: 3 })).toBe('202603')
    expect(parseFiscalEffectivePeriod('202512')).toEqual({ year: 2025, month: 12 })
    expect(parseFiscalEffectivePeriod('2025-12')).toBeUndefined()
    expect(parseFiscalEffectivePeriod('202513')).toBeUndefined()
  })

  it('退休房补按待遇标准加原住房补贴的20%见分进元', () => {
    expect(calculateRetiredHousingSubsidyAmount(5000, 600)).toBe(1120)
    expect(calculateRetiredHousingSubsidyAmount(5000.01, 600)).toBe(1121)
  })

  it('在职住房补贴按参加工作时间分流并写入上年发放额', () => {
    expect(allocateActiveHousingSubsidy(1940, '198908')).toEqual({
      oldEmployeeHousing: 1940,
      newEmployeeHousing: 0,
      previousHousing: 1940
    })
    expect(allocateActiveHousingSubsidy(1551, '2018-09')).toEqual({
      oldEmployeeHousing: 0,
      newEmployeeHousing: 1551,
      previousHousing: 1551
    })
    expect(allocateActiveHousingSubsidy(1800, '')).toEqual({
      previousHousing: 1800
    })
  })

  it('事业退休中“其他一”有金额的人员归入预算其他', () => {
    expect(resolveHistoryBudgetWorksheet('事业退休', { 其他一: 1050 })).toBe('预算其他')
    expect(resolveHistoryBudgetWorksheet('事业退休', { 其他一: '1,500' })).toBe('预算其他')
    expect(resolveHistoryBudgetWorksheet('事业退休', { 其他一: 0 })).toBe('预算退休')
    expect(resolveHistoryBudgetWorksheet('002事业', { 其他一: 0 })).toBe('预算在职')
    expect(resolveHistoryBudgetWorksheet('002事业', { 其他一: 800 })).toBe('预算在职')
  })

  it('工资类别名称优先取原始行 saltype_name/saltype_codename，代码兜底', () => {
    // salary_category 只是代码 "5"，真正的类别名称在 saltype_name 里
    expect(
      resolveHistoryBudgetCategoryLabel('5', { saltype_name: '事业退休', saltype_codename: '006事业退休' })
    ).toBe('事业退休')
    // 无 saltype_name 时回退到 saltype_codename
    expect(resolveHistoryBudgetCategoryLabel('5', { saltype_codename: '006事业退休' })).toBe('006事业退休')
    // 原始名称都取不到时回退到 salary_category
    expect(resolveHistoryBudgetCategoryLabel('事业退休', {})).toBe('事业退休')
    expect(resolveHistoryBudgetCategoryLabel('事业退休', undefined)).toBe('事业退休')
  })

  it('性别与出生日期由身份证推导，与预算表现有格式一致', () => {
    // 真实样例：第17位偶数→女，奇数→男；出生日期取 7~14 位（YYYYMMDD）
    expect(genderFromIdCard('321322198903100085')).toBe('女')
    expect(birthDateFromIdCard('321322198903100085')).toBe('19890310')
    expect(genderFromIdCard('321322198809250853')).toBe('男')
    expect(birthDateFromIdCard('321322198809250853')).toBe('19880925')
    // 末位 X 仍是合法身份证
    expect(genderFromIdCard('32082319700610202X')).toBe('女')
    expect(birthDateFromIdCard('32082319700610202X')).toBe('19700610')
    // 含空格、小写 x 需归一化
    expect(birthDateFromIdCard(' 32082319700610202x ')).toBe('19700610')
    // 非法身份证一律返回空串 → 调用方保留原值，绝不写脏数据
    for (const bad of ['', '123', '32132219890310008', '32132219890310008A']) {
      expect(genderFromIdCard(bad)).toBe('')
      expect(birthDateFromIdCard(bad)).toBe('')
    }
  })

  it('纯代码类别配合原始名称能正确归入预算退休/预算其他', () => {
    // 复现鲍俊峰：salary_category="5" 但 saltype_name="事业退休"，其他一=0 → 预算退休
    const label = resolveHistoryBudgetCategoryLabel('5', { saltype_name: '事业退休' })
    expect(label).toBe('事业退休')
    expect(resolveHistoryBudgetWorksheet(label, { 其他一: 0 })).toBe('预算退休')
    expect(resolveHistoryBudgetWorksheet(label, { 其他一: 1050 })).toBe('预算其他')
    // 在职批次（saltype_name="事业"）仍归预算在职
    const activeLabel = resolveHistoryBudgetCategoryLabel('事业', { saltype_name: '事业' })
    expect(resolveHistoryBudgetWorksheet(activeLabel, { 其他一: 0 })).toBe('预算在职')
  })
})
