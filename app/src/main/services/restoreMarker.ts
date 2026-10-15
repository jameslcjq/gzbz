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
  maintenance?: {
    requiredAt: string
    safetyBackupPath: string
    message: string
  }
}

function markerPath(): string {
  return join(app.getPath('userData'), MARKER_FILE)
}

export function markBusinessDataRestored(at = new Date()): void {
  writeFileSync(markerPath(), JSON.stringify({
    restoredAt: at.toISOString(),
    syncRebuildRequired: true
  }), 'utf8')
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
  const marker = readRestoreMarker()
  return marker?.syncRebuildRequired === true || (marker === null && existsSync(markerPath()))
}

export function clearSyncRebuildRequiredAfterRestore(): void {
  const marker = readRestoreMarker()
  if (!marker?.syncRebuildRequired) return
  writeFileSync(markerPath(), JSON.stringify({ ...marker, syncRebuildRequired: false }), 'utf8')
}

export function markRestoreMaintenanceRequired(
  safetyBackupPath: string,
  message: string,
  at = new Date()
): void {
  const marker = readRestoreMarker() ?? {}
  writeFileSync(markerPath(), JSON.stringify({
    ...marker,
    maintenance: { requiredAt: at.toISOString(), safetyBackupPath, message }
  }), 'utf8')
}

export function clearRestoreMaintenanceRequired(): void {
  const marker = readRestoreMarker()
  if (!marker?.maintenance) return
  const { maintenance: _maintenance, ...remaining } = marker
  writeFileSync(markerPath(), JSON.stringify(remaining), 'utf8')
}

export function readRestoreMaintenanceRequired(): RestoreMarker['maintenance'] | null {
  const marker = readRestoreMarker()
  if (marker?.maintenance) return marker.maintenance
  if (marker === null && existsSync(markerPath())) {
    return {
      requiredAt: new Date().toISOString(),
      safetyBackupPath: '请从备份目录人工选择最近的“恢复前全量备份”',
      message: '恢复安全标记无法读取，为避免错误放行，程序按维护状态处理。'
    }
  }
  return null
}

export function readLastBusinessRestoreAt(): Date | null {
  try {
    const parsed = readRestoreMarker()
    if (!parsed) {
      return existsSync(markerPath()) ? new Date(8_640_000_000_000_000) : null
    }
    const date = new Date(String(parsed.restoredAt ?? ''))
    return Number.isNaN(date.getTime()) ? null : date
  } catch {
    return null
  }
}
