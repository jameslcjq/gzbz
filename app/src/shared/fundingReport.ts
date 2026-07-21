// 经费年报模块的共享类型（主进程 / preload / 渲染进程通用）。
// 业务：单所公办学校，选择 5 张源 Excel（当年财务 4 张 + 上年经费年报），
// 生成时手工填报人员/学生数（不读教育事业年报、不进系统设置），算成 6 张标准表并留存历史。

// 每所学校需要的 5 种源文件类型（与源项目 REQUIRED_TYPES 一致）。
export const FUNDING_REQUIRED_TYPES = [
  '资产负债表',
  '收入费用表',
  '经费支出明细表',
  '科目余额表',
  '上年经费年报'
] as const

export type FundingSourceType = (typeof FUNDING_REQUIRED_TYPES)[number]

// 选择/分类源文件后的结果：命中的类型→路径、识别到的单位名、齐全/缺失情况。
export type FundingSourceClassifyResult = {
  files: Partial<Record<FundingSourceType, string>>
  fileNames: Partial<Record<FundingSourceType, string>>
  unitName: string | null
  present: FundingSourceType[]
  missing: FundingSourceType[]
  ready: boolean
}

// 办学类型（bxlx）码表，供生成时下拉选择（移植自引擎 BXLX_MAP）。
export const FUNDING_BXLX_OPTIONS: Array<{ code: string; label: string }> = [
  { code: '111', label: '幼儿园' },
  { code: '211', label: '普通小学' },
  { code: '218', label: '教学点' },
  { code: '311', label: '初级中学' },
  { code: '312', label: '九年制学校' },
  { code: '341', label: '完全中学' },
  { code: '342', label: '高级中学' },
  { code: '345', label: '十二年制学校' },
  { code: '512', label: '特殊教育' }
]

// 生成时手工填报的人员/学生数（原本来自教育事业年报的字段）。
export type FundingEduInput = {
  bxlx: string
  教职工数: number
  专任教师: number
  幼儿园学生数: number
  小学学生数: number
  初中学生数: number
  高中学生数: number
  小学随班就读: number
  初中随班就读: number
  高中随班就读: number
  小学住宿生: number
  初中住宿生: number
  高中住宿生: number
  // 人员情况表新增行（引擎 J16/J17/J45/J47），不强制填。
  年末编制外长期聘用人员: number
  年末离退休人员: number
  年末学前一年在园儿童人数: number
  年末托育幼儿人数: number
  // 取暖经费单价（元/生），地区口径，默认 25。
  heatingFeePerStudent: number
}

export function createDefaultFundingEduInput(): FundingEduInput {
  return {
    bxlx: '311',
    教职工数: 0,
    专任教师: 0,
    幼儿园学生数: 0,
    小学学生数: 0,
    初中学生数: 0,
    高中学生数: 0,
    小学随班就读: 0,
    初中随班就读: 0,
    高中随班就读: 0,
    小学住宿生: 0,
    初中住宿生: 0,
    高中住宿生: 0,
    年末编制外长期聘用人员: 0,
    年末离退休人员: 0,
    年末学前一年在园儿童人数: 0,
    年末托育幼儿人数: 0,
    heatingFeePerStudent: 25
  }
}

export type FundingLogType = 'log' | 'success' | 'warn' | 'error'

export type FundingGenerateLog = {
  message: string
  type: FundingLogType
}

export type FundingReportCell = {
  addr: string
  label: string
  value: number
}

export type FundingReportSheet = {
  name: string
  rows: FundingReportCell[]
}

// 多学段学校拆分出的学段记录文件（全校合计之外另存的分学段 Excel）。
export type FundingStageReport = {
  level: string
  code: string
  ratio: number
  outputPath: string
  explanationPath?: string
}

// 规则校验/说明产物摘要，存 funding_report.meta_json 并随预览返回。
export type FundingReportMeta = {
  validationSummary?: string
  validationFailedForced?: number
  validationFailedHint?: number
  validationAdjusted?: number
  explanationPath?: string
  stageReports?: FundingStageReport[]
  varianceSuggestions?: Array<{
    key: string
    name: string
    prev: number
    cur: number
    pct: number | null
    dir: string
    reasons: string[]
  }>
}

export type FundingReportPreview = {
  unitName: string
  year: number
  bxlx: string | null
  schoolType: string | null
  sheets: FundingReportSheet[]
  outputPath?: string
  meta?: FundingReportMeta | null
}

export type FundingGenerateResult = {
  ok: boolean
  unitName: string
  message: string
  reportId?: number
  outputPath?: string
  preview?: FundingReportPreview
}

// 单校生成的返回：结果 + 过程日志。
export type FundingGenerateResponse = {
  result: FundingGenerateResult
  logs: FundingGenerateLog[]
}

export type FundingHistoryRow = {
  id: number
  unitName: string
  year: number
  generatedAt: string
  bxlx: string | null
  schoolType: string | null
  outputPath: string | null
}
