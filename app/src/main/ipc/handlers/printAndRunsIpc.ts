import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import type { MonthlyPayrollArchiveResult, MonthlyPayrollPrintSettings, MonthlyPayrollPushGuardResult, MonthlyPayrollPushStatus, MonthlyPayrollPushTarget, MonthlyPayrollReportResult, MonthlyPayrollRun, MonthlyPayrollSalaryPrintPageSummary, MonthlyPayrollSourceVersion, PrintRequest, PrinterSummary } from '../../../shared/types'
import { archiveMonthlyPayrollRun, assertMonthlyPayrollRunPushable, cancelMonthlyPayrollMonthClose, deleteMonthlyPayrollRun, getMonthlyPayrollRunReport, listMonthlyPayrollRuns, updateMonthlyPayrollPushStatus } from '../../services/monthly-payroll/monthlyPayroll'
import { getSalaryWorkbookPrintPageSummary, printSalaryWorkbookViaExcel } from '../../services/monthly-payroll/printSalaryViaExcel'
import { listMonthlyPayrollSourceVersions, setMonthlyPayrollSourceVersionCurrent } from '../../services/monthly-payroll/monthlyPayrollSources'
import { readMonthlyPayrollPrintSettings, writeMonthlyPayrollPrintSettings } from '../../services/printSettings'
import { run } from '../../db/connection'

// 打印、打印设置与月度工资 runs 管理（从 appApi.ts 抽出）
export function registerPrintAndRunsIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle(
    'print:list-printers',
    async (event: IpcMainInvokeEvent): Promise<PrinterSummary[]> => {
      const printers = await event.sender.getPrintersAsync()
      return printers.map((printer) => ({
        name: printer.name,
        displayName: printer.displayName || printer.name,
        isDefault: Boolean(printer.isDefault),
        status: printer.status ? String(printer.status) : undefined
      }))
    }
  )

  ipcMain.handle(
    'monthly-payroll:print-settings:get',
    (): Promise<MonthlyPayrollPrintSettings> => readMonthlyPayrollPrintSettings()
  )

  ipcMain.handle(
    'monthly-payroll:print-settings:set',
    (_event, settings: MonthlyPayrollPrintSettings): Promise<MonthlyPayrollPrintSettings> =>
      writeMonthlyPayrollPrintSettings(settings)
  )

  ipcMain.handle(
    'print:current-view',
    async (event: IpcMainInvokeEvent, request: PrintRequest = {}): Promise<void> => {
      const deviceName = request.printerName?.trim()
      await new Promise<void>((resolve, reject) => {
        event.sender.print(
          {
            silent: Boolean(deviceName),
            deviceName,
            printBackground: true,
            margins: { marginType: 'none' },
            landscape: request.landscape,
            scaleFactor: request.scaleFactor,
            pageSize: request.pageSize
          },
          (success, failureReason) => {
            if (success) resolve()
            else reject(new Error(failureReason || '打印失败'))
          }
        )
      })
    }
  )

  ipcMain.handle('monthly-payroll:list-runs', (): Promise<MonthlyPayrollRun[]> =>
    listMonthlyPayrollRuns()
  )

  ipcMain.handle(
    'monthly-payroll:list-source-versions',
    (_event, year: number, month: number): Promise<MonthlyPayrollSourceVersion[]> =>
      listMonthlyPayrollSourceVersions(year, month)
  )

  ipcMain.handle(
    'monthly-payroll:set-source-version-current',
    (_event, id: number): Promise<MonthlyPayrollSourceVersion> =>
      setMonthlyPayrollSourceVersionCurrent(id)
  )

  ipcMain.handle(
    'monthly-payroll:update-push-status',
    (
      _event,
      id: number,
      target: MonthlyPayrollPushTarget,
      status: MonthlyPayrollPushStatus
    ): Promise<MonthlyPayrollRun> => updateMonthlyPayrollPushStatus(id, target, status)
  )

  ipcMain.handle(
    'monthly-payroll:assert-pushable',
    (_event, id: number): Promise<MonthlyPayrollPushGuardResult> =>
      assertMonthlyPayrollRunPushable(id)
  )

  ipcMain.handle('monthly-payroll:delete-run', (_event, id: number): Promise<boolean> =>
    deleteMonthlyPayrollRun(id)
  )

  ipcMain.handle(
    'monthly-payroll:archive-run',
    (_event, id: number): Promise<MonthlyPayrollArchiveResult> =>
      archiveMonthlyPayrollRun(id)
  )

  ipcMain.handle(
    'monthly-payroll:cancel-month-close',
    (_event, id: number): Promise<MonthlyPayrollRun> =>
      cancelMonthlyPayrollMonthClose(id)
  )

  ipcMain.handle(
    'monthly-payroll:get-run-report',
    (_event, id: number): Promise<MonthlyPayrollReportResult | null> =>
      getMonthlyPayrollRunReport(id)
  )

  ipcMain.handle(
    'monthly-payroll:print-salary-via-excel',
    async (
      _event,
      request: {
        salaryWorkbookPath: string
        salaryWorkbookFallbackPaths?: string[]
        taxWorkbookPath?: string
        printerName?: string
        invoicePaperName?: string
      }
    ): Promise<void> => {
      await printSalaryWorkbookViaExcel(request)
    }
  )

  ipcMain.handle(
    'monthly-payroll:salary-print-page-summary',
    async (
      _event,
      request: {
        salaryWorkbookPath: string
        salaryWorkbookFallbackPaths?: string[]
        taxWorkbookPath?: string
        printerName?: string
        invoicePaperName?: string
      }
    ): Promise<MonthlyPayrollSalaryPrintPageSummary> => {
      return getSalaryWorkbookPrintPageSummary(request)
    }
  )
}
