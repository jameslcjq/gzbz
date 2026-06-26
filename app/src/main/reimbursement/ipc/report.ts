import { ipcMain } from 'electron'
import { reportService } from '../services/reportService'

export function setupReportIpc() {
  ipcMain.handle('report:getTotal', async (event, startDate: string, endDate: string) => {
    try {
      const data = reportService.getTotalComparison(startDate, endDate)
      return { success: true, data }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('report:getEducation', async (event, startDate: string, endDate: string) => {
    try {
      const data = reportService.getEducationComparison(startDate, endDate)
      return { success: true, data }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('report:getRetirement', async (event, startDate: string, endDate: string) => {
    try {
      const data = reportService.getRetirementComparison(startDate, endDate)
      return { success: true, data }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })
}
