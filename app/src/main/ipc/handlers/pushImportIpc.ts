import type { IpcMain } from 'electron'
import { assertInsideBusinessRoots } from '../../config/paths'
import { getImportWatcherStatus, startExcelImportWatcher, waitForImportWatcherFileResult } from '../../services/excelImportWatcher'
import { importBudgetXls, previewBudgetXls } from '../../services/budgetExcelImport'

// 凭证/保险推送解析、预算导入、工资表导出保存（从 appApi.ts 抽出）
export function registerPushImportIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle(
    'voucher-push:read-xlsx',
    async (
      _event,
      payload: { filePath: string }
    ): Promise<
      | { ok: true; base64: string; fileName: string; size: number }
      | { ok: false; reason: string }
    > => {
      try {
        const { readFileSync } = await import('node:fs')
        const { basename } = await import('node:path')
        assertInsideBusinessRoots(payload.filePath, '凭证文件')
        const buf = readFileSync(payload.filePath)
        return {
          ok: true,
          base64: buf.toString('base64'),
          fileName: basename(payload.filePath),
          size: buf.length
        }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(
    'insurance-push:parse-xlsx',
    async (
      _event,
      payload: { filePath: string }
    ): Promise<
      | {
          ok: true
          records: Array<Record<string, string>>
        }
      | { ok: false; reason: string }
    > => {
      try {
        const { parseInsuranceImportXlsx } = await import(
          '../../services/insurance-push/parseInsuranceImportXlsx'
        )
        const records = parseInsuranceImportXlsx(payload.filePath)
        return { ok: true, records }
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(
    'budget-import:preview',
    (_event, filePath: string) => previewBudgetXls(filePath)
  )

  ipcMain.handle(
    'budget-import:commit',
    (_event, filePath: string) => importBudgetXls(filePath)
  )

  ipcMain.handle(
    'salary-export:save-xls',
    async (
      _event,
      payload: { filename: string; base64: string }
    ): Promise<{
      ok: true
      path: string
      importStatus: 'imported' | 'failed' | 'timeout'
      importedRows: number
      message: string
      worksheetName?: string
      batchId?: number
    } | { ok: false; reason: string; path?: string }> => {
      try {
        const { writeFileSync, mkdirSync, existsSync } = await import('node:fs')
        const { join } = await import('node:path')
        // 复用 watcher 当前监控的文件夹；watcher 一旦 add 就自动入库
        let status = await getImportWatcherStatus()
        if (!status.running) {
          status = await startExcelImportWatcher()
        }
        const folder = status.folderPath
        if (!folder) return { ok: false, reason: '导入文件夹未配置（请先在"导入监视"里设置）' }
        if (!existsSync(folder)) mkdirSync(folder, { recursive: true })

        // 文件名做时间戳防冲突，扩展名保持 .xls
        const safeBase = (payload.filename || 'salary-export.xls').replace(/[\\/:*?"<>|]/g, '_')
        const ts = new Date()
          .toISOString()
          .replace(/[-:]/g, '')
          .replace(/[T.]/g, '_')
          .slice(0, 17)
        const dotIdx = safeBase.lastIndexOf('.')
        const stem = dotIdx > 0 ? safeBase.slice(0, dotIdx) : safeBase
        const ext = dotIdx > 0 ? safeBase.slice(dotIdx) : '.xls'
        const finalName = `${stem}_${ts}${ext}`
        const fullPath = join(folder, finalName)

        const buf = Buffer.from(payload.base64, 'base64')
        writeFileSync(fullPath, buf)
        const result = await waitForImportWatcherFileResult(fullPath)
        return {
          ok: true,
          path: fullPath,
          importStatus: result.status,
          importedRows: result.status === 'timeout' ? 0 : result.importedRows,
          message: result.message,
          worksheetName: result.status === 'timeout' ? undefined : result.worksheetName,
          batchId: result.status === 'timeout' ? undefined : result.batchId
        }
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )
}
