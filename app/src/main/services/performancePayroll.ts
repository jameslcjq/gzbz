import { readExternalWorkbook } from './readExternalWorkbook'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { getDataOutputPath, getUniqueDataOutputPath } from '../config/paths'
import { all, getDatabase } from '../db/connection'
import { quoteIdentifier } from '../db/schema'
import { readUnitSettings } from './unitSettings'
import { listHistorySalaryRecords } from './historySalary'
import {
  getIdentityColumnName,
  getPersonnelStatusColumnName,
  normalizeIdentityValue,
  retiredPersonnelStatus,
  transferredPersonnelStatus
} from './personnelStatus'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { isEligiblePerformanceSalaryRecord } from '../../shared/performancePayrollEligibility'
import type {
  IntegratedHistorySalaryDataset,
  IntegratedHistorySalaryPeriod,
  IntegratedHistorySalaryPerson,
  PerformancePayrollGenerateInput,
  PerformancePayrollGenerateResult,
  PerformancePayrollHistoryGenerateInput,
  PerformancePayrollLocalGenerateInput
} from '../../shared/types'

type OutputRow = {
  sequence: number | ''
  name: string
  idCard: string
  jobSalary: number | ''
  salaryLevel: number | ''
  baseSubtotal: number | ''
  postAllowance: number
  livingAllowance: number
  ruralTeacherAllowance: ''
  monthlyStandardSubtotal: number
  months: number | ''
  annualAmount: number | ''
  remark: string
}

type PerformancePayrollOptions = {
  personnelStatusByIdCard?: ReadonlyMap<string, string>
}

type PersonnelStatusRow = {
  id_card: unknown
  personnel_status: unknown
}

const headers = [
  '序号',
  '姓名',
  '证件号码',
  '岗位工资',
  '薪级工资',
  '小计',
  '岗位津贴',
  '生活补贴',
  '农村学校教师补贴',
  '月标准小计',
  '计发月份',
  '全年金额',
  '备注'
]

export async function generatePerformancePayrollFromHistory(
  input: PerformancePayrollHistoryGenerateInput
): Promise<PerformancePayrollGenerateResult> {
  if (samePeriod(input.firstPeriod, input.secondPeriod)) {
    throw new Error('请选择两个不同月份')
  }

  const [localFirst, localSecond] = await Promise.all([
    loadLocalHistoryDataset(input.firstPeriod),
    loadLocalHistoryDataset(input.secondPeriod)
  ])
  const missingPeriods = [
    !localFirst ? periodLabel(input.firstPeriod) : '',
    !localSecond ? periodLabel(input.secondPeriod) : ''
  ].filter(Boolean)
  if (missingPeriods.length) {
    throw new Error(`本地历史工资信息表中没有 ${missingPeriods.join('、')} 数据，请先同步本地历史数据`)
  }
  const emptyEligiblePeriods = [
    localFirst && localFirst.people.length === 0 ? periodLabel(input.firstPeriod) : '',
    localSecond && localSecond.people.length === 0 ? periodLabel(input.secondPeriod) : ''
  ].filter(Boolean)
  if (emptyEligiblePeriods.length) {
    throw new Error(
      `${emptyEligiblePeriods.join('、')} 的历史工资信息表中没有工资类别为“事业”的人员，不能生成绩效工资`
    )
  }
  const unit = await readUnitSettings()
  const personnelStatusByIdCard = await loadPersonnelStatusByIdCard()
  return generatePerformancePayroll(
    { unitName: unit.unitFullName, first: localFirst!, second: localSecond! },
    { personnelStatusByIdCard }
  )
}

/** 绩效工资只读取已经同步的本地历史工资信息表。 */
async function loadLocalHistoryDataset(
  period: IntegratedHistorySalaryPeriod
): Promise<IntegratedHistorySalaryDataset | undefined> {
  const records = await listHistorySalaryRecords(period)
  if (!records.length) return undefined
  const eligibleRecords = records.filter((record) => isEligiblePerformanceSalaryRecord(record))
  const first = eligibleRecords[0] ?? records[0]
  return {
    ...period,
    agencyId: '',
    agencyName: first.unitName,
    agencyCode: first.unitCode,
    saltypeId: first.salaryTypeId,
    saltypeName: first.salaryCategory,
    salbatchId: first.batchId,
    salbatchName: first.batchName,
    people: eligibleRecords.map((record) => ({
      name: record.name,
      idCard: record.idCard,
      jobSalary: roundMoney(num(record.values['岗位工资'])),
      salaryLevel: roundMoney(num(record.values['薪级工资'])),
      postAllowance: roundMoney(num(record.values['岗位津贴'])),
      livingAllowance: roundMoney(num(record.values['生活补贴'])),
      departmentSequence: sequenceNumber(record.values['部门内序号'])
    })),
    sourceRecordCount: records.length,
    warnings: [
      `${periodLabel(period)} 已使用本地历史工资信息表：工资类别为“事业” ${eligibleRecords.length} 人，排除 ${records.length - eligibleRecords.length} 人`
    ]
  }
}

