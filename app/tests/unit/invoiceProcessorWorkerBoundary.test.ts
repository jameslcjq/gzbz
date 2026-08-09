import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { processInvoiceWithCache } from '../../src/main/reimbursement/services/invoiceProcessorFlow'
import type { InvoiceParseBundle } from '../../src/main/reimbursement/services/invoiceParsingWorkerCore'
import type { ItemResult } from '../../src/main/reimbursement/services/invoiceProcessor'

const FORBIDDEN_IN_WORKER =
  /invoiceProcessingCore|repositories|pendingFileStore|getDatabase|getDb\(|better-sqlite3|from ['"]electron['"]/

/** 顺着相对 import 递归收集后台进程真正会打包进去的源文件。 */
function collectReachableSources(entryPaths: string[]): Map<string, string> {
  const collected = new Map<string, string>()
  const queue = [...entryPaths]
  while (queue.length) {
    const current = queue.shift()!
    const resolved = resolveSourceFile(current)
    if (!resolved || collected.has(resolved)) continue
    const source = fs.readFileSync(resolved, 'utf8')
    collected.set(resolved, source)
    for (const specifier of readRelativeSpecifiers(source)) {
      queue.push(path.resolve(path.dirname(resolved), specifier))
    }
  }
  return collected
}

function resolveSourceFile(candidate: string): string | null {
  for (const suffix of ['', '.ts', '.tsx', '/index.ts']) {
    const target = `${candidate}${suffix}`
    if (fs.existsSync(target) && fs.statSync(target).isFile()) return target
  }
  return null
}

function readRelativeSpecifiers(source: string): string[] {
  const specifiers: string[] = []
  const pattern = /(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source))) specifiers.push(match[1])
  return specifiers
}

describe('发票后台识别边界', () => {
  it('后台进程及其全部依赖都不引用数据库、归档或 Electron 应用状态', () => {
    const workerPath = path.resolve('src/main/reimbursement/workers/invoiceProcessorWorker.ts')
    const sources = collectReachableSources([
      workerPath,
      path.resolve('src/main/reimbursement/services/invoiceParsingWorkerCore.ts')
    ])

    expect(sources.get(workerPath)).toContain('invoiceParsingWorkerCore')
    // 只扫这两个文件挡不住“别人往 invoiceParser 里加一句查库”，所以顺着依赖全扫。
    expect(sources.size).toBeGreaterThan(2)
    const offenders = [...sources.entries()]
      .filter(([, source]) => FORBIDDEN_IN_WORKER.test(source))
      .map(([file]) => path.relative(process.cwd(), file))
    expect(offenders).toEqual([])
  })

  it('打包产物里不含任何数据库代码', () => {
    const bundlePath = path.resolve('dist-electron/invoiceProcessorWorker.js')
    if (!fs.existsSync(bundlePath)) {
      // 未构建时跳过；构建后（含 CI 的 build 步骤）这条是最后一道闸门。
      expect(fs.existsSync(path.resolve('src/main/reimbursement/workers'))).toBe(true)
      return
    }
    const bundle = fs.readFileSync(bundlePath, 'utf8')
    expect(bundle).not.toContain('better-sqlite3')
    expect(bundle).not.toContain('统一数据库尚未初始化')
    expect(bundle).not.toMatch(/INSERT INTO invoice|FROM pending_files/)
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
