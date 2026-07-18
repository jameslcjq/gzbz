import type { AnnualReportWorkflowInput, RuleResult, WorkflowRunPayload } from '../../../shared/types'
import { failRule, okRule } from '../ruleResult'
import { generateAnnualReportFromHistorySalary } from './generateFromIntegrated'

export async function generateAnnualSalaryReport(payload?: WorkflowRunPayload): Promise<RuleResult> {
  try {
    const input = payload?.annualReport
    if (!input) {
      throw new Error('缺少年报生成参数，请先选择历史工资月份')
    }
    if (!input.historyPeriod?.year || !input.historyPeriod?.month) {
      throw new Error('请选择历史工资月份')
    }

    const result = await generateAnnualReportFromHistorySalary(normalizeAnnualReportInput(input))
    return okRule('生成工资年报', result.staffCount, [
      `历史工资月份：${input.historyPeriod.year}年${input.historyPeriod.month}月`,
      `奖励性绩效及班主任费合计：${result.totalPerformance}`,
      `延时费合计：${result.totalOvertime}`
    ], result.warnings)
  } catch (error) {
    return failRule('生成工资年报', error)
  }
}

function normalizeAnnualReportInput(input: AnnualReportWorkflowInput): AnnualReportWorkflowInput {
  return {
    historyPeriod: input.historyPeriod,
    totalPerformance: Number(input.totalPerformance) || 0,
    totalHeadTeacher: Number(input.totalHeadTeacher) || 0,
    totalOvertime: Number(input.totalOvertime) || 0
  }
}
