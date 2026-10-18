import { readUnitSettings } from '../unitSettings'
import { app, BrowserWindow } from 'electron'
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import * as XLSX from 'xlsx'
import { get, getDatabase, run, runWithLastId } from '../../db/connection'
import { getUniqueDataOutputPath } from '../../config/paths'
import { withExclusiveBusinessOperation } from '../businessOperationGate'
import { safeExcelSheetName } from '../excelIo'
import { getTemporaryPayrollLedger, resolveTemporaryPayrollLedgerPeriod } from './temporaryPayrollLedgerService'
import {
  buildTemporaryPayrollReport,
  captureTemporaryPayrollReportSnapshot,
  parseTemporaryPayrollReportSnapshot,
  TEMPORARY_PAYROLL_PRINT_MARGIN_MM,
  type TemporaryPayrollRenderedReport
} from './temporaryPayrollReport'
import { normalizeReportPrintProfile } from '../../../shared/reportPrintSettings'
import { executeReportPrintPagination } from '../../../shared/reportPrintPagination'
import { assertSystemPrintFontAvailable } from '../systemPrintFonts'
import type {
  TemporaryPayrollFileResult,
  TemporaryPayrollHtmlResult,
  TemporaryPayrollPrintResult,
  TemporaryPayrollReportRequest,
  TemporaryPayrollReportResult,
  TemporaryPayrollReportSnapshot
} from '../../../shared/temporaryPayrollReport'

type Format = 'excel' | 'pdf' | 'print'
type Request = Required<Omit<TemporaryPayrollReportRequest, 'printerName' | 'layout'>> & Pick<TemporaryPayrollReportRequest, 'printerName' | 'layout'>
type Context = {
  request: Request
  periodId: number
  historical: boolean
  existingOutputId: number
  snapshot: TemporaryPayrollReportSnapshot
  report: TemporaryPayrollRenderedReport
}
const MAX_HTML_BYTES = 20 * 1024 * 1024

function normalizeRequest(input: TemporaryPayrollReportRequest, excel = false): Request {
  if (!input || typeof input !== 'object' || typeof input.period !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period) || Number(input.period.slice(0, 4)) < 1 ||
    !Number.isSafeInteger(input.version) || input.version < 1) throw new Error('请选择已保存的临时工资月份和版本')
  if ((input.includeEmployer !== undefined && typeof input.includeEmployer !== 'boolean') ||
    (input.requireCurrent !== undefined && typeof input.requireCurrent !== 'boolean') ||
    (input.printerName !== undefined && typeof input.printerName !== 'string')) throw new Error('临时工资输出选项无效')
  if (input.paper !== undefined && input.paper !== 'small' && input.paper !== 'a4') throw new Error('临时工资打印纸张无效')
  return {
    period: input.period, version: input.version,
    includeEmployer: input.includeEmployer ?? excel,
    requireCurrent: input.requireCurrent ?? true,
    printerName: input.printerName?.trim() || undefined,
    paper: input.paper ?? 'a4',
    layout: input.layout === undefined && input.paper === undefined ? undefined : normalizeReportPrintProfile(input.layout)
  }
}

function assertCurrent(request: Request, isCurrent: boolean): void {
  if (request.requireCurrent && !isCurrent) throw new Error('临时工资已产生新版本，请刷新后再输出；重出历史请明确选择历史版本')
}

async function loadReport(request: Request): Promise<Context> {
  if ((await readUnitSettings()).hasTemporaryStaff !== true) throw new Error('本单位未启用临时人员，不能生成、导出或打印临时工资。')
  const ledger = await getTemporaryPayrollLedger({ period: request.period, version: request.version })
  if (ledger.period !== request.period || ledger.importVersion !== request.version) throw new Error('临时工资月份或版本发生变化，请刷新')
  assertCurrent(request, ledger.isCurrent)
  if (!ledger.rows.length) throw new Error('本版本没有临时人员明细，无法输出')
  const period = await resolveTemporaryPayrollLedgerPeriod(request.period, request.version)
  assertCurrent(request, period.isCurrent)
  const saved = await get<{ id: number; report_json: string; outdated: number }>(await getDatabase(),
    `SELECT id,report_json,outdated FROM temporary_payroll_outputs
     WHERE period_id=? AND kind IN ('ledger-excel','ledger-pdf','ledger-print') ORDER BY generated_at,id LIMIT 1`, [period.id])
  if (request.requireCurrent && saved?.outdated) throw new Error('本版本的临时工资输出已过期，请刷新并核实当前版本')
  const snapshot = saved
    ? parseTemporaryPayrollReportSnapshot(saved.report_json, request.period, request.version)
    : parseTemporaryPayrollReportSnapshot(JSON.stringify(captureTemporaryPayrollReportSnapshot(ledger, new Date().toISOString())), request.period, request.version)
  const historical = !period.isCurrent
  const report = buildTemporaryPayrollReport(snapshot, { includeEmployer: request.includeEmployer, historical, paper: request.paper, layout: request.layout })
  if (Buffer.byteLength(report.html, 'utf8') > MAX_HTML_BYTES) throw new Error('临时工资打印内容超过 20MB，无法输出')
  return { request, periodId: period.id, historical, existingOutputId: saved?.id ?? 0, snapshot, report }
}

