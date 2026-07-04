import type { BackupSummary, BudgetActiveMasterSyncApplyResult, BudgetActiveMasterSyncPreview, FullBackupSummary, HrMasterSyncApplyResult, HrMasterSyncPreview, ImportBatchSummary, LookupFailureEntry, MasterSyncSelectionItem, PivotConfig, PivotResult, StatReportDef, StatReportDrillResult, StatReportFilterClause, StatReportResult, TeacherDetailMasterSyncApplyResult, TeacherDetailMasterSyncPreview, TownshipIdCardFillResult, TownshipMasterSyncApplyResult, TownshipMasterSyncPreview, WorksheetMeta } from '../../../shared/types'
import type { IpcMain } from 'electron'
import type { LookupFailureQuery } from '../../services/budget/archiveQueries'
import type { PivotConfigSummary } from '../../services/pivot'
import { STAT_REPORT_DEFS, drillStatReport, exportStatReport, runStatReport } from '../../services/statReports'
import { applyBudgetActiveMasterSync, previewBudgetActiveMasterSync } from '../../services/budgetActiveHrSync'
import { applyHrMasterSyncFromIntegrated, previewHrMasterSyncFromIntegrated } from '../../services/hrMasterSync'
import { applyTeacherDetailMasterSync, previewTeacherDetailMasterSync } from '../../services/teacherDetailHrSync'
import { applyTownshipMasterSync, fillTownshipIdCardsByHrName, previewTownshipMasterSync } from '../../services/townshipHrSync'
import { createBackup, createFullBackup, listBackups, listFullBackups, restoreBackup, restoreFullBackup } from '../../services/backup'
import { deletePivotConfig, detectIdCardField, getPivotConfig, listPivotConfigs, runPivot, savePivotConfig } from '../../services/pivot'
import { exportPivotToExcel } from '../../services/pivotExport'
import { getPersonnelStatusViews } from '../../services/personnelStatus'
import { listLookupFailures } from '../../services/budget/archiveQueries'
import { readWorksheetMetadata } from '../../db/metadata'
import { rollbackImportBatch } from '../../services/excelImport'
import { run } from '../../db/connection'

// 主数据同步/备份/透视/存档查询/统计报表（从 appApi.ts 抽出）
export function registerSyncReportsIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle(
    'hr-master-sync:preview-integrated',
    (): Promise<HrMasterSyncPreview> => previewHrMasterSyncFromIntegrated()
  )

  ipcMain.handle(
    'hr-master-sync:apply-integrated',
    (_event, selections?: MasterSyncSelectionItem[]): Promise<HrMasterSyncApplyResult> =>
      applyHrMasterSyncFromIntegrated(selections)
  )

  ipcMain.handle(
    'budget-active-sync:preview-master',
    (): Promise<BudgetActiveMasterSyncPreview> => previewBudgetActiveMasterSync()
  )

  ipcMain.handle(
    'budget-active-sync:apply-master',
    (_event, selections?: MasterSyncSelectionItem[]): Promise<BudgetActiveMasterSyncApplyResult> =>
      applyBudgetActiveMasterSync(selections)
  )

  ipcMain.handle(
    'teacher-detail-sync:preview-master',
    (): Promise<TeacherDetailMasterSyncPreview> => previewTeacherDetailMasterSync()
  )

  ipcMain.handle(
    'teacher-detail-sync:apply-master',
    (_event, selections?: MasterSyncSelectionItem[]): Promise<TeacherDetailMasterSyncApplyResult> =>
      applyTeacherDetailMasterSync(selections)
  )

  ipcMain.handle(
    'township-sync:fill-id-cards',
    (): Promise<TownshipIdCardFillResult> => fillTownshipIdCardsByHrName()
  )

  ipcMain.handle(
    'township-sync:preview-master',
    (): Promise<TownshipMasterSyncPreview> => previewTownshipMasterSync()
  )

  ipcMain.handle(
    'township-sync:apply-master',
    (_event, selections?: MasterSyncSelectionItem[]): Promise<TownshipMasterSyncApplyResult> =>
      applyTownshipMasterSync(selections)
  )

  ipcMain.handle(
    'import:rollback-batch',
    (_event, batchId: number): Promise<ImportBatchSummary> => {
      return rollbackImportBatch(batchId)
    }
  )

  ipcMain.handle('backup:list', (): BackupSummary[] => listBackups())
  ipcMain.handle('backup:list-full', (): BackupSummary[] => listFullBackups())
  ipcMain.handle('backup:create', (): Promise<BackupSummary> => createBackup())
  ipcMain.handle(
    'backup:restore',
    (_event, fileName: string): Promise<BackupSummary> => restoreBackup(fileName)
  )
  ipcMain.handle('backup:create-full', (): Promise<FullBackupSummary | null> => createFullBackup())
  ipcMain.handle(
    'backup:restore-full',
    (_event, fileName?: string): Promise<FullBackupSummary | null> => restoreFullBackup(fileName)
  )

  ipcMain.handle('pivot:list-configs', (): Promise<PivotConfigSummary[]> => listPivotConfigs())

  ipcMain.handle(
    'pivot:get-config',
    (_event, id: number): Promise<PivotConfig | undefined> => getPivotConfig(id)
  )

  ipcMain.handle(
    'pivot:save-config',
    (_event, config: PivotConfig): Promise<PivotConfig> => savePivotConfig(config)
  )

  ipcMain.handle(
    'pivot:delete-config',
    (_event, id: number): Promise<void> => deletePivotConfig(id)
  )

  ipcMain.handle(
    'pivot:run',
    (_event, config: PivotConfig): Promise<PivotResult> => runPivot(config)
  )

  ipcMain.handle(
    'pivot:export',
    (
      _event,
      config: PivotConfig,
      defaultName: string
    ): Promise<{ filePath: string; rowCount: number } | null> =>
      exportPivotToExcel(config, defaultName)
  )

  ipcMain.handle(
    'pivot:detect-id-card',
    (_event, worksheetId: string): string | undefined => {
      const worksheet = readWorksheetMetadata().find((item) => item.worksheetId === worksheetId)
      if (!worksheet) return undefined
      return detectIdCardField(worksheet)
    }
  )

  ipcMain.handle(
    'archive:list-lookup-failures',
    (_event, query: LookupFailureQuery = {}): Promise<{
      total: number
      rows: LookupFailureEntry[]
    }> => listLookupFailures(query)
  )

  ipcMain.handle('stat-report:list', (): StatReportDef[] => STAT_REPORT_DEFS)

  ipcMain.handle(
    'stat-report:run',
    (_event, id: string): Promise<StatReportResult> => runStatReport(id)
  )

  ipcMain.handle(
    'stat-report:export',
    (_event, result: StatReportResult): Promise<{ filePath: string; rowCount: number }> =>
      exportStatReport(result)
  )

  ipcMain.handle(
    'stat-report:drill',
    (
      _event,
      filters: StatReportFilterClause[],
      filterDesc: string,
      columnKey?: string,
      columnLabel?: string
    ): Promise<StatReportDrillResult> =>
      drillStatReport(filters, filterDesc, columnKey, columnLabel)
  )
}
