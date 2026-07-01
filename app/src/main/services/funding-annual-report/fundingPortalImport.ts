// 宿主侧：接收「导出报表」注入脚本回传的数据 → 生成 4 张源表落盘到经费年报专用源目录 → 分类返回。
// 与选择文件对话框互补：一体化导出的 4 张当年财务表自动落到源目录，页面自动载入即可生成。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { getDataPath } from '../../config/paths'
import { classifyFundingFiles } from './fundingReportSources'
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

// 把回传数据生成 4 张源表并落盘，返回分类结果（present/missing/unitName）。
export function savePortalFundingExport(input: PortalFundingExportInput): FundingSourceClassifyResult {
  const dir = getFundingSourceDir()
  const unit = sanitizeFileName(input.unitName || '本单位')
  const savedPaths: string[] = []

  for (const entry of input.reports || []) {
    const sheet = mergePortalReportEntry(entry as never)
    if (!sheet) continue
    const target = join(dir, `${unit}${sheet.moduleName}.xlsx`)
    writePortalReportWorkbook(sheet, target)
    savedPaths.push(target)
  }

  if (input.balanceBase64) {
    const target = join(dir, `${unit}科目余额表.xls`)
    writeFileSync(target, Buffer.from(input.balanceBase64, 'base64'))
    savedPaths.push(target)
  }

  return classifyFundingFiles(savedPaths)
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
