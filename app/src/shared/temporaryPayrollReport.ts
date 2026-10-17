import type { ReportPrintProfile } from './reportPrintSettings'
import type { SalaryPrintPaper } from './types'
import type {
  TemporaryPayrollFunding,
  TemporaryPayrollLedgerReconciliation,
  TemporaryPayrollLedgerRow,
  TemporaryPayrollLedgerTotals,
  TemporaryPayrollVersionSource
} from './temporaryPayrollLedger'

/** 所有输出均为指定版本的全月数据；金额、资金配置不由渲染进程提交。 */
export interface TemporaryPayrollReportRequest {
  period: string
  version: number
  /** HTML、纸质、PDF 默认 false；Excel 默认 true，显式指定时各格式一致。 */
  includeEmployer?: boolean
  /** 默认 true。重出明确选中的历史版本时传 false。 */
  requireCurrent?: boolean
  /** 不指定时打开系统打印对话框；仅纸质打印使用。 */
  printerName?: string
  /** a4 保持原 A4 横向；small 为 A4 竖向顶部 210×130 毫米裁剪区。 */
  paper?: SalaryPrintPaper
  /** 仅呈现参数，不进入业务金额快照或资金核算。 */
  layout?: ReportPrintProfile
}

export interface TemporaryPayrollReportResult {
  period: string
  version: number
  includeEmployer: boolean
  outputId: number
  historical: boolean
  warnings: string[]
}

export interface TemporaryPayrollHtmlResult extends TemporaryPayrollReportResult {
  html: string
}

export interface TemporaryPayrollFileResult extends TemporaryPayrollReportResult {
  filePath: string
}

export interface TemporaryPayrollPrintResult extends TemporaryPayrollReportResult {
  cancelled: boolean
}

/** 可同步的金额快照；不包含任何机器本地路径。 */
export interface TemporaryPayrollReportSnapshot {
  schemaVersion: 1
  period: string
  version: number
  capturedAt: string
  unitName: string
  versionSource: TemporaryPayrollVersionSource
  sourceFileName: string
  sourceContentHash: string
  remark: string
  rows: TemporaryPayrollLedgerRow[]
  totals: TemporaryPayrollLedgerTotals
  funding: TemporaryPayrollFunding
  reconciliation: TemporaryPayrollLedgerReconciliation | null
}
