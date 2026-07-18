export type HistorySalaryPeriod = {
  year: number
  month: number
}

export type HistorySalaryPeriodSummary = HistorySalaryPeriod & {
  rowCount: number
  validRowCount: number
  rawComplete: boolean
  salaryCategories: string[]
  syncedAt: string
}

export type HistorySalaryFieldColumn = {
  code: string
  name: string
  order: number
  raw: Record<string, unknown>
}

export type HistorySalaryFieldConfig = {
  salaryTypeId: string
  salaryCategory: string
  columns: HistorySalaryFieldColumn[]
}

export type HistorySalaryRecord = HistorySalaryPeriod & {
  id: number
  salaryTypeId: string
  salaryCategory: string
  batchId: string
  batchName: string
  unitCode: string
  unitName: string
  name: string
  idCard: string
  values: Record<string, unknown>
  rawValues: Record<string, unknown>
  fieldColumns: HistorySalaryFieldColumn[]
  rawComplete: boolean
}

export type HistorySalaryRecordQuery = {
  year?: number
  month?: number
  salaryCategory?: string
  keyword?: string
  page?: number
  pageSize?: number
}

export type HistorySalaryRecordPage = {
  records: HistorySalaryRecord[]
  total: number
  page: number
  pageSize: number
  fieldColumns: HistorySalaryFieldColumn[]
}

export type HistorySalarySyncResult = {
  availablePeriods: number
  existingPeriods: number
  syncedPeriods: HistorySalaryPeriod[]
  syncedRows: number
  invalidRows: number
  warnings: string[]
}
