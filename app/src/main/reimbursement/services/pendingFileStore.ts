// 已处理未入库文件的持久化存储（独立模块，避免拉入 electron 静态 import）
import { getDb } from '../db/client'
import { OCR_ENGINE_VERSION, RULE_VERSION } from './invoiceRecognitionVersions'

export function savePendingFile(record: {
  filePath: string
  fileName: string
  fileSize?: number
  fileHash?: string
  ocrEngineVersion?: string
  ruleVersion?: string
  parseType?: string
  parseReason?: string
  parseDetail?: string
  parsedData?: any
  mismatchFields?: string[]
}) {
  try {
    const db = getDb()
    const ocrRaw = getOcrRawText(record.parsedData)
    const versions = getRecordVersions(record, ocrRaw)
    db.prepare(`INSERT OR REPLACE INTO pending_files
      (file_path, file_name, file_size, file_hash, ocr_engine_version, rule_version, parse_type, parse_reason, parse_detail, parsed_data, mismatch_fields, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))`).run(
      record.filePath, record.fileName, record.fileSize || 0, record.fileHash || '',
      versions.ocrEngineVersion, versions.ruleVersion,
      record.parseType || 'warning', record.parseReason || '',
      record.parseDetail || '', record.parsedData ? JSON.stringify(record.parsedData) : '',
      record.mismatchFields ? JSON.stringify(record.mismatchFields) : '',
    )
    if (record.fileHash && record.parsedData) {
      saveOcrResultCache(record)
    }
  } catch (e) {
    console.error('[pendingFiles] 保存失败:', e)
  }
}

export function saveOcrResultCache(record: {
  fileHash?: string
  fileName?: string
  fileSize?: number
  ocrEngineVersion?: string
  ruleVersion?: string
  parseType?: string
  parseReason?: string
  parseDetail?: string
  parsedData?: any
  mismatchFields?: string[]
}) {
  if (!record.fileHash) return
  const db = getDb()
  const ocrRaw = getOcrRawText(record.parsedData)
  const versions = getRecordVersions(record, ocrRaw)
  db.prepare(`INSERT INTO ocr_result_cache
    (file_hash, file_name, file_size, ocr_engine_version, rule_version, parse_type, parse_reason, parse_detail, parsed_data, mismatch_fields, ocr_raw, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))
    ON CONFLICT(file_hash) DO UPDATE SET
      file_name = excluded.file_name,
      file_size = excluded.file_size,
      ocr_engine_version = excluded.ocr_engine_version,
      rule_version = excluded.rule_version,
      parse_type = excluded.parse_type,
      parse_reason = excluded.parse_reason,
      parse_detail = excluded.parse_detail,
      parsed_data = excluded.parsed_data,
      mismatch_fields = excluded.mismatch_fields,
      ocr_raw = excluded.ocr_raw,
      updated_at = datetime('now','localtime')`).run(
    record.fileHash,
    record.fileName || '',
    record.fileSize || 0,
    versions.ocrEngineVersion,
    versions.ruleVersion,
    record.parseType || 'warning',
    record.parseReason || '',
    record.parseDetail || '',
    JSON.stringify(record.parsedData),
    record.mismatchFields ? JSON.stringify(record.mismatchFields) : '',
    ocrRaw,
  )
}

export function findOcrResultCache(fileHash: string): any | null {
  if (!fileHash) return null
  try {
    const row = getDb().prepare('SELECT * FROM ocr_result_cache WHERE file_hash = ?').get(fileHash) as any
    if (!row) return null
    return {
      fileHash: row.file_hash,
      name: row.file_name,
      size: row.file_size,
      ocrEngineVersion: row.ocr_engine_version,
      ruleVersion: row.rule_version,
      parse_type: row.parse_type,
      parse_reason: row.parse_reason,
      parse_detail: row.parse_detail,
      parsedData: safeJson(row.parsed_data),
      mismatch_fields: safeJson(row.mismatch_fields),
      ocr_raw: row.ocr_raw,
    }
  } catch { return null }
}

export function findInvoiceOcrResultCache(fileHash: string): any | null {
  if (!fileHash) return null
  try {
    const row = getDb().prepare(`
      SELECT *
      FROM invoice
      WHERE file_hash = ?
      ORDER BY id DESC
      LIMIT 1
    `).get(fileHash) as any
    if (!row) return null
    return {
      fileHash: row.file_hash,
      name: row.file_path || row.invoice_no || '',
      size: 0,
      ocrEngineVersion: '',
      ruleVersion: '',
      parse_type: 'warning',
      parse_reason: `命中已入库发票缓存（记录 #${row.id}）`,
      parse_detail: '',
      parsedData: { ...row },
      mismatch_fields: safeJson(row.mismatch_fields),
      ocr_raw: row.ocr_raw,
      existing: {
        id: row.id,
        invoice_no: row.invoice_no,
        seller_name: row.seller_name,
      },
    }
  } catch { return null }
}

export function loadPendingFiles(): any[] {
  try {
    const db = getDb()
    const rows = db.prepare('SELECT * FROM pending_files ORDER BY updated_at DESC').all() as any[]
    return rows.map((r: any) => ({
      path: r.file_path, name: r.file_name, size: r.file_size, file_hash: r.file_hash,
      ocr_engine_version: r.ocr_engine_version, rule_version: r.rule_version,
      parse_type: r.parse_type, parse_reason: r.parse_reason,
      parse_detail: r.parse_detail,
      parsedData: safeJson(r.parsed_data),
      mismatch_fields: safeJson(r.mismatch_fields),
    }))
  } catch { return [] }
}

export function removePendingFileRecord(filePath: string) {
  try { getDb().prepare('DELETE FROM pending_files WHERE file_path = ?').run(filePath) } catch {}
}

export function isPendingFileProcessed(filePath: string): boolean {
  try {
    return Boolean(getDb().prepare('SELECT 1 FROM pending_files WHERE file_path = ?').get(filePath))
  } catch { return false }
}

function safeJson(s: any): any {
  if (!s) return null
  try { return JSON.parse(s) } catch { return null }
}

function getOcrRawText(parsedData: any): string {
  const raw = parsedData?.ocr_raw
  if (!raw) return ''
  return typeof raw === 'string' ? raw : JSON.stringify(raw)
}

function getRecordVersions(
  record: { ocrEngineVersion?: string; ruleVersion?: string },
  ocrRawText: string,
): { ocrEngineVersion: string; ruleVersion: string } {
  const raw = safeJson(ocrRawText)
  return {
    ocrEngineVersion: record.ocrEngineVersion || raw?.versions?.ocrEngineVersion || OCR_ENGINE_VERSION,
    ruleVersion: record.ruleVersion || raw?.versions?.ruleVersion || RULE_VERSION,
  }
}
