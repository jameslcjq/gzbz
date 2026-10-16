import { beforeEach, describe, expect, it, vi } from 'vitest'

// R-GZ-20261017-ANNUAL-A: characterize the legacy orchestration before splitting
// export and application. These assertions describe existing hazards, not acceptance.
const state = vi.hoisted(() => ({
  workbook: false,
  calls: [] as string[],
  exportError: false,
  selectionError: false
}))

vi.mock('electron', () => ({ dialog: {} }))
vi.mock('node:fs', () => ({ mkdirSync: vi.fn() }))
vi.mock('../../src/main/config/paths', () => ({
  getDataOutputPath: () => 'fictional-output',
  getUniqueDataOutputPath: (name: string) => `fictional-output/${name}`
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitFullName: '虚构学校' })
}))
vi.mock('../../src/main/services/excelImportWatcher', () => ({}))
vi.mock('../../src/main/services/monthly-payroll/monthlyPayrollParsers', () => ({
  parseSalaryWorkbook: async () => ({})
}))
vi.mock('../../src/main/services/annualAdjustmentHelpers', () => ({
  resolveSocialBaseSource: async () => ({
    salaryRows: [{ socialBase: 100, housing: 12 }], people: [], warnings: [],
    unitName: '虚构学校', canWriteSalaryWorkbook: state.workbook
  }),
  socialBaseRowsFromSalaryRows: () => [{ base: 100 }],
  buildSocialBaseIntegratedPlan: async () => ({
    existingRowCount: 1, autoChanges: [{ updates: [] }], manual: [], missing: []
  }),
  changedIdsFromPlan: () => ({ changed: new Set(['FICTIONAL-ID']), manual: new Set() }),
  resolveSocialBaseManual: () => {
    if (state.selectionError) throw new Error('invalid selection')
    return []
  },
  writeAnnualValuesBackToSalaryWorkbook: async () => {
    state.calls.push('workbook-write')
    return { salaryOutputPath: 'fictional.xlsx', salaryApplied: 1 }
  },
  validateUpdatedSalaryInsuranceTotals: () => undefined,
  applyIntegratedPlan: async () => { state.calls.push('database-write') },
  writeSocialInsuranceBaseWorkbook: async () => {
    state.calls.push('export')
    if (state.exportError) throw new Error('export failed')
  },
  buildSocialBaseChangeRows: () => [],
  resolveBuiltinTemplatePath: () => 'fictional-template.xlsx',
  timestamp: () => 'fictional-stamp',
  roundMoney: (value: number) => value,
  roundWholeMoney: (value: number) => value,
  num: (value: number) => value
}))

import { applySocialInsuranceBase, previewSocialInsuranceBase } from '../../src/main/services/annualAdjustment'

beforeEach(() => {
  state.workbook = false
  state.calls = []
  state.exportError = false
  state.selectionError = false
})

describe('R-GZ-20261017-ANNUAL-A legacy workflow characterization', () => {
  it('preview returns totals without invoking file or salary writes', async () => {
    const result = await previewSocialInsuranceBase({ dataSourceMode: 'integrated' })
    expect(result.personCount).toBe(1)
    expect(result.baseTotal).toBe(100)
    expect(state.calls).toEqual([])
  })

  it('legacy writeDatabase=false still invokes workbook writeback', async () => {
    state.workbook = true
    const result = await applySocialInsuranceBase({
      dataSourceMode: 'salary-workbook', salaryWorkbookPath: 'fictional.xlsx',
      batchSelections: [], writeDatabase: false
    })
    expect(result.integratedApplied).toBe(0)
    expect(result.salaryApplied).toBe(1)
    expect(state.calls).toEqual(['workbook-write', 'export'])
  })

  it('legacy report failure is reached after salary application', async () => {
    state.exportError = true
    await expect(applySocialInsuranceBase({
      dataSourceMode: 'integrated', batchSelections: [], writeDatabase: true
    })).rejects.toThrow('export failed')
    expect(state.calls).toEqual(['database-write', 'export'])
  })

  it('invalid batch selection aborts before either salary write', async () => {
    state.workbook = true
    state.selectionError = true
    await expect(applySocialInsuranceBase({
      dataSourceMode: 'salary-workbook', salaryWorkbookPath: 'fictional.xlsx',
      batchSelections: [], writeDatabase: true
    })).rejects.toThrow('invalid selection')
    expect(state.calls).toEqual([])
  })
})
