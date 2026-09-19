import { readExternalWorkbook } from './readExternalWorkbook'
import { basename, extname } from 'node:path'
import * as XLSX from 'xlsx'
import { readWorksheetMetadata } from '../db/metadata'
import type { WorksheetMeta } from '../../shared/types'

// 表名。一体化在职/退休/其他是改名前的旧名（现为 在职工资/退休工资/其他工资）；
// 预算在职/退休/其他随预算模块在 2026-09-19 删除。两批都已从元数据里移除，
// 留着别名和多级表头配置只会命中一张不存在的表。
const N = {
  activeSalary: '\u5728\u804c\u5de5\u8d44',
  retiredSalary: '\u9000\u4f11\u5de5\u8d44',
  otherSalary: '\u5176\u4ed6\u5de5\u8d44',
  annualReport: '\u5de5\u8d44\u5e74\u62a5',
  townshipAllowance: '\u4e61\u9547\u8865\u8d34',
  hrDetail: '\u5728\u7f16\u6559\u804c\u5de5\u57fa\u672c\u4fe1\u606f',
  hrInfo: '\u4eba\u4e8b\u4fe1\u606f'
}

const F = {
  unitFullName: '\u5355\u4f4d\u5168\u79f0',
  unitName: '\u5355\u4f4d\u540d\u79f0',
  salaryTypeName: '\u5de5\u8d44\u7c7b\u522b\u540d\u79f0',
  remark1: '\u5907\u6ce8\u4e00',
}

const headerAliases: Record<string, Record<string, string>> = {
  [N.hrDetail]: {
    [F.unitFullName]: F.unitName
  },
  [N.hrInfo]: {
    [F.unitFullName]: F.unitName
  }
}

const fileNameAliases: Array<{ keyword: string; worksheetName: string }> = [
  { keyword: '\u5de5\u8d44\u5e74\u62a5', worksheetName: N.annualReport }
]

export type MultiRowConfig = {
  worksheetName: string
  titleRow: number
  titleKeyword: string
  leafHeaderRow: number
  dataStartRow: number
  hardcodedHeaders?: string[]
  useWorksheetFields?: boolean
  dataColumnCount?: number
  firstColumnMustBeNumeric?: boolean
}

