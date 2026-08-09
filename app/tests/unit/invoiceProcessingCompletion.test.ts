import { describe, expect, it, vi } from 'vitest'
import type { InvoiceParseBundle } from '../../src/main/reimbursement/services/invoiceParsingWorkerCore'

const mocks = vi.hoisted(() => ({
  insert: vi.fn(() => 77),
  findById: vi.fn((id: number) => ({ id, invoice_no: '26327000000554818820' })),
  cache: vi.fn()
}))

vi.mock('../../src/main/reimbursement/services/invoiceDedup', () => ({
  findHardDuplicate: () => null,
  findSoftDuplicate: () => null,
  normalizeBlanksForInsert: (value: unknown) => value
}))

vi.mock('../../src/main/reimbursement/services/invoiceFileUtils', () => ({
  archiveAndRename: async () => ({
    success: true,
    archivedPath: 'D:\\temp\\archived.pdf',
    hash: 'hash-1'
  }),
  quarantineFile: vi.fn(),
  removeFromWatchDir: vi.fn()
}))

vi.mock('../../src/main/reimbursement/repositories', () => ({
  repos: { invoice: { insert: mocks.insert, findById: mocks.findById } }
}))

vi.mock('../../src/main/reimbursement/db/client', () => ({
  getDb: () => ({ prepare: () => ({ all: () => [], get: () => undefined }) })
}))

vi.mock('../../src/main/reimbursement/services/pendingFileStore', () => ({
  findInvoiceOcrResultCache: () => undefined,
  findOcrResultCache: () => undefined,
  removePendingFileRecord: vi.fn(),
  saveOcrResultCache: mocks.cache,
  savePendingFile: vi.fn()
}))

vi.mock('../../src/main/reimbursement/services/invoiceClassifier', () => ({
  classifyInvoice: vi.fn(),
  matchPayee: () => ({ status: 'none' })
}))

import { completeParsedInvoiceFile } from '../../src/main/reimbursement/services/invoiceProcessingCore'

describe('独立后台识别结果回到主进程后保存', () => {
  it('结构化发票走查重、归档并通过主进程数据入口入库', async () => {
    const parsed: InvoiceParseBundle = {
      filePath: 'D:\\temp\\invoice.pdf',
      fileHash: 'hash-1',
      fileSize: 100,
      parsedFields: {
        sellerName: '国网江苏省电力有限公司',
        invoiceNo: '26327000000554818820',
        totalAmount: '226.00'
      },
      mismatchFields: [],
      steps: [{ step: 'pdf', status: 'success', fields: {} }],
      invoiceData: {
        seller_name: '国网江苏省电力有限公司',
        invoice_no: '26327000000554818820',
        invoice_date: '2026-04-20',
        total_amount: 226
      },
      qrFields: {},
      qrSuccess: false,
      structuredParseSucceeded: true
    }

    const result = await completeParsedInvoiceFile(parsed)

    expect(result.status).toBe('auto-saved')
    expect(result.invoiceId).toBe(77)
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.insert.mock.calls[0][0]).toMatchObject({
      file_path: 'D:\\temp\\archived.pdf',
      file_hash: 'hash-1',
      total_amount: 226
    })
    expect(mocks.cache).toHaveBeenCalledTimes(1)
  })
})
