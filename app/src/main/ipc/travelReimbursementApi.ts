// 报账业务 · 差旅登记集成 IPC 注册。频道前缀 travel-reimb:
// 走授权中心中转，凭已有授权(license_key)拉取；报账批次写入本地统一报账体系。
//
// 这里没有「标记已报销」频道：差旅系统是登记+打印模式，不记录报账状态。
// 报账事实只在本机的统一批次里，列表按本地批次标注「已报账」。
import type { TravelListQuery } from '../../shared/travelReimbursement'
import { createLicensedIpcMain } from './appApi'
import {
  getTravelIntegrationStatus,
  listTravelApplications,
  testTravelIntegration
} from '../services/travel-reimbursement/travelReimbursementService'
import {
  applyLocalReimbursedStatus,
  confirmTravelReimbursement,
  prepareTravelReimbursement,
  removeTravelApplication,
  type TravelReimbursementSubjectSelections
} from '../reimbursement/services/travelBatchReimbursementService'

export function registerTravelReimbursementIpc(): void {
  const ipcMain = createLicensedIpcMain()
  ipcMain.handle('travel-reimb:status', () => getTravelIntegrationStatus())
  ipcMain.handle('travel-reimb:test', () => testTravelIntegration())
  ipcMain.handle('travel-reimb:list', async (_event, query?: TravelListQuery) => {
    const result = await listTravelApplications(query ?? {})
    return applyLocalReimbursedStatus(result)
  })
  // 登记错了只能删到服务端去：本地是投影，删了下次刷新又回来。已进批次的会被拦下。
  ipcMain.handle('travel-reimb:delete', (_event, applicationId: number) =>
    removeTravelApplication(applicationId)
  )
  ipcMain.handle(
    'travel-reimb:prepare-reimbursement',
    (_event, applicationIds: number[], dateStr: string, subjectSelections?: TravelReimbursementSubjectSelections) =>
      prepareTravelReimbursement(applicationIds, dateStr, subjectSelections)
  )
  ipcMain.handle(
    'travel-reimb:confirm-reimbursement',
    (
      _event,
      applicationIds: number[],
      dateStr: string,
      batchNo: string,
      generated?: { importPath?: string; reportFingerprint?: string },
      subjectSelections?: TravelReimbursementSubjectSelections
    ) => confirmTravelReimbursement(applicationIds, dateStr, batchNo, generated, subjectSelections)
  )
}
