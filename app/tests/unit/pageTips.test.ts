import { describe, expect, it } from 'vitest'
import {
  getPageTip,
  PAGE_TIPS,
  parsePageTipMarkdown
} from '../../src/renderer/src/components/pageTips'

describe('提示 markdown 解析', () => {
  it('取 # 作标题、## 作每条小标题', () => {
    const tip = parsePageTipMarkdown(['# 标题', '', '## 第一步', '', '做这个。'].join('\n'))
    expect(tip).toEqual({
      title: '标题',
      items: [{ heading: '第一步', body: '做这个。' }]
    })
  })

  it('同一段内的换行直接拼接，中文之间不插空格', () => {
    const tip = parsePageTipMarkdown(['# T', '## H', '前半句', '后半句'].join('\n'))
    expect(tip!.items[0].body).toBe('前半句后半句')
  })

  it('空行分段，段落之间保留换行', () => {
    const tip = parsePageTipMarkdown(['# T', '## H', '第一段', '', '第二段'].join('\n'))
    expect(tip!.items[0].body).toBe('第一段\n第二段')
  })

  it('CRLF 行尾也能解析', () => {
    const tip = parsePageTipMarkdown('# 标题\r\n\r\n## 小标题\r\n\r\n正文。\r\n')
    expect(tip!.title).toBe('标题')
    expect(tip!.items[0]).toEqual({ heading: '小标题', body: '正文。' })
  })

  it('小标题前的游离文字不会被当成正文', () => {
    const tip = parsePageTipMarkdown(['# T', '这段没有归属', '## H', '正文'].join('\n'))
    expect(tip!.items).toHaveLength(1)
    expect(tip!.items[0].body).toBe('正文')
  })

  it('只有小标题的条目保留，正文为空', () => {
    const tip = parsePageTipMarkdown(['# T', '## 只有标题', '## 有内容', '正文'].join('\n'))
    expect(tip!.items).toEqual([
      { heading: '只有标题', body: '' },
      { heading: '有内容', body: '正文' }
    ])
  })

  it('没有标题或没有条目时返回 null，按钮就不会渲染', () => {
    expect(parsePageTipMarkdown('')).toBeNull()
    expect(parsePageTipMarkdown('## 只有小标题\n正文')).toBeNull()
    expect(parsePageTipMarkdown('# 只有标题')).toBeNull()
    expect(parsePageTipMarkdown(undefined as never)).toBeNull()
  })
})

describe('已登记的页面提示', () => {
  it('三个业务页都取得到', () => {
    expect(getPageTip('payroll.monthly')).not.toBeNull()
    expect(getPageTip('reimbursement.invoice')).not.toBeNull()
    expect(getPageTip('reimbursement.travel')).not.toBeNull()
  })

  it('没登记的页面取不到', () => {
    expect(getPageTip('不存在的页面')).toBeNull()
    expect(getPageTip('')).toBeNull()
    expect(getPageTip(undefined)).toBeNull()
  })

  it('每一页都有标题且至少一条，不出现点开是空的入口', () => {
    expect(Object.keys(PAGE_TIPS).length).toBeGreaterThan(0)
    for (const [key, tip] of Object.entries(PAGE_TIPS)) {
      expect(tip.title, `${key} 缺标题`).toBeTruthy()
      expect(tip.items.length, `${key} 没有条目`).toBeGreaterThan(0)
      for (const item of tip.items) {
        expect(item.heading, `${key} 有条目缺小标题`).toBeTruthy()
      }
    }
  })

  it('发票流程有「确认已生成并入库」这一步，差旅讲到不点确认就不算报完', () => {
    // 这两页最大的坑是同一个：生成了文件不等于入了库。
    const invoice = getPageTip('reimbursement.invoice')!
    expect(invoice.items.map((i) => i.heading)).toContain('5. 确认已生成并入库')
    const travel = getPageTip('reimbursement.travel')!
    expect(travel.items.map((i) => i.body).join('')).toContain('必须点「确认报账」纳入批次')
  })

  it('工资报账讲清楚预处理会自动继续生成', () => {
    const all = getPageTip('payroll.monthly')!.items.map((i) => i.body).join('')
    expect(all).toContain('自动继续生成报表')
    expect(all).toContain('有提醒会停下')
  })

  it('月结四步都讲到，包含确认框漏写的保存历史', () => {
    const item = getPageTip('payroll.monthly')!.items.find((i) => i.heading.includes('月结'))
    expect(item?.body).toContain('保存当月历史')
    expect(item?.body).toContain('归档报账文件')
    expect(item?.body).toContain('补发工资与补扣工资')
    expect(item?.body).toContain('前滚到下月')
    expect(item?.body).toContain('月结后本月不能再做工资报账或重新生成报表')
  })

  it('只讲按下去会发生什么，不催促操作', () => {
    for (const tip of Object.values(PAGE_TIPS)) {
      for (const item of tip.items) {
        expect(item.body).not.toContain('请点击')
        expect(item.body).not.toContain('请立即')
      }
    }
  })

  it('差旅说明接收后以本地为准以及断网可继续办理', () => {
    const travel = getPageTip('reimbursement.travel')!
    const all = travel.items.map((i) => i.body).join('')
    expect(all).toContain('审核、修改、作废和报账都以本地为准')
    expect(all).toContain('断网时，已经接收的登记仍可以查看、修改、作废、打印和报账')
  })
})

describe('工资报账流程按数据源模式显示', () => {
  it('工资表模式要放工资表，本地数据模式不提工资表，其余步骤相同', () => {
    const workbook = getPageTip('payroll.monthly')!
    const local = getPageTip('payroll.monthly-local')!
    expect(workbook.items[0].body).toContain('将工资表、社保、个税文件放进数据导入目录')
    expect(local.items[0].body).toContain('将社保、个税文件放进数据导入目录')
    expect(local.items[0].body).not.toContain('工资表')
    expect(local.items.slice(1)).toEqual(workbook.items.slice(1))
  })
})
