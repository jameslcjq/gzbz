import { describe, it, expect } from 'vitest'
import { renderSchoolForms } from '../../src/shared/travelSchoolForms'

const line = { travel_date: '2026-09-16', start_place: '学校', end_place: '县城', purpose: '培训', days: 1, meal_allowance: 20, transport_fee: 100, hotel_fee: 200, city_transport_fee: 10, allowance_amount: 30, insurance_fee: 5, ticket_fee: 2 }
const app = { school_id: 1, school_name: '沭阳塘沟高级中学', applicant_name: '<张老师>', total_amount: 367, lines: [line] }
describe('两张学校差旅样表', () => {
  it('报销单各项合计包含保险订退票费，签字不预填', () => {
    const html = renderSchoolForms('school-expense', [app])
    expect(html).toContain('沭阳塘沟高级中学报销单')
    expect(html).toContain('叁佰陆拾柒元整')
    // 套打契约：填写的值都包在 .tv-v 里，固定文字不包——
    // 打印时整页 visibility:hidden、只放行 .tv-v，单据是印刷好的只补值。
    expect(html).toContain('交通保险费 <span class="tv-v">5.00</span> 元')
    expect(html).toContain('<span class="tv-v">&lt;张老师&gt;</span>')
    expect(html).toContain('<span>审核：</span>')
  })
  it('每张最多四行，长行程分单，不丢数据', () => {
    const html = renderSchoolForms('school-expense', [{ ...app, lines: Array(5).fill(line) }])
    expect(html.match(/<section /g)).toHaveLength(2)
    expect(html).toContain('壹仟肆佰陆拾捌元整')
    expect(html).toContain('第 2 / 2 张')
  })
  it('监督表按学校设置输出标题、科目与总额', () => {
    const html = renderSchoolForms('school-audit', [app], { '1': { unitName: '另一学校', reimbursementSubject: '差旅费' } })
    expect(html).toContain('另一学校财务支出审核监督表')
    expect(html).toContain('差旅费')
    expect(html).toContain('367.00')
    expect(html).toContain('公示时间及情况')
  })
})
