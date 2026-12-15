import chokidar, { type FSWatcher } from 'chokidar'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { basename, extname, join, normalize } from 'node:path'
import type { Database } from 'better-sqlite3'
import type {
  ArchiveBatchImportResult,
  ArchiveDropImportItem,
  ArchiveImportWatcherLog,
  ArchiveImportWatcherStatus
} from '../../shared/archiveTypes'
import { isIsolatedDevelopment } from '../config/developmentIsolation'
import {
  archiveImportFailedFolder,
  archiveImportFolder,
  archiveImportSucceededFolder,
  archiveOriginalsRoot,
  businessImportRoot,
  dataOutputRoot,
  dataRoot,
  desktopInstallRoot,
  salaryOutputRoot
} from '../config/paths'
import { getDatabase } from '../db/connection'
import { readUnitSettings } from './unitSettings'
import {
  ARCHIVE_MAX_ORIGINAL_BYTES,
  detectArchiveImageFormat
} from './archiveStorage'
import { ensureArchiveUnit, importArchiveBatchFiles } from './archiveService'
import { getArchiveOcrEngineStatus, runArchivePageOcr } from './archiveOcrService'
import { autoMatchArchivePageRows } from './archiveAutoMatchService'

const WATCHER_SETTING_KEY = 'local.archive-watcher-enabled'
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png'])
const MAX_RECENT_LOGS = 80

let watcher: FSWatcher | null = null
let watcherEnabled = true
const processingPaths = new Set<string>()
const pipelineQueue: Array<() => Promise<void>> = []
let pipelineRunning = false
const recentLogs: ArchiveImportWatcherLog[] = []

function getForbiddenOriginalRoots(): string[] {
  return [
    dataRoot,
    businessImportRoot,
    salaryOutputRoot,
    dataOutputRoot,
    desktopInstallRoot,
    archiveImportFolder
  ]
}

function pushWatcherLog(entry: Omit<ArchiveImportWatcherLog, 'id' | 'createdAt'>): void {
  recentLogs.unshift({
    id: randomUUID(),
    ...entry,
    createdAt: new Date().toISOString()
  })
  if (recentLogs.length > MAX_RECENT_LOGS) {
    recentLogs.length = MAX_RECENT_LOGS
  }
}

function uniqueTargetPath(targetDir: string, fileName: string): string {
  mkdirSync(targetDir, { recursive: true })
  const ext = extname(fileName)
  const stem = basename(fileName, ext)
  let candidate = join(targetDir, fileName)
  let idx = 2
  while (existsSync(candidate)) {
    candidate = join(targetDir, `${stem}(${idx})${ext}`)
    idx += 1
  }
  return candidate
}

function moveToSubfolder(filePath: string, targetDir: string): string | null {
  try {
    if (!existsSync(filePath)) return null
    const dest = uniqueTargetPath(targetDir, basename(filePath))
    renameSync(filePath, dest)
    return dest
  } catch {
    return null
  }
}

