import fs from 'node:fs'
import path from 'node:path'
import { getDatabasePath as getUnifiedDatabasePath } from '../db/connection'
import {
  businessImportRoot,
  dataRoot,
  desktopInstallRoot
} from '../config/paths'

export const SOFTWARE_INSTALL_DIR = desktopInstallRoot
export const DATA_ROOT_DIR = dataRoot
export const WATCH_DIR = businessImportRoot

function ensureDir(dir: string): string {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getDataRootDir(): string {
  return ensureDir(path.resolve(DATA_ROOT_DIR))
}

export function getBusinessImportRootDir(): string {
  return ensureDir(path.resolve(businessImportRoot))
}

export function getDatabasePath(): string {
  return getUnifiedDatabasePath()
}

export function getInvoiceArchiveDir(): string {
  return ensureDir(path.join(getDataRootDir(), 'invoice_files'))
}

export function getWatchDir(): string {
  return ensureDir(path.resolve(WATCH_DIR))
}

export function getReimbursementExportDir(): string {
  return ensureDir(path.join(getDataRootDir(), 'exports', 'reimbursement'))
}
