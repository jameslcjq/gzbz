// 报账业务 · 差旅审批集成 IPC 注册。频道前缀 travel-reimb:
// 走授权中心中转，凭已有授权(license_key)拉取，无需客户端令牌配置。
import type { TravelListQuery } from '../../shared/travelReimbursement'
import { createLicensedIpcMain } from './appApi'
import {
  getTravelIntegrationStatus,
  listTravelApplications,
  markTravelReimbursed,
  testTravelIntegration
} from '../services/travel-reimbursement/travelReimbursementService'

export function registerTravelReimbursementIpc(): void {
  const ipcMain = createLicensedIpcMain()
  ipcMain.handle('travel-reimb:status', () => getTravelIntegrationStatus())
  ipcMain.handle('travel-reimb:test', () => testTravelIntegration())
  ipcMain.handle('travel-reimb:list', (_event, query?: TravelListQuery) =>
    listTravelApplications(query ?? {})
  )
  ipcMain.handle('travel-reimb:mark-reimbursed', (_event, id: number, batchNo?: string) =>
    markTravelReimbursed(id, batchNo)
  )
}