export async function generatePerformancePayrollFromLocal(
  input: PerformancePayrollLocalGenerateInput
): Promise<PerformancePayrollGenerateResult> {
  if (samePeriod(input.firstPeriod, input.secondPeriod)) {
    throw new Error('请选择两个不同月份')
  }
  const unit = await readUnitSettings()
  const first = (await readLocalHistoryWorkbook(input.firstWorkbookPath, input.firstPeriod))
  const second = (await readLocalHistoryWorkbook(input.secondWorkbookPath, input.secondPeriod))
  const personnelStatusByIdCard = await loadPersonnelStatusByIdCard()
  return generatePerformancePayroll(
    {
      unitName: unit.unitFullName,
      first,
      second
    },
    { personnelStatusByIdCard }
  )
}

export async function generatePerformancePayrollWithPersonnelStatus(
  input: PerformancePayrollGenerateInput
): Promise<PerformancePayrollGenerateResult> {
  const personnelStatusByIdCard = await loadPersonnelStatusByIdCard()
  return generatePerformancePayroll(input, { personnelStatusByIdCard })
}

export function generatePerformancePayroll(
  input: PerformancePayrollGenerateInput,
  options: PerformancePayrollOptions = {}
): PerformancePayrollGenerateResult {
  const warnings = [...input.first.warnings, ...input.second.warnings]
  const firstPeople = normalizeDataset(input.first, `${periodLabel(input.first)} 第一份`, warnings)
  const secondPeople = normalizeDataset(input.second, `${periodLabel(input.second)} 第二份`, warnings)
  const firstSourceRecordCount = input.first.sourceRecordCount ?? firstPeople.length
  const secondSourceRecordCount = input.second.sourceRecordCount ?? secondPeople.length
  const secondById = new Map(secondPeople.map((person) => [person.idCard, person]))

  const outputRows: OutputRow[] = []
  let matchedCount = 0
  let changedCount = 0
  let secondMissingCount = 0

  for (const first of firstPeople) {
    const second = secondById.get(first.idCard)
    if (!second) {
      secondMissingCount += 1
      outputRows.push(toOutputRow(
        first,
        '',
        secondMissingRemark(first.idCard, options.personnelStatusByIdCard)
      ))
      continue
    }

    matchedCount += 1
    if (roundMoney(first.jobSalary - second.jobSalary) !== 0) {
      changedCount += 1
      // 晋级/小档仍按前、后月各出一行，但两行序号统一取前月的部门内序号。
      outputRows.push(toOutputRow(first, '', '晋级/小档'))
      outputRows.push(toOutputRow({
        ...second,
        departmentSequence: first.departmentSequence
      }, '', '晋级/小档'))
    } else {
      outputRows.push(toOutputRow(first, 12, ''))
    }
    secondById.delete(first.idCard)
  }

  let firstMissingCount = 0
  for (const second of secondById.values()) {
    firstMissingCount += 1
    outputRows.push(toSpecialOutputRow(second, 4, '新进/调入'))
  }

  sortOutputRowsBySequence(outputRows)

  const unitName = sanitizeFileName(input.unitName || input.first.agencyName || input.second.agencyName || '结果表')
  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const filePath = getUniqueDataOutputPath(
    `${unitName}绩效工资_${periodLabel(input.first)}_${periodLabel(input.second)}_${stamp()}.xlsx`
  )

  writePerformanceWorkbook(filePath, outputRows)

  return {
    ok: true,
    filePath,
    rowCount: outputRows.length,
    matchedCount,
    changedCount,
    firstMissingCount,
    secondMissingCount,
    firstEligibleCount: firstPeople.length,
    secondEligibleCount: secondPeople.length,
    firstExcludedCount: Math.max(0, firstSourceRecordCount - firstPeople.length),
    secondExcludedCount: Math.max(0, secondSourceRecordCount - secondPeople.length),
    warnings
  }
}

async function loadPersonnelStatusByIdCard(): Promise<Map<string, string>> {
  const worksheet = getWorksheetByName('人事信息')
  const idColumn = getIdentityColumnName(worksheet)
  const statusColumn = getPersonnelStatusColumnName(worksheet)
  if (!idColumn || !statusColumn) {
    throw new Error('人事信息缺少身份证号码或人员状态字段，无法判断后月缺失人员的去向')
  }

  const database = await getDatabase()
  const rows = await all<PersonnelStatusRow>(
    database,
    `SELECT ${quoteIdentifier(idColumn)} AS id_card,
            ${quoteIdentifier(statusColumn)} AS personnel_status
     FROM ${tableNameOf(worksheet)}
     ORDER BY "id"`
  )
  const result = new Map<string, string>()
  for (const row of rows) {
    const idCard = normalizeIdentityValue(row.id_card)
    if (idCard) result.set(idCard, text(row.personnel_status))
  }
  return result
}

