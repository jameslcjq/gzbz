import { describe, expect, it } from 'vitest'
import { hasInvoiceDedupCover, normalizeInvoiceDate, parseInvoiceDate } from '../../src/shared/invoiceDate'

// 基准日固定，否则"未来日期"这条用例明天就会变色。
const TODAY = new Date(2026, 8, 19) // 2026-09-19

describe('开票日期录入规范化', () => {
  it('8 位数字是主力录入方式', () => {
    expect(normalizeInvoiceDate('20260915', TODAY)).toBe('2026-09-15')
    expect(normalizeInvoiceDate(20260915, TODAY)).toBe('2026-09-15')
  })

  it('常见写法一并认，免得两个录入口对"合法"有不同看法', () => {
    for (const input of ['2026-09-15', '2026/9/15', '2026.9.15', '2026年9月15日', ' 2026-09-15 ']) {
      expect(normalizeInvoiceDate(input, TODAY), input).toBe('2026-09-15')
    }
  })

  it('Excel 的日期单元格：Date 对象与序列号都要认', () => {
    expect(normalizeInvoiceDate(new Date(2026, 8, 15), TODAY)).toBe('2026-09-15')
    // 46280 = 2026-09-15（以 1899-12-30 为原点）
    expect(normalizeInvoiceDate(46280, TODAY)).toBe('2026-09-15')
  })

  it('认不出来就返回 undefined，绝不猜', () => {
    // 猜错的日期比没有日期更坏：它会让查重给出错误的"不重复"结论。
    for (const input of ['九月十五', '2026-9', 'abc', '15/09/2026']) {
      expect(normalizeInvoiceDate(input, TODAY), input).toBeUndefined()
    }
  })

  it('日历上不存在的日期要挡住', () => {
    const result = parseInvoiceDate('20260230', TODAY)
    expect(result.ok).toBe(false)
    expect(result.ok === false && result.reason).toBe('invalid-calendar')
    expect(parseInvoiceDate('20261301', TODAY).ok).toBe(false)
  })

  it('年份敲错（1026）与未来日期都要挡住', () => {
    expect(parseInvoiceDate('10260915', TODAY).ok === false && parseInvoiceDate('10260915', TODAY).reason)
      .toBe('too-old')
    const future = parseInvoiceDate('20261001', TODAY)
    expect(future.ok).toBe(false)
    expect(future.ok === false && future.reason).toBe('future')
    // 当天本身是允许的
    expect(normalizeInvoiceDate('20260919', TODAY)).toBe('2026-09-19')
  })

  it('空值单独给一个 reason，界面才能区分"没填"和"填错了"', () => {
    for (const input of ['', '   ', null, undefined]) {
      const result = parseInvoiceDate(input, TODAY)
      expect(result.ok).toBe(false)
      expect(result.ok === false && result.reason, String(input)).toBe('empty')
    }
  })

  it('有没有开票日期 == 有没有查重保护', () => {
    expect(hasInvoiceDedupCover('2026-09-15')).toBe(true)
    expect(hasInvoiceDedupCover('')).toBe(false)
    expect(hasInvoiceDedupCover(null)).toBe(false)
    expect(hasInvoiceDedupCover('   ')).toBe(false)
  })
})
