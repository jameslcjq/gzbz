type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

import type { IpcResponse } from '~/types/ipc'

declare global {
  interface Window {
    __TAURI__?: {
      core?: {
        invoke?: Invoke
      }
    }
  }
}

function unsupported(name: string) {
  return Promise.resolve({ success: false, error: `${name} has not been migrated to Rust yet` })
}

function wrap(invoke: Invoke, command: string, mapArgs?: (...args: any[]) => Record<string, unknown>) {
  return (...args: any[]) => invoke(command, mapArgs ? mapArgs(...args) : {}) as Promise<IpcResponse<any>>
}

export function installTauriApiBridge() {
  if (window.api) return
  const invoke = window.__TAURI__?.core?.invoke
  if (!invoke) return

  const api: Window['api'] = {
    db: {
      runMigrations: wrap(invoke, 'run_migrations'),
    },
    report: {
      getTotal: () => unsupported('report.getTotal'),
      getEducation: () => unsupported('report.getEducation'),
      getRetirement: () => unsupported('report.getRetirement'),
    },
    import: {
      readHeaders: () => unsupported('import.readHeaders'),
      preview: () => unsupported('import.preview'),
      execute: () => unsupported('import.execute'),
    },
    export: {
      report: () => unsupported('export.report'),
      dictionary: () => unsupported('export.dictionary'),
      openFile: wrap(invoke, 'open_path', (filePath: string) => ({ filePath })),
    },
    crud: {
      findAll: wrap(invoke, 'crud_find_all', (repoName: string) => ({ repoName })),
      insert: wrap(invoke, 'crud_insert', (repoName: string, data: any) => ({ repoName, data })),
      update: wrap(invoke, 'crud_update', (repoName: string, id: number, data: any) => ({ repoName, id, data })),
      delete: wrap(invoke, 'crud_delete', (repoName: string, id: number) => ({ repoName, id })),
      search: wrap(invoke, 'crud_search', (repoName: string, conditions: Record<string, any>) => ({ repoName, conditions })),
    },
    print: {
      execute: () => unsupported('print.execute'),
      listPrinters: async () => ({ success: true, data: [] }),
      currentView: () => unsupported('print.currentView'),
    },
    settings: {
      get: wrap(invoke, 'settings_get', (key: string) => ({ key })),
      set: wrap(invoke, 'settings_set', (key: string, value: string) => ({ key, value })),
      getBatch: wrap(invoke, 'settings_get_batch', (keys: string[]) => ({ keys })),
      createGlobalBackup: () => unsupported('settings.createGlobalBackup'),
      createDatabaseBackup: () => unsupported('settings.createDatabaseBackup'),
      restoreGlobalBackup: () => unsupported('settings.restoreGlobalBackup'),
      openBackupDir: () => unsupported('settings.openBackupDir'),
      getAutoVoucherGenerateRuleLibrary: () => unsupported('settings.getAutoVoucherGenerateRuleLibrary'),
      setAutoVoucherGenerateRuleLibrary: () => unsupported('settings.setAutoVoucherGenerateRuleLibrary'),
      resetAutoVoucherGenerateRuleLibrary: () => unsupported('settings.resetAutoVoucherGenerateRuleLibrary'),
      exportAutoVoucherGenerateRuleLibrary: () => unsupported('settings.exportAutoVoucherGenerateRuleLibrary'),
      importAutoVoucherGenerateRuleLibrary: () => unsupported('settings.importAutoVoucherGenerateRuleLibrary'),
    },
    license: {
      status: wrap(invoke, 'license_status'),
      check: wrap(invoke, 'license_check', (licenseKey?: string) => ({ licenseKey })),
      claimTrial: wrap(invoke, 'license_claim_trial', (customerName: string, customerCode?: string) => ({ customerName, customerCode })),
      getKey: wrap(invoke, 'license_get_key'),
      saveKey: wrap(invoke, 'license_save_key', (licenseKey: string) => ({ licenseKey })),
      getServerUrl: wrap(invoke, 'license_get_server_url'),
      setServerUrl: wrap(invoke, 'license_set_server_url', (serverUrl: string) => ({ serverUrl })),
      deviceInfo: wrap(invoke, 'license_device_info', (licenseKey?: string) => ({ licenseKey })),
      exportMachineRequest: wrap(invoke, 'license_export_machine_request', (licenseKey?: string) => ({ licenseKey })),
      importOffline: wrap(invoke, 'license_import_offline'),
    },
    reimbursement: {
      prepareBatchPackage: wrap(invoke, 'prepare_batch_package', (invoiceIds: number[], dateStr: string, overrides?: any) => ({ invoiceIds, dateStr, overrides })),
      confirmBatch: wrap(
        invoke,
        'confirm_batch',
        (invoiceIds: number[], dateStr: string, batchNo: string, overrides?: any, generatedFiles?: any) => ({
          invoiceIds,
          dateStr,
          batchNo,
          overrides,
          generatedFiles,
        }),
      ),
      batchSubmit: wrap(invoke, 'batch_submit', (invoiceIds: number[], dateStr: string) => ({ invoiceIds, dateStr })),
      listBatches: wrap(invoke, 'list_batches', (yearMonth?: string) => ({ yearMonth })),
      listArchived: wrap(invoke, 'list_archived', (filter: any) => ({ filter })),
      getBatchReport: wrap(invoke, 'get_batch_report', (batchNo: string) => ({ batchNo })),
      getAccountingCheckData: () => unsupported('reimbursement.getAccountingCheckData'),
      openBatchReport: () => unsupported('reimbursement.openBatchReport'),
      prepareBatchImportPush: () => unsupported('reimbursement.prepareBatchImportPush'),
      markBatchImportPushResult: () => unsupported('reimbursement.markBatchImportPushResult'),
      // 冻结线：Rust 端仍按 password 收参，Electron 侧现在传的是确认串 ok，两边语义已不一致；
      // 这条桥只在 Tauri 环境安装，实际不会跑到，等 Rust 线解冻再一起改。
      revertBatch: wrap(invoke, 'revert_batch', (batchNo: string, password: string) => ({ batchNo, password })),
      // 内网执行端报账独立交换包：Tauri 兼容桥（已冻结线）不支持，返回未迁移。
      buildPushExchangePackage: () => unsupported('reimbursement.buildPushExchangePackage'),
      importPushExchangePackage: () => unsupported('reimbursement.importPushExchangePackage'),
      choosePushExchangePackage: () => unsupported('reimbursement.choosePushExchangePackage'),
      listPushInboxTasks: () => unsupported('reimbursement.listPushInboxTasks'),
      getPushInboxRecords: () => unsupported('reimbursement.getPushInboxRecords'),
      markPushInboxResult: () => unsupported('reimbursement.markPushInboxResult'),
    },
    mobileSync: {
      serverStatus: async () => ({
        success: true,
        data: {
          running: false,
          url: '',
          host: '127.0.0.1',
          port: 8787,
          dbPath: '',
          serverPath: '',
          nodePath: '',
          error: 'Tauri 兼容桥不支持内置手机同步服务'
        }
      }),
      startServer: () => unsupported('mobileSync.startServer'),
      stopServer: async () => ({
        success: true,
        data: {
          running: false,
          url: '',
          host: '127.0.0.1',
          port: 8787,
          dbPath: '',
          serverPath: '',
          nodePath: ''
        }
      }),
      listPending: wrap(invoke, 'mobile_sync_list_pending'),
      pull: wrap(invoke, 'mobile_sync_pull'),
      recover: () => unsupported('mobileSync.recover'),
      listAccounts: () => unsupported('mobileSync.listAccounts'),
      saveAccount: () => unsupported('mobileSync.saveAccount'),
      resetAccountPassword: () => unsupported('mobileSync.resetAccountPassword'),
      disableAccount: () => unsupported('mobileSync.disableAccount'),
      importCapture: wrap(invoke, 'mobile_sync_import_capture', (payload: any) => ({ payload })),
      ignoreCapture: wrap(invoke, 'mobile_sync_ignore_capture', (captureId: string) => ({ captureId })),
      uploadAttachment: wrap(invoke, 'mobile_sync_upload_attachment', (captureId: string) => ({ captureId })),
    },
    invoice: {
      getWatchDir: async () => {
        const res: any = await invoke('get_runtime_paths')
        return res.success ? { success: true, data: res.data.watchDir } : res
      },
      scanWatchDir: () => unsupported('invoice.scanWatchDir'),
      startWatch: () => unsupported('invoice.startWatch'),
      stopWatch: async () => ({ success: true }),
      archiveFile: () => unsupported('invoice.archiveFile'),
      checkDuplicate: () => unsupported('invoice.checkDuplicate'),
      quarantineFromWatch: () => unsupported('invoice.quarantineFromWatch'),
      removeFromWatch: async () => ({ success: true }),
      openFile: wrap(invoke, 'open_path', (filePath: string) => ({ filePath })),
      openWatchDir: async () => {
        const res: any = await invoke('get_runtime_paths')
        return res.success ? invoke('open_path', { filePath: res.data.watchDir }) : res
      },
      parseQr: () => unsupported('invoice.parseQr'),
      parseFile: () => unsupported('invoice.parseFile'),
      deleteFile: async () => ({ success: true }),
      hardDeleteFile: async () => ({ success: true }),
      renameArchive: () => unsupported('invoice.renameArchive'),
      attachFileToRecord: () => unsupported('invoice.attachFileToRecord'),
      enqueueProcess: () => unsupported('invoice.enqueueProcess'),
      getProcessProgress: async () => ({ success: true, data: { queued: 0, inflight: 0, done: 0, total: 0 } }),
      getPendingFiles: async () => ({ success: true, data: [] }),
      removePendingFile: async () => ({ success: true }),
      savePendingFileState: async () => ({ success: true }),
      isFileProcessed: async () => ({ success: true, data: false }),
      onFileDetected: () => {},
      offFileDetected: () => {},
      onProcessProgress: () => {},
      offProcessProgress: () => {},
      onProcessItemDone: () => {},
      offProcessItemDone: () => {},
    },
    integration: {
      openExternal: async () => {},
      execInAllFrames: async () => ({
        ok: false,
        count: 0,
        totalCount: 0,
        failedCount: 0,
        mainFrameOk: false,
        reason: 'tauri 不支持一体化对接'
      }),
      drainAllFrames: async () => ({ ok: false as const, reason: 'tauri 不支持一体化对接' }),
      getPortalToken: async () => ({ ok: false as const, reason: 'tauri 不支持一体化对接' }),
      saveRecording: async () => ({ ok: false as const, reason: 'tauri 不支持一体化对接' }),
      captureScreenshot: async () => ({ ok: false as const, reason: 'tauri 不支持一体化对接' }),
      saveDirectPaymentSync: () => unsupported('integration.saveDirectPaymentSync'),
      savePortalDomRecord: async () => ({ ok: false as const, reason: 'tauri 不支持一体化对接' }),
      onWebviewOpenTab: () => () => {},
    },
    pushLog: {
      append: async () => {},
      openFolder: async () => '',
    },
  }

  window.api = api
}
