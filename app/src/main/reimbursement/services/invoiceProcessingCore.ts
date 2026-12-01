import path from 'path'
import fs from 'node:fs'
import { findHardDuplicate, findSoftDuplicate, normalizeBlanksForInsert } from './invoiceDedup'
import { archiveAndRename, quarantineFile, removeFromWatchDir } from './invoiceFileUtils'
import { repos } from '../repositories'
import { getDb } from '../db/client'
import {
  findInvoiceOcrResultCache,
  findOcrResultCache,
  removePendingFileRecord,
  saveOcrResultCache,
  savePendingFile,
} from './pendingFileStore'
import { classifyInvoice, matchPayee, type ImportStatus } from './invoiceClassifier'
import { OCR_ENGINE_VERSION, RULE_VERSION } from './invoiceRecognitionVersions'
import type { ItemResult } from './invoiceProcessor'
import {
  applyParsedInvoiceDefaults,
  mapParserFieldsToInvoice as sharedMapParserFieldsToInvoice,
} from '../../../shared/invoiceRules'
import {
  buildOcrRaw,
  calculateInvoiceFileHash,
  parseInvoiceFileInWorker,
  type InvoiceParseBundle,
  type RecognitionStep,
} from './invoiceParsingWorkerCore'
import { isSameCachedInvoiceFile } from './invoiceCacheIdentity'

// ── 识别缓存：同一文件（路径+大小+修改时间）已识别过就直接返回 ──

const AUTO_SAVE_IMPORT_STATUSES: ImportStatus[] = ['AUTO_LOCAL_VERIFIED', 'PENDING_PAYEE']

// 金额闸（审查 F1）：自动入库不仅看状态白名单，还必须有正金额；缺金额一律转人工，避免错账。
function isAmountPresent(invoiceData: any): boolean {
  return Number(invoiceData?.total_amount) > 0
}
function shouldAutoSave(importStatus: any, invoiceData: any): boolean {
  return AUTO_SAVE_IMPORT_STATUSES.includes(importStatus) && isAmountPresent(invoiceData)
}

async function lookupOcrCache(filePath: string, currentFileHash: string | null): Promise<ItemResult | null> {
  try {
    const db = getDb()
    const row = db.prepare(
      'SELECT parsed_data, parse_type, parse_reason, mismatch_fields, file_hash, file_size, ocr_engine_version, rule_version FROM pending_files WHERE file_path = ?'
    ).get(filePath) as any
    if (!row?.parsed_data) return null
    if (!isSameCachedInvoiceFile(row.file_hash, currentFileHash)) return null
    const parsedData = prepareCachedParsedData(JSON.parse(row.parsed_data), currentFileHash)
    // 有完整识别结果才算命中缓存
    if (!parsedData || (!parsedData.seller_name && !parsedData.invoice_no && !parsedData.total_amount)) return null
    if (row.ocr_engine_version && row.ocr_engine_version !== OCR_ENGINE_VERSION) return null
    if (row.rule_version && row.rule_version !== RULE_VERSION) {
      return await reclassifyCachedResult(filePath, {
        fileHash: row.file_hash || currentFileHash,
        fileSize: row.file_size,
        parse_reason: row.parse_reason,
        parsedData,
        mismatch_fields: row.mismatch_fields ? JSON.parse(row.mismatch_fields) : [],
      })
    }
    if (shouldAutoSaveCached(parsedData)) {
      return await doAutoSave(filePath, parsedData, cacheSourceNote(parsedData))
    }
    return {
      filePath,
      status: 'manual-needed',
      reason: row.parse_reason || '已有识别结果（缓存）',
      parsedData,
      mismatchFields: row.mismatch_fields ? JSON.parse(row.mismatch_fields) : [],
    }
  } catch {
    return null
  }
}

function getFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size
  } catch {
    return 0
  }
}