function resultOf(context: Context, outputId: number): TemporaryPayrollReportResult {
  return {
    period: context.request.period, version: context.request.version,
    includeEmployer: context.request.includeEmployer, outputId, historical: context.historical,
    warnings: [...context.report.warnings]
  }
}

/** 只读预览：不创建输出记录、不写本机文件表、不改变期间或付款状态。 */
export async function getTemporaryPayrollReportHtml(input: TemporaryPayrollReportRequest): Promise<TemporaryPayrollHtmlResult> {
  return withExclusiveBusinessOperation('预览临时工资', async () => {
    const context = await loadReport(normalizeRequest(input))
    if (context.request.layout) await assertSystemPrintFontAvailable(context.request.layout.fontFamily)
    const html = context.request.layout
      ? await withTemporaryPayrollPrintWindow(context.report.html, async (_win, rendered) => {
          if (!rendered) throw new Error('临时工资分页结果缺失')
          return rendered.html
        }, true)
      : context.report.html
    return { ...resultOf(context, context.existingOutputId), html }
  })
}

export async function exportTemporaryPayrollReportExcel(input: TemporaryPayrollReportRequest): Promise<TemporaryPayrollFileResult> {
  return withExclusiveBusinessOperation('导出临时工资 Excel', async () => {
    const context = await loadReport(normalizeRequest(input, true))
    const workbook = XLSX.utils.book_new()
    for (const sheet of context.report.sheets) {
      const rows = sheet.rows.map((row) => [...row])
      rows[0][0] = `${rows[0][0]} · ${context.historical ? '历史版本' : '当前版本'} · 全月 ${context.snapshot.rows.length} 行`
      const noteStart = rows.length
      rows.push(...sheet.notes.map((note) => [note]))
      const worksheet = XLSX.utils.aoa_to_sheet(rows)
      for (const [address, cell] of Object.entries(worksheet)) {
        if (address.startsWith('!') || !cell || typeof cell !== 'object') continue
        const value = cell as XLSX.CellObject
        // XLSX 明确的文本类型不会把 =/+/-/@ 开头的姓名、备注或配置解释为公式。
        if (typeof value.v === 'string') { value.t = 's'; value.z = '@'; delete value.f }
        else if (typeof value.v === 'number' && sheet.moneyColumns.includes(XLSX.utils.decode_cell(address).c)) value.z = '0.00'
      }
      const lastColumn = sheet.rows[1].length - 1
      worksheet['!merges'] = [0, ...sheet.notes.map((_, index) => noteStart + index)].map((row) => ({
        s: { r: row, c: 0 }, e: { r: row, c: lastColumn }
      }))
      worksheet['!cols'] = sheet.rows[1].map((label) => ({ wch: Math.max(9, Math.min(22, String(label).length * 2 + 2)) }))
      XLSX.utils.book_append_sheet(workbook, worksheet, safeExcelSheetName(sheet.name))
    }
    const data = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return saveFileOutput(context, 'excel', data, 'xlsx')
  })
}

export async function exportTemporaryPayrollReportPdf(input: TemporaryPayrollReportRequest): Promise<TemporaryPayrollFileResult> {
  return withExclusiveBusinessOperation('导出临时工资 PDF', async () => {
    const context = await loadReport(normalizeRequest(input))
    if (context.request.layout) await assertSystemPrintFontAvailable(context.request.layout.fontFamily)
    const data = await withTemporaryPayrollPrintWindow(context.report.html, (win) =>
      win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true }), Boolean(context.request.layout))
    return saveFileOutput(context, 'pdf', data, 'pdf')
  })
}

export async function printTemporaryPayrollReport(input: TemporaryPayrollReportRequest): Promise<TemporaryPayrollPrintResult> {
  return withExclusiveBusinessOperation('打印临时工资', async () => {
    const context = await loadReport(normalizeRequest(input))
    if (context.request.layout) await assertSystemPrintFontAvailable(context.request.layout.fontFamily)
    const cancelled = await withTemporaryPayrollPrintWindow(context.report.html, async (win) => {
      if (!context.request.printerName) win.showInactive()
      return new Promise<boolean>((resolve, reject) => {
        const margin = TEMPORARY_PAYROLL_PRINT_MARGIN_MM * 96 / 25.4
        win.webContents.print({
          silent: Boolean(context.request.printerName), deviceName: context.request.printerName,
          printBackground: true, landscape: context.request.paper !== 'small', pageSize: 'A4', scaleFactor: 100,
          margins: context.request.layout ? { marginType: 'none' } : { marginType: 'custom', top: margin, bottom: margin, left: margin, right: margin }
        }, (success, reason) => {
          if (success) resolve(false)
          else if (reason === 'Print job canceled') resolve(true)
          else reject(new Error(reason || '临时工资打印失败'))
        })
      })
    }, Boolean(context.request.layout))
    if (cancelled) return { ...resultOf(context, 0), cancelled: true }
    try {
      return { ...resultOf(context, await recordOutput(context, 'print')), cancelled: false }
    } catch (error) {
      throw new Error('打印任务已提交，但输出记录保存失败；请先核实打印结果，避免重复打印', { cause: error })
    }
  })
}

