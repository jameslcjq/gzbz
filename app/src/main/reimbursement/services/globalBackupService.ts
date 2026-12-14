import { guardArchiveRestore } from '../../services/archiveRestoreGuard'
import fs from 'node:fs'
import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { app } from 'electron'
import { closeDb } from '../db/client'
import { getBusinessImportRootDir, getDataRootDir, getDatabasePath, getWatchDir } from '../paths'
import { dataOutputRoot, salaryOutputRoot } from '../../config/paths'
import { isInsideOrEqual } from '../security/paths'
import { getSetting } from './settingsService'
import { getDatabase } from '../../db/connection'
import { BUSINESS_BACKUP_ZIP_LIMITS, visitSafeZip } from '../../security/safeZip'
import {
  clearRestoreMaintenanceRequired,
  markBusinessDataRestored,
  markRestoreMaintenanceRequired
} from '../../services/restoreMarker'

export interface GlobalBackupResult {
  filePath: string
  backupDir: string
  fileName: string
  fileCount: number
  sizeBytes: number
  warnings: string[]
}


export interface UnitIdentity {
  unitName: string
  unitCode: string
  unitShort: string
}

const UNIFIED_DATABASE_BACKUP_NAME = 'salary-system.sqlite'

export interface RestoreGlobalBackupResult {
  filePath: string
  safetyBackupPath: string
  restoredFileCount: number
  currentUnit: UnitIdentity
  backupUnit: UnitIdentity
  backupCreatedAt?: string
}

function getCurrentUnitIdentity(): UnitIdentity {
  const payrollUnit = unitFromPayrollSettingsValue(getSetting('unit'))
  if (payrollUnit.unitName || payrollUnit.unitCode || payrollUnit.unitShort) return payrollUnit
  const direct = {
    unitName: getSetting('unit_name').trim(),
    unitCode: getSetting('unit_code').trim(),
    unitShort: getSetting('unit_short').trim(),
  }
  if (direct.unitName || direct.unitCode || direct.unitShort) return direct
  // 启动专用恢复阶段尚未调用 getDatabase()，直接以只读方式从本地数据库文件读取单位身份。
  const currentDbPath = path.join(getDataRootDir(), UNIFIED_DATABASE_BACKUP_NAME)
  if (fs.existsSync(currentDbPath) && fs.statSync(currentDbPath).isFile()) {
    try {
      return readUnitFromDatabaseFile(currentDbPath)
    } catch {
      return direct
    }
  }
  return direct
}

function unitFromPayrollSettingsValue(value: string): UnitIdentity {
  try {
    const parsed = JSON.parse(value || '{}') as Record<string, unknown>
    return {
      unitName: String(parsed.unitFullName || '').trim(),
      unitCode: String(parsed.unitImportCode || '').trim(),
      unitShort: String(parsed.unitShort || parsed.unitFullName || '').trim(),
    }
  } catch {
    return { unitName: '', unitCode: '', unitShort: '' }
  }
}

function normalizeUnitValue(value: string): string {
  return String(value || '').trim().replace(/\s+/g, '').toLowerCase()
}

function unitLabel(unit: UnitIdentity): string {
  const code = unit.unitCode ? `代码 ${unit.unitCode}` : '无单位代码'
  const name = unit.unitName || '无单位名称'
  return `${name}（${code}）`
}

function readUnitFromDatabaseFile(dbPath: string): UnitIdentity {
  const Database = require('better-sqlite3')
  const db = new Database(dbPath, { readonly: true })
  try {
    const rows = db.prepare(
      "SELECT key, value FROM app_settings WHERE key IN ('unit', 'unit_name', 'unit_code', 'unit_short')"
    ).all() as Array<{ key: string; value: string }>
    const values = Object.fromEntries(rows.map((row) => [row.key, String(row.value || '').trim()]))
    const payrollUnit = unitFromPayrollSettingsValue(values.unit || '')
    if (payrollUnit.unitName || payrollUnit.unitCode || payrollUnit.unitShort) return payrollUnit
    return {
      unitName: values.unit_name || '',
      unitCode: values.unit_code || '',
      unitShort: values.unit_short || '',
    }
  } finally {
    db.close()
  }
}

