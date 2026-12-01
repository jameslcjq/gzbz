// 发票去重核心逻辑。四层防线：
//   1. qr_raw 命中（税局权威字段，最强）
//   2. file_hash 命中（字节级相同）
//   3. invoice_no 命中（全国唯一）
//   1-3 为硬挡：阻止入库
//
//   4. payee_name + invoice_date + pay_amount 命中（疑似重复，按金额分级）
//   4 为软挡：照常入库，把命中的对方 id 写进 dup_warning_id，UI 提醒人工核查
//
// 空字符串统一规范为 NULL，让 SQLite 的"多 NULL 视为不等"接管，
// 避免多张未识别票号的发票互相 UNIQUE 冲突。
//
// ── 第 4 层的 key 为什么是这三项（2026-09-19 从 销方+开票日期+价税合计 改过来）──
//
// 原来那组三要素是**票面字段**，只有扫码/OCR 进来的票才有。生产库 142 张里
// 手工录入和工作簿导入的 118 张，价税合计一张都没有值 —— findSoftDuplicate
// 第一行就 return null，这道防线对 83% 的发票从来没有触发过（dup_warning_id 全库 0 条）。
// 现在换成手工票也有的字段：
//
//   收款人  payee_name  —— 142/142 有值，且全部命中银行账号库（受控值，可直接等值比）
//   金额    pay_amount  —— 142/142 有值；分批报账不改这一列（分期记在
//                          reimbursement_entries 里，仍是同一行），所以它是稳定的
//   发票日期 invoice_date —— **鉴别力主要靠它**
//
// 为什么非要日期不可：没有日期时 key 退化成 收款人+金额，误报会**随历史库线性增长**
// —— 每月同额的物业费、房租，一年后一张新票要撞上十几条。而 invoice_date 带年份，
// 2026-09-15 和 2027-09-15 是两个值，所以加上它之后误报率与库的大小无关：
// 要误报，必须同一个供应商在**同一个日历日**开出两张**同额**的真实票。
//
// 记账科目**故意不参与**：同一张发票计办公费还是维修费都成立，是人选的。
// 把它放进 key 会造成漏报 —— 同一张票录两遍时若两次选了不同科目就不提醒了，
// 而那恰恰是最该抓的情形。不要"顺手"加回去。
//
// 比对范围是全表、全状态、不设时间窗：已报销的票是"已经付过钱的清单"，
// 正是要比的基准；抽屉里翻出一张两年前的票再录一次，也必须抓到。

import { getDb } from '../db/client'

export interface ExistingRef {
  id: number
  invoice_no: string | null
  seller_name: string | null
  file_path: string | null
  /** 以下几项只有软挡查询会带出来，供界面说明"撞上的是哪一张、报没报过"。 */
  payee_name?: string | null
  status?: string | null
  batch_no?: string | null
  reimbursement_date?: string | null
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

/** 第 4 层软挡要比的三项；任何一项缺失都不算可靠信号，直接不查。 */
export const SOFT_DUP_KEY_COLUMNS = ['payee_name', 'invoice_date', 'pay_amount'] as const

const SOFT_DUP_SELECT =
  'id, invoice_no, seller_name, file_path, payee_name, status, batch_no, reimbursement_date'

// 金额用「分」的容差比较，而不是浮点等值：库里 142 张有 22 张带小数，
// 直接 `pay_amount = ?` 在算出来的金额上会漏。±0.005 是半分钱。
// 写成 BETWEEN 而非 ROUND(x*100)=? 是为了让 (payee_name, invoice_date, pay_amount)
// 这个索引还能用上 —— 前两项等值定位，第三项在组内做范围收窄。
const AMOUNT_EPSILON = 0.005

function softDupAmount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * 软挡：收款人 + 开票日期 + 金额 完全一致。
 * 三项必须都有值才查；返回命中的**最早**一条（同 key 多条时由界面按 key 再查全）。
 */
export function findSoftDuplicate(opts: {
  payeeName?: string | null
  invoiceDate?: string | null
  payAmount?: number | null
  excludeId?: number | null
}): ExistingRef | null {
  const payee = nullIfBlank(opts.payeeName)
  const date = nullIfBlank(opts.invoiceDate)
  const amount = softDupAmount(opts.payAmount)
  if (!payee || !date || amount === null) return null

  const exclude = opts.excludeId ?? -1
  return getDb().prepare(
    `SELECT ${SOFT_DUP_SELECT} FROM invoice
     WHERE payee_name = ? AND invoice_date = ?
       AND pay_amount BETWEEN ? AND ?
       AND id != ?
     ORDER BY id ASC LIMIT 1`
  // .get() 无命中返回 undefined；签名说的是 null，这里补齐，别让调用方两种空值都要防。
  ).get(payee, date, amount - AMOUNT_EPSILON, amount + AMOUNT_EPSILON, exclude) as ExistingRef | undefined ?? null
}

/**
 * 同一个 key 上的**全部**命中，供界面展开"还撞上了哪几张"。
 *
 * dup_warning_id 只存得下一个 id，库大了之后一张新票撞上历史里好几张是常态
 * （快购达 900 元在现有库里就有 3 张）。标记保持单值不动表结构，
 * 展示时用这个函数按 key 实时查全。
 */
export function listSoftDuplicates(opts: {
  payeeName?: string | null
  invoiceDate?: string | null
  payAmount?: number | null
  excludeId?: number | null
}): ExistingRef[] {
  const payee = nullIfBlank(opts.payeeName)
  const date = nullIfBlank(opts.invoiceDate)
  const amount = softDupAmount(opts.payAmount)
  if (!payee || !date || amount === null) return []

  const exclude = opts.excludeId ?? -1
  return getDb().prepare(
    `SELECT ${SOFT_DUP_SELECT} FROM invoice
     WHERE payee_name = ? AND invoice_date = ?
       AND pay_amount BETWEEN ? AND ?
       AND id != ?
     ORDER BY id ASC`
  ).all(payee, date, amount - AMOUNT_EPSILON, amount + AMOUNT_EPSILON, exclude) as ExistingRef[]
}

// 入库前对要写库的对象做空值规范，避免 '' 干扰 NULL 语义和 UNIQUE 行为。
// invoice_code 故意保留 ''——它和 invoice_no 组成的 UNIQUE 复合键需要它有可比值。
export function normalizeBlanksForInsert(data: Record<string, any>): Record<string, any> {
  const out = { ...data }
  for (const key of ['invoice_no', 'qr_raw', 'file_hash'] as const) {
    if (key in out) out[key] = nullIfBlank(out[key])
  }
  out.invoice_code = nullIfBlank(out.invoice_code) ?? ''
  return out
}
