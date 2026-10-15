import { expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { isPackaged: true, getName: () => 'test', getPath: () => '' }, shell: {} }))
import { resolveSocialBaseManual, type SocialBaseManualResolvable } from '../../src/main/services/annualAdjustmentHelpers'
const item = (idCard = 'TEST-A'): SocialBaseManualResolvable => ({
  idCard, name: '虚构人员', fieldName: '养老保险缴费', sourceValue: 150, targetValue: 110,
  reason: '多批次', defaultBatchCode: '001',
  batchOptions: [{ batchCode: '001', currentValue: 60 }, { batchCode: '003', currentValue: 50 }],
  batchRows: [{ batchCode: '001', rowId: 1 }, { batchCode: '003', rowId: 2 }]
})
it('R-GZ-20261014-20: vanished selected batch is rejected instead of zeroing every row', () => {
  expect(() => resolveSocialBaseManual([item()], [{ idCard: 'TEST-A', fieldName: '养老保险缴费', batchCode: '002' }])).toThrow('重新预览')
})
it('R-GZ-20261014-20: selected batch cannot assign the amount to two duplicate rows', () => {
  const duplicate = item(); duplicate.batchRows.push({ batchCode: '001', rowId: 3 })
  expect(() => resolveSocialBaseManual([duplicate], [{ idCard: 'TEST-A', fieldName: '养老保险缴费', batchCode: '001' }])).toThrow('重新预览')
})
it('R-GZ-20261014-20: valid choice preserves the target total', () => {
  const [resolved] = resolveSocialBaseManual([item()], [{ idCard: 'TEST-A', fieldName: '养老保险缴费', batchCode: '003' }])
  expect(resolved.updates).toEqual([{ rowId: 1, value: 0 }, { rowId: 2, value: 150 }])
})
