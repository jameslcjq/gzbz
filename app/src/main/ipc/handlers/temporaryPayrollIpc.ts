import type { IpcMain } from 'electron'
import { join } from 'node:path'
import { getImportPath } from '../../config/paths'
import { commitTemporaryPayrollImport, previewTemporaryPayrollImport } from '../../services/temporary-payroll/temporaryPayrollStore'
import { runTemporaryPayrollReconcile } from '../../services/temporary-payroll/temporaryPayrollReconcileService'
import {
  getTemporaryPayrollLedger,
  listTemporaryPayrollLedgerPeriods,
  saveTemporaryPayrollLedger
} from '../../services/temporary-payroll/temporaryPayrollLedgerService'
import {
  exportTemporaryPayrollReportExcel,
  exportTemporaryPayrollReportPdf,
  getTemporaryPayrollReportHtml,
  printTemporaryPayrollReport
} from '../../services/temporary-payroll/temporaryPayrollOutputService'
import type {
  GetTemporaryPayrollLedgerInput,
  SaveTemporaryPayrollLedgerInput,
  TemporaryPayrollImportOptions
} from '../../../shared/temporaryPayrollLedger'
import type { TemporaryPayrollReportRequest } from '../../../shared/temporaryPayrollReport'

/**
 * 临时人员工资社保接口。
 *
 * 文件一律从当前实例的「数据导入」目录里挑，不弹文件对话框——这个项目全程授权，
 * 导入走监控目录是既有约定。
 */
export function registerTemporaryPayrollIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('temporary-payroll:preview-import', (_event, fileName: string, period?: string) =>
    previewTemporaryPayrollImport(resolveImportFile(fileName), period)
  )
  ipcMain.handle('temporary-payroll:commit-import', (_event, fileName: string, period?: string, options?: TemporaryPayrollImportOptions) =>
    commitTemporaryPayrollImport(resolveImportFile(fileName), period, options)
  )
  ipcMain.handle('temporary-payroll:reconcile', (_event, period: string, declarationFileName: string) =>
    runTemporaryPayrollReconcile(period, resolveImportFile(declarationFileName))
  )
  ipcMain.handle('temporary-payroll:list-ledger-periods', () => listTemporaryPayrollLedgerPeriods())
  ipcMain.handle('temporary-payroll:get-ledger', (_event, input: GetTemporaryPayrollLedgerInput) =>
    getTemporaryPayrollLedger(input)
  )
  ipcMain.handle('temporary-payroll:save-ledger', (_event, request: { salary: SaveTemporaryPayrollLedgerInput }) => {
    // salary 外层让现有审计脱敏规则整体遮蔽人员、收入和缴费明细。
    // 金额/身份/期间仍由台账服务逐项验证，不能相信渲染端合计。
    if (!request || typeof request !== 'object' || !request.salary) {
      throw new Error('缺少临时工资保存内容')
    }
    return saveTemporaryPayrollLedger(request.salary)
  })
  ipcMain.handle('temporary-payroll:get-report-html', (_event, request: TemporaryPayrollReportRequest) =>
    getTemporaryPayrollReportHtml(request)
  )
  ipcMain.handle('temporary-payroll:export-report-excel', (_event, request: TemporaryPayrollReportRequest) =>
    exportTemporaryPayrollReportExcel(request)
  )
  ipcMain.handle('temporary-payroll:export-report-pdf', (_event, request: TemporaryPayrollReportRequest) =>
    exportTemporaryPayrollReportPdf(request)
  )
  ipcMain.handle('temporary-payroll:print-report', (_event, request: TemporaryPayrollReportRequest) =>
    printTemporaryPayrollReport(request)
  )
}

/** 只允许「数据导入」根目录下的文件名，挡掉路径穿越。 */
function resolveImportFile(fileName: string): string {
  if (typeof fileName !== 'string') throw new Error('请选择有效的临时工资来源文件')
  const name = fileName.trim()
  if (!name || /[\\/\0]/.test(name) || name.includes('..')) {
    throw new Error('来源文件名不合法，请从数据导入目录重新选择')
  }
  return join(getImportPath(), name)
}

