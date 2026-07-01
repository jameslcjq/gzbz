// 经费年报源文件分类：对「用户通过文件对话框选中的一批文件」按内容识别 5 种类型并归组。
// 分类逻辑移植自源项目 watcher.js 的 identifyByContent / UNIT_NAME_CELLS（纯 XLSX 读取）。
// 不再监听文件夹、不再读取教育事业年报（人员/学生数改为生成时手工填报）。
import { existsSync } from 'node:fs'
import { extname, basename } from 'node:path'
import * as XLSX from 'xlsx'
import {
  FUNDING_REQUIRED_TYPES,
  type FundingSourceClassifyResult,
  type FundingSourceType
} from '../../../shared/fundingReport'

// 各源文件类型中「单位名称」所在的单元格位置。
const UNIT_NAME_CELLS: Record<
  FundingSourceType,
  { sheet: number; addr: string; clean: (v: unknown) => string }
> = {
  资产负债表: { sheet: 0, addr: 'A3', clean: (v) => String(v).replace(/编制单位[:：]\s*/g, '').trim() },
  收入费用表: { sheet: 0, addr: 'B3', clean: (v) => String(v).trim() },
  经费支出明细表: { sheet: 0, addr: 'A2', clean: (v) => String(v).trim() },
  科目余额表: { sheet: 0, addr: 'A3', clean: (v) => String(v).trim() },
  上年经费年报: { sheet: 0, addr: 'B4', clean: (v) => String(v).trim() }
}

type Workbook = XLSX.WorkBook

// 按内容识别 5 种源文件类型；教育事业年报（A1=='学校代码'）与未识别一律返回 null。
function identifyByContent(wb: Workbook): FundingSourceType | null {
  const sheetNames = wb.SheetNames
  const firstSheet = wb.Sheets[sheetNames[0]]
  if (!firstSheet) return null

  const a1 = String((firstSheet['A1'] as XLSX.CellObject | undefined)?.v ?? '').trim()

  if (a1 === '学校代码') return null
  if (a1.includes('科目余额')) return '科目余额表'
  if (a1.includes('资产负债')) return '资产负债表'
  if (a1.includes('收入费用')) return '收入费用表'
  if (a1.includes('明细') || sheetNames.some((n) => n.includes('支出明细'))) return '经费支出明细表'
  if (sheetNames.length >= 5 && sheetNames.some((n) => n.includes('中小学校'))) return '上年经费年报'
  return null
}

function readUnitName(wb: Workbook, type: FundingSourceType): string | null {
  const config = UNIT_NAME_CELLS[type]
  const sheet = wb.Sheets[wb.SheetNames[config.sheet]]
  const cell = sheet ? (sheet[config.addr] as XLSX.CellObject | undefined) : undefined
  if (cell && cell.v != null) {
    const name = config.clean(cell.v)
    return name || null
  }
  return null
}

// 对一批文件路径分类归组。单校：单位名取识别到的第一个非空值。
export function classifyFundingFiles(paths: string[]): FundingSourceClassifyResult {
  const files: Partial<Record<FundingSourceType, string>> = {}
  const fileNames: Partial<Record<FundingSourceType, string>> = {}
  let unitName: string | null = null

  for (const filePath of paths) {
    if (!filePath || !existsSync(filePath)) continue
    const ext = extname(filePath).toLowerCase()
    if (ext !== '.xlsx' && ext !== '.xls') continue

    let wb: Workbook
    try {
      wb = XLSX.readFile(filePath)
    } catch {
      continue
    }
    const type = identifyByContent(wb)
    if (!type) continue

    // 同类型多选时后者覆盖前者。
    files[type] = filePath
    fileNames[type] = basename(filePath)
    if (!unitName) unitName = readUnitName(wb, type)
  }

  const missing = FUNDING_REQUIRED_TYPES.filter((t) => !files[t])
  const present = FUNDING_REQUIRED_TYPES.filter((t) => Boolean(files[t]))

  return {
    files,
    fileNames,
    unitName,
    present,
    missing,
    ready: missing.length === 0
  }
}
