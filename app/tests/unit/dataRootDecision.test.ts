import { describe, expect, it } from 'vitest'
import { decideDataRoot } from '../../src/shared/dataRootDecision'

/**
 * 业务数据根目录的选择。
 *
 * 这里守的是一个会**把数据劈成两份**的场景：D 盘临时不可用（移动硬盘没插、域策略抖动）时
 * 在 C 盘新建了空库，用户录了一天数据；D 盘回来后启动又切回旧库，那天的数据从此看不见，
 * 而且两边都「正常」，没有任何提示。
 *
 * 所以选定之后要钉住，钉住的盘不可用时**不换地方**——宁可启动不了，也不能默默分叉。
 */

const D = 'D:\\laojiu\\gzbz'
const C = 'C:\\laojiu\\gzbz'
const HOME = 'C:\\Users\\work\\laojiu\\gzbz'
const CANDIDATES = [D, C, HOME]

function decide(options: {
  pinnedRoot?: string
  existing?: readonly string[]
  writable?: readonly string[]
}) {
  const existing = new Set(options.existing ?? [])
  const writable = new Set(options.writable ?? CANDIDATES)
  return decideDataRoot({
    candidates: CANDIDATES,
    pinnedRoot: options.pinnedRoot,
    hasDataDir: (root) => existing.has(root),
    canCreateAndWrite: (root) => writable.has(root)
  })
}

describe('没钉过时的两轮判断', () => {
  it('首选盘已有数据目录就用它', () => {
    expect(decide({ existing: [D] })).toMatchObject({ root: D, reason: 'existing', usedFallback: false, shouldPin: true })
  })

  it('只有 C 盘有数据目录时用 C 盘，并标记用了兜底', () => {
    expect(decide({ existing: [C] })).toMatchObject({ root: C, reason: 'existing', usedFallback: true, shouldPin: true })
  })

  it('全新安装取第一个可写的候选', () => {
    expect(decide({ writable: [C, HOME] })).toMatchObject({ root: C, reason: 'created', usedFallback: true, shouldPin: true })
  })

  it('候选全不可用时不抛异常，交给主进程弹窗', () => {
    const decision = decide({ writable: [] })
    expect(decision.reason).toBe('failed')
    expect(decision.root).toBe(D)
    expect(decision.shouldPin).toBe(false)
    expect(decision.failureMessage).toContain('无法创建或写入数据目录')
  })

  // 选完必须钉住，否则下次启动又要重新猜。
  it('每种成功落点都要求写钉子', () => {
    expect(decide({ existing: [D] }).shouldPin).toBe(true)
    expect(decide({ writable: [C, HOME] }).shouldPin).toBe(true)
  })
})

describe('钉住之后不再改主意', () => {
  it('钉在 C 盘时，即使 D 盘回来了也留在 C 盘', () => {
    // 这正是分叉那一幕：D 盘的旧库还在，但钉住期间录的数据在 C 盘。
    const decision = decide({ pinnedRoot: C, existing: [D, C] })
    expect(decision).toMatchObject({ root: C, reason: 'pinned', usedFallback: true, shouldPin: false })
  })

  it('钉住的位置还没建目录但可写时照样用它', () => {
    expect(decide({ pinnedRoot: C, existing: [D], writable: [D, C, HOME] })).toMatchObject({
      root: C,
      reason: 'pinned'
    })
  })

  it('钉住的盘不可用时判定失败，绝不另起炉灶', () => {
    // 这一条是整个修复的核心：换个盘新建空库，就是第二次分叉。
    const decision = decide({ pinnedRoot: D, existing: [], writable: [C, HOME] })
    expect(decision.reason).toBe('failed')
    expect(decision.root).toBe(D)
    expect(decision.failureMessage).toContain('不会自动换位置')
    expect(decision.shouldPin).toBe(false)
  })

  it('钉住首选盘时不算兜底', () => {
    expect(decide({ pinnedRoot: D, existing: [D] })).toMatchObject({ usedFallback: false })
  })

  it('钉子是空串按没钉过处理——文件坏了不能让程序起不来', () => {
    expect(decide({ pinnedRoot: '   ', existing: [D] })).toMatchObject({ reason: 'existing', root: D })
  })
})
