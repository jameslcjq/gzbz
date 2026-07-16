import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import JSZip from 'jszip'

export const salaryExportBackFormat = 'laojiu.payroll.salary-export-back'

const manifestPath = 'manifest.json'
const checksumsPath = 'checksums.json'
const payloadPath = 'payload/salary-export.json'
const salaryExportPrefix = 'files/salary-export/'
const allowedSalaryExtensions = new Set(['.xls', '.xlsx', '.csv'])

type SalaryExportBackManifest = {
  format: typeof salaryExportBackFormat
  version: number
  backId: string
  unit: { unitImportCode?: string; unitFullName?: string }
  period: { year: number; month: number }
  fileCount: number
}

type SalaryExportBackPayloadFile = {
  zipPath: string
  agency?: string
  saltype?: string
  salbatch?: string
  originalName?: string
  sha256: string
  size: number
}

type SalaryExportBackPayload = {
  year: number
  month: number
  unitCode?: string
  unitName?: string
  files: SalaryExportBackPayloadFile[]
}

type ChecksumEntry = {
  path: string
  sha256: string
  size: number
}

export type VerifiedSalaryExportBackPackage = {
  manifest: SalaryExportBackManifest
  payload: SalaryExportBackPayload
  files: Array<SalaryExportBackPayloadFile & { bytes: Buffer }>
}

/**
 * 回传包在写入导入监控目录前的完整性边界：只允许工资表负载路径，并逐项核对
 * checksums.json、payload 声明和 ZIP 实际内容。校验失败时绝不向监控目录投递文件。
 */
export async function verifySalaryExportBackPackage(
  zip: JSZip
): Promise<VerifiedSalaryExportBackPackage> {
  const entries = Object.values(zip.files).filter((entry) => !entry.dir)
  const byPath = new Map<string, JSZip.JSZipObject>()
  for (const entry of entries) {
    const path = entry.name
    if (
      entry.unsafeOriginalName ||
      isUnsafeZipPath(path) ||
      normalizeZipPath(path) !== path ||
      byPath.has(path)
    ) {
      throw new Error(`回传包包含不安全或重复路径：${path}`)
    }
    if (!isAllowedPackagePath(path)) {
      throw new Error(`回传包包含不允许的文件路径：${path}`)
    }
    byPath.set(path, entry)
  }

  const manifestFile = byPath.get(manifestPath)
  const checksumsFile = byPath.get(checksumsPath)
  const payloadFile = byPath.get(payloadPath)
  if (!manifestFile || !checksumsFile || !payloadFile) {
    throw new Error('回传包必须包含 manifest.json、checksums.json 和 payload/salary-export.json')
  }

  const manifest = parseManifest(await manifestFile.async('string'))
  const payload = parsePayload(await payloadFile.async('string'))
  const checksums = parseChecksums(await checksumsFile.async('string'))
  validateManifestAndPayload(manifest, payload)

  const salaryEntries = entries.filter((entry) => entry.name.startsWith(salaryExportPrefix))
  if (salaryEntries.length !== manifest.fileCount || payload.files.length !== manifest.fileCount) {
    throw new Error(
      `回传包文件数不一致：manifest 声明 ${manifest.fileCount} 个，payload 声明 ${payload.files.length} 个，ZIP 实际 ${salaryEntries.length} 个`
    )
  }
  if (salaryEntries.length === 0) throw new Error('回传包内没有工资表文件')

  const expectedChecksumPaths = new Set([manifestPath, payloadPath, ...salaryEntries.map((entry) => entry.name)])
  if (checksums.size !== expectedChecksumPaths.size || [...expectedChecksumPaths].some((path) => !checksums.has(path))) {
    throw new Error('checksums.json 与回传包实际文件不一致')
  }

  for (const [path, entry] of checksums) {
    const file = byPath.get(path)
    if (!file) throw new Error(`checksums.json 声明的文件不存在：${path}`)
    const bytes = await file.async('nodebuffer')
    if (bytes.length !== entry.size) {
      throw new Error(`回传包文件大小不一致：${path}`)
    }
    if (sha256(bytes) !== entry.sha256) {
      throw new Error(`回传包 SHA-256 校验失败：${path}`)
    }
  }

  const payloadPaths = new Set<string>()
  const files: VerifiedSalaryExportBackPackage['files'] = []
  for (const item of payload.files) {
    if (!isSalaryExportPath(item.zipPath) || payloadPaths.has(item.zipPath)) {
      throw new Error(`payload 中存在无效或重复工资表路径：${item.zipPath}`)
    }
    payloadPaths.add(item.zipPath)
    const file = byPath.get(item.zipPath)
    if (!file) throw new Error(`payload 声明的工资表不存在：${item.zipPath}`)
    const bytes = await file.async('nodebuffer')
    if (bytes.length !== item.size || sha256(bytes) !== item.sha256) {
      throw new Error(`payload 工资表校验失败：${item.zipPath}`)
    }
    files.push({ ...item, bytes })
  }
  if (payloadPaths.size !== salaryEntries.length || salaryEntries.some((entry) => !payloadPaths.has(entry.name))) {
    throw new Error('payload 与 ZIP 中工资表文件不一致')
  }

  return { manifest, payload, files }
}

