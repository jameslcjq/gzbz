import type { IpcMain } from 'electron'
import { listHistoryBudgetPeriods } from '../../services/historyBudgetComparison'
import {
  listHistorySalaryPeriods,
  listHistorySalaryRecords,
  queryHistorySalaryRecords,
  resyncHistorySalaryPeriod,
  syncMissingHistorySalary
} from '../../services/historySalary'
import type { HistorySalaryPeriod, HistorySalaryRecordQuery } from '../../../shared/historySalary'

// 更新财政供养人员走预算模块的工作流按钮（budget-history.update，经 app:run-workflow 执行）。
// 这里只保留期间选择器需要的候选清单接口。
export function registerHistoryBudgetCompareIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('budget-history:list-periods', (): Promise<string[]> => listHistoryBudgetPeriods())
  ipcMain.handle('history-salary:list-periods', () => listHistorySalaryPeriods())
  ipcMain.handle('history-salary:list-records', (_event, period: HistorySalaryPeriod) => listHistorySalaryRecords(period))
  ipcMain.handle('history-salary:query-records', (_event, query: HistorySalaryRecordQuery) => queryHistorySalaryRecords(query))
  ipcMain.handle('history-salary:sync-missing', () => syncMissingHistorySalary())
  ipcMain.handle('history-salary:resync-period', (_event, period: HistorySalaryPeriod) => resyncHistorySalaryPeriod(period))
}
