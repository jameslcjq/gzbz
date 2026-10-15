import type { HistorySalaryRecord } from './historySalary'

type PerformanceSalaryRecord = Pick<
  HistorySalaryRecord,
  'salaryCategory' | 'batchId' | 'values' | 'rawValues'
>

export function isPublicInstitutionSalaryCategory(value: unknown): boolean {
  return /^(?:\d+)?事业$/.test(text(value).replace(/\s+/g, ''))
}

export function isEligiblePerformanceSalaryRecord(
  record: PerformanceSalaryRecord
): boolean {
  return isPublicInstitutionSalaryCategory(historySalaryCategory(record)) && historySalaryBatch(record) === '001'
}

function historySalaryBatch(record: PerformanceSalaryRecord): string {
  for (const values of [record.values, record.rawValues]) {
    for (const key of ['工资批次编码', 'salbatch_id', 'salbatchid']) {
      const value = text(values[key])
      if (value) return value
    }
  }
  return text(record.batchId)
}

function historySalaryCategory(record: PerformanceSalaryRecord): string {
  for (const values of [record.values, record.rawValues]) {
    for (const key of ['工资类别名称', '工资类别', 'saltype_name', 'saltype_codename']) {
      const value = text(values[key])
      if (value) return value
    }
  }
  return text(record.salaryCategory)
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}
