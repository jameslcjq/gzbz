import { assertDevelopmentFilePath } from '../../config/developmentIsolation'
import path from 'node:path'
import {
  getDataRootDir,
  getInvoiceArchiveDir,
  getReimbursementExportDir,
  getWatchDir
} from '../paths'

export function normalizePath(filePath: string): string {
  const resolved = path.resolve(String(filePath || ''))
  assertDevelopmentFilePath(resolved)
  return resolved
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

const authorizedImportFiles = new Set<string>()

function importFileKey(filePath: string): string {
  return normalizePath(filePath).toLowerCase()
}

/** 只授权主进程文件选择框明确选中的单个导入文件。 */
export function authorizeImportFile(filePath: string): string {
  const target = normalizePath(filePath)
  authorizedImportFiles.clear()
  authorizedImportFiles.add(importFileKey(target))
  return target
}

export function revokeImportFile(filePath: string): void {
  authorizedImportFiles.delete(importFileKey(filePath))
}

export function assertImportReadableFile(filePath: string): string {
  const target = normalizePath(filePath)
  if (authorizedImportFiles.has(importFileKey(target))) return target
  return assertUnderAnyRoot(target, getImportReadableRoots(), '导入文件')
}
