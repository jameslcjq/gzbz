import { describe, expect, it } from 'vitest'
import { getVisibleViews } from '../../src/main/ipc/worksheetViews'
import type { WorksheetMeta } from '../../src/shared/types'

// 工资年报按「选定历史月份」生成，是那一年的历史报表；人员状态是「当前最新」口径。
// 两者不同源：当年在职、之后退休的人，若按当前状态筛选就会在界面上凭空消失
// （表里其实有）。曾因此出现「表里 98 行、界面只显示 94 行」。
// 本用例钉住：工资年报只保留「全部」视图，不得再出现按人员状态筛选的视图。

function worksheet(name: string): WorksheetMeta {
  return {
    name,
    worksheetId: `ws-${name}`,
    fields: [
      { fieldId: 'f-id', name: '身份证号', type: '文本框', controlType: 2 },
      { fieldId: 'f-status', name: '人员状态', type: '文本框', controlType: 2 }
    ],
    views: [
      { viewId: 'all', name: '全部' },
      { viewId: 'active', name: '在职' },
      { viewId: 'retired', name: '退休' }
    ]
  } as unknown as WorksheetMeta
}

describe('工资年报的可见视图', () => {
  it('只保留「全部」，不再按人员状态筛选', () => {
    const names = getVisibleViews(worksheet('工资年报')).map((view) => view.name)
    expect(names).toEqual(['全部'])
    expect(names).not.toContain('在职')
    expect(names).not.toContain('退休')
  })

  it('其他单一视图表保持原状', () => {
    // 一体化退休 / 一体化其他 是改名前的旧表名，元数据里早就没有了；现名是退休工资 / 其他工资。
    for (const name of ['退休工资', '其他工资', '绩效工资', '人员明细导出', '新房补']) {
      expect(getVisibleViews(worksheet(name)).map((view) => view.name), name).toEqual(['全部'])
    }
  })

  it('乡镇补贴仍保留按状态筛选的多视图', () => {
    const names = getVisibleViews(worksheet('乡镇补贴')).map((view) => view.name)
    expect(names).toEqual(['在职', '当年应调整', '全部'])
  })
})
