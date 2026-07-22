import { describe, expect, it } from 'vitest'
import {
  BUDGET_INSURANCE_FIELDS,
  budgetInsuranceDefaults,
  budgetInsuranceFixedValues
} from '../../src/shared/budgetInsuranceDefaults'

// 预算三张表「人员属性 → 4 个参保属性」硬规则（无临休，预算其他=遗补）。
// 这是导入覆盖与新增人员预填的唯一权威，值不能漂。

describe('预算参保属性硬规则', () => {
  it('三张表的 4 字段取值固定', () => {
    expect(budgetInsuranceDefaults('预算在职')).toEqual({
      是否保民生及其他刚性支出人员: '否',
      是否参加养老保险: '是',
      是否参加医疗保险: '是',
      是否参加工伤保险: '是'
    })
    expect(budgetInsuranceDefaults('预算退休')).toEqual({
      是否保民生及其他刚性支出人员: '否',
      是否参加养老保险: '否',
      是否参加医疗保险: '是',
      是否参加工伤保险: '否'
    })
    expect(budgetInsuranceDefaults('预算其他')).toEqual({
      是否保民生及其他刚性支出人员: '是',
      是否参加养老保险: '否',
      是否参加医疗保险: '否',
      是否参加工伤保险: '否'
    })
  })

  it('非预算三表返回 undefined / 空对象', () => {
    expect(budgetInsuranceDefaults('在职工资')).toBeUndefined()
    expect(budgetInsuranceFixedValues('在职工资')).toEqual({})
  })

  it('预填用值：带星与不带星两种写法都给', () => {
    const fixed = budgetInsuranceFixedValues('预算退休')
    for (const field of BUDGET_INSURANCE_FIELDS) {
      expect(fixed[field]).toBe(field === '是否参加医疗保险' ? '是' : '否')
      expect(fixed[`${field}*`]).toBe(fixed[field])
    }
  })
})