async function lookupGlobalOcrCache(filePath: string, fileHash: string | null): Promise<ItemResult | null> {
  if (!fileHash) return null
  const cached = findOcrResultCache(fileHash) || findInvoiceOcrResultCache(fileHash)
  const parsedData = prepareCachedParsedData(cached?.parsedData, fileHash)
  if (!parsedData || (!parsedData.seller_name && !parsedData.invoice_no && !parsedData.total_amount)) return null
  if (cached.ocrEngineVersion && cached.ocrEngineVersion !== OCR_ENGINE_VERSION) return null
  if (cached.ruleVersion && cached.ruleVersion !== RULE_VERSION) {
    return await reclassifyCachedResult(filePath, cached)
  }
  if (shouldAutoSaveCached(parsedData)) {
    return await doAutoSave(filePath, parsedData, cacheSourceNote(parsedData))
  }
  const mismatchFields = Array.isArray(cached.mismatch_fields) ? cached.mismatch_fields : []
  const reason = cached.parse_reason || '命中全局识别缓存'
  savePendingFile({
    filePath,
    fileName: path.basename(filePath),
    fileHash,
    fileSize: getFileSize(filePath),
    ocrEngineVersion: cached.ocrEngineVersion || OCR_ENGINE_VERSION,
    ruleVersion: cached.ruleVersion || RULE_VERSION,
    parseType: cached.parse_type || 'warning',
    parseReason: reason,
    parseDetail: cached.parse_detail,
    parsedData,
    mismatchFields,
  })
  return {
    filePath,
    status: 'manual-needed',
    reason,
    parsedData,
    mismatchFields,
  }
}

function prepareCachedParsedData(parsedData: any, fileHash?: string | null): any {
  if (!parsedData || typeof parsedData !== 'object') return parsedData
  const next = { ...parsedData }
  delete next.id
  delete next.batch_no
  delete next.reimbursement_date
  delete next.reimbursement_entries
  delete next.dup_warning_id
  next.archived = 0
  next.file_path = ''
  if (fileHash) next.file_hash = fileHash
  next.status = '待报销'
  return next
}

function shouldAutoSaveCached(parsedData: any): boolean {
  return shouldAutoSave(parsedData?.import_status, parsedData)
}

function cacheSourceNote(parsedData: any): string {
  return parsedData?.import_status === 'PENDING_PAYEE'
    ? '缓存入库(待确认收款人)'
    : '缓存自动入库'
}

async function reclassifyCachedResult(filePath: string, cached: any): Promise<ItemResult | null> {
  const parsedData = prepareCachedParsedData(cached?.parsedData, cached?.fileHash)
  const raw = parseOcrRaw(parsedData?.ocr_raw || cached?.ocr_raw)
  if (!parsedData || !raw?.steps || !raw?.merged) return null

  const steps = raw.steps as RecognitionStep[]
  const mergedFields = raw.merged || {}
  const invoiceData = {
    ...parsedData,
    ...mapParserFieldsToInvoice(mergedFields, { fields: mergedFields }),
  }
  delete invoiceData.id
  invoiceData.file_path = ''
  if (cached?.fileHash) invoiceData.file_hash = cached.fileHash
  applyBusinessDefaults(invoiceData, mergedFields)

  const qrStep = steps.find(s => s.step === 'qr')
  const qrFields = qrStep?.fields || {}
  const qrAmount = qrFields.totalAmount ? Number(qrFields.totalAmount) : undefined

  const classification = classifyInvoice({
    qrSuccess: Boolean(qrStep && qrStep.status !== 'fail' && qrFields.invoiceNo),
    qrAmount,
    qrInvoiceNo: qrFields.invoiceNo,
    payeeName: invoiceData.payee_name || mergedFields.payee || mergedFields.sellerName,
    invoiceNo: mergedFields.invoiceNo,
    totalAmount: invoiceData.total_amount,
    isDuplicate: false,
  })

  invoiceData.ocr_level = classification.ocrLevel
  invoiceData.amount_source = classification.amountSource
  invoiceData.amount_kind = classification.amountKind
  invoiceData.payee_match_status = classification.payeeMatchStatus
  invoiceData.import_status = classification.importStatus
  invoiceData.notes = classification.notes.length
    ? classification.notes.map(n => `[${n}]`).join('\n')
    : ''
  invoiceData.ocr_raw = buildOcrRaw(steps, mergedFields, classification)

  if (shouldAutoSave(classification.importStatus, invoiceData)) {
    return await doAutoSave(filePath, invoiceData, cacheSourceNote(invoiceData))
  }

  const reason = buildPendingReason(classification, invoiceData, steps)
  const mismatchFields = Array.isArray(cached.mismatch_fields) ? cached.mismatch_fields : []
  savePendingFile({
    filePath,
    fileName: path.basename(filePath),
    fileHash: cached.fileHash,
    fileSize: cached.fileSize || getFileSize(filePath),
    ocrEngineVersion: OCR_ENGINE_VERSION,
    ruleVersion: RULE_VERSION,
    parseType: 'warning',
    parseReason: reason,
    parseDetail: cached.parse_detail,
    parsedData: invoiceData,
    mismatchFields,
  })

  return {
    filePath,
    status: 'manual-needed',
    reason,
    parsedData: invoiceData,
    mismatchFields,
  }
}