function secondMissingRemark(
  idCard: string,
  personnelStatusByIdCard: ReadonlyMap<string, string> | undefined
): string {
  const status = text(personnelStatusByIdCard?.get(normalizeIdCard(idCard)))
  if (status.includes(retiredPersonnelStatus)) return retiredPersonnelStatus
  if (status.includes(transferredPersonnelStatus)) return transferredPersonnelStatus
  return '缺失'
}

function sortOutputRowsBySequence(rows: OutputRow[]): void {
  rows.sort((left, right) => {
    if (typeof left.sequence === 'number' && typeof right.sequence === 'number') {
      return left.sequence - right.sequence
    }
    if (typeof left.sequence === 'number') return -1
    if (typeof right.sequence === 'number') return 1
    return 0
  })
}

async function readLocalHistoryWorkbook(
  filePath: string,
  period: IntegratedHistorySalaryPeriod
): Promise<IntegratedHistorySalaryDataset> {
  const workbook = (await readExternalWorkbook(filePath, { type: 'buffer', cellDates: false }))
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) throw new Error(`工资表没有工作表：${filePath}`)
  const rows = XLSX.utils.sheet_to_json<Array<string | number | null>>(workbook.Sheets[sheetName], {
    header: 1,
    defval: null,
    raw: false
  })
  const people = parseLocalSalaryRows(rows)
  return {
    ...period,
    agencyId: '',
    agencyName: '',
    saltypeId: '',
    saltypeName: '',
    salbatchId: '',
    salbatchName: '',
    people,
    sourceRecordCount: people.length,
    warnings: []
  }
}

function parseLocalSalaryRows(rows: Array<Array<string | number | null>>): IntegratedHistorySalaryPerson[] {
  const headerIndex = findLocalHeaderRow(rows)
  const people: IntegratedHistorySalaryPerson[] = []
  const startIndex = headerIndex >= 0 ? headerIndex + 1 : 1
  const indexes = headerIndex >= 0
    ? buildLocalHeaderIndexes(rows[headerIndex].map((cell) => text(cell)))
    : { name: 6, idCard: 7, jobSalary: 12, salaryLevel: 13, postAllowance: 14, livingAllowance: 15, sequence: -1 }

  for (let index = startIndex; index < rows.length; index += 1) {
    const row = rows[index]
    const idCard = normalizeIdCard(row[indexes.idCard])
    if (!idCard) continue
    people.push({
      name: text(row[indexes.name]),
      idCard,
      jobSalary: roundMoney(num(row[indexes.jobSalary])),
      salaryLevel: roundMoney(num(row[indexes.salaryLevel])),
      postAllowance: roundMoney(num(row[indexes.postAllowance])),
      livingAllowance: roundMoney(num(row[indexes.livingAllowance])),
      departmentSequence: indexes.sequence >= 0 ? sequenceNumber(row[indexes.sequence]) : undefined
    })
  }
  return people
}

function findLocalHeaderRow(rows: Array<Array<string | number | null>>): number {
  return rows.findIndex((row) => {
    const headers = row.map((cell) => normalizeFieldName(text(cell)))
    return headers.includes('姓名') &&
      headers.some((header) => ['证件号码', '身份证号', '身份证号码'].includes(header)) &&
      headers.includes('岗位工资')
  })
}

function buildLocalHeaderIndexes(headers: string[]): {
  name: number
  idCard: number
  jobSalary: number
  salaryLevel: number
  postAllowance: number
  livingAllowance: number
  sequence: number
} {
  return {
    name: findHeaderIndex(headers, ['姓名', '人员姓名', '职工姓名']),
    idCard: findHeaderIndex(headers, ['证件号码', '身份证号', '身份证号码', '身份证件号码']),
    jobSalary: findHeaderIndex(headers, ['岗位工资']),
    salaryLevel: findHeaderIndex(headers, ['薪级工资']),
    postAllowance: findHeaderIndex(headers, ['岗位津贴']),
    livingAllowance: findHeaderIndex(headers, ['生活补贴']),
    // 序号是可选列：老工资表没有这一列时留空，不能因此让整表读不进来。
    sequence: findOptionalHeaderIndex(headers, ['部门内序号', '序号'])
  }
}

function findOptionalHeaderIndex(headers: string[], labels: string[]): number {
  try {
    return findHeaderIndex(headers, labels)
  } catch {
    return -1
  }
}

