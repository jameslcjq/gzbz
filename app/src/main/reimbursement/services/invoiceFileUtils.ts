// 发票文件归档相关的纯工具函数。IPC handler 和后台处理服务共用。

import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { getInvoiceArchiveDir, getWatchDir } from '../paths'
import { isInsideOrEqual, normalizePath } from '../security/paths'
// electron 改为 require() 延迟加载：静态 import 在 ELECTRON_RUN_AS_NODE 下
// 会触发 cjsPreparseModuleExports fatal error

export const WATCH_DIR = getWatchDir()

export function getInvoiceDir(): string {
  return getInvoiceArchiveDir()
}

// 流式 SHA-256。和 OCR 时间相比可以忽略。
export function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256')
    const s = fs.createReadStream(filePath)
    s.on('data', (chunk) => h.update(chunk))
    s.on('error', reject)
    s.on('end', () => resolve(h.digest('hex')))
  })
}

// Windows 文件名禁用字符 + 控制字符 → 替换成下划线；保留连字符让日期(2026-05-30)可读。
// 全项目唯一实现，IPC 层(invoice.ts)与后台处理(invoiceProcessingCore)共用，命名规则统一。
export function sanitizeNameSeg(s: string, maxLen = 24): string {
  if (!s) return ''
  let out = String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, '_').trim()
  if (out.length > maxLen) out = out.slice(0, maxLen)
  return out
}

// 按 {日期}_{票号}_{销方短名}.ext 命名。三段都缺则返回 null。
export function buildArchiveName(opts: {
  invoiceDate?: string | null
  invoiceNo?: string | null
  sellerName?: string | null
  ext: string
}): string | null {
  const segs = [
    sanitizeNameSeg(opts.invoiceDate || '', 10),
    sanitizeNameSeg(opts.invoiceNo || '', 24),
    sanitizeNameSeg(opts.sellerName || '', 20),
  ].filter(Boolean)
  if (!segs.length) return null
  return segs.join('_') + opts.ext
}

// 在目录里找一个不冲突的名字。
export function uniquePath(dir: string, baseName: string): string {
  const ext = path.extname(baseName)
  const stem = baseName.slice(0, baseName.length - ext.length)
  let candidate = path.join(dir, baseName)
  let i = 2
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${stem}_v${i}${ext}`)
    i += 1
  }
  return candidate
}

// 完整的"归档+查重+重命名"流程，给 processor 内部用。
// 跟 IPC archiveFile + renameArchive 等效，但直接返回结构化结果。
export interface ArchiveOutcome {
  success: boolean
  duplicate?: { layer: string; existingId: number }
  error?: string
  hash?: string
  archivedPath?: string
}

export async function archiveAndRename(opts: {
  sourcePath: string
  invoiceDate?: string
  invoiceNo?: string
  invoiceCode?: string
  sellerName?: string
  qrRaw?: string
  findHardDuplicate: (q: any) => any | null
}): Promise<ArchiveOutcome> {
  try {
    if (!fs.existsSync(opts.sourcePath)) {
      return { success: false, error: '源文件不存在' }
    }
    const hash = await hashFile(opts.sourcePath)
    const hit = opts.findHardDuplicate({
      qrRaw: opts.qrRaw,
      fileHash: hash,
      invoiceNo: opts.invoiceNo,
      invoiceCode: opts.invoiceCode,
    })
    if (hit) {
      return { success: false, duplicate: { layer: hit.layer, existingId: hit.existing.id }, hash }
    }

    const ext = path.extname(opts.sourcePath).toLowerCase()
    const now = new Date()
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const subDir = path.join(getInvoiceDir(), ym)
    if (!fs.existsSync(subDir)) fs.mkdirSync(subDir, { recursive: true })

    // 用业务命名；缺字段时回退到随机名
    const businessName = buildArchiveName({
      invoiceDate: opts.invoiceDate,
      invoiceNo: opts.invoiceNo,
      sellerName: opts.sellerName,
      ext,
    })
    const fallbackName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`
    const destPath = uniquePath(subDir, businessName || fallbackName)
    fs.copyFileSync(opts.sourcePath, destPath)

    return { success: true, hash, archivedPath: destPath }
  } catch (e: any) {
    return { success: false, error: e?.message || String(e) }
  }
}

// 监控目录里的重复文件在根目录改名标记，方便人工核查；不进入已导入/导入失败目录。
export function quarantineFile(filePath: string): string | null {
  const sourcePath = normalizePath(filePath)
  if (!fs.existsSync(sourcePath)) return null
  if (!isInsideOrEqual(sourcePath, WATCH_DIR)) return null
  const ext = path.extname(sourcePath)
  const stem = path.basename(sourcePath, ext)
  const destPath = uniquePath(WATCH_DIR, `${stem}_${Date.now()}${ext}.duplicate`)
  fs.renameSync(sourcePath, destPath)
  return destPath
}

// 入库成功后从监控目录删源文件。
export function removeFromWatchDir(filePath: string): boolean {
  if (!filePath) return false
  const sourcePath = normalizePath(filePath)
  if (!fs.existsSync(sourcePath)) return true
  if (!isInsideOrEqual(sourcePath, WATCH_DIR)) return false
  fs.unlinkSync(sourcePath)
  return true
}