function parseOcrRaw(raw: any): any | null {
  if (!raw) return null
  let parsed = raw
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw) } catch { return null }
  }
  if (!parsed || typeof parsed !== 'object') return null
  if (Array.isArray(parsed.steps)) return parsed
  if (parsed.sources && typeof parsed.sources === 'object') return convertLegacyOcrRaw(parsed)
  return parsed
}

function convertLegacyOcrRaw(raw: any): any {
  const sourceMap: Record<string, RecognitionStep['step']> = {
    qr: 'qr',
    pdf: 'pdf',
    ofd: 'ofd',
    api: 'platform_verify',
  }
  const steps: RecognitionStep[] = []
  for (const [source, data] of Object.entries(raw.sources || {})) {
    // OCR 已移除。老缓存里可能还留着 ocr 来源，但界面上已经没有对应的列，
    // 还原出来只会变成一条没人认识的步骤，直接跳过。
    if (source === 'ocr') continue
    const d: any = data || {}
    const fields = d.fields || {}
    const hasFields = Object.keys(fields).length > 0
    steps.push({
      step: sourceMap[source] || source as RecognitionStep['step'],
      status: hasFields ? (d.errors?.length ? 'partial' : 'success') : 'fail',
      fields,
      confidence: d.confidence,
      errors: d.errors || [],
      engine: d.engine,
      timeMs: d.timeMs,
    })
  }
  if (!steps.some(step => step.step === 'qr')) {
    steps.unshift({ step: 'qr', status: 'fail', reason: '旧缓存未记录QR步骤', fields: {} })
  }
  if (!steps.some(step => step.step === 'platform_verify')) {
    steps.push({ step: 'platform_verify', status: 'not_called', reason: '旧缓存未触发平台验证', fields: {} })
  }
  return { steps, merged: raw.merged || {}, classification: null }
}

export async function lookupCachedInvoiceResult(filePath: string): Promise<ItemResult | null> {
  const fileHash = calculateInvoiceFileHash(filePath)
  if (fileHash) {
    const hardDup = findHardDuplicate({ fileHash })
    if (hardDup) {
      quarantineFile(filePath)
      removePendingFileRecord(filePath)
      return {
        filePath,
        status: 'duplicate',
        reason: `已存在重复发票（按${dupLabel(hardDup.layer)}匹配 → #${hardDup.existing.id}）`,
        duplicateOf: { id: hardDup.existing.id, layer: hardDup.layer },
      }
    }
  }
  return (await lookupOcrCache(filePath, fileHash)) || (await lookupGlobalOcrCache(filePath, fileHash))
}

