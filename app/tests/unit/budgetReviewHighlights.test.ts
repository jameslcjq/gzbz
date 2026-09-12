import { describe, expect, it } from 'vitest'
import {
  buildReviewHighlights,
  findCrossBudgetDuplicates,
  validateBudgetRows
} from '../../src/shared/budgetReviewHighlights'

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

describe('入库前校验：信息删除不查缺项', () => {
  const REQ = ['单位代码*', '单位名称*', '变动类型*', '证件号码*', '基本工资*', '工资薪级*']

  it('预算退休、预算其他允许 0 人，仍可导出空模板', () => {
    expect(validateBudgetRows('预算退休', [], REQ)).toEqual([])
    expect(validateBudgetRows('预算其他', [], REQ)).toEqual([])
  })

  it('预算在职 0 人仍拦截，避免误导出整套空文件', () => {
    expect(validateBudgetRows('预算在职', [], REQ)).toEqual(['预算在职没有人员数据'])
  })

  it('信息删除的人员即使必填项全空也不报缺项', () => {
    const rows = [
      { '变动类型*': '信息删除', '姓名*': '陆瑶', '证件号码*': 'A', '单位代码*': '', '单位名称*': '', '基本工资*': '', '工资薪级*': '' }
    ]
    expect(validateBudgetRows('预算在职', rows, REQ)).toEqual([])
  })

  it('信息新增/调整的人员缺必填项照常报', () => {
    const rows = [
      { '变动类型*': '信息新增', '姓名*': '张瑶', '证件号码*': 'B', '单位代码*': '019052', '单位名称*': '某校', '基本工资*': '' }
    ]
    const errors = validateBudgetRows('预算在职', rows, REQ)
    expect(errors.some((e) => e.includes('基本工资*'))).toBe(true)
  })

  it('信息删除的证件号不参与表内重复判定', () => {
    const rows = [
      { '变动类型*': '信息删除', '姓名*': '甲', '证件号码*': 'X', '单位代码*': '1', '单位名称*': 'u' },
      { '变动类型*': '信息新增', '姓名*': '乙', '证件号码*': 'X', '单位代码*': '1', '单位名称*': 'u', '基本工资*': '1', '工资薪级*': '无' }
    ]
    const errors = validateBudgetRows('预算在职', rows, REQ)
    expect(errors.some((e) => e.includes('重复'))).toBe(false)
  })
})

describe('跨预算表重复：迁移不算重复', () => {
  it('★同一人原表信息删除、目标表信息新增（跨表迁移）不报重复', () => {
    const errors = findCrossBudgetDuplicates([
      { worksheetName: '预算在职', rows: [{ '证件号码*': '32082319700610202X', '姓名*': '马玉英', '变动类型*': '信息删除' }] },
      { worksheetName: '预算退休', rows: [{ '证件号码*': '32082319700610202X', '姓名*': '马玉英', '变动类型*': '信息新增' }] }
    ])
    expect(errors).toEqual([])
  })

  it('两边都不是删除时，跨表同证件号仍报重复', () => {
    const errors = findCrossBudgetDuplicates([
      { worksheetName: '预算在职', rows: [{ '证件号码*': 'DUP', '姓名*': '甲', '变动类型*': '信息调整' }] },
      { worksheetName: '预算退休', rows: [{ '证件号码*': 'DUP', '姓名*': '甲', '变动类型*': '信息调整' }] }
    ])
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('跨预算表重复')
  })
})
