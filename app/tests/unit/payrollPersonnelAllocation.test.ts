import { describe, expect, it, vi } from 'vitest'
import { partitionPayrollTax } from '../../src/main/services/temporary-payroll/temporaryStaffBusinessPolicy'
import { allocateCurrentInsurance } from '../../src/main/services/monthly-payroll/monthlyPayrollInsuranceAllocation'
import { INSURANCE_ITEMS } from '../../src/shared/temporaryPayroll'
import { computeTemporaryPayrollLedgerRowTotals, type TemporaryPayrollLedgerRowInput } from '../../src/shared/temporaryPayrollLedger'
import fixture from '../fixtures/payroll-scope-current.json'
import { buildVoucherSheet, departmentEconomicSubjectForSocialItem } from '../../src/main/services/monthly-payroll/voucherSheet'
import type { UnitSettings } from '../../src/shared/types'
import type { SocialSecuritySummary, TaxSummary } from '../../src/main/services/monthly-payroll/monthlyPayrollTypes'
const scopeState = vi.hoisted(() => ({ noCurrent: false, periods: [] as string[] }))
vi.mock('../../src/main/services/temporary-payroll/activeSideTotals', () => ({ loadActiveSideTotals: async () => active }))
vi.mock('../../src/main/services/temporary-payroll/declarationWorkbook', () => ({ parseDeclarationWorkbook: async () => ({ rows: [...declarations(), { ...declarations()[0], periodStart: '2026-09', periodEnd: '2026-09', amount: 7.25 }] }) }))
vi.mock('../../src/main/services/temporary-payroll/temporaryPayrollLedgerService', () => ({
  readTemporaryPayrollUnitContext: async () => ({ enabled: true, unitKey: 'fixture', unitName: '沭阳塘沟高级中学' }),
  readTemporaryPayrollStoredPeriod: async (_unit: string, period: string) => { scopeState.periods.push(period); return scopeState.noCurrent && period === '2026-10' ? undefined : { id: 1 } },
  readTemporaryPayrollLedgerRows: async () => schoolRows()
}))
import { assertPayrollOutputPersonnelScope } from '../../src/main/services/temporary-payroll/temporaryStaffOutputScope'

const active = { headcount: 2, idCards: ['A', 'B'], personal: { 'pension-institution': 20, annuity: 10, unemployment: 2 }, medicalPersonalMerged: 8 }
const school = (): TemporaryPayrollLedgerRowInput => ({ rowIndex: 1, idCard: 'C', name: '虚构丙', department: '', jobTitle: '', businessType: '', bankName: '', bankAccount: '', taxIncomeCategory: '', earnings: {}, personalInsurance: { ...fixture.schoolPersonal }, employerInsurance: { ...fixture.schoolEmployer }, otherDeductions: { personalTax: 3 }, coverage: { pension: true, medical: true, unemployment: true, injury: true, maternity: true }, bases: {}, remark: '' })
const schoolRows = () => { const row = school(); return [{ ...row, amountSources: {}, totals: computeTemporaryPayrollLedgerRowTotals(row) }] }
const declarations = () => fixture.items.flatMap(([key, count, personal, employer], index) => {
  const item = INSURANCE_ITEMS.find(def => def.key === key)!
  return item.sides.map(side => ({ rowIndex: index * 2 + (side === 'personal' ? 1 : 2), unitCode: 'TEST', periodStart: fixture.period, periodEnd: fixture.period, headcount: Number(count), chargeType: '正常应缴', projectName: '', itemName: `${item.label}（${side === 'personal' ? '个人缴纳' : '单位缴纳'}）`, amount: Number(side === 'personal' ? personal : employer) }))
})

