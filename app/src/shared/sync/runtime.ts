import type { SyncChange } from './changeLog'

export const SYNC_PAIRING_EXTENSION = '.ljgzpair'

export type SyncBaselineRole = 'authority' | 'receiver'
export type SyncBaselineStatus =
  | 'not-paired'
  | 'ready-to-export'
  | 'awaiting-baseline'
  | 'exported'
  | 'importing'
  | 'complete'

export interface SyncPairingOffer {
  format: 'laojiu.unified-sync.pairing'
  version: 1
  kind: 'offer'
  appVersion: string
  schemaVersion: number
  syncPairId: string
  authorityNodeId: string
  authorityName: string
  keyBase64: string
  createdAt: string
}

export interface SyncPairingResponse {
  format: 'laojiu.unified-sync.pairing'
  version: 1
  kind: 'response'
  appVersion: string
  schemaVersion: number
  syncPairId: string
  authorityNodeId: string
  receiverNodeId: string
  receiverName: string
  createdAt: string
}

export type SyncPairingFile = SyncPairingOffer | SyncPairingResponse

export interface SyncForeignReference {
  tableName: string
  syncUid: string
}

export interface SyncRowPayload {
  values: Record<string, unknown>
  references?: Record<string, SyncForeignReference>
}

export interface SyncBaselineRow {
  syncUid: string
  revision: number
  payload: SyncRowPayload
}

export interface SyncBaselineChunk {
  baselineId: string
  chunkIndex: number
  chunkCount: number
  tableName?: string
  rows: SyncBaselineRow[]
  resetTables?: string[]
}

export interface UnifiedSyncPayload {
  kind: 'baseline' | 'incremental'
  changes: SyncChange[]
  voidedSequences?: number[]
  baseline?: SyncBaselineChunk
  [extra: string]: unknown
}

export interface UnifiedSyncStatus {
  paired: boolean
  selfNodeId: string
  peerNodeId?: string
  syncPairId?: string
  baselineRole?: SyncBaselineRole
  baselineStatus: SyncBaselineStatus
  mediaPath?: string
  pendingChanges: number
  openConflicts: number
  lastSyncAt?: string
  lastSyncMessage?: string
}

export interface SyncPairingActionResult {
  ok: boolean
  canceled?: boolean
  message: string
  filePath?: string
  responsePath?: string
  status: UnifiedSyncStatus
}

export interface UnifiedSyncRunResult {
  receivedPackages: number
  receivedChanges: number
  skippedChanges: number
  sentPackages: number
  sentChanges: number
  conflicts: number
  failedPackages: number
  baselineChunksReceived: number
  baselineChunksSent: number
  deletedPackages: number
  warnings: string[]
  message: string
  status: UnifiedSyncStatus
}

export interface UnifiedSyncConflict {
  id: number
  tableName: string
  syncUid: string
  sourceNodeId: string
  sequence: number
  baseRevision: number
  localRevision: number
  status: string
  createdAt: string
  incomingOperation: 'insert' | 'update' | 'delete'
  localValues: Record<string, unknown>
  incomingValues: Record<string, unknown>
}
