import { SYNC_PACKAGE_EXTENSION } from './protocol'
import type { SyncBaselineChunk } from './runtime'

export const SYNC_PACKAGE_FILE_PREFIX = '工资交换包-'
const BASELINE_FILE_PREFIX = `${SYNC_PACKAGE_FILE_PREFIX}baseline-`
const INCREMENTAL_FILE_PREFIX = `${SYNC_PACKAGE_FILE_PREFIX}inc-`

export function baselineSyncPackageFileName(
  chunk: SyncBaselineChunk,
  packageId: string
): string {
  return `${BASELINE_FILE_PREFIX}${chunk.baselineId}-${String(chunk.chunkIndex).padStart(6, '0')}-of-${String(chunk.chunkCount).padStart(6, '0')}-${packageId}${SYNC_PACKAGE_EXTENSION}`
}

export function incrementalSyncPackageFileName(
  nodeId: string,
  firstSequence: number,
  lastSequence: number,
  packageId: string
): string {
  return `${INCREMENTAL_FILE_PREFIX}${nodeId}-${firstSequence}-${lastSequence}-${packageId}${SYNC_PACKAGE_EXTENSION}`
}

/** 只识别新统一同步包；相同扩展名的旧工资摆渡包不会进入新协议解析。 */
export function isUnifiedSyncPackageFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase()
  return (
    (fileName.startsWith(BASELINE_FILE_PREFIX) || fileName.startsWith(INCREMENTAL_FILE_PREFIX)) &&
    lower.endsWith(SYNC_PACKAGE_EXTENSION)
  )
}

export function ownIncrementalPackageLastSequence(
  fileName: string,
  nodeId: string
): number | undefined {
  const prefix = `${INCREMENTAL_FILE_PREFIX}${nodeId}-`
  if (!fileName.startsWith(prefix)) return undefined
  const match = fileName
    .slice(prefix.length)
    .match(new RegExp(`^(\\d+)-(\\d+)-[^.]+\\${SYNC_PACKAGE_EXTENSION}$`, 'i'))
  if (!match) return undefined
  const lastSequence = Number(match[2])
  return Number.isSafeInteger(lastSequence) && lastSequence >= 0
    ? lastSequence
    : undefined
}