function defaultAutoBatchId(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d} 自动采集`
}

function parseTrailingPageNo(fileName: string): number | undefined {
  const stem = fileName.replace(/\.[^.]+$/, '')
  const match = stem.match(/(?:^|[^\d])(\d{1,4})$/)
  if (!match) return undefined
  const num = Number(match[1])
  return Number.isInteger(num) && num > 0 ? num : undefined
}

function resolveNextFreePageNo(db: Database, unitId: string, batchId: string, preferred?: number): number {
  const used = new Set(
    db
      .prepare<[string, string], { page_no: number }>(
        'SELECT page_no FROM archive_pages WHERE unit_id = ? AND batch_id = ?'
      )
      .all(unitId, batchId)
      .map((r) => r.page_no)
  )
  if (preferred && preferred > 0 && !used.has(preferred)) return preferred
  let maxNo = 0
  for (const n of used) {
    if (n > maxNo) maxNo = n
  }
  return maxNo + 1
}

function enqueuePipelineTask(task: () => Promise<void>): void {
  pipelineQueue.push(task)
  if (pipelineRunning) return
  void drainPipelineQueue()
}

async function drainPipelineQueue(): Promise<void> {
  if (pipelineRunning) return
  pipelineRunning = true
  try {
    while (pipelineQueue.length > 0) {
      const next = pipelineQueue.shift()
      if (!next) continue
      try {
        await next()
      } catch (error) {
        console.warn('[archive-watcher] 后台流水线任务异常', error)
      }
    }
  } finally {
    pipelineRunning = false
  }
}

/** 导入成功后串行触发离线 OCR + 划掉检测 + 全校自动匹配。 */
export async function runAutoOcrAndMatchForPage(
  db: Database,
  originalsRoot: string,
  input: {
    unitId: string
    unitKey: string
    pageId: string
    actor: string
    forbiddenRoots?: readonly string[]
  }
): Promise<{ ocrRan: boolean; ocrError?: string }> {
  const ocrStatus = getArchiveOcrEngineStatus()
  if (!ocrStatus.available) {
    return { ocrRan: false }
  }
  try {
    await runArchivePageOcr(db, originalsRoot, {
      unitId: input.unitId,
      pageId: input.pageId,
      actor: input.actor,
      forbiddenRoots: input.forbiddenRoots
    })
    autoMatchArchivePageRows(db, input.unitId, input.pageId, input.unitKey, input.actor)
    return { ocrRan: true }
  } catch (error) {
    return { ocrRan: false, ocrError: error instanceof Error ? error.message : String(error) }
  }
}

async function resolveWatcherUnit(): Promise<{ db: Database; unitId: string; unitKey: string } | null> {
  const [database, unitSettings] = await Promise.all([getDatabase(), readUnitSettings()])
  const unitKey = String(unitSettings.unitImportCode || unitSettings.unitFullName || '').trim()
  if (!unitKey) return null
  const unit = ensureArchiveUnit(database as Database, unitKey)
  return { db: database as Database, unitId: unit.unitId, unitKey: unit.unitKey }
}

/** 处理单个落盘原图文件（可由监听器或手动扫描复用，纯测试亦可注入目录与库）。 */
export async function processWatchedArchiveImageFile(
  filePath: string,
  options?: {
    db?: Database
    unitId?: string
    unitKey?: string
    originalsRoot?: string
    succeededFolder?: string
    failedFolder?: string
    forbiddenRoots?: readonly string[]
    batchId?: string
    actor?: string
    runOcr?: boolean
  }
): Promise<{ status: 'imported' | 'deduplicated' | 'failed'; pageId?: string; message: string }> {
  const fileName = basename(filePath)
  const ext = extname(fileName).toLowerCase()
  const succeededDir = options?.succeededFolder ?? archiveImportSucceededFolder
  const failedDir = options?.failedFolder ?? archiveImportFailedFolder
  const originalsDir = options?.originalsRoot ?? archiveOriginalsRoot
  const forbidden = options?.forbiddenRoots ?? getForbiddenOriginalRoots()
  const actor = options?.actor ?? '目录自动采集'

  if (!ALLOWED_IMAGE_EXTS.has(ext)) {
    const message = `不支持的文件格式（仅接受 JPG/PNG）：${fileName}`
    moveToSubfolder(filePath, failedDir)
    pushWatcherLog({ fileName, status: 'failed', message })
    return { status: 'failed', message }
  }

  try {
    if (!existsSync(filePath)) {
      return { status: 'failed', message: '文件已不存在' }
    }
    const st = statSync(filePath)
    if (!st.isFile() || st.size <= 0) {
      const message = '文件为空或不可读取'
      moveToSubfolder(filePath, failedDir)
      pushWatcherLog({ fileName, status: 'failed', message })
      return { status: 'failed', message }
    }
    if (st.size > ARCHIVE_MAX_ORIGINAL_BYTES) {
      const message = `原图超过 12 MiB 上限（${(st.size / 1024 / 1024).toFixed(1)} MiB）`
      moveToSubfolder(filePath, failedDir)
      pushWatcherLog({ fileName, status: 'failed', message })
      return { status: 'failed', message }
    }

    const bytes = readFileSync(filePath)
    // 严格魔数校验（防止伪造扩展名）
    detectArchiveImageFormat(bytes)

    let db = options?.db
    let unitId = options?.unitId
    let unitKey = options?.unitKey
    if (!db || !unitId || !unitKey) {
      const resolved = await resolveWatcherUnit()
      if (!resolved) {
        const message = '尚未配置「单位设置」，暂无法自动归档原件（文件保留在待导入目录）'
        pushWatcherLog({ fileName, status: 'failed', message })
        return { status: 'failed', message }
      }
      db = resolved.db
      unitId = resolved.unitId
      unitKey = resolved.unitKey
    }

    const batchId = options?.batchId?.trim() || defaultAutoBatchId()
    const pageNo = resolveNextFreePageNo(db, unitId, batchId, parseTrailingPageNo(fileName))
    const imported = importArchiveBatchFiles(db, originalsDir, {
      unitId,
      batchId,
      actor,
      forbiddenRoots: forbidden,
      files: [{ fileName, pageNo, bytes }]
    })

    const item = imported.items[0]
    if (!item || item.status === 'failed') {
      const message = item?.message || '归档原件落盘失败'
      moveToSubfolder(filePath, failedDir)
      pushWatcherLog({ fileName, batchId, status: 'failed', message })
      return { status: 'failed', message }
    }

    moveToSubfolder(filePath, succeededDir)
    const status = item.deduplicated ? 'deduplicated' : 'imported'
    const baseMsg = item.deduplicated
      ? `SHA-256 自动去重，已归档至「${batchId}」第 ${item.pageNo} 页`
      : `已自动入库「${batchId}」第 ${item.pageNo} 页`

    let fullMsg = baseMsg
    if (item.pageId && options?.runOcr !== false) {
      const ocrRes = await runAutoOcrAndMatchForPage(db, originalsDir, {
        unitId,
        unitKey,
        pageId: item.pageId,
        actor,
        forbiddenRoots: forbidden
      })
      if (ocrRes.ocrRan) {
        fullMsg = `${baseMsg}，并已完成离线识别与自动匹配`
      } else if (ocrRes.ocrError) {
        fullMsg = `${baseMsg}（离线识别失败：${ocrRes.ocrError}）`
      }
    }

    pushWatcherLog({ fileName, batchId, pageId: item.pageId, status, message: fullMsg })
    return { status, pageId: item.pageId, message: fullMsg }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    moveToSubfolder(filePath, failedDir)
    pushWatcherLog({ fileName, status: 'failed', message })
    return { status: 'failed', message }
  }
}

function handleDetectedFile(filePath: string): void {
  const key = normalize(filePath).toLowerCase()
  const base = basename(filePath)
  if (base.startsWith('.') || base.startsWith('~$')) return
  const ext = extname(base).toLowerCase()
  if (!ALLOWED_IMAGE_EXTS.has(ext)) return
  if (processingPaths.has(key)) return
  processingPaths.add(key)

  enqueuePipelineTask(async () => {
    try {
      await processWatchedArchiveImageFile(filePath)
    } finally {
      processingPaths.delete(key)
    }
  })
}

async function readWatcherEnabledSetting(): Promise<boolean> {
  try {
    const db = (await getDatabase()) as Database
    const row = db
      .prepare<[string], { value: string }>('SELECT value FROM app_settings WHERE key = ?')
      .get(WATCHER_SETTING_KEY)
    if (!row) return true
    return row.value !== '0' && row.value !== 'false'
  } catch {
    return true
  }
}

async function writeWatcherEnabledSetting(enabled: boolean): Promise<void> {
  const db = (await getDatabase()) as Database
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
  ).run(WATCHER_SETTING_KEY, enabled ? '1' : '0')
}

export async function startArchiveImportWatcher(): Promise<ArchiveImportWatcherStatus> {
  if (isIsolatedDevelopment()) {
    watcherEnabled = false
    return getArchiveWatcherStatus()
  }
  watcherEnabled = await readWatcherEnabledSetting()
  if (!watcherEnabled) {
    return getArchiveWatcherStatus()
  }
  mkdirSync(archiveImportFolder, { recursive: true })
  mkdirSync(archiveImportSucceededFolder, { recursive: true })
  mkdirSync(archiveImportFailedFolder, { recursive: true })

  if (!watcher) {
    watcher = chokidar.watch(archiveImportFolder, {
      depth: 0,
      ignoreInitial: false,
      awaitWriteFinish: {
        stabilityThreshold: 600,
        pollInterval: 150
      }
    })
    watcher.on('add', (filePath: string) => handleDetectedFile(filePath))
    watcher.on('error', (error: unknown) => {
      console.warn('[archive-watcher] 目录监听异常', error)
    })
  }
  return getArchiveWatcherStatus()
}

export async function stopArchiveImportWatcher(): Promise<void> {
  if (!watcher) return
  const current = watcher
  watcher = null
  await current.close().catch(() => undefined)
}

export async function setArchiveWatcherEnabled(enabled: boolean): Promise<ArchiveImportWatcherStatus> {
  watcherEnabled = Boolean(enabled)
  await writeWatcherEnabledSetting(watcherEnabled)
  if (watcherEnabled) {
    return startArchiveImportWatcher()
  }
  await stopArchiveImportWatcher()
  return getArchiveWatcherStatus()
}

export async function scanArchiveWatchFolderNow(): Promise<{
  queuedCount: number
  status: ArchiveImportWatcherStatus
}> {
  mkdirSync(archiveImportFolder, { recursive: true })
  mkdirSync(archiveImportSucceededFolder, { recursive: true })
  mkdirSync(archiveImportFailedFolder, { recursive: true })

  let queuedCount = 0
  for (const entry of readdirSync(archiveImportFolder, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const ext = extname(entry.name).toLowerCase()
    if (!ALLOWED_IMAGE_EXTS.has(ext)) continue
    const full = join(archiveImportFolder, entry.name)
    handleDetectedFile(full)
    queuedCount += 1
  }
  return { queuedCount, status: getArchiveWatcherStatus() }
}

export function getArchiveWatcherStatus(): ArchiveImportWatcherStatus {
  return {
    enabled: watcherEnabled,
    running: Boolean(watcher),
    folderPath: archiveImportFolder,
    succeededFolderPath: archiveImportSucceededFolder,
    failedFolderPath: archiveImportFailedFolder,
    processingCount: processingPaths.size + (pipelineRunning ? 1 : 0),
    queueLength: pipelineQueue.length,
    recentLogs: recentLogs.slice(0, 30)
  }
}

/** 支持从界面直接拖入图片批量入库，并自动顺序排队 OCR + 自动匹配本校教师。 */
export async function importDroppedArchiveImages(
  db: Database,
  originalsRoot: string,
  input: {
    unitId: string
    unitKey: string
    batchId: string
    actor: string
    items: ArchiveDropImportItem[]
    forbiddenRoots?: readonly string[]
    autoRunOcr?: boolean
  }
): Promise<ArchiveBatchImportResult> {
  const batchId = String(input.batchId ?? '').trim() || defaultAutoBatchId()
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('请至少拖入一张 JPEG 或 PNG 图片。')
  }

  const usedPages = new Set(
    db
      .prepare<[string, string], { page_no: number }>(
        'SELECT page_no FROM archive_pages WHERE unit_id = ? AND batch_id = ?'
      )
      .all(input.unitId, batchId)
      .map((r) => r.page_no)
  )
  let nextPage = usedPages.size ? Math.max(...usedPages) + 1 : 1

  const files = input.items.map((item) => {
    const cleanB64 = String(item.base64 ?? '').replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
    const bytes = Buffer.from(cleanB64, 'base64')
    const preferred = parseTrailingPageNo(item.fileName)
    let pageNo: number
    if (preferred && !usedPages.has(preferred)) {
      pageNo = preferred
    } else {
      while (usedPages.has(nextPage)) nextPage += 1
      pageNo = nextPage
      nextPage += 1
    }
    usedPages.add(pageNo)
    return { fileName: item.fileName, pageNo, bytes }
  })

  const result = importArchiveBatchFiles(db, originalsRoot, {
    unitId: input.unitId,
    batchId,
    actor: input.actor,
    forbiddenRoots: input.forbiddenRoots,
    files
  })

  if (input.autoRunOcr !== false && getArchiveOcrEngineStatus().available) {
    for (const item of result.items) {
      if (item.status === 'imported' && item.pageId) {
        const targetPageId = item.pageId
        enqueuePipelineTask(async () => {
          await runAutoOcrAndMatchForPage(db, originalsRoot, {
            unitId: input.unitId,
            unitKey: input.unitKey,
            pageId: targetPageId,
            actor: input.actor,
            forbiddenRoots: input.forbiddenRoots
          })
        })
      }
    }
  }

  return result
}
