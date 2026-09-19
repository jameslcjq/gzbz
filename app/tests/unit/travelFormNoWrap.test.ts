import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { renderSchoolForms, schoolFormCss } from '../../src/shared/travelSchoolForms'
import { clipToWidth, fitFontPt, printedValueFit } from '../../src/shared/travelFormPrimitives'

const source = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8')
// 注释里会引用被废掉的写法（说明为什么改），扫声明前先把注释去掉。
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '')
const VIEW = 'src/renderer/src/reimbursement/modules/reimbursement/views/TravelReimbursementDocuments.vue'

describe('四张单据一格都不换行', () => {
  // 单据是印刷好的，格子是纸上一个固定的物理框。换行的第二行落到格线外，
  // 而且行一变高就把它下面所有行顶下去 —— 版面总高变了，纵向拉伸比例跟着变，整张表错行。
  // 真出过这个事：示例数据事由短、不换行，真实数据事由长、换了行，
  // 同一套套打参数打出来差 5mm，现象是「从报销事由摘要开始整体偏低」。
  it('学校两张表：根节点 nowrap，不再有 overflow-wrap:anywhere', () => {
    expect(schoolFormCss).toContain('white-space: nowrap')
    // overflow-wrap:anywhere 比普通换行还激进，能从数字中间断开。
    expect(withoutComments(schoolFormCss)).not.toMatch(/overflow-wrap\s*:/)
  })

  it('登记单、报销单：没有任何一处放开换行', () => {
    expect(withoutComments(source(VIEW))).not.toContain('white-space: normal')
  })

  it('屏幕预览不覆盖 padding —— 版面高度是在屏幕上实测的', () => {
    // measureDesignHeight 量的是屏幕上那个盒子，打印用的是打印样式。
    // 两个盒子的内边距一旦不同，实测值就不等于真实打印高度：原来屏幕是 12px、
    // 打印是 5mm 0，实测永远小 3.65mm，纵向比例偏大 2.3%，越往下印得越低。
    const screenRule = /@media screen \{ \.school-form \{([^}]*)\}/.exec(schoolFormCss)
    expect(screenRule, '找不到屏幕预览那条规则').toBeTruthy()
    expect(screenRule![1], '别在这里覆盖 padding').not.toContain('padding')
  })
})

describe('装不下就缩字号，再装不下就截断', () => {
  it('缩字号有下限，不会缩到看不清', () => {
    expect(fitFontPt('参加培训', 40, 12.5), '装得下就用基准字号').toBe(12.5)
    expect(fitFontPt('参加培训'.repeat(6), 40, 12.5)).toBeLessThan(12.5)
    expect(fitFontPt('参加培训'.repeat(60), 40, 12.5), '缩到下限为止').toBe(6)
  })

  it('半角按半个字宽算', () => {
    expect(fitFontPt('ABCD', 10, 12)).toBe(fitFontPt('中中', 10, 12))
  })

  it('缩到下限还放不下就截断加省略号', () => {
    const long = '参加会议'.repeat(30)
    const clipped = clipToWidth(long, 40, 6)
    expect(clipped.endsWith('…')).toBe(true)
    expect(clipped.length).toBeLessThan(long.length)
  })

  it('先截断后转义，不会把实体切成半截', () => {
    const html = printedValueFit('<张>&老师'.repeat(20), 20, 10)
    expect(html.match(/&(?!(amp|lt|gt|quot|#39);)/g), '出现了半截实体').toBeNull()
  })
})

describe('版面高度与数据无关', () => {
  // 事由长短只改字号，不改行数 —— 这是「换一批数据就偏 5mm」的根治点。
  const render = (purpose: string): string =>
    renderSchoolForms('school-expense', [
      {
        school_id: 1,
        school_name: '某校',
        applicant_name: '张老师',
        total_amount: 100,
        lines: [
          { travel_date: '2026-09-16', start_place: '甲', end_place: '乙', purpose, days: 1, transport_fee: 100 }
        ]
      }
    ])

  // 2.6.30 起版面就是纸面尺寸（225×135mm，零缩放），字号写的也是纸上的 pt：
  // 基准 FIT_PT.meta = 10.12（原版面 12.5 × 0.81），下限 MIN_PT = 5（原版面 6 × 0.833）。
  // 事由格还从 colspan=15 单格变成 rowspan=2 + .sf-reason-wrap（纸上本来就印了两行）。
  const reasonPt = (html: string): number => {
    const matched =
      /<td colspan="15"[^>]*class="[^"]*sf-reason-cell[^"]*"[^>]*><span class="tv-v sf-reason-wrap" style="font-size:([\d.]+)pt"/.exec(html)
    expect(matched, '报销事由摘要那一格应该带按格宽算出来的字号').toBeTruthy()
    return Number(matched![1])
  }

  it('事由越长字号越小，不靠换行消化', () => {
    expect(reasonPt(render('参加培训'))).toBe(10.12)
    expect(reasonPt(render('参加县教育局组织的教学能力提升专项培训并送报表'.repeat(3)))).toBeLessThan(10.12)
  })

  it('长到极限也只是截断，仍然一行', () => {
    const html = render('参加会议'.repeat(80))
    expect(html).toContain('…')
    expect(reasonPt(html)).toBe(5)
  })
})
