import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'

export type FiscalPersonnelSalarySlipInfo = {
  isFiscalPersonnelSalarySlip: boolean
  rowCount: number
  months: number[]
  reason: string
}

export type FiscalPersonnelSalarySlipRow = {
  name: string
  idCard: string
  month: number
  values: Record<string, number>
}

type HeaderContext = {
  rowIndex: number
  indexes: Map<string, number>
}

const requiredHeaders = ['月份', '姓名', '证件号码', '岗位工资', '薪级工资', '其他一']
// 一体化工资明细的专有列。人工导出的工资条没有这些列；
// 带这些列的工作簿必须走一体化三表直导，不认作财政供养工资条。
const integratedOnlyHeaders = ['业务年度', '工资类别名称']

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function normalize(value: unknown): string {
  return text(value).replace(/\s+/g, '')
}

function normalizeIdCard(value: unknown): string {
  return normalize(value).toUpperCase()
}

function amount(value: unknown): number {
  const result = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(result) ? Math.round(result * 100) / 100 : 0
}

// 严格表头，仅用于“这是不是财政供养工资条”的识别（对应在职段表头）。
function findHeader(rows: unknown[][]): HeaderContext | undefined {
  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 20); rowIndex += 1) {
    const headers = (rows[rowIndex] ?? []).map(normalize)
    if (!requiredHeaders.every((header) => headers.includes(header))) continue
    if (integratedOnlyHeaders.some((header) => headers.includes(header))) continue
    if (!headers.some((header) => header === '实发合计' || header === '实发工资合计' || header === '应发工资')) continue
    return { rowIndex, indexes: new Map(headers.map((header, index) => [header, index])) }
  }
  return undefined
}

// 分段表头：工资条把在职、退休、其他人员拼在一张表里，各段列结构不同
// （证件号码列位不同、字段集合不同）。凡是含“姓名+证件号码+月份”的行都是某一段的表头。
function isSectionHeaderRow(row: unknown[]): boolean {
  const headers = (row ?? []).map(normalize)
  return headers.includes('姓名') && headers.includes('证件号码') && headers.includes('月份')
}

type FiscalDataRow = { indexes: Map<string, number>; row: unknown[] }

// 逐行扫描：遇到分段表头就重建列映射，其余行按“当前段”的列名解析。
// 这样退休段/其他段不会再被在职段的列位错位读取。
function* iterateDataRows(rows: unknown[][]): Generator<FiscalDataRow> {
  let indexes: Map<string, number> | null = null
  for (const row of rows) {
    if (isSectionHeaderRow(row)) {
      indexes = new Map((row ?? []).map((cell, index) => [normalize(cell), index]))
      continue
    }
    if (indexes) yield { indexes, row }
  }
}

function valueAt(row: unknown[], indexes: Map<string, number>, ...headers: string[]): unknown {
  for (const header of headers) {
    const index = indexes.get(normalize(header))
    if (index !== undefined) return row[index]
  }
  return undefined
}

function readWorkbook(filePath: string): XLSX.WorkBook | undefined {
  try {
    return XLSX.read(readFileSync(filePath), { cellDates: false, type: 'buffer' })
  } catch {
    return undefined
  }
}

/**
 * 识别人工导出的工资条：表头含“月份、姓名、证件号码、岗位工资、薪级工资、其他一”。
 * 只看内容，不使用文件名。
 */
export function inspectFiscalPersonnelSalarySlip(filePath: string): FiscalPersonnelSalarySlipInfo {
  const workbook = readWorkbook(filePath)
  if (!workbook) {
    return { isFiscalPersonnelSalarySlip: false, rowCount: 0, months: [], reason: '工作簿无法读取' }
  }

  let rowCount = 0
  const months = new Set<number>()
  let foundHeader = false
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
    // 识别用严格表头（含岗位工资/薪级工资/其他一，且排除一体化专有列）。
    if (!findHeader(rows)) continue
    foundHeader = true
    // 计数用分段解析，退休段/其他段也算进去。
    for (const { indexes, row } of iterateDataRows(rows)) {
      const idCard = normalizeIdCard(valueAt(row, indexes, '证件号码'))
      const name = text(valueAt(row, indexes, '姓名'))
      const month = amount(valueAt(row, indexes, '月份'))
      if (!idCard || !name || month < 1 || month > 12) continue
      rowCount += 1
      months.add(month)
    }
  }

  if (!foundHeader) {
    return { isFiscalPersonnelSalarySlip: false, rowCount: 0, months: [], reason: '未识别到财政供养工资条表头' }
  }
  if (!rowCount) {
    return { isFiscalPersonnelSalarySlip: true, rowCount: 0, months: [], reason: '识别到工资条表头，但没有有效人员行' }
  }
  return {
    isFiscalPersonnelSalarySlip: true,
    rowCount,
    months: Array.from(months).sort((left, right) => left - right),
    reason: `识别到财政供养工资条，共 ${rowCount} 行，包含 ${Array.from(months).sort((left, right) => left - right).join('、')} 月`
  }
}

export function readFiscalPersonnelSalarySlip(filePath: string, month: number): FiscalPersonnelSalarySlipRow[] {
  const workbook = readWorkbook(filePath)
  if (!workbook) throw new Error('工资条无法读取')
  const rows: FiscalPersonnelSalarySlipRow[] = []

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
    if (!findHeader(aoa)) continue
    // 分段解析：每一段用自己的列映射，退休段/其他段的证件号码、住房补贴、其他一才能读对。
    for (const { indexes, row: sourceRow } of iterateDataRows(aoa)) {
      const rowMonth = amount(valueAt(sourceRow, indexes, '月份'))
      if (rowMonth !== month) continue
      const idCard = normalizeIdCard(valueAt(sourceRow, indexes, '证件号码'))
      const name = text(valueAt(sourceRow, indexes, '姓名'))
      if (!idCard || !name) continue
      rows.push({
        idCard,
        name,
        month: rowMonth,
        values: {
          岗位工资: amount(valueAt(sourceRow, indexes, '岗位工资')),
          薪级工资: amount(valueAt(sourceRow, indexes, '薪级工资')),
          岗位津贴: amount(valueAt(sourceRow, indexes, '岗位津贴')),
          生活补贴: amount(valueAt(sourceRow, indexes, '生活补贴')),
          绩效工资: amount(valueAt(sourceRow, indexes, '绩效工资', '绩效')),
          教龄津贴: amount(valueAt(sourceRow, indexes, '教（工）龄补贴', '教龄补贴')),
          交通费: amount(valueAt(sourceRow, indexes, '交通费')),
          住房补贴: amount(valueAt(sourceRow, indexes, '住房补贴')),
          基础绩效奖: amount(valueAt(sourceRow, indexes, '基础绩效奖')),
          补发工资: amount(valueAt(sourceRow, indexes, '补发工资', '补发')),
          其他一: amount(valueAt(sourceRow, indexes, '其他一')),
          实发合计: amount(valueAt(sourceRow, indexes, '实发合计', '实发工资合计')),
          应发工资: amount(valueAt(sourceRow, indexes, '应发工资', '应发工资小计'))
        }
      })
    }
  }
  return rows
}
