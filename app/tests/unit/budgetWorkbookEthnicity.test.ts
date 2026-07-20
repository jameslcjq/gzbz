import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { readWorkbookRows } from '../../src/main/services/excelWorkbookRows'
import { getWorksheetByName } from '../../src/main/services/worksheetTable'

// 回归：预算导出 xls 的叶子表头写「民族」（不带星号），而预算在职/预算退休的字段名是
// 「民族*」。alignHeadersToWorksheetColumns 是精确匹配，没有 headerAliases 兜底时该列会被
// 整列静默丢弃——表现为导入成功但民族全空（预算其他字段名无星号，因此不受影响）。
// 本用例用真实多行表头布局构造最小工作簿，钉住「民族 → 民族*」别名。

let tmpDir: string

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'budget-ethnicity-'))
})

afterAll(() => {
  rmSync(tmpDir, { recursive: true, force: true })
})

// 与真实预算导出一致的前 10 个叶子表头（民族在第 9 列，不带星号）
const LEAF_HEADERS = [
  '序号', '单位代码*', '单位名称*', '变动类型*', '人员序号*',
  '姓名*', '证件类型*', '证件号码*', '性别*', '民族'
]

const DATA_ROW = [
  1, '019052', '某某小学', '', '0001',
  '张三', '居民身份证', '320823196110010817', '男', '汉族'
]

function writeBudgetWorkbook(
  fileName: string,
  sheetName: string,
  titleKeyword: string,
  leafHeaderRow: number,
  dataStartRow: number
): string {
  const aoa: unknown[][] = []
  aoa[0] = [titleKeyword]
  for (let r = 1; r < leafHeaderRow; r += 1) aoa[r] = ['']
  aoa[leafHeaderRow] = LEAF_HEADERS
  aoa[dataStartRow] = DATA_ROW
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), sheetName)
  const filePath = join(tmpDir, fileName)
  XLSX.writeFile(workbook, filePath)
  return filePath
}

describe('预算多行表头导入：民族列（表头无星号）必须落到 民族* 字段', () => {
  it('预算在职：叶子表头「民族」经别名对齐写入 民族*', async () => {
    const filePath = writeBudgetWorkbook(
      'budget-active.xlsx', '事业在职在编人员信息情况表', '事业在职在编人员信息情况表', 6, 7
    )
    const rows = await readWorkbookRows(filePath, getWorksheetByName('预算在职'))
    expect(rows).toHaveLength(1)
    expect(rows[0]['民族*']).toBe('汉族')
    expect(rows[0]['姓名*']).toBe('张三')
  })

  it('预算退休：叶子表头「民族」经别名对齐写入 民族*', async () => {
    const filePath = writeBudgetWorkbook(
      'budget-retired.xlsx', '事业退休人员信息情况表', '事业退休人员信息情况表', 4, 5
    )
    const rows = await readWorkbookRows(filePath, getWorksheetByName('预算退休'))
    expect(rows).toHaveLength(1)
    expect(rows[0]['民族*']).toBe('汉族')
  })

  it('预算其他：字段名本就无星号，保持直接匹配', async () => {
    const filePath = writeBudgetWorkbook(
      'budget-other.xlsx', '其他人员表', '其他人员表', 3, 4
    )
    const rows = await readWorkbookRows(filePath, getWorksheetByName('预算其他'))
    expect(rows).toHaveLength(1)
    expect(rows[0]['民族']).toBe('汉族')
  })
})
