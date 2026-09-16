/**
 * 工资表 HTML 打印 / 导出 PDF / 页数统计 · 主进程服务。
 *
 * 在一个沙箱化、无 JavaScript、隐藏的 BrowserWindow 里加载 salaryPrintHtml.ts
 * 生成的 HTML，再用 Chromium 打印或 `printToPDF`。纸张尺寸由 HTML 的 `@page`
 * 决定（`preferCSSPageSize`），**不依赖打印机驱动里预定义的自定义纸型**。
 *
 * 页数统计也走这里：报销凭证要写「附件几页」，必须跟实际打印的页数一致，
 * 所以统计与打印共用同一份 HTML 渲染——用 printToPDF 出一次再数页数，
 * 而不是另立一套估算规则。
 *
 * 个税只在渲染时按身份证号覆盖显示；回写工作簿仍由 monthlyPayrollTax.ts 负责。
 */

import { app, BrowserWindow } from 'electron'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import {
  buildSalaryPrintHtml,
  salaryPaperMicrons,
  SALARY_WORKBOOK_SHEET_CANDIDATES,
  type SalaryExtraSheet,
  type SalaryPrintPaper
} from './salaryPrintHtml'
import { parseSalaryWorkbook, parseTaxWorkbook } from './monthlyPayrollParsers'
import { getUniqueDataOutputPath } from '../../config/paths'
import type { MonthlyPayrollSalaryPrintPageSummary } from '../../../shared/types'
import { resolveExistingSalaryPrintSourcePath } from './salaryPrintSourcePaths'
import { loadIntegratedSalaryPrintSheets } from './integratedSalaryPrint'
import type { SalaryPeriod } from '../../../shared/salaryPeriod'

export type SalaryHtmlRequest = {
  integratedPeriod?: SalaryPeriod
  salaryWorkbookPath: string
  salaryWorkbookFallbackPaths?: string[]
  taxWorkbookPath?: string
  taxWorkbookFallbackPaths?: string[]
  paper: SalaryPrintPaper
  /** 跟在工资表之后一并输出的报表页（退休房补）。 */
  extraSheets?: SalaryExtraSheet[]
  /** 网页页签只显示其中一张；按顺序选择第一张实际存在的工作表。 */
  onlySheetCandidates?: string[]
  /** 导出整套 PDF 时先放四张报表，再放两张工资工作表。 */
  extraSheetsBeforeWorkbook?: boolean
  /** 网页预览专用：按实际可打印高度拆成一张张屏幕页面。 */
  screenPagination?: boolean
  printerName?: string
  /** Electron 打印页码范围，0 起始、含首尾。 */
  pageRanges?: Array<{ from: number; to: number }>
}

export type SalaryPdfExportResult = { pdfPath: string }

const MAX_HTML_BYTES = 20 * 1024 * 1024

export async function printSalaryWorkbookHtml(request: SalaryHtmlRequest): Promise<void> {
  const html = await buildHtml(request)
  const deviceName = request.printerName?.trim()
  await withPrintWindow(html, 'salary-print', async (win) => {
    if (!deviceName) win.showInactive()
    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: Boolean(deviceName),
          deviceName,
          printBackground: true,
          margins: { marginType: 'none' },
          pageSize: salaryPaperMicrons(request.paper),
          pageRanges: request.pageRanges
        },
        (success, failureReason) => {
          if (success || failureReason === 'Print job canceled') resolve()
          else reject(new Error(failureReason || '打印失败'))
        }
      )
    })
  })
}

/** 返回与打印、PDF 完全同源的网页版工资表，供报表页签内嵌显示。 */
export async function getSalaryWorkbookHtml(request: SalaryHtmlRequest): Promise<string> {
  return (await buildHtml({ ...request, screenPagination: true }))
}

export async function exportSalaryWorkbookPdf(request: SalaryHtmlRequest): Promise<SalaryPdfExportResult> {
  const html = await buildHtml(request)
  const pdfPath = getUniqueDataOutputPath(buildPdfFileName(request))
  await withPrintWindow(html, 'salary-pdf', async (win) => {
    writeFileSync(pdfPath, await renderPdf(win))
  })
  return { pdfPath }
}

