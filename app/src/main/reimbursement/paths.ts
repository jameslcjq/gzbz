import fs from 'node:fs'
import path from 'node:path'
import { getDatabasePath as getUnifiedDatabasePath } from '../db/connection'
import {
  businessImportRoot,
  dataOutputRoot,
  dataRoot,
  desktopInstallRoot,
  getUniqueDataOutputPath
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
  // 报账业务导出统一落「数据输出」平铺目录（文件名自带业务标签+时间戳）。
  return ensureDir(path.resolve(dataOutputRoot))
}

/** 报账业务导出文件的落盘路径：「数据输出」平铺，重名自动加 (n)，不覆盖。 */
export function getUniqueReimbursementExportPath(fileName: string): string {
  getReimbursementExportDir()
  return getUniqueDataOutputPath(fileName)
}
