import { describe, expect, it } from 'vitest'
import {
  extractMobileProxyPayeeName,
  resolveMobileVendorPayeeName,
} from '../../src/main/reimbursement/services/mobileInvoicePayee'

describe('手机扫码代开发票收款人提取', () => {
  const verifyResult = {
    data: {
      info: {
        notes: '代开企业税号:320000199602250000 代开企业名称:测试收款人\r\n涂料装修',
      },
    },
  }

  it('从查验备注中的代开企业名称提取实际收款人', () => {
    expect(extractMobileProxyPayeeName(verifyResult)).toBe('测试收款人')
  })

  it('对公入库时优先使用代开企业名称，未命中时回退销方名称', () => {
    expect(resolveMobileVendorPayeeName({ seller_name: '国家税务总局某县税务局第一税务分局(自助代开)' }, verifyResult))
      .toBe('测试收款人')
    expect(resolveMobileVendorPayeeName({ seller_name: '普通销售方' }, { data: { info: { notes: '普通备注' } } }))
      .toBe('普通销售方')
  })
})
