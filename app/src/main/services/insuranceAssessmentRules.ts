import type { AssessmentInput, InsuranceField } from '../../shared/insuranceAssessment'
import { inspectInsuranceAssessmentWorkbook } from './insuranceAssessmentReadOnly'

export const insuranceFields: InsuranceField[] = ['养老保险缴费', '职业年金缴费', '医疗保险', '失业保险']
// V7 Int(abs(value)*100+0.5), retaining Double arithmetic (no epsilon or new decimal contract).
export const v7Money = (value: number): number => Math.sign(value) * Math.floor(Math.abs(value) * 100 + 0.5) / 100
export function personalMoney(value: unknown): number {
  const text = String(value ?? '').trim().replace(/,/g, '')
  if (!/^\d+(\.\d+)?$/.test(text) || !Number.isFinite(Number(text)) || Number(text) * 100 > Number.MAX_SAFE_INTEGER) throw new Error('个人金额缺失、负数或格式不明确')
  return v7Money(Number(text))
}
export function assessmentMonth(value: unknown): string {
  const text = String(value ?? '').trim()
  const match = /^(\d{4})[-/年]?(\d{2})(?:[-/月]\d{1,2}日?)?$/.exec(text)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) throw new Error('所属月份必须明确为YYYY-MM或YYYYMM')
  return `${match[1]}-${match[2]}`
}
export type AssessedPerson = { idCard: string; name: string; month: string; values: Partial<Record<InsuranceField, number>> }
export function parseAssessmentFiles(input: AssessmentInput, bytes: Map<string, Buffer>, unitName: string, unitCode: string) {
  const blockers: string[] = []
  const entries = new Map<string, { idCard: string; name: string; month: string; amounts: Map<string, number>; medicalMode?: string }>()
  for (const file of input.files) {
    const inspection = inspectInsuranceAssessmentWorkbook(file.path, bytes.get(file.path))
    if (!inspection.sheets.some(sheet => sheet.headerRow !== null)) blockers.push(`${file.kind} 所选文件没有可识别的核定表头`)
    for (const sheet of inspection.sheets) {
      // Cover/instruction sheets do not count as insurance data.
      if (sheet.headerRow === null) continue
      blockers.push(...sheet.issues.map(issue => `${sheet.sheetName}: ${issue}`))
      for (const row of sheet.rows) {
        try {
          if (row.issues.length) throw new Error(row.issues.join('；'))
          const cell = (field: keyof typeof row.cells) => {
            const cells = row.cells[field]
            if (!cells || cells.length !== 1 || cells[0].formula) throw new Error('缺失或重复列：' + field)
            return cells[0].value
          }
          const idCard = String(cell('identity') ?? '').trim().toUpperCase()
          if (!/^(\d{15}|\d{17}[\dX])$/.test(idCard)) throw new Error('证件号码格式不明确')
          if (input.excludedIds.includes(idCard)) continue
          const name = String(cell('name') ?? '').trim()
          const sourceName = row.cells.unitName ? String(cell('unitName') ?? '').trim() : ''
          const sourceCode = row.cells.unitCode ? String(cell('unitCode') ?? '').trim() : ''
          if ((!sourceName && !sourceCode) || (sourceName && sourceName !== unitName) || (sourceCode && sourceCode !== unitCode)) throw new Error('来源单位不一致')
          const start = assessmentMonth(cell('periodStart')), end = assessmentMonth(cell('periodEnd'))
          // One monthly amount cannot be assumed to cover a cumulative multi-month payment.
          if (start !== end) throw new Error('来源跨月金额不能自动当作每月标准，请提供逐月明细')
          const amount = personalMoney(cell('personalAmount'))
          const key = idCard + '|' + start
          const item = entries.get(key) ?? { idCard, name, month: start, amounts: new Map<string, number>() }
          if (item.name !== name) throw new Error('同证件姓名冲突')
          const existing = item.amounts.get(file.kind)
          if (existing !== undefined && existing !== amount) throw new Error('同人同月同险种金额冲突')
          if (file.kind === 'medical') {
            if (!file.medicalMode || !['included','excluded','separate'].includes(file.medicalMode) || (item.medicalMode && item.medicalMode !== file.medicalMode)) throw new Error('医疗5元含义未明确或冲突')
            item.medicalMode = file.medicalMode
          }
          item.amounts.set(file.kind, amount); entries.set(key, item)
        } catch (error) { blockers.push(`${sheet.sheetName} 第${row.rowNumber}行：${(error as Error).message}`) }
      }
    }
  }
  const people: AssessedPerson[] = []
  for (const item of entries.values()) {
    const amounts = item.amounts
    const pension = input.employment === 'established' ? 'pension-established' : 'pension-employee'
    if (amounts.has('pension-established') && amounts.has('pension-employee')) {
      blockers.push(`${item.name} ${item.month} 同时命中两类养老，需排除冲突来源`)
      continue
    }
    const needed = [pension, 'annuity', 'medical', 'unemployment']
    if (input.employment === 'temporary') {
      blockers.push(`${item.name} 临时人员只生成核对资料，适用险种未经确认不得写正式工资`)
      people.push({ idCard:item.idCard, name:item.name, month:item.month, values: {
        ...(amounts.has(pension) ? {养老保险缴费:amounts.get(pension)!} : {}),
        ...(amounts.has('annuity') ? {职业年金缴费:amounts.get('annuity')!} : {}),
        ...(amounts.has('medical') && item.medicalMode === 'included' ? {医疗保险:amounts.get('medical')!} : {}),
        ...(amounts.has('medical') && item.medicalMode === 'excluded' ? {医疗保险:v7Money(amounts.get('medical')!+5)} : {}),
        ...(amounts.has('medical') && item.medicalMode === 'separate' && amounts.get('major-medical') === 5 ? {医疗保险:v7Money(amounts.get('medical')!+5)} : {}),
        ...(amounts.has('unemployment') ? {失业保险:amounts.get('unemployment')!} : {})
      } })
      continue
    }
    if (needed.some(kind => !amounts.has(kind))) {
      blockers.push(`${item.name} ${item.month} 缺少适用四项个人金额`); continue
    }
    let medical = amounts.get('medical')!
    if (item.medicalMode === 'excluded') medical = v7Money(medical + 5)
    if (item.medicalMode === 'separate') {
      if (amounts.get('major-medical') !== 5) { blockers.push(`${item.name} 大病单列金额非明确5元`); continue }
      medical = v7Money(medical + 5)
    } else if (amounts.has('major-medical')) { blockers.push(`${item.name} 大病另有记录但未选择单列，需核查`); continue }
    people.push({ idCard: item.idCard, name: item.name, month: item.month, values: {
      养老保险缴费: amounts.get(pension)!, 职业年金缴费: amounts.get('annuity')!, 医疗保险: medical, 失业保险: amounts.get('unemployment')!
    } })
  }
  if (!people.length) blockers.push('没有可核定的完整人员月份记录')
  return { people, blockers: [...new Set(blockers)] }
}