async function recordOutput(context: Context, format: Format, filePath?: string): Promise<number> {
  const database = await getDatabase()
  await run(database, 'BEGIN IMMEDIATE')
  try {
    const period = await resolveTemporaryPayrollLedgerPeriod(context.request.period, context.request.version)
    if (period.id !== context.periodId) throw new Error('临时工资所属版本发生变化，输出未保存')
    assertCurrent(context.request, period.isCurrent)
    const inserted = await runWithLastId(database,
      `INSERT INTO temporary_payroll_outputs (period_id,kind,outdated,report_json,voucher_json,output_file_name)
       VALUES (?,?,?,?,?,?)`,
      [period.id, `ledger-${format}`, period.isCurrent ? 0 : 1,
        JSON.stringify({ ...context.snapshot, outputOptions: { format, includeEmployer: context.request.includeEmployer } }),
        '{}', filePath ? basename(filePath) : ''])
    if (filePath) await run(database,
      'INSERT INTO temporary_payroll_local_files (period_id,role,absolute_path) VALUES (?,?,?)',
      [period.id, `output:${inserted.lastId}`, filePath])
    await run(database, 'COMMIT')
    return inserted.lastId
  } catch (error) {
    try { await run(database, 'ROLLBACK') } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], '临时工资输出记录保存及回滚失败')
    }
    throw error
  }
}

async function saveFileOutput(context: Context, format: Format, data: Buffer, extension: string): Promise<TemporaryPayrollFileResult> {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const filePath = getUniqueDataOutputPath(`临时人员工资明细_${context.request.period}_v${context.request.version}_${stamp}.${extension}`)
  let created = false
  try {
    // 独占创建防止命名后到写入前的文件竞争覆盖；失败仅清理由本次创建的文件。
    const fd = openSync(filePath, 'wx')
    created = true
    try { writeFileSync(fd, data) } finally { closeSync(fd) }
    const outputId = await recordOutput(context, format, filePath)
    return { ...resultOf(context, outputId), filePath }
  } catch (error) {
    if (created) {
      try { rmSync(filePath) } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], `临时工资输出失败且文件清理失败，请核实：${filePath}`)
      }
    }
    throw error
  }
}

/** 本模块独立的静态 HTML 打印窗口，不改变正式三张工资表的排版与打印服务。 */
type PaginatedReport = { html: string; pageCount: number }
async function withTemporaryPayrollPrintWindow<T>(html: string, work: (win: BrowserWindow, rendered?: PaginatedReport) => Promise<T>, paginate = false): Promise<T> {
  const directory = mkdtempSync(join(app.getPath('temp'), 'gzbz-temporary-payroll-print-'))
  let win: BrowserWindow | undefined
  let value: T | undefined
  let failed = false
  let failure: unknown
  try {
    const htmlPath = join(directory, 'report.html')
    writeFileSync(htmlPath, html, { encoding: 'utf8', flag: 'wx' })
    win = new BrowserWindow({
      show: false, width: 1200, height: 800, backgroundColor: '#ffffff', paintWhenInitiallyHidden: true,
      webPreferences: {
        // 仅允许主进程执行受控分页；HTML 的 CSP script-src 'none' 禁止页面脚本。
        sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: paginate,
        partition: `temporary-payroll-print-${Date.now()}-${Math.random().toString(16).slice(2)}`
      }
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.on('will-redirect', (event) => event.preventDefault())
    await win.loadFile(htmlPath)
    let rendered: PaginatedReport | undefined
    if (paginate) {
      rendered = await executeReportPrintPagination((script) => win!.webContents.executeJavaScript(script))
    }
    value = await work(win, rendered)
  } catch (error) { failed = true; failure = error }
  const cleanupErrors: unknown[] = []
  try { if (win && !win.isDestroyed()) win.destroy() } catch (error) { cleanupErrors.push(error) }
  try { rmSync(directory, { recursive: true, force: true }) } catch (error) { cleanupErrors.push(error) }
  if (cleanupErrors.length) throw new AggregateError(failed ? [failure, ...cleanupErrors] : cleanupErrors,
    `临时工资打印资源清理失败：${directory}`)
  if (failed) throw failure
  return value as T
}
