import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  salaryExportBackFormat,
  verifySalaryExportBackPackage
} from '../../src/main/services/exchange/salaryExportBackValidation'

const dataPath = 'files/salary-export/512/001_001_salary.xls'
const data = Buffer.from('salary workbook bytes')

function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

async function buildValidZip(): Promise<JSZip> {
  const zip = new JSZip()
  zip.file(dataPath, data)
  const payload = {
    year: 2026,
    month: 7,
    unitCode: '512001',
    unitName: '测试单位',
    files: [{
      zipPath: dataPath,
      agency: '512',
      saltype: '001',
      salbatch: '001',
      originalName: 'salary.xls',
      sha256: sha256(data),
      size: data.length
    }]
  }
  const payloadBytes = Buffer.from(JSON.stringify(payload, null, 2) + '\n')
  zip.file('payload/salary-export.json', payloadBytes)
  const manifestBytes = Buffer.from(JSON.stringify({
    format: salaryExportBackFormat,
    version: 2,
    backId: '512001-2026-07-salaryexport-test',
    unit: { unitImportCode: '512001', unitFullName: '测试单位' },
    period: { year: 2026, month: 7 },
    fileCount: 1
  }, null, 2) + '\n')
  zip.file('manifest.json', manifestBytes)
  zip.file('checksums.json', JSON.stringify({
    files: [
      { path: 'manifest.json', sha256: sha256(manifestBytes), size: manifestBytes.length },
      { path: 'payload/salary-export.json', sha256: sha256(payloadBytes), size: payloadBytes.length },
      { path: dataPath, sha256: sha256(data), size: data.length }
    ]
  }, null, 2) + '\n')
  return zip
}

describe('verifySalaryExportBackPackage：工资表回传包入口校验', () => {
  it('接受清单、payload 与工资表完全一致的回传包', async () => {
    const verified = await verifySalaryExportBackPackage(await buildValidZip())
    expect(verified.manifest.backId).toBe('512001-2026-07-salaryexport-test')
    expect(verified.files).toHaveLength(1)
    expect(verified.files[0].bytes.equals(data)).toBe(true)
  })

  it('拒绝工资表与 checksums.json 的 SHA-256 不一致', async () => {
    const zip = await buildValidZip()
    zip.file(dataPath, Buffer.alloc(data.length, 0x79))
    await expect(verifySalaryExportBackPackage(zip)).rejects.toThrow('SHA-256 校验失败')
  })

  it('拒绝工资表路径白名单之外的 ZIP 条目', async () => {
    const zip = await buildValidZip()
    zip.file('unexpected.txt', Buffer.from('x'))
    await expect(verifySalaryExportBackPackage(zip)).rejects.toThrow('不允许的文件路径')
  })

  it('拒绝 manifest.json 被篡改', async () => {
    const zip = await buildValidZip()
    zip.file('manifest.json', JSON.stringify({
      format: salaryExportBackFormat,
      version: 2,
      backId: '512001-2026-07-salaryexport-test',
      unit: { unitImportCode: '512001', unitFullName: '被篡改的单位名称' },
      period: { year: 2026, month: 7 },
      fileCount: 1
    }, null, 2) + '\n')
    await expect(verifySalaryExportBackPackage(zip)).rejects.toThrow('manifest.json')
  })
})
