// 经费年报编排层（单所公办学校）：
// 选择源文件（对话框） → 手工填报人员/学生数 → 调用移植引擎生成 6 张表 → 落库 → 返回预览。
// 不读教育事业年报、不监听文件夹、不进系统设置。输出走固定业务目录，不弹保存框。
import { dialog, shell } from 'electron'
import { existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { getDataPath, getOutputPath } from '../../config/paths'
import { getDatabase } from '../../db/connection'
import { generateReport } from './reportEngine'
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
  FundingReportPreview,
  FundingReportSheet,
  FundingSourceClassifyResult,
  FundingSourceType
} from '../../../shared/fundingReport'

const TEMPLATE_FILE_NAME = '经费年报模板.xlsx'

function getFundingOutputDir(year: number): string {
  const dir = getOutputPath('经费年报', String(year))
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
    专任教师中在编: 0
  }
}

function buildPreview(
  unitName: string,
  year: number,
  bxlx: string | null,
  schoolType: string | null,
  sheets: FundingReportSheet[],
  outputPath?: string
): FundingReportPreview {
  return { unitName, year, bxlx, schoolType, sheets, outputPath }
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

  const opts = { heatingFeePerStudent: Number(eduInput.heatingFeePerStudent) || 25 }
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
      const saved = saveFundingReport({
        unitName,
        year,
        computed: gen.computed,
        bxlx: gen.bxlx ?? eduInput.bxlx ?? null,
        schoolType: gen.schoolType ?? null,
        outputPath: gen.outputPath ?? null
      })
      pushLog(`已生成并入库 (ID: ${saved.reportId})`, 'success')
      const result: FundingGenerateResult = {
        ok: true,
        unitName,
        message: gen.message ?? '已完成',
        reportId: saved.reportId,
        outputPath: gen.outputPath,
        preview: buildPreview(unitName, year, gen.bxlx ?? eduInput.bxlx ?? null, gen.schoolType ?? null, saved.sheets, gen.outputPath)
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
): Promise<{ row: FundingHistoryRow; sheets: FundingReportSheet[] } | null> {
  await getDatabase()
  return getFundingReportDetail(reportId)
}

export async function removeFundingReport(reportId: number): Promise<void> {
  await getDatabase()
  deleteFundingReport(reportId)
}
