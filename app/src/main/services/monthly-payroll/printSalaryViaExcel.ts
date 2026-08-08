/**
 * 工资表 Excel 打印 · 对外接口。
 *
 * 具体实现拆到两个文件：
 *   - salaryPrintPowerShell.ts  PowerShell 进程、错误清洗、打印机切换助手
 *   - salaryPrintScripts.ts     三个脚本的构建（纸张与版式只有一份，两个脚本共用）
 */

import { existsSync } from 'node:fs'
import { parseSalaryWorkbook, parseTaxWorkbook } from './monthlyPayrollParsers'
import { runPowerShellScript } from './salaryPrintPowerShell'
import {
  buildPrintSalaryScript,
  buildSalaryPageSummaryScript,
  buildWriteTaxScript
} from './salaryPrintScripts'
import type { MonthlyPayrollSalaryPrintPageSummary } from '../../../shared/types'

export type PrintSalaryViaExcelRequest = {
  salaryWorkbookPath: string
  salaryWorkbookFallbackPaths?: string[]
  taxWorkbookPath?: string
  printerName?: string
  /**
   * 纸张名，留空 = A4。
   *
   * 曾经叫 `invoicePaperName` 且默认 '发票'，把凭证套打的纸型带到了工资表上；
   * 详见 salaryPrintScripts.ts 里 `paperName` 的说明。调用方目前一律不传。
   */
  paperName?: string
}

export type WriteTaxToSalaryRequest = {
  salaryWorkbookPath: string
  taxByIdCard: Record<string, number>
}

const SALARY_SHEETS = ['公办在职', '遗补', '遗属补助']

export async function writeTaxToSalaryWorkbookViaExcel(
  request: WriteTaxToSalaryRequest
): Promise<void> {
  if (Object.keys(request.taxByIdCard).length === 0) return
  ensureFileExists(request.salaryWorkbookPath, '工资表文件不存在，无法回写个税')
  const script = buildWriteTaxScript({
    salaryWorkbookPath: request.salaryWorkbookPath,
    taxByIdCard: request.taxByIdCard
  })
  await runPowerShellScript(script, 'Excel 回写工资表个税失败')
}

export async function printSalaryWorkbookViaExcel(
  request: PrintSalaryViaExcelRequest
): Promise<void> {
  const salaryWorkbookPath = resolveSalaryWorkbookPath(request)
  ensureFileExists(salaryWorkbookPath, '工资表文件不存在，无法打印工资表')
  const taxByIdCard = request.taxWorkbookPath
    ? await buildTaxByIdCardMap(salaryWorkbookPath, request.taxWorkbookPath)
    : {}

  const script = buildPrintSalaryScript({
    salaryWorkbookPath,
    printerName: request.printerName ?? '',
    paperName: request.paperName,
    taxByIdCard,
    salarySheetNames: SALARY_SHEETS
  })
  await runPowerShellScript(script, 'Excel 处理工资表失败')
}

export async function getSalaryWorkbookPrintPageSummary(
  request: PrintSalaryViaExcelRequest
): Promise<MonthlyPayrollSalaryPrintPageSummary> {
  const salaryWorkbookPath = resolveSalaryWorkbookPath(request)
  if (!salaryWorkbookPath || !existsSync(salaryWorkbookPath)) return emptySalaryPrintPageSummary()
  const script = buildSalaryPageSummaryScript({
    salaryWorkbookPath,
    printerName: request.printerName ?? '',
    paperName: request.paperName,
    salarySheetNames: SALARY_SHEETS
  })
  const output = await runPowerShellScript(script, 'Excel 统计工资表打印页数失败')
  const jsonLine = output.trim().split(/\r?\n/).find((line) => line.trim().startsWith('{'))
  if (!jsonLine) throw new Error('Excel 统计工资表打印页数失败：未返回统计结果')
  return JSON.parse(jsonLine) as MonthlyPayrollSalaryPrintPageSummary
}

function resolveSalaryWorkbookPath(request: PrintSalaryViaExcelRequest): string {
  const candidates = [
    request.salaryWorkbookPath,
    ...(request.salaryWorkbookFallbackPaths ?? [])
  ].filter((item): item is string => Boolean(item))
  return candidates.find((item) => existsSync(item)) ?? request.salaryWorkbookPath
}

function ensureFileExists(filePath: string, message: string): void {
  if (!filePath || !existsSync(filePath)) {
    throw new Error(`${message}：${filePath || '未提供路径'}`)
  }
}

function emptySalaryPrintPageSummary(): MonthlyPayrollSalaryPrintPageSummary {
  return { items: [], totalPages: 0 }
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
