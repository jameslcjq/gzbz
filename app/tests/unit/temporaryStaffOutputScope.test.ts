import { describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import fixture from '../fixtures/social-declaration-2026-09.json'
const state = vi.hoisted(() => ({ load: vi.fn(async () => ({ headcount: 240, personal: {}, medicalPersonalMerged: 0, idCards: ['REGULAR'] })) }))
vi.mock('../../src/main/services/temporary-payroll/activeSideTotals', () => ({ loadActiveSideTotals: state.load }))
vi.mock('../../src/main/services/readExternalWorkbook', () => ({ readExternalWorkbook: async () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(fixture.rows), '申报')
  return book
} }))
import { assertPayrollOutputPersonnelScope } from '../../src/main/services/temporary-payroll/temporaryStaffOutputScope'
describe('R-GZ-20261018-TEMP generator scope with real declaration parsing', () => {
  it('stops a mixed social workbook before output', async () => {
    await expect(assertPayrollOutputPersonnelScope('2026-09', '/fictional.xls', undefined)).rejects.toThrow('无法可靠')
  })
  it('stops tax outside formal roster but accepts formal-only tax', async () => {
    const tax = { rows: [{ idCard: 'OTHER', name: '虚构', taxAmount: 5, rowNumber: 1 }], totalTax: 5, missingIdCards: [], periods: [] }
    await expect(assertPayrollOutputPersonnelScope('2026-09', undefined, tax)).rejects.toThrow('无法可靠')
    tax.rows[0].idCard = 'REGULAR'
    await expect(assertPayrollOutputPersonnelScope('2026-09', undefined, tax)).resolves.toBeUndefined()
  })
  it('leaves salary-only processing unchanged', async () => {
    state.load.mockClear()
    await assertPayrollOutputPersonnelScope('2026-09', undefined, undefined)
    expect(state.load).not.toHaveBeenCalled()
  })
})

it('R-GZ-20261018-TEMP: salary workbook mode keeps its own roster without reading integrated salary', async () => {
  state.load.mockClear()
  await expect(assertPayrollOutputPersonnelScope('2026-09', undefined,
    { rows: [{ idCard: 'WORKBOOK', name: '虚构', taxAmount: 5, rowNumber: 1 }], totalTax: 5, missingIdCards: [], periods: [] },
    { active: {}, survivor: {}, survivorPeople: [], activePeople: [{ idCard: 'WORKBOOK', name: '虚构', account: '', rowNumber: 1, values: {} }] }
  )).resolves.toBeUndefined()
  expect(state.load).not.toHaveBeenCalled()
})
