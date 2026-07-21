import { ipcMain, app, shell } from 'electron'
import path from 'path'
import { mkdir } from 'node:fs/promises'
import { reportService } from '../services/reportService'
import { assertUnderAnyRoot } from '../security/paths'
import { getReimbursementExportDir } from '../paths'
import { getDb } from '../db/client'
import { writeObjectRowsWorkbook, type ExcelColumn } from '../../services/excelIo'

const DICTIONARY_EXPORTS: Record<string, {
  label: string
  sheetName: string
  sql: string
  columns: ExcelColumn[]
}> = {
  bank_account: {
    label: '银行账号',
    sheetName: '银行账号',
    sql: `
      SELECT payee_name, payee_bank, payee_account, source
      FROM bank_account
      ORDER BY payee_name, payee_bank, payee_account
    `,
    columns: [
      { header: '收款人', key: 'payee_name', width: 28 },
      { header: '开户行', key: 'payee_bank', width: 36 },
      { header: '账号', key: 'payee_account', width: 28 },
      { header: '来源', key: 'source', width: 12 },
    ],
  },
  account_subject: {
    label: '记账科目',
    sheetName: '记账科目',
    sql: `
      SELECT
        sort_order,
        name,
        CASE WHEN is_common = 1 THEN '是' ELSE '否' END AS is_common,
        dept_eco_class,
        budget_project,
        gov_eco_class,
        indicator_source,
        default_summary
      FROM account_subject
      ORDER BY account_subject.is_common DESC, sort_order, name
    `,
    columns: [
      { header: '序号', key: 'sort_order', width: 10 },
      { header: '科目名称', key: 'name', width: 24 },
      { header: '常用', key: 'is_common', width: 10 },
      { header: '部门经济分类编码', key: 'dept_eco_class', width: 22 },
      { header: '预算项目', key: 'budget_project', width: 22 },
      { header: '政府经济分类编码', key: 'gov_eco_class', width: 22 },
      { header: '指标来源', key: 'indicator_source', width: 18 },
      { header: '默认摘要', key: 'default_summary', width: 28 },
    ],
  },
}

function timestampForFileName(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

export function setupExportIpc() {
  ipcMain.handle('export:report', async (event, { reportType, data, startDate, endDate }) => {
    try {
      const columns: ExcelColumn[] = [
        { header: '年月', key: 'year_month', width: 15 },
        { header: '资金性质', key: 'fund_nature', width: 20 },
        { header: '支付侧总计', key: 'payment_total', width: 20 },
        { header: '账务侧总计', key: 'voucher_total', width: 20 },
      ]
      
      const exportDir = getReimbursementExportDir()
      await mkdir(exportDir, { recursive: true })
      const fileName = `报表_${reportType}_${startDate}_${endDate}_${timestampForFileName()}.xlsx`
      const filePath = path.join(exportDir, fileName)

      writeObjectRowsWorkbook(filePath, '报表', columns, Array.isArray(data) ? data : [])
      return { success: true, filePath }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('export:dictionary', async (event, { tableName }) => {
    try {
      const config = DICTIONARY_EXPORTS[String(tableName || '')]
      if (!config) throw new Error(`不支持导出的基础资料：${tableName}`)

      const rows = getDb().prepare(config.sql).all() as any[]
      const exportDir = getReimbursementExportDir()
      await mkdir(exportDir, { recursive: true })
      const filePath = path.join(exportDir, `${config.label}_${timestampForFileName()}.xlsx`)

      writeObjectRowsWorkbook(filePath, config.sheetName, config.columns, rows)
      return { success: true, filePath, data: { filePath, count: rows.length } }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('export:openFile', async (event, filePath: string) => {
    try {
      const safePath = assertUnderAnyRoot(filePath, [app.getPath('downloads'), getReimbursementExportDir()], '导出文件')
      await shell.openPath(safePath)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })
}
