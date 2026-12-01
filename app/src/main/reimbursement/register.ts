import { assertDevelopmentIpc } from '../config/developmentIsolation'
import { ipcMain } from 'electron'
import { moduleFeatures } from '../../shared/moduleFeatures'
import { writeAuditLog } from '../core/audit/auditLog'
import { assertIpcSecurity, getIpcChannelPolicy } from '../ipc/ipcSecurity'
import { runMigrations } from './db/migrate'
import { runSeed } from './db/seed'
import { setupCrudIpc } from './ipc/crud'
import { setupExportIpc } from './ipc/export'
import { setupImportIpc } from './ipc/import'
import { setupIntegrationIpc } from './ipc/integration'
import { setupInvoiceIpc } from './ipc/invoice'
import { setupMobileSyncIpc } from './ipc/mobileSync'
import { setupPrintIpc } from './ipc/print'
import { setupReimbursementIpc } from './ipc/reimbursement'
import { setupSettingsIpc } from './ipc/settings'
import { withBusinessOperation } from '../services/businessOperationGate'
import { waitForIdleWriteTx } from '../db/connection'

const IPC_PREFIX = 'reimbursement:'

function registerWithReimbursementPrefix(register: () => void): void {
  const target = ipcMain as typeof ipcMain & { handle: typeof ipcMain.handle }
  const originalHandle = target.handle
  target.handle = ((channel, listener) => {
    const prefixedChannel = `${IPC_PREFIX}${channel}`
    getIpcChannelPolicy(prefixedChannel)
    originalHandle.call(ipcMain, prefixedChannel, async (event, ...args) => {
      const policy = await assertIpcSecurity(event, prefixedChannel)
      assertDevelopmentIpc(prefixedChannel, args)
      if (policy.audit) {
        writeAuditLog({ channel: prefixedChannel, module: policy.module, action: policy.action, args })
      }
      try {
        const result = await withBusinessOperation(async () => {
          await waitForIdleWriteTx()
          return listener(event, ...args)
        })
        if (policy.audit) {
          writeAuditLog({ channel: prefixedChannel, module: policy.module, action: policy.action, success: true })
        }
        return result
      } catch (error) {
        writeAuditLog({ channel: prefixedChannel, module: policy.module, action: policy.action, success: false, error })
        throw error
      }
    })
  }) as typeof ipcMain.handle

  try {
    register()
  } finally {
    target.handle = originalHandle
  }
}

export function initializeReimbursementModule(): void {
  // 所有构建版本必须保持完全相同的数据结构；构建口味只能隐藏入口，不能跳过建表。
  runMigrations()
  runSeed()
  if (!moduleFeatures.reimbursement) return

  registerWithReimbursementPrefix(() => {
    setupExportIpc()
    setupImportIpc()
    setupPrintIpc()
    setupCrudIpc()
    setupInvoiceIpc()
    setupSettingsIpc()
    setupReimbursementIpc()
    setupMobileSyncIpc()
    setupIntegrationIpc()
  })
}
