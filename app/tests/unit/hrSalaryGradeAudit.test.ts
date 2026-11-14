import { describe, expect, it } from 'vitest'
import { compareHrSalaryGrades } from '../../src/shared/hrSalaryGradeAudit'
import { gradeFixture } from '../fixtures/hrSalaryGradeAudit'

describe('DEPT-GRADE-20261113 只读等级核对规则', () => {
  it('七级与八级只提示原值不同，保留职称和全部依据且不修改输入', () => {
    const f = gradeFixture(); const before = structuredClone(f)
    const [row] = compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])
    expect(row.observation).toBe('原值不同（需核对）')
    expect(row.hr[0].values.职称).toBe('中小学高级')
    expect(row.candidates[0].records).toEqual([f.lookup])
    expect(row.reasons.join()).toContain('不能判断应执行等级')
    expect(f).toEqual(before)
  })
  it('中文与数字同等级仅表示原值相符，不表示标准适用', () => {
    const f = gradeFixture(); f.hr.values.职级 = '专业技术八级'
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].observation).toBe('原值相符（适用性待核实）')
  })
  it.each(['七级', '高级教师', '专技0级', '专技14级', '管理11级', '工勤6级'])('不猜测不完整或无效职级 %s', value => {
    const f = gradeFixture(); f.hr.values.职级 = value
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].observation).toBe('依据不足')
  })
  it('同金额多候选保留全部，不采用最后一条', () => {
    const f = gradeFixture(); const other = { ...f.lookup, recordId: 4, values: { ...f.lookup.values, 级别: '专技7级' } }
    const [row] = compareHrSalaryGrades([f.hr], [f.salary], [f.lookup, other])
    expect(row.observation).toBe('依据不足'); expect(row.candidates[0].records).toHaveLength(2)
  })
  it('对照两个等级字段矛盾时不采用其中一个', () => {
    const f = gradeFixture(); f.lookup.values.执行基本工资对应岗位 = '专技七级'
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].observation).toBe('依据不足')
  })
  it('工资类别必须相符，缺失类别仅列金额候选', () => {
    const f = gradeFixture(); f.salary.values.工资类别名称 = '事业技术人员工资'
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].candidates[0].records).toEqual([])
    f.salary.values.工资类别名称 = ''
    const [row] = compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])
    expect(row.candidates[0].records).toHaveLength(1); expect(row.observation).toBe('依据不足')
  })
  it('重复人事及工资批次全部展示，不合并推导', () => {
    const f = gradeFixture()
    const [row] = compareHrSalaryGrades([f.hr, { ...f.hr, recordId: 9 }], [f.salary, { ...f.salary, recordId: 10 }], [f.lookup])
    expect(row.hr).toHaveLength(2); expect(row.salary).toHaveLength(2)
    expect(row.candidates).toHaveLength(2); expect(row.observation).toBe('依据不足')
  })
  it('空证件号码不按同名合并，只有人事也不推定调出', () => {
    const f = gradeFixture(); f.hr.identity = ''; f.salary.identity = ''
    const rows = compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])
    expect(rows).toHaveLength(2); expect(rows[0].reasons.join()).toContain('不据此认定调出')
  })
  it('身份相同但姓名不同时保持依据不足', () => {
    const f = gradeFixture(); f.salary.name = '虚构乙'
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].observation).toBe('依据不足')
  })
  it.each(['002', '2', '02'])('批次 %s 不推导但原记录仍保留', batch => {
    const f = gradeFixture(); f.salary.values.工资批次编码 = batch
    const [row] = compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])
    expect(row.salary).toEqual([f.salary]); expect(row.candidates[0].records).toEqual([])
  })
  it.each(['', '0', '-2935', 'NaN', '2,93,5', '2935.001'])('无效金额 %s 不反推等级', amount => {
    const f = gradeFixture(); f.salary.values.岗位工资 = amount
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].candidates[0].records).toEqual([])
  })
  it('接受规范千分位和两位小数金额', () => {
    const f = gradeFixture(); f.salary.values.岗位工资 = '2,935.00'
    expect(compareHrSalaryGrades([f.hr], [f.salary], [f.lookup])[0].candidates[0].records).toHaveLength(1)
  })
})
