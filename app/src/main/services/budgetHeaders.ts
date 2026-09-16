import * as XLSX from 'xlsx'
import type { WorksheetMeta } from '../../shared/types'
import { getWorksheetLocalColumns } from '../db/schema'

export function normalizeBudgetHeader(value: unknown): string {
  return String(value ?? '').replace(/[＊*\s]/g, '')
    .replace(/基础绩效奖[（(]教师奖励性补贴[）)]/g, '基础绩效奖')
    .toLowerCase()
}

/** 同名叶子必须由完整表头路径消歧；不使用金额或列号猜测归属。 */
export function alignBudgetHeaders(
  sheet: XLSX.WorkSheet,
  worksheet: WorksheetMeta,
  leafRow: number,
  aliases: Record<string, string> = {},
  firstHeaderRow = 2
): string[] {
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1')
  const columns = getWorksheetLocalColumns(worksheet)
  const aliasMap = new Map(Object.entries(aliases).map(([a, b]) => [
    normalizeBudgetHeader(a), normalizeBudgetHeader(b)
  ]))
  const normalize = (value: unknown) => {
    const key = normalizeBudgetHeader(value)
    return aliasMap.get(key) ?? key
  }
  const cell = (r: number, c: number) => {
    const merged = sheet['!merges']?.find((m) =>
      r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c)
    return sheet[XLSX.utils.encode_cell(merged ? merged.s : { r, c })]?.v
  }
  const used = new Set<string>()
  const result: string[] = []
  for (let c = 0; c <= range.e.c; c++) {
    const segments: string[] = []
    for (let r = firstHeaderRow; r <= leafRow; r++) {
      const part = normalize(cell(r, c))
      if (part && part !== segments.at(-1)) segments.push(part)
    }
    const leaf = segments.at(-1) ?? ''
    if (!leaf) { result.push(''); continue }
    const path = segments.join('_')
    const legacyMonthlyLeaf = segments.length === 1 &&
      /^基础绩效奖[（(]教师奖励性补贴[）)]$/.test(String(cell(leafRow, c) ?? '').replace(/[＊*\s]/g, ''))
    // 单行表也接受此前导出的稳定数据列名（包括重名字段的 _2 后缀）。
    const storageMatches = firstHeaderRow === 0 ? columns.filter(({ columnName }) =>
      columnName.replace(/[＊*\s]/g, '') === String(cell(leafRow, c) ?? '').replace(/[＊*\s]/g, '')) : []
    const exact = storageMatches.length ? storageMatches : legacyMonthlyLeaf
      ? columns.filter(({ field }) => field.fieldId === 'budget_active_v2_051')
      : columns.filter(({ field }) => field.importSource &&
      field.importSource.split('_').map(normalize).join('_') === path)
    const matches = exact.length ? exact : columns.filter(({ field }) => normalize(field.name) === leaf)
    if (matches.length !== 1 || used.has(matches[0].columnName)) {
      throw new Error(`导入已暂停：${worksheet.name} 第 ${c + 1} 列“${segments.join(' → ')}”${
        matches.length === 0 ? '未找到对应字段' : '无法唯一对应字段'
      }，请核对完整表头。`)
    }
    used.add(matches[0].columnName)
    result.push(matches[0].columnName)
  }
  return result
}
