import { app, shell, type IpcMain, type IpcMainInvokeEvent } from 'electron'
import { createSecureIpcMain } from './ipcSecurity'
import { getVisibleViews } from './worksheetViews'
import { registerSyncReportsIpc } from './handlers/syncReportsIpc'
import { registerWorksheetDataIpc } from './handlers/worksheetDataIpc'
import { registerSettingsRulesIpc } from './handlers/settingsRulesIpc'
import { registerAdjustmentIpc } from './handlers/adjustmentIpc'
import { registerPrintAndRunsIpc } from './handlers/printAndRunsIpc'
import { registerPushImportIpc } from './handlers/pushImportIpc'
import { registerIntegrationIpc } from './handlers/integrationIpc'
import { registerHistoryBudgetCompareIpc } from './handlers/historyBudgetCompareIpc'
import { registerExchangeIpc } from './handlers/exchangeIpc'
import { registerUnifiedSyncIpc } from './handlers/unifiedSyncIpc'
import {
  attachNativeRecorderToWebContents,
  attachNetworkRecorderToSession,
  drainNativeRecorderSession,
  ensureWebContentsCreatedHook,
  nativeRecorderSessions,
  sanitizeRecordingPathSegment,
  stopNativeRecorderSession,
  type NativeRecorderEvent
} from './nativeRecorder'
import { getDatabase, getDatabasePath, run } from '../db/connection'
import { readWorksheetMetadata } from '../db/metadata'
import {
  createBackup,
  createFullBackup,
  listBackups,
  listFullBackups,
  restoreBackup,
  restoreFullBackup
} from '../services/backup'
import { applyConsistencyAuditUpdates, runConsistencyAudit } from '../services/consistencyAudit'
import {
  previewActiveRetirementRevert,
  previewActiveRetirementTransfer,
  retireActiveEmployee,
  revertActiveRetirement
} from '../services/activeRetirementTransfer'
import {
  chooseExcelFile,
  commitExcelImport,
  listImportBatches,
  previewExcelFile,
  rollbackImportBatch
} from '../services/excelImport'
import {
  clearImportWatcherLogs,
  chooseImportWatcherFolder,
  getImportWatcherStatus,
  openImportWatcherFolder,
  startExcelImportWatcher,
  waitForImportWatcherFileResult
} from '../services/excelImportWatcher'
import {
  deletePivotConfig,
  detectIdCardField,
  getPivotConfig,
  listPivotConfigs,
  runPivot,
  savePivotConfig,
  type PivotConfigSummary
} from '../services/pivot'
import { exportPivotToExcel } from '../services/pivotExport'
import {
  listLookupFailures,
  type LookupFailureQuery
} from '../services/budget/archiveQueries'
import { listWorkflows, runWorkflow } from '../services/workflowRegistry'
import {
  archiveMonthlyPayrollRun,
  assertMonthlyPayrollRunPushable,
  cancelMonthlyPayrollMonthClose,
  deleteMonthlyPayrollRun,
  generateMonthlyPayrollReportView,
  getMonthlyPayrollRunReport,
  inspectMonthlyPayrollSourcePeriods,
  listMonthlyPayrollRuns,
  updateMonthlyPayrollPushStatus
} from '../services/monthly-payroll/monthlyPayroll'
import {
  getSalaryWorkbookPrintPageSummary,
  printSalaryWorkbookViaExcel
} from '../services/monthly-payroll/printSalaryViaExcel'
import { splitBackpayWorkbookBySalaryType } from '../services/monthly-payroll/backpayPushWorkbook'
import {
  loadIntegratedActiveAggregates,
  loadIntegratedSimpleAggregates,
  loadTraffic002Total
} from '../services/monthly-payroll/monthlyPayrollDataLoaders'
import { computeSalaryQuotaMatchLocalSummary } from '../services/monthly-payroll/quotaMatchLocalSummary'
import {
  assertInsideBusinessRoots,
  payrollInstance,
  resolveSalaryPeriodOutputDirForRead
} from '../config/paths'
import type { PayrollInstanceSummary } from '../../shared/payrollInstance'
import {
  applyAnnualAdjustment,
  applySocialInsuranceBase,
  chooseAnnualAdjustmentFiles,
  exportSocialInsuranceBaseWorkbook,
  generatePersonalTaxImportWorkbook,
  previewAnnualAdjustment,
  previewSocialInsuranceBase
} from '../services/annualAdjustment'
import { getUnitSettingsLockState, readUnitSettings, writeUnitSettings } from '../services/unitSettings'
import {
  exportVoucherCheckRuleLibrary,
  importVoucherCheckRuleLibrary,
  readVoucherCheckRuleLibrary,
  resetVoucherCheckRuleLibrary,
  writeVoucherCheckRuleLibrary
} from '../services/voucherCheckRules'
import {
  exportUnifiedRuleLibrary,
  importUnifiedRuleLibrary,
  readUnifiedRuleLibrary,
  resetUnifiedRuleLibrary,
  writeUnifiedRuleLibrary
} from '../services/ruleLibrary'
import { resolveSchoolUnitSettings } from '../services/schoolLookup'
import { appendPushLog, ensurePushLogDir } from '../services/pushLog'
import { appendMainLog } from '../services/mainLog'
import {
  getCurrentAuthSession,
  login,
  logout,
  type AuthLoginInput,
  type AuthSession
} from '../core/auth/authService'
import {
  readMonthlyPayrollPrintSettings,
  writeMonthlyPayrollPrintSettings
} from '../services/printSettings'
import {
  readMonthlyPayrollSettings,
  writeMonthlyPayrollSettings
} from '../services/monthly-payroll/monthlyPayrollSettings'
import {
  listMonthlyPayrollSourceVersions,
  setMonthlyPayrollSourceVersionCurrent
} from '../services/monthly-payroll/monthlyPayrollSources'
import {
  listRecycleBinBatches,
  listRecycleBinRecords,
  restoreRecycleBinBatch
} from '../services/operationLog'
import {
  collectIntegrationLoginKey,
  getAutomationHelperStatus,
  openAutomationDebugFolder,
  switchIntegrationLoginKey
} from '../services/automation/automationHelper'
import { getPersonnelStatusViews } from '../services/personnelStatus'
import { exportWorksheetToExcel } from '../services/worksheetExport'
import { saveWorksheetFields } from '../services/worksheetFields'
import {
  applyHrMasterSyncFromIntegrated,
  previewHrMasterSyncFromIntegrated
} from '../services/hrMasterSync'
import {
  applyBudgetActiveMasterSync,
  previewBudgetActiveMasterSync
} from '../services/budgetActiveHrSync'
import { readPersonnelExpensePlanPrefill } from '../services/budget/personnelExpensePlanPrefill'
import { importBudgetXls, previewBudgetXls } from '../services/budgetExcelImport'
import {
  applyTeacherDetailMasterSync,
  previewTeacherDetailMasterSync
} from '../services/teacherDetailHrSync'
import {
  applyTownshipMasterSync,
  fillTownshipIdCardsByHrName,
  previewTownshipMasterSync
} from '../services/townshipHrSync'
import {
  drillStatReport,
  exportStatReport,
  runStatReport,
  STAT_REPORT_DEFS
} from '../services/statReports'
import {
  clearWorksheet,
  createRecord,
  deleteRecord,
  deleteRecords,
  listPersonnelChildRecords,
  listRecords,
  updateRecord,
  wipeAllWorksheetData,
  type PersonnelChildRecords
} from '../services/worksheetRecords'
import type {
  VoucherCheckRuleFileResult,
  VoucherCheckRuleLibrary
} from '../../shared/voucherCheckRules'
import type {
  UnifiedRuleLibrary,
  UnifiedRuleLibraryFileResult
} from '../../shared/ruleLibrary'