/** 主进程兼容入口：先查缓存，未命中时才解析，再完成查重、归档和保存。 */
export async function processInvoiceFile(filePath: string): Promise<ItemResult> {
  const cached = await lookupCachedInvoiceResult(filePath)
  if (cached) return cached
  return completeParsedInvoiceFile(await parseInvoiceFileInWorker(filePath))
}

/** 接收后台进程的纯解析结果；所有数据库和文件归档动作都从这里开始。 */
export async function completeParsedInvoiceFile(parsed: InvoiceParseBundle): Promise<ItemResult> {
  const {
    filePath,
    fileHash,
    parsedFields,
    mismatchFields,
    steps,
    invoiceData,
    qrFields,
    qrSuccess,
    qrAmount,
    structuredParseSucceeded,
  } = parsed
  applyBusinessDefaults(invoiceData, parsedFields)

  const preHardDup = findHardDuplicate({
    qrRaw: invoiceData.qr_raw,
    fileHash,
    invoiceNo: invoiceData.invoice_no,
    invoiceCode: invoiceData.invoice_code,
  })
  if (preHardDup) {
    quarantineFile(filePath)
    removePendingFileRecord(filePath)
    return {
      filePath,
      status: 'duplicate',
      reason: `已存在重复发票（按${dupLabel(preHardDup.layer)}匹配 → #${preHardDup.existing.id}）`,
      duplicateOf: { id: preHardDup.existing.id, layer: preHardDup.layer },
    }
  }

  // 查重（先查硬重复 via 归档，这里查软重复）
  // payee_name / pay_amount 由上一行的 applyBusinessDefaults → applyParsedInvoiceDefaults
  // 补齐（销方回落收款人、价税合计回落支付金额），此处三项已就位。
  const softDup = findSoftDuplicate({
    payeeName: invoiceData.payee_name,
    invoiceDate: invoiceData.invoice_date,
    payAmount: invoiceData.pay_amount,
  })
  if (softDup) invoiceData.dup_warning_id = softDup.id

  if (softDup) {
    steps.push({ step: 'platform_verify', status: 'not_called', reason: '疑似重复，未触发', fields: {} })
    invoiceData.ocr_raw = buildOcrRaw(steps, parsedFields)
    savePendingFile({ filePath, fileName: path.basename(filePath), fileHash: fileHash || undefined,
      ocrEngineVersion: OCR_ENGINE_VERSION, ruleVersion: RULE_VERSION,
      parseType: 'warning', parseReason: `疑似重复(#${softDup.id})`, parsedData: invoiceData })
    return { filePath, status: 'manual-needed',
      reason: `疑似重复：收款人+开票日期+金额与记录 #${softDup.id} 一致，请人工确认`,
      parsedData: invoiceData, mismatchFields }
  }

  // OFD/PDF 结构化解析成功 → 直接入库
  // 金额闸（审查 F1/F2）：结构化解析仅凭 sellerName 不足以自动入库，必须有正金额；
  // 缺金额则落到下方分类路径按规则走人工（避免金额=0 的票自动入账）。
  if (structuredParseSucceeded && isAmountPresent(invoiceData)) {
    const payee = matchPayee(invoiceData.seller_name)
    invoiceData.ocr_level = 'L1'
    // 金额来自结构化解析(PDF/OFD)，按实际来源标注，不再硬编码 'qr'（审查 F3）。
    invoiceData.amount_source = 'structured'
    invoiceData.payee_match_status = payee.status
    invoiceData.import_status = (payee.status === 'exact' || payee.status === 'fuzzy')
      ? 'AUTO_LOCAL_VERIFIED' : 'PENDING_PAYEE'
    if (payee.payeeBank) invoiceData.payee_bank = invoiceData.payee_bank || payee.payeeBank
    if (payee.payeeAccount) invoiceData.payee_account = invoiceData.payee_account || payee.payeeAccount
    steps.push({ step: 'platform_verify', status: 'not_called', reason: 'OFD/PDF结构化已足够', fields: {} })
    invoiceData.ocr_raw = buildOcrRaw(steps, parsedFields, {
      ocrLevel: 'L1', importStatus: invoiceData.import_status, amountSource: 'structured',
      payeeMatchStatus: payee.status,
    })
    return await doAutoSave(filePath, invoiceData, 'OFD/PDF解析')
  }

  // 分类判定（图片/字段不全的兜底；OCR 已移除，仅靠 QR + 结构化字段）
  const classification = classifyInvoice({
    qrSuccess,
    qrAmount,
    qrInvoiceNo: qrFields.invoiceNo,
    payeeName: invoiceData.payee_name || parsedFields.payee || parsedFields.sellerName,
    invoiceNo: parsedFields.invoiceNo,
    totalAmount: invoiceData.total_amount,
    isDuplicate: false,
  })

  // 平台查验（数脉云查验待移植到桌面，目前仅记录状态）
  steps.push({
    step: 'platform_verify',
    status: 'not_called',
    reason: classification.needPlatformVerify ? '平台查验待实现' : '未触发',
    fields: {},
  })

  // 写入分类结果
  invoiceData.ocr_level = classification.ocrLevel
  invoiceData.amount_source = classification.amountSource
  invoiceData.amount_kind = classification.amountKind
  invoiceData.payee_match_status = classification.payeeMatchStatus
  invoiceData.import_status = classification.importStatus

  // 收款人银行信息回填
  const payeeInfo = matchPayee(invoiceData.payee_name || invoiceData.seller_name)
  if (payeeInfo.payeeBank && !invoiceData.payee_bank) invoiceData.payee_bank = payeeInfo.payeeBank
  if (payeeInfo.payeeAccount && !invoiceData.payee_account) invoiceData.payee_account = payeeInfo.payeeAccount

  // 备注
  if (classification.notes.length) {
    const noteText = classification.notes.map(n => `[${n}]`).join('\n')
    invoiceData.notes = invoiceData.notes ? `${noteText}\n${invoiceData.notes}` : noteText
  }

  // 构建最终 ocr_raw (含 steps + merged + classification)
  invoiceData.ocr_raw = buildOcrRaw(steps, parsedFields, classification)

  // 根据 importStatus 决定入库行为（金额闸：缺金额不自动入库）
  if (shouldAutoSave(classification.importStatus, invoiceData)) {
    const tag = classification.importStatus === 'AUTO_LOCAL_VERIFIED'
      ? `${classification.ocrLevel}自动入库`
      : `${classification.ocrLevel}入库(待确认收款人)`
    return await doAutoSave(filePath, invoiceData, tag)
  }

  // 不自动入库 → 进待处理队列，附带具体原因
  const reason = buildPendingReason(classification, invoiceData, steps)
  savePendingFile({
    filePath,
    fileName: path.basename(filePath),
    fileHash: fileHash || undefined,
    ocrEngineVersion: OCR_ENGINE_VERSION,
    ruleVersion: RULE_VERSION,
    parseType: 'warning',
    parseReason: reason,
    parsedData: invoiceData,
    mismatchFields,
  })
  return {
    filePath,
    status: 'manual-needed',
    reason,
    parsedData: invoiceData,
    mismatchFields,
  }
}

