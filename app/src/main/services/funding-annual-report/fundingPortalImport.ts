// 宿主侧：接收「导出报表」注入脚本回传的数据 → 生成 4 张源表落盘到经费年报专用源目录 → 分类返回。
// 与选择文件对话框互补：一体化导出的 4 张当年财务表自动落到源目录，页面自动载入即可生成。
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { getDataPath } from '../../config/paths'
import { readUnitSettings } from '../unitSettings'
import { classifyFundingFiles, isOwnFundingUnit, normalizeUnitName } from './fundingReportSources'
import { mergePortalReportEntry, writePortalReportWorkbook } from './fundingPortalReports'
import { sanitizeFileName } from './pathSafety'
import type { FundingSourceClassifyResult } from '../../../shared/fundingReport'

const BALANCE_TEMPLATE_NAME = '经费年报-余额表请求模板.json'

// 一体化导出落盘目录（当前实例数据目录下，与工资/发票导入目录隔离）。
export function getFundingSourceDir(): string {
  const dir = getDataPath('经费年报', '一体化导出')
  mkdirSync(dir, { recursive: true })
  return dir
}

// 科目余额表 creatNodeFile 请求模板（打包资源 / 开发期 public/templates）。
export function getBalanceRequestTemplate(): unknown | null {
  const candidates = [
    getDataPath('内置模板', BALANCE_TEMPLATE_NAME),
    join(process.resourcesPath ?? '', 'templates', BALANCE_TEMPLATE_NAME),
    join(app.getAppPath(), 'dist', 'templates', BALANCE_TEMPLATE_NAME),
    join(app.getAppPath(), 'public', 'templates', BALANCE_TEMPLATE_NAME),
    join(process.cwd(), 'public', 'templates', BALANCE_TEMPLATE_NAME)
  ]
  const found = candidates.find((c) => existsSync(c))
  if (!found) return null
  try {
    return JSON.parse(readFileSync(found, 'utf8'))
  } catch {
    return null
  }
}

export type PortalFundingExportInput = {
  reports: unknown[]
  balanceBase64?: string | null
  year: number
  unitName?: string
}

export type PreviousFundingReportWorkbookInput = {
  base64: string
  filename?: string
  sourceUrl?: string
  contentType?: string
}

function formatSaveError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error || '未知错误')
}

// 系统设置里的本单位全称（清洗后）；未配置时返回空串。
export async function getExpectedFundingUnitName(): Promise<string> {
  return normalizeUnitName((await readUnitSettings()).unitFullName)
}

function excelExtFromBuffer(buffer: Buffer, fallback?: string): '.xlsx' | '.xls' {
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) return '.xlsx'
  if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    return '.xls'
  }
  const lower = String(fallback || '').toLowerCase()
  if (lower.endsWith('.xls')) return '.xls'
  return '.xlsx'
}

function looksLikeExcel(buffer: Buffer): boolean {
  return (
    (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) ||
    (buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0)
  )
}

function uniquePath(dir: string, fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.')
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : ''
  let target = join(dir, fileName)
  let serial = 1
  while (existsSync(target)) {
    serial += 1
    target = join(dir, `${stem}_${serial}${ext}`)
  }
  return target
}

// 把回传数据生成 4 张源表并落盘，返回分类结果（present/missing/unitName）。
export async function savePortalFundingExport(
  input: PortalFundingExportInput
): Promise<FundingSourceClassifyResult> {
  // 非本单位的数据一律舍弃：先按导出脚本回传的单位名拦，落盘后再按表内单位名复核。
  const expectedUnit = await getExpectedFundingUnitName()
  if (!isOwnFundingUnit(expectedUnit, input.unitName)) {
    throw new Error(
      `导出的是「${input.unitName}」的数据，不是本单位（系统单位设置：${expectedUnit}），已舍弃未入库`
    )
  }

  const dir = getFundingSourceDir()
  const unit = sanitizeFileName(input.unitName || '本单位')
  const savedPaths: string[] = []

  for (const entry of input.reports || []) {
    const sheet = mergePortalReportEntry(entry as never)
    if (!sheet) continue
    const target = join(dir, `${unit}${sanitizeFileName(sheet.moduleName)}.xlsx`)
    try {
      writePortalReportWorkbook(sheet, target)
    } catch (error) {
      throw new Error(`保存门户报表失败：${sheet.moduleName} -> ${target}；原因：${formatSaveError(error)}`)
    }
    savedPaths.push(target)
  }

  if (input.balanceBase64) {
    const target = join(dir, `${unit}科目余额表.xls`)
    try {
      writeFileSync(target, Buffer.from(input.balanceBase64, 'base64'))
    } catch (error) {
      throw new Error(`保存科目余额表失败：${target}；原因：${formatSaveError(error)}`)
    }
    savedPaths.push(target)
  }

  const classified = classifyFundingFiles(savedPaths)
  if (!isOwnFundingUnit(expectedUnit, classified.unitName)) {
    for (const saved of savedPaths) {
      try {
        unlinkSync(saved)
      } catch {}
    }
    throw new Error(
      `表内单位是「${classified.unitName}」，不是本单位（系统单位设置：${expectedUnit}），已舍弃未入库`
    )
  }
  return classified
}

export async function savePreviousFundingReportWorkbook(
  input: PreviousFundingReportWorkbookInput
): Promise<FundingSourceClassifyResult> {
  if (!input?.base64) throw new Error('未收到上年经费年报文件内容')
  const buffer = Buffer.from(input.base64, 'base64')
  if (!looksLikeExcel(buffer)) {
    throw new Error('下载结果不是 Excel 文件，可能尚未登录或接口返回了网页')
  }

  const dir = getFundingSourceDir()
  const original = sanitizeFileName(input.filename || '基表信息.xlsx')
  const ext = excelExtFromBuffer(buffer, original)
  const rawStem = original.replace(/\.(xlsx|xls)$/i, '') || '基表信息'
  const stem = rawStem.includes('上年经费年报') ? rawStem : `上年经费年报_${rawStem}`
  const target = uniquePath(dir, `${stem}${ext}`)

  try {
    writeFileSync(target, buffer)
  } catch (error) {
    throw new Error(`保存上年经费年报失败：${target}；原因：${formatSaveError(error)}`)
  }

  const discard = (): void => {
    try {
      unlinkSync(target)
    } catch {}
  }
  const savedOnly = classifyFundingFiles([target])
  if (!savedOnly.files['上年经费年报']) {
    discard()
    throw new Error('下载内容未识别为上年经费年报基表，已舍弃。请确认导出的是“全部数据”的基表 Excel。')
  }
  const expectedUnit = await getExpectedFundingUnitName()
  if (!isOwnFundingUnit(expectedUnit, savedOnly.unitName)) {
    discard()
    throw new Error(
      `基表单位是「${savedOnly.unitName}」，不是本单位（系统单位设置：${expectedUnit}），已舍弃未入库`
    )
  }

  return scanFundingSourceDir()
}

// 扫描源目录里已有的文件并分类（供经费年报页「从一体化载入」/自动载入）。
export function scanFundingSourceDir(): FundingSourceClassifyResult {
  const dir = getFundingSourceDir()
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => /\.(xlsx|xls)$/i.test(f))
        .map((f) => join(dir, f))
    : []
  return classifyFundingFiles(files)
}