function unitFromManifest(manifest: any): UnitIdentity {
  const unit = manifest?.unit || {}
  return {
    unitName: String(unit.unitName || unit.unit_name || '').trim(),
    unitCode: String(unit.unitCode || unit.unit_code || '').trim(),
    unitShort: String(unit.unitShort || unit.unit_short || '').trim(),
  }
}

function mergeUnitIdentity(primary: UnitIdentity, fallback: UnitIdentity): UnitIdentity {
  return {
    unitName: primary.unitName || fallback.unitName,
    unitCode: primary.unitCode || fallback.unitCode,
    unitShort: primary.unitShort || fallback.unitShort,
  }
}

function assertSameUnit(currentUnit: UnitIdentity, backupUnit: UnitIdentity) {
  if (currentUnit.unitCode && backupUnit.unitCode) {
    if (normalizeUnitValue(currentUnit.unitCode) === normalizeUnitValue(backupUnit.unitCode)) return
    throw new Error(`单位不一致，禁止恢复。当前单位：${unitLabel(currentUnit)}；备份单位：${unitLabel(backupUnit)}`)
  }

  if (currentUnit.unitName && backupUnit.unitName) {
    if (normalizeUnitValue(currentUnit.unitName) === normalizeUnitValue(backupUnit.unitName)) return
    throw new Error(`单位不一致，禁止恢复。当前单位：${unitLabel(currentUnit)}；备份单位：${unitLabel(backupUnit)}`)
  }

  throw new Error(`无法确认同单位，禁止恢复。当前单位：${unitLabel(currentUnit)}；备份单位：${unitLabel(backupUnit)}`)
}

function assertZipTarget(root: string, entryName: string): string {
  const normalizedName = entryName.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalizedName || normalizedName.includes('\0')) throw new Error(`备份包存在非法路径：${entryName}`)
  const target = path.resolve(root, ...normalizedName.split('/'))
  if (!isInsideOrEqual(target, root)) throw new Error(`备份包存在越界路径：${entryName}`)
  return target
}

function copyRecursive(sourcePath: string, targetPath: string): number {
  const sourceStat = fs.statSync(sourcePath)
  if (sourceStat.isDirectory()) {
    fs.mkdirSync(targetPath, { recursive: true })
    let count = 0
    for (const entry of fs.readdirSync(sourcePath)) {
      count += copyRecursive(path.join(sourcePath, entry), path.join(targetPath, entry))
    }
    return count
  }

  if (!sourceStat.isFile()) return 0
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  fs.copyFileSync(sourcePath, targetPath)
  return 1
}

const LEGACY_DATA_RESTORE_EXCLUDED = new Set([
  UNIFIED_DATABASE_BACKUP_NAME.toLowerCase(),
  `${UNIFIED_DATABASE_BACKUP_NAME}-wal`.toLowerCase(),
  `${UNIFIED_DATABASE_BACKUP_NAME}-shm`.toLowerCase(),
  'backups',
  'license',
  'userdata',
  'temp',
  'debug'
])

function clearDirectoryEntries(targetDir: string, excludedLowerNames?: ReadonlySet<string>): void {
  if (!fs.existsSync(targetDir)) return
  for (const entry of fs.readdirSync(targetDir)) {
    if (excludedLowerNames?.has(entry.toLowerCase())) continue
    fs.rmSync(path.join(targetDir, entry), { recursive: true, force: true })
  }
}

