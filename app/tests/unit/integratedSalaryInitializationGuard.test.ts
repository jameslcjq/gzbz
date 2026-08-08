import { describe, expect, it, vi } from 'vitest'

/**
 * 初始化工资数据的准入规则：**只允许在三张表为空时执行**。
 *
 * 它是首次建账的动作，不是月度更新手段——放行等于允许一键清空核心数据，
 * 三张表成为本地主本之后后果更重。确需重置的正规路径是「先清空三张表，再初始化」：
 * 清空是独立动作、自带操作日志和回收站，破坏性一步单独承担。
 *
 * 这里锁的是"非空必拒、且没有绕过参数"这条规则本身。
 */

const rowCounts = { 在职工资: 0, 退休工资: 0, 其他工资: 0 }

vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => ({}),
  all: async (_db: unknown, sql: string) => {
    const name = (Object.keys(rowCounts) as Array<keyof typeof rowCounts>).find((key) =>
      sql.includes(key)
    )
    return [{ total: name ? rowCounts[name] : 0 }]
  },
  run: async () => undefined,
  refreshAllPersonnelStatuses: async () => undefined
}))
vi.mock('../../src/main/db/schema', () => ({ quoteIdentifier: (v: string) => `"${v}"` }))
vi.mock('../../src/main/db/metadata', () => ({
  readWorksheetMetadata: () => [
    { id: '1', name: '在职工资' },
    { id: '2', name: '退休工资' },
    { id: '3', name: '其他工资' }
  ]
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  tableNameOf: (worksheet: { name: string }) => `"${worksheet.name}"`
}))
vi.mock('../../src/main/services/backup', () => ({ createBackup: async () => ({ filePath: '' }) }))
vi.mock('../../src/main/services/excelImport', () => ({
  commitExcelImport: async () => ({ id: 1, worksheetName: '在职工资', rowCount: 1 }),
  previewExcelFile: async () => ({ worksheetName: '在职工资', worksheetId: '1', totalRows: 1 })
}))
vi.mock('../../src/main/services/monthly-payroll/monthlyPayrollRuns', () => ({
  listMonthlyPayrollRuns: async () => []
}))
vi.mock('../../src/main/services/operationLog', () => ({
  createOperationBatch: async () => 1,
  logRowsBeforeDelete: async () => undefined
}))

import { initializeIntegratedSalaryData } from '../../src/main/services/integratedSalaryInitialization'

const someFile = [{ filename: 'x.xls', base64: 'AA==' }]

describe('初始化工资数据的准入', () => {
  it('三张表非空时必须拒绝，并说明重置要先清空', async () => {
    rowCounts.在职工资 = 188
    rowCounts.退休工资 = 175
    rowCounts.其他工资 = 35
    await expect(initializeIntegratedSalaryData(someFile)).rejects.toThrow(/不能重新初始化/)
    await expect(initializeIntegratedSalaryData(someFile)).rejects.toThrow(/先在工资数据页面逐张清空/)
  })

  it('只要有一张表非空就拒绝', async () => {
    rowCounts.在职工资 = 0
    rowCounts.退休工资 = 0
    rowCounts.其他工资 = 3
    await expect(initializeIntegratedSalaryData(someFile)).rejects.toThrow(/不能重新初始化/)
  })

  // 关键：不能有"传个参数就放行"的后门——破坏性重置必须走清空那条独立路径
  it('没有任何绕过参数：多传参数照样被拒', async () => {
    rowCounts.在职工资 = 1
    rowCounts.退休工资 = 0
    rowCounts.其他工资 = 0
    const withExtraArg = initializeIntegratedSalaryData as unknown as (
      files: unknown,
      options?: unknown
    ) => Promise<unknown>
    await expect(withExtraArg(someFile, { confirmReplaceExisting: true })).rejects.toThrow(
      /不能重新初始化/
    )
    expect(initializeIntegratedSalaryData.length).toBe(1)
  })
})
