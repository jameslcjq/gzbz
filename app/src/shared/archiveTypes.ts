export type ArchiveRowKind = 'main' | 'continuation' | 'unknown'

export type ArchiveEventKind = 'qualification' | 'appointment' | 'salary_approval' | 'adjustment' | 'other'

export type ArchiveUnitInfo = {
  unitId: string
  unitKey: string
  schoolUid: string | null
}

export type ArchiveOverview = {
  unit: ArchiveUnitInfo
  stats: {
    batches: number
    pages: number
    files: number
    rows: number
    reviewedRows: number
    activeBindings: number
    people: number
    events: number
  }
}

export type ArchiveBatchSummary = {
  batchId: string
  pageCount: number
  minPageNo: number
  maxPageNo: number
  missingPageNos: number[]
  rowCount: number
  reviewedRowCount: number
  boundRowCount: number
}

export type ArchivePageSummary = {
  pageId: string
  batchId: string
  pageNo: number
  fileId: string
  sha256: string
  byteLength: number
  runCount: number
  rowCount: number
  reviewedRowCount: number
  boundRowCount: number
  unknownRowCount: number
}

export type ArchiveRowRevisionItem = {
  revision: number
  runId: string
  reviewedCells: string[]
  reviewer: string
  reviewedAt: string
}

export type ArchiveRowBindingItem = {
  bindingId: string
  revision: number
  personId: string
  archiveNo: string
  historicalName: string
  confirmedBy: string
  confirmedAt: string
  revokedAt: string | null
  reason: string | null
}

export type ArchiveRowDetail = {
  rowId: string
  runId: string
  kind: ArchiveRowKind
  rawCells: string[]
  latestRevision: ArchiveRowRevisionItem | null
  revisions: ArchiveRowRevisionItem[]
  activeBinding: ArchiveRowBindingItem | null
  bindingHistory: ArchiveRowBindingItem[]
}

export type ArchivePageDetail = {
  page: ArchivePageSummary
  runs: Array<{
    runId: string
    engine: string
    template: string
    rotation: number
  }>
  rows: ArchiveRowDetail[]
}

export type ArchiveBatchImportFileResult = {
  fileName: string
  pageNo: number
  pageId?: string
  fileId?: string
  sha256?: string
  deduplicated?: boolean
  status: 'imported' | 'skipped' | 'failed'
  message: string
}

export type ArchiveBatchImportResult = {
  batchId: string
  importedCount: number
  deduplicatedCount: number
  skippedCount: number
  failedCount: number
  missingPageNos: number[]
  items: ArchiveBatchImportFileResult[]
}

export type ArchivePersonSummary = {
  personId: string
  archiveNo: string
  personUid: string | null
  latestName: string
  latestPersonnelNo: string
  positionCount: number
  bindingCount: number
  eventCount: number
}

export type ArchivePositionItem = {
  positionId: string
  historicalName: string
  personnelNo: string
  firstMonth: number
  lastMonth: number | null
}

export type ArchiveEventItem = {
  eventId: string
  eventKind: ArchiveEventKind
  approvalDate: string | null
  benefitMonth: number | null
  payMonth: number | null
  backpayEndMonth: number | null
  amountCents: number | null
  rawAmountText: string
  basisRef: string
  bindingId: string | null
  recordedBy: string
  recordedAt: string
  revokedAt: string | null
  revokeReason: string | null
  hubEventUid: string | null
  hubEventVersion: number | null
  hubAckStatus: string | null
}

export type ArchivePersonTimeline = {
  person: ArchivePersonSummary
  positions: ArchivePositionItem[]
  bindings: Array<ArchiveRowBindingItem & { pageId: string; batchId: string; pageNo: number; rowId: string }>
  events: ArchiveEventItem[]
}

export type ArchiveOriginalPreview = {
  fileId: string
  sha256: string
  ext: 'jpg' | 'png'
  byteLength: number
  dataUrl: string
}

export type ArchiveCreatePersonInput = {
  archiveNo: string
  historicalName: string
  personnelNo: string
  firstMonth: number
  lastMonth?: number | null
  personUid?: string | null
}

export type ArchiveSaveRevisionInput = {
  pageId: string
  rowId: string
  runId: string
  reviewedCells: string[]
}

export type ArchiveConfirmBindingInput = {
  pageId: string
  rowId: string
  revision: number
  personId: string
}

export type ArchiveRevokeBindingInput = {
  bindingId: string
  reason: string
}

export type ArchiveRecordEventInput = {
  personId: string
  eventKind: ArchiveEventKind
  approvalDate?: string | null
  benefitMonth?: number | null
  payMonth?: number | null
  backpayEndMonth?: number | null
  amountCents?: number | null
  rawAmountText?: string
  basisRef?: string
  bindingId?: string | null
}

export type ArchiveAuditSummary = {
  checkedAt: string
  totalDbFiles: number
  verifiedCount: number
  missingCount: number
  corruptedCount: number
  orphanCount: number
  stagingLeftoverCount: number
  healthy: boolean
  details: {
    missing: Array<{ unitId: string; fileId: string; sha256: string; expectedBytes: number }>
    corrupted: Array<{ unitId: string; fileId: string; sha256: string; relativePath: string; reason: string }>
    orphans: Array<{ relativePath: string; byteLength: number; reason: string }>
    stagingLeftovers: string[]
  }
}

export type ArchiveOfflineExportResult = {
  cancelled?: boolean
  outputFilePath?: string
  totalRows?: number
  originalCount?: number
  orphanCount?: number
}

export type ArchiveOfflineRestoreResult = {
  cancelled?: boolean
  backupFilePath?: string
  restoredOriginals?: number
  deduplicatedOriginals?: number
  totalRows?: number
}
