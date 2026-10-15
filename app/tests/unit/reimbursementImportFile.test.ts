import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { resolve } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const outputRoot = mkdtempSync(join(tmpdir(), 'gzbz-reimbursement-import-'))

vi.mock('../../src/main/reimbursement/paths', () => ({
  getUniqueReimbursementExportPath: (fileName: string) => {
    const ext = extname(fileName)
    const stem = basename(fileName, ext)
    let candidate = join(outputRoot, fileName)
    let index = 2
    while (existsSync(candidate)) {
      candidate = join(outputRoot, `${stem}(${index})${ext}`)
      index += 1
    }
    return candidate
  }
}))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => ({}) }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({ getSetting: () => '' }))

import { writeImportWorkbook } from '../../src/main/reimbursement/services/reimbursementPackage'

afterAll(() => rmSync(outputRoot, { recursive: true, force: true }))

/**
 * 报账导入表的落盘与复用。
 *
 * 1. 「数据输出」平铺、不覆盖：确认前重新生成拿到同一个批次号，原来固定写
 *    `报账导入_批次号.xlsx` 会直接覆盖上一份。
 * 2. 只认本机记下的 import_path：原来记录里没有路径时，会去目录里按批次号猜文件名。
 *    本机留着一份同号未确认的草稿、另一台机器又用同一个批次号确认了别的内容时，
 *    同步过来打开导入表拿到的是旧金额、旧收款人，应用内报表却是新数据。
 */
function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

describe('报账导入表', () => {
  const pkg = source('src/main/reimbursement/services/reimbursementPackage.ts')
  const ipc = source('src/main/reimbursement/ipc/reimbursement.ts')

  it('生成走统一的不重名路径，不再固定文件名覆盖', () => {
    expect(source('src/main/reimbursement/paths.ts')).toContain('return getUniqueDataOutputPath(fileName)')
    expect(pkg).toContain('getUniqueReimbursementExportPath(`报账导入_${data.batchNo}.xlsx`)')
    expect(pkg).not.toContain('path.join(outputDir, `报账导入_')
  })

  it('复用导入表只认 import_path，不按批次号去目录里猜', () => {
    expect(ipc).toContain('record.importPath && fs.existsSync(record.importPath)')
    expect(ipc).not.toContain('报账导入_${batchNo}.xlsx')
    expect(ipc).not.toContain('importCandidate')
  })

  it('认不出就按当前报表数据重新生成', () => {
    const body = ipc.slice(ipc.indexOf('async function ensureBatchImportFile'))
    expect(body).toMatch(/if \(!importPath\) \{\s*importPath = await writeImportWorkbook\(data\)\s*regenerated = true/)
  })

  it('R-GZ-20261012-03 同批次连续生成会保留原文件并写入 (2) 文件', async () => {
    const data = { batchNo: 'TEST-BATCH', importRows: [] }
    const firstPath = await writeImportWorkbook(data)
    const firstBytes = readFileSync(firstPath)
    const secondPath = await writeImportWorkbook(data)

    expect(basename(firstPath)).toBe('报账导入_TEST-BATCH.xlsx')
    expect(basename(secondPath)).toBe('报账导入_TEST-BATCH(2).xlsx')
    expect(existsSync(firstPath)).toBe(true)
    expect(existsSync(secondPath)).toBe(true)
    expect(readFileSync(firstPath)).toEqual(firstBytes)
  })
})
