import { describe, expect, it } from 'vitest'
import { buildReviewHighlights } from '../../src/shared/budgetReviewHighlights'

// 预算三张表导出的人工核对标色。
// 业务前提：新增人员的所有信息本来就要人工审核一遍，因此不留存预填来源，
// 导出时按「变动类型 + 必填项是否为空」现算标色。

const COLUMNS = ['序号', '变动类型*', '姓名*', '证件号码*', '民族*', '岗位工资', '备注']

describe('导出标色', () => {
  it('信息新增整行标黄，信息删除整行标灰', () => {
    const rows = [
      { 序号: 1, '变动类型*': '信息调整', '姓名*': '甲', '证件号码*': 'A', '民族*': '汉族' },
      { 序号: 2, '变动类型*': '信息新增', '姓名*': '乙', '证件号码*': 'B', '民族*': '汉族' },
      { 序号: 3, '变动类型*': '信息删除', '姓名*': '丙', '证件号码*': 'C', '民族*': '汉族' }
    ]
    const result = buildReviewHighlights(rows, COLUMNS)
    expect(result.newRowIndexes).toEqual([1])
    expect(result.deleteRowIndexes).toEqual([2])
  })

  it('空的必填项按单元格标红，非必填为空不标', () => {
    const rows = [
      { 序号: 1, '变动类型*': '信息新增', '姓名*': '甲', '证件号码*': '', '民族*': null, 岗位工资: '', 备注: '' }
    ]
    const result = buildReviewHighlights(rows, COLUMNS)
    const columnIndexes = result.missingRequiredCells.map(([, column]) => column).sort((a, b) => a - b)
    // 证件号码*(3) 与 民族*(4) 缺失
    expect(columnIndexes).toEqual([3, 4])
    // 岗位工资(5)、备注(6) 非必填，即使为空也不标
    expect(columnIndexes).not.toContain(5)
    expect(columnIndexes).not.toContain(6)
  })

  it('已标记删除的行不再逐格提示缺项', () => {
    const rows = [
      { 序号: 1, '变动类型*': '信息删除', '姓名*': '', '证件号码*': '', '民族*': '' }
    ]
    const result = buildReviewHighlights(rows, COLUMNS)
    expect(result.deleteRowIndexes).toEqual([0])
    expect(result.missingRequiredCells).toHaveLength(0)
  })

  it('必填项齐全时不产生红格', () => {
    const rows = [
      { 序号: 1, '变动类型*': '信息调整', '姓名*': '甲', '证件号码*': 'A', '民族*': '汉族' }
    ]
    expect(buildReviewHighlights(rows, COLUMNS).missingRequiredCells).toHaveLength(0)
  })

  it('空白字符视为未填', () => {
    const rows = [{ 序号: 1, '变动类型*': '信息调整', '姓名*': '   ', '证件号码*': 'A', '民族*': '汉族' }]
    const result = buildReviewHighlights(rows, COLUMNS)
    expect(result.missingRequiredCells).toEqual([[0, 2]])
  })

  it('行号是数据区内 0 基偏移，与写入顺序一致', () => {
    const rows = [
      { '变动类型*': '信息调整', '姓名*': '甲', '证件号码*': 'A', '民族*': '汉' },
      { '变动类型*': '信息调整', '姓名*': '乙', '证件号码*': 'B', '民族*': '汉' },
      { '变动类型*': '信息新增', '姓名*': '丙', '证件号码*': 'C', '民族*': '汉' }
    ]
    expect(buildReviewHighlights(rows, COLUMNS).newRowIndexes).toEqual([2])
  })
})
