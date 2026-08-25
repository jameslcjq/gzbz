import fs from 'node:fs'
import { createWriteStream } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import AdmZip from 'adm-zip'
import { closeDb, getDb } from '../db/client'
import { getBusinessImportRootDir, getDataRootDir, getDatabasePath, getWatchDir } from '../paths'
import { dataOutputRoot, salaryOutputRoot } from '../../config/paths'
import { isInsideOrEqual } from '../security/paths'
import { getSetting, setSetting } from './settingsService'
import { getDatabase } from '../../db/connection'
import { BUSINESS_BACKUP_ZIP_LIMITS, visitSafeZip } from '../../security/safeZip'

export interface GlobalBackupResult {
  filePath: string
  backupDir: string
  fileName: string
  fileCount: number
  sizeBytes: number
  warnings: string[]
}

export interface DatabaseBackupResult {
  filePath: string
  backupDir: string
  fileName: string
  sizeBytes: number
  auto: boolean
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

function timestampForFileName(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function getCurrentUnitIdentity(): UnitIdentity {
  const payrollUnit = unitFromPayrollSettingsValue(getSetting('unit'))
  if (payrollUnit.unitName || payrollUnit.unitCode || payrollUnit.unitShort) return payrollUnit
  return {
    unitName: getSetting('unit_name').trim(),
    unitCode: getSetting('unit_code').trim(),
    unitShort: getSetting('unit_short').trim(),
  }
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

export function getGlobalBackupDir(): string {
  const dir = path.join(getDataRootDir(), 'backups')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getDatabaseBackupDir(): string {
  const dir = path.join(getGlobalBackupDir(), 'database')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

function dateKey(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function normalizeZipPath(value: string): string {
  return value.split(path.sep).join('/')
}

async function backupDatabase(snapshotPath: string) {
  const db = getDb()
  if (typeof db.backup === 'function') {
    await db.backup(snapshotPath)
    return
  }

  db.pragma('wal_checkpoint(FULL)')
  fs.copyFileSync(getDatabasePath(), snapshotPath)
}

export async function createDatabaseBackup(auto = false): Promise<DatabaseBackupResult> {
  const backupDir = getDatabaseBackupDir()
  const stamp = timestampForFileName()
  const fileName = `工资报账统一数据库${auto ? '自动' : ''}备份_${stamp}.db`
  const filePath = path.join(backupDir, fileName)

  await mkdir(backupDir, { recursive: true })
  await backupDatabase(filePath)

  const backupStat = await stat(filePath)
  return {
    filePath,
    backupDir,
    fileName,
    sizeBytes: backupStat.size,
    auto,
  }
}

async function pruneOldDatabaseBackups(maxKeep = 30) {
  const backupDir = getDatabaseBackupDir()
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(backupDir, { withFileTypes: true })
  } catch {
    return
  }

  const files = entries
    .filter((entry) => entry.isFile() && /^工资报账统一数据库.*备份_.*\.db$/i.test(entry.name))
    .map((entry) => {
      const filePath = path.join(backupDir, entry.name)
      let mtimeMs = 0
      try {
        mtimeMs = fs.statSync(filePath).mtimeMs
      } catch {
        // ignore unreadable entry
      }
      return { filePath, mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)

  for (const item of files.slice(maxKeep)) {
    await rm(item.filePath, { force: true })
  }
}

export async function runAutoDatabaseBackup(): Promise<DatabaseBackupResult | null> {
  const enabled = String(getSetting('auto_db_backup_enabled') || '1').trim()
  if (enabled === '0' || enabled.toLowerCase() === 'false') return null

  const today = dateKey()
  if (getSetting('auto_db_backup_last_date') === today) return null

  const result = await createDatabaseBackup(true)
  setSetting('auto_db_backup_enabled', '1')
  setSetting('auto_db_backup_last_date', today)
  await pruneOldDatabaseBackups()
  return result
}

function shouldSkipDataRootEntry(absPath: string, backupDir: string) {
  const name = path.basename(absPath).toLowerCase()
  if ([UNIFIED_DATABASE_BACKUP_NAME, `${UNIFIED_DATABASE_BACKUP_NAME}-wal`, `${UNIFIED_DATABASE_BACKUP_NAME}-shm`].includes(name)) return true
  if (isInsideOrEqual(absPath, backupDir)) return true
  if (name === 'license') return true
  return false
}

function addFile(zip: AdmZip, sourcePath: string, zipPath: string) {
  const dir = normalizeZipPath(path.dirname(zipPath))
  zip.addLocalFile(sourcePath, dir === '.' ? '' : dir, path.basename(zipPath))
}

function addPathRecursive(
  zip: AdmZip,
  sourcePath: string,
  zipRoot: string,
  options: { backupDir: string; skipDataRootRules?: boolean },
  stats: { fileCount: number; warnings: string[] },
) {
  if (!fs.existsSync(sourcePath)) return
  if (options.skipDataRootRules && shouldSkipDataRootEntry(sourcePath, options.backupDir)) return

  let sourceStat: fs.Stats
  try {
    sourceStat = fs.statSync(sourcePath)
  } catch (error: any) {
    stats.warnings.push(`无法读取：${sourcePath}（${error?.message || '未知错误'}）`)
    return
  }

  if (sourceStat.isDirectory()) {
    let entries: string[]
    try {
      entries = fs.readdirSync(sourcePath)
    } catch (error: any) {
      stats.warnings.push(`无法读取目录：${sourcePath}（${error?.message || '未知错误'}）`)
      return
    }
    for (const entry of entries) {
      addPathRecursive(
        zip,
        path.join(sourcePath, entry),
        path.join(zipRoot, entry),
        options,
        stats,
      )
    }
    return
  }

  if (!sourceStat.isFile()) return
  try {
    addFile(zip, sourcePath, zipRoot)
    stats.fileCount += 1
  } catch (error: any) {
    stats.warnings.push(`无法加入文件：${sourcePath}（${error?.message || '未知错误'}）`)
  }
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

function copyDataRestoreContents(sourceDataDir: string, targetDataDir: string): number {
  if (!fs.existsSync(sourceDataDir)) return 0
  let count = 0
  for (const entry of fs.readdirSync(sourceDataDir)) {
    const lower = entry.toLowerCase()
    if ([UNIFIED_DATABASE_BACKUP_NAME, `${UNIFIED_DATABASE_BACKUP_NAME}-wal`, `${UNIFIED_DATABASE_BACKUP_NAME}-shm`, 'backups', 'license'].includes(lower)) continue
    count += copyRecursive(path.join(sourceDataDir, entry), path.join(targetDataDir, entry))
  }
  return count
}

function copyWatchRestoreContents(sourceWatchRoot: string, targetWatchDir: string): number {
  if (!fs.existsSync(sourceWatchRoot)) return 0
  const entries = fs.readdirSync(sourceWatchRoot)
  if (entries.length === 1) {
    const only = path.join(sourceWatchRoot, entries[0])
    if (fs.existsSync(only) && fs.statSync(only).isDirectory()) {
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

export async function createGlobalBackup(): Promise<GlobalBackupResult> {
  const dataRoot = getDataRootDir()
  const importRoot = getBusinessImportRootDir()
  const watchDir = getWatchDir()
  const backupDir = getGlobalBackupDir()
  const stamp = timestampForFileName()
  const fileName = `工资报账全部备份_${stamp}.zip`
  const filePath = path.join(backupDir, fileName)
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'fpgl-backup-'))
  const dbSnapshotPath = path.join(tempDir, UNIFIED_DATABASE_BACKUP_NAME)
  const zip = new AdmZip()
  const resultStats = { fileCount: 0, warnings: [] as string[] }

  try {
    await backupDatabase(dbSnapshotPath)
    addFile(zip, dbSnapshotPath, `data/${UNIFIED_DATABASE_BACKUP_NAME}`)
    resultStats.fileCount += 1

    addPathRecursive(zip, dataRoot, 'data', { backupDir, skipDataRootRules: true }, resultStats)

    if (!isInsideOrEqual(importRoot, dataRoot)) {
      addPathRecursive(
        zip,
        importRoot,
        path.join('import', path.basename(importRoot)),
        { backupDir, skipDataRootRules: false },
        resultStats,
      )
    }

    if (!isInsideOrEqual(watchDir, dataRoot) && !isInsideOrEqual(watchDir, importRoot)) {
      addPathRecursive(
        zip,
        watchDir,
        path.join('watch', path.basename(watchDir)),
        { backupDir, skipDataRootRules: false },
        resultStats,
      )
    }

    // 工资数据（月结归档）与数据输出为顶层目录，不在 dataRoot 内，需单独纳入备份。
    if (fs.existsSync(salaryOutputRoot)) {
      addPathRecursive(
        zip,
        salaryOutputRoot,
        path.join('salary-output', path.basename(salaryOutputRoot)),
        { backupDir, skipDataRootRules: false },
        resultStats,
      )
    }
    if (fs.existsSync(dataOutputRoot)) {
      addPathRecursive(
        zip,
        dataOutputRoot,
        path.join('data-output', path.basename(dataOutputRoot)),
        { backupDir, skipDataRootRules: false },
        resultStats,
      )
    }

    zip.addFile(
      'manifest.json',
      Buffer.from(JSON.stringify({
        app: '工资报账系统',
        database: 'unified',
        createdAt: new Date().toISOString(),
        unit: getCurrentUnitIdentity(),
        dataRoot,
        importRoot,
        watchDir,
        databasePath: getDatabasePath(),
        fileCount: resultStats.fileCount,
        warnings: resultStats.warnings,
      }, null, 2), 'utf8'),
    )

    await mkdir(backupDir, { recursive: true })
    await new Promise<void>((resolve, reject) => {
      zip.writeZip(filePath, (error) => error ? reject(error) : resolve())
    })

    const backupStat = await stat(filePath)
    return {
      filePath,
      backupDir,
      fileName,
      fileCount: resultStats.fileCount,
      sizeBytes: backupStat.size,
      warnings: resultStats.warnings,
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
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

    const restoredDataCount = copyDataRestoreContents(path.join(extractRoot, 'data'), getDataRootDir())
    const restoredImportCount = copyWatchRestoreContents(path.join(extractRoot, 'import'), getBusinessImportRootDir())
    const restoredWatchCount = copyWatchRestoreContents(path.join(extractRoot, 'watch'), getWatchDir())
    const restoredSalaryOutputCount = copyWatchRestoreContents(
      path.join(extractRoot, 'salary-output'),
      salaryOutputRoot,
    )
    const restoredDataOutputCount = copyWatchRestoreContents(
      path.join(extractRoot, 'data-output'),
      dataOutputRoot,
    )
    replaceDatabaseFromSnapshot(path.join(extractRoot, 'data', UNIFIED_DATABASE_BACKUP_NAME))
    await getDatabase()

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
