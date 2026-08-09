import { describe, expect, it } from 'vitest'
import { extractFieldsFromText } from '../../src/main/reimbursement/services/invoiceParser/patterns'

describe('数电票购买方和销售方分段', () => {
  it('竖排标签不会导致把购买单位误当成销售方', () => {
    const fields = extractFieldsFromText(
      [
        '发票号码:26327000000554818820',
        '开票日期:2026年04月20日',
        '电子发票(普通发票)',
        '价税合计(小写) ¥226.00',
        '购',
        '买',
        '方',
        '信',
        '息',
        '名称:甲学校',
        '统一社会信用代码/纳税人识别号:123456789012345678',
        '销',
        '售',
        '方',
        '信',
        '息',
        '名称:乙供电公司',
        '统一社会信用代码/纳税人识别号:913213227040282559',
        '备注:测试',
        '开票人:张三',
      ].join('\n'),
      'pdf'
    )

    expect(fields.buyerName).toBe('甲学校')
    expect(fields.sellerName).toBe('乙供电公司')
    expect(fields.payee).toBe('乙供电公司')
  })
})