import type {
  AppSummary,
  BackupSummary,
  ConsistencyAuditApplyDirection,
  ConsistencyAuditApplyResult,
  ConsistencyAuditIssue,
  ConsistencyAuditResult,
  ImportBatchSummary,
  ImportPreview,
  ImportWatcherStatus,
  HrMasterSyncApplyResult,
  HrMasterSyncPreview,
  MasterSyncSelectionItem,
  StatReportDef,
  StatReportDrillResult,
  StatReportFilterClause,
  StatReportResult,
  BudgetActiveMasterSyncApplyResult,
  BudgetActiveMasterSyncPreview,
  TeacherDetailMasterSyncApplyResult,
  TeacherDetailMasterSyncPreview,
  TownshipIdCardFillResult,
  TownshipMasterSyncApplyResult,
  TownshipMasterSyncPreview,
  PivotConfig,
  PivotResult,
  WorkflowDefinition,
  WorkflowRunResult,
  WorkflowRunPayload,
  MonthlyPayrollReportResult,
  MonthlyPayrollArchiveResult,
  WorksheetMutationResult,
  WorksheetMeta,
  WorksheetRecordValue,
  WorksheetRecordsQuery,
  WorksheetRecordsResult,
  WorksheetField,
  LookupFailureEntry,
  MonthlyPayrollRun,
  MonthlyPayrollPushGuardResult,
  MonthlyPayrollPushStatus,
  MonthlyPayrollPushTarget,
  MonthlyPayrollSourceVersion,
  MonthlyPayrollSalaryPrintPageSummary,
  MonthlyPayrollPrintSettings,
  MonthlyPayrollSettings,
  RecycleBinBatch,
  RecycleBinRecord,
  RecycleBinRestoreResult,
  PrintRequest,
  PrinterSummary,
  UnitSettings,
  ActiveRetirementRevertPreview,
  ActiveRetirementRevertResult,
  ActiveRetirementTransferPreview,
  ActiveRetirementTransferResult,
  AnnualAdjustmentApplyInput,
  AnnualAdjustmentApplyResult,
  AnnualAdjustmentChooseFilesRequest,
  AnnualAdjustmentFilePick,
  AnnualAdjustmentPreview,
  AnnualAdjustmentPreviewInput,
  SocialBasePreviewInput,
  SocialBasePreview,
  SocialBaseApplyInput,
  SocialBaseApplyResult,
  ExchangeStatus,
  FullBackupSummary,
  ExchangePackagePreview,
  ExchangePackageBuildResult,
  ExchangePackageImportResult,
  ExchangeReceiptBuildResult,
  ExchangeReceiptImportResult,
  SalaryExportBackBuildResult,
  SalaryExportBackFileInput,
  SalaryExportBackImportResult,
  AutomationCaptureResult,
  AutomationHelperStatus,
  PerformancePayrollGenerateInput,
  PerformancePayrollGenerateResult,
  PerformancePayrollHistoryGenerateInput,
  PerformancePayrollLocalGenerateInput,
  PersonalTaxImportGenerateInput,
  PersonalTaxImportGenerateResult,
  PersonnelExpensePlanPrefillResult,
  BackpaySplitFile,
  LocalFileBase64,
  SalaryQuotaMatchLocalSummary,
  SocialInsuranceBaseExportInput,
  SocialInsuranceBaseExportResult
} from '../../shared/types'