export const multiRowConfigs: MultiRowConfig[] = [
  {
    worksheetName: N.townshipAllowance,
    titleRow: 0,
    titleKeyword: '\u6cad\u9633\u53bf\u4e61\u9547\u5de5\u4f5c\u8865\u8d34\u5ba1\u6279\u8868',
    leafHeaderRow: 3,
    dataStartRow: 4,
    firstColumnMustBeNumeric: true
  },
  {
    worksheetName: N.annualReport,
    titleRow: 0,
    titleKeyword: '\u4e8b\u4e1a\u5355\u4f4d\u4eba\u5458\u4fe1\u606f\u8868',
    leafHeaderRow: 5,
    dataStartRow: 6,
    useWorksheetFields: true,
    dataColumnCount: 74,
    firstColumnMustBeNumeric: true
  },
  {
    // \u9644\u4ef61\uff1a\u5728\u7f16\u6559\u804c\u5de5\u57fa\u672c\u4fe1\u606f\u767b\u8bb0\u8868
    // \u884c0: "\u9644\u4ef61"\uff0c\u884c1: "\u6cad\u9633\u53bf20xx\u5e74\u5728\u7f16\u6559\u804c\u5de5\u57fa\u672c\u4fe1\u606f\u767b\u8bb0\u8868"\uff0c\u884c2: \u5355\u4f4d\u540d\u79f0
    // \u884c3-5: \u591a\u7ea7\u8868\u5934\uff0c\u884c6: \u5e8f\u53f7\u5217\uff0c\u884c7+: \u6570\u636e
    worksheetName: N.hrDetail,
    titleRow: 1,
    titleKeyword: '\u5728\u7f16\u6559\u804c\u5de5',
    leafHeaderRow: 3,
    dataStartRow: 7,
    firstColumnMustBeNumeric: true,
    hardcodedHeaders: [
      '\u5e8f\u53f7',           // 0
      '\u5355\u4f4d\u5168\u79f0',       // 1
      '\u59d3\u540d',           // 2
      '\u6027\u522b',           // 3
      '\u8eab\u4efd\u8bc1\u53f7\u7801',     // 4
      '\u6c11\u65cf',           // 5
      '\u7c4d\u8d2f',           // 6
      '\u653f\u6cbb\u9762\u8c8c',       // 7
      '\u5165\u515a\u65f6\u95f4',       // 8
      '\u4eba\u5458\u6027\u8d28',       // 9
      '',               // 10 \u5168\u65e5\u5236\u5b66\u5386\u53ca\u4e13\u4e1a\uff08\u4e0d\u5728\u5b57\u6bb5\u5217\u8868\uff09
      '',               // 11 \u6700\u9ad8\u5b66\u5386\u53ca\u4e13\u4e1a\uff08\u4e0d\u5728\u5b57\u6bb5\u5217\u8868\uff09
      '\u672c\u53bf\u5165\u7f16\u65f6\u95f4',   // 12
      '\u804c\u79f0',           // 13
      '\u804c\u79f0\u5b66\u79d1',       // 14 \u804c\u79f0-\u5b66\u79d1
      '\u804c\u79f0\u83b7\u5f97\u65f6\u95f4',   // 15 \u804c\u79f0-\u83b7\u5f97\u65f6\u95f4
      '',               // 16 \u6559\u5e08\u8d44\u683c\u8bc1-\u5b66\u6bb5
      '',               // 17 \u6559\u5e08\u8d44\u683c\u8bc1-\u5b66\u79d1
      '',               // 18 \u6559\u5e08\u8d44\u683c\u8bc1-\u8bc1\u4e66\u53f7\u7801
      '',               // 19 \u6559\u5e08\u8d44\u683c\u8bc1-\u6ce8\u518c\u6709\u6548\u671f
      '\u5c97\u4f4d\u804c\u52a1',       // 20 \u804c\u52a1-\u5c97\u4f4d\u804c\u52a1
      '\u4efb\u547d\u5355\u4f4d',       // 21
      '\u6279\u590d\u6587\u53f7',       // 22
      '\u5728\u73b0\u5355\u4f4d\u4efb\u73b0\u804c\u65f6\u95f4', // 23
      '\u662f\u5426\u5728\u5c97',       // 24
      '\u5c97\u4f4d',           // 25 \u5728\u5c97\u60c5\u51b5-\u5c97\u4f4d
      '',               // 26 \u5728\u5c97\u60c5\u51b5-\u4efb\u6559\u73ed\u7ea7\u5b66\u79d1\u8282\u6570
      '\u603b\u5468\u8bfe\u65f6\u6570',     // 27
      '\u662f\u5426\u4efb\u73ed\u4e3b\u4efb',   // 28
      '\u4e0d\u5728\u5c97\u539f\u56e0',     // 29 \u4e0d\u5728\u5c97\u60c5\u51b5-\u539f\u56e0
      '\u4e0d\u5728\u5c97\u8d77\u59cb\u65f6\u95f4', // 30 \u4e0d\u5728\u5c97\u60c5\u51b5-\u8d77\u59cb\u65f6\u95f4
      '\u4e0d\u5728\u5c97\u73b0\u5728\u4f55\u5904', // 31 \u4e0d\u5728\u5c97\u60c5\u51b5-\u73b0\u5728\u4f55\u5904
      '\u73b0\u4f4f\u5740',         // 32
      '\u8054\u7cfb\u7535\u8bdd',       // 33
      '',               // 34 \u5de5\u4f5c\u5c65\u5386\uff08\u4e0d\u5728\u5b57\u6bb5\u5217\u8868\uff09
      '\u5907\u6ce8'            // 35
    ]
  }
]

const hrDetailMultiRowConfig = multiRowConfigs.find((item) => item.worksheetName === N.hrDetail)
if (hrDetailMultiRowConfig) {
  multiRowConfigs.push({ ...hrDetailMultiRowConfig, worksheetName: N.hrInfo })
}

export function getHeaderAliases(worksheetName: string): Record<string, string> {
  return headerAliases[worksheetName] ?? {}
}

export function getMultiRowConfig(worksheetName: string): MultiRowConfig | undefined {
  return multiRowConfigs.find((item) => item.worksheetName === worksheetName)
}

export type SplitRule = {
  match: 'non-empty' | 'empty' | 'equals'
  value?: string
  target: string
}

export type SplitConfig = {
  worksheetName: string
  field: string
  rules: SplitRule[]
}

export const splitConfigs: SplitConfig[] = [
  {
    worksheetName: N.retiredSalary,
    field: F.remark1,
    rules: [
      { match: 'non-empty', target: N.otherSalary },
      { match: 'empty', target: N.retiredSalary }
    ]
  }
]

export function getSplitConfig(worksheetName: string): SplitConfig | undefined {
  return splitConfigs.find((item) => item.worksheetName === worksheetName)
}

export type WorksheetInferenceResult =
  | { worksheet: WorksheetMeta; reason?: undefined }
  | { worksheet?: undefined; reason: string }