describe('R-GZ-20261019-SCOPE 本期人员分流', () => {
  it('separates school tax by normalized identity without changing input', () => {
    const rows = [{ idCard: ' A ', name: '虚构甲', taxAmount: 12, rowNumber: 2 }, { idCard: 'b', name: '虚构乙', taxAmount: 3, rowNumber: 3 }]
    const split = partitionPayrollTax(rows, ['A'], ['B'])
    expect(split.regular.map(row => row.taxAmount)).toEqual([12])
    expect(split.school.map(row => row.taxAmount)).toEqual([3])
    expect(rows).toHaveLength(2)
  })
  it('blocks unknown, duplicate and overlapping identities with a specific reason', () => {
    const row = { idCard: 'X', name: '虚构', taxAmount: 3, rowNumber: 8 }
    expect(() => partitionPayrollTax([row], ['A'], ['B'])).toThrow('第8行')
    expect(() => partitionPayrollTax([row, row], ['X'], [])).toThrow('重复')
    expect(() => partitionPayrollTax([row], ['X'], ['X'])).toThrow('同时')
    expect(() => partitionPayrollTax([{ ...row, taxAmount: -3 }], [], ['X'])).toThrow('校聘退税')
  })
  it('ignores old unknown items and splits only independently reconciled current amounts', () => {
    const rows = declarations()
    rows.push({ ...rows[0], periodStart: '2026-09', periodEnd: '2026-09', itemName: '历史未知项目', amount: 999 })
    const result = allocateCurrentInsurance(rows, fixture.period, active, schoolRows(), 3)
    expect(result.rowCount).toBe(declarations().length)
    expect(result.schoolHire).toMatchObject({ personal: 10, employer: 21, tax: 3 })
    expect(Object.values(result.byItem).reduce((a, b) => a + b, 0)).toBe(153)
    expect(Object.values(result.schoolHire!.regularByItem).reduce((a, b) => a + b, 0)).toBe(122)
  })
  it('reports current headcount and money differences and never borrows prior insurance', () => {
    expect(() => allocateCurrentInsurance(declarations(), fixture.period, { ...active, headcount: 1 }, schoolRows(), 0)).toThrow('申报2人，在职1人')
    expect(() => allocateCurrentInsurance(declarations(), fixture.period, { ...active, medicalPersonalMerged: 7 }, schoolRows(), 0)).toThrow('差1元')
    expect(() => allocateCurrentInsurance(declarations(), fixture.period, active, [], 0)).toThrow('无法可靠')
  })
  it('blocks missing sides, current adjustments, invalid periods and incomplete school evidence', () => {
    const rows = declarations()
    expect(() => allocateCurrentInsurance(rows.slice(1), fixture.period, active, schoolRows(), 0)).toThrow('缺少本期申报行')
    expect(() => allocateCurrentInsurance(rows.map((r, i) => i ? r : { ...r, chargeType: '补缴' }), fixture.period, active, schoolRows(), 0)).toThrow('补缴退费')
    expect(() => allocateCurrentInsurance(rows.map((r, i) => i ? r : { ...r, periodStart: '' }), fixture.period, active, schoolRows(), 0)).toThrow('缺少有效所属期')
    const missing = schoolRows(); missing[0].employerInsurance['medical-basic'] = null
    expect(() => allocateCurrentInsurance(rows, fixture.period, active, missing, 0)).toThrow('缺少有效金额')
  })
  it('keeps school funds and tax out of the formal accounting subjects, with balanced financial and budget entries', () => {
    const socialSecurity = allocateCurrentInsurance(declarations(), fixture.period, active, schoolRows(), 3)
    const unit = { unitFullName: '沭阳塘沟高级中学', budgetActiveCode: 'FORMAL', functionCode: '2050204', schoolLevel: '高中教育' } as UnitSettings
    const sheet = buildVoucherSheet({ unit, today: new Date(2026, 9, 1), active: {}, socialSecurity, activeTax: 12, insuranceTax: 15, actualPay: 0, basicActual: 0, teachingAge: 0, ruralTotal: 0, housing: 0, performance: 0, traffic: 0, survivorTotal: 0, retiredHousing: 0, salaryReimburseTotal: 0, insuranceVoucherTotal: 168, withholdingTotal: 0, salaryVoucherInsurance: 0 }, { includeSalaryVoucher: false, includeInsuranceVoucher: true })
    const get = (code: string) => sheet.rows.filter(r => r[3] === code)
    expect(get('400101')[0][6]).toBe(134)
    expect(get('410102')[0][6]).toBe(34)
    expect(get('210207')[0][5]).toBe(3)
    expect(get('2307').find(r => r[11] === '001031')?.[5]).toBe(10)
    expect(get('7201010103')[0]).toMatchObject({ 5: 34, 25: '2', 49: '30199' })
    for (const budget of [false, true]) {
      const rows = sheet.rows.filter(r => /^[67]/.test(String(r[3])) === budget)
      expect(rows.reduce((sum, r) => sum + Number(r[5]) - Number(r[6]), 0)).toBe(0)
    }
    expect(departmentEconomicSubjectForSocialItem('校聘企业职工养老保险个人').code).toBe('30199')
  })
  it('uses the tax salary month and current insurance month separately, preserving the original combined tax for payment checks', async () => {
    scopeState.noCurrent = false; scopeState.periods = []
    const tax: TaxSummary = { rows: [{ idCard: 'A', name: '虚构甲', taxAmount: 12, rowNumber: 2 }, { idCard: 'C', name: '虚构丙', taxAmount: 3, rowNumber: 3 }], totalTax: 15, missingIdCards: [], periods: [] }
    const social: SocialSecuritySummary = { byItem: {}, rowCount: 0, periods: [] }
    await assertPayrollOutputPersonnelScope('2026-10', '/fixture.xls', tax, undefined, social)
    expect(scopeState.periods).toEqual(['2026-09', '2026-10'])
    expect(tax.totalTax).toBe(15)
    expect(tax.rows).toHaveLength(2)
    expect(tax.schoolHireTax).toBe(3)
    expect(social.arrearsImportItems).toEqual([[`校聘补缴${INSURANCE_ITEMS.find(item => item.key === fixture.items[0][0])!.label}（个人）`, 7.25]])
    expect(social.schoolHire).toMatchObject({ personal: 10, employer: 21, tax: 3 })
    scopeState.noCurrent = true
    await expect(assertPayrollOutputPersonnelScope('2026-10', '/fixture.xls', tax)).rejects.toThrow('不能使用2026-09工资中的保险金额替代本期依据')
    scopeState.noCurrent = false
  })
})