/**
 * 逐表统计打印页数（工资表 / 遗补 / 退休房补），供报销凭证写「附件页数」。
 * 与打印同源：同一份 HTML、同一种纸张，出 PDF 后数页数。
 */
export async function getSalaryHtmlPrintPageSummary(
  request: SalaryHtmlRequest
): Promise<MonthlyPayrollSalaryPrintPageSummary> {
  if (request.integratedPeriod) {
    const sheets = await loadIntegratedSalaryPrintSheets(request.integratedPeriod)
    const items: MonthlyPayrollSalaryPrintPageSummary['items'] = []
    for (const sheet of sheets) {
      if (request.onlySheetCandidates && !request.onlySheetCandidates.includes(sheet.name)) continue
      const html = (await buildSalaryPrintHtml('', { paper: request.paper, salarySheets: [sheet] }))
      items.push({ label: sheet.name, sheetName: sheet.name, pages: await countPages(html, 'salary-pages') })
    }
    for (const sheet of request.extraSheets ?? []) {
      const html = (await buildSalaryPrintHtml('', { paper: request.paper, extraSheets: [sheet] }))
      items.push({ label: sheet.name, sheetName: sheet.name, pages: await countPages(html, 'salary-pages') })
    }
    return { items, totalPages: items.reduce((sum, item) => sum + item.pages, 0) }
  }
  const workbookPath = resolveSalaryWorkbookPath(request)
  if (!workbookPath || !existsSync(workbookPath)) return { items: [], totalPages: 0 }
  const taxWorkbookPath = resolveTaxWorkbookPath(request)
  const taxByIdCard = taxWorkbookPath
    ? await buildTaxByIdCardMap(workbookPath, taxWorkbookPath)
    : undefined

  const items: MonthlyPayrollSalaryPrintPageSummary['items'] = []
  const workbookSheetCandidates = request.onlySheetCandidates
    ? [request.onlySheetCandidates]
    : SALARY_WORKBOOK_SHEET_CANDIDATES
  for (const sheetCandidates of workbookSheetCandidates) {
    const canonicalSheetName = sheetCandidates[0]
    let html: string
    try {
      html = (await buildSalaryPrintHtml(workbookPath, {
        paper: request.paper,
        taxByIdCard,
        onlySheetCandidates: [...sheetCandidates]
      }))
    } catch {
      // 工作簿里没有这张表：跳过，不计页数。
      continue
    }
    // 页数标签沿用 Excel 版口径：公办在职算「工资表」，其余算「遗补」。
    const label = canonicalSheetName === '公办在职' ? '工资表' : '遗补'
    items.push({ label, sheetName: canonicalSheetName, pages: await countPages(html, 'salary-pages') })
  }
  for (const extra of request.extraSheets ?? []) {
    const html = (await buildSalaryPrintHtml('', { paper: request.paper, extraSheets: [extra] }))
    items.push({ label: extra.name, sheetName: extra.name, pages: await countPages(html, 'salary-pages') })
  }

  return { items, totalPages: items.reduce((sum, item) => sum + item.pages, 0) }
}

/**
 * 单张报表页（退休房补）按当前纸张实际会打几页。
 * 报销凭证的「附件页数」要跟实际打印页数一致，纸张一换页数就变，不能再按固定行数估算。
 */
export async function countReportSheetPrintPages(
  sheet: SalaryExtraSheet,
  paper: SalaryPrintPaper
): Promise<number> {
  const html = (await buildSalaryPrintHtml('', { paper, extraSheets: [sheet] }))
  return countPages(html, 'salary-pages')
}

async function countPages(html: string, prefix: string): Promise<number> {
  return withPrintWindow(html, prefix, async (win) => {
    const pdf = await renderPdf(win)
    const document = await PDFDocument.load(pdf)
    return document.getPageCount()
  })
}

async function renderPdf(win: BrowserWindow): Promise<Buffer> {
  return win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })
}