function copyDataRestoreContents(sourceDataDir: string, targetDataDir: string): number {
  if (!fs.existsSync(sourceDataDir)) return 0
  clearDirectoryEntries(targetDataDir, LEGACY_DATA_RESTORE_EXCLUDED)
  let count = 0
  for (const entry of fs.readdirSync(sourceDataDir)) {
    const lower = entry.toLowerCase()
    if (LEGACY_DATA_RESTORE_EXCLUDED.has(lower)) continue
    count += copyRecursive(path.join(sourceDataDir, entry), path.join(targetDataDir, entry))
  }
  return count
}

const LEGACY_WRAPPER_DIR_NAMES = new Set([
  'import',
  'watch',
  'salary-output',
  'data-output',
  '数据导入',
  '数据导入2',
  '工资数据',
  '工资数据2',
  '数据输出',
  '数据输出2',
  '监控目录'
])

export function copyWatchRestoreContents(sourceWatchRoot: string, targetWatchDir: string): number {
  if (!fs.existsSync(sourceWatchRoot)) return 0
  const entries = fs.readdirSync(sourceWatchRoot)
  if (entries.length === 1) {
    const childName = entries[0]
    const only = path.join(sourceWatchRoot, childName)
    const targetBase = path.basename(path.resolve(targetWatchDir))
    const isWrapperDir =
      childName === targetBase || LEGACY_WRAPPER_DIR_NAMES.has(childName.toLowerCase())
    const isProtectedSubdir =
      childName === '已导入' ||
      childName === '导入失败' ||
      childName === '下载待识别' ||
      /^\d{4}-\d{2}$/.test(childName)
    if (!isProtectedSubdir && isWrapperDir && fs.existsSync(only) && fs.statSync(only).isDirectory()) {
      return copyRecursive(only, targetWatchDir)
    }
  }
  return copyRecursive(sourceWatchRoot, targetWatchDir)
}

