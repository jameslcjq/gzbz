import { describe, expect, it } from 'vitest'
import {
  defaultHistoryBudgetPeriod,
  formatHistoryBudgetPeriod,
  parseHistoryBudgetPeriod
} from '../../src/shared/historyBudgetComparison'

describe('history budget period helpers', () => {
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
  })
})