// 构建详细的待处理原因（取代 "需人工处理" 这种太笼统的提示）
function buildPendingReason(
  classification: any,
  invoiceData: any,
  steps: RecognitionStep[],
): string {
  const statusLabel: Record<string, string> = {
    PENDING_AMOUNT: '金额待复核',
    PENDING_PAYEE: '待确认收款人',
    NEED_PLATFORM_VERIFY: '需平台查验',
    PLATFORM_VERIFIED: '已通过平台查验',
    MANUAL_REVIEW: '需人工处理',
  }
  const label = statusLabel[classification.importStatus] || '需手工处理'

  // 列出具体缺失项
  const issues: string[] = []
  const qrStep = steps.find(s => s.step === 'qr')

  if (qrStep?.status === 'fail') issues.push('QR码未识别')
  else if (qrStep?.status === 'not_called') issues.push('非图片')

  if (!invoiceData.seller_name) issues.push('缺销售方')
  if (!invoiceData.total_amount) issues.push('缺金额')
  if (!invoiceData.invoice_no) issues.push('缺发票号')
  if (classification.payeeMatchStatus === 'none') issues.push('收款人未匹配')

  return issues.length ? `${label}: ${issues.join('、')}` : label
}

function mapParserFieldsToInvoice(fields: any, merged: any): Record<string, any> {
  return sharedMapParserFieldsToInvoice(fields, merged)
}

