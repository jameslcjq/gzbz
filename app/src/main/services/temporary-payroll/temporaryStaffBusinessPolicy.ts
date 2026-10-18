import type { DeclarationSummary } from '../../../shared/insuranceDeclaration'

const uncertain = (): never => { throw new Error('申报包含临时人员或人员范围无法可靠分离，已停止生成；请提供仅含本单位正式人员的依据。') }

/** R-GZ-20261018-TEMP: no subtraction using dormant temporary records. */
export function assertRegularDeclarationScope(
  summary: DeclarationSummary,
  active: { headcount: number; personal: Partial<Record<string, number>>; medicalPersonalMerged: number }
): void {
  const entries = Object.values(summary).filter(entry => entry !== undefined)
  if (!entries.length || !Number.isSafeInteger(active.headcount) || active.headcount <= 0 || !Number.isFinite(active.medicalPersonalMerged) || Object.values(active.personal).some(amount => !Number.isFinite(amount))) uncertain()
  for (const entry of entries) {
    if (!Number.isFinite(entry.personal) || !Number.isFinite(entry.employer)) uncertain()
    if (entry.item === 'pension-enterprise' || entry.headcountConflict?.length || entry.headcount !== active.headcount) uncertain()
    if (entry.item === 'medical-basic' || entry.item === 'medical-large') continue
    const regularPersonal = active.personal[entry.item]
    if (entry.personal !== 0 && (regularPersonal === undefined || Math.abs(entry.personal - regularPersonal) >= 0.005)) uncertain()
  }
  const medical = (summary['medical-basic']?.personal ?? 0) + (summary['medical-large']?.personal ?? 0)
  if (Math.abs(medical - active.medicalPersonalMerged) >= 0.005) uncertain()
  for (const [item, amount] of Object.entries(active.personal)) {
    if (Math.abs((entries.find(entry => entry.item === item)?.personal ?? 0) - (amount ?? 0)) >= 0.005) uncertain()
  }
}

export function assertRegularTaxScope(
  rows: readonly { idCard: string; name: string; taxAmount: number }[], regularIds: readonly string[]
): void {
  const ids = new Set(regularIds.map(id => id.replace(/[\s,]/g, '').toUpperCase()).filter(Boolean))
  if (rows.some(row => row.taxAmount !== 0 && !ids.has(row.idCard.replace(/[\s,]/g, '').toUpperCase()))) uncertain()
}
