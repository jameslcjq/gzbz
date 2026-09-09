import { describe, expect, it } from 'vitest'
import {
  defaultInvoiceSubjectSummary,
  shouldReplaceInvoiceSubjectSummary
} from '../../src/shared/invoiceSubjectSummary'

describe('新增发票科目摘要', () => {
  it('为科目生成默认摘要', () => {
    expect(defaultInvoiceSubjectSummary('办公费')).toBe('支付办公费')
    expect(defaultInvoiceSubjectSummary('')).toBe('')
  })

  it('空摘要和旧科目默认摘要会跟随科目变化', () => {
    expect(shouldReplaceInvoiceSubjectSummary('', '', '办公费')).toBe(true)
    expect(shouldReplaceInvoiceSubjectSummary('支付办公费', '办公费', '维修（护）费')).toBe(true)
    expect(shouldReplaceInvoiceSubjectSummary('采购办公用品', '办公费', '维修（护）费', '采购办公用品')).toBe(true)
  })

  it('人工修改的摘要在切换科目时保持不变', () => {
    expect(shouldReplaceInvoiceSubjectSummary('支付打印纸款', '办公费', '维修（护）费', '采购办公用品')).toBe(false)
  })
})
