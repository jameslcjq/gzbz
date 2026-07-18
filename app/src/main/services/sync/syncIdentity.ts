import { app, dialog, safeStorage } from 'electron'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, normalize } from 'node:path'
import { all, get, run, type DatabaseConnection } from '../../db/connection'
import { appDisplayName, getDataPath } from '../../config/paths'
import {
  SYNC_PROTOCOL_VERSION,
  SYNC_SCHEMA_VERSION,
  type LocalSyncIdentity
} from '../../../shared/sync/protocol'
import {
  SYNC_PAIRING_EXTENSION,
  type SyncBaselineRole,
  type SyncBaselineStatus,
  type SyncPairingActionResult,
  type SyncPairingFile,
  type SyncPairingOffer,
  type SyncPairingResponse,
  type UnifiedSyncStatus
} from '../../../shared/sync/runtime'

const KEY_DIR = getDataPath('sync', 'keys')
const MEDIA_SETTING_KEY = 'unified_sync_media_path'
const MEDIA_DIR_NAME = '老九数据同步'
const MEDIA_MARKER_NAME = 'laojiu-sync.json'

type SyncNodeRow = {
  node_id: string
  role: 'self' | 'peer'
  sync_pair_id: string | null
  display_name: string | null
  key_ref: string | null
}

export async function readSyncLocalState(
  database: DatabaseConnection,
  key: string
): Promise<string> {
  return (await get<{ value: string | null }>(
    database,
    `SELECT value FROM sync_local_state WHERE key = ?`,
    [key]
  ))?.value ?? ''
}

