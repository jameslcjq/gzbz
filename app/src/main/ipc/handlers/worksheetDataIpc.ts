import { getVisibleViews } from '../worksheetViews'
import type { ActiveRetirementRevertPreview, ActiveRetirementRevertResult, ActiveRetirementTransferPreview, ActiveRetirementTransferResult, AppSummary, ImportBatchSummary, ImportPreview, IntegratedSalaryInitializationFile, IntegratedSalaryInitializationResult, OperationHistoryBatch, OperationHistoryUndoResult, RecycleBinBatch, RecycleBinRecord, RecycleBinRestoreResult, WorksheetField, WorksheetMutationResult, WorksheetRecordValue, WorksheetRecordsQuery, WorksheetRecordsResult } from '../../../shared/types'
import type { IpcMain } from 'electron'
import type { PersonnelChildRecords } from '../../services/worksheetRecords'
import { chooseExcelFile, commitExcelImport, listImportBatches, previewExcelFile } from '../../services/excelImport'
import { clearWorksheet, createRecord, deleteRecord, deleteRecords, listPersonnelChildRecords, listRecords, updateRecord, wipeAllWorksheetData } from '../../services/worksheetRecords'
import { exportWorksheetToExcel } from '../../services/worksheetExport'
import { getDatabasePath } from '../../db/connection'
import { listRecycleBinBatches, listRecycleBinRecords, listUndoableOperationBatches, restoreRecycleBinBatch, undoOperationBatch } from '../../services/operationLog'
import { previewActiveRetirementRevert, previewActiveRetirementTransfer, retireActiveEmployee, revertActiveRetirement } from '../../services/activeRetirementTransfer'
import { readWorksheetMetadata } from '../../db/metadata'
import { saveWorksheetFields } from '../../services/worksheetFields'
import { initializeIntegratedSalaryData } from '../../services/integratedSalaryInitialization'

