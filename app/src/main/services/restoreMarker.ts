import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 「本机恢复过业务数据」的标记。
 *
 * 恢复备份会把数据库换成旧版本：备份之后才记下的"补发已上传一体化"结果随之消失，
 * 而一体化里的补发是累加的、还在。标记写在 userData（不在任何备份包里），
 * 补发推送据此把恢复当月及以前的补发一律视为"结果不明"，转人工核实。
 */
const MARKER_FILE = 'last-business-restore.json'

type RestoreMarker = {
  restoredAt?: string
  syncRebuildRequired?: boolean
}

function markerPath(): string {
  return join(app.getPath('userData'), MARKER_FILE)
}

export function markBusinessDataRestored(at = new Date()): void {
  try {
    writeFileSync(markerPath(), JSON.stringify({
      restoredAt: at.toISOString(),
      syncRebuildRequired: true
    }), 'utf8')
  } catch (error) {
    console.warn('写入恢复标记失败', error)
  }
}

function readRestoreMarker(): RestoreMarker | null {
  try {
    const path = markerPath()
    if (!existsSync(path)) return null
    return JSON.parse(readFileSync(path, 'utf8')) as RestoreMarker
  } catch {
    return null
  }
}

export function isSyncRebuildRequiredAfterRestore(): boolean {
  return readRestoreMarker()?.syncRebuildRequired === true
}

export function clearSyncRebuildRequiredAfterRestore(): void {
  const marker = readRestoreMarker()
  if (!marker?.syncRebuildRequired) return
  writeFileSync(markerPath(), JSON.stringify({ ...marker, syncRebuildRequired: false }), 'utf8')
}

export function readLastBusinessRestoreAt(): Date | null {
  try {
    const parsed = readRestoreMarker()
    if (!parsed) return null
    const date = new Date(String(parsed.restoredAt ?? ''))
    return Number.isNaN(date.getTime()) ? null : date
  } catch {
    return null
  }
}
