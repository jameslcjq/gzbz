// 把一体化门户「报表」接口(getModuleAndReportData)返回的数据，合并生成经费年报要的源 Excel。
// 数据模型（来自 F12 抓包分析）：
//   response.data[] 每项 = 一张报表，含：
//     - modelData: SpreadJS 版式 JSON（模板：标题/表头等静态文字 + 数值格的公式，公式格 value 多为 0）
//     - report_data: [{ sheet_no, row_no, col_no, data_value }]——按坐标给出的「已解析真实值」（单位名/日期/金额）
// 生成规则：以 modelData 的静态 value 打底，再用 report_data 的 data_value 按 (row_no,col_no) 覆盖，
// 得到与门户原生导出一致布局的网格；引擎按固定单元格读取即可（已用真实样本回归：分类+单位名提取正确）。
import * as XLSX from 'xlsx'
import { writeFileSync } from 'node:fs'

type PortalReportEntry = {
  module_name?: string
  modelData?: unknown
  report_data?: unknown
}

export type PortalReportSheet = {
  moduleName: string
  sheetName: string
  aoa: (string | number | null)[][]
}

function parseMaybeJson<T>(value: unknown): T | null {
  if (value == null) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return null
    }
  }
  return value as T
}

function coerceCellValue(raw: unknown): string | number | null {
  if (raw == null || raw === '') return null
  const s = String(raw).trim()
  if (s === '') return null
  // 纯数字（含小数/负号）转成数值，其余按文本；引擎的 num() 两者都能吃，转数值更贴近原生。
  if (/^-?\d+(\.\d+)?$/.test(s.replace(/,/g, ''))) {
    const n = Number(s.replace(/,/g, ''))
    if (Number.isFinite(n)) return n
  }
  return String(raw)
}

// 把单个报表条目合并成二维数组（行优先，索引即 row_no/col_no）。
export function mergePortalReportEntry(entry: PortalReportEntry): PortalReportSheet | null {
  const model = parseMaybeJson<{
    sheets?: Record<string, { name?: string; data?: { dataTable?: Record<string, Record<string, { value?: unknown }>> } }>
  }>(entry.modelData)
  if (!model?.sheets) return null

  const sheetName = Object.keys(model.sheets)[0]
  const sheet = model.sheets[sheetName]
  const dataTable = sheet?.data?.dataTable ?? {}

  const grid = new Map<string, string | number | null>()
  let maxRow = 0
  let maxCol = 0
  const put = (r: number, c: number, v: string | number | null): void => {
    grid.set(`${r},${c}`, v)
    if (r > maxRow) maxRow = r
    if (c > maxCol) maxCol = c
  }

  // 1) 模板静态值打底
  for (const rKey of Object.keys(dataTable)) {
    const row = dataTable[rKey]
    for (const cKey of Object.keys(row)) {
      const cell = row[cKey]
      const v = coerceCellValue(cell?.value)
      if (v != null) put(Number(rKey), Number(cKey), v)
    }
  }

  // 2) report_data 解析值覆盖
  const reportData = parseMaybeJson<Array<{ row_no: number; col_no: number; data_value: unknown }>>(entry.report_data) ?? []
  for (const item of reportData) {
    put(Number(item.row_no), Number(item.col_no), coerceCellValue(item.data_value))
  }

  const aoa: (string | number | null)[][] = []
  for (let r = 0; r <= maxRow; r++) {
    const row: (string | number | null)[] = new Array(maxCol + 1).fill(null)
    for (let c = 0; c <= maxCol; c++) {
      const v = grid.get(`${r},${c}`)
      if (v !== undefined) row[c] = v
    }
    aoa.push(row)
  }

  return { moduleName: entry.module_name || sheetName, sheetName: sheetName.slice(0, 31), aoa }
}

// 把合并后的二维数组写成 .xlsx（SheetJS），落盘到 targetPath。
export function writePortalReportWorkbook(sheet: PortalReportSheet, targetPath: string): void {
  const ws = XLSX.utils.aoa_to_sheet(sheet.aoa, { cellDates: false })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheet.sheetName || 'Sheet1')
  const output = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer | Uint8Array | ArrayBuffer
  const buffer = Buffer.isBuffer(output)
    ? output
    : output instanceof Uint8Array
      ? Buffer.from(output)
      : Buffer.from(output)
  writeFileSync(targetPath, buffer)
}
