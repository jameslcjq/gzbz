export interface SyncColumnDescriptor {
  name: string
  type: string
  notnull: number
  dflt_value: unknown
  pk: number
}

export interface SyncColumnTablePolicy {
  tableName: string
  hasFilePathColumns: boolean
}

const INTERNAL_COLUMNS = new Set([
  'sync_uid',
  'md_status',
  'md_status_changed_at',
  'md_status_reason',
  'md_updated_at'
])

const LOCAL_ONLY_COLUMNS_BY_TABLE: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'monthly_payroll_runs',
    new Set([
      'archive_manifest',
      'exchange_package_id',
      'exchange_package_status',
      'exchange_receipt_id',
      'exchange_receipt_at',
      'quota_match_local_summary'
    ])
  ],
  ['mobile_invoice_captures', new Set(['local_invoice_id', 'sync_state', 'imported_at', 'updated_at'])],
  ['reimbursement_batch', new Set(['import_status', 'updated_at'])]
])

export function isSynchronizedBusinessColumn(
  column: SyncColumnDescriptor,
  registration: SyncColumnTablePolicy
): boolean {
  if (INTERNAL_COLUMNS.has(column.name)) return false
  if (column.name === 'id' && column.pk > 0 && /INT/i.test(column.type)) return false
  if (LOCAL_ONLY_COLUMNS_BY_TABLE.get(registration.tableName)?.has(column.name)) return false
  if (
    registration.hasFilePathColumns &&
    (
      /(^|_)(file_?)?path($|_)/i.test(column.name) ||
      /(^|_)archive_dir$/i.test(column.name)
    )
  ) {
    return false
  }
  return true
}
