import { shell, type IpcMain } from 'electron'
import { getExchangeStatus } from '../../services/exchange/exchangeStatus'
import {
  chooseExchangePackageFile,
  previewExchangePackage,
  previewExchangeReceipt
} from '../../services/exchange/exchangePackagePreview'
import {
  buildMonthlyPayrollExchangePackage,
  buildMonthlyPayrollExchangeReceipt,
  buildSalaryExportBackPackage,
  importSalaryExportBackPackage,
  importMonthlyPayrollExchangePackage,
  importMonthlyPayrollExchangeReceipt,
  resendBuiltExchangePackagesToMedia,
  syncExchangeMedia
} from '../../services/exchange/exchangePackageService'
import type {
  ExchangeStatus,
  ExchangePackagePreview,
  ExchangePackageBuildResult,
  ExchangePackageImportResult,
  ExchangeReceiptBuildResult,
  ExchangeReceiptImportResult,
  SalaryExportBackFileInput,
  SalaryExportBackBuildResult,
  SalaryExportBackImportResult
} from '../../../shared/types'

// 内外网交换（摆渡盘）相关 IPC：状态、收发包、回执、工资表回传包。从 appApi.ts 抽出。
export function registerExchangeIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('exchange:get-status', (): ExchangeStatus => {
    return getExchangeStatus()
  })

  ipcMain.handle('exchange:scan-media', (): Promise<ExchangeStatus> => {
    return syncExchangeMedia()
  })

  ipcMain.handle('exchange:open-inbox', async (): Promise<string> => {
    return shell.openPath(getExchangeStatus().paths.inbox)
  })

  ipcMain.handle('exchange:open-outbox', async (): Promise<string> => {
    return shell.openPath(getExchangeStatus().paths.outbox)
  })

  ipcMain.handle('exchange:choose-package', (): Promise<{ filePath: string; fileName: string } | null> => {
    return chooseExchangePackageFile()
  })

  ipcMain.handle('exchange:preview-package', (_event, filePath: string): Promise<ExchangePackagePreview> => {
    return previewExchangePackage(filePath)
  })

  ipcMain.handle('exchange:preview-receipt', (_event, filePath: string): Promise<ExchangePackagePreview> => {
    return previewExchangeReceipt(filePath)
  })

  ipcMain.handle('exchange:build-monthly-package', (_event, runId: number): Promise<ExchangePackageBuildResult> => {
    return buildMonthlyPayrollExchangePackage(runId)
  })

  ipcMain.handle('exchange:import-monthly-package', (_event, filePath: string): Promise<ExchangePackageImportResult> => {
    return importMonthlyPayrollExchangePackage(filePath)
  })

  ipcMain.handle('exchange:build-receipt', (_event, runId: number): Promise<ExchangeReceiptBuildResult> => {
    return buildMonthlyPayrollExchangeReceipt(runId)
  })

  ipcMain.handle('exchange:import-receipt', (_event, filePath: string): Promise<ExchangeReceiptImportResult> => {
    return importMonthlyPayrollExchangeReceipt(filePath)
  })

  // 自动补送摆渡盘：把"已生成但当时摆渡盘未连接"的交换包重试送出（详见设计文档 §4.5）
  ipcMain.handle('exchange:resend-built-to-media', (): Promise<{ sent: number }> => {
    return resendBuiltExchangePackagesToMedia()
  })

  // 内网执行端：工资表回传包打包（详见 docs/runner-executor-redesign-2026-06.md §4.2）
  ipcMain.handle(
    'exchange:build-salary-export-back',
    (
      _event,
      input: { year: number; month: number; files: SalaryExportBackFileInput[] }
    ): Promise<SalaryExportBackBuildResult> => {
      return buildSalaryExportBackPackage(input)
    }
  )

  // 外网完整客户端：导入工资表回传包（按单位入库，详见 docs/runner-executor-redesign-2026-06.md §4.3）
  ipcMain.handle(
    'exchange:import-salary-export-back',
    (_event, filePath: string): Promise<SalaryExportBackImportResult> => {
      return importSalaryExportBackPackage(filePath)
    }
  )
}
