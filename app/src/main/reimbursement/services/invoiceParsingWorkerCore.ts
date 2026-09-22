import crypto from 'node:crypto'
import fs from 'node:fs'
import { parseInvoiceFile } from './invoiceParser'
import { OCR_ENGINE_VERSION, RULE_VERSION } from './invoiceRecognitionVersions'
import {
  mapParserFieldName,
  mapParserFieldsToInvoice,
} from '../../../shared/invoiceRules'

// OCR 已移除（金额来自 QR 或 PDF/OFD 结构化解析，其余靠人工或平台查验），
// 所以这里没有 local_ocr / baidu_ocr——2026-09-22 连同界面上那两列空壳一并清掉。
export type RecognitionStepType =
  | 'qr'
  | 'platform_verify'
  | 'pdf'
  | 'ofd'
export type RecognitionStepStatus =
  | 'success'
  | 'partial'
  | 'fail'
  | 'not_called'
  | 'quota_exhausted'

export interface RecognitionStep {
  step: RecognitionStepType
  status: RecognitionStepStatus
  fields?: Record<string, any>
  confidence?: number
  errors?: string[]
  reason?: string
  rawText?: string
  engine?: string
  timeMs?: number
}

export interface OcrRawData {
  versions: {
    ocrEngineVersion: string
    ruleVersion: string
  }
  steps: RecognitionStep[]
  merged: Record<string, any>
  classification?: {
    ocrLevel: string
    importStatus: string
    amountSource: string
    amountKind?: string
    payeeMatchStatus: string
  }
}

/** 后台进程只返回文件解析结果；查重、保存、归档和数据库访问一律留在主进程。 */
export interface InvoiceParseBundle {
  filePath: string
  fileHash: string | null
  fileSize: number
  parsedFields: Record<string, any>
  mismatchFields: string[]
  steps: RecognitionStep[]
  invoiceData: Record<string, any>
  qrFields: Record<string, any>
  qrSuccess: boolean
  qrAmount?: number
  structuredParseSucceeded: boolean
}

export function calculateInvoiceFileHash(filePath: string): string | null {
  try {
    const hash = crypto.createHash('sha256')
    hash.update(fs.readFileSync(filePath))
    return hash.digest('hex')
  } catch {
    return null
  }
}

function getInvoiceFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size
  } catch {
    return 0
  }
}

export async function parseInvoiceFileInWorker(filePath: string): Promise<InvoiceParseBundle> {
  const fileHash = calculateInvoiceFileHash(filePath)
  const merged = await parseInvoiceFile(filePath)
  const parsedFields = (merged.fields || {}) as Record<string, any>
  const mismatch = Array.isArray(merged.mismatch) ? merged.mismatch : []
  const mismatchFields = mismatch
    .map((item: any) => mapParserFieldName(item.field))
    .filter(Boolean)
  const results = Array.isArray(merged.results) ? merged.results : []
  const steps: RecognitionStep[] = []

  // 照片二维码识别已于 2026-09-22 移除，解析结果里不会再有 qr 来源。
  // 老缓存里可能还有，所以仍然读；但不再为"没有 qr"补一条 not_called 占位步骤——
  // 那会给每张票的详情都添一行没意义的「QR码 未调用」。
  const qrResult = results.find((item: any) => item.source === 'qr')
  if (qrResult) steps.push(buildStepFromParseResult(qrResult))

  const pdfResult = results.find((item: any) => item.source === 'pdf')
  if (pdfResult) steps.push(buildStepFromParseResult(pdfResult))
  const ofdResult = results.find((item: any) => item.source === 'ofd')
  if (ofdResult) steps.push(buildStepFromParseResult(ofdResult))

  const invoiceData = mapParserFieldsToInvoice(parsedFields, merged)
  const qrFields = (qrResult?.fields || {}) as Record<string, any>
  const qrSuccess = Boolean(qrResult && qrResult.confidence > 0 && qrFields.invoiceNo)
  const qrAmount = qrFields.totalAmount ? Number(qrFields.totalAmount) : undefined
  const structuredParseSucceeded = results.some(
    (item: any) =>
      (item.source === 'ofd' || item.source === 'pdf') &&
      item.confidence >= 0.3 &&
      item.fields?.sellerName
  )

  const qrRawResult = results.find((item: any) => item.source === 'qr' && item.rawText)
  if (qrRawResult?.rawText && !invoiceData.qr_raw) invoiceData.qr_raw = qrRawResult.rawText

  return {
    filePath,
    fileHash,
    fileSize: getInvoiceFileSize(filePath),
    parsedFields,
    mismatchFields,
    steps,
    invoiceData,
    qrFields,
    qrSuccess,
    qrAmount,
    structuredParseSucceeded,
  }
}

function stepStatusFromResult(result: any): RecognitionStepStatus {
  const hasFields = result.fields && Object.keys(result.fields).length > 0
  const hasErrors = Array.isArray(result.errors) && result.errors.length > 0
  if (hasFields && !hasErrors) return 'success'
  if (hasFields && hasErrors) return 'partial'
  return 'fail'
}

function buildStepFromParseResult(result: any): RecognitionStep {
  const sourceMap: Record<string, RecognitionStepType> = {
    qr: 'qr',
    pdf: 'pdf',
    ofd: 'ofd',
    api: 'platform_verify',
  }
  return {
    step: sourceMap[result.source] || 'qr',
    status: stepStatusFromResult(result),
    fields: result.fields || {},
    confidence: result.confidence,
    errors: result.errors || [],
    rawText: result.rawText,
    engine: result.meta?.engine,
    timeMs: result.meta?.timeMs,
  }
}

export function buildOcrRaw(
  steps: RecognitionStep[],
  mergedFields: Record<string, any>,
  classification?: any
): string {
  const data: OcrRawData = {
    versions: {
      ocrEngineVersion: OCR_ENGINE_VERSION,
      ruleVersion: RULE_VERSION,
    },
    steps,
    merged: mergedFields,
    classification: classification
      ? {
          ocrLevel: classification.ocrLevel,
          importStatus: classification.importStatus,
          amountSource: classification.amountSource,
          amountKind: classification.amountKind,
          payeeMatchStatus: classification.payeeMatchStatus,
        }
      : undefined,
  }
  return JSON.stringify(data)
}
