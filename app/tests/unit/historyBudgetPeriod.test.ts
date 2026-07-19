import { describe, expect, it } from 'vitest'
import {
  allocateActiveHousingSubsidy,
  calculateRetiredHousingSubsidyAmount,
  defaultHistoryBudgetPeriod,
  formatFiscalEffectivePeriod,
  formatHistoryBudgetPeriod,
  parseFiscalEffectivePeriod,
  parseHistoryBudgetPeriod,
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
})
