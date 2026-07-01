import { isRunnerFlavor } from '@shared/appFlavor'
import { moduleFeatures } from '@shared/moduleFeatures'

export type ModuleGroup = {
  key: string
  label: string
  tables: string[]
  hidden?: boolean
}

// 内网执行端版隐藏的模块：纯数据/报表管理类入口 + 工资业务页。
// 导入交换包、推送、月结、生成回执已全部搬到「一体化系统」工具栏，
// 执行端只保留 'integration' 一个模块，收敛成单页。
const runnerHiddenModuleKeys = new Set([
  'integrated',
  'payroll',
  'reimbursement',
  'budget',
  'township',
  'housing',
  'pivot',
  'funding',
  'hr'
])

const baseModules: ModuleGroup[] = [
  // 内网执行端控制台：接收 + 选任务/批次 + 推送/导出触发 + 台账。仅 runner 显示。
  // 详见 docs/runner-executor-redesign-2026-06.md §6。
  { key: 'runner', label: '执行台', tables: [] },
  { key: 'integration', label: '一体化系统', tables: [] },
  { key: 'integrated', label: '工资数据', tables: ['在职工资', '退休工资', '其他工资'] },
  { key: 'payroll', label: '工资业务', tables: [] },
  { key: 'reimbursement', label: '报账业务', tables: [] },
  { key: 'budget', label: '预算', tables: ['预算在职', '预算退休', '预算其他'] },
  { key: 'township', label: '乡镇补贴', tables: ['乡镇补贴'], hidden: true },
  {
    key: 'housing',
    label: '退休房补',
    tables: ['人员明细导出', '新房补'],
    hidden: true
  },
  { key: 'pivot', label: '统计分析', tables: [] },
  { key: 'funding', label: '经费年报', tables: [] },
  {
    key: 'hr',
    label: '人事管理',
    tables: [
      '人事信息',
      '在编教职工基本信息',
      '教职工学历',
      '教职工教师资格',
      '教职工任教信息',
      '教职工工作履历',
      '职级简历'
    ]
  }
]

export const modules: ModuleGroup[] = baseModules.map((module) =>
  (isRunnerFlavor && runnerHiddenModuleKeys.has(module.key)) ||
  (module.key === 'runner' && !isRunnerFlavor) ||
  ((module.key === 'integrated' || module.key === 'payroll') && !moduleFeatures.payroll) ||
  (module.key === 'reimbursement' && !moduleFeatures.reimbursement)
    ? { ...module, hidden: true }
    : module
)

export const visibleModules = modules.filter((module) => !module.hidden)

export const nonWorksheetModuleKeys = new Set(['runner', 'integration', 'payroll', 'reimbursement', 'pivot', 'funding'])

const worksheetDisplayNames: Record<string, string> = {
  在职工资: '在职工资',
  退休工资: '退休工资',
  其他工资: '其他工资',
  人员明细导出: '退休人员明细导出',
  新房补: '退休新房补'
}

export function displayWorksheetName(name: string) {
  return worksheetDisplayNames[name] ?? name
}
