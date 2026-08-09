import crypto from 'node:crypto'
import fs from 'node:fs'
import { parseInvoiceFile } from './invoiceParser'
import { OCR_ENGINE_VERSION, RULE_VERSION } from './invoiceRecognitionVersions'
import {
  mapParserFieldName,
  mapParserFieldsToInvoice,
} from '../../../shared/invoiceRules'

export type RecognitionStepType =
  | 'qr'
  | 'local_ocr'
  | 'baidu_ocr'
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
  const merged = await parseInvoiceFile(filePath, { enableQrDecode: true })
  const parsedFields = (merged.fields || {}) as Record<string, any>
  const mismatch = Array.isArray(merged.mismatch) ? merged.mismatch : []
  const mismatchFields = mismatch
    .map((item: any) => mapParserFieldName(item.field))
    .filter(Boolean)
  const results = Array.isArray(merged.results) ? merged.results : []
  const steps: RecognitionStep[] = []

  const qrResult = results.find((item: any) => item.source === 'qr')
  if (qrResult) {
    steps.push(buildStepFromParseResult(qrResult))
  } else {
    steps.push({
      step: 'qr',
      status: 'not_called',
      reason: '非图片文件或未启用QR解码',
      fields: {},
    })
  }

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
    ocr: 'local_ocr',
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
