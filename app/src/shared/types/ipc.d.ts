import type { PortalFrameExecutionResult } from '../portalAutomationInstall';

export interface IpcResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

export type LicenseSource = 'online' | 'offline' | 'cache';

export interface LicenseStatus {
  valid: boolean;
  source?: LicenseSource;
  product_key?: string;
  product_name?: string;
  license_key?: string;
  customer_code?: string;
  customer_name?: string;
  plan?: string;
  expires_at?: string;
  seats?: number;
  used_seats?: number;
  features?: Record<string, unknown>;
  reason?: string;
  message?: string;
  cached?: boolean;
  checkedAt?: string;
  server_time?: string;
  device_id?: string;
}

export interface LicenseDeviceInfo {
  product_key: string;
  license_key?: string;
  device_id: string;
  device_name: string;
  app_version: string;
  hardware: string;
}

export interface LicenseMachineRequest extends LicenseDeviceInfo {
  format: string;
  version: number;
  generated_at: string;
}

export interface PrinterSummary {
  name: string;
  displayName: string;
  isDefault: boolean;
  status?: string;
}

export interface PrintRequest {
  printerName?: string;
  landscape?: boolean;
  scaleFactor?: number;
  pageRanges?: Array<{ from: number; to: number }>;
  pageSize?: { width: number; height: number };
}

export interface GlobalBackupResult {
  filePath: string;
  backupDir: string;
  fileName: string;
  fileCount: number;
  sizeBytes: number;
  warnings: string[];
}

export interface DatabaseBackupResult {
  filePath: string;
  backupDir: string;
  fileName: string;
  sizeBytes: number;
  auto: boolean;
}

export interface MobileSyncServerStatus {
  running: boolean;
  pid?: number;
  url: string;
  host: string;
  port: number;
  dbPath: string;
  serverPath: string;
  nodePath: string;
  lastOutput?: string;
  error?: string;
}

export interface MobileSyncAccount {
  id: string;
  username: string;
  display_name?: string;
  account_status?: string;
  binding_status?: string;
  capture_count?: number;
  updated_at?: string;
}

export interface MobileSyncAccountInput {
  id?: string;
  username: string;
  displayName?: string;
  password?: string;
}

export interface UnitIdentity {
  unitName: string;
  unitCode: string;
  unitShort: string;
}

export interface RestoreGlobalBackupResult {
  filePath: string;
  safetyBackupPath: string;
  restoredFileCount: number;
  currentUnit: UnitIdentity;
  backupUnit: UnitIdentity;
  backupCreatedAt?: string;
}

export type RestoreGlobalBackupIpcResult =
  | { canceled: true }
  | (RestoreGlobalBackupResult & { canceled: false });

export interface DirectPayRawRecord {
  agency_code: string;
  agency_code_name: string;
  dep_bgt_eco_code: string;
  dep_bgt_eco_code_name: string;
  use_des: string;
  pay_sum_amt: string;
  payee_acct_name: string;
  payee_acct_bank_name: string;
  payee_acct_no: string;
  operate_user: string;
  audit_user: string;
  hold1: string;
  is_gov_pur_pay: string;
}

export interface IntegratedDirectPaymentSyncPayload {
  entryRows?: unknown[];
  noticeRows?: unknown[];
  entryFile?: IntegratedDirectPaymentExportFile;
  noticeFile?: IntegratedDirectPaymentExportFile;
  source?: string;
  batchId?: string;
}

export interface IntegratedDirectPaymentExportFile {
  fileName: string;
  base64: string;
  size?: number;
}

export interface IntegratedDirectPaymentSyncResult {
  batchId: string;
  entryCount: number;
  noticeCount: number;
  entryStaleCount: number;
  noticeStaleCount: number;
  syncedAt: string;
  entrySourceFilePath?: string;
  noticeSourceFilePath?: string;
}

export interface ReimbursementAssetCandidate {
  id: number;
  batchNo: string;
  reimbursementDate: string;
  invoiceNo: string;
  payeeName: string;
  payeeAccount: string;
  amount: number;
  summary: string;
  reimbursementSubject: string;
  deptEcoClass: string;
}

export interface ReimbursementAccountingCheckData {
  generatedAt: string;
  assetCandidates: ReimbursementAssetCandidate[];
}

export type AutoVoucherGenerateRuleFileResult =
  | { ok: true; filePath: string; library: import('../autoVoucherGenerateRules').AutoVoucherGenerateRuleLibrary }
  | { ok: false; canceled?: boolean; reason: string };

