import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { processInvoiceWithCache } from '../../src/main/reimbursement/services/invoiceProcessorFlow'
import type { InvoiceParseBundle } from '../../src/main/reimbursement/services/invoiceParsingWorkerCore'
import type { ItemResult } from '../../src/main/reimbursement/services/invoiceProcessor'

describe('发票后台识别边界', () => {
  it('后台进程源码不引用数据库、归档或 Electron 应用状态', () => {
    const workerSource = fs.readFileSync(
      path.resolve('src/main/reimbursement/workers/invoiceProcessorWorker.ts'),
      'utf8'
    )
    const parsingSource = fs.readFileSync(
      path.resolve('src/main/reimbursement/services/invoiceParsingWorkerCore.ts'),
      'utf8'
    )
    const combined = `${workerSource}\n${parsingSource}`

    expect(workerSource).toContain('invoiceParsingWorkerCore')
    expect(combined).not.toMatch(/invoiceProcessingCore|repositories|pendingFileStore|getDatabase|getDb\(|from ['"]electron['"]/)
  })

  it('缓存命中时直接返回，不重复读取和解析发票', async () => {
    const cached: ItemResult = {
      filePath: 'cached.pdf',
      status: 'manual-needed',
      reason: '已有识别结果（缓存）',
    }
    const parse = vi.fn<() => Promise<InvoiceParseBundle>>()
    const complete = vi.fn<() => Promise<ItemResult>>()

    const result = await processInvoiceWithCache('cached.pdf', {
      lookupCached: async () => cached,
      parse,
      complete,
    })

    expect(result).toBe(cached)
    expect(parse).not.toHaveBeenCalled()
    expect(complete).not.toHaveBeenCalled()
  })
})
