import { mkdtempSync, rmSync, writeFileSync, truncateSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readExternalWorkbook } from '../../src/main/services/readExternalWorkbook'
import { EXTERNAL_FILE_LIMITS } from '../../src/main/security/externalFileGuard'
vi.mock('xlsx', async original => {
  const actual = await original<typeof XLSX>()
  return { ...actual, read: vi.fn(actual.read) }
})
let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'workbook-limit-')); vi.mocked(XLSX.read).mockClear() })
afterEach(() => rmSync(root, { recursive: true, force: true }))
describe('工作簿解析前的限制', () => {
  it('正常工作簿仍可读取', () => {
    const file = join(root, '正常.xlsx'), book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['姓名', '金额'], ['甲', 100]]), '工资')
    writeFileSync(file, XLSX.write(book, { bookType: 'xlsx', type: 'buffer' }))
    expect(readExternalWorkbook(file).SheetNames).toEqual(['工资'])
  })
  it('超大文件在读取与解析前拒绝', () => {
    const file = join(root, 'large.xlsx')
    writeFileSync(file, '')
    truncateSync(file, EXTERNAL_FILE_LIMITS.maxFileBytes + 1)
    expect(() => readExternalWorkbook(file)).toThrow('过大')
    expect(XLSX.read).not.toHaveBeenCalled()
  })
  it('解压条目大小超限在 XLSX 解析前拒绝', async () => {
    const zip = new JSZip(); zip.file('sheet1.xml', 'small')
    const data = await zip.generateAsync({ type: 'nodebuffer' })
    const central = data.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
    data.writeUInt32LE(EXTERNAL_FILE_LIMITS.maxArchiveEntryBytes + 1, central + 24)
    const file = join(root, 'expanded.xlsx'); writeFileSync(file, data)
    expect(() => readExternalWorkbook(file)).toThrow('解压后过大')
    expect(XLSX.read).not.toHaveBeenCalled()
  })
  it('条目数超限在分配条目列表前拒绝', async () => {
    const zip = new JSZip()
    for (let i = 0; i <= EXTERNAL_FILE_LIMITS.maxArchiveEntries; i++) zip.file(`entry-${i}`, '')
    const file = join(root, 'entries.xlsx'); writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    expect(() => readExternalWorkbook(file)).toThrow('条目过多')
    expect(XLSX.read).not.toHaveBeenCalled()
  })
})
