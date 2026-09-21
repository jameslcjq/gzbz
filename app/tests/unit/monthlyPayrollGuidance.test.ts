import { describe, expect, it } from 'vitest'
import {
  buildMonthlyPayrollGuidance,
  MONTHLY_PAYROLL_STATIC_NOTES,
  type GuidanceRunInput
} from '../../src/renderer/src/components/monthlyPayrollGuidance'

const run = (patch: Partial<GuidanceRunInput> = {}): GuidanceRunInput => ({
  id: 12,
  createdAt: '2026-09-07 16:40:19',
  archivedAt: null,
  isOutdated: false,
  outdatedReason: null,
  canArchive: false,
  ...patch
})

const build = (monthDisplay: string, isCurrent: boolean, r: GuidanceRunInput | null) =>
  buildMonthlyPayrollGuidance({ monthDisplay, isCurrentNaturalMonth: isCurrent, run: r })

describe('月份提示', () => {
  it('当前自然月只陈述看的是哪个月', () => {
    expect(build('2026年9月', true, null).month).toEqual({
      text: '当前查看：2026年9月',
      tone: 'info'
    })
  })

  it('非当前自然月补上既有的原话提示', () => {
    const line = build('2026年8月', false, null).month
    expect(line.tone).toBe('warning')
    expect(line.text).toContain('（非当前自然月）')
    expect(line.text).toContain('工资报账只能处理当月业务，请切回当前月份。')
  })

  it('月份文案里不出现工资表业务期间的说法', () => {
    // 页面拿不到三张表停在哪个月（currentPeriodKey 是系统日期），不能提。
    const both = [build('2026年9月', true, null), build('2026年8月', false, null)]
    for (const g of both) {
      expect(g.month.text).not.toContain('三张表')
      expect(g.month.text).not.toContain('工资表停')
      expect(g.month.text).not.toContain('业务期间')
    }
  })

  it('月份为空时退回中性措辞', () => {
    expect(build('', true, null).month.text).toBe('当前查看：当前月份')
    expect(build('   ', false, null).month.text).toContain('当前查看：当前月份')
  })
})

describe('记录提示', () => {
  it('本月没有记录', () => {
    expect(build('2026年9月', true, null).record).toEqual({
      text: '本月暂无报账记录。',
      tone: 'info'
    })
  })

  it('已月结', () => {
    const line = build('2026年9月', true, run({ archivedAt: '2026-09-07T08:58:13.205Z' })).record
    expect(line.tone).toBe('info')
    expect(line.text).toContain('记录 #12（生成于 2026-09-07 16:40:19）')
    expect(line.text).toContain('已月结')
    expect(line.text).toContain('本月不能再做工资报账或重新生成报表')
  })

  it('已过期且带原因时，原样显示 outdatedReason', () => {
    const line = build(
      '2026年9月',
      true,
      run({ isOutdated: true, outdatedReason: '一体化导入了本期数据，报表需重新生成' })
    ).record
    expect(line.tone).toBe('warning')
    expect(line.text).toBe(
      '记录 #12（生成于 2026-09-07 16:40:19）：已过期——一体化导入了本期数据，报表需重新生成'
    )
  })

  it('已过期但没有原因时不编原因', () => {
    const line = build('2026年9月', true, run({ isOutdated: true, outdatedReason: null })).record
    expect(line.text).toBe('记录 #12（生成于 2026-09-07 16:40:19）：已过期。')
    expect(line.text).not.toContain('——')
  })

  it('可发起月结', () => {
    const line = build('2026年9月', true, run({ canArchive: true })).record
    expect(line.tone).toBe('success')
    expect(line.text).toContain('可发起月结')
  })

  it('不满足条件时只说暂不满足，不复制「社保文件未补齐」', () => {
    // 缺的可能是 insuranceImportPath 而非社保源文件，既有那句会指错方向。
    const line = build('2026年9月', true, run({ canArchive: false })).record
    expect(line.text).toContain('暂不满足月结条件')
    expect(line.text).not.toContain('社保')
  })

  it('已月结优先于 canArchive，已过期优先于 canArchive', () => {
    // canArchiveRun 要求 !archivedAt && !isOutdated，这两种情况下它必然为 false；
    // 即使调用方误传 true，也不能说成「可发起月结」。
    const archived = build('2026年9月', true, run({ archivedAt: '2026-09-07', canArchive: true }))
    expect(archived.record.text).toContain('已月结')
    const outdated = build('2026年9月', true, run({ isOutdated: true, canArchive: true }))
    expect(outdated.record.text).toContain('已过期')
  })

  it('不把记录称作「正在展示的报表」', () => {
    // pickLatestMonthRun 是「已月结优先、再 id 降序」，默认选中的未必是最新那条。
    const line = build('2026年9月', true, run({ canArchive: true })).record
    expect(line.text).not.toContain('正在展示')
    expect(line.text).not.toContain('当前报表')
  })

  it('「可发起月结」不承诺归档对象', () => {
    const line = build('2026年9月', true, run({ canArchive: true })).record
    expect(line.text).not.toContain('将归档')
    expect(line.text).not.toContain('会归档这条')
  })
})

describe('记录标识降级', () => {
  it('只有 id', () => {
    const line = build('2026年9月', true, run({ createdAt: null })).record
    expect(line.text).toContain('记录 #12：')
    expect(line.text).not.toContain('生成于')
  })

  it('只有生成时间', () => {
    const line = build('2026年9月', true, run({ id: null })).record
    expect(line.text).toContain('记录（生成于 2026-09-07 16:40:19）')
  })

  it('两者都没有', () => {
    const line = build('2026年9月', true, run({ id: null, createdAt: '  ' })).record
    expect(line.text).toBe('本月记录：暂不满足月结条件。')
  })
})

describe('常驻说明', () => {
  it('讲清楚预处理会自动继续生成', () => {
    const note = MONTHLY_PAYROLL_STATIC_NOTES.find((n) => n.title.includes('工资报账'))
    expect(note?.body).toContain('自动继续生成报表')
    expect(note?.body).toContain('有提醒会停下')
  })

  it('月结四步都讲到，包含确认框漏写的保存历史', () => {
    const note = MONTHLY_PAYROLL_STATIC_NOTES.find((n) => n.title === '月结')
    expect(note?.body).toContain('保存当月历史')
    expect(note?.body).toContain('归档报账文件')
    expect(note?.body).toContain('补发工资与补扣工资')
    expect(note?.body).toContain('前滚到下月')
    expect(note?.body).toContain('月结后本月不能再做工资报账或重新生成报表')
  })

  it('常驻说明不催促操作', () => {
    for (const note of MONTHLY_PAYROLL_STATIC_NOTES) {
      expect(note.body).not.toContain('请点击')
      expect(note.body).not.toContain('下一步')
    }
  })
})
