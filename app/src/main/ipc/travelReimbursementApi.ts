// 报账业务 · 差旅登记集成 IPC 注册。频道前缀 travel-reimb:
// 走授权中心中转，凭已有授权(license_key)拉取；报账批次写入本地统一报账体系。
import type { TravelListQuery } from '../../shared/travelReimbursement'
import { createLicensedIpcMain } from './appApi'
import {
  getTravelIntegrationStatus,
  listTravelApplications,
  markTravelReimbursed,
  testTravelIntegration
} from '../services/travel-reimbursement/travelReimbursementService'
import {
  confirmTravelReimbursement,
  prepareTravelReimbursement,
  syncKnownTravelReimbursementStatuses
} from '../reimbursement/services/travelBatchReimbursementService'

export function registerTravelReimbursementIpc(): void {
  const ipcMain = createLicensedIpcMain()
  ipcMain.handle('travel-reimb:status', () => getTravelIntegrationStatus())
  ipcMain.handle('travel-reimb:test', () => testTravelIntegration())
  ipcMain.handle('travel-reimb:list', async (_event, query?: TravelListQuery) => {
    const result = await listTravelApplications(query ?? {})
    return syncKnownTravelReimbursementStatuses(result)
  })
  ipcMain.handle('travel-reimb:prepare-reimbursement', (_event, applicationIds: number[], dateStr: string) =>
    prepareTravelReimbursement(applicationIds, dateStr)
  )
  ipcMain.handle(
    'travel-reimb:confirm-reimbursement',
    (_event, applicationIds: number[], dateStr: string, batchNo: string, generated?: { importPath?: string; reportFingerprint?: string }) =>
      confirmTravelReimbursement(applicationIds, dateStr, batchNo, generated)
  )
  // 保留单条回写接口，供兼容/修复使用；正常业务由 confirm-reimbursement 自动回写。
  ipcMain.handle('travel-reimb:mark-reimbursed', (_event, id: number, batchNo?: string) =>
    markTravelReimbursed(id, batchNo)
  )
}