export async function writeSyncLocalState(
  database: DatabaseConnection,
  key: string,
  value: string
): Promise<void> {
  await run(
    database,
    `INSERT INTO sync_local_state (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, new Date().toISOString()]
  )
}

export async function ensureLocalSyncNode(database: DatabaseConnection): Promise<SyncNodeRow> {
  const existing = await get<SyncNodeRow>(
    database,
    `SELECT node_id, role, sync_pair_id, display_name, key_ref
     FROM sync_nodes WHERE role = 'self' LIMIT 1`
  )
  if (existing) return existing
  const nodeId = randomUUID()
  await run(
    database,
    `INSERT INTO sync_nodes
       (node_id, role, display_name, last_sequence, created_at, updated_at)
     VALUES (?, 'self', ?, 0, ?, ?)`,
    [nodeId, appDisplayName, new Date().toISOString(), new Date().toISOString()]
  )
  return {
    node_id: nodeId,
    role: 'self',
    sync_pair_id: null,
    display_name: appDisplayName,
    key_ref: null
  }
}

export async function getPeerSyncNode(database: DatabaseConnection): Promise<SyncNodeRow | undefined> {
  return get<SyncNodeRow>(
    database,
    `SELECT node_id, role, sync_pair_id, display_name, key_ref
     FROM sync_nodes WHERE role = 'peer' LIMIT 1`
  )
}

async function storePairingKey(key: Buffer, keyRef: string = randomUUID()): Promise<string> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统保险柜不可用，无法安全保存同步配对密钥')
  }
  await mkdir(KEY_DIR, { recursive: true })
  const encrypted = safeStorage.encryptString(key.toString('base64'))
  await writeFile(join(KEY_DIR, `${keyRef}.key`), encrypted)
  return keyRef
}

export async function readPairingKey(database: DatabaseConnection): Promise<Buffer> {
  const self = await ensureLocalSyncNode(database)
  if (!self.key_ref) throw new Error('本机尚未保存同步配对密钥，请重新完成配对')
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('当前系统保险柜不可用，无法读取同步配对密钥')
  }
  const encrypted = await readFile(join(KEY_DIR, `${self.key_ref}.key`))
  const key = Buffer.from(safeStorage.decryptString(encrypted), 'base64')
  if (key.length !== 32) throw new Error('同步配对密钥损坏，请重新完成配对')
  return key
}

function pairingFileName(kind: 'offer' | 'response'): string {
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)
  return `工资报账同步${kind === 'offer' ? '配对' : '配对回应'}-${stamp}${SYNC_PAIRING_EXTENSION}`
}

function assertPairingFile(value: unknown): asserts value is SyncPairingFile {
  if (!value || typeof value !== 'object') throw new Error('配对文件内容无效')
  const source = value as Record<string, unknown>
  const hasText = (key: string): boolean =>
    typeof source[key] === 'string' && String(source[key]).trim().length > 0
  if (
    source.format !== 'laojiu.unified-sync.pairing' ||
    source.version !== 1 ||
    (source.kind !== 'offer' && source.kind !== 'response') ||
    !hasText('appVersion') ||
    !Number.isInteger(source.schemaVersion) ||
    !hasText('syncPairId') ||
    !hasText('authorityNodeId') ||
    !hasText('createdAt') ||
    (
      source.kind === 'offer' &&
      (!hasText('authorityName') || !hasText('keyBase64'))
    ) ||
    (
      source.kind === 'response' &&
      (!hasText('receiverNodeId') || !hasText('receiverName'))
    )
  ) {
    throw new Error('不是有效的工资报账统一同步配对文件')
  }
}

function assertPairingVersion(file: SyncPairingFile): void {
  if (file.appVersion !== app.getVersion() || file.schemaVersion !== SYNC_SCHEMA_VERSION) {
    throw new Error(
      `两端版本不一致（配对文件 ${file.appVersion}/结构${file.schemaVersion}，本机 ${app.getVersion()}/结构${SYNC_SCHEMA_VERSION}），请先升级到同一版本`
    )
  }
}

export async function createSyncPairingOffer(
  database: DatabaseConnection
): Promise<SyncPairingActionResult> {
  const self = await ensureLocalSyncNode(database)
  const peer = await getPeerSyncNode(database)
  if (peer) throw new Error('本实例已经完成配对，不能重复创建配对关系')

  const picked = await dialog.showSaveDialog({
    title: '将同步配对文件保存到摆渡盘',
    defaultPath: pairingFileName('offer'),
    filters: [{ name: '工资报账同步配对文件', extensions: [SYNC_PAIRING_EXTENSION.slice(1)] }]
  })
  if (picked.canceled || !picked.filePath) {
    return {
      ok: false,
      canceled: true,
      message: '已取消创建配对文件',
      status: await getUnifiedSyncStatus(database)
    }
  }

  const pairId = randomUUID()
  const key = randomBytes(32)
  const keyRef = await storePairingKey(key)
  const offer: SyncPairingOffer = {
    format: 'laojiu.unified-sync.pairing',
    version: 1,
    kind: 'offer',
    appVersion: app.getVersion(),
    schemaVersion: SYNC_SCHEMA_VERSION,
    syncPairId: pairId,
    authorityNodeId: self.node_id,
    authorityName: self.display_name || appDisplayName,
    keyBase64: key.toString('base64'),
    createdAt: new Date().toISOString()
  }
  await writeFile(picked.filePath, JSON.stringify(offer, null, 2), 'utf-8')
  await run(
    database,
    `UPDATE sync_nodes
     SET sync_pair_id = ?, key_ref = ?, updated_at = ?
     WHERE node_id = ? AND role = 'self'`,
    [pairId, keyRef, new Date().toISOString(), self.node_id]
  )
  await writeSyncLocalState(database, 'baseline_role', 'authority')
  await writeSyncLocalState(database, 'baseline_status', 'ready-to-export')
  await writeSyncLocalState(database, 'pairing_status', 'awaiting-response')
  return {
    ok: true,
    message: '配对文件已生成。请在另一台客户端导入，随后把生成的配对回应文件带回本机导入。',
    filePath: picked.filePath,
    status: await getUnifiedSyncStatus(database)
  }
}

export async function importSyncPairingFile(
  database: DatabaseConnection
): Promise<SyncPairingActionResult> {
  const picked = await dialog.showOpenDialog({
    title: '选择同步配对文件',
    properties: ['openFile'],
    filters: [{ name: '工资报账同步配对文件', extensions: [SYNC_PAIRING_EXTENSION.slice(1)] }]
  })
  if (picked.canceled || !picked.filePaths[0]) {
    return {
      ok: false,
      canceled: true,
      message: '已取消导入配对文件',
      status: await getUnifiedSyncStatus(database)
    }
  }
  const filePath = picked.filePaths[0]
  const parsed = JSON.parse(await readFile(filePath, 'utf-8')) as unknown
  assertPairingFile(parsed)
  assertPairingVersion(parsed)
  const self = await ensureLocalSyncNode(database)

  if (parsed.kind === 'offer') {
    if (parsed.authorityNodeId === self.node_id) throw new Error('不能在创建配对文件的本机再次导入该文件')
    const existingPeer = await getPeerSyncNode(database)
    if (existingPeer && existingPeer.node_id !== parsed.authorityNodeId) {
      throw new Error('本实例已与其他节点配对，不能导入新的配对文件')
    }
    const key = Buffer.from(parsed.keyBase64, 'base64')
    if (key.length !== 32) throw new Error('配对文件中的密钥无效')
    const keyRef = await storePairingKey(key, self.key_ref || undefined)
    await run(database, 'BEGIN TRANSACTION')
    try {
      await run(
        database,
        `UPDATE sync_nodes
         SET sync_pair_id = ?, key_ref = ?, updated_at = ?
         WHERE node_id = ? AND role = 'self'`,
        [parsed.syncPairId, keyRef, new Date().toISOString(), self.node_id]
      )
      await run(
        database,
        `INSERT INTO sync_nodes
           (node_id, role, sync_pair_id, display_name, paired_at, created_at, updated_at)
         VALUES (?, 'peer', ?, ?, ?, ?, ?)
         ON CONFLICT(node_id) DO UPDATE SET
           sync_pair_id = excluded.sync_pair_id,
           display_name = excluded.display_name,
           paired_at = excluded.paired_at,
           updated_at = excluded.updated_at`,
        [
          parsed.authorityNodeId,
          parsed.syncPairId,
          parsed.authorityName,
          new Date().toISOString(),
          new Date().toISOString(),
          new Date().toISOString(),
          new Date().toISOString()
        ]
      )
      await writeSyncLocalState(database, 'baseline_role', 'receiver')
      await writeSyncLocalState(database, 'baseline_status', 'awaiting-baseline')
      await writeSyncLocalState(database, 'pairing_status', 'paired')
      await run(database, 'COMMIT')
    } catch (error) {
      await run(database, 'ROLLBACK').catch(() => undefined)
      throw error
    }

    const response: SyncPairingResponse = {
      format: 'laojiu.unified-sync.pairing',
      version: 1,
      kind: 'response',
      appVersion: app.getVersion(),
      schemaVersion: SYNC_SCHEMA_VERSION,
      syncPairId: parsed.syncPairId,
      authorityNodeId: parsed.authorityNodeId,
      receiverNodeId: self.node_id,
      receiverName: self.display_name || appDisplayName,
      createdAt: new Date().toISOString()
    }
    const responsePath = join(dirname(filePath), pairingFileName('response'))
    await writeFile(responsePath, JSON.stringify(response, null, 2), 'utf-8')
    return {
      ok: true,
      message: '本机已配对，配对回应文件已生成。请带回原客户端导入，然后两端分别选择同一个摆渡盘目录。',
      filePath,
      responsePath,
      status: await getUnifiedSyncStatus(database)
    }
  }

  if (parsed.authorityNodeId !== self.node_id) {
    throw new Error('该配对回应文件不属于本机')
  }
  if (self.sync_pair_id !== parsed.syncPairId) {
    throw new Error('配对回应编号与本机创建的配对关系不一致')
  }
  await run(
    database,
    `INSERT INTO sync_nodes
       (node_id, role, sync_pair_id, display_name, paired_at, created_at, updated_at)
     VALUES (?, 'peer', ?, ?, ?, ?, ?)
     ON CONFLICT(node_id) DO UPDATE SET
       sync_pair_id = excluded.sync_pair_id,
       display_name = excluded.display_name,
       paired_at = excluded.paired_at,
       updated_at = excluded.updated_at`,
    [
      parsed.receiverNodeId,
      parsed.syncPairId,
      parsed.receiverName,
      new Date().toISOString(),
      new Date().toISOString(),
      new Date().toISOString(),
      new Date().toISOString()
    ]
  )
  await writeSyncLocalState(database, 'pairing_status', 'paired')
  await writeSyncLocalState(database, 'baseline_role', 'authority')
  await writeSyncLocalState(database, 'baseline_status', 'ready-to-export')
  return {
    ok: true,
    message: '两端配对完成。请选择摆渡盘目录，然后点击“同步数据”生成首次基线。',
    filePath,
    status: await getUnifiedSyncStatus(database)
  }
}

function normalizeMediaRoot(selectedPath: string): string {
  const normalized = normalize(selectedPath)
  return basename(normalized).toLowerCase() === MEDIA_DIR_NAME.toLowerCase()
    ? normalized
    : join(normalized, MEDIA_DIR_NAME)
}

export async function chooseUnifiedSyncMedia(
  database: DatabaseConnection
): Promise<UnifiedSyncStatus> {
  const result = await dialog.showOpenDialog({
    title: '选择摆渡盘或摆渡目录',
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: '使用此目录'
  })
  if (result.canceled || !result.filePaths[0]) return getUnifiedSyncStatus(database)
  const root = normalizeMediaRoot(result.filePaths[0])
  await mkdir(root, { recursive: true })
  const self = await ensureLocalSyncNode(database)
  await writeFile(
    join(root, MEDIA_MARKER_NAME),
    JSON.stringify(
      {
        format: 'laojiu.unified-sync.media',
        version: 1,
        displayName: '老九工资报账统一同步',
        configuredByNodeId: self.node_id,
        updatedAt: new Date().toISOString()
      },
      null,
      2
    ),
    'utf-8'
  )
  await run(
    database,
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [MEDIA_SETTING_KEY, root]
  )
  return getUnifiedSyncStatus(database)
}

export async function getUnifiedSyncMediaFolder(
  database: DatabaseConnection,
  requireExisting = true
): Promise<string> {
  const row = await get<{ value: string | null }>(
    database,
    `SELECT value FROM app_settings WHERE key = ?`,
    [MEDIA_SETTING_KEY]
  )
  const root = row?.value ? normalize(row.value) : ''
  if (!root || (requireExisting && !existsSync(root))) {
    throw new Error('尚未选择可用的摆渡盘目录，请先在同步窗口中选择')
  }
  const self = await ensureLocalSyncNode(database)
  if (!self.sync_pair_id) throw new Error('尚未完成同步配对')
  const folder = join(root, self.sync_pair_id)
  await mkdir(folder, { recursive: true })
  return folder
}

export async function getLocalSyncIdentity(
  database: DatabaseConnection
): Promise<LocalSyncIdentity> {
  const self = await ensureLocalSyncNode(database)
  if (!self.sync_pair_id) throw new Error('尚未完成同步配对')
  return {
    protocolVersion: SYNC_PROTOCOL_VERSION,
    schemaVersion: SYNC_SCHEMA_VERSION,
    appVersion: app.getVersion(),
    syncPairId: self.sync_pair_id,
    nodeId: self.node_id
  }
}

export async function getUnifiedSyncStatus(
  database: DatabaseConnection
): Promise<UnifiedSyncStatus> {
  const self = await ensureLocalSyncNode(database)
  const peer = await getPeerSyncNode(database)
  const pairingStatus = await readSyncLocalState(database, 'pairing_status')
  const baselineRoleText = await readSyncLocalState(database, 'baseline_role')
  const baselineStatusText = await readSyncLocalState(database, 'baseline_status')
  const media = await get<{ value: string | null }>(
    database,
    `SELECT value FROM app_settings WHERE key = ?`,
    [MEDIA_SETTING_KEY]
  )
  const ackCursor = peer
    ? (await get<{ cursor: number }>(
        database,
        `SELECT cursor FROM sync_peer_cursors
         WHERE peer_node_id = ? AND source_node_id = ?`,
        [peer.node_id, self.node_id]
      ))?.cursor ?? 0
    : 0
  const pending = await get<{ count: number }>(
    database,
    `SELECT COUNT(*) AS count FROM sync_change_log
     WHERE node_id = ? AND sequence > ? AND voided = 0`,
    [self.node_id, ackCursor]
  )
  const conflicts = await get<{ count: number }>(
    database,
    `SELECT COUNT(*) AS count FROM sync_conflicts WHERE status = 'open'`
  )
  const lastRun = await get<{ finished_at: string | null; message: string | null }>(
    database,
    `SELECT finished_at, message FROM sync_runs
     WHERE status <> 'running'
     ORDER BY id DESC LIMIT 1`
  )
  const paired = Boolean(
    peer &&
    self.sync_pair_id &&
    peer.sync_pair_id === self.sync_pair_id &&
    pairingStatus === 'paired'
  )
  const role = baselineRoleText === 'authority' || baselineRoleText === 'receiver'
    ? baselineRoleText as SyncBaselineRole
    : undefined
  const fallbackStatus: SyncBaselineStatus = paired
    ? role === 'receiver'
      ? 'awaiting-baseline'
      : 'ready-to-export'
    : 'not-paired'
  const allowedStatuses = new Set<SyncBaselineStatus>([
    'not-paired',
    'ready-to-export',
    'awaiting-baseline',
    'exported',
    'importing',
    'complete'
  ])
  return {
    paired,
    selfNodeId: self.node_id,
    peerNodeId: peer?.node_id,
    syncPairId: self.sync_pair_id ?? undefined,
    baselineRole: role,
    baselineStatus: allowedStatuses.has(baselineStatusText as SyncBaselineStatus)
      ? baselineStatusText as SyncBaselineStatus
      : fallbackStatus,
    mediaPath: media?.value || undefined,
    pendingChanges: Number(pending?.count) || 0,
    openConflicts: Number(conflicts?.count) || 0,
    lastSyncAt: lastRun?.finished_at || undefined,
    lastSyncMessage: lastRun?.message || undefined
  }
}
