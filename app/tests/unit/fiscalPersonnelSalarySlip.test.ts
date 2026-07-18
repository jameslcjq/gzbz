import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import {
  inspectFiscalPersonnelSalarySlip,
  readFiscalPersonnelSalarySlip
} from '../../src/main/services/fiscalPersonnelSalarySlip'

let tmpDir: string

beforeAll(() => {
  tmpDir = mkdtempSync(join(tmpdir(), 'fiscal-personnel-salary-slip-'))
})

afterAll(() => {
  rmSync(tmpDir, { recursive: true, force: true })
})

function writeWorkbook(fileName: string, rows: unknown[][]): string {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), '工资条')
  const filePath = join(tmpDir, fileName)
  XLSX.writeFile(workbook, filePath)
  return filePath
}

describe('财政供养人员工资条识别', () => {
  it('按内容识别工资条，并保留其他一和住房补贴金额', () => {
    const filePath = writeWorkbook('任意文件名.xlsx', [
      ['月份', '姓名', '证件号码', '岗位工资', '薪级工资', '岗位津贴', '生活补贴', '绩效', '住房补贴', '其他一', '实发合计', '应发工资'],
      [12, '王闯', '320000197001010001', 1000, 500, 100, 200, 300, 80, 1050, 3000, 3150],
      [11, '仲爱平', '320000197001010002', 1000, 500, 100, 200, 300, 0, 1550, 2100, 2100]
    ])

    expect(inspectFiscalPersonnelSalarySlip(filePath)).toMatchObject({
      isFiscalPersonnelSalarySlip: true,
      rowCount: 2,
      months: [11, 12]
    })
    expect(readFiscalPersonnelSalarySlip(filePath, 12)).toEqual([
      expect.objectContaining({
        name: '王闯',
        idCard: '320000197001010001',
        values: expect.objectContaining({ 绩效工资: 300, 住房补贴: 80, 其他一: 1050 })
      })
    ])
  })

  it('分段解析：退休段/其他段列结构不同（证件号码列位不同），按各段表头读取不错位', () => {
    // 在职段：证件号码在第5列，含岗位工资/薪级工资
    // 退休段：证件号码在第4列，只有住房补贴（提租补贴）
    // 其他段：证件号码在第4列，其他一=1050
    const filePath = writeWorkbook('三段工资条.xlsx', [
      ['019052沭阳县扎下中心小学12月工资条'],
      ['序号', '内设科室', '月份', '部门内序号', '姓名', '证件号码', '岗位工资', '薪级工资', '住房补贴', '其他一', '实发合计', '应发工资'],
      ['1', '会计室', 12, '1', '冯川', '320823197402240301', 4219, 3352, 2121, 0, 11371.68, 11371.68],
      [],
      ['序号', '内设科室', '月份', '姓名', '证件号码', '住房补贴', '补发工资', '其他一', '应发工资小计', '代扣工资', '实发合计'],
      ['197', '会计室', 12, '周林', '320823196602150031', 1813, 0, 0, 1813, 0, 1813],
      [],
      ['序号', '内设科室', '月份', '姓名', '证件号码', '住房补贴', '补发工资', '其他一', '应发工资小计', '代扣工资', '实发合计', '备注一'],
      ['202', '会计室', 12, '徐明霞', '320823193906040866', 0, 0, 1050, 1050, 0, 1050, '高龄护工费']
    ])

    const info = inspectFiscalPersonnelSalarySlip(filePath)
    expect(info.isFiscalPersonnelSalarySlip).toBe(true)
    expect(info.rowCount).toBe(3)

    const rows = readFiscalPersonnelSalarySlip(filePath, 12)
    expect(rows.map((row) => row.idCard)).toEqual([
      '320823197402240301',
      '320823196602150031',
      '320823193906040866'
    ])
    const retiree = rows.find((row) => row.name === '周林')
    expect(retiree?.values['住房补贴']).toBe(1813)
    expect(retiree?.values['岗位工资']).toBe(0)
    const other = rows.find((row) => row.name === '徐明霞')
    expect(other?.values['其他一']).toBe(1050)
  })

  it('一体化工资明细（含业务年度/工资类别名称）不认作工资条，保证三表直导不被劫持', () => {
    const filePath = writeWorkbook('一体化在职工资.xlsx', [
      [
        '单位编码', '单位名称', '工资类别名称', '业务年度', '月份', '姓名', '证件号码',
        '岗位工资', '薪级工资', '住房补贴', '其他一', '实发合计', '应发工资'
      ],
      ['019052', '沭阳县扎下中心小学', '事业单位在职人员', 2026, 6, '张三', '320000197001010004', 4219, 3352, 2121, 920, 11371.68, 11371.68]
    ])

    expect(inspectFiscalPersonnelSalarySlip(filePath).isFiscalPersonnelSalarySlip).toBe(false)
  })

  it('人员明细类工作簿不因文件名或单个字段被误识别为工资条', () => {
    const filePath = writeWorkbook('工资条.xlsx', [
      ['姓名', '证件号码', '待遇类别', '待遇标准', '费款所属期'],
      ['退休人员', '320000197001010003', '基本养老金', 2800, '2025-12']
    ])

    expect(inspectFiscalPersonnelSalarySlip(filePath).isFiscalPersonnelSalarySlip).toBe(false)
  })
})
