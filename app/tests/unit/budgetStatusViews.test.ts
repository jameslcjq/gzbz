import { describe, expect, it } from 'vitest'
import { getPersonnelStatusViews } from '../../src/main/services/personnelStatus'
import type { WorksheetMeta } from '../../src/shared/types'

// 构造一张最小的预算工作表：带证件号码*、人员状态* 两列即可被识别为人员状态目标表，
// views 里带上原来的「全部 / 正常 / 去世(或调出人员)」标签，用来验证过滤结果。
function budgetWorksheet(name: string): WorksheetMeta {
  const inactiveView = name === '预算在职' ? '调出人员' : '去世'
  return {
    name,
    worksheetId: `ws-${name}`,
    fields: [
      { fieldId: 'f-id', name: '证件号码*', type: '文本框', controlType: 2 },
      { fieldId: 'f-status', name: '人员状态*', type: '文本框', controlType: 2 }
    ],
    views: [
      { viewId: 'all', name: '全部' },
      { viewId: 'normal', name: '正常' },
      { viewId: 'inactive', name: inactiveView }
    ]
  } as unknown as WorksheetMeta
}

describe('预算三表去掉人员状态标签页', () => {
  for (const name of ['预算在职', '预算退休', '预算其他']) {
    it(`${name} 不再返回 正常/调出人员/去世 视图，仅保留全部`, () => {
      const names = getPersonnelStatusViews(budgetWorksheet(name)).map((view) => view.name)
      expect(names).toContain('全部')
      expect(names).not.toContain('正常')
      expect(names).not.toContain('调出人员')
      expect(names).not.toContain('去世')
    })
  }
})
