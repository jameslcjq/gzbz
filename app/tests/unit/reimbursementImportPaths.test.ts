import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/main/reimbursement/paths', () => ({
  getDataRootDir: () => 'D:\\data',
  getInvoiceArchiveDir: () => 'D:\\data\\invoice_files',
  getWatchDir: () => 'D:\\imports',
  getReimbursementExportDir: () => 'D:\\exports'
}))

import {
  assertImportReadableFile,
  authorizeImportFile,
  revokeImportFile
} from '../../src/main/reimbursement/security/paths'

describe('报账 Excel 导入路径授权', () => {
  const selected = 'D:\\OneDrive\\桌面\\银行账号.xlsx'

  beforeEach(() => revokeImportFile(selected))

  it('允许读取主进程文件选择框明确选中的文件', () => {
    authorizeImportFile(selected)
    expect(assertImportReadableFile(selected)).toBe(selected)
  })

  it('不因授权一个文件而放开同目录的其他文件', () => {
    authorizeImportFile(selected)
    expect(() => assertImportReadableFile('D:\\OneDrive\\桌面\\其他.xlsx')).toThrow('不在允许的目录范围内')
  })

  it('重新选择文件后撤销前一个文件的授权', () => {
    authorizeImportFile(selected)
    authorizeImportFile('D:\\OneDrive\\桌面\\新文件.xlsx')
    expect(() => assertImportReadableFile(selected)).toThrow('不在允许的目录范围内')
  })

  it('导入完成撤销授权后恢复拦截', () => {
    authorizeImportFile(selected)
    revokeImportFile(selected)
    expect(() => assertImportReadableFile(selected)).toThrow('不在允许的目录范围内')
  })
})
