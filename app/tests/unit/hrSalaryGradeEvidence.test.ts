import { expect, it } from 'vitest'
import { checkPeriodGrade, parseAppointmentData, parseStandardData, evidencePeriodsOverlap } from '../../src/shared/hrSalaryGradeEvidence'
import { appointmentFixture, standardFixture, evidenceMeta } from '../fixtures/hrSalaryGradeEvidence'

const input = { period: '202610', personnelId: 1, identity: 'FICTIONAL-A', name: '虚构甲', unitCode: 'TEST-U', salaryCategoryCode: 'TEST-C', amountCents: 335600 }
const appointment = () => ({ ...appointmentFixture(), ...evidenceMeta('a') })
const standard = () => ({ ...standardFixture(), ...evidenceMeta('s') })
it('DEPT-EVIDENCE 生效日期与工资执行月份独立，包含截止月，跨年正确', () => {
  const a = appointment(), s = standard()
  expect(checkPeriodGrade({ ...input, period: '202609' }, [a], [s]).status).toBe('尚未到执行月份')
  a.salary_to_period = '202612'
  expect(checkPeriodGrade({ ...input, period: '202612' }, [a], [s]).status).toBe('等级金额相符')
  expect(checkPeriodGrade({ ...input, period: '202701' }, [a], [s]).status).toBe('依据不足')
  expect(evidencePeriodsOverlap('202612', '202701', '202701', '')).toBe(true)
  expect(evidencePeriodsOverlap('202612', '202612', '202701', '')).toBe(false)
})
it('缺执行月、身份变化、标准不适用不产生确定结论', () => {
  expect(checkPeriodGrade(input, [{ ...appointment(), salary_from_period: '' }], [standard()]).status).toBe('依据不足')
  expect(checkPeriodGrade({ ...input, name: '其他人' }, [appointment()], [standard()]).status).toBe('依据不足')
  for (const change of [{ applicable_scope: 'OTHER' }, { salary_category_code: 'OTHER' }, { valid_from_period: '202611' }, { status: 'draft' as const }]) {
    expect(checkPeriodGrade(input, [appointment()], [{ ...standard(), ...change }]).status).toBe('依据不足')
  }
})
it('不同记录重叠、金额多义不按更新时间强行选择', () => {
  expect(checkPeriodGrade(input, [appointment(), { ...appointment(), sync_uid: 'a2' }], [standard()]).status).toBe('人事依据冲突')
  expect(checkPeriodGrade(input, [appointment()], [standard(), { ...standard(), sync_uid: 's2' }]).status).toBe('标准适用冲突')
  const s = standard(); s.rates[1].amount_cents = s.rates[0].amount_cents
  expect(checkPeriodGrade(input, [appointment()], [s]).status).toBe('依据不足')
  expect(checkPeriodGrade({ ...input, amountCents: 293500 }, [appointment()], [standard()]).status).toBe('等级或金额存在差异')
})
it('入口拒绝错误日期、月份、等级、重复标准及非整数分', () => {
  for (const change of [{ effective_date: '2026-02-30' }, { salary_from_period: '202613' }, { salary_to_period: '202609' }, { post_level: 14 }, { basis_document: '' }]) {
    expect(() => parseAppointmentData({ ...appointmentFixture(), ...change })).toThrow()
  }
  for (const rates of [[{ level: 7, amount_cents: 1.5 }], [{ level: 7, amount_cents: 1 }, { level: 7, amount_cents: 2 }]]) {
    expect(() => parseStandardData({ ...standardFixture(), rates })).toThrow()
  }
  expect(parseAppointmentData({ ...appointmentFixture(), salary_from_period: '' }).salary_from_period).toBe('')
})