export async function inferWorksheet(filePath: string): Promise<WorksheetInferenceResult> {
  const worksheets = readWorksheetMetadata()

  let workbook: XLSX.WorkBook
  try {
    workbook = (await readExternalWorkbook(filePath, { cellDates: false, type: 'buffer' }))
  } catch (error) {
    return { reason: `read failed: ${(error as Error).message}` }
  }

  const aoa = readFirstSheetAoa(workbook)

  // 文件名别名只作候选：命中后仍要用工作簿内容（多级表头标题行）验真，
  // 避免「其他人员」这类宽泛关键词把一体化工资明细误判成预算表。验真失败则回落到内容推断。
  const fileName = basename(filePath, extname(filePath))
  const alias = fileNameAliases.find((item) => fileName.includes(item.keyword))
  if (alias && aliasMatchesContent(aoa, alias.worksheetName)) {
    const worksheet = worksheets.find((item) => item.name === alias.worksheetName)
    if (worksheet) return { worksheet }
  }

  const multiRowMatch = matchMultiRowForm(aoa, worksheets)
  if (multiRowMatch) return { worksheet: multiRowMatch }

  const headerRow = findBestHeaderRow(aoa, worksheets)
  if (!headerRow) {
    return { reason: 'no matching header row found' }
  }

  const matches = getSignatureMatches(headerRow.headers, worksheets)
  // 混了多种工资类别的工作簿一律拒收：整本只能落进一张表，按第一行猜就会把
  // 在职和退休拌在一起写进同一张表，而且写进去之后没有任何地方看得出来。
  const salaryCategories = collectSalaryWorksheetTargets(aoa, headerRow)
  if (salaryCategories.length > 1) {
    return {
      reason: `工作簿同时包含多种工资类别（${salaryCategories.join('、')}），无法确定应导入哪张工资表。请在一体化按工资类别分别导出后再导入。`
    }
  }
  if (matches.length === 1) return { worksheet: matches[0].worksheet }
  if (matches.length > 1) {
    const salaryMatch = pickSalaryWorksheetMatch(aoa, headerRow, matches, salaryCategories[0])
    if (salaryMatch) return { worksheet: salaryMatch }
    const best = pickUniqueBestMatch(matches)
    if (best) return { worksheet: best }
    return { reason: `header matched multiple worksheets: ${matches.map((item) => item.worksheet.name).join(', ')}` }
  }

  const closest = findClosest(headerRow.headers, worksheets)
  return { reason: buildMismatchReason(headerRow.headers, closest) }
}

function readFirstSheetAoa(workbook: XLSX.WorkBook): unknown[][] {
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) return []
  const sheet = workbook.Sheets[sheetName]
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    raw: false
  })
}

function findBestHeaderRow(
  aoa: unknown[][],
  worksheets: WorksheetMeta[]
): { rowIndex: number; headers: string[] } | undefined {
  let best: { rowIndex: number; headers: string[]; score: number } | undefined

  aoa.slice(0, 30).forEach((row, rowIndex) => {
    const headers = getHeadersFromRow(row)
    if (headers.length === 0) return
    const closest = findClosest(headers, worksheets)
    const score = closest?.matchedCount ?? 0
    if (!best || score > best.score) {
      best = { rowIndex, headers, score }
    }
  })

  return best && best.score >= 2 ? { rowIndex: best.rowIndex, headers: best.headers } : undefined
}

function getHeadersFromRow(row: unknown[]): string[] {
  return trimTrailing(row).map((value) => normalize(value))
}

// 校验某文件名别名的目标表是否与工作簿内容一致：目标表都是带多级表头的预算/年报表，
// 用其 multiRowConfig 的标题行关键字验真；无配置或标题行不含关键字都算不一致。
function aliasMatchesContent(aoa: unknown[][], worksheetName: string): boolean {
  const config = getMultiRowConfig(worksheetName)
  if (!config) return false
  const titleRow = aoa[config.titleRow]
  if (!titleRow) return false
  const flat = titleRow.map((value) => normalize(value)).join('')
  return flat.includes(config.titleKeyword)
}

function matchMultiRowForm(
  aoa: unknown[][],
  worksheets: WorksheetMeta[]
): WorksheetMeta | undefined {
  for (const config of multiRowConfigs) {
    const titleRow = aoa[config.titleRow]
    if (!titleRow) continue
    const flat = titleRow.map((value) => normalize(value)).join('')
    if (!flat.includes(config.titleKeyword)) continue

    const target = worksheets.find((item) => item.name === config.worksheetName)
    if (target) return target
  }
  return undefined
}

type SignatureMatch = {
  worksheet: WorksheetMeta
  matchedCount: number
}

