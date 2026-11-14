import type { AssessmentInput, AssessmentToken, AssessmentPreview, InsuranceFinalResult, InsuranceResultAction } from '../shared/insuranceAssessment'
import { contextBridge, ipcRenderer } from 'electron'
import type { HrSalaryGradeAuditResult } from '../shared/hrSalaryGradeAudit'
import type { HrGradeAuditAction, HrGradeAuditQueueResult } from '../shared/hrGradeAuditExchange'
import type { GradeEvidenceList, EvidenceSave, AppointmentData, StandardData, EvidenceVoid } from '../shared/hrSalaryGradeEvidence'
import type { PortalFrameExecutionResult } from '../shared/portalAutomationInstall'
import type { PayrollInstanceSummary } from '../shared/payrollInstance'
import type { ReportPrintKind, ReportPrintProfile } from '../shared/reportPrintSettings'
import type { TravelEditInput } from '../shared/travelLocalEdit'
import type {
  TravelApplication,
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
  RecycleBinBatch,
  RecycleBinRestoreResult,
  PrintRequest,
  PrinterSummary,
  SystemPrintFont,
  UnitSettings,
  UnitSettingsLockState,
  AnnualAdjustmentChooseFilesRequest,
  AnnualAdjustmentFilePick,
  PerformancePayrollGenerateResult,
  PerformancePayrollHistoryGenerateInput,
  PersonalTaxImportGenerateInput,
  PersonalTaxImportGenerateResult,
  SocialBasePreviewInput,
  SocialBasePreview,
  SocialBaseApplyInput,
  SocialBaseExportInput,
  SocialBaseApplyResult,
  FullBackupSummary,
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
import type { VoucherCheckRuleLibrary } from '../shared/voucherCheckRules'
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
  listHrSalaryGradeEvidence: (): Promise<GradeEvidenceList> => ipcRenderer.invoke('grade-evidence:list'),
  saveHrPostAppointment: (value: EvidenceSave<AppointmentData>): Promise<GradeEvidenceList> => ipcRenderer.invoke('grade-evidence:save-appointment', value),
  saveSalaryPostStandard: (value: EvidenceSave<StandardData>): Promise<GradeEvidenceList> => ipcRenderer.invoke('grade-evidence:save-standard', value),
  voidHrSalaryGradeEvidence: (value: EvidenceVoid): Promise<GradeEvidenceList> => ipcRenderer.invoke('grade-evidence:void', value),
  importPayrollPersonnelSnapshot: (input: unknown): Promise<{changed:number}> => ipcRenderer.invoke('payroll-personnel:import', input),
  exportPayrollPublication: (period: string): Promise<{filePath:string;rowCount:number}> => ipcRenderer.invoke('payroll-publication:export', period),
  exportHrWorksheets: (): Promise<{filePath:string;rowCount:number;receiptFiles?:string[]}> => ipcRenderer.invoke('hr-worksheets:export'),
  previewHrWorksheets: (input: unknown): Promise<ReturnType<typeof import('../main/services/hrWorksheetExchange').planHrDesktopImport>> => ipcRenderer.invoke('hr-worksheets:preview', input),
  applyHrWorksheets: (input: unknown, fingerprint: string): Promise<{changed:number}> => ipcRenderer.invoke('hr-worksheets:apply', input, fingerprint),
  previewHrSalaryGradeAudit: (): Promise<HrSalaryGradeAuditResult> => ipcRenderer.invoke('hr-salary-grade:preview'),
  hrGradeAuditCollaboration: (action: HrGradeAuditAction, receipt?: unknown): Promise<HrGradeAuditQueueResult> => ipcRenderer.invoke('hr-salary-grade:collaboration', {action,receipt}),
  exportHrSalaryGradeAudit: (): Promise<{filePath:string;rowCount:number}> => ipcRenderer.invoke('hr-salary-grade:export'),
  appInstance,
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version'),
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
  openAutomationDebugFolder: (): Promise<string> =>
    ipcRenderer.invoke('automation:open-debug-folder'),

  getImportWatcherStatus: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:get-status'),
  openImportWatcherFolder: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:open-folder'),
  clearImportWatcherLogs: (): Promise<ImportWatcherStatus> =>
    ipcRenderer.invoke('import-watcher:clear-logs'),
  listHistorySalaryPeriods: (): Promise<HistorySalaryPeriodSummary[]> =>
    ipcRenderer.invoke('history-salary:list-periods'),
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
  prepareMonthlyPayrollSalaryPush: (runId: number): Promise<MonthlyPayrollSalaryPushPlan> =>
    ipcRenderer.invoke('monthly-payroll:prepare-salary-push', runId),
  recordMonthlyPayrollPushFileResult: (runId: number, result: MonthlyPayrollPushFileResult): Promise<void> =>
    ipcRenderer.invoke('monthly-payroll:record-push-file-result', runId, result),

  listWorkflows: (): Promise<WorkflowDefinition[]> => ipcRenderer.invoke('app:list-workflows'),
  runWorkflow: (workflowKey: string, payload?: WorkflowRunPayload): Promise<WorkflowRunResult> =>
    ipcRenderer.invoke('app:run-workflow', workflowKey, payload),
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
  previewTemporaryPayrollImport: (
    fileName: string,
    period?: string
  ): Promise<import('@shared/temporaryPayroll').TemporaryPayrollImportPreview> =>
    ipcRenderer.invoke('temporary-payroll:preview-import', fileName, period),
  commitTemporaryPayrollImport: (
    fileName: string,
    period?: string,
    options?: import('@shared/temporaryPayrollLedger').TemporaryPayrollImportOptions
  ): Promise<import('@shared/temporaryPayroll').TemporaryPayrollImportResult> =>
    ipcRenderer.invoke('temporary-payroll:commit-import', fileName, period, options),
  reconcileTemporaryPayroll: (
    period: string,
    declarationFileName: string
  ): Promise<import('@shared/insuranceDeclaration').TemporaryPayrollReconcileReport> =>
    ipcRenderer.invoke('temporary-payroll:reconcile', period, declarationFileName),
  deleteTemporaryPayrollRecords: (request: import('@shared/temporaryPayrollReport').TemporaryPayrollDeleteRequest): Promise<void> => ipcRenderer.invoke('temporary-payroll:delete-records', request),
  deleteTemporaryPayrollOutputs: (request: import('@shared/temporaryPayrollReport').TemporaryPayrollOutputDeleteRequest): Promise<{ deletedOutputIds: number[] }> => ipcRenderer.invoke('temporary-payroll:delete-outputs', request),
  getTemporaryPayrollOutputBundle: (outputId: number): Promise<import('@shared/payrollReportComposition').SchoolHireReportBundle> => ipcRenderer.invoke('temporary-payroll:output-bundle', outputId),
  exportCombinedPayrollReport: (request: import('@shared/temporaryPayrollReport').PayrollCombinedExportRequest): Promise<{ filePath: string }> => ipcRenderer.invoke('temporary-payroll:export-combined', request),
  previewTemporaryPayrollTax: (request: import('@shared/temporaryPayrollReport').TemporaryPayrollReportRequest): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollTaxReview> => ipcRenderer.invoke('temporary-payroll:preview-tax', request),
  closeTemporaryPayrollMonth: (request: { outputId: number }): Promise<import('@shared/temporaryPayrollReport').SchoolHireMonthCloseResult> => ipcRenderer.invoke('temporary-payroll:close-month', request),
  generateTemporaryPayrollAccounting: (request: import('@shared/temporaryPayrollReport').TemporaryPayrollAccountingRequest): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollAccountingResult> => ipcRenderer.invoke('temporary-payroll:generate-accounting', request),
  setTemporaryPayrollVoucherPush: (request: import('@shared/temporaryPayrollReport').TemporaryPayrollVoucherPushInput): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollVoucherPushResult> => ipcRenderer.invoke('temporary-payroll:set-voucher-push', request),
  listTemporaryPayrollOutputs: (): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollOutputHistory[]> => ipcRenderer.invoke('temporary-payroll:list-outputs'),
  listTemporaryPayrollLedgerPeriods: (): Promise<import('@shared/temporaryPayrollLedger').TemporaryPayrollLedgerPeriod[]> =>
    ipcRenderer.invoke('temporary-payroll:list-ledger-periods'),
  getTemporaryPayrollLedger: (
    input: import('@shared/temporaryPayrollLedger').GetTemporaryPayrollLedgerInput
  ): Promise<import('@shared/temporaryPayrollLedger').TemporaryPayrollLedger> =>
    ipcRenderer.invoke('temporary-payroll:get-ledger', input),
  saveTemporaryPayrollLedger: (
    input: import('@shared/temporaryPayrollLedger').SaveTemporaryPayrollLedgerInput
  ): Promise<import('@shared/temporaryPayrollLedger').TemporaryPayrollLedger> =>
    ipcRenderer.invoke('temporary-payroll:save-ledger', { salary: input }),
  getTemporaryPayrollReportHtml: (
    request: import('@shared/temporaryPayrollReport').TemporaryPayrollReportRequest
  ): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollHtmlResult> =>
    ipcRenderer.invoke('temporary-payroll:get-report-html', request),
  exportTemporaryPayrollReportExcel: (
    request: import('@shared/temporaryPayrollReport').TemporaryPayrollReportRequest
  ): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollFileResult> =>
    ipcRenderer.invoke('temporary-payroll:export-report-excel', request),
  exportTemporaryPayrollReportPdf: (
    request: import('@shared/temporaryPayrollReport').TemporaryPayrollReportRequest
  ): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollFileResult> =>
    ipcRenderer.invoke('temporary-payroll:export-report-pdf', request),
  printTemporaryPayrollReport: (
    request: import('@shared/temporaryPayrollReport').TemporaryPayrollReportRequest
  ): Promise<import('@shared/temporaryPayrollReport').TemporaryPayrollPrintResult> =>
    ipcRenderer.invoke('temporary-payroll:print-report', request),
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
    extraSheetsOnly?: boolean
    printProfiles?: Partial<Record<ReportPrintKind, ReportPrintProfile>>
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
    extraSheetsOnly?: boolean
    printProfiles?: Partial<Record<ReportPrintKind, ReportPrintProfile>>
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
    extraSheetsOnly?: boolean
    printProfiles?: Partial<Record<ReportPrintKind, ReportPrintProfile>>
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
    extraSheetsOnly?: boolean
    printProfiles?: Partial<Record<ReportPrintKind, ReportPrintProfile>>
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
  generatePersonalTaxImport: (
    input: PersonalTaxImportGenerateInput
  ): Promise<PersonalTaxImportGenerateResult> =>
    ipcRenderer.invoke('personal-tax:generate-import', input),
  previewInsuranceAssessment: (input: AssessmentInput): Promise<AssessmentPreview> => ipcRenderer.invoke('insurance-assessment:preview', input),
  exportInsuranceAssessment: (input: AssessmentToken): Promise<AssessmentPreview> => ipcRenderer.invoke('insurance-assessment:export', input),
  applyInsuranceAssessment: (input: AssessmentToken): Promise<AssessmentPreview> => ipcRenderer.invoke('insurance-assessment:apply', input),
  listInsuranceFinalResults: (): Promise<InsuranceFinalResult[]> => ipcRenderer.invoke('insurance-assessment:results'),
  changeInsuranceFinalResult: (input: InsuranceResultAction): Promise<InsuranceFinalResult> => ipcRenderer.invoke('insurance-assessment:result-action', input),
  previewSocialInsuranceBase: (input: SocialBasePreviewInput): Promise<SocialBasePreview> =>
    ipcRenderer.invoke('social-base:preview', input),
  applySocialInsuranceBase: (input: SocialBaseApplyInput): Promise<SocialBaseApplyResult> =>
    ipcRenderer.invoke('social-base:apply', input),
  exportSocialInsuranceBase: (input: SocialBaseExportInput): Promise<SocialBaseApplyResult> =>
    ipcRenderer.invoke('social-base:export', input),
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
  listSystemPrintFonts: (forceRefresh = false): Promise<SystemPrintFont[]> => ipcRenderer.invoke('print:list-system-fonts', forceRefresh),
  printCurrentView: (request?: PrintRequest): Promise<void> =>
    ipcRenderer.invoke('print:current-view', request ?? {}),
  getMonthlyPayrollPrintSettings: (): Promise<MonthlyPayrollPrintSettings> =>
    ipcRenderer.invoke('monthly-payroll:print-settings:get'),
  setMonthlyPayrollPrintSettings: (
    settings: Partial<MonthlyPayrollPrintSettings>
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
  restoreRecycleBinBatch: (batchId: number): Promise<RecycleBinRestoreResult> =>
    ipcRenderer.invoke('recycle-bin:restore-batch', batchId),
  previewActiveRetirementRevert: (batchId: number): Promise<ActiveRetirementRevertPreview> =>
    ipcRenderer.invoke('recycle-bin:preview-retirement-revert', batchId),
  revertActiveRetirement: (batchId: number): Promise<ActiveRetirementRevertResult> =>
    ipcRenderer.invoke('recycle-bin:revert-retirement', batchId),
  saveWorksheetFields: (worksheetId: string, fields: WorksheetField[]): Promise<AppSummary> =>
    ipcRenderer.invoke('worksheet:save-fields', worksheetId, fields),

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
  listFullBackups: (): Promise<BackupSummary[]> => ipcRenderer.invoke('backup:list-full'),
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
  // 本地修改：申请人扫码后自己改不了，填错在本机改，不回写服务器；两台机器同步。
  saveTravelEdit: (applicationId: number, input: TravelEditInput): Promise<TravelApplication> =>
    ipcRenderer.invoke('travel-reimb:save-edit', applicationId, input),
  discardTravelEdit: (applicationId: number): Promise<void> =>
    ipcRenderer.invoke('travel-reimb:discard-edit', applicationId),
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

}

contextBridge.exposeInMainWorld('salaryApi', salaryApi)

const reimbursementInvoke = (channel: string, ...args: unknown[]) =>
  ipcRenderer.invoke(`reimbursement:${channel}`, ...args)

const reimbursementApi = {
  import: {
    chooseFile: () => reimbursementInvoke('import:choose-file'),
    readHeaders: (filePath: string) => reimbursementInvoke('import:readHeaders', filePath),
    preview: (filePath: string, mapping: Record<string, string>) =>
      reimbursementInvoke('import:preview', filePath, mapping),
    execute: (options: unknown) => reimbursementInvoke('import:execute', options)
  },
  export: {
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
    listPrinters: () => reimbursementInvoke('print:listPrinters'),
    currentView: (request?: unknown) => reimbursementInvoke('print:currentView', request || {})
  },
  settings: {
    get: (key: string) => reimbursementInvoke('settings:get', key),
    set: (key: string, value: string) => reimbursementInvoke('settings:set', key, value),
    getBatch: (keys: string[]) => reimbursementInvoke('settings:getBatch', keys),
    getAutoVoucherGenerateRuleLibrary: () =>
      reimbursementInvoke('settings:getAutoVoucherGenerateRuleLibrary')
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
    listPending: () => reimbursementInvoke('mobileSync:listPending'),
    pull: () => reimbursementInvoke('mobileSync:pull'),
    collaboration: (payload: unknown) => reimbursementInvoke('mobileSync:collaboration', payload),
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
    archiveFile: (sourcePath: string, ctx?: unknown) =>
      reimbursementInvoke('invoice:archiveFile', sourcePath, ctx),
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
    parseFile: (filePath: string) => reimbursementInvoke('invoice:parseFile', filePath),
    deleteFile: (filePath: string) => reimbursementInvoke('invoice:deleteFile', filePath),
    renameArchive: (payload: unknown) => reimbursementInvoke('invoice:renameArchive', payload),
    attachFileToRecord: (payload: unknown) => reimbursementInvoke('invoice:attachFileToRecord', payload),
    onFileDetected: (callback: (data: unknown) => void) => {
      ipcRenderer.on('invoice:fileDetected', (_event, data) => callback(data))
    },
    offFileDetected: () => {
      ipcRenderer.removeAllListeners('invoice:fileDetected')
    },
    enqueueProcess: (filePath: string) => reimbursementInvoke('invoice:enqueueProcess', filePath),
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
    savePendingFileState: (record: unknown) => reimbursementInvoke('invoice:savePendingFileState', record)
  },
  integration: {
    saveDirectPaymentSync: (payload: unknown) =>
      reimbursementInvoke('integration:save-direct-payment-sync', payload)
  },
  pushLog: {
    append: (line: string) => ipcRenderer.invoke('push-log:append', line),
    openFolder: () => ipcRenderer.invoke('push-log:open-folder')
  }
}

contextBridge.exposeInMainWorld('api', reimbursementApi)

export type SalaryApi = typeof salaryApi
