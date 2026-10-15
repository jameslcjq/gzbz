import { describe, expect, it } from 'vitest'
import { isSameCachedInvoiceFile } from '../../src/main/reimbursement/services/invoiceCacheIdentity'

describe('R-GZ-20261014-40 发票路径缓存内容校验', () => {
  it('只在缓存哈希与当前文件哈希一致时复用', () => {
    expect(isSameCachedInvoiceFile('same', 'same')).toBe(true)
    expect(isSameCachedInvoiceFile('old', 'new')).toBe(false)
    expect(isSameCachedInvoiceFile('', 'new')).toBe(false)
    expect(isSameCachedInvoiceFile('old', null)).toBe(false)
  })
})
