import { describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { alignBudgetHeaders } from '../../src/main/services/budgetHeaders'
import { getWorksheetByName } from '../../src/main/services/worksheetTable'
import { getWorksheetLocalColumns } from '../../src/main/db/schema'
import { getLocalWorksheetColumns } from '../../src/shared/worksheetColumns'
import { getHeaderAliases } from '../../src/main/services/worksheetInference'
import { readWorkbookRows } from '../../src/main/services/excelWorkbookRows'

const input = vi.hoisted(() => ({ workbook: null as XLSX.WorkBook | null }))
vi.mock('../../src/main/services/readExternalWorkbook', () => ({ readExternalWorkbook: () => input.workbook }))
const worksheet = getWorksheetByName('预算在职')
const oldKey = '基础绩效奖（教师奖励性补贴）'

function fixture() {
  const rows: unknown[][] = Array.from({ length: 8 }, () => [])
  rows[0] = ['事业在职在编人员信息情况表']
  worksheet.fields.forEach((field, c) => {
    const parts = (field.importSource ?? field.name).split('_')
    for (let r = 2; r <= 6; r++) rows[r][c] = parts[Math.min(r - 2, parts.length - 1)]
    rows[7][c] = c + 1
  })
  return rows
}

describe('预算表头年度兼容', () => {
  it('改名后 UI 与数据库列保持一致，两个基础绩效奖不交换历史数据', () => {
    const columns = getWorksheetLocalColumns(worksheet)
    expect(columns.filter(c => c.field.name === '基础绩效奖').map(c => c.columnName))
      .toEqual([oldKey, '基础绩效奖'])
    const legacy = structuredClone(worksheet)
    legacy.fields.find(f => f.fieldId === 'budget_active_v2_051')!.name = oldKey
    expect(columns.map(c => c.columnName)).toEqual(getWorksheetLocalColumns(legacy).map(c => c.columnName))
    expect(columns).toEqual(getLocalWorksheetColumns(worksheet.fields))
  })

  it.each([false, true])('兼容新旧名称、星号、空白及乱序列（旧名称=%s）', async legacy => {
    const rows = fixture()
    for (let r = 2; r <= 6; r++) {
      rows[r] = rows[r].map(v => String(v).replace(/\*/g, ' ＊\n'))
      if (legacy) rows[r][47] = String(rows[r][47]).replace('基础绩效奖', oldKey)
      // 故意交换两个同名字段的位置，验证不依赖先后顺序。
      ;[rows[r][47], rows[r][91]] = [rows[r][91], rows[r][47]]
    }
    rows[7][47] = 987
    rows[7][91] = 123
    const sheet = XLSX.utils.aoa_to_sheet(rows)
    input.workbook = { SheetNames: ['data'], Sheets: { data: sheet } }
    const parsed = await readWorkbookRows('fixture.xls', worksheet)
    expect(parsed[0][oldKey]).toBe('123')
    expect(parsed[0]['基础绩效奖']).toBe('987')
    expect(parsed[0]['工资卡开户银行*']).toBe('34')
    expect(parsed[0]['工资卡卡号*']).toBe('35')
  })

  it('同名字段缺少层级、重复列、未知列明确拒绝', () => {
    const rows = fixture()
    for (let r = 2; r <= 6; r++) rows[r][47] = '基础绩效奖'
    expect(() => alignBudgetHeaders(XLSX.utils.aoa_to_sheet(rows), worksheet, 6)).toThrow('无法唯一对应字段')
    rows[6][47] = '未知金额'
    expect(() => alignBudgetHeaders(XLSX.utils.aoa_to_sheet(rows), worksheet, 6)).toThrow('未找到对应字段')
  })

  it('支持真正合并单元格的多级表头，并保留零值', async () => {
    const rows = fixture()
    rows[7][47] = 0
    rows[7][91] = 0
    const sheet = XLSX.utils.aoa_to_sheet(rows)
    sheet['!merges'] = [{ s: { r: 2, c: 39 }, e: { r: 2, c: 68 } }]
    for (let c = 40; c <= 68; c++) delete sheet[XLSX.utils.encode_cell({ r: 2, c })]
    input.workbook = { SheetNames: ['data'], Sheets: { data: sheet } }
    const parsed = await readWorkbookRows('fixture.xls', worksheet)
    expect(parsed[0][oldKey]).toBe('0')
    expect(parsed[0]['基础绩效奖']).toBe('0')
  })

  it('单行表头导出再导入，使用层级名称保留两个独立金额', async () => {
    const headers = worksheet.fields.map(field =>
      worksheet.fields.filter(candidate => candidate.name === field.name).length > 1
        ? field.importSource : field.name.replace(/\*/g, ''))
    const values = worksheet.fields.map((_, i) => i + 1)
    input.workbook = { SheetNames: ['预算在职'], Sheets: {
      '预算在职': XLSX.utils.aoa_to_sheet([headers, values])
    } }
    const parsed = await readWorkbookRows('simple.xlsx', worksheet)
    expect(parsed[0][oldKey]).toBe('48')
    expect(parsed[0]['基础绩效奖']).toBe('92')
    expect(parsed[0]['工资卡卡号*']).toBe('35')
  })

  it('旧单行表头仍能将带括注的字段导回原来的数据列', async () => {
    const headers = getWorksheetLocalColumns(worksheet).map(c => c.columnName)
    input.workbook = { SheetNames: ['预算在职'], Sheets: {
      '预算在职': XLSX.utils.aoa_to_sheet([headers, headers.map((_, i) => i + 1)])
    } }
    const parsed = await readWorkbookRows('legacy.xlsx', worksheet)
    expect(parsed[0][oldKey]).toBe('48')
    expect(parsed[0]['基础绩效奖']).toBe('92')
  })

  const sample = 'D:/Studio/U盘/一体化_019124_事业在职在编人员信息情况表_20260911141758682_20260911_061800_6.xls'
  it.skipIf(!existsSync(sample))('用户真实 xls 全列匹配且可以读取人员行', async () => {
    input.workbook = XLSX.read(readFileSync(sample), { type: 'buffer' })
    const columns = alignBudgetHeaders(input.workbook.Sheets.data, worksheet, 6, getHeaderAliases(worksheet.name))
    expect(columns).toHaveLength(95)
    expect(new Set(columns).size).toBe(95)
    const rows = await readWorkbookRows(sample, worksheet)
    expect(rows.length).toBeGreaterThan(0)
    console.log(`真实预算样本：${columns.length} 列，${rows.length} 条人员行`)
  })
})
