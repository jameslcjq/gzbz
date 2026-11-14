import type { GradeAuditRecord } from '../../src/shared/hrSalaryGradeAudit'

export function gradeFixture() {
  const hr: GradeAuditRecord = { recordId: 1, identity: 'TEST-A', name: '虚构甲', updatedAt: '2026-11-01', values: { 职称: '中小学高级', 职级: '专技七级' } }
  const salary: GradeAuditRecord = { recordId: 2, identity: 'TEST-A', name: '虚构甲', updatedAt: '2026-11-02', values: { 业务年度: '2026', 月份: '11', 工资类别名称: '事业专业技术人员工资', 工资批次编码: '001', 工资批次名称: '虚构正常批次', 岗位工资: '2935' } }
  const lookup: GradeAuditRecord = { recordId: 3, identity: '', name: '', updatedAt: '2026-11-03', values: { 金额: '2935', 级别: '专技8级', 工资类别: '事业专业技术人员工资', 事业人员岗位工资级别: '专业技术岗位普八级', 岗位工资级别: '八级', 执行基本工资对应岗位: '专技八级', 职称: '中小学一级' } }
  return { hr, salary, lookup }
}
