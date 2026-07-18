import type { IpcMain } from 'electron'
import { getDatabase } from '../../db/connection'
import {
  chooseUnifiedSyncMedia,
  createSyncPairingOffer,
  getUnifiedSyncStatus,
  importSyncPairingFile
} from '../../services/sync/syncIdentity'
import {
  initializeUnifiedSyncRuntime,
  listUnifiedSyncConflicts,
  resolveUnifiedSyncConflict,
  runUnifiedSync
} from '../../services/sync/syncEngine'

export function registerUnifiedSyncIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('sync:get-status', async () => {
    return getUnifiedSyncStatus(await getDatabase())
  })
  ipcMain.handle('sync:create-pairing-offer', async () => {
    const database = await getDatabase()
    const result = await createSyncPairingOffer(database)
    await initializeUnifiedSyncRuntime(database)
    return result
  })
  ipcMain.handle('sync:import-pairing-file', async () => {
    const database = await getDatabase()
    const result = await importSyncPairingFile(database)
    await initializeUnifiedSyncRuntime(database)
    return result
  })
  ipcMain.handle('sync:choose-media', async () => {
    return chooseUnifiedSyncMedia(await getDatabase())
  })
  ipcMain.handle('sync:run', async () => {
    return runUnifiedSync(await getDatabase())
  })
  ipcMain.handle('sync:list-conflicts', async () => {
    return listUnifiedSyncConflicts(await getDatabase())
  })
  ipcMain.handle(
    'sync:resolve-conflict',
    async (_event, conflictId: number, decision: 'keep-local' | 'take-peer') => {
      const database = await getDatabase()
      await resolveUnifiedSyncConflict(database, conflictId, decision)
      return getUnifiedSyncStatus(database)
    }
  )
}