function parseManifest(raw: string): SalaryExportBackManifest {
  const value = parseObjectJson(raw, 'manifest.json')
  const unit = asRecord(value.unit)
  const period = asRecord(value.period)
  const manifest: SalaryExportBackManifest = {
    format: asString(value.format) as typeof salaryExportBackFormat,
    version: asInteger(value.version),
    backId: asString(value.backId),
    unit: {
      unitImportCode: optionalString(unit.unitImportCode),
      unitFullName: optionalString(unit.unitFullName)
    },
    period: { year: asInteger(period.year), month: asInteger(period.month) },
    fileCount: asInteger(value.fileCount)
  }
  if (manifest.format !== salaryExportBackFormat) throw new Error('该文件不是工资表回传包')
  if (manifest.version < 2) throw new Error('回传包版本过旧，manifest.json 未纳入校验清单，请重新生成回传包')
  if (!manifest.backId) throw new Error('回传包缺少 backId，无法安全去重')
  if (!isValidPeriod(manifest.period) || manifest.fileCount <= 0) throw new Error('回传包期间或文件数无效')
  return manifest
}

function parsePayload(raw: string): SalaryExportBackPayload {
  const value = parseObjectJson(raw, 'payload/salary-export.json')
  const sourceFiles = Array.isArray(value.files) ? value.files : []
  const files = sourceFiles.map((rawFile) => {
    const item = asRecord(rawFile)
    const file: SalaryExportBackPayloadFile = {
      zipPath: asString(item.zipPath),
      agency: optionalString(item.agency),
      saltype: optionalString(item.saltype),
      salbatch: optionalString(item.salbatch),
      originalName: optionalString(item.originalName),
      sha256: normalizeSha256(asString(item.sha256)),
      size: asInteger(item.size)
    }
    if (!file.zipPath || !file.sha256 || file.size < 0) {
      throw new Error('payload/salary-export.json 含有无效工资表声明')
    }
    return file
  })
  return {
    year: asInteger(value.year),
    month: asInteger(value.month),
    unitCode: optionalString(value.unitCode),
    unitName: optionalString(value.unitName),
    files
  }
}

function parseChecksums(raw: string): Map<string, ChecksumEntry> {
  const value = parseObjectJson(raw, 'checksums.json')
  const source = Array.isArray(value.files) ? value.files : []
  if (source.length === 0) throw new Error('checksums.json 未声明文件校验信息')

  const result = new Map<string, ChecksumEntry>()
  for (const rawEntry of source) {
    const item = asRecord(rawEntry)
    const path = asString(item.path)
    const entry: ChecksumEntry = {
      path,
      sha256: normalizeSha256(asString(item.sha256)),
      size: asInteger(item.size)
    }
    if (!path || !entry.sha256 || entry.size < 0 || isUnsafeZipPath(path) || normalizeZipPath(path) !== path || result.has(path)) {
      throw new Error('checksums.json 含有无效、重复或不安全的文件声明')
    }
    result.set(path, entry)
  }
  return result
}

function validateManifestAndPayload(
  manifest: SalaryExportBackManifest,
  payload: SalaryExportBackPayload
): void {
  if (!isValidPeriod(payload) || payload.year !== manifest.period.year || payload.month !== manifest.period.month) {
    throw new Error('manifest 与 payload 的业务期间不一致')
  }
  const manifestCode = normalizeUnitCode(manifest.unit.unitImportCode)
  const payloadCode = normalizeUnitCode(payload.unitCode)
  if (manifestCode && payloadCode && manifestCode !== payloadCode) {
    throw new Error('manifest 与 payload 的单位编码不一致')
  }
}

function isAllowedPackagePath(path: string): boolean {
  return path === manifestPath || path === checksumsPath || path === payloadPath || isSalaryExportPath(path)
}

function isSalaryExportPath(path: string): boolean {
  if (!path.startsWith(salaryExportPrefix)) return false
  const parts = path.split('/')
  if (parts.length !== 4 || parts.some((part) => !part || part === '.' || part === '..')) return false
  return allowedSalaryExtensions.has(extname(parts[3]).toLowerCase())
}

function isUnsafeZipPath(path: string): boolean {
  return path.includes('\\') || path.startsWith('/') || path.includes(':') || path.split('/').some((part) => part === '..' || part === '.')
}

function normalizeZipPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\/+/, '')
}

function parseObjectJson(raw: string, label: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(raw))
  } catch (error) {
    throw new Error(`${label} 解析失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function optionalString(value: unknown): string | undefined {
  const result = asString(value)
  return result || undefined
}

function asInteger(value: unknown): number {
  const result = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(result) ? result : -1
}

function isValidPeriod(period: { year: number; month: number }): boolean {
  return period.year >= 2000 && period.year <= 9999 && period.month >= 1 && period.month <= 12
}

function normalizeUnitCode(value: string | undefined): string {
  return String(value ?? '').trim().replace(/[\s,]+/g, '').toUpperCase()
}

function normalizeSha256(value: string): string {
  const normalized = value.trim().toLowerCase()
  return /^[a-f0-9]{64}$/.test(normalized) ? normalized : ''
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}
