// 经费年报模块 IPC 注册。频道前缀 funding-report:（与项目 stat-report: / pivot: 风格一致）。
import type { FundingEduInput, FundingSourceType } from '../../shared/fundingReport'
import { createLicensedIpcMain } from './appApi'
import {
  pickFundingSources,
  generateFundingReport,
  openFundingReportFile,
  listFundingHistory,
  listFundingYears,
  getFundingDetail,
  removeFundingReport
} from '../services/funding-annual-report/fundingReportService'
import {
  getBalanceRequestTemplate,
  savePreviousFundingReportWorkbook,
  savePortalFundingExport,
  scanFundingSourceDir,
  type PreviousFundingReportWorkbookInput,
  type PortalFundingExportInput
} from '../services/funding-annual-report/fundingPortalImport'

export function registerFundingReportIpc(): void {
  const ipcMain = createLicensedIpcMain()
  ipcMain.handle('funding-report:pick-sources', () => pickFundingSources())
  ipcMain.handle(
    'funding-report:generate',
    (_event, filePaths: Partial<Record<FundingSourceType, string>>, eduInput: FundingEduInput, year?: number) =>
      generateFundingReport(filePaths, eduInput, year)
  )
  ipcMain.handle('funding-report:open-file', (_event, reportId: number) => openFundingReportFile(reportId))
  ipcMain.handle('funding-report:list', (_event, year?: number) => listFundingHistory(year))
  ipcMain.handle('funding-report:years', () => listFundingYears())
  ipcMain.handle('funding-report:detail', (_event, reportId: number) => getFundingDetail(reportId))
  ipcMain.handle('funding-report:delete', (_event, reportId: number) => removeFundingReport(reportId))

  // 一体化导出报表：模板下发 / 落盘 / 扫描源目录
  ipcMain.handle('funding-report:balance-template', () => getBalanceRequestTemplate())
  ipcMain.handle('funding-report:save-portal-export', (_event, input: PortalFundingExportInput) =>
    savePortalFundingExport(input)
  )
  ipcMain.handle('funding-report:save-previous-report', (_event, input: PreviousFundingReportWorkbookInput) =>
    savePreviousFundingReportWorkbook(input)
  )
  ipcMain.handle('funding-report:scan-source-dir', () => scanFundingSourceDir())
}