async function buildHtml(request: SalaryHtmlRequest): Promise<string> {
  if (request.integratedPeriod) {
    const salarySheets = await loadIntegratedSalaryPrintSheets(request.integratedPeriod)
    if (request.onlySheetCandidates && !salarySheets.some((sheet) => request.onlySheetCandidates!.includes(sheet.name))) {
      throw new Error('所选月份的这张工资表为空，无需打印')
    }
    const html = (await buildSalaryPrintHtml('', { ...request, salarySheets,
      title: `${request.integratedPeriod.year}年${request.integratedPeriod.month}月工资表` }))
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) throw new Error('工资表打印内容过大')
    return html
  }
  const workbookPath = resolveSalaryWorkbookPath(request)
  if (!workbookPath || !existsSync(workbookPath)) {
    throw new Error(`工资表文件不存在，无法打印工资表：${workbookPath || '未提供路径'}`)
  }
  const taxWorkbookPath = resolveTaxWorkbookPath(request)
  const taxByIdCard = taxWorkbookPath
    ? await buildTaxByIdCardMap(workbookPath, taxWorkbookPath)
    : undefined
  const html = (await buildSalaryPrintHtml(workbookPath, {
    paper: request.paper,
    taxByIdCard,
    extraSheets: request.extraSheets,
    onlySheetCandidates: request.onlySheetCandidates,
    extraSheetsBeforeWorkbook: request.extraSheetsBeforeWorkbook,
    screenPagination: request.screenPagination,
    title: `工资表 ${basename(workbookPath)}`
  }))
  if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
    throw new Error('工资表打印内容过大')
  }
  return html
}

function resolveSalaryWorkbookPath(request: {
  salaryWorkbookPath: string
  salaryWorkbookFallbackPaths?: string[]
}): string {
  return resolveExistingSalaryPrintSourcePath(
    request.salaryWorkbookPath,
    request.salaryWorkbookFallbackPaths
  ) ?? request.salaryWorkbookPath
}

function resolveTaxWorkbookPath(request: {
  taxWorkbookPath?: string
  taxWorkbookFallbackPaths?: string[]
}): string | undefined {
  return resolveExistingSalaryPrintSourcePath(
    request.taxWorkbookPath,
    request.taxWorkbookFallbackPaths
  )
}

async function buildTaxByIdCardMap(
  salaryWorkbookPath: string,
  taxWorkbookPath: string
): Promise<Record<string, number>> {
  const [salary, tax] = await Promise.all([
    parseSalaryWorkbook(salaryWorkbookPath),
    parseTaxWorkbook(taxWorkbookPath)
  ])
  const salaryIdCards = new Set(salary.activePeople.map((person) => person.idCard))
  const map: Record<string, number> = {}
  for (const row of tax.rows) {
    if (!row.idCard || !salaryIdCards.has(row.idCard)) continue
    map[row.idCard] = row.taxAmount
  }
  return map
}

function buildPdfFileName(request: SalaryHtmlRequest): string {
  const stem = request.integratedPeriod
    ? `本地一体化_${request.integratedPeriod.year}-${String(request.integratedPeriod.month).padStart(2, '0')}`
    : sanitizeFileName(basename(request.salaryWorkbookPath).replace(/\.[^.]+$/, ''))
  const paperLabel = request.paper === 'a4' ? 'A4' : '210x130'
  return `工资表_${stem}_${paperLabel}_${timestamp()}.pdf`
}

function sanitizeFileName(name: string): string {
  const safe = String(name || '').trim().replace(/[<>:"/\\|?* -]/g, '_')
  return safe || '工资表'
}

function timestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  )
}

async function withPrintWindow<T>(
  html: string,
  prefix: string,
  work: (win: BrowserWindow) => Promise<T>
): Promise<T> {
  const win = createSalaryWindow()

  const tempFilePath = createTempHtmlPath(prefix)
  writeFileSync(tempFilePath, html, 'utf8')
  try {
    await win.loadFile(tempFilePath)
    await new Promise((resolve) => setTimeout(resolve, 150))
    return await work(win)
  } finally {
    if (existsSync(tempFilePath)) rmSync(tempFilePath, { force: true })
    if (!win.isDestroyed()) win.close()
  }
}

function createSalaryWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    backgroundColor: '#ffffff',
    paintWhenInitiallyHidden: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  return win
}

function createTempHtmlPath(prefix: string): string {
  return join(
    app.getPath('temp'),
    `gzbz-${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}.html`
  )
}