function applyBusinessDefaults(target: any, parsedFields: any) {
  let matches: any[] = []
  if (target.payee_name) {
    const db = getDb()
    matches = db.prepare(
      "SELECT payee_bank, payee_account FROM bank_account WHERE payee_name LIKE ? LIMIT 2"
    ).all(`%${target.payee_name}%`) as any[]
  }
  applyParsedInvoiceDefaults(target, parsedFields, matches)
}

function dupLabel(layer: string): string {
  return { qr_raw: '二维码', file_hash: '文件指纹', invoice_no: '发票号码' }[layer] || '重复'
}

async function doAutoSave(filePath: string, invoiceData: any, sourceNote: string): Promise<ItemResult> {
  const archived = await archiveAndRename({
    sourcePath: filePath,
    invoiceDate: invoiceData.invoice_date,
    invoiceNo: invoiceData.invoice_no,
    invoiceCode: invoiceData.invoice_code,
    sellerName: invoiceData.seller_name,
    qrRaw: invoiceData.qr_raw,
    findHardDuplicate,
  })
  if (archived.duplicate) {
    quarantineFile(filePath)
    return {
      filePath, status: 'duplicate',
      reason: `已存在重复发票（按${dupLabel(archived.duplicate.layer)}匹配 → #${archived.duplicate.existingId}）`,
      duplicateOf: { id: archived.duplicate.existingId, layer: archived.duplicate.layer },
    }
  }
  if (!archived.success) {
    return { filePath, status: 'error', reason: archived.error || '归档失败' }
  }

  invoiceData.file_path = archived.archivedPath
  invoiceData.file_hash = archived.hash
  invoiceData.verify_status = 'auto'
  invoiceData.verify_source = sourceNote

  let newId: number
  try {
    newId = Number(repos.invoice.insert(normalizeBlanksForInsert(invoiceData)))
  } catch (e: any) {
    try { if (archived.archivedPath) require('fs').unlinkSync(archived.archivedPath) } catch {}
    return { filePath, status: 'error', reason: `入库失败：${e?.message || String(e)}` }
  }
  try {
    saveOcrResultCache({
      fileHash: invoiceData.file_hash,
      fileName: path.basename(invoiceData.file_path || filePath),
      fileSize: getFileSize(invoiceData.file_path || filePath),
      ocrEngineVersion: OCR_ENGINE_VERSION,
      ruleVersion: RULE_VERSION,
      parseType: 'success',
      parseReason: `已自动入库（${sourceNote}）`,
      parsedData: invoiceData,
    })
  } catch {
    // 缓存写入失败不影响发票入库。
  }

  removeFromWatchDir(filePath)
  removePendingFileRecord(filePath)
  return {
    filePath, status: 'auto-saved', reason: `已自动入库（${sourceNote}）`,
    invoiceId: newId,
    invoiceData: repos.invoice.findById(newId) || { ...invoiceData, id: newId },
  }
}
