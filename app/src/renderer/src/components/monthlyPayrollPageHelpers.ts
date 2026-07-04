import type { MonthlyPayrollDataSourceMode, MonthlyPayrollExchangeStatus, MonthlyPayrollReconciliationResult, MonthlyPayrollReportSheet, MonthlyPayrollRun, MonthlyPayrollSourceKind } from '@shared/types'
import { isRetiredHousingSheetName } from '../monthly-payroll/reportPresentation'

// monthlyPayrollPageHelpers：从组件抽出的纯工具/常量/类型（无响应式依赖）。

export const INSURANCE_VOUCHER_ATTACHMENT_PAGES = 7

export const VOUCHER_ATTACHMENT_PAGES_INDEX = 14

export function firstVisibleSheetName(sheets: MonthlyPayrollReportSheet[]): string {
  return sheets.find((sheet) => !HIDDEN_TAB_SHEETS.has(sheet.name))?.name ?? sheets[0]?.name ?? ''
}

export function formatMoney(value: number): string {
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export type ProcessMode = 'salary' | 'salary-social'

export function periodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

export function parsePeriodKey(key: string): { year: number; month: number } {
  const [yearText, monthText] = key.split('-')
  const year = Number(yearText)
  const month = Number(monthText)
  const now = new Date()
  return {
    year: Number.isInteger(year) && year > 1900 ? year : now.getFullYear(),
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : now.getMonth() + 1
  }
}

export function pickLatestMonthRun(rows: MonthlyPayrollRun[]): MonthlyPayrollRun | null {
  return [...rows].sort((a, b) => {
    const archivedDelta = Number(Boolean(b.archivedAt)) - Number(Boolean(a.archivedAt))
    if (archivedDelta) return archivedDelta
    return b.id - a.id
  })[0] ?? null
}

export function dataSourceModeText(mode?: MonthlyPayrollDataSourceMode | null): string {
  return mode === 'integrated' ? '本地工资数据' : '工资表 Excel 兼容模式'
}

export function dataSourceModeTagType(mode?: MonthlyPayrollDataSourceMode | null): 'success' | 'warning' {
  return mode === 'integrated' ? 'success' : 'warning'
}

export function reconciliationStatusText(
  status?: MonthlyPayrollReconciliationResult['status'] | null
): string {
  if (status === 'passed') return '通过'
  if (status === 'failed') return '未通过'
  if (status === 'warning') return '有提醒'
  return '未复核'
}

export function reconciliationTagType(
  status?: MonthlyPayrollReconciliationResult['status'] | null
): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'passed') return 'success'
  if (status === 'failed') return 'danger'
  if (status === 'warning') return 'warning'
  return 'info'
}

export function pushStatusText(status: MonthlyPayrollRun['insurancePushStatus']): string {
  if (status === 'queued') return '推送中'
  if (status === 'success') return '已推送'
  if (status === 'failed') return '推送失败'
  if (status === 'needs-repush') return '需重推'
  return '未推送'
}

export function pushStatusTagType(
  status: MonthlyPayrollRun['insurancePushStatus']
): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'success') return 'success'
  if (status === 'queued' || status === 'needs-repush') return 'warning'
  if (status === 'failed') return 'danger'
  return 'info'
}

export function exchangeStatusText(status: MonthlyPayrollExchangeStatus | null): string {
  if (status === 'package-built') return '包已生成'
  if (status === 'copied-to-media') return '包已摆渡'
  if (status === 'receipt-received') return '内网已归档'
  if (status === 'receipt-error') return '回执异常'
  return ''
}

export function exchangeStatusTagType(
  status: MonthlyPayrollExchangeStatus | null
): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'receipt-received') return 'success'
  if (status === 'copied-to-media') return 'warning'
  if (status === 'receipt-error') return 'danger'
  return 'info'
}

export function sourceKindText(kind: MonthlyPayrollSourceKind): string {
  if (kind === 'social') return '社保'
  if (kind === 'tax') return '个税'
  return '工资表'
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function isVoucherPrintSheet(name: string | undefined): boolean {
  return name === '报销凭证'
}

export function isReportPrintSheet(name: string | undefined): boolean {
  return (
    name === '自动生成' ||
    name === '五险一金' ||
    name === '工退遗汇总' ||
    isRetiredHousingSheetName(name)
  )
}

export type PrintPageSelection =
  | { ok: true; pages?: number[] }
  | { ok: false; message: string }

export const HIDDEN_TAB_SHEETS = new Set<string>()
