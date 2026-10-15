import { describe, it, expect } from 'vitest'
import { renderSchoolForms, schoolFormCss } from '../../src/shared/travelSchoolForms'

const line = { travel_date: '2026-09-16', start_place: '学校', end_place: '县城', purpose: '培训', days: 1, meal_allowance: 20, transport_fee: 100, hotel_fee: 200, city_transport_fee: 10, allowance_amount: 30, insurance_fee: 5, ticket_fee: 2 }
const app = { school_id: 1, school_name: '沭阳塘沟高级中学', applicant_name: '<张老师>', total_amount: 367, lines: [line] }
describe('两张学校差旅样表', () => {
  it('R-GZ-20261015-18：多日行程的至日期按天数推算，并正确跨月跨年', () => {
    const html = renderSchoolForms('school-expense', [{
      ...app,
      lines: [
        { ...line, travel_date: '2026-09-30', days: 2 },
        { ...line, travel_date: '2026-12-31', days: 2 }
      ]
    }])
    const rows = [...html.matchAll(/<tr class="sf-trip">([\s\S]*?)<\/tr>/g)].map(match => match[1])
    const cell = (row: string, className: string): string =>
      new RegExp(`<td class="${className}"><span class="tv-v">([^<]*)<\\/span>`).exec(row)?.[1] || ''

    expect([cell(rows[0], 'sf-c-start-date'), cell(rows[0], 'sf-c-start-day')]).toEqual(['09', '30'])
    expect([cell(rows[0], 'sf-c-end-date'), cell(rows[0], 'sf-c-end-day')]).toEqual(['10', '01'])
    expect([cell(rows[1], 'sf-c-start-date'), cell(rows[1], 'sf-c-start-day')]).toEqual(['12', '31'])
    expect([cell(rows[1], 'sf-c-end-date'), cell(rows[1], 'sf-c-end-day')]).toEqual(['01', '01'])
  })

  it('报销单各项合计包含保险订退票费，签字不预填', () => {
    const html = renderSchoolForms('school-expense', [app])
    expect(html).toContain('沭阳塘沟高级中学报销单')
    // 合计（大写）只打数字，单位字纸上已印好：367.00 → 百3 十6 元7 角0 分0
    expect(html).toContain('<span class="tv-v">叁</span>')
    expect(html).toContain('<span class="tv-v">陆</span>')
    expect(html).toContain('<span class="tv-v">柒</span>')
    // 套打契约：填写的值都包在 .tv-v 里，固定文字不包——
    // 打印时整页 visibility:hidden、只放行 .tv-v，单据是印刷好的只补值。
    // 这张表没有保险费/订退票费两列，两项已并入车船费，那一行不再打金额。
    expect(html).not.toContain('交通保险费 <span')
    // 姓名已从摘要行挪走、报销人也改成留空手写，所以这张表上不该再出现出差人姓名。
    expect(html).not.toContain('&lt;张老师&gt;')
    expect(html).toContain('<span class="sf-payer">报销人：</span>')
    expect(html).toContain('<span>审核：</span>')
  })
  it('每张最多四行，长行程分单，不丢数据', () => {
    const html = renderSchoolForms('school-expense', [{ ...app, lines: Array(5).fill(line) }])
    expect(html.match(/<section /g)).toHaveLength(2)
    // 首页 4 行合计 1468.00 → 壹肆陆捌零零
    const firstTotal = /<tr class="sf-total">([\s\S]*?)<\/tr>/.exec(html)![1]
    const digits = [...firstTotal.matchAll(/sf-upper-slot"><span class="tv-v">([^<]*)</g)].map((m) => m[1]).join('')
    expect(digits).toBe('壹肆陆捌零零')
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


describe('两张学校样表的地点口径', () => {
  // 四张单据一致：地点格子窄，只取末一级，再去掉省/市/县/区/镇/乡/街道这些后缀。
  it('起讫地点只打末一级并去掉行政区划后缀', () => {
    const multi = { travel_date: '2026-09-16', start_place: '江苏省 宿迁市 沭阳县 扎下镇', end_place: '江苏省 南京市 鼓楼区', days: 1, transport_fee: 100 }
    const plain = { travel_date: '2026-09-17', start_place: '北京市', end_place: '沭阳县桑墟镇', days: 1, transport_fee: 50 }
    const html = renderSchoolForms('school-expense', [
      { school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: 150, lines: [multi, plain] }
    ])
    // 值带着按格宽算出的行内 font-size（印刷单据不换行，改成缩字号），
    // 比的是标签里的文本，不再比整串 span。
    const values = [...html.matchAll(/<span class="tv-v"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1])
    expect(values).toContain('扎下')
    expect(values).toContain('鼓楼')
    expect(values).toContain('北京')
    // 自由文本拆不出层级，只去尾缀。
    expect(values).toContain('沭阳县桑墟')
    expect(html).not.toContain('江苏省')
  })
})

describe('打印字体口径', () => {
  // 与 E:\打印 项目的 AppFontPolicy（微软雅黑常规）、网页端针打 print-plq.css 一致。
  // 原来用宋体：笔画细，套打到印刷好的单据上发虚，针式打印机尤其明显。
  it('学校样表用微软雅黑，不再用宋体', () => {
    // 只看字体声明，别扫整段 CSS —— 注释里会提到宋体（说明为什么换掉）。
    const declarations = schoolFormCss
      .split(/\r?\n/)
      .filter((line) => /font:/.test(line) && !line.trim().startsWith('/*') && !line.trim().startsWith('*'))
    expect(declarations.length).toBeGreaterThan(0)
    for (const line of declarations) {
      expect(line, line).toContain('"Microsoft YaHei"')
      expect(line, line).not.toContain('SimSun')
    }
  })
})

describe('学校报销单的合计（大写）', () => {
  // 纸上已经印好「仟佰拾万仟佰拾元角分」这排单位字，所以只打大写数字，一个数字对一个单位格。
  // 整串「叁佰陆拾柒元整」打上去会和印好的单位字叠在一起。
  const digitsOf = (amount: number): string => {
    const html = renderSchoolForms('school-expense', [{
      school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: amount,
      lines: [{ travel_date: '2026-09-16', start_place: '甲', end_place: '乙', days: 1, transport_fee: amount }]
    }])
    const row = /<tr class="sf-total">([\s\S]*?)<\/tr>/.exec(html)![1]
    return [...row.matchAll(/sf-upper-slot"><span class="tv-v">([^<]*)</g)].map((m) => m[1]).join('')
  }

  it('按位打大写数字，最后一位始终落在「分」上', () => {
    expect(digitsOf(367)).toBe('叁陆柒零零')      // 百3 十6 元7 角0 分0
    expect(digitsOf(305)).toBe('叁零伍零零')      // 中间的 0 也要占位
    expect(digitsOf(367.85)).toBe('叁陆柒捌伍')
    expect(digitsOf(12345.6)).toBe('壹贰叁肆伍陆零')
    expect(digitsOf(0.05)).toBe('伍')             // 右对齐，只落在分位
  })

  it('不再把「元整」那种整串大写打上去', () => {
    const html = renderSchoolForms('school-expense', [{
      school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: 367,
      lines: [{ travel_date: '2026-09-16', start_place: '甲', end_place: '乙', days: 1, transport_fee: 367 }]
    }])
    expect(html).not.toContain('<span class="tv-v">叁佰陆拾柒元整</span>')
    // 「合计（大写）：」是纸上的固定文字，不包在 .tv-v 里，不打印。
    expect(html).toContain('合计（大写）：<span class="sf-upper-digits">')
  })

  it('审核监督表的大写不受影响，那张仍然整串打', () => {
    const html = renderSchoolForms('school-audit', [{
      school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: 367, lines: []
    }])
    expect(html).toContain('叁佰陆拾柒元整')
  })
})

describe('学校报销单没有保险费和订退票费两列', () => {
  // 这张表上没有这两项，两项合计并进车船费；明细金额也不再把它们扣掉，
  // 否则金额格和车船费对不上。
  const line = {
    travel_date: '2026-09-16', start_place: '甲', end_place: '乙', purpose: '培训', days: 1,
    transport_fee: 100, insurance_fee: 5, ticket_fee: 2.5,
    hotel_fee: 180, meal_allowance: 100, city_transport_fee: 20, allowance_amount: 80
  }
  const html = renderSchoolForms('school-expense', [
    { school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: 487.5, lines: [line] }
  ])
  const printed = [...html.matchAll(/<span class="tv-v">([^<]*)<\/span>/g)].map((m) => m[1])

  it('车船费 = 车船费 + 保险费 + 订退票费', () => {
    // sf-money 三格依次是：车船费、住宿费、市内交通费。只看第一格。
    // 车船费那格还带列微调的类，正则要允许附加 class。
    const money = [...html.matchAll(/<td class="sf-money[^"]*">(?:<span class="tv-v"[^>]*>([^<]*)<\/span>)?/g)]
      .map((m) => m[1] || '')
    // 金额口径与差旅费报销单一致（两张纸配套钉在一起交，共用 printedAmount）：
    // 0 留空、整数不带小数位、有小数才打到两位且不补尾零。
    expect(money[0], '车船费应为 100+5+2.5').toBe('107.5')
    expect(money[1], '住宿费').toBe('180')
    expect(money[2], '市内交通费 = 80+20').toBe('100')
  })

  it('保险费、订退票费那一行不再打任何金额', () => {
    expect(html).not.toContain('交通保险费 <span')
    expect(html).not.toContain('订（退）票费 <span')
  })

  it('明细金额不再扣除这两项，与合计一致', () => {
    // 100+5+2.5+180+100+20+80 = 487.50 -> 48750 分
    const digits = printed.filter((one) => /^[0-9]$/.test(one)).join('')
    expect(digits).toContain('48750')
  })

  it('说明里写清楚了并入口径', () => {
    expect(html).toContain('交通保险费、订（退）票费并入车船费')
  })
})

describe('金额格以最右的「分」为基准', () => {
  // 纸上每列 5mm，版面里一列 8.9mm，所以每格要按「离分几格」往右收。
  // 金额是从右往左填的：位数变了，「分」不能跟着动。
  // 具体毫米数是对纸调出来的，不写进断言；这里只锁「从右数」这个口径。
  const indexesOf = (amount: number): number[] => {
    const html = renderSchoolForms('school-expense', [{
      school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: amount,
      lines: [{ travel_date: '2026-09-16', start_place: '甲', end_place: '乙', days: 1, transport_fee: amount }]
    }])
    const row = /<tr class="sf-trip">([\s\S]*?)<\/tr>/.exec(html)![1]
    return [...row.matchAll(/style="--sf-a:(\d+)"/g)].map((m) => Number(m[1]))
  }

  it('每格带着离「分」多少格，最右一格是 0', () => {
    expect(indexesOf(367)).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0])
    // 金额位数再变，最右一格仍然是 0（左边补空格）。
    expect(indexesOf(12345.67).at(-1)).toBe(0)
    expect(indexesOf(0.05)).toHaveLength(9)
  })

  it('CSS 把基准和列距拆成两个变量，换机器只改这两个值', () => {
    expect(schoolFormCss).toContain('--sf-amt-left')
    expect(schoolFormCss).toContain('--sf-amt-pitch')
    expect(schoolFormCss).toContain('var(--sf-amt-pitch, 0mm) * var(--sf-a, 0)')
  })
})

describe('学校报销单金额格带人民币符号', () => {
  it('首位数字前补 ¥，堵住前面的空格', () => {
    const html = renderSchoolForms('school-expense', [
      { school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: 367,
        lines: [{ travel_date: '2026-09-16', start_place: '甲', end_place: '乙', days: 1, transport_fee: 367 }] }
    ])
    expect(html).toContain('<span class="tv-v">¥</span>')
  })

  it('九位全满时没有空格可放，不补也不报错', () => {
    expect(() => renderSchoolForms('school-expense', [
      { school_id: 1, school_name: '某校', applicant_name: '张老师', total_amount: 9999999.99,
        lines: [{ travel_date: '2026-09-16', start_place: '甲', end_place: '乙', days: 1, transport_fee: 9999999.99 }] }
    ])).not.toThrow()
  })
})

 it('会务费打印到专栏并计入每页大小写金额，旧记录留空', () => {
  const html = renderSchoolForms('school-expense', [{ ...app, lines: [{ ...line, meeting_fee: 125.5 }] }])
  expect(html).toMatch(/sf-c-meeting"><span[^>]*>125\.5<\/span>/)
  const total = /<tr class="sf-total">([\s\S]*?)<\/tr>/.exec(html)![1]
  const digits = [...total.matchAll(/sf-upper-slot"><span class="tv-v">([^<]*)</g)].map(m => m[1]).join('')
  expect(digits).toBe('肆玖贰伍零')
  const amounts = [...total.matchAll(/sf-amount-cell[^>]*><span class="tv-v">([^<]*)</g)].map(m => m[1]).join('')
  expect(amounts).toBe('¥49250')
  const legacy = renderSchoolForms('school-expense', [app])
  expect(legacy).toContain('<td class="sf-money sf-c-meeting"></td>')
 })
