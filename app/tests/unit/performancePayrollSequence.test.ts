import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as XLSX from 'xlsx'
import { afterEach, describe, expect, it, vi } from 'vitest'

const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-seq-'))

vi.mock('../../src/main/config/paths', () => ({
  getDataOutputPath: () => outputDir,
  getUniqueDataOutputPath: (fileName: string) => {
    const parsed = path.parse(fileName)
    let candidate = path.join(outputDir, fileName)
    let index = 2
    while (fs.existsSync(candidate)) {
      candidate = path.join(outputDir, `${parsed.name}(${index})${parsed.ext}`)
      index += 1
    }
    return candidate
  }
}))

const { generatePerformancePayroll } = await import('../../src/main/services/performancePayroll')

type Person = {
  name: string
  idCard: string
  jobSalary: number
  salaryLevel: number
  postAllowance: number
  livingAllowance: number
  departmentSequence?: number
}

function dataset(year: number, month: number, people: Person[]) {
  return {
    year,
    month,
    agencyId: '',
    agencyName: '测试单位',
    agencyCode: '',
    saltypeId: '',
    saltypeName: '事业',
    salbatchId: '',
    salbatchName: '',
    people,
    sourceRecordCount: people.length,
    warnings: []
  } as never
}

function readSheet(filePath: string): Array<Array<string | number>> {
  const workbook = XLSX.read(fs.readFileSync(filePath), { type: 'buffer' })
  return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
    header: 1,
    defval: ''
  })
}

afterEach(() => {
  vi.useRealTimers()
  for (const file of fs.readdirSync(outputDir)) fs.rmSync(path.join(outputDir, file), { force: true })
})

describe('绩效工资表序号列', () => {
  it('同一时刻重复生成不会覆盖上一份文件', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-16T12:00:00.000Z'))
    const first = dataset(2026, 1, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 1 }
    ])
    const second = dataset(2026, 7, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 1 }
    ])

    const original = generatePerformancePayroll({ unitName: '测试单位', first, second })
    const repeated = generatePerformancePayroll({ unitName: '测试单位', first, second })

    expect(repeated.filePath).not.toBe(original.filePath)
    expect(path.basename(repeated.filePath)).toMatch(/\(2\)\.xlsx$/)
    expect(fs.existsSync(original.filePath)).toBe(true)
    expect(fs.existsSync(repeated.filePath)).toBe(true)
  })

  it('序号取历史工资信息表的部门内序号，不重新编号', () => {
    const first = dataset(2026, 1, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 7 },
      { name: '乙', idCard: '320000199001010022', jobSalary: 2100, salaryLevel: 1100, postAllowance: 300, livingAllowance: 200, departmentSequence: 12 }
    ])
    const second = dataset(2026, 7, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 7 },
      { name: '乙', idCard: '320000199001010022', jobSalary: 2100, salaryLevel: 1100, postAllowance: 300, livingAllowance: 200, departmentSequence: 12 }
    ])

    const result = generatePerformancePayroll({ unitName: '测试单位', first, second })
    const sheet = readSheet(result.filePath)

    expect(sheet[0][0]).toBe('序号')
    expect(sheet[0][1]).toBe('姓名')
    // 不是 1、2 的重新编号，而是原样带出的 7、12
    expect(sheet.slice(1).map((row) => [row[0], row[1]])).toEqual([
      [7, '甲'],
      [12, '乙']
    ])
  })

  it('新进人员按其所在月份的序号输出，缺序号时留空', () => {
    const first = dataset(2026, 1, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 3 }
    ])
    const second = dataset(2026, 7, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 3 },
      { name: '丙', idCard: '320000199001010033', jobSalary: 2200, salaryLevel: 1200, postAllowance: 300, livingAllowance: 200, departmentSequence: 21 },
      { name: '丁', idCard: '320000199001010044', jobSalary: 2300, salaryLevel: 1300, postAllowance: 300, livingAllowance: 200 }
    ])

    const result = generatePerformancePayroll({ unitName: '测试单位', first, second })
    const rows = readSheet(result.filePath).slice(1)

    expect(rows.map((row) => [row[0], row[1], row[row.length - 1]])).toEqual([
      [3, '甲', ''],
      [21, '丙', '新进/调入'],
      ['', '丁', '新进/调入']
    ])
  })

  it('晋级/小档人员仍出两行，但两行都使用前月序号', () => {
    const first = dataset(2026, 1, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 5 }
    ])
    const second = dataset(2026, 7, [
      { name: '甲', idCard: '320000199001010011', jobSalary: 2400, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 6 }
    ])

    const result = generatePerformancePayroll({ unitName: '测试单位', first, second })
    const rows = readSheet(result.filePath).slice(1)

    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row[0])).toEqual([5, 5])
    expect(rows.map((row) => row[3])).toEqual([2000, 2400])
    expect(rows.map((row) => row[row.length - 1])).toEqual(['晋级/小档', '晋级/小档'])
  })

  it('后月缺失时按身份证查询人事状态，分别标注退休、调出和缺失', () => {
    const first = dataset(2026, 1, [
      { name: '退休人员', idCard: '320000199001010011', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 1 },
      { name: '调出人员', idCard: '320000199001010022', jobSalary: 2100, salaryLevel: 1100, postAllowance: 300, livingAllowance: 200, departmentSequence: 2 },
      { name: '未查到人员', idCard: '320000199001010033', jobSalary: 2200, salaryLevel: 1200, postAllowance: 300, livingAllowance: 200, departmentSequence: 3 }
    ])
    const second = dataset(2026, 7, [])
    const personnelStatusByIdCard = new Map([
      ['320000199001010011', '退休'],
      ['320000199001010022', '调出']
    ])

    const result = generatePerformancePayroll(
      { unitName: '测试单位', first, second },
      { personnelStatusByIdCard }
    )
    const rows = readSheet(result.filePath).slice(1)

    expect(rows.map((row) => [row[1], row[row.length - 1]])).toEqual([
      ['退休人员', '退休'],
      ['调出人员', '调出'],
      ['未查到人员', '缺失']
    ])
  })

  it('生成结果按序号从小到大排序，空序号排在最后', () => {
    const first = dataset(2026, 1, [
      { name: '十二号', idCard: '320000199001010012', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 12 },
      { name: '无序号', idCard: '320000199001010099', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200 },
      { name: '二号', idCard: '320000199001010002', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 2 }
    ])
    const second = dataset(2026, 7, [
      { name: '十二号', idCard: '320000199001010012', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 12 },
      { name: '无序号', idCard: '320000199001010099', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200 },
      { name: '二号', idCard: '320000199001010002', jobSalary: 2000, salaryLevel: 1000, postAllowance: 300, livingAllowance: 200, departmentSequence: 2 }
    ])

    const result = generatePerformancePayroll({ unitName: '测试单位', first, second })
    const rows = readSheet(result.filePath).slice(1)

    expect(rows.map((row) => [row[0], row[1]])).toEqual([
      [2, '二号'],
      [12, '十二号'],
      ['', '无序号']
    ])
  })
})
