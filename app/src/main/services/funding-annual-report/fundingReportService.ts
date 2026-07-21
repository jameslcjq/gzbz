// 经费年报编排层（单所公办学校）：
// 选择源文件（对话框） → 手工填报人员/学生数 → 调用移植引擎生成 6 张表 → 落库 → 返回预览。
// 不读教育事业年报、不监听文件夹、不进系统设置。输出走固定业务目录，不弹保存框。
import { dialog, shell } from 'electron'
import { existsSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { getDataOutputPath, getDataPath } from '../../config/paths'
import { getDatabase } from '../../db/connection'
import { generateReport } from './reportEngine'
import { loadSchoolAttributes } from './schoolAttributes'
import { classifyFundingFiles } from './fundingReportSources'
import {
  ensureFundingReportTables,
  saveFundingReport,
  listFundingReports,
  listFundingReportYears,
  getFundingReportDetail,
  deleteFundingReport
} from './fundingReportRepo'
import type {
  FundingEduInput,
  FundingGenerateLog,
  FundingGenerateResponse,
  FundingGenerateResult,
  FundingHistoryRow,
  FundingReportMeta,
  FundingReportPreview,
  FundingReportSheet,
  FundingSourceClassifyResult,
  FundingSourceType
} from '../../../shared/fundingReport'

const TEMPLATE_FILE_NAME = '经费年报模板.xlsx'

function getFundingOutputDir(year: number): string {
  // 例外：经费年报引擎为逐字移植版，按 unitName 命名并要求「按年留史」。
  // 平铺会导致跨年同名覆盖，破坏留史契约，故在数据输出下保留唯一的 经费年报\<年> 子目录。
  const dir = getDataOutputPath('经费年报', String(year))
  mkdirSync(dir, { recursive: true })
  return dir
}

// 版式模板解析：优先数据目录缓存，其次打包资源 / 开发期 public/templates（沿用 annualAdjustment 的多候选策略）。
function resolveTemplatePath(): string | undefined {
  const cacheDir = getDataPath('内置模板')
  mkdirSync(cacheDir, { recursive: true })
  const cached = join(cacheDir, TEMPLATE_FILE_NAME)
  if (existsSync(cached)) return cached

  const candidates = [
    join(process.resourcesPath ?? '', 'templates', TEMPLATE_FILE_NAME),
    join(app.getAppPath(), 'dist', 'templates', TEMPLATE_FILE_NAME),
    join(app.getAppPath(), 'public', 'templates', TEMPLATE_FILE_NAME),
    join(process.cwd(), 'dist', 'templates', TEMPLATE_FILE_NAME),
    join(process.cwd(), 'public', 'templates', TEMPLATE_FILE_NAME)
  ]
  const source = candidates.find((c) => existsSync(c))
  if (!source) return undefined
  try {
    copyFileSync(source, cached)
    return cached
  } catch {
    return source
  }
}

// 规则资源（校验公式/学校属性/说明库）：首次使用时从打包资源初始化到数据目录「校验规则」，
// 之后始终读数据目录——县里更新规则时直接替换该文件夹内文件即可，不用发版。
function resolveRuleFile(name: string): string | undefined {
  const ruleDir = getDataPath('校验规则')
  mkdirSync(ruleDir, { recursive: true })
  const target = join(ruleDir, name)
  if (existsSync(target)) return target

  const candidates = [
    join(process.resourcesPath ?? '', 'rules', name),
    join(app.getAppPath(), 'dist', 'rules', name),
    join(app.getAppPath(), 'public', 'rules', name),
    join(process.cwd(), 'dist', 'rules', name),
    join(process.cwd(), 'public', 'rules', name)
  ]
  const source = candidates.find((c) => existsSync(c))
  if (!source) return undefined
  try {
    copyFileSync(source, target)
    return target
  } catch {
    return source
  }
}

type FundingRuleOptions = {
  reportRuleFiles: Array<{ path: string; source: string }>
  reportRuleContext: Record<string, string>
  schoolAttributes: Record<string, Record<string, string>>
  explanationLibrary: unknown
}

// 组装规则校验资源。公式文件缺失时校验自动关闭（validation.enabled=false），不拦生成；
// 说明库缺失/损坏回退引擎内置模板文案；学校属性缺失则仅用全局兜底 reportRuleContext。
function buildRuleOptions(year: number): FundingRuleOptions {
  // 加载顺序与源项目一致：自定义公式在前、系统公式在后。
  const reportRuleFiles = [
    { name: '自定义公式.xlsx', source: '自定义公式' },
    { name: '系统公式.xlsx', source: '系统公式' }
  ]
    .map(({ name, source }) => {
      const rulePath = resolveRuleFile(name)
      return rulePath ? { path: rulePath, source } : null
    })
    .filter((item): item is { path: string; source: string } => item != null)

  const schoolAttributes = loadSchoolAttributes(resolveRuleFile('学校属性.json')) as Record<
    string,
    Record<string, string>
  >

  let explanationLibrary: unknown = null
  const libraryPath = resolveRuleFile('说明库.json')
  if (libraryPath) {
    try {
      explanationLibrary = JSON.parse(readFileSync(libraryPath, 'utf8'))
    } catch {
      explanationLibrary = null
    }
  }

  return {
    reportRuleFiles,
    reportRuleContext: { bbnd: String(year) },
    schoolAttributes,
    explanationLibrary
  }
}

// 弹出文件选择对话框（多选 xlsx/xls），按内容分类归组返回。用户明确要求用对话框选择源文件。
export async function pickFundingSources(): Promise<FundingSourceClassifyResult> {
  const result = await dialog.showOpenDialog({
    title: '选择经费年报源文件（可多选）',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Excel 文件', extensions: ['xlsx', 'xls'] }]
  })
  if (result.canceled || result.filePaths.length === 0) {
    return { files: {}, fileNames: {}, unitName: null, present: [], missing: [...FUNDING_MISSING_ALL], ready: false }
  }
  return classifyFundingFiles(result.filePaths)
}

const FUNDING_MISSING_ALL: FundingSourceType[] = [
  '资产负债表',
  '收入费用表',
  '经费支出明细表',
  '科目余额表',
  '上年经费年报'
]

// 把手工填报的字段拼成引擎期望的 eduData 结构（键名与 extractEduData 返回一致）。
function toEduData(input: FundingEduInput, unitName: string): Record<string, unknown> {
  return {
    学校名称: unitName,
    合并成员学校: null,
    合并缺失学校: [],
    bxlx: input.bxlx,
    幼儿园学生数: input.幼儿园学生数,
    小学学生数: input.小学学生数,
    初中学生数: input.初中学生数,
    高中学生数: input.高中学生数,
    小学随班就读: input.小学随班就读,
    初中随班就读: input.初中随班就读,
    高中随班就读: input.高中随班就读,
    小学住宿生: input.小学住宿生,
    初中住宿生: input.初中住宿生,
    高中住宿生: input.高中住宿生,
    教职工数: input.教职工数,
    专任教师: input.专任教师,
    教职工中在编: 0,
    专任教师中在编: 0,
    年末编制外长期聘用人员: input.年末编制外长期聘用人员,
    年末离退休人员: input.年末离退休人员,
    年末学前一年在园儿童人数: input.年末学前一年在园儿童人数,
    年末托育幼儿人数: input.年末托育幼儿人数,
    匹配警告: []
  }
}

// 从引擎返回结果提炼落库/展示用的摘要（校验结论、说明文件、学段记录、变动原因建议）。
function buildReportMeta(gen: any): FundingReportMeta | null {
  const meta: FundingReportMeta = {}
  const validation = gen?.computed?.__meta?.validation
  if (validation?.enabled) {
    meta.validationSummary = String(validation.summary ?? '')
    const failed: Array<{ severity?: string }> = Array.isArray(validation.failed) ? validation.failed : []
    meta.validationFailedForced = failed.filter((f) => f.severity === '强制').length
    meta.validationFailedHint = failed.length - meta.validationFailedForced
    meta.validationAdjusted = Array.isArray(validation.adjusted) ? validation.adjusted.length : 0
  }
  if (gen?.preview?.explanationPath) meta.explanationPath = String(gen.preview.explanationPath)
  if (Array.isArray(gen?.stageReports) && gen.stageReports.length > 0) {
    meta.stageReports = gen.stageReports.map((s: any) => ({
      level: String(s.level ?? ''),
      code: String(s.code ?? ''),
      ratio: Number(s.ratio) || 0,
      outputPath: String(s.outputPath ?? ''),
      explanationPath: s.explanationPath ? String(s.explanationPath) : undefined
    }))
  }
  const suggestions = gen?.preview?.varianceSuggestions
  if (Array.isArray(suggestions) && suggestions.length > 0) {
    meta.varianceSuggestions = suggestions.map((s: any) => ({
      key: String(s.key ?? ''),
      name: String(s.name ?? ''),
      prev: Number(s.prev) || 0,
      cur: Number(s.cur) || 0,
      pct: s.pct == null ? null : Number(s.pct),
      dir: String(s.dir ?? ''),
      reasons: Array.isArray(s.reasons) ? s.reasons.map(String) : []
    }))
  }
  return Object.keys(meta).length > 0 ? meta : null
}

function buildPreview(
  unitName: string,
  year: number,
  bxlx: string | null,
  schoolType: string | null,
  sheets: FundingReportSheet[],
  outputPath?: string,
  meta?: FundingReportMeta | null
): FundingReportPreview {
  return { unitName, year, bxlx, schoolType, sheets, outputPath, meta: meta ?? null }
}

// 生成单所学校的经费年报。filePaths 为已分类的 5 类源文件路径，eduInput 为手工填报数据。
export async function generateFundingReport(
  filePaths: Partial<Record<FundingSourceType, string>>,
  eduInput: FundingEduInput,
  year: number = new Date().getFullYear()
): Promise<FundingGenerateResponse> {
  await getDatabase()
  ensureFundingReportTables()

  const logs: FundingGenerateLog[] = []
  const pushLog = (message: string, type: FundingGenerateLog['type'] = 'log'): void => {
    logs.push({ message, type })
  }

  const missing = FUNDING_MISSING_ALL.filter((t) => !filePaths[t])
  if (missing.length > 0) {
    pushLog(`缺少源文件：${missing.join('、')}，无法生成`, 'error')
    return { result: { ok: false, unitName: '', message: `缺少源文件：${missing.join('、')}` }, logs }
  }

  const templatePath = resolveTemplatePath()
  if (!templatePath) {
    pushLog(`未找到版式模板文件：${TEMPLATE_FILE_NAME}`, 'error')
    return { result: { ok: false, unitName: '', message: `未找到版式模板：${TEMPLATE_FILE_NAME}` }, logs }
  }

  const ruleOptions = buildRuleOptions(year)
  if (ruleOptions.reportRuleFiles.length === 0) {
    pushLog('未找到校验公式文件（自定义公式.xlsx / 系统公式.xlsx），本次生成不执行规则校验', 'warn')
  } else {
    pushLog(`已加载校验规则：${ruleOptions.reportRuleFiles.map((f) => f.source).join('、')}`)
  }
  const opts = { heatingFeePerStudent: Number(eduInput.heatingFeePerStudent) || 25, ...ruleOptions }
  const onLog = (message: string, type: FundingGenerateLog['type'] = 'log'): void => pushLog(message, type)
  const outputDir = getFundingOutputDir(year)

  try {
    // reportEngine 为原样移植的 @ts-nocheck 模块，其导出按实现推断出较窄的签名；这里按实际契约调用。
    const call = generateReport as (
      files: unknown,
      eduData: unknown,
      outputDir: string,
      templatePath: string,
      onLog: (message: string, type?: FundingGenerateLog['type']) => void,
      opts: unknown
    ) => Promise<any>

    // 先按占位单位名构造 eduData；引擎会以源文件里的真实单位名为准，这里仅用于日志显示。
    const eduData = toEduData(eduInput, '本单位')
    const gen = await call(filePaths, eduData, outputDir, templatePath, onLog, opts)

    if (gen.ok && gen.computed) {
      const unitName: string = gen.unitName ?? '本单位'
      const meta = buildReportMeta(gen)
      const saved = saveFundingReport({
        unitName,
        year,
        computed: gen.computed,
        bxlx: gen.bxlx ?? eduInput.bxlx ?? null,
        schoolType: gen.schoolType ?? null,
        outputPath: gen.outputPath ?? null,
        meta
      })
      pushLog(`已生成并入库 (ID: ${saved.reportId})`, 'success')
      const result: FundingGenerateResult = {
        ok: true,
        unitName,
        message: gen.message ?? '已完成',
        reportId: saved.reportId,
        outputPath: gen.outputPath,
        preview: buildPreview(unitName, year, gen.bxlx ?? eduInput.bxlx ?? null, gen.schoolType ?? null, saved.sheets, gen.outputPath, meta)
      }
      return { result, logs }
    }
    return { result: { ok: false, unitName: gen.unitName ?? '', message: gen.message ?? '生成失败' }, logs }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    pushLog(`生成异常：${message}`, 'error')
    return { result: { ok: false, unitName: '', message }, logs }
  }
}

export async function openFundingReportFile(reportId: number): Promise<string> {
  await getDatabase()
  const detail = getFundingReportDetail(reportId)
  if (!detail?.row.outputPath || !existsSync(detail.row.outputPath)) {
    return '未找到生成文件，可能已被移动或删除'
  }
  return shell.openPath(detail.row.outputPath)
}

export async function listFundingHistory(year?: number): Promise<FundingHistoryRow[]> {
  await getDatabase()
  return listFundingReports(year)
}

export async function listFundingYears(): Promise<number[]> {
  await getDatabase()
  return listFundingReportYears()
}

export async function getFundingDetail(
  reportId: number
): Promise<{ row: FundingHistoryRow; sheets: FundingReportSheet[]; meta: FundingReportMeta | null } | null> {
  await getDatabase()
  return getFundingReportDetail(reportId)
}

export async function removeFundingReport(reportId: number): Promise<void> {
  await getDatabase()
  deleteFundingReport(reportId)
}
