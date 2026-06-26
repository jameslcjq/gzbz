import path from 'node:path'
import {
  getDataRootDir,
  getInvoiceArchiveDir,
  getReimbursementExportDir,
  getWatchDir
} from '../paths'

export function normalizePath(filePath: string): string {
  return path.resolve(String(filePath || ''))
}

export function isInsideOrEqual(filePath: string, rootPath: string): boolean {
  if (!filePath || !rootPath) return false
  const target = normalizePath(filePath)
  const root = normalizePath(rootPath)
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export function isUnderAnyRoot(filePath: string, roots: string[]): boolean {
  return roots.some((root) => isInsideOrEqual(filePath, root))
}

export function assertUnderAnyRoot(filePath: string, roots: string[], label = '文件路径'): string {
  const target = normalizePath(filePath)
  if (!isUnderAnyRoot(target, roots)) {
    throw new Error(`${label}不在允许的目录范围内`)
  }
  return target
}

export function getSafeFileRoots(): string[] {
  return [
    getDataRootDir(),
    getInvoiceArchiveDir(),
    getWatchDir(),
    getReimbursementExportDir(),
  ]
}

export function getInvoiceManagedRoots(): string[] {
  return [getInvoiceArchiveDir(), getWatchDir()]
}

export function getImportReadableRoots(): string[] {
  return [getDataRootDir(), getInvoiceArchiveDir(), getWatchDir(), getReimbursementExportDir()]
}