/** 「部门内序号」原样带出，不做重新编号；空值或非数字一律留空。 */
function sequenceNumber(value: unknown): number | undefined {
  const parsed = Number(text(value))
  return Number.isFinite(parsed) && text(value) !== '' ? parsed : undefined
}

function findHeaderIndex(headers: string[], labels: string[]): number {
  const normalized = headers.map(normalizeFieldName)
  const wanted = labels.map(normalizeFieldName)
  const exact = normalized.findIndex((header) => wanted.includes(header))
  if (exact >= 0) return exact
  const fuzzy = normalized.findIndex((header) =>
    wanted.some((label) => header.includes(label) || label.includes(header))
  )
  if (fuzzy >= 0) return fuzzy
  throw new Error(`工资表缺少字段：${labels[0]}`)
}

function normalizeDataset(
  dataset: IntegratedHistorySalaryDataset,
  label: string,
  warnings: string[]
): IntegratedHistorySalaryPerson[] {
  const byId = new Map<string, IntegratedHistorySalaryPerson>()
  for (const person of dataset.people) {
    const idCard = normalizeIdCard(person.idCard)
    if (!idCard) continue
    if (byId.has(idCard)) {
      warnings.push(`${label}：${person.name || idCard} 证件号码重复，已保留最后一条`)
    }
    byId.set(idCard, {
      ...person,
      idCard,
      name: text(person.name),
      jobSalary: roundMoney(num(person.jobSalary)),
      salaryLevel: roundMoney(num(person.salaryLevel)),
      postAllowance: roundMoney(num(person.postAllowance)),
      livingAllowance: roundMoney(num(person.livingAllowance))
    })
  }
  return Array.from(byId.values())
}

function toOutputRow(
  person: IntegratedHistorySalaryPerson,
  months: number | '',
  remark: string
): OutputRow {
  const baseSubtotal = months === ''
    ? ''
    : Math.ceil(((person.jobSalary + person.salaryLevel) / 12) * months)
  const monthlyStandardSubtotal = roundMoney(person.postAllowance + person.livingAllowance)
  return {
    sequence: person.departmentSequence ?? '',
    name: person.name,
    idCard: person.idCard,
    jobSalary: person.jobSalary,
    salaryLevel: person.salaryLevel,
    baseSubtotal,
    postAllowance: person.postAllowance,
    livingAllowance: person.livingAllowance,
    ruralTeacherAllowance: '',
    monthlyStandardSubtotal,
    months,
    annualAmount: months === '' ? '' : roundMoney(monthlyStandardSubtotal * months),
    remark
  }
}

function toSpecialOutputRow(
  person: IntegratedHistorySalaryPerson,
  months: number,
  remark: string
): OutputRow {
  const monthlyStandardSubtotal = roundMoney(person.postAllowance + person.livingAllowance)
  return {
    sequence: person.departmentSequence ?? '',
    name: person.name,
    idCard: person.idCard,
    jobSalary: '',
    salaryLevel: '',
    baseSubtotal: '',
    postAllowance: person.postAllowance,
    livingAllowance: person.livingAllowance,
    ruralTeacherAllowance: '',
    monthlyStandardSubtotal,
    months,
    annualAmount: roundMoney(monthlyStandardSubtotal * months),
    remark
  }
}

function writePerformanceWorkbook(filePath: string, rows: OutputRow[]): void {
  const data = [
    headers,
    ...rows.map((row) => [
      row.sequence,
      row.name,
      row.idCard,
      row.jobSalary,
      row.salaryLevel,
      row.baseSubtotal,
      row.postAllowance,
      row.livingAllowance,
      row.ruralTeacherAllowance,
      row.monthlyStandardSubtotal,
      row.months,
      row.annualAmount,
      row.remark
    ])
  ]
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet(data)
  sheet['!cols'] = [8, 12, 24, 12, 12, 12, 12, 12, 20, 14, 10, 12, 16].map((wch) => ({ wch }))
  XLSX.utils.book_append_sheet(workbook, sheet, '绩效工资')
  writeFileSync(filePath, XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' }))
}

function periodLabel(period: { year: number; month: number }): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`
}

function samePeriod(
  first: IntegratedHistorySalaryPeriod,
  second: IntegratedHistorySalaryPeriod
): boolean {
  return first.year === second.year && first.month === second.month
}

function normalizeFieldName(value: string): string {
  return value.replace(/[\s()（）]/g, '').toLowerCase()
}

function sanitizeFileName(value: string): string {
  return text(value).replace(/[\\/:*?"<>|]/g, '_') || '结果表'
}

function stamp(): string {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/[T.]/g, '_')
    .slice(0, 17)
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function normalizeIdCard(value: unknown): string {
  return text(value).replace(/[\s,]/g, '').toUpperCase()
}

function num(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  const parsed = Number(text(value).replace(/,/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