// 工作表记录读写/回收站/Excel 导入（从 appApi.ts 抽出）
export function registerWorksheetDataIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle(
    'worksheet:list-records',
    async (
      _event,
      worksheetId: string,
      query: WorksheetRecordsQuery = {}
    ): Promise<WorksheetRecordsResult> => {
      return listRecords(worksheetId, query)
    }
  )

  ipcMain.handle(
    'worksheet:save-fields',
    async (_event, worksheetId: string, fields: WorksheetField[]): Promise<AppSummary> => {
      await saveWorksheetFields(worksheetId, fields)
      const worksheets = readWorksheetMetadata()
      const visibleWorksheets = worksheets.map((item) => {
        const views = getVisibleViews(item)
        return {
          name: item.name,
          worksheetId: item.worksheetId,
          fieldCount: item.fields.length,
          viewCount: views.length,
          fields: item.fields,
          views
        }
      })

      return {
        tableCount: worksheets.length,
        fieldCount: worksheets.reduce((total, item) => total + item.fields.length, 0),
        databasePath: getDatabasePath(),
        worksheets: visibleWorksheets
      }
    }
  )

  ipcMain.handle(
    'worksheet:create-record',
    (
      _event,
      worksheetId: string,
      values: Record<string, WorksheetRecordValue>
    ): Promise<WorksheetMutationResult & { recordId: number }> => {
      return createRecord(worksheetId, values)
    }
  )

  ipcMain.handle(
    'worksheet:update-record',
    (
      _event,
      worksheetId: string,
      recordId: number,
      values: Record<string, WorksheetRecordValue>
    ): Promise<WorksheetMutationResult> => {
      return updateRecord(worksheetId, recordId, values)
    }
  )

  ipcMain.handle(
    'worksheet:delete-record',
    (_event, worksheetId: string, recordId: number): Promise<WorksheetMutationResult> => {
      return deleteRecord(worksheetId, recordId)
    }
  )

  ipcMain.handle(
    'worksheet:delete-records',
    (_event, worksheetId: string, recordIds: number[]): Promise<WorksheetMutationResult> => {
      return deleteRecords(worksheetId, recordIds)
    }
  )

  ipcMain.handle(
    'worksheet:preview-active-retirement-transfer',
    (_event, recordId: number): Promise<ActiveRetirementTransferPreview> => {
      return previewActiveRetirementTransfer(recordId)
    }
  )

  ipcMain.handle(
    'worksheet:retire-active-employee',
    (_event, recordId: number): Promise<ActiveRetirementTransferResult> => {
      return retireActiveEmployee(recordId)
    }
  )

  ipcMain.handle(
    'worksheet:clear',
    (_event, worksheetId: string): Promise<WorksheetMutationResult> => {
      return clearWorksheet(worksheetId)
    }
  )

  ipcMain.handle(
    'integrated-salary:initialize',
    (_event, files: IntegratedSalaryInitializationFile[]): Promise<IntegratedSalaryInitializationResult> => {
      return initializeIntegratedSalaryData(files)
    }
  )

  ipcMain.handle(
    'worksheet:personnel-child-records',
    (_event, idCardValue: string): Promise<PersonnelChildRecords[]> => {
      return listPersonnelChildRecords(idCardValue)
    }
  )

  ipcMain.handle(
    'worksheet:export',
    (
      _event,
      worksheetId: string,
      view?: string
    ): Promise<{ filePath: string; rowCount: number } | null> => {
      return exportWorksheetToExcel(worksheetId, view)
    }
  )

  ipcMain.handle(
    'system:wipe-all',
    (): Promise<{ tables: number; rows: number }> => wipeAllWorksheetData()
  )

  ipcMain.handle('recycle-bin:list-batches', (_event, limit?: number): Promise<RecycleBinBatch[]> => {
    return listRecycleBinBatches(limit)
  })

  ipcMain.handle(
    'recycle-bin:list-records',
    (_event, batchId: number, limit?: number): Promise<RecycleBinRecord[]> => {
      return listRecycleBinRecords(batchId, limit)
    }
  )

  ipcMain.handle(
    'recycle-bin:restore-batch',
    (_event, batchId: number): Promise<RecycleBinRestoreResult> => {
      return restoreRecycleBinBatch(batchId)
    }
  )

  ipcMain.handle(
    'operation-history:list-undoable',
    (_event, limit?: number): Promise<OperationHistoryBatch[]> => listUndoableOperationBatches(limit)
  )

  ipcMain.handle(
    'operation-history:undo-batch',
    (_event, batchId: number): Promise<OperationHistoryUndoResult> => undoOperationBatch(batchId)
  )

  ipcMain.handle(
    'recycle-bin:preview-retirement-revert',
    (_event, batchId: number): Promise<ActiveRetirementRevertPreview> => {
      return previewActiveRetirementRevert(batchId)
    }
  )

  ipcMain.handle(
    'recycle-bin:revert-retirement',
    (_event, batchId: number): Promise<ActiveRetirementRevertResult> => {
      return revertActiveRetirement(batchId)
    }
  )

  ipcMain.handle(
    'import:choose-file',
    (): Promise<{ filePath: string; fileName: string } | null> => {
      return chooseExcelFile()
    }
  )

  ipcMain.handle(
    'import:preview',
    async (_event, filePath: string, worksheetId?: string): Promise<ImportPreview> => {
      return (await previewExcelFile(filePath, worksheetId))
    }
  )

  ipcMain.handle(
    'import:commit',
    (_event, filePath: string, worksheetId: string, options?: { confirmUpdates?: boolean }): Promise<ImportBatchSummary> => {
      return commitExcelImport(filePath, worksheetId, options)
    }
  )

  ipcMain.handle('import:list-batches', (_event, limit?: number): Promise<ImportBatchSummary[]> => {
    return listImportBatches(limit)
  })
}
