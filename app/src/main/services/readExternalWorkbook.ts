import { readFileSync } from 'node:fs'
import AdmZip from 'adm-zip'
import * as XLSX from 'xlsx'
import {
  assertArchiveEntryLimits, assertExternalBufferSize, assertExternalFileForRead,
  EXTERNAL_FILE_LIMITS
} from '../security/externalFileGuard'

/** 同步识别入口也必须先检查体积与 ZIP 目录，不能依赖 sheetRows 限制解压大小。 */
export function readExternalWorkbook(filePath: string, options: XLSX.ParsingOptions = {}): XLSX.WorkBook {
  assertExternalFileForRead(filePath, 'Excel 文件')
  const buffer = readFileSync(filePath)
  assertExternalBufferSize(buffer, 'Excel 文件')
  if (buffer.length >= 4 && buffer.readUInt16LE(0) === 0x4b50) {
    const zip = new AdmZip(buffer)
    // getEntryCount 只读取目录头；在构造条目数组前拒绝异常条目数。
    if (zip.getEntryCount() > EXTERNAL_FILE_LIMITS.maxArchiveEntries) {
      throw new Error('Excel 文件包含的压缩条目过多，已拒绝读取')
    }
    const entries = zip.getEntries()
    assertArchiveEntryLimits(entries, 'Excel 文件')
    if (entries.some(entry => (entry.header.flags & 1) !== 0)) throw new Error('不支持加密的 Excel 文件')
  }
  return XLSX.read(buffer, { ...options, type: 'buffer' })
}
