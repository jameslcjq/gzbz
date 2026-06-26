import { dialog, ipcMain } from 'electron'
import {
  ignoreMobileCapture,
  importMobileCapture,
  listPendingMobileCaptures,
  pullMobileCaptures,
  uploadMobileCaptureAttachment,
} from '../services/mobileInvoiceSyncService'
import {
  getMobileSyncServerStatus,
  startMobileSyncServer,
  stopMobileSyncServer,
} from '../services/mobileSyncServer'

export function setupMobileSyncIpc() {
  ipcMain.handle('mobileSync:serverStatus', async () => {
    try {
      return { success: true, data: getMobileSyncServerStatus() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:startServer', async () => {
    try {
      return { success: true, data: await startMobileSyncServer() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:stopServer', async () => {
    try {
      return { success: true, data: stopMobileSyncServer() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:listPending', async () => {
    try {
      return { success: true, data: listPendingMobileCaptures() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:pull', async () => {
    try {
      return { success: true, data: await pullMobileCaptures() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:importCapture', async (_event, payload: any) => {
    try {
      return { success: true, data: await importMobileCapture(payload) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:ignoreCapture', async (_event, captureId: string) => {
    try {
      return { success: true, data: ignoreMobileCapture(captureId) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:uploadAttachment', async (event, captureId: string) => {
    try {
      const result = await dialog.showOpenDialog({
        title: '选择发票图片或文件',
        properties: ['openFile'],
        filters: [
          { name: '发票文件', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'pdf', 'ofd'] },
        ],
      })
      if (result.canceled || !result.filePaths[0]) {
        return { success: true, data: { canceled: true } }
      }
      const data = await uploadMobileCaptureAttachment(captureId, result.filePaths[0])
      return { success: true, data: { ...data, canceled: false } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })
}