export function createLicensedIpcMain(): Pick<IpcMain, 'handle'> {
  return createSecureIpcMain()
}


// 人员经费录入：只保留"单位设置"里配置的那个单位的核对表行（系统有多个单位时，避免录到别的单位）。
// 预算代码(=单位导入编码)优先匹配，其次按单位名称相互包含匹配；匹配不上时保持原样，避免误清空。
async function filterPersonnelExpensePrefillToUnit(
  prefill: PersonnelExpensePlanPrefillResult
): Promise<PersonnelExpensePlanPrefillResult> {
  if (!prefill.ok || prefill.rows.length <= 1) return prefill
  let unit: UnitSettings
  try {
    unit = await readUnitSettings()
  } catch {
    return prefill
  }
  const codeKey = (value: string): string => String(value || '').replace(/\s+/g, '').trim()
  const nameKey = (value: string): string =>
    String(value || '')
      .replace(/\s+/g, '')
      .replace(/^[0-9]{3,}/, '')
      .trim()
  const wantCode = codeKey(unit.unitImportCode)
  const wantName = nameKey(unit.unitFullName)
  if (!wantCode && !wantName) return prefill
  const matched = prefill.rows.filter((row) => {
    const rowCode = codeKey(row.budgetCode || '')
    const rowName = nameKey(row.unitName || '')
    if (wantCode && rowCode && rowCode === wantCode) return true
    if (wantName && rowName && (rowName.includes(wantName) || wantName.includes(rowName))) return true
    return false
  })
  if (matched.length === 0) return prefill
  return {
    ...prefill,
    rows: matched,
    message: (prefill.message ? prefill.message + '；' : '') + '已按单位设置过滤为 ' + matched.length + ' 个单位'
  }
}

