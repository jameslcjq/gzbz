import { contextBridge, ipcRenderer } from 'electron'
import type { PortalFrameExecutionResult } from '../shared/portalAutomationInstall'
import type { PayrollInstanceSummary } from '../shared/payrollInstance'
import type {
  TravelApplicationDeleteResult,
  TravelApplicationListResult,
  TravelIntegrationStatus,
  TravelListQuery,
  TravelReimbursementPreparation
} from '../shared/travelReimbursement'
import type {
  AppSummary,
  BackupSummary,
  ConsistencyAuditApplyDirection,
  ConsistencyAuditApplyResult,
  ConsistencyAuditIssue,
  ConsistencyAuditResult,
  AutomationCaptureResult,
  AutomationHelperStatus,
  AutomationKeySwitchResult,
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
  TeacherDetailMasterSyncApplyResult,
  TeacherDetailMasterSyncPreview,
  TownshipIdCardFillResult,
  TownshipMasterSyncApplyResult,
  TownshipMasterSyncPreview,
  LookupFailureEntry,
  PersonnelExpensePlanPrefillResult,
  SalaryQuotaMatchLocalSummary,
  PivotConfig,
  PivotResult,
  WorkflowDefinition,
  MonthlyPayrollImportFileResult,
  MonthlyPayrollReportResult,
  MonthlyPayrollArchiveResult,
  WorkflowRunResult,
  WorkflowRunPayload,
  WorksheetMutationResult,
  WorksheetField,
  WorksheetRecordValue,
  WorksheetRecordsQuery,
  WorksheetRecordsResult,
  MonthlyPayrollRun,
  MonthlyPayrollPushGuardResult,
  MonthlyPayrollPushStatus,
  MonthlyPayrollPushTarget,
  MonthlyPayrollReviewStatus,
  MonthlyPayrollSourceVersion,
  MonthlyPayrollSourcePeriodInspection,
  MonthlyPayrollSalaryPrintPageSummary,
  MonthlyPayrollPrintSettings,
  SalaryPrintPaper,
  SalaryPrintExtraSheet,
  MonthlyPayrollSettings,
  OperationHistoryBatch,
  OperationHistoryUndoResult,
  RecycleBinBatch,
  RecycleBinRecord,
  RecycleBinRestoreResult,
  PrintRequest,
  PrinterSummary,
  UnitSettings,
  UnitSettingsLockState,
  AnnualAdjustmentApplyInput,
  AnnualAdjustmentApplyResult,
  AnnualAdjustmentChooseFilesRequest,
  AnnualAdjustmentFilePick,
  AnnualAdjustmentPreview,
  AnnualAdjustmentPreviewInput,
  PerformancePayrollGenerateInput,
  PerformancePayrollGenerateResult,
  PerformancePayrollHistoryGenerateInput,
  PersonalTaxImportGenerateInput,
  PersonalTaxImportGenerateResult,
  SocialBasePreviewInput,
  SocialBasePreview,
  SocialBaseApplyInput,
  SocialBaseApplyResult,
  SocialInsuranceBaseExportInput,
  SocialInsuranceBaseExportResult,
  FullBackupSummary,
  MailAccountView,
  MailAccount,
  MailDownloadRule,
  MailDownloadLog,
  MailDownloadRecord,
  MailCheckProgress,
  LocalFileBase64,
  BackpaySplitFile,
  UnifiedSyncAutoResult,
  UnifiedSyncAutoSettings,
  SalaryBriefApplyInput,
  SalaryBriefApplyResult,
  SalaryBriefPreview,
  SalaryBriefPreviewInput,
  SalaryBriefRevertResult,
  TownshipCheckApplyResult,
  RetireeHousingApplyInput,
  RetireeHousingApplyResult,
  RetireeHousingPreview,
  RetireeHousingRevertResult,
  TownshipCheckPreview,
  TownshipCheckRevertResult,
  MonthlyPayrollPushFileResult,
  MonthlyPayrollSalaryPushPlan,
  ActiveRetirementRevertPreview,
  ActiveRetirementRevertResult,
  ActiveRetirementTransferPreview,
  ActiveRetirementTransferResult
} from '../shared/types'
import type {
  HistorySalaryClearResult,
  HistorySalaryPeriod,
  HistorySalaryPeriodSummary,
  HistorySalaryRecord,
  HistorySalaryRecordPage,
  HistorySalaryRecordQuery,
  HistorySalarySyncResult
} from '../shared/historySalary'
import type {
  SyncInitialActionResult,
  UnifiedSyncConflict,
  UnifiedSyncRunResult,
  UnifiedSyncStatus
} from '../shared/sync/runtime'
import type {
  VoucherCheckRuleFileResult,
  VoucherCheckRuleLibrary
} from '../shared/voucherCheckRules'
import type {
  UnifiedRuleLibrary,
  UnifiedRuleLibraryFileResult
} from '../shared/ruleLibrary'
import type { AuthSession } from '../main/core/auth/authService'
import type {
  ExternalSiteCredentialInput,
  ExternalSiteCredentialMeta,
  ExternalSiteCredentialsMeta,
  ExternalSiteUrls
} from '../shared/externalSites'

// 沙箱 preload 不读取环境变量；实例信息由主进程明确传入。
const instanceArg = process.argv.find(value => value.startsWith('--payroll-instance-summary='))
if (!instanceArg) throw new Error('缺少安装实例信息')
const appInstance: PayrollInstanceSummary = JSON.parse(decodeURIComponent(instanceArg.slice('--payroll-instance-summary='.length)))

type PivotConfigSummary = {
  id: number
  name: string
  primaryWorksheetId: string
  primaryWorksheetName: string
  createdAt: string
  updatedAt: string
}

type LookupFailureQuery = {
  workflow?: string
  worksheet?: string
  search?: string
  limit?: number
  offset?: number
}

