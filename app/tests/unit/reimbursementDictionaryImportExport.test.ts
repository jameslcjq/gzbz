import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('R-GZ-20261014-27 基础资料导入结果', () => {
  const body = source('src/main/reimbursement/ipc/import.ts')

  it('按数据库实际变更数统计写入和跳过，且不吞掉其他写入错误', () => {
    expect(body).toContain('if (result.changes > 0) insertedCount++')
    expect(body).toContain('else skippedCount++')
    expect(body).toContain('insertedCount, skippedCount')
    expect(body).not.toContain("if (duplicateStrategy !== 'skip')")
  })
})

describe('R-GZ-20261014-28 基础资料导出路径', () => {
  const body = source('src/main/reimbursement/ipc/export.ts')

  it('通过统一不重名路径生成文件', () => {
    expect(body).toContain('getUniqueReimbursementExportPath(`${config.label}_${timestampForFileName()}.xlsx`)')
    expect(body).not.toContain('path.join(exportDir')
  })
})
