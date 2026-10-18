import { loadActiveSideTotals } from './activeSideTotals'
import { parseDeclarationWorkbook } from './declarationWorkbook'
import { partitionDeclarationRows, summarizeDeclaration } from '../../../shared/insuranceDeclaration'
import { assertRegularDeclarationScope, assertRegularTaxScope } from './temporaryStaffBusinessPolicy'
import type { SalarySummary, TaxSummary } from '../monthly-payroll/monthlyPayrollTypes'

/** Validate before any payroll recomputation or output, for both source modes. */
export async function assertPayrollOutputPersonnelScope(period: string, declarationPath: string | undefined, tax: TaxSummary | undefined, salary?: SalarySummary): Promise<void> {
  if (!declarationPath && !tax) return
  const active = salary ? {
    headcount: new Set(salary.activePeople.map(person => person.idCard.replace(/[\s,]/g, '').toUpperCase()).filter(Boolean)).size,
    idCards: salary.activePeople.map(person => person.idCard),
    personal: { 'pension-institution': salary.active['养老保险'], annuity: salary.active['职业年金'], unemployment: salary.active['失业保险'] },
    medicalPersonalMerged: salary.active['医保大病统筹']
  } : await loadActiveSideTotals(period)
  // Current formal payment generators cannot allocate mixed amounts to temporary accounting subjects.
  // A known temporary taxpayer cannot safely be sent through the formal output either.
  if (tax) assertRegularTaxScope(tax.rows, active.idCards)
  if (!declarationPath) return
  const parsed = await parseDeclarationWorkbook(declarationPath)
  const partition = partitionDeclarationRows(parsed.rows, period)
  if (parsed.periods.length !== 1 || parsed.periods[0] !== period || partition.unclassified.length || partition.adjustments.length) {
    throw new Error('社保申报期间或人员范围无法可靠分离，已停止生成，请核实原始依据。')
  }
  assertRegularDeclarationScope(summarizeDeclaration(partition.current), active)
}