const salaryApi = {
  appInstance,
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version'),
  getAppInstance: (): Promise<PayrollInstanceSummary> => ipcRenderer.invoke('app:get-instance'),
  authGetSession: (): Promise<AuthSession> => ipcRenderer.invoke('auth:get-session'),
  authLogin: (username: string, password: string, remember = true): Promise<AuthSession> =>
    ipcRenderer.invoke('auth:login', { username, password, remember }),
  authLogout: (): Promise<AuthSession> => ipcRenderer.invoke('auth:logout'),
  licenseStatus: () => ipcRenderer.invoke('license:status'),
  licenseCheck: (licenseKey?: string) => ipcRenderer.invoke('license:check', licenseKey),
  licenseClaimTrial: (customerName: string, customerCode?: string) =>
    ipcRenderer.invoke('license:claimTrial', customerName, customerCode),
  licenseGetKey: () => ipcRenderer.invoke('license:getKey'),
  licenseSaveKey: (licenseKey: string) => ipcRenderer.invoke('license:saveKey', licenseKey),
  licenseGetServerUrl: () => ipcRenderer.invoke('license:getServerUrl'),
  licenseDeviceInfo: (licenseKey?: string) => ipcRenderer.invoke('license:deviceInfo', licenseKey),
  licenseExportMachineRequest: (licenseKey?: string) =>
    ipcRenderer.invoke('license:exportMachineRequest', licenseKey),
  licenseImportOffline: () => ipcRenderer.invoke('license:importOffline'),
  getSummary: (): Promise<AppSummary> => ipcRenderer.invoke('app:get-summary'),
  runConsistencyAudit: (): Promise<ConsistencyAuditResult> =>
    ipcRenderer.invoke('consistency-audit:run'),
  applyConsistencyAudit: (
    direction: ConsistencyAuditApplyDirection,
    issues: ConsistencyAuditIssue[]
  ): Promise<ConsistencyAuditApplyResult> =>
    ipcRenderer.invoke('consistency-audit:apply', direction, issues),
  getAutomationHelperStatus: (): Promise<AutomationHelperStatus> =>
    ipcRenderer.invoke('automation:helper-status'),
  collectIntegrationLoginKey: (): Promise<AutomationCaptureResult> =>
    ipcRenderer.invoke('automation:collect-login-key'),
  switchIntegrationLoginKey: (
    keyText: string,
    index?: number,
    options?: { pin?: string; confirm?: boolean }
  ): Promise<AutomationKeySwitchResult> =>
    ipcRenderer.invoke('automation:switch-login-key', { keyText, index, ...options }),
  openAutomationDebugFolder: (): Promise<string> =>
    ipcRenderer.invoke('automation:open-debug-folder'),

  getImportWatcherStatus: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:get-status'),
  chooseImportWatcherFolder: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:choose-folder'),
  openImportWatcherFolder: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:open-folder'),
  clearImportWatcherLogs: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:clear-logs'),
  listHistorySalaryPeriods: (): Promise<HistorySalaryPeriodSummary[]> =>
    ipcRenderer.invoke('history-salary:list-periods'),
  listHistorySalaryRecords: (period: HistorySalaryPeriod): Promise<HistorySalaryRecord[]> =>
    ipcRenderer.invoke('history-salary:list-records', period),
  /** 单条记录的「原始字段」——分页列表不带它，点开详情时才取。 */
  getHistorySalaryRecordRaw: (recordId: number): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke('history-salary:get-record-raw', recordId),
  queryHistorySalaryRecords: (query: HistorySalaryRecordQuery): Promise<HistorySalaryRecordPage> =>
    ipcRenderer.invoke('history-salary:query-records', query),
  syncMissingHistorySalary: (): Promise<HistorySalarySyncResult> =>
    ipcRenderer.invoke('history-salary:sync-missing'),
  importHistorySalaryFiles: (): Promise<HistorySalarySyncResult> =>
    ipcRenderer.invoke('history-salary:import-files'),
  resyncHistorySalaryPeriod: (period: HistorySalaryPeriod): Promise<HistorySalarySyncResult> =>
    ipcRenderer.invoke('history-salary:resync-period', period),
  clearAllHistorySalary: (): Promise<HistorySalaryClearResult> =>
    ipcRenderer.invoke('history-salary:clear-all'),
  getUnifiedSyncStatus: (): Promise<UnifiedSyncStatus> =>
    ipcRenderer.invoke('sync:get-status'),
  createUnifiedSyncInitialPackage: (): Promise<SyncInitialActionResult> =>
    ipcRenderer.invoke('sync:create-initial-package'),
  importUnifiedSyncInitialPackage: (): Promise<SyncInitialActionResult> =>
    ipcRenderer.invoke('sync:import-initial-package'),
  chooseUnifiedSyncMedia: (): Promise<UnifiedSyncStatus> =>
    ipcRenderer.invoke('sync:choose-media'),
  runUnifiedSync: (): Promise<UnifiedSyncRunResult> =>
    ipcRenderer.invoke('sync:run'),
  getAutoSyncSettings: (): Promise<UnifiedSyncAutoSettings> => ipcRenderer.invoke('sync:get-auto-settings'),
  setAutoSyncSettings: (input: Partial<UnifiedSyncAutoSettings>): Promise<UnifiedSyncAutoSettings> =>
    ipcRenderer.invoke('sync:set-auto-settings', input),
  // 自动同步有结果（收到数据、冲突、失败）时主进程推过来；返回取消订阅函数。
  onAutoSyncResult: (handler: (result: UnifiedSyncAutoResult) => void): (() => void) => {
    const listener = (_event: unknown, result: UnifiedSyncAutoResult): void => handler(result)
    ipcRenderer.on('unified-sync:auto-result', listener)
    return () => ipcRenderer.removeListener('unified-sync:auto-result', listener)
  },
  resetUnifiedSync: (): Promise<UnifiedSyncStatus> =>
    ipcRenderer.invoke('sync:reset'),
  listUnifiedSyncConflicts: (): Promise<UnifiedSyncConflict[]> =>
    ipcRenderer.invoke('sync:list-conflicts'),
  resolveUnifiedSyncConflict: (
    conflictId: number,
    decision: 'keep-local' | 'take-peer'
  ): Promise<UnifiedSyncStatus> =>
    ipcRenderer.invoke('sync:resolve-conflict', conflictId, decision),
  getPersonnelExpensePlanPrefill: (options?: { archive?: boolean }): Promise<PersonnelExpensePlanPrefillResult> =>
    ipcRenderer.invoke('personnel-expense-plan:prefill', options),
  getSalaryQuotaMatchLocalSummary: (): Promise<SalaryQuotaMatchLocalSummary> =>
    ipcRenderer.invoke('salary-quota-match:local-summary'),
  readLocalFileBase64: (filePath: string): Promise<LocalFileBase64> =>
    ipcRenderer.invoke('local-file:read-base64', filePath),
  splitBackpayWorkbookBySalaryType: (filePath: string): Promise<BackpaySplitFile[]> =>
    ipcRenderer.invoke('monthly-payroll:split-backpay-by-salary-type', filePath),
  prepareMonthlyPayrollSalaryPush: (runId: number): Promise<MonthlyPayrollSalaryPushPlan> =>
    ipcRenderer.invoke('monthly-payroll:prepare-salary-push', runId),
  recordMonthlyPayrollPushFileResult: (runId: number, result: MonthlyPayrollPushFileResult): Promise<void> =>
    ipcRenderer.invoke('monthly-payroll:record-push-file-result', runId, result),

  listWorkflows: (): Promise<WorkflowDefinition[]> => ipcRenderer.invoke('app:list-workflows'),
  runWorkflow: (workflowKey: string, payload?: WorkflowRunPayload): Promise<WorkflowRunResult> =>
    ipcRenderer.invoke('app:run-workflow', workflowKey, payload),
  generateMonthlyPayrollReportView: (
    payload?: WorkflowRunPayload
  ): Promise<MonthlyPayrollReportResult> =>
    ipcRenderer.invoke('monthly-payroll:generate-report-view', payload),
  inspectMonthlyPayrollSourcePeriods: (
    payload?: WorkflowRunPayload
  ): Promise<MonthlyPayrollSourcePeriodInspection> =>
    ipcRenderer.invoke('monthly-payroll:inspect-source-periods', payload),
  openIntegrationExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke('integration:open-external', url),
  execInAllPortalFrames: (
    webContentsId: number,
    code: string
  ): Promise<PortalFrameExecutionResult> =>
    ipcRenderer.invoke('integration:exec-in-all-frames', { webContentsId, code }),
  getPortalToken: (
    webContentsId: number
  ): Promise<{ ok: true; token: string; source: string } | { ok: false; reason: string }> =>
    ipcRenderer.invoke('integration:get-portal-token', { webContentsId }),
  drainAllPortalFrames: (
    webContentsId: number,
    code: string
  ): Promise<
    | { ok: true; results: Array<{ frameUrl: string; value: unknown }> }
    | { ok: false; reason: string }
  > => ipcRenderer.invoke('integration:drain-all-frames', { webContentsId, code }),
  savePortalRecording: (
    json: string,
    defaultFileName?: string
  ): Promise<{ ok: true; path: string } | { ok: false; reason: string; canceled?: boolean }> =>
    ipcRenderer.invoke('integration:save-recording', { json, defaultFileName }),
  capturePortalRecordingScreenshot: (
    webContentsId: number,
    options: { sessionId: string; sequence: number; kind?: string }
  ): Promise<{
    ok: true
    path: string
    fileName: string
    folder: string
  } | { ok: false; reason: string }> =>
    ipcRenderer.invoke('integration:capture-recording-screenshot', {
      webContentsId,
      ...options
    }),
  startPortalNativeRecording: (
    sessionId: string,
    webContentsIds: number[],
    installCode?: string
  ): Promise<{ ok: true; attached: number; tracked: number } | { ok: false; reason: string }> =>
    ipcRenderer.invoke('integration:native-recorder-start', { sessionId, webContentsIds, installCode }),
  drainPortalNativeRecording: (
    sessionId: string
  ): Promise<{ ok: true; events: Array<Record<string, unknown>> }> =>
    ipcRenderer.invoke('integration:native-recorder-drain', { sessionId }),
  stopPortalNativeRecording: (
    sessionId: string
  ): Promise<{ ok: true; events: Array<Record<string, unknown>> }> =>
    ipcRenderer.invoke('integration:native-recorder-stop', { sessionId }),
  savePortalDomRecord: (
    payload: unknown
  ): Promise<{ ok: true; filePath: string } | { ok: false; reason: string }> =>
    ipcRenderer.invoke('portal-recorder:save', payload),
  onWebviewDownloadDone: (
    handler: (payload: {
      ok: boolean
      state: string
      originalName: string
      savedPath: string
      url: string
      kind?: string
      isBudget?: boolean
      reason?: string
      unitName?: string
    }) => void
  ): (() => void) => {
    const listener = (
      _event: unknown,
      payload: {
        ok: boolean
        state: string
        originalName: string
        savedPath: string
        url: string
        kind?: string
        isBudget?: boolean
        reason?: string
        unitName?: string
      }
    ): void => handler(payload)
    ipcRenderer.on('integration:webview-download-done', listener)
    return () => ipcRenderer.removeListener('integration:webview-download-done', listener)
  },
  onWebviewOpenTabRequest: (
    handler: (payload: { sourceWebContentsId: number; url: string; disposition?: string }) => void
  ): (() => void) => {
    const listener = (
      _event: unknown,
      payload: { sourceWebContentsId: number; url: string; disposition?: string }
    ): void => handler(payload)
    ipcRenderer.on('integration:webview-open-tab', listener)
    return () => ipcRenderer.removeListener('integration:webview-open-tab', listener)
  },
  parseInsuranceImportXlsx: (
    filePath: string
  ): Promise<
    | { ok: true; records: Array<Record<string, string>> }
    | { ok: false; reason: string }
  > => ipcRenderer.invoke('insurance-push:parse-xlsx', { filePath }),
  readVoucherXlsx: (
    filePath: string
  ): Promise<
    | { ok: true; base64: string; fileName: string; size: number }
    | { ok: false; reason: string }
  > => ipcRenderer.invoke('voucher-push:read-xlsx', { filePath }),
  /** 只能在三张表为空时初始化；确需重置请先清空三张表。 */
  initializeIntegratedSalaryData: (
    files: import('@shared/types').IntegratedSalaryInitializationFile[]
  ): Promise<import('@shared/types').IntegratedSalaryInitializationResult> =>
    ipcRenderer.invoke('integrated-salary:initialize', files),
  // 临时人员工资社保。只在单位设置了「有临时人员」时才会被调用。
  listTemporaryPayrollImportCandidates: (): Promise<string[]> =>
    ipcRenderer.invoke('temporary-payroll:list-import-candidates'),
  listTemporaryPayrollPeriods: (): Promise<
    import('@shared/temporaryPayroll').TemporaryPayrollPeriodSummary[]
  > => ipcRenderer.invoke('temporary-payroll:list-periods'),
  previewTemporaryPayrollImport: (
    fileName: string,
    period?: string
  ): Promise<import('@shared/temporaryPayroll').TemporaryPayrollImportPreview> =>
    ipcRenderer.invoke('temporary-payroll:preview-import', fileName, period),
  commitTemporaryPayrollImport: (
    fileName: string,
    period?: string
  ): Promise<import('@shared/temporaryPayroll').TemporaryPayrollImportResult> =>
    ipcRenderer.invoke('temporary-payroll:commit-import', fileName, period),
  reconcileTemporaryPayroll: (
    period: string,
    declarationFileName: string
  ): Promise<import('@shared/insuranceDeclaration').TemporaryPayrollReconcileReport> =>
    ipcRenderer.invoke('temporary-payroll:reconcile', period, declarationFileName),
  getUnitSettings: (): Promise<UnitSettings> => ipcRenderer.invoke('unit-settings:get'),
  getUnitSettingsLockState: (): Promise<UnitSettingsLockState> =>
    ipcRenderer.invoke('unit-settings:lock-state'),
  resolveSchoolUnitSettings: (budgetUnitCode: string): Promise<Partial<UnitSettings> | null> =>
    ipcRenderer.invoke('unit-settings:resolve-school', budgetUnitCode),
  setUnitSettings: (settings: UnitSettings): Promise<UnitSettings> =>
    ipcRenderer.invoke('unit-settings:set', settings),
  getExternalSiteUrls: (): Promise<ExternalSiteUrls> => ipcRenderer.invoke('external-sites:get'),
  setExternalSiteUrls: (urls: ExternalSiteUrls): Promise<ExternalSiteUrls> =>
    ipcRenderer.invoke('external-sites:set', urls),
  getExternalSiteCredentials: (): Promise<ExternalSiteCredentialsMeta> =>
    ipcRenderer.invoke('external-site-cred:get'),
  setExternalSiteCredential: (
    input: ExternalSiteCredentialInput
  ): Promise<ExternalSiteCredentialMeta> => ipcRenderer.invoke('external-site-cred:set', input),
  getVoucherCheckRuleLibrary: (): Promise<VoucherCheckRuleLibrary> =>
    ipcRenderer.invoke('voucher-check-rules:get'),
  setVoucherCheckRuleLibrary: (library: VoucherCheckRuleLibrary): Promise<VoucherCheckRuleLibrary> =>
    ipcRenderer.invoke('voucher-check-rules:set', library),
  resetVoucherCheckRuleLibrary: (): Promise<VoucherCheckRuleLibrary> =>
    ipcRenderer.invoke('voucher-check-rules:reset'),
  exportVoucherCheckRuleLibrary: (): Promise<VoucherCheckRuleFileResult> =>
    ipcRenderer.invoke('voucher-check-rules:export'),
  importVoucherCheckRuleLibrary: (): Promise<VoucherCheckRuleFileResult> =>
    ipcRenderer.invoke('voucher-check-rules:import'),
  getRuleLibrary: (): Promise<UnifiedRuleLibrary> =>
    ipcRenderer.invoke('rule-library:get'),
  setRuleLibrary: (library: UnifiedRuleLibrary): Promise<UnifiedRuleLibrary> =>
    ipcRenderer.invoke('rule-library:set', library),
  resetRuleLibrary: (): Promise<UnifiedRuleLibrary> =>
    ipcRenderer.invoke('rule-library:reset'),
  exportRuleLibrary: (): Promise<UnifiedRuleLibraryFileResult> =>
    ipcRenderer.invoke('rule-library:export'),
  importRuleLibrary: (): Promise<UnifiedRuleLibraryFileResult> =>
    ipcRenderer.invoke('rule-library:import'),
  getMonthlyPayrollSettings: (): Promise<MonthlyPayrollSettings> =>
    ipcRenderer.invoke('monthly-payroll:settings:get'),
  // 合并式更新：只传要改的字段，未传的保持原值（见 monthlyPayrollSettings.ts）。
  setMonthlyPayrollSettings: (
    settings: Partial<MonthlyPayrollSettings>
  ): Promise<MonthlyPayrollSettings> =>
    ipcRenderer.invoke('monthly-payroll:settings:set', settings),
  listMonthlyPayrollRuns: (): Promise<MonthlyPayrollRun[]> =>
    ipcRenderer.invoke('monthly-payroll:list-runs'),
  prewarmMonthlyPayrollPrintSummary: (payload: {
    salaryWorkbookPath?: string
    taxWorkbookPath?: string
  }): Promise<void> => ipcRenderer.invoke('monthly-payroll:prewarm-print-summary', payload),
  listMonthlyPayrollSourceVersions: (
    year: number,
    month: number
  ): Promise<MonthlyPayrollSourceVersion[]> =>
    ipcRenderer.invoke('monthly-payroll:list-source-versions', year, month),
  setMonthlyPayrollSourceVersionCurrent: (id: number): Promise<MonthlyPayrollSourceVersion> =>
    ipcRenderer.invoke('monthly-payroll:set-source-version-current', id),
  updateMonthlyPayrollPushStatus: (
    id: number,
    target: MonthlyPayrollPushTarget,
    status: MonthlyPayrollPushStatus
  ): Promise<MonthlyPayrollRun> =>
    ipcRenderer.invoke('monthly-payroll:update-push-status', id, target, status),
  updateMonthlyPayrollReviewStatus: (
    id: number,
    status: MonthlyPayrollReviewStatus
  ): Promise<MonthlyPayrollRun> =>
    ipcRenderer.invoke('monthly-payroll:update-review-status', id, status),
  assertMonthlyPayrollRunPushable: (id: number): Promise<MonthlyPayrollPushGuardResult> =>
    ipcRenderer.invoke('monthly-payroll:assert-pushable', id),
  deleteMonthlyPayrollRun: (id: number): Promise<boolean> =>
    ipcRenderer.invoke('monthly-payroll:delete-run', id),
  archiveMonthlyPayrollRun: (id: number): Promise<MonthlyPayrollArchiveResult> =>
    ipcRenderer.invoke('monthly-payroll:archive-run', id),
  cancelMonthlyPayrollMonthClose: (id: number): Promise<MonthlyPayrollRun> =>
    ipcRenderer.invoke('monthly-payroll:cancel-month-close', id),
  getMonthlyPayrollRunReport: (id: number): Promise<MonthlyPayrollReportResult | null> =>
    ipcRenderer.invoke('monthly-payroll:get-run-report', id),
  /** 从月结快照把四个一体化导入文件重出到本机（同步过来的记录没有文件，推送前先调它）。 */
  exportMonthlyPayrollImportFiles: (id: number): Promise<MonthlyPayrollImportFileResult> =>
    ipcRenderer.invoke('monthly-payroll:export-import-files', id),
  getSalaryWorkbookPrintPageSummary: (request: {
    integratedPeriod?: { year: number; month: number }
    salaryWorkbookPath: string
    salaryWorkbookFallbackPaths?: string[]
    taxWorkbookPath?: string
    taxWorkbookFallbackPaths?: string[]
    paper: SalaryPrintPaper
    extraSheets?: SalaryPrintExtraSheet[]
    onlySheetCandidates?: string[]
  }): Promise<MonthlyPayrollSalaryPrintPageSummary> =>
    ipcRenderer.invoke('monthly-payroll:salary-print-page-summary', request),
  // 工资表 HTML 打印（不依赖驱动自定义纸；paper: 'a4' | 'small'=210×130）。
  printSalaryWorkbookHtml: (request: {
    integratedPeriod?: { year: number; month: number }
    salaryWorkbookPath: string
    salaryWorkbookFallbackPaths?: string[]
    taxWorkbookPath?: string
    taxWorkbookFallbackPaths?: string[]
    paper: SalaryPrintPaper
    extraSheets?: SalaryPrintExtraSheet[]
    onlySheetCandidates?: string[]
    printerName?: string
    pageRanges?: Array<{ from: number; to: number }>
  }): Promise<void> => ipcRenderer.invoke('monthly-payroll:print-salary-html', request),
  // 获取与打印、PDF 同源的网页版工资表，供报表页签内嵌显示。
  getSalaryWorkbookHtml: (request: {
    integratedPeriod?: { year: number; month: number }
    salaryWorkbookPath: string
    salaryWorkbookFallbackPaths?: string[]
    taxWorkbookPath?: string
    taxWorkbookFallbackPaths?: string[]
    paper: SalaryPrintPaper
    extraSheets?: SalaryPrintExtraSheet[]
    onlySheetCandidates?: string[]
  }): Promise<string> => ipcRenderer.invoke('monthly-payroll:get-salary-html', request),
  // 工资表导出 PDF（落「数据输出」，返回文件路径）。
  exportSalaryWorkbookPdf: (request: {
    integratedPeriod?: { year: number; month: number }
    salaryWorkbookPath: string
    salaryWorkbookFallbackPaths?: string[]
    taxWorkbookPath?: string
    taxWorkbookFallbackPaths?: string[]
    paper: SalaryPrintPaper
    extraSheets?: SalaryPrintExtraSheet[]
    extraSheetsBeforeWorkbook?: boolean
  }): Promise<{ pdfPath: string }> =>
    ipcRenderer.invoke('monthly-payroll:export-salary-pdf', request),
  // 工资报账页「导出Excel」（本地数据模式，落「数据输出」，返回文件路径）。
  exportSalaryExcel: (period: { year: number; month: number }): Promise<{ filePath: string; sheetNames: string[] }> =>
    ipcRenderer.invoke('monthly-payroll:export-salary-excel', period),
  previewSalaryBrief: (input: SalaryBriefPreviewInput): Promise<SalaryBriefPreview> =>
    ipcRenderer.invoke('salary-brief:preview', input),
  applySalaryBrief: (input: SalaryBriefApplyInput): Promise<SalaryBriefApplyResult> =>
    ipcRenderer.invoke('salary-brief:apply', input),
  revertLastSalaryBrief: (): Promise<SalaryBriefRevertResult> => ipcRenderer.invoke('salary-brief:revert-last'),
  previewTownshipCheck: (): Promise<TownshipCheckPreview> => ipcRenderer.invoke('township-check:preview'),
  applyTownshipCheck: (input: { selectedKeys: string[] }): Promise<TownshipCheckApplyResult> =>
    ipcRenderer.invoke('township-check:apply', input),
  revertLastTownshipCheck: (): Promise<TownshipCheckRevertResult> => ipcRenderer.invoke('township-check:revert-last'),
  previewRetireeHousing: (input: { filePath: string }): Promise<RetireeHousingPreview> =>
    ipcRenderer.invoke('retiree-housing:preview', input),
  applyRetireeHousing: (input: RetireeHousingApplyInput): Promise<RetireeHousingApplyResult> =>
    ipcRenderer.invoke('retiree-housing:apply', input),
  revertLastRetireeHousing: (): Promise<RetireeHousingRevertResult> => ipcRenderer.invoke('retiree-housing:revert-last'),
  chooseAnnualAdjustmentFiles: (
    request: AnnualAdjustmentChooseFilesRequest
  ): Promise<AnnualAdjustmentFilePick[] | null> =>
    ipcRenderer.invoke('annual-adjustment:choose-files', request),
  previewAnnualAdjustment: (
    input: AnnualAdjustmentPreviewInput
  ): Promise<AnnualAdjustmentPreview> => ipcRenderer.invoke('annual-adjustment:preview', input),
  applyAnnualAdjustment: (
    input: AnnualAdjustmentApplyInput
  ): Promise<AnnualAdjustmentApplyResult> => ipcRenderer.invoke('annual-adjustment:apply', input),
  generatePersonalTaxImport: (
    input: PersonalTaxImportGenerateInput
  ): Promise<PersonalTaxImportGenerateResult> =>
    ipcRenderer.invoke('personal-tax:generate-import', input),
  exportSocialInsuranceBase: (
    input: SocialInsuranceBaseExportInput
  ): Promise<SocialInsuranceBaseExportResult> =>
    ipcRenderer.invoke('social-insurance:export-base', input),
  previewSocialInsuranceBase: (input: SocialBasePreviewInput): Promise<SocialBasePreview> =>
    ipcRenderer.invoke('social-base:preview', input),
  applySocialInsuranceBase: (input: SocialBaseApplyInput): Promise<SocialBaseApplyResult> =>
    ipcRenderer.invoke('social-base:apply', input),
  generatePerformancePayroll: (
    input: PerformancePayrollGenerateInput
  ): Promise<PerformancePayrollGenerateResult> =>
    ipcRenderer.invoke('performance-payroll:generate', input),
  generatePerformancePayrollFromHistory: (
    input: PerformancePayrollHistoryGenerateInput
  ): Promise<PerformancePayrollGenerateResult> =>
    ipcRenderer.invoke('performance-payroll:generate-from-history', input),
  openLocalPath: (path: string): Promise<string> => ipcRenderer.invoke('app:open-path', path),
  openSalaryPeriodFolder: (year: number, month: number): Promise<string> =>
    ipcRenderer.invoke('salary-output:open-period-folder', year, month),
  appendPushLog: (line: string): Promise<void> => ipcRenderer.invoke('push-log:append', line),
  appendAppLog: (source: string, line: string): Promise<void> =>
    ipcRenderer.invoke('app-log:append', source, line),
  openPushLogFolder: (): Promise<string> => ipcRenderer.invoke('push-log:open-folder'),
  listPrinters: (): Promise<PrinterSummary[]> => ipcRenderer.invoke('print:list-printers'),
  printCurrentView: (request?: PrintRequest): Promise<void> =>
    ipcRenderer.invoke('print:current-view', request ?? {}),
  getMonthlyPayrollPrintSettings: (): Promise<MonthlyPayrollPrintSettings> =>
    ipcRenderer.invoke('monthly-payroll:print-settings:get'),
  setMonthlyPayrollPrintSettings: (
    settings: MonthlyPayrollPrintSettings
  ): Promise<MonthlyPayrollPrintSettings> =>
    ipcRenderer.invoke('monthly-payroll:print-settings:set', settings),

  listWorksheetRecords: (
    worksheetId: string,
    query?: WorksheetRecordsQuery
  ): Promise<WorksheetRecordsResult> =>
    ipcRenderer.invoke('worksheet:list-records', worksheetId, query),
  createWorksheetRecord: (
    worksheetId: string,
    values: Record<string, WorksheetRecordValue>
  ): Promise<WorksheetMutationResult & { recordId: number }> =>
    ipcRenderer.invoke('worksheet:create-record', worksheetId, values),
  updateWorksheetRecord: (
    worksheetId: string,
    recordId: number,
    values: Record<string, WorksheetRecordValue>
  ): Promise<WorksheetMutationResult> =>
    ipcRenderer.invoke('worksheet:update-record', worksheetId, recordId, values),
  deleteWorksheetRecord: (
    worksheetId: string,
    recordId: number
  ): Promise<WorksheetMutationResult> =>
    ipcRenderer.invoke('worksheet:delete-record', worksheetId, recordId),
  deleteWorksheetRecords: (
    worksheetId: string,
    recordIds: number[]
  ): Promise<WorksheetMutationResult> =>
    ipcRenderer.invoke('worksheet:delete-records', worksheetId, recordIds),
  previewActiveRetirementTransfer: (
    recordId: number
  ): Promise<ActiveRetirementTransferPreview> =>
    ipcRenderer.invoke('worksheet:preview-active-retirement-transfer', recordId),
  retireActiveEmployee: (
    recordId: number
  ): Promise<ActiveRetirementTransferResult> =>
    ipcRenderer.invoke('worksheet:retire-active-employee', recordId),
  clearWorksheet: (worksheetId: string): Promise<WorksheetMutationResult> =>
    ipcRenderer.invoke('worksheet:clear', worksheetId),
  listPersonnelChildRecords: (
    idCardValue: string
  ): Promise<Array<{ worksheetName: string; fields: Array<{ name: string; columnName: string }>; rows: Record<string, unknown>[] }>> =>
    ipcRenderer.invoke('worksheet:personnel-child-records', idCardValue),
  exportWorksheet: (
    worksheetId: string,
    view?: string
  ): Promise<{ filePath: string; rowCount: number } | null> =>
    ipcRenderer.invoke('worksheet:export', worksheetId, view),
  wipeAllData: (): Promise<{ tables: number; rows: number }> =>
    ipcRenderer.invoke('system:wipe-all'),
  listRecycleBinBatches: (limit?: number): Promise<RecycleBinBatch[]> =>
    ipcRenderer.invoke('recycle-bin:list-batches', limit),
  listRecycleBinRecords: (batchId: number, limit?: number): Promise<RecycleBinRecord[]> =>
    ipcRenderer.invoke('recycle-bin:list-records', batchId, limit),
  restoreRecycleBinBatch: (batchId: number): Promise<RecycleBinRestoreResult> =>
    ipcRenderer.invoke('recycle-bin:restore-batch', batchId),
  listUndoableOperationBatches: (limit?: number): Promise<OperationHistoryBatch[]> =>
    ipcRenderer.invoke('operation-history:list-undoable', limit),
  undoOperationBatch: (batchId: number): Promise<OperationHistoryUndoResult> =>
    ipcRenderer.invoke('operation-history:undo-batch', batchId),
  previewActiveRetirementRevert: (batchId: number): Promise<ActiveRetirementRevertPreview> =>
    ipcRenderer.invoke('recycle-bin:preview-retirement-revert', batchId),
  revertActiveRetirement: (batchId: number): Promise<ActiveRetirementRevertResult> =>
    ipcRenderer.invoke('recycle-bin:revert-retirement', batchId),
  saveWorksheetFields: (worksheetId: string, fields: WorksheetField[]): Promise<AppSummary> =>
    ipcRenderer.invoke('worksheet:save-fields', worksheetId, fields),

  chooseImportFile: (): Promise<{ filePath: string; fileName: string } | null> =>
    ipcRenderer.invoke('import:choose-file'),
  previewImport: (filePath: string, worksheetId?: string): Promise<ImportPreview> =>
    ipcRenderer.invoke('import:preview', filePath, worksheetId),
  commitImport: (
    filePath: string,
    worksheetId: string,
    options?: { confirmUpdates?: boolean }
  ): Promise<ImportBatchSummary> =>
    ipcRenderer.invoke('import:commit', filePath, worksheetId, options),
  listImportBatches: (limit?: number): Promise<ImportBatchSummary[]> =>
    ipcRenderer.invoke('import:list-batches', limit),
  previewHrMasterSyncFromIntegrated: (): Promise<HrMasterSyncPreview> =>
    ipcRenderer.invoke('hr-master-sync:preview-integrated'),
  applyHrMasterSyncFromIntegrated: (
    selections?: MasterSyncSelectionItem[]
  ): Promise<HrMasterSyncApplyResult> =>
    ipcRenderer.invoke('hr-master-sync:apply-integrated', selections),
  previewTeacherDetailMasterSync: (): Promise<TeacherDetailMasterSyncPreview> =>
    ipcRenderer.invoke('teacher-detail-sync:preview-master'),
  applyTeacherDetailMasterSync: (
    selections?: MasterSyncSelectionItem[]
  ): Promise<TeacherDetailMasterSyncApplyResult> =>
    ipcRenderer.invoke('teacher-detail-sync:apply-master', selections),
  fillTownshipIdCardsByHrName: (): Promise<TownshipIdCardFillResult> =>
    ipcRenderer.invoke('township-sync:fill-id-cards'),
  previewTownshipMasterSync: (): Promise<TownshipMasterSyncPreview> =>
    ipcRenderer.invoke('township-sync:preview-master'),
  applyTownshipMasterSync: (
    selections?: MasterSyncSelectionItem[]
  ): Promise<TownshipMasterSyncApplyResult> =>
    ipcRenderer.invoke('township-sync:apply-master', selections),
  rollbackImportBatch: (batchId: number): Promise<ImportBatchSummary> =>
    ipcRenderer.invoke('import:rollback-batch', batchId),

  listBackups: (): Promise<BackupSummary[]> => ipcRenderer.invoke('backup:list'),
  listFullBackups: (): Promise<BackupSummary[]> => ipcRenderer.invoke('backup:list-full'),
  createBackup: (): Promise<BackupSummary> => ipcRenderer.invoke('backup:create'),
  restoreBackup: (fileName: string): Promise<BackupSummary> =>
    ipcRenderer.invoke('backup:restore', fileName),
  createFullBackup: (): Promise<FullBackupSummary | null> =>
    ipcRenderer.invoke('backup:create-full'),
  restoreFullBackup: (fileName?: string): Promise<FullBackupSummary | null> =>
    ipcRenderer.invoke('backup:restore-full', fileName),

  listPivotConfigs: (): Promise<PivotConfigSummary[]> =>
    ipcRenderer.invoke('pivot:list-configs'),
  getPivotConfig: (id: number): Promise<PivotConfig | undefined> =>
    ipcRenderer.invoke('pivot:get-config', id),
  savePivotConfig: (config: PivotConfig): Promise<PivotConfig> =>
    ipcRenderer.invoke('pivot:save-config', config),
  deletePivotConfig: (id: number): Promise<void> =>
    ipcRenderer.invoke('pivot:delete-config', id),
  runPivot: (config: PivotConfig): Promise<PivotResult> =>
    ipcRenderer.invoke('pivot:run', config),
  exportPivot: (
    config: PivotConfig,
    defaultName: string
  ): Promise<{ filePath: string; rowCount: number } | null> =>
    ipcRenderer.invoke('pivot:export', config, defaultName),
  detectIdCardField: (worksheetId: string): Promise<string | undefined> =>
    ipcRenderer.invoke('pivot:detect-id-card', worksheetId),

  listLookupFailures: (
    query?: LookupFailureQuery
  ): Promise<{ total: number; rows: LookupFailureEntry[] }> =>
    ipcRenderer.invoke('archive:list-lookup-failures', query ?? {}),

  listStatReports: (): Promise<StatReportDef[]> => ipcRenderer.invoke('stat-report:list'),
  runStatReport: (id: string): Promise<StatReportResult> =>
    ipcRenderer.invoke('stat-report:run', id),
  exportStatReport: (
    result: StatReportResult
  ): Promise<{ filePath: string; rowCount: number }> =>
    ipcRenderer.invoke('stat-report:export', result),
  drillStatReport: (
    filters: StatReportFilterClause[],
    filterDesc: string,
    columnKey?: string,
    columnLabel?: string
  ): Promise<StatReportDrillResult> =>
    ipcRenderer.invoke('stat-report:drill', filters, filterDesc, columnKey, columnLabel),

  // === 报账业务 · 差旅审批集成（走授权中心中转，凭已有授权拉取）===
  getTravelIntegrationStatus: (): Promise<TravelIntegrationStatus> =>
    ipcRenderer.invoke('travel-reimb:status'),
  testTravelIntegration: (): Promise<{ ok: boolean; count: number }> =>
    ipcRenderer.invoke('travel-reimb:test'),
  listTravelApplications: (query?: TravelListQuery): Promise<TravelApplicationListResult> =>
    ipcRenderer.invoke('travel-reimb:list', query ?? {}),
  // 删除一条登记错了的差旅：发到服务端软删除，网页和本地一起看不见。
  // 已进有效批次的会被主进程拦下，提示先撤销批次。
  deleteTravelApplication: (applicationId: number): Promise<TravelApplicationDeleteResult> =>
    ipcRenderer.invoke('travel-reimb:delete', applicationId),
  // 差旅系统是「登记+打印模式」，不记录报账状态：没有"标记已报销"这个动作，
  // 报账事实只在本机的统一批次里（reimbursement_source_item）。
  prepareTravelReimbursement: (
    applicationIds: number[],
    dateStr: string,
    subjectSelections?: Record<string, string>
  ): Promise<TravelReimbursementPreparation> =>
    ipcRenderer.invoke('travel-reimb:prepare-reimbursement', applicationIds, dateStr, subjectSelections),
  confirmTravelReimbursement: (
    applicationIds: number[],
    dateStr: string,
    batchNo: string,
    generated?: { importPath?: string; reportFingerprint?: string },
    subjectSelections?: Record<string, string>
  ): Promise<{ batchNo: string; count: number }> =>
    ipcRenderer.invoke(
      'travel-reimb:confirm-reimbursement',
      applicationIds,
      dateStr,
      batchNo,
      generated,
      subjectSelections
    ),

  // === 邮件附件下载 ===
  listMailAccounts: (): Promise<MailAccountView[]> =>
    ipcRenderer.invoke('mail:account-list'),
  saveMailAccount: (data: Partial<MailAccount> & { authCodeEncrypted: string }): Promise<MailAccountView> =>
    ipcRenderer.invoke('mail:account-save', data),
  deleteMailAccount: (id: number): Promise<void> =>
    ipcRenderer.invoke('mail:account-delete', id),
  testMailAccount: (data: { imapHost: string; imapPort: number; username: string; authCodeEncrypted: string }): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('mail:account-test', data),

  listMailRules: (accountId?: number): Promise<MailDownloadRule[]> =>
    ipcRenderer.invoke('mail:rule-list', accountId),
  saveMailRule: (data: Partial<MailDownloadRule> & { accountId: number }): Promise<MailDownloadRule> =>
    ipcRenderer.invoke('mail:rule-save', data),
  deleteMailRule: (id: number): Promise<void> =>
    ipcRenderer.invoke('mail:rule-delete', id),

  listMailFolders: (accountId: number): Promise<string[]> =>
    ipcRenderer.invoke('mail:folder-list', accountId),

  startMailCheck: (request?: { accountId?: number; daysBack?: number }): Promise<{ ok: boolean; reason?: string; downloadedCount?: number; skippedCount?: number; errorCount?: number }> =>
    ipcRenderer.invoke('mail:check', request ?? {}),
  stopMailCheck: (): Promise<void> =>
    ipcRenderer.invoke('mail:check-stop'),

  onMailCheckProgress: (handler: (progress: MailCheckProgress) => void): (() => void) => {
    const listener = (_event: unknown, progress: MailCheckProgress): void => handler(progress)
    ipcRenderer.on('mail:check-progress', listener)
    return () => { ipcRenderer.removeListener('mail:check-progress', listener) }
  },

  listMailLogs: (accountId?: number, level?: string, limit?: number, offset?: number): Promise<MailDownloadLog[]> =>
    ipcRenderer.invoke('mail:log-list', accountId, level, limit, offset),
  clearMailLogs: (accountId?: number): Promise<number> =>
    ipcRenderer.invoke('mail:log-clear', accountId),

  chooseMailDir: (): Promise<string | null> =>
    ipcRenderer.invoke('mail:choose-dir'),
  openMailDir: (dirPath: string): Promise<void> =>
    ipcRenderer.invoke('mail:open-dir', dirPath),

  listMailRecords: (limit?: number, offset?: number): Promise<MailDownloadRecord[]> =>
    ipcRenderer.invoke('mail:record-list', limit, offset),

  clearMailRecords: (accountId?: number): Promise<number> =>
    ipcRenderer.invoke('mail:record-clear', accountId)
}

