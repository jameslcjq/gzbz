import { assertDevelopmentFilePath } from '../../config/developmentIsolation'
// File helpers without directory initialization at import time. Repositories and
// attachment IPC share the existing trash naming and managed-root restrictions.
import fs from 'node:fs'
import path from 'node:path'
import { getInvoiceArchiveDir } from '../paths'
import { assertUnderAnyRoot, getInvoiceManagedRoots } from '../security/paths'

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

export function moveManagedFileToTrash(filePath: string): string | null {
  if (!filePath) return null
  const safePath = assertUnderAnyRoot(filePath, getInvoiceManagedRoots(), '发票文件')
  if (!fs.existsSync(safePath)) return null
  const now = new Date()
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const trashDir = path.join(getInvoiceArchiveDir(), '_trash', ym)
  if (!fs.existsSync(trashDir)) fs.mkdirSync(trashDir, { recursive: true })
  const destPath = uniquePath(trashDir, path.basename(safePath))
  assertDevelopmentFilePath(safePath)
  assertDevelopmentFilePath(destPath)
  fs.renameSync(safePath, destPath)
  return destPath
}
