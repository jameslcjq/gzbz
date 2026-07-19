import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isBudgetFinancialImportField,
  isBudgetWorksheetName,
} from '../../src/shared/budgetImportPolicy'
import type { WorksheetMeta } from '../../src/shared/types'

describe('预算原始导出表导入策略', () => {
  it.each(['预算在职', '预算退休', '预算其他'])('%s 使用预算导入策略', (worksheetName) => {
    expect(isBudgetWorksheetName(worksheetName)).toBe(true)
  })

  it('其他工作表不套用预算导入策略', () => {
    expect(isBudgetWorksheetName('工资年报')).toBe(false)
    expect(isBudgetFinancialImportField('工资年报', {
      name: '岗位工资',
      importSource: '人员支出情况_按月开支项目_基本工资_岗位工资'
    })).toBe(false)
  })

  it('清空支出分组、保险、津补贴和奖金金额', () => {
    expect(isBudgetFinancialImportField('预算在职', {
      name: '岗位工资',
      importSource: '人员支出情况_按月开支项目_基本工资_岗位工资'
    })).toBe(true)
    expect(isBudgetFinancialImportField('预算其他', {
      name: '缴纳养老保险',
      importSource: '月发放工资_缴纳养老保险'
    })).toBe(true)
    expect(isBudgetFinancialImportField('预算退休', {
      name: '年度考核奖',
      importSource: '年度考核奖'
    })).toBe(true)
  })

  it('保留人员、单位、财政属性和参保状态', () => {
    for (const field of [
      { name: '姓名*', importSource: '姓名*' },
      { name: '工资薪级', importSource: '人员基本情况_工资薪级' },
      { name: '是否参加养老保险*', importSource: '是否参加养老保险*' },
      { name: '财政生效年月', importSource: '财政生效年月' }
    ]) {
      expect(isBudgetFinancialImportField('预算在职', field)).toBe(false)
    }
  })

  it('三张预算表的金额字段清单与当前模板一致', () => {
    const metadata = JSON.parse(
      readFileSync(resolve(process.cwd(), '../docs/data/worksheets-retained.json'), 'utf8')
    ) as WorksheetMeta[]
    const expectedCounts = new Map([
      ['预算在职', 47],
      ['预算退休', 35],
      ['预算其他', 26]
    ])

    for (const [worksheetName, expectedCount] of expectedCounts) {
      const worksheet = metadata.find((item) => item.name === worksheetName)
      expect(worksheet, worksheetName).toBeDefined()
      const financialFields = worksheet!.fields.filter((field) =>
        isBudgetFinancialImportField(worksheetName, field)
      )
      expect(financialFields, worksheetName).toHaveLength(expectedCount)
    }
  })
})
