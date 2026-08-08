import { describe, expect, it } from 'vitest'
import {
  computeLocalReconcileFingerprint,
  evaluateSealReconcileGate,
  parseReconcileBatchMeta,
  reconcileMethodLabel
} from '../../src/shared/localReconcileState'
import type { ReconcileRow } from '../../src/shared/salaryReconcile'

/**
 * 月结封存的验收门禁。
 *
 * 业务规则只有一句：**一体化与本地完全一致后才能封存**。要兑现它，光比对一次不够——
 * 结果得留痕，而且通过之后再改数据，那次通过必须作废。这里锁的就是这三种拦截。
 */

function row(idCard: string, values: Record<string, unknown>): ReconcileRow {
  return { idCard, name: '', values }
}

const baseRows = [
  row('321322198903100085', { 实发工资合计: 5200, 岗位工资: 1800 }),
  row('320000199001010011', { 实发工资合计: 4300, 岗位工资: 1500 })
]

describe('三张表内容指纹', () => {
  it('人员顺序、字段顺序变化不影响指纹——否则换个查询顺序就假报"改过"', () => {
    const reordered = [
      row('320000199001010011', { 岗位工资: 1500, 实发工资合计: 4300 }),
      row('321322198903100085', { 岗位工资: 1800, 实发工资合计: 5200 })
    ]
    expect(computeLocalReconcileFingerprint(reordered)).toBe(
      computeLocalReconcileFingerprint(baseRows)
    )
  })

  it('同值不同写法（5200 / "5200.00"）视为未改动', () => {
    const restyled = [
      row('321322198903100085', { 实发工资合计: '5200.00', 岗位工资: '1800' }),
      row('320000199001010011', { 实发工资合计: 4300, 岗位工资: 1500 })
    ]
    expect(computeLocalReconcileFingerprint(restyled)).toBe(
      computeLocalReconcileFingerprint(baseRows)
    )
  })

  it('改一分钱、加一个人、少一个人，指纹都必须变', () => {
    const base = computeLocalReconcileFingerprint(baseRows)
    const changed = [row('321322198903100085', { 实发工资合计: 5200.01, 岗位工资: 1800 }), baseRows[1]]
    const added = [...baseRows, row('320000199001010022', { 实发工资合计: 100, 岗位工资: 100 })]
    const removed = [baseRows[0]]
    expect(computeLocalReconcileFingerprint(changed)).not.toBe(base)
    expect(computeLocalReconcileFingerprint(added)).not.toBe(base)
    expect(computeLocalReconcileFingerprint(removed)).not.toBe(base)
  })

  it('18 位证件号码不做数值化，避免精度丢失后两个人撞成同一指纹', () => {
    const left = [row('321322198903100085', { 证件号码: '321322198903100085' })]
    const right = [row('321322198903100086', { 证件号码: '321322198903100086' })]
    expect(computeLocalReconcileFingerprint(left)).not.toBe(
      computeLocalReconcileFingerprint(right)
    )
  })
})

describe('封存门禁', () => {
  const fingerprint = computeLocalReconcileFingerprint(baseRows)

  it('从未比对过：拦下，并说清要先做什么', () => {
    const rejection = evaluateSealReconcileGate(undefined, fingerprint)
    expect(rejection?.reason).toBe('never-reconciled')
    expect(rejection?.message).toContain('月结验收比对')
  })

  it('比对过但没通过：拦下，并报出差异人数', () => {
    const rejection = evaluateSealReconcileGate(
      { consistent: false, diffCount: 3, fingerprint },
      fingerprint
    )
    expect(rejection?.reason).toBe('not-consistent')
    expect(rejection?.message).toContain('3 人')
  })

  it('通过之后又改了数据：那次验收作废，必须重新比对', () => {
    const rejection = evaluateSealReconcileGate(
      { consistent: true, diffCount: 0, fingerprint },
      computeLocalReconcileFingerprint([
        row('321322198903100085', { 实发工资合计: 5300, 岗位工资: 1800 }),
        baseRows[1]
      ])
    )
    expect(rejection?.reason).toBe('stale')
  })

  it('老记录没有指纹字段时按"作废"处理，不能因为字段缺失就放行', () => {
    expect(evaluateSealReconcileGate({ consistent: true, diffCount: 0 }, fingerprint)?.reason).toBe(
      'stale'
    )
  })

  it('通过且数据未变：放行', () => {
    expect(evaluateSealReconcileGate({ consistent: true, diffCount: 0, fingerprint }, fingerprint)).toBeNull()
  })
})

/**
 * 人工核对确认：内外网隔离时外网拿不到一体化导出文件，核对是在一体化界面上做的。
 * 它比机器比对弱，但**指纹作废这条对两者一视同仁**——这是门禁最值钱的一半。
 */
describe('人工核对确认', () => {
  const fingerprint = computeLocalReconcileFingerprint(baseRows)

  it('签字即放行封存，与机器比对同等效力', () => {
    expect(
      evaluateSealReconcileGate({ consistent: true, diffCount: 0, fingerprint, bySignoff: true }, fingerprint)
    ).toBeNull()
  })

  it('★签完字再改工资，这次签字照样作废', () => {
    const afterEdit = computeLocalReconcileFingerprint([
      row('321322198903100085', { 实发工资合计: 5201, 岗位工资: 1800 }),
      baseRows[1]
    ])
    expect(
      evaluateSealReconcileGate(
        { consistent: true, diffCount: 0, fingerprint, bySignoff: true },
        afterEdit
      )?.reason
    ).toBe('stale')
  })

  it('留痕必须分得清两种验收方式，事后才知道这个月验到什么程度', () => {
    expect(reconcileMethodLabel({ consistent: true, bySignoff: true })).toBe('人工核对确认')
    expect(reconcileMethodLabel({ consistent: true })).toBe('机器逐字段比对')
    expect(reconcileMethodLabel(undefined)).toBe('未验收')
  })

  it('bySignoff 能从 meta_json 原样读回', () => {
    const meta = parseReconcileBatchMeta(
      JSON.stringify({ consistent: true, fingerprint, bySignoff: true, signoffNote: '总额与人数已核' })
    )
    expect(meta.bySignoff).toBe(true)
    expect(meta.signoffNote).toBe('总额与人数已核')
    expect(reconcileMethodLabel(meta)).toBe('人工核对确认')
  })
})

describe('验收记录的解析', () => {
  it('meta_json 损坏时按"没比对过"处理，绝不放行', () => {
    const meta = parseReconcileBatchMeta('{ 坏掉的 json')
    expect(meta.consistent).toBe(false)
    expect(evaluateSealReconcileGate(meta, 'x')?.reason).toBe('not-consistent')
  })

  it('正常读回 consistent / fingerprint / diffCount', () => {
    const meta = parseReconcileBatchMeta(
      JSON.stringify({ consistent: true, fingerprint: 'abc', diffCount: 0, filePath: 'D:/x.xls' })
    )
    expect(meta.consistent).toBe(true)
    expect(meta.fingerprint).toBe('abc')
    expect(meta.filePath).toBe('D:/x.xls')
  })
})
