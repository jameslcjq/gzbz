import { describe, expect, it } from 'vitest'
import { isRecentSalaryBackPending } from '../../src/main/services/exchange/salaryExportBackState'

describe('isRecentSalaryBackPending：SQLite UTC 时间', () => {
  it('把无时区的 SQLite CURRENT_TIMESTAMP 按 UTC 解析', () => {
    const now = Date.UTC(2026, 6, 16, 0, 5, 0)
    expect(isRecentSalaryBackPending('2026-07-16 00:00:00', now)).toBe(true)
  })

  it('超过十分钟不再视为并发处理中', () => {
    const now = Date.UTC(2026, 6, 16, 0, 11, 0)
    expect(isRecentSalaryBackPending('2026-07-16 00:00:00', now)).toBe(false)
  })
})
