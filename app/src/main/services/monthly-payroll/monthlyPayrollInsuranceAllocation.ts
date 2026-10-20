import { partitionDeclarationRows, reconcileInsurance, summarizeDeclaration, type DeclarationRow } from '../../../shared/insuranceDeclaration'
import { INSURANCE_ITEMS, roundCent, type InsuranceItemKey } from '../../../shared/temporaryPayroll'
import type { TemporaryPayrollLedgerRow } from '../../../shared/temporaryPayrollLedger'
import { assertRegularDeclarationScope } from '../temporary-payroll/temporaryStaffBusinessPolicy'
import type { SocialSecuritySummary } from './monthlyPayrollTypes'

type Active = { headcount: number; idCards: string[]; personal: Partial<Record<InsuranceItemKey, number>>; medicalPersonalMerged: number }

/** R-GZ-20261019-SCOPE：仅本期；分摊必须有本期校聘来源和独立的个人金额/人数核对。 */
export function allocateCurrentInsurance(rows: readonly DeclarationRow[], period: string, active: Active,
  schoolRows: readonly TemporaryPayrollLedgerRow[], schoolTax: number): SocialSecuritySummary {
  const blockers: string[] = []
  const invalid = rows.filter(row => (!row.periodStart || !row.periodEnd) && row.amount !== 0)
  if (invalid.length) blockers.push(`第${invalid.map(row => row.rowIndex).join('、')}行缺少有效所属期，不能确定是否属于本期`)
  const current = rows.filter(row => row.periodStart <= period && row.periodEnd >= period)
  const partition = partitionDeclarationRows(current, period)
  for (const { row, failure } of partition.unclassified) blockers.push(`第${row.rowIndex}行「${row.itemName}」险种或缴费方不明确（${failure.reason}）`)
  for (const row of partition.adjustments) blockers.push(`第${row.rowIndex}行「${row.itemName}」属于本期跨月或补缴退费，金额${row.amount}元，缺少单独归属依据`)
  if (!partition.current.length) blockers.push(`${period}没有正常应缴记录`)
  for (const row of partition.current) {
    if (!Number.isFinite(row.amount) || row.amount < 0 || !Number.isSafeInteger(row.headcount) || row.headcount <= 0) blockers.push(`第${row.rowIndex}行「${row.itemName}」金额或缴费人数无效`)
  }
  if (blockers.length) throw new Error(`本期社保无法可靠拆分，已停止生成：\n${blockers.join('\n')}`)
  const summary = summarizeDeclaration(partition.current)
  const byItem: Record<string, number> = {}
  for (const row of partition.current) {
    const key = `${row.projectName} ${row.itemName}`.trim()
    byItem[key] = roundCent((byItem[key] ?? 0) + row.amount)
  }
  const result: SocialSecuritySummary = { byItem, rowCount: partition.current.length, periods: [{ startMonth: period, endMonth: period, rowCount: partition.current.length }] }
  if (!schoolRows.length) { assertRegularDeclarationScope(summary, active); return result }
  if (!Number.isSafeInteger(active.headcount) || active.headcount <= 0 || !Number.isFinite(active.medicalPersonalMerged) || Object.values(active.personal).some(v => !Number.isFinite(v))) throw new Error('本期在职人数或个人保险金额依据不完整，已停止生成')
  const personal: Partial<Record<InsuranceItemKey, number>> = {}, employer: Partial<Record<InsuranceItemKey, number>> = {}, counts: Partial<Record<InsuranceItemKey, number>> = {}
  const seen = new Set<string>(), activeIds = new Set(active.idCards.map(id => id.replace(/[\s,]/g, '').toUpperCase()))
  for (const row of schoolRows) {
    const id = row.idCard.replace(/[\s,]/g, '').toUpperCase()
    if (!id || seen.has(id) || activeIds.has(id)) blockers.push(`校聘第${row.rowIndex}行证件号码缺失、重复或与在职名册重叠`)
    seen.add(id)
  }
  for (const item of INSURANCE_ITEMS.filter(item => item.inSocialDeclaration && item.scope !== 'active-only')) {
    const coverage = item.key === 'pension-enterprise' ? 'pension' : item.key.startsWith('medical-') ? 'medical' : item.key
    let count = 0
    for (const row of schoolRows) {
      const flag = row.coverage[coverage as keyof typeof row.coverage]
      const insured = flag ?? item.sides.some(side => (side === 'personal' ? row.personalInsurance[item.key] : row.employerInsurance[item.key]) !== 0 && (side === 'personal' ? row.personalInsurance[item.key] : row.employerInsurance[item.key]) != null)
      if (insured) count++
      for (const side of item.sides) {
        const amount = side === 'personal' ? row.personalInsurance[item.key] : row.employerInsurance[item.key]
        if (amount == null || !Number.isFinite(amount) || amount < 0) {
          if (insured) blockers.push(`校聘第${row.rowIndex}行${item.label}${side === 'personal' ? '个人' : '单位'}缺少有效金额`)
          continue
        }
        if (flag === false && amount !== 0) blockers.push(`校聘第${row.rowIndex}行${item.label}标记未参保但金额为${amount}元`)
        const totals = side === 'personal' ? personal : employer
        totals[item.key] = roundCent((totals[item.key] ?? 0) + amount)
      }
    }
    counts[item.key] = count
  }
  const activeCounts = Object.fromEntries(INSURANCE_ITEMS.filter(item => item.inSocialDeclaration).map(item => [item.key, item.scope === 'temporary-only' ? 0 : active.headcount]))
  const reconciled = reconcileInsurance({ declaration: summary, temporaryPersonal: personal, temporaryEmployer: employer, temporaryHeadcount: counts, activePersonal: active.personal, activeHeadcount: activeCounts, activeMedicalPersonalMerged: active.medicalPersonalMerged })
  for (const item of reconciled.items) {
    if (item.headcountConflict?.length) blockers.push(`${item.label}申报各行人数冲突：${item.headcountConflict.join('、')}`)
    if (item.headcountMatched === false) blockers.push(`${item.label}人数不符：申报${item.declaredHeadcount}人，在职${item.activeHeadcount ?? 0}人＋校聘${item.temporaryHeadcount}人，差${item.declaredHeadcount - (item.activeHeadcount ?? 0) - item.temporaryHeadcount}人`)
    for (const side of [item.personal, item.employer]) {
      if (!side) continue
      const label = `${item.label}${side.side === 'personal' ? '个人' : '单位'}`
      if (side.declaredMissing) blockers.push(`${label}缺少本期申报行`)
      if (side.negative || side.matched === false) blockers.push(`${label}金额不符：申报${side.declared}元，在职${side.active}元＋校聘${side.temporary}元，差${(side.declared - side.active - side.temporary).toFixed(2)}元${side.negative ? '（分摊为负）' : ''}`)
    }
  }
  for (const group of reconciled.groups) if (!group.matched) blockers.push(`${group.label}金额不符：申报${group.declared}元，在职${group.active}元＋校聘${group.temporary}元，差${group.difference}元`)
  if (blockers.length) throw new Error(`本期社保无法可靠拆分，已停止生成：\n${blockers.join('\n')}`)
  const regularByItem: Record<string, number> = {}, schoolByItem: Record<string, number> = {}
  for (const item of reconciled.items) for (const side of [item.personal, item.employer]) {
    if (!side) continue
    const definition = INSURANCE_ITEMS.find(def => def.key === item.item)!
    const key = `${definition.label}（${side.side === 'personal' ? '个人' : '单位'}）`
    regularByItem[key] = side.active
    schoolByItem[key] = side.temporary
  }
  result.schoolHire = { regularByItem, byItem: schoolByItem, personal: roundCent(Object.values(personal).reduce((sum, v) => sum + (v ?? 0), 0)), employer: roundCent(Object.values(employer).reduce((sum, v) => sum + (v ?? 0), 0)), tax: schoolTax }
  return result
}
