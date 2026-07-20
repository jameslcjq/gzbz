import { describe, expect, it } from 'vitest'
import { deriveHrFieldsFromSalary, planHrWrite, type HrDerivationLookups } from '../../src/shared/hrSalaryDerivation'

// 本地主本改造 · 阶段 3 回归。
// ③区字段由当月工资金额反查对照表得出，铁律是「空值不覆盖」——
// 反查不到必须什么都不写，否则会把人事信息里已有的正确值抹成空。

function lookups(): HrDerivationLookups {
  return {
    jobByAmount: new Map([
      [2669, { 金额: 2669, 级别: '专技九级', 职称: '中小学一级', 执行基本工资对应岗位: '专技九级' }],
      [2160, { 金额: 2160, 级别: '专技十一级', 职称: '中小学二级', 执行基本工资对应岗位: '专技十一级' }]
    ]),
    salaryByAmount: new Map([
      [1033, { 薪级工资: 1033, 薪级: 7 }],
      [1980, { 薪级工资: 1980, 薪级: 16 }]
    ]),
    townshipByAmount: new Map([[920, { 金额: 920, 乡镇工作年限: 30 }]])
  }
}

describe('工资驱动的人事③区字段推导', () => {
  it('金额命中时推出职称/职级/岗位职务/薪级/乡镇年限', () => {
    const derived = deriveHrFieldsFromSalary(
      { postSalary: 2669, salaryGrade: 1033, townshipAllowance: 920 },
      lookups()
    )
    expect(derived).toEqual({
      职称: '中小学一级',
      职级: '专技九级',
      岗位职务: '专技九级',
      薪级: '7',
      乡镇工作年限: '30'
    })
  })

  it('★金额反查不到时一个字段都不写（空值不覆盖）', () => {
    expect(deriveHrFieldsFromSalary({ postSalary: 9999, salaryGrade: 8888, townshipAllowance: 7777 }, lookups())).toEqual({})
    expect(deriveHrFieldsFromSalary({ postSalary: '', salaryGrade: null, townshipAllowance: undefined }, lookups())).toEqual({})
    expect(deriveHrFieldsFromSalary({ postSalary: 0, salaryGrade: 0, townshipAllowance: 0 }, lookups())).toEqual({})
  })

  it('部分命中只写命中的那部分', () => {
    const derived = deriveHrFieldsFromSalary(
      { postSalary: 2160, salaryGrade: 9999, townshipAllowance: 0 },
      lookups()
    )
    expect(derived).toEqual({ 职称: '中小学二级', 职级: '专技十一级', 岗位职务: '专技十一级' })
    expect(derived['薪级']).toBeUndefined()
    expect(derived['乡镇工作年限']).toBeUndefined()
  })

  it('带千分位与字符串金额同样能命中', () => {
    const derived = deriveHrFieldsFromSalary({ postSalary: '2,669.00', salaryGrade: '1033', townshipAllowance: '' }, lookups())
    expect(derived['职称']).toBe('中小学一级')
    expect(derived['薪级']).toBe('7')
  })
})

describe('回写计划：值相同不写库', () => {
  it('与人事现值一致的字段被滤掉', () => {
    const derived = { 职称: '中小学一级', 薪级: '7' }
    expect(planHrWrite(derived, { 职称: '中小学一级', 薪级: '7' })).toEqual({})
    expect(planHrWrite(derived, { 职称: '中小学二级', 薪级: '7' })).toEqual({ 职称: '中小学一级' })
  })

  it('人事原值为空时按推导值补上', () => {
    expect(planHrWrite({ 薪级: '16' }, { 薪级: null })).toEqual({ 薪级: '16' })
    expect(planHrWrite({ 薪级: '16' }, {})).toEqual({ 薪级: '16' })
  })

  it('比较时忽略首尾空白', () => {
    expect(planHrWrite({ 职称: '中小学一级' }, { 职称: '  中小学一级  ' })).toEqual({})
  })
})