function replaceDatabaseFromSnapshot(snapshotPath: string) {
  const targetDb = getDatabasePath()
  closeDb()
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${targetDb}${suffix}`, { force: true })
  }
  fs.mkdirSync(path.dirname(targetDb), { recursive: true })
  fs.copyFileSync(snapshotPath, targetDb)
}

/** 旧格式仅保留恢复；恢复前的安全快照统一使用当前备份格式。 */
async function createGlobalBackup(): Promise<GlobalBackupResult> {
  const { createFullBackupAtPath, getBackupFolder } = await import('../../services/backup')
  const backupDir = getBackupFolder()
  const result = await createFullBackupAtPath(path.join(backupDir, '恢复旧备份前-' + Date.now() + '.ljgzbackup'))
  return { filePath: result.filePath, fileName: result.fileName, backupDir,
    fileCount: result.includedFiles, sizeBytes: result.sizeBytes, warnings: [] }
}

export async function restoreGlobalBackup(filePath: string): Promise<RestoreGlobalBackupResult> {
  const sourcePath = path.resolve(String(filePath || ''))
  if (path.extname(sourcePath).toLowerCase() !== '.zip') throw new Error('请选择全部备份压缩包（.zip）')
  if (!fs.existsSync(sourcePath)) throw new Error('备份文件不存在')

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'fpgl-restore-'))
  const extractRoot = path.join(tempDir, 'extract')

  try {
    // 先在临时目录流式预检并解压；异常包不会进入内存，也不会触碰当前业务数据。
    await extractSafeBackupZip(sourcePath, extractRoot)
    const dbSnapshotPath = path.join(extractRoot, 'data', UNIFIED_DATABASE_BACKUP_NAME)
    if (!fs.existsSync(dbSnapshotPath) || !fs.statSync(dbSnapshotPath).isFile()) {
      throw new Error('备份包无效：缺少数据库快照')
    }
    const manifest = parseManifestFile(path.join(extractRoot, 'manifest.json'))
    const currentUnit = getCurrentUnitIdentity()
    const manifestUnit = unitFromManifest(manifest)
    // 当前版本清单已完整记录单位名称和代码，无需为它额外加载原生 SQLite 模块；
    // 只有历史包字段不完整时才回退到数据库取值。
    const backupUnit = manifestUnit.unitName && manifestUnit.unitCode
      ? manifestUnit
      : mergeUnitIdentity(manifestUnit, readUnitFromDatabaseFile(dbSnapshotPath))
    assertSameUnit(currentUnit, backupUnit)

    const safetyBackup = await createGlobalBackup()
    guardArchiveRestore(getDatabasePath(), dbSnapshotPath, safetyBackup.backupDir)
    // 必须在覆盖任何现有文件前留下恢复安全标记；写入失败则保持当前数据不动。
    markBusinessDataRestored()
    markRestoreMaintenanceRequired(safetyBackup.filePath, '旧备份恢复尚未完成，请使用恢复前安全备份处理。')

    let restoredDataCount: number
    let restoredImportCount: number
    let restoredWatchCount: number
    let restoredSalaryOutputCount: number
    let restoredDataOutputCount: number
    try {
      restoredDataCount = copyDataRestoreContents(path.join(extractRoot, 'data'), getDataRootDir())
      restoredImportCount = copyWatchRestoreContents(path.join(extractRoot, 'import'), getBusinessImportRootDir())
      restoredWatchCount = copyWatchRestoreContents(path.join(extractRoot, 'watch'), getWatchDir())
      restoredSalaryOutputCount = copyWatchRestoreContents(path.join(extractRoot, 'salary-output'), salaryOutputRoot)
      restoredDataOutputCount = copyWatchRestoreContents(path.join(extractRoot, 'data-output'), dataOutputRoot)
      replaceDatabaseFromSnapshot(path.join(extractRoot, 'data', UNIFIED_DATABASE_BACKUP_NAME))
      await getDatabase()
      clearRestoreMaintenanceRequired()
    } catch (restoreError) {
      const restoreMessage = restoreError instanceof Error ? restoreError.message : String(restoreError)
      try {
        const { restoreSafetyBackupAfterFailedRestore } = await import('../../services/backup')
        await restoreSafetyBackupAfterFailedRestore(safetyBackup.filePath)
        clearRestoreMaintenanceRequired()
      } catch (rollbackError) {
        const rollbackMessage = rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
        try {
          markRestoreMaintenanceRequired(safetyBackup.filePath, `旧备份恢复失败：${restoreMessage}；自动回滚失败：${rollbackMessage}`)
        } finally {
          setTimeout(() => app.exit(1), 500)
        }
        throw new Error(`恢复失败且自动回滚失败，程序已进入维护状态。安全备份：${safetyBackup.filePath}。${rollbackMessage}`)
      }
      const { normalRestartArguments } = await import('../../services/backup')
      setTimeout(() => { app.relaunch({ args: normalRestartArguments() }); app.exit(0) }, 200)
      throw new Error(`恢复失败，已使用恢复前安全备份自动还原当前数据：${restoreMessage}`)
    }

    return {
      filePath: sourcePath,
      safetyBackupPath: safetyBackup.filePath,
      restoredFileCount:
        restoredDataCount +
        restoredImportCount +
        restoredWatchCount +
        restoredSalaryOutputCount +
        restoredDataOutputCount +
        1,
      currentUnit,
      backupUnit,
      backupCreatedAt: manifest?.createdAt,
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

async function extractSafeBackupZip(sourcePath: string, extractRoot: string): Promise<void> {
  await visitSafeZip(sourcePath, '全部备份压缩包', BUSINESS_BACKUP_ZIP_LIMITS, async (entry, openStream) => {
    const target = assertZipTarget(extractRoot, entry.fileName)
    if (entry.isDirectory) {
      await mkdir(target, { recursive: true })
      return
    }
    await mkdir(path.dirname(target), { recursive: true })
    await pipeline(await openStream(), createWriteStream(target, { flags: 'wx' }))
  })
}

function parseManifestFile(filePath: string): any {
  if (!fs.existsSync(filePath)) return null
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}
