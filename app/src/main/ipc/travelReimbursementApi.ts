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
  syncKnownTravelReimbursementStatuses,
  type TravelReimbursementSubjectSelections
} from '../reimbursement/services/travelBatchReimbursementService'
import { getDb } from '../reimbursement/db/client'
import { sourceAlreadyReimbursed } from '../reimbursement/services/sourceReimbursementService'

type TravelReimbursementCommand =
  | {
      action: 'prepare'
      applicationIds: number[]
      dateStr: string
      subjectSelections?: TravelReimbursementSubjectSelections
    }
  | {
      action: 'confirm'
      applicationIds: number[]
      dateStr: string
      batchNo: string
      generated?: { importPath?: string; reportFingerprint?: string }
      subjectSelections?: TravelReimbursementSubjectSelections
    }

export function registerTravelReimbursementIpc(): void {
  const ipcMain = createLicensedIpcMain()
  ipcMain.handle('travel-reimb:status', () => getTravelIntegrationStatus())
  ipcMain.handle('travel-reimb:test', () => testTravelIntegration())
  ipcMain.handle('travel-reimb:list', async (_event, query?: TravelListQuery) => {
    const result = await listTravelApplications(query ?? {})
    const synced = await syncKnownTravelReimbursementStatuses(result)
    const db = getDb()
    // 本地统一批次是会计侧事实来源。即使差旅服务临时无法回写，也立即在桌面端
    // 显示为“已报账”，同时依靠 source_type/source_id 唯一索引阻止重复报账。
    for (const app of synced.applications) {
      const local = sourceAlreadyReimbursed(db, 'travel', Number(app.id))
      if (!local?.batchNo) continue
      app.status = 'reimbursed'
      app.batch_no = local.batchNo
    }
    return synced
  })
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
  // preload 里已有 markTravelReimbursed 暴露。为了避免为两个新动作改动超大的 preload，
  // 这个兼容频道同时接受 prepare/confirm 命令；传数字时仍保持原来的单条状态回写行为。
  ipcMain.handle(
    'travel-reimb:mark-reimbursed',
    (_event, idOrCommand: number | TravelReimbursementCommand, batchNo?: string) => {
      if (typeof idOrCommand === 'object' && idOrCommand) {
        if (idOrCommand.action === 'prepare') {
          return prepareTravelReimbursement(
            idOrCommand.applicationIds,
            idOrCommand.dateStr,
            idOrCommand.subjectSelections
          )
        }
        if (idOrCommand.action === 'confirm') {
          return confirmTravelReimbursement(
            idOrCommand.applicationIds,
            idOrCommand.dateStr,
            idOrCommand.batchNo,
            idOrCommand.generated,
            idOrCommand.subjectSelections
          )
        }
      }
      return markTravelReimbursed(Number(idOrCommand), batchNo)
    }
  )
}