export function registerAppIpc(): void {
  const ipcMain = createLicensedIpcMain()

  ipcMain.handle('app:get-version', (): string => app.getVersion())
  ipcMain.handle('app:get-instance', (): PayrollInstanceSummary => payrollInstance)
  ipcMain.handle('auth:get-session', (): AuthSession => getCurrentAuthSession())
  ipcMain.handle('auth:login', (_event, input: AuthLoginInput): AuthSession => login(input ?? {}))
  ipcMain.handle('auth:logout', (): AuthSession => logout())

  ipcMain.handle('app:get-summary', async (): Promise<AppSummary> => {
    await getDatabase()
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
  })

  ipcMain.handle('app:list-workflows', (): WorkflowDefinition[] => listWorkflows())

  ipcMain.handle('automation:helper-status', (): AutomationHelperStatus => {
    return getAutomationHelperStatus()
  })

  ipcMain.handle('automation:collect-login-key', (): Promise<AutomationCaptureResult> => {
    return collectIntegrationLoginKey()
  })

  ipcMain.handle('automation:switch-login-key', (_event, input: { keyText?: string; index?: number; pin?: string; confirm?: boolean }) => {
    return switchIntegrationLoginKey(input ?? {})
  })

  ipcMain.handle('automation:open-debug-folder', (): Promise<string> => {
    return openAutomationDebugFolder()
  })

  ipcMain.handle('consistency-audit:run', (): Promise<ConsistencyAuditResult> => {
    return runConsistencyAudit()
  })

  ipcMain.handle(
    'consistency-audit:apply',
    (
      _event,
      direction: ConsistencyAuditApplyDirection,
      issues: ConsistencyAuditIssue[]
    ): Promise<ConsistencyAuditApplyResult> => {
      return applyConsistencyAuditUpdates(direction, issues)
    }
  )

  ipcMain.handle('import-watcher:get-status', (): Promise<ImportWatcherStatus> => {
    return getImportWatcherStatus()
  })

  ipcMain.handle('import-watcher:choose-folder', (): Promise<ImportWatcherStatus> => {
    return chooseImportWatcherFolder()
  })

  ipcMain.handle('import-watcher:open-folder', (): Promise<ImportWatcherStatus> => {
    return openImportWatcherFolder()
  })

  ipcMain.handle('import-watcher:clear-logs', (): Promise<ImportWatcherStatus> => {
    return clearImportWatcherLogs()
  })

  registerExchangeIpc(ipcMain)
  registerUnifiedSyncIpc(ipcMain)

  ipcMain.handle(
    'personnel-expense-plan:prefill',
    async (
      _event,
      options?: { archive?: boolean }
    ): Promise<PersonnelExpensePlanPrefillResult> => {
      const status = await getImportWatcherStatus()
      const prefill = await readPersonnelExpensePlanPrefill(status.folderPath, options)
      return filterPersonnelExpensePrefillToUnit(prefill)
    }
  )

  ipcMain.handle(
    'salary-quota-match:local-summary',
    (): Promise<SalaryQuotaMatchLocalSummary> => computeSalaryQuotaMatchLocalSummary()
  )

  ipcMain.handle(
    'local-file:read-base64',
    async (_event, filePath: string): Promise<LocalFileBase64> => {
      const { readFileSync, statSync } = await import('node:fs')
      const { basename, extname } = await import('node:path')
      if (!filePath) throw new Error('文件路径为空')
      const ext = extname(filePath).toLowerCase()
      if (!['.xls', '.xlsx', '.csv'].includes(ext)) {
        throw new Error('只允许读取 Excel/CSV 导入文件')
      }
      assertInsideBusinessRoots(filePath, '导入文件')
      const buffer = readFileSync(filePath)
      const stat = statSync(filePath)
      return {
        filePath,
        fileName: basename(filePath),
        base64: buffer.toString('base64'),
        size: stat.size
      }
    }
  )

  ipcMain.handle(
    'monthly-payroll:split-backpay-by-salary-type',
    (_event, filePath: string): BackpaySplitFile[] => {
      return splitBackpayWorkbookBySalaryType(filePath)
    }
  )

  ipcMain.handle(
    'app:run-workflow',
    async (_event, workflowKey: string, payload?: WorkflowRunPayload): Promise<WorkflowRunResult> => {
      const database = await getDatabase()
      const result = await runWorkflow(workflowKey, payload)

      await run(
        database,
        `
          INSERT INTO workflow_runs (workflow_name, ok, affected_rows, messages, warnings)
          VALUES (?, ?, ?, ?, ?)
        `,
        [
          result.workflowName,
          result.ok ? 1 : 0,
          result.affectedRows,
          JSON.stringify(result.messages),
          JSON.stringify(result.warnings)
        ]
      )

      return result
    }
  )

  ipcMain.handle(
    'monthly-payroll:generate-report-view',
    (_event, payload?: WorkflowRunPayload): Promise<MonthlyPayrollReportResult> => {
      return generateMonthlyPayrollReportView(payload?.monthlyPayroll)
    }
  )

  ipcMain.handle(
    'monthly-payroll:inspect-source-periods',
    (_event, payload?: WorkflowRunPayload) => {
      return inspectMonthlyPayrollSourcePeriods(payload?.monthlyPayroll)
    }
  )

  registerIntegrationIpc(ipcMain)

  registerPushImportIpc(ipcMain)
  registerHistoryBudgetCompareIpc(ipcMain)

  ipcMain.handle('app:open-path', async (_event, path: string): Promise<string> => {
    return shell.openPath(path)
  })

  // 打开当月「工资数据」文件夹：新根优先，回退旧位置；目录不存在则先建再打开。
  ipcMain.handle(
    'salary-output:open-period-folder',
    async (_event, year: number, month: number): Promise<string> => {
      const { existsSync, mkdirSync } = await import('node:fs')
      const dir = resolveSalaryPeriodOutputDirForRead(Number(year), Number(month))
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      return shell.openPath(dir)
    }
  )

  // 渲染层/webview 自动化日志统一落盘到主进程日志文件（R-07/A3）
  ipcMain.handle('app-log:append', (_event, source: string, line: string): void => {
    appendMainLog('info', `renderer:${String(source || 'unknown').slice(0, 40)}`, String(line ?? '').slice(0, 2000))
  })

  // 一体化推送过程日志：渲染进程逐行写入，按天分文件，便于内网排查
  ipcMain.handle('push-log:append', async (_event, line: string): Promise<void> => {
    try {
      await appendPushLog(String(line ?? ''))
    } catch (error) {
      console.warn('写入推送日志失败', error)
    }
  })

  ipcMain.handle('push-log:open-folder', async (): Promise<string> => {
    const dir = await ensurePushLogDir()
    return shell.openPath(dir)
  })

  registerPrintAndRunsIpc(ipcMain)

  registerAdjustmentIpc(ipcMain)

  registerSettingsRulesIpc(ipcMain)

  registerWorksheetDataIpc(ipcMain)

  registerSyncReportsIpc(ipcMain)
}