// Global window.api declaration
declare global {
  interface Window {
    api: {
      db: {
        runMigrations: () => Promise<IpcResponse>;
      };
      report: {
        getTotal: (start: string, end: string) => Promise<IpcResponse>;
        getEducation: (start: string, end: string) => Promise<IpcResponse>;
        getRetirement: (start: string, end: string) => Promise<IpcResponse>;
      };
      import: {
        readHeaders: (filePath: string) => Promise<IpcResponse>;
        preview: (filePath: string, mapping: Record<string, string>) => Promise<IpcResponse>;
        execute: (options: any) => Promise<IpcResponse>;
      };
      export: {
        report: (options: any) => Promise<IpcResponse>;
        dictionary: (options: { tableName: 'bank_account' | 'account_subject' }) => Promise<IpcResponse<{ filePath: string; count: number }>>;
        openFile: (filePath: string) => Promise<IpcResponse>;
      };
      crud: {
        findAll: (repoName: string) => Promise<IpcResponse>;
        insert: (repoName: string, data: any) => Promise<IpcResponse>;
        update: (repoName: string, id: number, data: any) => Promise<IpcResponse>;
        delete: (repoName: string, id: number) => Promise<IpcResponse>;
        search: (repoName: string, conditions: Record<string, any>) => Promise<IpcResponse>;
      };
      print: {
        execute: () => Promise<IpcResponse>;
        listPrinters: () => Promise<IpcResponse<PrinterSummary[]>>;
        currentView: (request?: PrintRequest) => Promise<IpcResponse>;
      };

      settings: {
        get: (key: string) => Promise<IpcResponse<string>>;
        set: (key: string, value: string) => Promise<IpcResponse>;
        getBatch: (keys: string[]) => Promise<IpcResponse<Record<string, string>>>;
        createGlobalBackup: () => Promise<IpcResponse<GlobalBackupResult>>;
        createDatabaseBackup: () => Promise<IpcResponse<DatabaseBackupResult>>;
        restoreGlobalBackup: () => Promise<IpcResponse<RestoreGlobalBackupIpcResult>>;
        openBackupDir: () => Promise<IpcResponse>;
        getAutoVoucherGenerateRuleLibrary: () => Promise<IpcResponse<import('../autoVoucherGenerateRules').AutoVoucherGenerateRuleLibrary>>;
        setAutoVoucherGenerateRuleLibrary: (
          library: import('../autoVoucherGenerateRules').AutoVoucherGenerateRuleLibrary
        ) => Promise<IpcResponse<import('../autoVoucherGenerateRules').AutoVoucherGenerateRuleLibrary>>;
        resetAutoVoucherGenerateRuleLibrary: () => Promise<IpcResponse<import('../autoVoucherGenerateRules').AutoVoucherGenerateRuleLibrary>>;
        exportAutoVoucherGenerateRuleLibrary: () => Promise<IpcResponse<AutoVoucherGenerateRuleFileResult>>;
        importAutoVoucherGenerateRuleLibrary: () => Promise<IpcResponse<AutoVoucherGenerateRuleFileResult>>;
      };
      license: {
        status: () => Promise<IpcResponse<LicenseStatus>>;
        check: (licenseKey?: string) => Promise<IpcResponse<LicenseStatus>>;
        claimTrial: (customerName: string, customerCode?: string) => Promise<IpcResponse<LicenseStatus>>;
        getKey: () => Promise<IpcResponse<string>>;
        saveKey: (licenseKey: string) => Promise<IpcResponse>;
        getServerUrl: () => Promise<IpcResponse<string>>;
        setServerUrl: (serverUrl: string) => Promise<IpcResponse<string>>;
        deviceInfo: (licenseKey?: string) => Promise<IpcResponse<LicenseDeviceInfo>>;
        exportMachineRequest: (licenseKey?: string) => Promise<IpcResponse<{ canceled: boolean; filePath?: string; request: LicenseMachineRequest }>>;
        importOffline: () => Promise<IpcResponse<{ canceled: boolean; filePath?: string; status?: LicenseStatus }>>;
      };
      reimbursement: {
        prepareBatchPackage: (invoiceIds: number[], dateStr: string, overrides?: Record<string, any>) => Promise<IpcResponse<any>>;
        confirmBatch: (invoiceIds: number[], dateStr: string, batchNo: string, overrides?: Record<string, any>, generatedFiles?: { importPath?: string }) => Promise<IpcResponse<{ batchNo: string; count: number }>>;
        batchSubmit: (invoiceIds: number[], dateStr: string) => Promise<IpcResponse<{ batchNo: string; count: number }>>;
        listBatches: (yearMonth?: string) => Promise<IpcResponse<Array<{
          batch_no: string;
          cnt: number;
          total_amount: number;
          date: string;
          import_path?: string;
          import_status?: string;
          push_status?: string;
          push_started_at?: string;
          push_finished_at?: string;
          push_message?: string;
          last_error?: string;
        }>>>;
        listArchived: (filter: { yearMonth?: string; batchNo?: string; keyword?: string }) => Promise<IpcResponse<any[]>>;
        getBatchReport: (batchNo: string) => Promise<IpcResponse<any>>;
        getAccountingCheckData: () => Promise<IpcResponse<ReimbursementAccountingCheckData>>;
        openBatchReport: (batchNo: string, kind?: 'import') => Promise<IpcResponse<{ importPath: string; openedPath: string; regenerated: boolean }>>;
        prepareBatchImportPush: (batchNo: string) => Promise<IpcResponse<{
          batchNo: string;
          importPath: string;
          regenerated: boolean;
          importFileHash: string;
          importStatus: string;
          pushStatus: string;
          records: DirectPayRawRecord[];
          recordCount: number;
          message: string;
        }>>;
        markBatchImportPushResult: (payload: {
          batchNo: string;
          success: boolean;
          message?: string;
          result?: any;
          logPath?: string;
        }) => Promise<IpcResponse<{ batchNo: string; pushStatus: string }>>;
        /** confirmText 必须是 ok（不分大小写），主进程会再校验一次。 */
        revertBatch: (batchNo: string, confirmText: string) => Promise<IpcResponse<{ affected: number }>>;
        // 内网执行端：报账独立交换包（详见 docs/runner-executor-redesign-2026-06.md §4.5）
        buildPushExchangePackage: (batchNo: string) => Promise<IpcResponse<{
          batchNo: string;
          packagePath: string;
          packageSha256: string;
          recordCount: number;
          copiedToMedia: boolean;
          mediaPath?: string;
          warnings: string[];
        }>>;
        importPushExchangePackage: (filePath: string) => Promise<IpcResponse<{ batchNo: string; recordCount: number }>>;
        choosePushExchangePackage: () => Promise<IpcResponse<{ filePath: string } | null>>;
        listPushInboxTasks: () => Promise<IpcResponse<Array<{
          batch_no: string;
          unit_code?: string;
          unit_name?: string;
          record_count: number;
          push_status: string;
          pushed_at?: string;
          imported_at?: string;
        }>>>;
        getPushInboxRecords: (batchNo: string) => Promise<IpcResponse<{ batchNo: string; recordCount: number; records: DirectPayRawRecord[] }>>;
        markPushInboxResult: (payload: { batchNo: string; success: boolean }) => Promise<IpcResponse<unknown>>;
      };
      mobileSync: {
        serverStatus: () => Promise<IpcResponse<MobileSyncServerStatus>>;
        startServer: () => Promise<IpcResponse<MobileSyncServerStatus>>;
        stopServer: () => Promise<IpcResponse<MobileSyncServerStatus>>;
        listPending: () => Promise<IpcResponse<any[]>>;
        pull: () => Promise<IpcResponse<{
          pulled: number;
          imported: number;
          mismatched: number;
          ackWarnings: number;
          failed: number;
          failures: any[];
          items: any[];
        }>>;
        recover: () => Promise<IpcResponse<{
          pulled: number;
          imported: number;
          reusedExisting: number;
          ackWarnings: number;
          failed: number;
          failures: any[];
          items: any[];
        }>>;
        listAccounts: () => Promise<IpcResponse<MobileSyncAccount[]>>;
        saveAccount: (payload: MobileSyncAccountInput) => Promise<IpcResponse<MobileSyncAccount[]>>;
        resetAccountPassword: (payload: { accountId: string; password: string }) => Promise<IpcResponse<MobileSyncAccount[]>>;
        disableAccount: (accountId: string) => Promise<IpcResponse<MobileSyncAccount[]>>;
        importCapture: (payload: {
          captureId: string;
          payeeType: 'vendor' | 'advance';
          advancePayeeName?: string;
          payeeBank?: string;
          payeeAccount?: string;
        }) => Promise<IpcResponse<{ invoiceId: number; ackError?: string; items: any[] }>>;
        ignoreCapture: (captureId: string) => Promise<IpcResponse<{ items: any[] }>>;
        uploadAttachment: (captureId: string) => Promise<IpcResponse<{ canceled?: boolean; attachments?: any[]; items?: any[] }>>;
      };
      invoice: {
        getWatchDir: () => Promise<IpcResponse<string>>;
        scanWatchDir: () => Promise<IpcResponse<any[]>>;
        startWatch: () => Promise<IpcResponse>;
        stopWatch: () => Promise<IpcResponse>;
        archiveFile: (sourcePath: string, ctx?: { qrRaw?: string; invoiceNo?: string; invoiceCode?: string }) => Promise<IpcResponse<string> & {
          duplicate?: boolean;
          layer?: string;
          existing?: any;
          hash?: string;
        }>;
        checkDuplicate: (sourcePath: string) => Promise<IpcResponse<any>>;
        quarantineFromWatch: (filePath: string) => Promise<IpcResponse<string | null>>;
        removeFromWatch: (filePath: string) => Promise<IpcResponse>;
        openFile: (filePath: string) => Promise<IpcResponse>;
        openWatchDir: () => Promise<IpcResponse>;
        parseQr: (filePath: string) => Promise<IpcResponse<string | null>>;
        parseFile: (filePath: string) => Promise<IpcResponse<any>>;
        deleteFile: (filePath: string) => Promise<IpcResponse>;
        hardDeleteFile: (filePath: string) => Promise<IpcResponse>;
        renameArchive: (payload: { filePath: string; invoiceDate?: string; invoiceNo?: string; sellerName?: string }) => Promise<IpcResponse<string> & { renamed?: boolean }>;
        attachFileToRecord: (payload: { invoiceId: number; invoiceDate?: string; invoiceNo?: string; sellerName?: string; currentFilePath?: string }) => Promise<IpcResponse<{ canceled?: boolean; filePath?: string; oldFileMovedTo?: string | null; invoice?: any }>>;
        onFileDetected: (callback: (data: any) => void) => void;
        offFileDetected: () => void;
        enqueueProcess: (filePath: string) => Promise<IpcResponse<any>>;
        getProcessProgress: () => Promise<IpcResponse<any>>;
        onProcessProgress: (callback: (data: any) => void) => void;
        offProcessProgress: () => void;
        onProcessItemDone: (callback: (data: any) => void) => void;
        offProcessItemDone: () => void;
        getPendingFiles: () => Promise<IpcResponse<any[]>>;
        removePendingFile: (filePath: string) => Promise<IpcResponse>;
        savePendingFileState: (record: any) => Promise<IpcResponse>;
        isFileProcessed: (filePath: string) => Promise<IpcResponse<boolean>>;
      };
      integration: {
        openExternal: (url: string) => Promise<void>;
        execInAllFrames: (
          webContentsId: number,
          code: string
        ) => Promise<PortalFrameExecutionResult>;
        drainAllFrames: (
          webContentsId: number,
          code: string
        ) => Promise<
          | { ok: true; results: Array<{ frameUrl: string; value: unknown }> }
          | { ok: false; reason: string }
        >;
        getPortalToken: (
          webContentsId: number
        ) => Promise<{ ok: true; token: string; source: string } | { ok: false; reason: string }>;
        saveRecording: (
          json: string,
          defaultFileName?: string
        ) => Promise<{ ok: true; path: string } | { ok: false; reason: string }>;
        captureScreenshot: (
          webContentsId: number,
          options: { sessionId: string; sequence: number; kind?: string }
        ) => Promise<
          { ok: true; path: string; fileName: string; folder: string } | { ok: false; reason: string }
        >;
        saveDirectPaymentSync: (
          payload: IntegratedDirectPaymentSyncPayload
        ) => Promise<IpcResponse<IntegratedDirectPaymentSyncResult>>;
        savePortalDomRecord: (
          payload: unknown
        ) => Promise<{ ok: true; filePath: string } | { ok: false; reason: string }>;
        onWebviewOpenTab: (
          handler: (payload: { sourceWebContentsId: number; url: string; disposition?: string }) => void
        ) => () => void;
      };
      pushLog: {
        append: (line: string) => Promise<void>;
        openFolder: () => Promise<string>;
      };
    };
  }
}
