import type { IpcMain } from 'electron'
import { listHistoryBudgetPeriods } from '../../services/historyBudgetComparison'
import {
  clearAllHistorySalary,
  listHistorySalaryPeriods,
  listHistorySalaryRecords,
  queryHistorySalaryRecords,
  readHistorySalaryRawValues
} from '../../services/historySalary'
import { resyncHistorySalaryPeriod, syncMissingHistorySalary } from '../../integration/historySalaryPortal'
import { importHistorySalaryFiles } from '../../services/historySalaryFileImport'
import type { HistorySalaryPeriod, HistorySalaryRecordQuery } from '../../../shared/historySalary'

// “更新预算”走指定历史月份核对工作流（budget.update，经 app:run-workflow 执行）。
// 这里只保留期间选择器和历史工资信息表需要的接口。
export function registerHistoryBudgetCompareIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('budget-update:list-periods', (): Promise<string[]> => listHistoryBudgetPeriods())
  ipcMain.handle('history-salary:list-periods', () => listHistorySalaryPeriods())
  ipcMain.handle('history-salary:list-records', (_event, period: HistorySalaryPeriod) => listHistorySalaryRecords(period))
  ipcMain.handle('history-salary:query-records', (_event, query: HistorySalaryRecordQuery) => queryHistorySalaryRecords(query))
  // 分页列表不带 raw_json，点开某条记录时再单独取它的「原始字段」。
  ipcMain.handle('history-salary:get-record-raw', (_event, recordId: number) => readHistorySalaryRawValues(recordId))
  ipcMain.handle('history-salary:sync-missing', () => syncMissingHistorySalary())
  ipcMain.handle('history-salary:import-files', async () => (await importHistorySalaryFiles()))
  ipcMain.handle('history-salary:resync-period', (_event, period: HistorySalaryPeriod) => resyncHistorySalaryPeriod(period))
  ipcMain.handle('history-salary:clear-all', () => clearAllHistorySalary())
}
