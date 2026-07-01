import { describe, expect, it } from 'vitest'
import { splitBankAccount } from '../../src/shared/invoiceRules'

describe('invoiceRules.splitBankAccount', () => {
  it('按银行账号标签截断开户行', () => {
    expect(splitBankAccount('销方开户银行：中国农业银行股份有限公司沭阳扎下支行 银行账号：10502201040004068'))
      .toEqual({
        bank: '中国农业银行股份有限公司沭阳扎下支行',
        account: '10502201040004068',
      })
  })

  it('兼容开户行后直接跟账号的格式', () => {
    expect(splitBankAccount('中国农业银行股份有限公司沭阳扎下支行 1050 2201 0400 04068'))
      .toEqual({
        bank: '中国农业银行股份有限公司沭阳扎下支行',
        account: '10502201040004068',
      })
  })
})