function getSignatureMatches(headers: string[], worksheets: WorksheetMeta[]): SignatureMatch[] {
  return worksheets
    .map((worksheet) => ({
      worksheet,
      matchedCount: countMatches(headers, worksheet)
    }))
    .filter((match) => {
      return match.matchedCount >= Math.max(2, Math.min(headers.length, match.worksheet.fields.length) * 0.8)
    })
}

function pickUniqueBestMatch(matches: SignatureMatch[]): WorksheetMeta | undefined {
  const sorted = [...matches].sort((left, right) => right.matchedCount - left.matchedCount)
  const best = sorted[0]
  const second = sorted[1]
  if (!best) return undefined
  if (!second || second.matchedCount < best.matchedCount) return best.worksheet
  // On a tie, prefer the worksheet that owns a splitConfig — it's the routing source
  const topScore = best.matchedCount
  const tied = sorted.filter((m) => m.matchedCount === topScore)
  const withSplit = tied.find((m) => splitConfigs.some((c) => c.worksheetName === m.worksheet.name))
  if (withSplit) return withSplit.worksheet
  return undefined
}

function pickSalaryWorksheetMatch(
  aoa: unknown[][],
  headerRow: { rowIndex: number; headers: string[] },
  matches: SignatureMatch[],
  targetName: string | undefined
): WorksheetMeta | undefined {
  const salaryMatches = matches.filter((item) =>
    [N.activeSalary, N.retiredSalary, N.otherSalary].includes(item.worksheet.name)
  )
  if (salaryMatches.length < 2) return undefined
  if (!targetName) return undefined
  return salaryMatches.find((item) => item.worksheet.name === targetName)?.worksheet
}

/**
 * 按「工资类别名称」列逐行判断这本工作簿要落到哪张工资表，返回**去重后的全部**目标。
 *
 * 以前这里读到第一条非空就 return，整本按第一行定去向。一体化哪天把在职和退休导在
 * 同一个 sheet 里，全部行就会一起写进第一行所属的那张表——金额照样算、报表照样出，
 * 没有任何地方会提示。所以改成看完全表：出现两种及以上就交给调用方拒收。
 *
 * 归类口径见 AGENTS.md「Salary Import Rules」第 5 条：
 * 退休/离休 → 退休工资；其他/遗属/遗补 也走退休工资导入路径，再由 备注一 分流出其他工资。
 */
function collectSalaryWorksheetTargets(
  aoa: unknown[][],
  headerRow: { rowIndex: number; headers: string[] }
): string[] {
  const typeIndex = headerRow.headers.findIndex((header) => header === normalize(F.salaryTypeName))
  if (typeIndex === -1) return []

  const targets = new Set<string>()
  for (let rowIndex = headerRow.rowIndex + 1; rowIndex < aoa.length; rowIndex += 1) {
    const salaryTypeName = normalize(aoa[rowIndex]?.[typeIndex])
    if (!salaryTypeName) continue
    targets.add(
      /退休|离休|其他|遗属|遗补/.test(salaryTypeName) ? N.retiredSalary : N.activeSalary
    )
  }
  return Array.from(targets)
}

function findClosest(
  headers: string[],
  worksheets: WorksheetMeta[]
): { worksheet: WorksheetMeta; matchedCount: number } | undefined {
  let best: { worksheet: WorksheetMeta; matchedCount: number } | undefined
  for (const worksheet of worksheets) {
    const matchedCount = countMatches(headers, worksheet)
    if (!best || matchedCount > best.matchedCount) {
      best = { worksheet, matchedCount }
    }
  }
  return best
}

function countMatches(headers: string[], worksheet: WorksheetMeta): number {
  const fieldNames = new Set(worksheet.fields.map((field) => normalize(field.name)))
  const aliases = headerAliases[worksheet.name] ?? {}
  let matched = 0

  for (const header of headers) {
    if (fieldNames.has(header)) {
      matched += 1
      continue
    }
    const alias = aliases[header]
    if (alias && fieldNames.has(normalize(alias))) matched += 1
  }
  return matched
}

function buildMismatchReason(
  headers: string[],
  closest: { worksheet: WorksheetMeta; matchedCount: number } | undefined
): string {
  if (!closest || closest.matchedCount === 0) {
    return `no worksheet matched ${headers.length} header columns`
  }
  return `closest worksheet ${closest.worksheet.name} matched ${closest.matchedCount} columns, below threshold`
}

function trimTrailing(row: unknown[]): unknown[] {
  let lastIndex = row.length - 1
  while (lastIndex >= 0) {
    const value = row[lastIndex]
    if (value !== null && value !== undefined && value !== '') break
    lastIndex -= 1
  }
  return row.slice(0, lastIndex + 1)
}

function normalize(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value).trim().replace(/\s+/g, '')
}
