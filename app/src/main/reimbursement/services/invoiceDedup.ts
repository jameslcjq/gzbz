// 发票去重核心逻辑。四层防线：
//   1. qr_raw 命中（税局权威字段，最强）
//   2. file_hash 命中（字节级相同）
//   3. invoice_no 命中（全国唯一）
//   1-3 为硬挡：阻止入库
//
//   4. seller_name + invoice_date + total_amount 命中（疑似重复，按金额分级）
//   4 为软挡：照常入库，把命中的对方 id 写进 dup_warning_id，UI 提醒人工核查
//
// 空字符串统一规范为 NULL，让 SQLite 的"多 NULL 视为不等"接管，
// 避免多张未识别票号的发票互相 UNIQUE 冲突。

import { getDb } from '../db/client'

export interface ExistingRef {
  id: number
  invoice_no: string | null
  seller_name: string | null
  file_path: string | null
}

export type HardDupLayer = 'qr_raw' | 'file_hash' | 'invoice_no'

export interface HardDupHit {
  layer: HardDupLayer
  existing: ExistingRef
}

// 任何"空"语义统一变 NULL：'' / undefined / 全空白 → null。
export function nullIfBlank(v: any): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s ? s : null
}

// 硬挡：按 qr_raw → file_hash → invoice_no 顺序查，命中即返回，不再继续。
// excludeId：编辑现有记录时不能拿自己做匹配。
export function findHardDuplicate(opts: {
  qrRaw?: string | null
  fileHash?: string | null
  invoiceNo?: string | null
  invoiceCode?: string | null
  excludeId?: number | null
}): HardDupHit | null {
  const db = getDb()
  const exclude = opts.excludeId ?? -1

  const qr = nullIfBlank(opts.qrRaw)
  if (qr) {
    const hit = db.prepare(
      'SELECT id, invoice_no, seller_name, file_path FROM invoice WHERE qr_raw = ? AND id != ? LIMIT 1'
    ).get(qr, exclude) as ExistingRef | undefined
    if (hit) return { layer: 'qr_raw', existing: hit }
  }

  const hash = nullIfBlank(opts.fileHash)
  if (hash) {
    const hit = db.prepare(
      'SELECT id, invoice_no, seller_name, file_path FROM invoice WHERE file_hash = ? AND id != ? LIMIT 1'
    ).get(hash, exclude) as ExistingRef | undefined
    if (hit) return { layer: 'file_hash', existing: hit }
  }

  const no = nullIfBlank(opts.invoiceNo)
  if (no) {
    // 兼容老纸质票：(code, no) 整体查重。code 缺失时 '' 也算一个值，参与组合。
    const code = nullIfBlank(opts.invoiceCode) ?? ''
    const hit = db.prepare(
      `SELECT id, invoice_no, seller_name, file_path FROM invoice
       WHERE invoice_no = ? AND COALESCE(invoice_code, '') = ? AND id != ? LIMIT 1`
    ).get(no, code, exclude) as ExistingRef | undefined
    if (hit) return { layer: 'invoice_no', existing: hit }
  }

  return null
}

// 软挡：销方+开票日期+价税合计 完全一致。
// 三项必须都有值才查（任何一项空都不算可靠信号）。
export function findSoftDuplicate(opts: {
  sellerName?: string | null
  invoiceDate?: string | null
  totalAmount?: number | null
  excludeId?: number | null
}): ExistingRef | null {
  const seller = nullIfBlank(opts.sellerName)
  const date = nullIfBlank(opts.invoiceDate)
  const amount = typeof opts.totalAmount === 'number' && Number.isFinite(opts.totalAmount)
    ? opts.totalAmount
    : null
  if (!seller || !date || amount === null) return null

  const exclude = opts.excludeId ?? -1
  return getDb().prepare(
    `SELECT id, invoice_no, seller_name, file_path FROM invoice
     WHERE seller_name = ? AND invoice_date = ? AND total_amount = ? AND id != ?
     ORDER BY id ASC LIMIT 1`
  ).get(seller, date, amount, exclude) as ExistingRef | null
}

// 入库前对要写库的对象做空值规范，避免 '' 干扰 NULL 语义和 UNIQUE 行为。
// invoice_code 故意保留 ''——它和 invoice_no 组成的 UNIQUE 复合键需要它有可比值。
export function normalizeBlanksForInsert(data: Record<string, any>): Record<string, any> {
  const out = { ...data }
  for (const key of ['invoice_no', 'qr_raw', 'file_hash'] as const) {
    if (key in out) out[key] = nullIfBlank(out[key])
  }
  return out
}
