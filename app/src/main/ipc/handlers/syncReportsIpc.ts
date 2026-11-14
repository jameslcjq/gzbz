import type {
  BackupSummary,
  FullBackupSummary,
  HrMasterSyncApplyResult,
  HrMasterSyncPreview,
  LookupFailureEntry,
  MasterSyncSelectionItem,
  PivotConfig,
  PivotResult,
  StatReportDef,
  StatReportDrillResult,
  StatReportFilterClause,
  StatReportResult,
  TeacherDetailMasterSyncApplyResult,
  TeacherDetailMasterSyncPreview,
  TownshipIdCardFillResult,
  TownshipMasterSyncApplyResult,
  TownshipMasterSyncPreview
} from '../../../shared/types'
import type { IpcMain } from 'electron'
import { importPayrollPersonnelSnapshot } from '../../services/payrollPersonnelSnapshot'
import { exportPayrollPublication } from '../../services/payrollPublication'
import { writeHrWorksheetExport, previewHrWorksheets, applyHrWorksheets } from '../../services/hrWorksheetExchange'
import type { LookupFailureQuery } from '../../services/lookupFailureQueries'
import type { PivotConfigSummary } from '../../services/pivot'
import { STAT_REPORT_DEFS, drillStatReport, exportStatReport, runStatReport } from '../../services/statReports'
import { applyHrMasterSyncFromIntegrated, previewHrMasterSyncFromIntegrated } from '../../services/hrMasterSync'
import { applyTeacherDetailMasterSync, previewTeacherDetailMasterSync } from '../../services/teacherDetailHrSync'
import { applyTownshipMasterSync, fillTownshipIdCardsByHrName, previewTownshipMasterSync } from '../../services/townshipHrSync'
import { createFullBackup, listFullBackups, scheduleFullBackupRestore } from '../../services/backup'
import { deletePivotConfig, getPivotConfig, listPivotConfigs, runPivot, savePivotConfig } from '../../services/pivot'
import { exportPivotToExcel } from '../../services/pivotExport'
import { listLookupFailures } from '../../services/lookupFailureQueries'
import { previewHrSalaryGradeAudit, exportHrSalaryGradeAudit } from '../../services/hrSalaryGradeAudit'
import { hrGradeAuditCollaboration } from '../../services/hrGradeAuditQueue'
import { listHrSalaryGradeEvidence, saveHrPostAppointment, saveSalaryPostStandard, voidHrSalaryGradeEvidence } from '../../services/hrSalaryGradeEvidence'

// 主数据同步/备份/透视/存档查询/统计报表（从 appApi.ts 抽出）
export function registerSyncReportsIpc(target: Pick<IpcMain, 'handle'>): void {
  const ipcMain: Pick<IpcMain,'handle'> = {handle(channel,handler){
    const retired=['hr-','grade-evidence:','teacher-detail-sync:','township-sync:','stat-report:','pivot:'].some(prefix=>channel.startsWith(prefix))
    target.handle(channel,retired?()=>{throw Error('人事维护、统计与业务差异核对已转到网页，请使用网页入口')}:handler)
  }}
  ipcMain.handle('payroll-personnel:import', (_event, input: unknown) => importPayrollPersonnelSnapshot(input))
  ipcMain.handle('payroll-publication:export', (_event, period: string) => exportPayrollPublication(period))
  ipcMain.handle('hr-salary-grade:collaboration', (_event, input: unknown) => hrGradeAuditCollaboration(input))
  ipcMain.handle('hr-worksheets:export', () => writeHrWorksheetExport())
  ipcMain.handle('hr-worksheets:preview', (_event, input: unknown) => previewHrWorksheets(input))
  ipcMain.handle('hr-worksheets:apply', (_event, input: unknown, fingerprint: string) => applyHrWorksheets(input, fingerprint))
  ipcMain.handle('hr-salary-grade:preview', () => previewHrSalaryGradeAudit())
  ipcMain.handle('hr-salary-grade:export', () => exportHrSalaryGradeAudit())
  ipcMain.handle('grade-evidence:list', () => listHrSalaryGradeEvidence())
  ipcMain.handle('grade-evidence:save-appointment', (_event, value: unknown) => saveHrPostAppointment(value))
  ipcMain.handle('grade-evidence:save-standard', (_event, value: unknown) => saveSalaryPostStandard(value))
  ipcMain.handle('grade-evidence:void', (_event, value: unknown) => voidHrSalaryGradeEvidence(value))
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

  ipcMain.handle('backup:list-full', (): BackupSummary[] => listFullBackups())
  ipcMain.handle('backup:create-full', (): Promise<FullBackupSummary | null> => createFullBackup())
  ipcMain.handle(
    'backup:restore-full',
    (_event, fileName?: string): Promise<FullBackupSummary | null> => scheduleFullBackupRestore(fileName)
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
