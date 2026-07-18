import type { DatabaseConnection } from '../../db/connection'

export const LEGACY_EXCHANGE_DISABLED_MESSAGE =
  '本实例已启用统一“同步数据”，旧工资/报账交换包已停用，请使用右上角“同步数据”。'

export function isUnifiedSyncPaired(database: DatabaseConnection): boolean {
  try {
    const row = database.prepare(
      `SELECT self.sync_pair_id AS self_pair_id,
              state.value AS pairing_status
       FROM sync_nodes AS self
       INNER JOIN sync_local_state AS state
         ON state.key = 'pairing_status' AND state.value = 'paired'
       WHERE self.role = 'self'
         AND self.sync_pair_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM sync_nodes AS peer
           WHERE peer.role = 'peer' AND peer.sync_pair_id = self.sync_pair_id
         )
       LIMIT 1`
    ).get() as {
      self_pair_id?: string | null
      pairing_status?: string | null
    } | undefined
    return Boolean(
      row?.self_pair_id &&
      row.pairing_status === 'paired'
    )
  } catch {
    return false
  }
}

export function assertLegacyExchangeAvailable(database: DatabaseConnection): void {
  if (isUnifiedSyncPaired(database)) throw new Error(LEGACY_EXCHANGE_DISABLED_MESSAGE)
}
