import { get, getDatabase, run } from '../db/connection'
import type { MonthlyPayrollPrintSettings } from '../../shared/types'
import { normalizeSalaryPrintPaper } from '../../shared/salaryPrintPaper'

const STORAGE_KEY = 'monthlyPayrollPrintSettings'
const VOUCHER_OFFSET_PRESET_VERSION = 1
const DEFAULT_REPORT_OFFSET_X_MM = 3
const DEFAULT_REPORT_SCALE_PERCENT = 100
const DEFAULT_VOUCHER_OFFSET_MM = 10
// 工资表 HTML 打印默认纸张：210×130 小票据纸（本单位常用）。
const DEFAULT_SALARY_PAPER: MonthlyPayrollPrintSettings['salaryPaper'] = 'small'

export const defaultMonthlyPayrollPrintSettings: MonthlyPayrollPrintSettings = {
  reportPrinterName: '',
  reportOffsetX: DEFAULT_REPORT_OFFSET_X_MM,
  reportScale: DEFAULT_REPORT_SCALE_PERCENT,
  voucherPrinterName: '',
  voucherOffsetX: DEFAULT_VOUCHER_OFFSET_MM,
  voucherOffsetY: DEFAULT_VOUCHER_OFFSET_MM,
  voucherOffsetPresetVersion: VOUCHER_OFFSET_PRESET_VERSION,
  salaryPaper: DEFAULT_SALARY_PAPER
}

export async function readMonthlyPayrollPrintSettings(): Promise<MonthlyPayrollPrintSettings> {
  const database = await getDatabase()
  const row = await get<{ value: string }>(
    database,
    'SELECT value FROM app_settings WHERE key = ?',
    [STORAGE_KEY]
  )
  if (!row?.value) return { ...defaultMonthlyPayrollPrintSettings }
  try {
    const parsed = JSON.parse(row.value) as Partial<MonthlyPayrollPrintSettings>
    return normalizeMonthlyPayrollPrintSettings(parsed)
  } catch {
    return { ...defaultMonthlyPayrollPrintSettings }
  }
}

export async function writeMonthlyPayrollPrintSettings(
  settings: MonthlyPayrollPrintSettings
): Promise<MonthlyPayrollPrintSettings> {
  const database = await getDatabase()
  const merged = normalizeMonthlyPayrollPrintSettings(settings, true)
  await run(
    database,
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [STORAGE_KEY, JSON.stringify(merged)]
  )
  return merged
}

function normalizeMonthlyPayrollPrintSettings(
  settings: Partial<MonthlyPayrollPrintSettings>,
  preserveExplicitOffsets = false
): MonthlyPayrollPrintSettings {
  const merged: MonthlyPayrollPrintSettings = {
    ...defaultMonthlyPayrollPrintSettings,
    ...settings,
    reportOffsetX: Number(settings.reportOffsetX ?? defaultMonthlyPayrollPrintSettings.reportOffsetX),
    reportScale: normalizeReportScale(settings.reportScale),
    voucherOffsetX: Number(settings.voucherOffsetX ?? defaultMonthlyPayrollPrintSettings.voucherOffsetX),
    voucherOffsetY: Number(settings.voucherOffsetY ?? defaultMonthlyPayrollPrintSettings.voucherOffsetY),
    voucherOffsetPresetVersion: VOUCHER_OFFSET_PRESET_VERSION,
    salaryPaper: normalizeSalaryPrintPaper(settings.salaryPaper)
  }

  if (
    !preserveExplicitOffsets &&
    settings.voucherOffsetPresetVersion !== VOUCHER_OFFSET_PRESET_VERSION &&
    Number(settings.voucherOffsetX ?? 0) === 0 &&
    Number(settings.voucherOffsetY ?? 0) === 0
  ) {
    merged.voucherOffsetX = DEFAULT_VOUCHER_OFFSET_MM
    merged.voucherOffsetY = DEFAULT_VOUCHER_OFFSET_MM
  }

  return merged
}

function normalizeReportScale(value: unknown): number {
  const scale = Number(value ?? DEFAULT_REPORT_SCALE_PERCENT)
  if (!Number.isFinite(scale)) return DEFAULT_REPORT_SCALE_PERCENT
  return Math.min(100, Math.max(80, Math.round(scale)))
}