contextBridge.exposeInMainWorld('salaryApi', salaryApi)

const reimbursementInvoke = (channel: string, ...args: unknown[]) =>
  ipcRenderer.invoke(`reimbursement:${channel}`, ...args)

const reimbursementApi = {
  db: {
    runMigrations: () => reimbursementInvoke('db:runMigrations')
  },
  report: {
    getTotal: (startDate: string, endDate: string) => reimbursementInvoke('report:getTotal', startDate, endDate),
    getEducation: (startDate: string, endDate: string) =>
      reimbursementInvoke('report:getEducation', startDate, endDate),
    getRetirement: (startDate: string, endDate: string) =>
      reimbursementInvoke('report:getRetirement', startDate, endDate)
  },
  import: {
    chooseFile: () => reimbursementInvoke('import:choose-file'),
    readHeaders: (filePath: string) => reimbursementInvoke('import:readHeaders', filePath),
    preview: (filePath: string, mapping: Record<string, string>) =>
      reimbursementInvoke('import:preview', filePath, mapping),
    execute: (options: unknown) => reimbursementInvoke('import:execute', options)
  },
  export: {
    report: (options: unknown) => reimbursementInvoke('export:report', options),
    dictionary: (options: unknown) => reimbursementInvoke('export:dictionary', options),
    openFile: (filePath: string) => reimbursementInvoke('export:openFile', filePath)
  },
  crud: {
    findAll: (repoName: string) => reimbursementInvoke('crud:findAll', repoName),
    insert: (repoName: string, data: unknown) => reimbursementInvoke('crud:insert', repoName, data),
    update: (repoName: string, id: number, data: unknown) =>
      reimbursementInvoke('crud:update', repoName, id, data),
    delete: (repoName: string, id: number) => reimbursementInvoke('crud:delete', repoName, id),
    search: (repoName: string, conditions: Record<string, unknown>) =>
      reimbursementInvoke('crud:search', repoName, conditions)
  },
  print: {
    execute: () => reimbursementInvoke('print:execute'),
    listPrinters: () => reimbursementInvoke('print:listPrinters'),
    currentView: (request?: unknown) => reimbursementInvoke('print:currentView', request || {})
  },
  settings: {
    get: (key: string) => reimbursementInvoke('settings:get', key),
    set: (key: string, value: string) => reimbursementInvoke('settings:set', key, value),
    getBatch: (keys: string[]) => reimbursementInvoke('settings:getBatch', keys),
    getAutoVoucherGenerateRuleLibrary: () =>
      reimbursementInvoke('settings:getAutoVoucherGenerateRuleLibrary'),
    setAutoVoucherGenerateRuleLibrary: (library: unknown) =>
      reimbursementInvoke('settings:setAutoVoucherGenerateRuleLibrary', library),
    resetAutoVoucherGenerateRuleLibrary: () =>
      reimbursementInvoke('settings:resetAutoVoucherGenerateRuleLibrary'),
    exportAutoVoucherGenerateRuleLibrary: () =>
      reimbursementInvoke('settings:exportAutoVoucherGenerateRuleLibrary'),
    importAutoVoucherGenerateRuleLibrary: () =>
      reimbursementInvoke('settings:importAutoVoucherGenerateRuleLibrary')
  },
  license: {
    status: () => ipcRenderer.invoke('license:status'),
    check: (licenseKey?: string) => ipcRenderer.invoke('license:check', licenseKey),
    claimTrial: (customerName: string, customerCode?: string) =>
      ipcRenderer.invoke('license:claimTrial', customerName, customerCode),
    getKey: () => ipcRenderer.invoke('license:getKey'),
    saveKey: (licenseKey: string) => ipcRenderer.invoke('license:saveKey', licenseKey),
    getServerUrl: () => ipcRenderer.invoke('license:getServerUrl'),
    setServerUrl: (serverUrl: string) => ipcRenderer.invoke('license:setServerUrl', serverUrl),
    deviceInfo: (licenseKey?: string) => ipcRenderer.invoke('license:deviceInfo', licenseKey),
    exportMachineRequest: (licenseKey?: string) =>
      ipcRenderer.invoke('license:exportMachineRequest', licenseKey),
    importOffline: () => ipcRenderer.invoke('license:importOffline')
  },
  reimbursement: {
    prepareBatchPackage: (invoiceIds: number[], dateStr: string, overrides?: unknown) =>
      reimbursementInvoke('reimbursement:prepareBatchPackage', invoiceIds, dateStr, overrides),
    confirmBatch: (
      invoiceIds: number[],
      dateStr: string,
      batchNo: string,
      overrides?: unknown,
      generatedFiles?: unknown
    ) => reimbursementInvoke('reimbursement:confirmBatch', invoiceIds, dateStr, batchNo, overrides, generatedFiles),
    batchSubmit: (invoiceIds: number[], dateStr: string) =>
      reimbursementInvoke('reimbursement:batchSubmit', invoiceIds, dateStr),
    listBatches: (yearMonth?: string) => reimbursementInvoke('reimbursement:listBatches', yearMonth),
    listArchived: (filter: { yearMonth?: string; batchNo?: string; keyword?: string }) =>
      reimbursementInvoke('reimbursement:listArchived', filter),
    getBatchReport: (batchNo: string) => reimbursementInvoke('reimbursement:getBatchReport', batchNo),
    getAccountingCheckData: () => reimbursementInvoke('reimbursement:getAccountingCheckData'),
    openBatchReport: (batchNo: string, kind?: 'import') =>
      reimbursementInvoke('reimbursement:openBatchReport', batchNo, kind),
    prepareBatchImportPush: (batchNo: string) =>
      reimbursementInvoke('reimbursement:prepareBatchImportPush', batchNo),
    markBatchImportPushResult: (payload: unknown) =>
      reimbursementInvoke('reimbursement:markBatchImportPushResult', payload),
    revertBatch: (batchNo: string, confirmText: string) =>
      reimbursementInvoke('reimbursement:revertBatch', batchNo, confirmText)
  },
  mobileSync: {
    serverStatus: () => reimbursementInvoke('mobileSync:serverStatus'),
    startServer: () => reimbursementInvoke('mobileSync:startServer'),
    stopServer: () => reimbursementInvoke('mobileSync:stopServer'),
    listPending: () => reimbursementInvoke('mobileSync:listPending'),
    pull: () => reimbursementInvoke('mobileSync:pull'),
    recover: () => reimbursementInvoke('mobileSync:recover'),
    listAccounts: () => reimbursementInvoke('mobileSync:listAccounts'),
    saveAccount: (payload: unknown) => reimbursementInvoke('mobileSync:saveAccount', payload),
    resetAccountPassword: (payload: unknown) => reimbursementInvoke('mobileSync:resetAccountPassword', payload),
    disableAccount: (accountId: string) => reimbursementInvoke('mobileSync:disableAccount', accountId),
    importCapture: (payload: unknown) => reimbursementInvoke('mobileSync:importCapture', payload),
    ignoreCapture: (captureId: string) => reimbursementInvoke('mobileSync:ignoreCapture', captureId),
    uploadAttachment: (captureId: string) => reimbursementInvoke('mobileSync:uploadAttachment', captureId)
  },
  invoice: {
    getWatchDir: () => reimbursementInvoke('invoice:getWatchDir'),
    scanWatchDir: () => reimbursementInvoke('invoice:scanWatchDir'),
    startWatch: () => reimbursementInvoke('invoice:startWatch'),
    stopWatch: () => reimbursementInvoke('invoice:stopWatch'),
    archiveFile: (sourcePath: string, ctx?: unknown) =>
      reimbursementInvoke('invoice:archiveFile', sourcePath, ctx),
    checkDuplicate: (sourcePath: string) => reimbursementInvoke('invoice:checkDuplicate', sourcePath),
    /** 按 收款人 + 开票日期 + 金额 查疑似重复的全部命中（只读）。 */
    findSoftDuplicates: (input: {
      payeeName?: string | null
      invoiceDate?: string | null
      payAmount?: number | null
      excludeId?: number | null
    }) => reimbursementInvoke('invoice:findSoftDuplicates', input),
    quarantineFromWatch: (filePath: string) => reimbursementInvoke('invoice:quarantineFromWatch', filePath),
    removeFromWatch: (filePath: string) => reimbursementInvoke('invoice:removeFromWatch', filePath),
    openFile: (filePath: string) => reimbursementInvoke('invoice:openFile', filePath),
    openWatchDir: () => reimbursementInvoke('invoice:openWatchDir'),
    parseFile: (filePath: string) => reimbursementInvoke('invoice:parseFile', filePath),
    deleteFile: (filePath: string) => reimbursementInvoke('invoice:deleteFile', filePath),
    hardDeleteFile: (filePath: string) => reimbursementInvoke('invoice:hardDeleteFile', filePath),
    renameArchive: (payload: unknown) => reimbursementInvoke('invoice:renameArchive', payload),
    attachFileToRecord: (payload: unknown) => reimbursementInvoke('invoice:attachFileToRecord', payload),
    onFileDetected: (callback: (data: unknown) => void) => {
      ipcRenderer.on('invoice:fileDetected', (_event, data) => callback(data))
    },
    offFileDetected: () => {
      ipcRenderer.removeAllListeners('invoice:fileDetected')
    },
    enqueueProcess: (filePath: string) => reimbursementInvoke('invoice:enqueueProcess', filePath),
    getProcessProgress: () => reimbursementInvoke('invoice:getProcessProgress'),
    onProcessProgress: (callback: (data: unknown) => void) => {
      ipcRenderer.on('invoice:processProgress', (_event, data) => callback(data))
    },
    offProcessProgress: () => {
      ipcRenderer.removeAllListeners('invoice:processProgress')
    },
    onProcessItemDone: (callback: (data: unknown) => void) => {
      ipcRenderer.on('invoice:processItemDone', (_event, data) => callback(data))
    },
    offProcessItemDone: () => {
      ipcRenderer.removeAllListeners('invoice:processItemDone')
    },
    getPendingFiles: () => reimbursementInvoke('invoice:getPendingFiles'),
    removePendingFile: (filePath: string) => reimbursementInvoke('invoice:removePendingFile', filePath),
    savePendingFileState: (record: unknown) => reimbursementInvoke('invoice:savePendingFileState', record),
    isFileProcessed: (filePath: string) => reimbursementInvoke('invoice:isFileProcessed', filePath)
  },
  integration: {
    openExternal: (url: string) => ipcRenderer.invoke('integration:open-external', url),
    execInAllFrames: (webContentsId: number, code: string) =>
      ipcRenderer.invoke('integration:exec-in-all-frames', { webContentsId, code }),
    drainAllFrames: (webContentsId: number, code: string) =>
      ipcRenderer.invoke('integration:drain-all-frames', { webContentsId, code }),
    getPortalToken: (webContentsId: number) =>
      ipcRenderer.invoke('integration:get-portal-token', { webContentsId }),
    saveRecording: (json: string, defaultFileName?: string) =>
      ipcRenderer.invoke('integration:save-recording', { json, defaultFileName }),
    captureScreenshot: (
      webContentsId: number,
      options: { sessionId: string; sequence: number; kind?: string }
    ) => ipcRenderer.invoke('integration:capture-recording-screenshot', { webContentsId, ...options }),
    saveDirectPaymentSync: (payload: unknown) =>
      reimbursementInvoke('integration:save-direct-payment-sync', payload),
    savePortalDomRecord: (payload: unknown) => ipcRenderer.invoke('portal-recorder:save', payload),
    onWebviewOpenTab: (
      handler: (payload: { sourceWebContentsId: number; url: string; disposition?: string }) => void
    ) => {
      const listener = (_event: unknown, payload: { sourceWebContentsId: number; url: string; disposition?: string }) =>
        handler(payload)
      ipcRenderer.on('integration:webview-open-tab', listener)
      return () => ipcRenderer.removeListener('integration:webview-open-tab', listener)
    }
  },
  pushLog: {
    append: (line: string) => ipcRenderer.invoke('push-log:append', line),
    openFolder: () => ipcRenderer.invoke('push-log:open-folder')
  }
}

contextBridge.exposeInMainWorld('api', reimbursementApi)

export type SalaryApi = typeof salaryApi
