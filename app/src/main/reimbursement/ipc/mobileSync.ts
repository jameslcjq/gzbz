import { dialog, ipcMain } from 'electron'
import {
  disableMobileAccount,
  getMobileSyncAuthStatus,
  ignoreMobileCapture,
  importMobileCapture,
  listMobileAccounts,
  listPendingMobileCaptures,
  loginMobileSyncAccount,
  logoutMobileSyncAccount,
  pullMobileCaptures,
  recoverMobileCaptures,
  resetMobileAccountPassword,
  saveMobileAccount,
  uploadMobileCaptureAttachment,
} from '../services/mobileInvoiceSyncService'

export function setupMobileSyncIpc() {
  ipcMain.handle('mobileSync:getAuthStatus', async () => {
    try {
      return { success: true, data: getMobileSyncAuthStatus() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:login', async (_event, payload: { loginName?: string; password?: string }) => {
    try {
      return {
        success: true,
        data: await loginMobileSyncAccount({
          loginName: String(payload?.loginName || ''),
          password: String(payload?.password || ''),
        }),
      }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:logout', async () => {
    try {
      return { success: true, data: await logoutMobileSyncAccount() }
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

  ipcMain.handle('mobileSync:recover', async () => {
    try {
      return { success: true, data: await recoverMobileCaptures() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:listAccounts', async () => {
    try {
      return { success: true, data: await listMobileAccounts() }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:saveAccount', async (_event, payload: any) => {
    try {
      return { success: true, data: await saveMobileAccount(payload) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:resetAccountPassword', async (_event, payload: any) => {
    try {
      return { success: true, data: await resetMobileAccountPassword(payload?.accountId, payload?.password) }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('mobileSync:disableAccount', async (_event, accountId: string) => {
    try {
      return { success: true, data: await disableMobileAccount(accountId) }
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

  ipcMain.handle('mobileSync:uploadAttachment', async (_event, captureId: string) => {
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
