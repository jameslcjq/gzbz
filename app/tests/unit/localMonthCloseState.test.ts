import { describe, expect, it } from 'vitest'
import { selectLatestUnreversedAdvanceBatch } from '../../src/shared/localMonthCloseState'

describe('本地主本反月结批次选择', () => {
  it('同一次月份推进反月结后不能再次选中', () => {
    const batches = [
      {
        id: 2,
        kind: 'local-master.reverse-month-close',
        meta_json: JSON.stringify({ sourceBatchId: 1 })
      },
      {
        id: 1,
        kind: 'local-master.advance-month',
        meta_json: JSON.stringify({ from: { year: 2026, month: 7 }, to: { year: 2026, month: 8 } })
      }
    ]
    expect(selectLatestUnreversedAdvanceBatch(batches)).toBeUndefined()
  })

  it('跳过已撤销批次，选择更早的未撤销批次', () => {
    const batches = [
      {
        id: 4,
        kind: 'local-master.reverse-month-close',
        meta_json: JSON.stringify({ sourceBatchId: 3 })
      },
      { id: 3, kind: 'local-master.advance-month', meta_json: '{}' },
      { id: 2, kind: 'local-master.advance-month', meta_json: '{}' }
    ]
    expect(selectLatestUnreversedAdvanceBatch(batches)?.id).toBe(2)
  })
})
