import type { IpcMain } from 'electron'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { getImportPath } from '../../config/paths'
import {
  commitTemporaryPayrollImport,
  listTemporaryPayrollPeriods,
  previewTemporaryPayrollImport,
  readTemporaryPayrollTotals,
  setTemporaryPayrollStatus,
  type TemporaryPayrollStatus
} from '../../services/temporary-payroll/temporaryPayrollStore'
import { runTemporaryPayrollReconcile } from '../../services/temporary-payroll/temporaryPayrollReconcileService'

/**
 * 临时人员工资社保接口。
 *
 * 文件一律从当前实例的「数据导入」目录里挑，不弹文件对话框——这个项目全程授权，
 * 导入走监控目录是既有约定。
 */
export function registerTemporaryPayrollIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('temporary-payroll:list-import-candidates', () => listImportCandidates())
  ipcMain.handle('temporary-payroll:list-periods', () => listTemporaryPayrollPeriods())
  ipcMain.handle('temporary-payroll:preview-import', (_event, fileName: string, period?: string) =>
    previewTemporaryPayrollImport(resolveImportFile(fileName), period)
  )
  ipcMain.handle('temporary-payroll:commit-import', (_event, fileName: string, period?: string) =>
    commitTemporaryPayrollImport(resolveImportFile(fileName), period)
  )
  ipcMain.handle('temporary-payroll:read-totals', (_event, period: string) => readTemporaryPayrollTotals(period))
  ipcMain.handle('temporary-payroll:reconcile', (_event, period: string, declarationFileName: string) =>
    runTemporaryPayrollReconcile(period, resolveImportFile(declarationFileName))
  )
  ipcMain.handle('temporary-payroll:set-status', (_event, period: string, status: TemporaryPayrollStatus) =>
    setTemporaryPayrollStatus(period, status)
  )
}

/** 只允许「数据导入」根目录下的文件名，挡掉路径穿越。 */
function resolveImportFile(fileName: string): string {
  const name = String(fileName ?? '').trim()
  if (!name || /[\\/]/.test(name) || name.includes('..')) {
    throw new Error(`文件名不合法：${fileName}`)
  }
  return join(getImportPath(), name)
}

async function listImportCandidates(): Promise<string[]> {
  try {
    const entries = await readdir(getImportPath(), { withFileTypes: true })
    return entries
      .filter((entry) => entry.isFile() && /\.(xlsx|xls)$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}
