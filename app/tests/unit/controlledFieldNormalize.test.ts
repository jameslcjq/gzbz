import { describe, expect, it } from 'vitest'
import {
  toFullEthnicity,
  buildJobBudgetLookup,
  normalizeBudgetRowControlledFields
} from '../../src/main/services/controlledFieldNormalize'
import {
  normalizeEducationForBudget,
  normalizeEducationForAnnualReport
} from '../../src/main/services/educationNormalize'

// 岗位工资对照表（预算口径）样例
const jobLookup = buildJobBudgetLookup([
  { 级别: '专技8级', 事业人员岗位工资级别: '专业技术岗位普八级' },
  { 级别: '专技9级', 事业人员岗位工资级别: '专业技术岗位普九级' },
  { 级别: '技工5级', 事业人员岗位工资级别: '工勤技能岗位普技五级' }
])

describe('受控字段·预算口径规整', () => {
  it('民族补全称，幂等，空值不动', () => {
    expect(toFullEthnicity('汉')).toBe('汉族')
    expect(toFullEthnicity('汉族')).toBe('汉族')
    expect(toFullEthnicity('回')).toBe('回族')
    expect(toFullEthnicity('')).toBe('')
  })

  it('学历预算口径：本科→大学毕业（含各种别名），专科/中专带毕业', () => {
    expect(normalizeEducationForBudget('本科')).toBe('大学毕业')
    expect(normalizeEducationForBudget('大学本科')).toBe('大学毕业')
    expect(normalizeEducationForBudget('大学毕业')).toBe('大学毕业')
    expect(normalizeEducationForBudget('专科')).toBe('专科毕业')
    expect(normalizeEducationForBudget('中专')).toBe('中专毕业')
  })

  it('学历年报口径不受影响：本科仍是大学本科', () => {
    expect(normalizeEducationForAnnualReport('本科')).toBe('大学本科')
    expect(normalizeEducationForAnnualReport('大学本科')).toBe('大学本科')
  })

  it('岗位走对照表：年报形→预算形；认不出/查不到保留原值', () => {
    const lookedUp: Record<string, unknown> = { 事业人员岗位工资级别: '专技八级' }
    normalizeBudgetRowControlledFields(lookedUp, jobLookup)
    expect(lookedUp['事业人员岗位工资级别']).toBe('专业技术岗位普八级')

    // 已是预算形 → 幂等
    const already: Record<string, unknown> = { 事业人员岗位工资级别: '专业技术岗位普九级' }
    normalizeBudgetRowControlledFields(already, jobLookup)
    expect(already['事业人员岗位工资级别']).toBe('专业技术岗位普九级')

    // 对照表没有的级别 → 保留原值
    const missing: Record<string, unknown> = { 事业人员岗位工资级别: '专技四级' }
    normalizeBudgetRowControlledFields(missing, jobLookup)
    expect(missing['事业人员岗位工资级别']).toBe('专技四级')
  })

  it('整行规整：民族/学历/薪级/岗位一起转预算口径；星号与非星号列都处理', () => {
    const row: Record<string, unknown> = {
      '民族*': '汉',
      民族: '汉',
      '学历*': '大学本科',
      '工资薪级*': '23',
      '事业人员岗位工资级别*': '专技八级',
      姓名: '张三'
    }
    const changed = normalizeBudgetRowControlledFields(row, jobLookup)
    expect(row['民族*']).toBe('汉族')
    expect(row['民族']).toBe('汉族')
    expect(row['学历*']).toBe('大学毕业')
    expect(row['工资薪级*']).toBe('23档')
    expect(row['事业人员岗位工资级别*']).toBe('专业技术岗位普八级')
    expect(row['姓名']).toBe('张三') // 非受控字段不动
    expect(changed).toBe(5)
  })

  it('薪级“无”等非数字保留原值', () => {
    const row: Record<string, unknown> = { 工资薪级: '无' }
    normalizeBudgetRowControlledFields(row, jobLookup)
    expect(row['工资薪级']).toBe('无')
  })
})
