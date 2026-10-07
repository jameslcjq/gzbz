import { ipcMain } from 'electron'
import {
  saveIntegratedDirectPaymentSync,
  type IntegratedDirectPaymentSyncPayload,
} from '../services/integratedDirectPaymentSyncService'

// 报账模块的一体化对接只剩「直接支付同步表入库」一条通道。
// 门户注入、跨帧执行、录制、外开链接、推送日志都走工资侧的同名通道（main/ipc/handlers/integrationIpc.ts、appApi.ts），
// 这里原先那份带 reimbursement: 前缀的副本 preload 从未调用，已删除。
export function setupIntegrationIpc(): void {
  ipcMain.handle(
    'integration:save-direct-payment-sync',
    async (
      _event,
      payload: IntegratedDirectPaymentSyncPayload
    ): Promise<
      | {
          success: true
          data: ReturnType<typeof saveIntegratedDirectPaymentSync>
        }
      | { success: false; error: string }
    > => {
      try {
        const result = saveIntegratedDirectPaymentSync(payload || {})
        return { success: true, data: result }
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )
}
