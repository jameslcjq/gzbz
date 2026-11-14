import { getDb } from '../db/client'
import { getSetting } from './settingsService'

export type ImportStatus =
  | 'AUTO_LOCAL_VERIFIED'
  | 'PENDING_PAYEE'
  | 'PENDING_AMOUNT'
  | 'NEED_PLATFORM_VERIFY'
  | 'PLATFORM_VERIFIED'
  | 'MANUAL_REVIEW'

// OCR 已移除：金额来自 QR 或结构化解析(PDF/OFD)，其余靠人工或平台查验。
export type AmountSource = 'qr' | 'structured' | 'platform' | 'manual'
export type AmountKind = 'with_tax' | 'without_tax'
export type PayeeMatchStatus = 'exact' | 'fuzzy' | 'none' | 'unknown'
export type OcrLevel = 'L1' | 'L2' | 'L3'

export interface PayeeMatch {
  status: PayeeMatchStatus
  bankId?: number
  payeeName?: string
  payeeBank?: string
  payeeAccount?: string
}

export interface ClassificationResult {
  importStatus: ImportStatus
  ocrLevel: OcrLevel
  amountSource: AmountSource
  amountKind?: AmountKind
  payeeMatchStatus: PayeeMatchStatus
  needPlatformVerify: boolean
  notes: string[]
}

export function getThreshold(key: string, defaultValue: number): number {
  const raw = getSetting(`invoice_config.${key}`).trim()
  if (!raw) return defaultValue
  const val = Number(raw)
  // 阈值（金额/置信度）都应为非负，非法或负值回退默认，避免脏配置让判定逻辑失常。
  return Number.isFinite(val) && val >= 0 ? val : defaultValue
}

export function matchPayee(payeeName: string | undefined): PayeeMatch {
  if (!payeeName?.trim()) {
    return { status: 'unknown' }
  }

  const db = getDb()
  const name = payeeName.trim()

  const exact = db.prepare(
    "SELECT id, payee_name, payee_bank, payee_account FROM bank_account WHERE directory_state='active' AND directory_conflict=0 AND payee_name = ? LIMIT 1"
  ).get(name) as any
  if (exact) {
    return {
      status: 'exact',
      bankId: exact.id,
      payeeName: exact.payee_name,
      payeeBank: exact.payee_bank,
      payeeAccount: exact.payee_account,
    }
  }

  const normalized = normalizeName(name)
  const all = db.prepare("SELECT id, payee_name, payee_bank, payee_account FROM bank_account WHERE directory_state='active' AND directory_conflict=0").all() as any[]
  for (const row of all) {
    if (normalizeName(row.payee_name) === normalized) {
      return {
        status: 'fuzzy',
        bankId: row.id,
        payeeName: row.payee_name,
        payeeBank: row.payee_bank,
        payeeAccount: row.payee_account,
      }
    }
  }

  return { status: 'none', payeeName: name }
}

function normalizeName(name: string): string {
  return name
    .replace(/\s+/g, '')
    .replace(/[（(）)]/g, '')
    .replace(/[　]/g, '')
    .replace(/[Ａ-Ｚａ-ｚ]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - (ch >= 'ａ' ? 0xff41 - 0x61 : 0xff21 - 0x41))
    )
    .replace(/[０-９]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30)
    )
}

export interface ClassifyInput {
  qrSuccess: boolean
  qrAmount?: number
  qrInvoiceNo?: string
  payeeName?: string
  invoiceNo?: string
  totalAmount?: number
  isDuplicate: boolean
}

// 无 OCR 后的分类：仅依赖 QR（及结构化字段）。结构化（PDF/OFD）票据在 processInvoiceFile
// 里已先行直接入库，这里只处理图片/字段不全的兜底情况。
export function classifyInvoice(input: ClassifyInput): ClassificationResult {
  const largeThreshold = getThreshold('large_amount_threshold', 5000)

  if (input.isDuplicate) {
    return {
      importStatus: 'MANUAL_REVIEW',
      ocrLevel: 'L1',
      amountSource: 'manual',
      payeeMatchStatus: 'unknown',
      needPlatformVerify: false,
      notes: ['疑似重复发票'],
    }
  }

  const payee = matchPayee(input.payeeName)
  const payeeOk = payee.status === 'exact' || payee.status === 'fuzzy'

  const hasQrAmount = input.qrAmount != null && input.qrAmount > 0
  const effectiveAmount = hasQrAmount ? input.qrAmount! : (input.totalAmount ?? 0)
  const amountAvailable = effectiveAmount > 0
  const amountSource: AmountSource = hasQrAmount ? 'qr' : 'manual'

  // 照片二维码识别已移除（2026-09-22），qrSuccess 对新票恒为 false——
  // 再提示「QR码未识别」就是给每张票都加一句废话，删掉。
  const notes: string[] = []
  if (!input.invoiceNo) notes.push('发票号码未识别')

  // 收款人匹配 + 金额可用 → 自动入库
  if (payeeOk && amountAvailable) {
    if (!hasQrAmount) notes.push('金额未经QR校验，入库后请复核')
    return {
      importStatus: 'AUTO_LOCAL_VERIFIED',
      ocrLevel: 'L1',
      amountSource,
      payeeMatchStatus: payee.status,
      needPlatformVerify: false,
      notes,
    }
  }

  // 收款人匹配 + 无金额 → 待补录金额
  if (payeeOk && !amountAvailable) {
    notes.push('未识别到金额，请人工补录')
    return {
      importStatus: 'PENDING_AMOUNT',
      ocrLevel: 'L1',
      amountSource: 'manual',
      payeeMatchStatus: payee.status,
      needPlatformVerify: false,
      notes,
    }
  }

  // 收款人已识别但未匹配账号库 → 入库后待确认收款人
  // 金额闸（审查 F1）：PENDING_PAYEE 属自动入库白名单，必须有正金额；缺金额转人工补录，绝不自动入库。
  if (!payeeOk && input.payeeName?.trim()) {
    if (!amountAvailable) {
      notes.push('收款人未匹配且未识别到金额，需人工补录')
      return {
        importStatus: 'MANUAL_REVIEW',
        ocrLevel: 'L1',
        amountSource: 'manual',
        payeeMatchStatus: payee.status,
        needPlatformVerify: false,
        notes,
      }
    }
    notes.push('收款人未匹配银行账号库，入库后待确认收款人')
    return {
      importStatus: 'PENDING_PAYEE',
      ocrLevel: 'L1',
      amountSource,
      payeeMatchStatus: payee.status,
      needPlatformVerify: false,
      notes,
    }
  }

  // 销售方完全未识别（典型图片件）+ 大额 → 建议平台查验
  if (amountAvailable && effectiveAmount > largeThreshold) {
    notes.push(`大额(>${largeThreshold})且未识别销售方，建议平台查验`)
    return {
      importStatus: 'NEED_PLATFORM_VERIFY',
      ocrLevel: 'L1',
      amountSource,
      payeeMatchStatus: payee.status,
      needPlatformVerify: true,
      notes,
    }
  }

  // 其余 → 人工补录（图片缺销方/缺字段）
  notes.push('销售方未识别，需人工补录')
  return {
    importStatus: 'MANUAL_REVIEW',
    ocrLevel: 'L1',
    amountSource,
    payeeMatchStatus: payee.status,
    needPlatformVerify: false,
    notes,
  }
}
