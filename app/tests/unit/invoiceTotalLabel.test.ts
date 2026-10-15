import { expect, it } from 'vitest'
import { extractFieldsFromText } from '../../src/main/reimbursement/services/invoiceParser/patterns'
const parse = (text: string) => extractFieldsFromText(`普通发票\n发票号码:00000001\n开票日期:2026年10月01日\n${text}`, 'pdf')
it.each(['', '\n备注:合同总金额 ¥5000.00，本次结算100元', '\n备注:押金 ¥20.00'])('R-GZ-20261014-41: remarks cannot replace the labelled total: %s', (remark) => {
  expect(parse(`价税合计(大写)壹佰圆整\n(小写) ¥100.00${remark}`).totalAmount).toBe('100.00')
})
it('R-GZ-20261014-41: amount on the next line is accepted', () => {
  expect(parse('价税合计(小写)\n￥100.00\n备注:合同金额￥5000.00').totalAmount).toBe('100.00')
})
it('R-GZ-20261014-41: a missing labelled value cannot borrow a remark amount', () => {
  expect(parse('价税合计(小写)\n备注:合同金额￥5000.00').totalAmount).toBeUndefined()
})
it('R-GZ-20261014-41: conflicting uppercase and lowercase totals require review', () => {
  expect(parse('价税合计(大写)壹佰圆整\n(小写)￥200.00').totalAmount).toBeUndefined()
})
