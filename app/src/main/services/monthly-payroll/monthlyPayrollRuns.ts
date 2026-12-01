import { developmentCheckedPath, assertDevelopmentFilePath } from '../../config/developmentIsolation'
import { advanceTemporaryMonthClose, assertTemporaryMonthCloseCanReverse, readTemporaryMonthCloseReceipt } from '../temporary-payroll/temporaryPayrollMonthClose'
import { preserveInsuranceResults, assertInsuranceResultDeletable, refreshInsuranceBackpaySnapshot } from '../insuranceFinalResults'
import { readExternalWorkbook } from '../readExternalWorkbook'
import { readPayrollDeductionClassifications } from './payrollDeductionClassification'
import { withPayrollImportQueue } from '../payrollImportQueue'
import { withExclusiveBusinessOperation } from '../businessOperationGate'
import { existsSync, mkdirSync } from 'node:fs'
import { copyFile, readdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import * as XLSX from 'xlsx'
import { all, getDatabase, run } from '../../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../../db/schema'
import { getSalaryPeriodOutputPath } from '../../config/paths'
import {
  rebuildMonthlyPayrollImportFiles,
  type MonthlyPayrollImportFileResult
} from './importFileRebuild'
import type {
  MonthlyPayrollArchiveResult,
  MonthlyPayrollDataSourceMode,
  MonthlyPayrollPushGuardResult,
  MonthlyPayrollPushFileResult,
  MonthlyPayrollPushStatus,
  MonthlyPayrollPushTarget,
  MonthlyPayrollReconciliationResult,
  MonthlyPayrollReportResult,
  MonthlyPayrollReviewStatus,
  MonthlyPayrollReportSheet,
  MonthlyPayrollRun,
  MonthlyPayrollVoucherPageCounts,
  MonthlyPayrollWorksheetPeriodAdvance,
  MonthlyPayrollWorkflowInput,
  SalaryQuotaMatchLocalSummary
} from '../../../shared/types'
import { normalizeMonthlyPayrollTaxField } from './monthlyPayrollSettings'
import { readMonthlyPayrollPrintSettings } from '../printSettings'
import { getReportPrintProfile } from '../../../shared/reportPrintSettings'
import { normalizeSalaryPrintPaper } from '../../../shared/salaryPrintPaper'
import { getCachedSalaryPrintSummary } from './salaryPrintPageCache'
import { countReportSheetPrintPages } from './salaryHtmlPrintService'
import { createOperationBatch, logFileOperation, logRecordSnapshots, logRowsBeforeDelete } from '../operationLog'
import { getWorksheetByName } from '../worksheetTable'
import { appendMainLog } from '../mainLog'
import { applyTaxAndRecomputeIntegratedActive, recomputeIntegratedOtherLikeWorksheet } from './integratedPayroll'
import {
  fingerprintReportSheets,
  fingerprintSalaryScopeSheets,
  isSocialAppendToPreviousRun,
  normalizeMonthlyPayrollDataSourceMode
} from './payrollRunFingerprint'
import {
  decideMonthCloseWorksheetState,
  nextPayrollPeriod,
  toPayrollPeriod,
  type MonthCloseWorksheetPeriodState
} from './payrollPeriod'
import {
  buildMonthlyPayrollArchiveFileName,
  findMonthlyPayrollArchivedSourcePaths,
  isMonthlyPayrollArchivedFileForLabel
} from '../../../shared/monthlyPayrollArchiveNaming'

// 纯逻辑抽到 payrollRunFingerprint.ts（可单测），这里转出口保持既有引用不变。
export { fingerprintReportSheets, fingerprintSalaryScopeSheets, normalizeMonthlyPayrollDataSourceMode }

export type MonthlyPayrollRunInput = Omit<
  MonthlyPayrollRun,
  | 'id'
  | 'createdAt'
  | 'archivedAt'
  | 'archiveDir'
  | 'archiveManifest'
  | 'isOutdated'
  | 'outdatedAt'
  | 'outdatedReason'
  | 'insurancePushStatus'
  | 'voucherPushStatus'
  | 'salaryPushStatus'
  | 'insurancePushedAt'
  | 'voucherPushedAt'
  | 'salaryPushedAt'
  | 'salaryReviewStatus'
  | 'salaryReviewedAt'
  | 'pushFileResults'
>

const monthCloseAdjustmentWorksheetNames = ['在职工资', '退休工资', '其他工资'] as const
const monthCloseAdjustmentFieldNames = ['补发工资', '补扣工资'] as const

// 一体化工资明细直接落库后，本月已生成的报账结果不再与三张表一致，需标记过期并提示重推。
// 与源文件变更（markMonthlyPayrollRunsOutdatedForSourceChange）同口径；下月数据提前落库时
// 下月 run 尚不存在，自然空操作，不打扰已完成的本月结果。
export async function markIntegratedPeriodRunsOutdated(year: number, month: number): Promise<void> {
  const database = await getDatabase()
  await run(
    database,
    `UPDATE monthly_payroll_runs
        SET is_outdated = 1,
            outdated_at = COALESCE(outdated_at, ?),
            outdated_reason = COALESCE(outdated_reason, ?),
            insurance_push_status = CASE WHEN insurance_push_status = 'success' THEN 'needs-repush' ELSE insurance_push_status END,
            voucher_push_status = CASE WHEN voucher_push_status = 'success' THEN 'needs-repush' ELSE voucher_push_status END,
            salary_push_status = CASE WHEN salary_push_status = 'success' THEN 'needs-repush' ELSE salary_push_status END
      WHERE year = ? AND month = ? AND archived_at IS NULL AND is_outdated = 0`,
    [new Date().toISOString(), '一体化工资明细已直接更新入库', year, month]
  )
}

export type MonthlyPayrollPersistResult = {
  /** 非空 = 本次没有新增记录，而是把社保结果追加更新到该 id 的工资阶段记录上 */
  appendedRunId: number | null
}

export async function persistMonthlyPayrollRun(
  payload: MonthlyPayrollRunInput,
  options: {
    /** 生成时三张工资表的内容指纹；同步后据此判断这份报表是否仍对得上数据。 */
    salaryTablesFingerprint?: string | null
  } = {}
): Promise<MonthlyPayrollPersistResult> {
  const salaryTablesFingerprint = options.salaryTablesFingerprint ?? null
  const database = await getDatabase()
  const outdatedAt = new Date().toISOString()
  // 同月重新生成不是覆盖旧记录，而是标记旧结果过期，便于追溯并提醒已推送结果需要重推。
  const oldRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs
      WHERE year = ? AND month = ? AND archived_at IS NULL AND is_outdated = 0`,
    [payload.year, payload.month]
  )
  const oldRuns = oldRows.map(mapRunRow)
  // 例外：分两次报（先工资后社保）。上一条是工资阶段结果（未报社保）、本次只是补齐社保、
  // 工资部分内容未变时，把社保结果追加更新到原记录，而不是“标过期 + 新增一条”——
  // 同一业务月历史里只留一条，已完成的工资推送/送审状态原样保留（工资没变，不需重推重审）。
  if (oldRuns.length === 1 && isSocialAppendToPreviousRun(oldRuns[0], payload)) {
    await appendSocialToMonthlyPayrollRun(database, oldRows[0], oldRuns[0], payload, salaryTablesFingerprint)
    return { appendedRunId: oldRuns[0].id }
  }
  // R-GZ-20261014-04：同步事务中只改记录；提交前绝不删除旧输出文件。
  database.exec('BEGIN IMMEDIATE')
  try {
    database.prepare(
      `UPDATE monthly_payroll_runs
          SET is_outdated = 1,
              outdated_at = COALESCE(outdated_at, ?),
              outdated_reason = COALESCE(outdated_reason, ?),
              insurance_push_status = CASE WHEN insurance_push_status = 'success' THEN 'needs-repush' ELSE insurance_push_status END,
              voucher_push_status = CASE WHEN voucher_push_status = 'success' THEN 'needs-repush' ELSE voucher_push_status END,
              salary_push_status = CASE WHEN salary_push_status = 'success' THEN 'needs-repush' ELSE salary_push_status END
        WHERE year = ? AND month = ? AND archived_at IS NULL AND is_outdated = 0`,
    ).run(
        outdatedAt,
        '同月已重新生成工资报账结果',
        payload.year,
        payload.month
    )
    database.prepare(
      `INSERT INTO monthly_payroll_runs (
        year, month, unit_full_name,
        active_count, survivor_count, retired_housing_count,
        salary_total, withholding_total, tax_total, actual_pay,
        active_actual_pay, survivor_actual_pay, retired_housing_actual_pay, retired_housing,
        source_salary_path, source_social_path, source_tax_path,
        insurance_import_path, voucher_import_path, salary_import_path, payroll_backpay_path,
        retired_salary_import_path, retired_backpay_path,
        report_fingerprint, tax_field, data_source_mode, report_snapshot,
        quota_match_local_summary, salary_tables_fingerprint
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        payload.year,
        payload.month,
        payload.unitFullName,
        payload.activeCount,
        payload.survivorCount,
        payload.retiredHousingCount,
        payload.salaryTotal,
        payload.withholdingTotal,
        payload.taxTotal,
        payload.actualPay,
        payload.activeActualPay,
        payload.survivorActualPay,
        payload.retiredHousingActualPay,
        payload.retiredHousing,
        payload.sourceSalaryPath,
        payload.sourceSocialPath,
        payload.sourceTaxPath,
        payload.insuranceImportPath,
        payload.voucherImportPath,
        payload.salaryImportPath,
        payload.payrollBackpayPath,
        payload.retiredSalaryImportPath ?? null,
        payload.retiredBackpayPath ?? null,
        payload.reportFingerprint,
        payload.taxField,
        payload.dataSourceMode,
        payload.reportSnapshot ? JSON.stringify(payload.reportSnapshot) : null,
        payload.quotaMatchLocalSummary ? JSON.stringify(payload.quotaMatchLocalSummary) : null,
        salaryTablesFingerprint
    )
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
  // 新记录已可靠保存；清理失败不能再向调用方报告“生成失败”诱发重复生成。
  try {
    const outdatedRows = await all<Record<string, unknown>>(database,
      `SELECT * FROM monthly_payroll_runs WHERE year = ? AND month = ? AND archived_at IS NULL AND is_outdated = 1`,
      [payload.year, payload.month])
    const outdatedRuns = outdatedRows.map(mapRunRow)
    if (outdatedRuns.length > 0) {
      const batchId = await createOperationBatch(database, {
        kind: 'monthly-payroll.replace-generated-files', targetType: 'monthly-payroll',
        targetName: `${payload.year}-${String(payload.month).padStart(2, '0')}`,
        reason: '同月重新生成工资报账结果，清理旧导出文件',
        meta: { year: payload.year, month: payload.month, replacedRunIds: oldRuns.map((run) => run.id) }
      })
      await cleanupMonthlyPayrollGeneratedFiles(database, batchId, outdatedRuns)
      await run(database, `UPDATE monthly_payroll_runs SET insurance_import_path = NULL,
        salary_import_path = NULL, payroll_backpay_path = NULL, voucher_import_path = NULL,
        retired_salary_import_path = NULL, retired_backpay_path = NULL
        WHERE year = ? AND month = ? AND archived_at IS NULL AND is_outdated = 1`, [payload.year, payload.month])
    }
  } catch (error) {
    appendMainLog('warn', 'monthly-payroll', '新报账结果已保存，但旧文件清理未完成', error)
  }
  return { appendedRunId: null }
}

/**
 * 「报表无变化、沿用上次结果」时补记指纹。
 *
 * 报表内容与上次完全相同，说明上次那条就是当前三张表算出来的结果；老记录没有指纹，
 * 或生成时的重算写回改了三张表，都在这里对齐，免得同步到另一台后被当成对不上而判过期。
 */
export async function recordRunSalaryTablesFingerprint(
  runId: number,
  salaryTablesFingerprint: string | null
): Promise<void> {
  if (!salaryTablesFingerprint) return
  const database = await getDatabase()
  await run(
    database,
    `UPDATE monthly_payroll_runs SET salary_tables_fingerprint = ?
      WHERE id = ? AND COALESCE(salary_tables_fingerprint, '') <> ?`,
    [salaryTablesFingerprint, runId, salaryTablesFingerprint]
  )
}

async function appendSocialToMonthlyPayrollRun(
  database: Awaited<ReturnType<typeof getDatabase>>,
  previousRow: Record<string, unknown>,
  previous: MonthlyPayrollRun,
  payload: MonthlyPayrollRunInput,
  salaryTablesFingerprint: string | null
): Promise<void> {
  const nextReportSnapshotJson = preserveInsuranceResults(previousRow.report_snapshot, payload.reportSnapshot)
  const nextQuotaJson = payload.quotaMatchLocalSummary ? JSON.stringify(payload.quotaMatchLocalSummary) : null
  let batchId = 0
  await run(database, 'BEGIN TRANSACTION')
  try {
    batchId = await createOperationBatch(database, {
      kind: 'monthly-payroll.append-social',
      targetType: 'monthly-payroll',
      targetName: `${payload.year}-${String(payload.month).padStart(2, '0')}`,
      reason: '社保补齐，追加更新本月工资阶段报账记录',
      meta: { runId: previous.id, year: payload.year, month: payload.month }
    })
    await logRecordSnapshots(database, {
      batchId,
      tableName: 'monthly_payroll_runs',
      action: 'update',
      rows: [previousRow]
    })
    // 只更新业务结果字段；id/created_at/推送状态/送审状态原样保留。
    // 工资导入、补发工资本次没重新生成时保留原路径（COALESCE），旧文件仅在事务提交成功后再安全清理。
    await run(
      database,
      `UPDATE monthly_payroll_runs SET
          unit_full_name = ?,
          active_count = ?, survivor_count = ?, retired_housing_count = ?,
          salary_total = ?, withholding_total = ?, tax_total = ?, actual_pay = ?,
          active_actual_pay = ?, survivor_actual_pay = ?, retired_housing_actual_pay = ?, retired_housing = ?,
          source_salary_path = COALESCE(?, source_salary_path),
          source_social_path = ?,
          source_tax_path = COALESCE(?, source_tax_path),
          insurance_import_path = ?,
          voucher_import_path = COALESCE(?, voucher_import_path),
          salary_import_path = COALESCE(?, salary_import_path),
          payroll_backpay_path = COALESCE(?, payroll_backpay_path),
          retired_salary_import_path = COALESCE(?, retired_salary_import_path),
          retired_backpay_path = COALESCE(?, retired_backpay_path),
          report_fingerprint = ?, tax_field = ?, data_source_mode = ?,
          report_snapshot = ?, quota_match_local_summary = ?,
          salary_tables_fingerprint = ?
        WHERE id = ?`,
      [
        payload.unitFullName,
        payload.activeCount,
        payload.survivorCount,
        payload.retiredHousingCount,
        payload.salaryTotal,
        payload.withholdingTotal,
        payload.taxTotal,
        payload.actualPay,
        payload.activeActualPay,
        payload.survivorActualPay,
        payload.retiredHousingActualPay,
        payload.retiredHousing,
        payload.sourceSalaryPath,
        payload.sourceSocialPath,
        payload.sourceTaxPath,
        payload.insuranceImportPath,
        payload.voucherImportPath,
        payload.salaryImportPath,
        payload.payrollBackpayPath,
        payload.retiredSalaryImportPath ?? null,
        payload.retiredBackpayPath ?? null,
        payload.reportFingerprint,
        payload.taxField,
        payload.dataSourceMode,
        nextReportSnapshotJson,
        nextQuotaJson,
        salaryTablesFingerprint,
        previous.id
      ]
    )
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK').catch(() => undefined)
    throw error
  }
  const replacedFiles = [
    { oldPath: previous.voucherImportPath, nextPath: payload.voucherImportPath ?? null },
    { oldPath: previous.insuranceImportPath, nextPath: payload.insuranceImportPath ?? null },
    { oldPath: previous.salaryImportPath, nextPath: payload.salaryImportPath ?? null },
    { oldPath: previous.payrollBackpayPath, nextPath: payload.payrollBackpayPath ?? null },
    { oldPath: previous.retiredSalaryImportPath, nextPath: payload.retiredSalaryImportPath ?? null },
    { oldPath: previous.retiredBackpayPath, nextPath: payload.retiredBackpayPath ?? null }
  ]
  for (const { oldPath, nextPath } of replacedFiles) {
    if (!oldPath || !nextPath || oldPath === nextPath) continue
    if (!existsSync(oldPath)) continue
    try {
      if (await isFileReferencedByOtherRuns(database, oldPath, new Set([previous.id]))) {
        await logFileOperation(database, {
          batchId,
          action: 'skip-delete-generated',
          filePath: oldPath,
          fileLabel: '生成文件',
          error: '文件仍被其他工资报账记录引用'
        })
        continue
      }
      await logFileOperation(database, {
        batchId,
        action: 'delete-generated',
        filePath: oldPath,
        fileLabel: '生成文件'
      })
      await unlink(developmentCheckedPath(oldPath))
    } catch (error) {
      console.warn(`删除生成文件失败：${oldPath}`, error)
      await logFileOperation(database, {
        batchId,
        action: 'delete-generated-failed',
        filePath: oldPath,
        fileLabel: '生成文件',
        error
      })
    }
  }
  appendMainLog(
    'info',
    'monthly-payroll',
    `${payload.year}-${String(payload.month).padStart(2, '0')} 社保补齐：已追加更新到工资阶段记录 ${previous.id}，历史不新增记录`
  )
}

export async function listMonthlyPayrollRuns(): Promise<MonthlyPayrollRun[]> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT id, year, month, unit_full_name, active_count, survivor_count, retired_housing_count,
      salary_total, withholding_total, tax_total, actual_pay,
      active_actual_pay, survivor_actual_pay, retired_housing_actual_pay, retired_housing,
      source_salary_path, source_social_path, source_tax_path,
      insurance_import_path, voucher_import_path, salary_import_path, payroll_backpay_path,
      retired_salary_import_path, retired_backpay_path, push_file_results,
      report_fingerprint, tax_field, data_source_mode, archived_at, archive_dir, archive_manifest,
      is_outdated, outdated_at, outdated_reason,
      insurance_push_status, voucher_push_status, salary_push_status,
      insurance_pushed_at, voucher_pushed_at, salary_pushed_at,
      salary_review_status, salary_reviewed_at,
      report_snapshot,
      quota_match_local_summary,
      created_at
     FROM monthly_payroll_runs ORDER BY created_at DESC`
  )
  return attachIncompleteMonthCloseState(rows.map(mapRunRow))
}

// 历史列表精简版：不取体积巨大的 report_snapshot（整套报表 JSON），只用 json_extract 取出对账摘要。
// 历史表格的对账状态列只需要这一个小字段；点开某条报表时走 getMonthlyPayrollRunReport 懒加载完整快照。
// list-runs 有 15+ 个触发点，避免每次把所有月份的完整报表 JSON 反复 parse + 走 IPC。
export async function listMonthlyPayrollRunListItems(): Promise<MonthlyPayrollRun[]> {
  const database = await getDatabase()
  const startedAt = Date.now()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT id, year, month, unit_full_name, active_count, survivor_count, retired_housing_count,
      salary_total, withholding_total, tax_total, actual_pay,
      active_actual_pay, survivor_actual_pay, retired_housing_actual_pay, retired_housing,
      source_salary_path, source_social_path, source_tax_path,
      insurance_import_path, voucher_import_path, salary_import_path, payroll_backpay_path,
      retired_salary_import_path, retired_backpay_path, push_file_results,
      report_fingerprint, tax_field, data_source_mode, archived_at, archive_dir, archive_manifest,
      is_outdated, outdated_at, outdated_reason,
      insurance_push_status, voucher_push_status, salary_push_status,
      insurance_pushed_at, voucher_pushed_at, salary_pushed_at,
      salary_review_status, salary_reviewed_at,
      CASE WHEN json_valid(report_snapshot) THEN json_extract(report_snapshot, '$.reconciliation') END AS reconciliation_json,
      CASE WHEN report_snapshot IS NULL THEN 0 ELSE 1 END AS has_report_snapshot,
      quota_match_local_summary,
      created_at
     FROM monthly_payroll_runs ORDER BY created_at DESC`
  )
  const items = rows.map((row) => {
    const item = mapRunRow(row)
    item.reconciliation = parseReconciliationLite(row.reconciliation_json)
    // 列表不取体积巨大的 report_snapshot，只带一个"有没有快照"的标志：
    // 同步过来的记录路径列为空但快照在，界面据此提供「重出导入文件」。
    item.hasReportSnapshot = Number(row.has_report_snapshot ?? 0) === 1
    return item
  })
  appendMainLog('info', 'perf:list-runs', `lite ${items.length} 条，耗时 ${Date.now() - startedAt}ms`)
  return attachIncompleteMonthCloseState(items)
}

async function attachIncompleteMonthCloseState(items: MonthlyPayrollRun[]): Promise<MonthlyPayrollRun[]> {
  const { hasAutomaticMonthCloseReceipt } = await import('../localSalarySnapshot')
  for (const item of items) {
    if (!item.archivedAt) item.canCancelIncompleteMonthClose = await hasAutomaticMonthCloseReceipt(item)
  }
  return items
}

function parseReconciliationLite(value: unknown): MonthlyPayrollReconciliationResult | null {
  if (!value || typeof value !== 'string') return null
  try {
    return JSON.parse(value) as MonthlyPayrollReconciliationResult
  } catch {
    return null
  }
}

export async function archiveMonthlyPayrollRun(id: number): Promise<MonthlyPayrollArchiveResult> {
  return withPayrollImportQueue(() => withExclusiveBusinessOperation('工资月结', () => archiveMonthlyPayrollRunExclusive(id)))
}

async function archiveMonthlyPayrollRunExclusive(id: number): Promise<MonthlyPayrollArchiveResult> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  const runRow = rows[0]
  if (!runRow) throw new Error('未找到要月结的工资报账记录')

  const requestedRun = mapRunRow(runRow)
  if (requestedRun.archivedAt && requestedRun.archiveDir) {
    return {
      run: requestedRun,
      archiveDir: requestedRun.archiveDir,
      files: requestedRun.archiveManifest
    }
  }
  const archivedMonthRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs
      WHERE year = ? AND month = ? AND archived_at IS NOT NULL
      ORDER BY archived_at DESC, created_at DESC LIMIT 1`,
    [requestedRun.year, requestedRun.month]
  )
  const archivedMonthRun = archivedMonthRows[0] ? mapRunRow(archivedMonthRows[0]) : null
  if (archivedMonthRun?.archiveDir) {
    return {
      run: archivedMonthRun,
      archiveDir: archivedMonthRun.archiveDir,
      files: archivedMonthRun.archiveManifest
    }
  }

  const finalRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs
      WHERE year = ? AND month = ? AND archived_at IS NULL AND COALESCE(is_outdated, 0) = 0
      ORDER BY created_at DESC LIMIT 1`,
    [requestedRun.year, requestedRun.month]
  )
  if (!finalRows[0]) throw new Error('本月报表已过期，请重新生成报表后再月结。')
  const finalRun = mapRunRow(finalRows[0])
  if (!finalRun.sourceSocialPath || !finalRun.insuranceImportPath) {
    // 社保每月必办；只有工资阶段结果时不允许月结，避免把半成品锁成最终档案。
    throw new Error(`${finalRun.year}年${finalRun.month}月社保文件未补齐，当前只是工资阶段结果，不能月结。`)
  }
  const closingPeriod = { year: finalRun.year, month: finalRun.month }
  // 普通工资月结不要求“验收比对”或额外按钮。只核对三张工资表没有混月；
  // 在推进月份之前自动把本月三张表结转到历史工资信息表。
  const worksheetPeriodState = await inspectMonthCloseWorksheetPeriods(database, closingPeriod)
  const worksheetPeriodDecision = assertMonthCloseWorksheetState(worksheetPeriodState, closingPeriod)
  await readPayrollDeductionClassifications()
  const { saveAutomaticMonthCloseHistory } = await import('../localSalarySnapshot')
  const automaticHistory = await saveAutomaticMonthCloseHistory(
    closingPeriod,
    worksheetPeriodDecision === 'to'
  )
  const temporaryMonthClose = await readTemporaryMonthCloseReceipt(closingPeriod)
  await assertTemporaryMonthCloseCanReverse(closingPeriod)
  if (worksheetPeriodDecision === 'to' && temporaryMonthClose && !temporaryMonthClose.advanced) {
    throw new Error('正式工资已推进但临时工资缺少同一事务的结转留痕，不能继续月结。')
  }
  const archiveDir = monthlyPayrollArchiveDir(finalRun)
  mkdirSync(developmentCheckedPath(archiveDir), { recursive: true })
  const archiveDate = dateStamp()
  const monthRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs
     WHERE year = ? AND month = ? AND archived_at IS NULL`,
    [finalRun.year, finalRun.month]
  )
  const monthRuns = monthRows.map(mapRunRow)
  const outdatedRuns = monthRuns.filter((run) => run.id !== finalRun.id)
  const operationBatchId = await createOperationBatch(database, {
    kind: 'monthly-payroll.archive-month',
    targetType: 'monthly-payroll',
    targetName: `${finalRun.year}-${String(finalRun.month).padStart(2, '0')}`,
    reason: '工资报账月结归档',
    meta: {
      id: finalRun.id,
      requestedId: id,
      year: finalRun.year,
      month: finalRun.month,
      archiveDir,
      temporaryMonthClose,
      automaticHistory: {
        enabled: automaticHistory.enabled,
        created: automaticHistory.created,
        alreadySealed: automaticHistory.alreadySealed,
        rowCount: automaticHistory.result?.rowCount ?? 0
      }
    }
  })
  await logRecordSnapshots(database, {
    batchId: operationBatchId,
    tableName: 'monthly_payroll_runs',
    action: 'archive',
    rows: monthRows
  })
  await cleanupMonthlyPayrollGeneratedFiles(database, operationBatchId, outdatedRuns)

  const completedArchiveMoves = await readCompletedArchiveMoves(
    database,
    finalRun.year,
    finalRun.month
  )
  const moveSpecs = [
    {
      sourcePath: finalRun.reportSnapshot?.sourceSalaryOriginalPath ?? null,
      label: '原始工资表',
      archiveNameSourcePath: finalRun.sourceSalaryPath ?? undefined
    },
    {
      sourcePath: finalRun.sourceSalaryPath,
      label: finalRun.reportSnapshot?.sourceSalaryOriginalPath ? '写入个税工资表' : '工资表'
    },
    { sourcePath: finalRun.sourceSocialPath, label: '社保' },
    { sourcePath: finalRun.sourceTaxPath, label: '个税' },
    { sourcePath: finalRun.insuranceImportPath, label: '保险导入' },
    { sourcePath: finalRun.salaryImportPath, label: '工资导入' },
    { sourcePath: finalRun.payrollBackpayPath, label: '补发工资' },
    { sourcePath: finalRun.voucherImportPath, label: '凭证' },
    { sourcePath: finalRun.retiredSalaryImportPath, label: '退休房补变动' },
    { sourcePath: finalRun.retiredBackpayPath, label: '退休补发' }
  ]
  const movedPaths: Array<string | null> = []
  for (const spec of moveSpecs) {
    movedPaths.push(
      await moveArchiveFile(
        database,
        operationBatchId,
        spec.sourcePath,
        archiveDir,
        spec.label,
        archiveDate,
        spec.archiveNameSourcePath,
        findCompletedArchiveTarget(completedArchiveMoves, spec.sourcePath, spec.label)
      )
    )
  }
  const [
    archivedOriginalSalaryPath,
    archivedSalaryPath,
    archivedSocialPath,
    archivedTaxPath,
    archivedInsuranceImportPath,
    archivedSalaryImportPath,
    archivedPayrollBackpayPath,
    archivedVoucherImportPath,
    archivedRetiredSalaryImportPath,
    archivedRetiredBackpayPath
  ] = movedPaths
  const archivedFiles = [
    archivedOriginalSalaryPath,
    archivedSalaryPath,
    archivedSocialPath,
    archivedTaxPath,
    archivedInsuranceImportPath,
    archivedSalaryImportPath,
    archivedPayrollBackpayPath,
    archivedVoucherImportPath,
    archivedRetiredSalaryImportPath,
    archivedRetiredBackpayPath
  ].filter((item): item is string => Boolean(item))
  const archivedGeneratedPaths = {
    insuranceImportPath: archivedInsuranceImportPath ?? finalRun.insuranceImportPath,
    salaryImportPath: archivedSalaryImportPath ?? finalRun.salaryImportPath,
    payrollBackpayPath: archivedPayrollBackpayPath ?? finalRun.payrollBackpayPath,
    voucherImportPath: archivedVoucherImportPath ?? finalRun.voucherImportPath,
    retiredSalaryImportPath: archivedRetiredSalaryImportPath ?? finalRun.retiredSalaryImportPath,
    retiredBackpayPath: archivedRetiredBackpayPath ?? finalRun.retiredBackpayPath,
    sourceSalaryOriginalPath: archivedOriginalSalaryPath ?? finalRun.reportSnapshot?.sourceSalaryOriginalPath ?? null
  }

  const archivedAt = new Date().toISOString()
  // 若三张表已经在上一次中途执行中推进到下月，本次只补做文件归档，不能再次清理下月数据。
  let periodAdvance: MonthlyPayrollWorksheetPeriodAdvance
  if (worksheetPeriodDecision === 'to') {
    periodAdvance = {
      from: closingPeriod,
      to: nextPayrollPeriod(closingPeriod),
      worksheetRows: worksheetPeriodState.map((item) => ({
        worksheetName: item.worksheetName,
        rowCount: 0
      }))
    }
  } else {
    await run(database, 'BEGIN TRANSACTION')
    try {
      await clearMonthCloseAdjustmentFields(database, operationBatchId)
      periodAdvance = await advanceMonthCloseWorksheetPeriods(database, operationBatchId, closingPeriod)
      await advanceTemporaryMonthClose(closingPeriod, operationBatchId)
      await run(database, 'COMMIT')
    } catch (error) {
      await run(database, 'ROLLBACK').catch(() => undefined)
      throw error
    }
  }

  const manifestPath = uniqueArchivePath(archiveDir, `清单_${archiveDate}.json`)
  const manifestFiles = [...archivedFiles, manifestPath]
  await writeFile(
    manifestPath,
    JSON.stringify(
      {
        year: finalRun.year,
        month: finalRun.month,
        unitFullName: finalRun.unitFullName,
        archivedAt,
        archiveDir,
        files: manifestFiles,
        periodAdvance,
        automaticHistory,
        totals: {
          activeCount: finalRun.activeCount,
          survivorCount: finalRun.survivorCount,
          retiredHousingCount: finalRun.retiredHousingCount,
          salaryTotal: finalRun.salaryTotal,
          withholdingTotal: finalRun.withholdingTotal,
          taxTotal: finalRun.taxTotal,
          actualPay: finalRun.actualPay,
          activeActualPay: finalRun.activeActualPay,
          survivorActualPay: finalRun.survivorActualPay,
          retiredHousingActualPay: finalRun.retiredHousingActualPay,
          retiredHousing: finalRun.retiredHousing
        }
      },
      null,
      2
    ),
    'utf8'
  )
  archivedFiles.push(manifestPath)

  // 将本次归档状态写入与过期运行路径清理合并在同一事务，避免半提交留下悬空路径。
  await run(database, 'BEGIN TRANSACTION')
  try {
    await run(
      database,
      `UPDATE monthly_payroll_runs
         SET archived_at = ?,
             archive_dir = ?,
             archive_manifest = ?,
             insurance_import_path = ?,
             salary_import_path = ?,
             payroll_backpay_path = ?,
             voucher_import_path = ?,
             retired_salary_import_path = ?,
             retired_backpay_path = ?,
             report_snapshot = ?
       WHERE id = ?`,
      [
        archivedAt,
        archiveDir,
        JSON.stringify(archivedFiles),
        archivedGeneratedPaths.insuranceImportPath,
        archivedGeneratedPaths.salaryImportPath,
        archivedGeneratedPaths.payrollBackpayPath,
        archivedGeneratedPaths.voucherImportPath,
        archivedGeneratedPaths.retiredSalaryImportPath,
        archivedGeneratedPaths.retiredBackpayPath,
        stringifyReportSnapshotWithArchivePaths(finalRun.reportSnapshot, archivedGeneratedPaths),
        finalRun.id
      ]
    )
    await run(
      database,
      `UPDATE monthly_payroll_runs
          SET insurance_import_path = NULL,
              salary_import_path = NULL,
              payroll_backpay_path = NULL,
              voucher_import_path = NULL,
              retired_salary_import_path = NULL,
              retired_backpay_path = NULL
        WHERE year = ? AND month = ? AND archived_at IS NULL AND is_outdated = 1`,
      [finalRun.year, finalRun.month]
    )
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK').catch(() => undefined)
    await unlink(manifestPath).catch(() => undefined)
    throw error
  }

  const updatedRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [finalRun.id]
  )
  return {
    run: mapRunRow(updatedRows[0]),
    archiveDir,
    files: archivedFiles,
    periodAdvance
  }
}

export async function cancelMonthlyPayrollMonthClose(id: number): Promise<MonthlyPayrollRun> {
  return withPayrollImportQueue(() => withExclusiveBusinessOperation('撤销月结', () => cancelMonthlyPayrollMonthCloseExclusive(id)))
}

async function cancelMonthlyPayrollMonthCloseExclusive(id: number): Promise<MonthlyPayrollRun> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  if (!rows[0]) throw new Error('未找到要取消月结的工资报账记录')
  const targetRun = mapRunRow(rows[0])
  if (!targetRun.archivedAt) return cancelIncompleteMonthClose(database, targetRun)
  const archiveBatch = await latestArchiveOperationBatch(database, targetRun.year, targetRun.month)
  const monthRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs
     WHERE year = ? AND month = ? AND archived_at IS NOT NULL`,
    [targetRun.year, targetRun.month]
  )
  await assertMonthCloseCanBeReversed(database, targetRun.year, targetRun.month)
  const monthRunList = monthRows.map(mapRunRow)
  const completedArchiveMoves = await readCompletedArchiveMoves(
    database,
    targetRun.year,
    targetRun.month
  )
  // 先恢复月结时前滚过且未被后续导入修改的期间；随后恢复补发/补扣并重算，避免
  // 重算刷新 md_updated_at 后把所有期间恢复都误判成冲突。
  let operationBatchId = 0
  await run(database, 'BEGIN TRANSACTION')
  try {
    await assertMonthCloseCanBeReversed(database, targetRun.year, targetRun.month)
    operationBatchId = await createOperationBatch(database, {
      kind: 'monthly-payroll.cancel-month-close',
      targetType: 'monthly-payroll',
      targetName: `${targetRun.year}-${String(targetRun.month).padStart(2, '0')}`,
      reason: '取消月结并清理生成文件',
      meta: { id, year: targetRun.year, month: targetRun.month }
    })
    await logRecordSnapshots(database, {
      batchId: operationBatchId,
      tableName: 'monthly_payroll_runs',
      action: 'cancel-archive',
      rows: monthRows
    })
    await restoreMonthCloseWorksheetPeriods(database, operationBatchId, targetRun.year, targetRun.month)
    await restoreMonthCloseAdjustmentFields(database, operationBatchId, targetRun.year, targetRun.month)
    // 提交前只复制源文件，任何失败都保留完整归档，供重试或继续查看。
    await restoreMonthlyPayrollSourceFiles(monthRunList, completedArchiveMoves, true)
    if (archiveBatchManagesAutomaticHistory(archiveBatch)) {
      const { removeAutomaticMonthCloseHistory } = await import('../localSalarySnapshot')
      await removeAutomaticMonthCloseHistory({ year: targetRun.year, month: targetRun.month }, operationBatchId)
    }

    await run(
      database,
      `UPDATE monthly_payroll_runs
         SET archived_at = NULL, archive_dir = NULL, archive_manifest = NULL,
             insurance_import_path = NULL, salary_import_path = NULL,
             payroll_backpay_path = NULL, voucher_import_path = NULL,
             retired_salary_import_path = NULL, retired_backpay_path = NULL
       WHERE year = ? AND month = ?`,
      [targetRun.year, targetRun.month]
    )

    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK').catch(() => undefined)
    throw error
  }

  // 数据库已解除月结后才删除归档。清理失败不把已成功的反月结误报为失败。
  try {
    await cleanupMonthlyPayrollGeneratedFiles(database, operationBatchId, monthRunList)
    await cleanupPartiallyArchivedGeneratedFiles(database, operationBatchId, completedArchiveMoves)
  } catch (error) {
    appendMainLog('warn', 'monthly-payroll.cancel-month-close', '反月结已完成，部分旧归档文件未清理：' + String(error))
  }
  const updatedRows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  return mapRunRow(updatedRows[0])
}

async function cancelIncompleteMonthClose(database: Awaited<ReturnType<typeof getDatabase>>, target: MonthlyPayrollRun): Promise<MonthlyPayrollRun> {
  const { hasAutomaticMonthCloseReceipt, removeAutomaticMonthCloseHistory } = await import('../localSalarySnapshot')
  const period = { year: target.year, month: target.month }
  const assertRecoverable = async () => {
    const archived = await all(database, 'SELECT id FROM monthly_payroll_runs WHERE year=? AND month=? AND archived_at IS NOT NULL', [target.year, target.month])
    if (archived.length) throw new Error('该月已经完成，不能按未完成月结撤销。')
    const decision = assertMonthCloseWorksheetState(await inspectMonthCloseWorksheetPeriods(database, period), period)
    if (decision === 'to') await assertMonthCloseCanBeReversed(database, target.year, target.month)
    await assertTemporaryMonthCloseCanReverse(period)
    if (!await hasAutomaticMonthCloseReceipt(period)) throw new Error('缺少本机未完成月结的可靠留痕，请保留备份交维护核对，不能自动删除历史。')
  }
  await assertRecoverable()
  const monthRows = await all<Record<string, unknown>>(database, 'SELECT * FROM monthly_payroll_runs WHERE year=? AND month=?', [target.year, target.month])
  const moves = await readCompletedArchiveMoves(database, target.year, target.month)
  let batchId = 0
  await run(database, 'BEGIN TRANSACTION')
  try {
    await assertRecoverable()
    batchId = await createOperationBatch(database, { kind: 'monthly-payroll.cancel-incomplete', targetType: 'monthly-payroll',
      targetName: monthlyPayrollOperationTargetName(target.year, target.month), reason: '撤销未完成月结，保留当前工资，重新生成报表' })
    await logRecordSnapshots(database, { batchId, tableName: 'monthly_payroll_runs', action: 'cancel-archive', rows: monthRows })
    // 保留归档原件；复制失败时历史及恢复留痕均保持不变，可重试。
    await restoreMonthlyPayrollSourceFiles(monthRows.map(mapRunRow), moves, true)
    if (assertMonthCloseWorksheetState(await inspectMonthCloseWorksheetPeriods(database, period), period) === 'to') {
      await restoreMonthCloseWorksheetPeriods(database, batchId, target.year, target.month)
      await restoreMonthCloseAdjustmentFields(database, batchId, target.year, target.month)
    }
    await removeAutomaticMonthCloseHistory(period, batchId)
    await run(database, 'UPDATE monthly_payroll_runs SET is_outdated=1 WHERE year=? AND month=?', [target.year, target.month])
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }
  // 事务提交且源文件已复制回原位后，再清理本轮半成品归档文件与空目录，不误删未恢复的源文件。
  await cleanupPartiallyArchivedGeneratedFiles(database, batchId, moves)
  await cleanupPartiallyArchivedRestoredSources(database, batchId, moves, monthlyPayrollArchiveDir(target))
  return { ...target, isOutdated: true, canCancelIncompleteMonthClose: false }
}

export async function deleteMonthlyPayrollRun(id: number): Promise<boolean> {
  return withExclusiveBusinessOperation('删除工资报账记录', async () => {
    const database = await getDatabase()
    const rows = await all<Record<string, unknown>>(
      database,
      `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
      [id]
    )
    if (!rows.length) return false
    const current = rows[0]
    if (current.archived_at) {
      throw new Error('已月结归档的工资报账记录不能删除')
    }
    const nonDeletablePushStatuses = new Set(['queued', 'unknown', 'success', 'needs-repush'])
    const pushStatuses = [
      String(current.insurance_push_status ?? ''),
      String(current.voucher_push_status ?? ''),
      String(current.salary_push_status ?? '')
    ]
    const fileResults = parsePushFileResults(current.push_file_results)
    const hasProtectedFilePush = fileResults.some(
      (item) => item.outcome === 'success' || item.outcome === 'unknown'
    )
    if (
      pushStatuses.some((status) => nonDeletablePushStatuses.has(status)) ||
      hasProtectedFilePush ||
      String(current.salary_review_status ?? '') === 'success'
    ) {
      throw new Error('该工资报账记录已推送、正在推送或处于待人工核实状态，为防止重复记账或重发，不能删除')
    }
    const candidateFiles = [
      current.voucher_import_path,
      current.insurance_import_path,
      current.salary_import_path,
      current.payroll_backpay_path,
      current.retired_salary_import_path,
      current.retired_backpay_path
    ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    await run(database, 'BEGIN TRANSACTION')
    try {
      const batchId = await createOperationBatch(database, {
        kind: 'monthly-payroll.delete-run',
        targetType: 'monthly-payroll-run',
        targetName: String(id),
        reason: '删除工资报账历史记录',
        meta: { id }
      })
      await logRowsBeforeDelete(database, {
        batchId,
        tableName: 'monthly_payroll_runs',
        action: 'delete',
        whereSql: '"id" = ?',
        params: [id]
      })
      const latest = await all<{ report_snapshot: string | null }>(database, 'SELECT report_snapshot FROM monthly_payroll_runs WHERE id=?', [id])
      assertInsuranceResultDeletable(latest[0]?.report_snapshot)
      await run(database, `DELETE FROM monthly_payroll_runs WHERE id = ?`, [id])
      await run(database, 'COMMIT')
    } catch (error) {
      await run(database, 'ROLLBACK')
      throw error
    }
    for (const filePath of candidateFiles) {
      if (!existsSync(filePath)) continue
      try {
        if (await isFileReferencedByOtherRuns(database, filePath, new Set([id]))) continue
        await unlink(developmentCheckedPath(filePath))
      } catch (error) {
        console.warn(`删除报账记录导出文件失败：${filePath}`, error)
      }
    }
    return true
  })
}

export async function updateMonthlyPayrollPushStatus(
  id: number,
  target: MonthlyPayrollPushTarget,
  status: MonthlyPayrollPushStatus
): Promise<MonthlyPayrollRun> {
  const database = await getDatabase()
  const columns: Record<MonthlyPayrollPushTarget, { status: string; pushedAt: string }> = {
    insurance: { status: 'insurance_push_status', pushedAt: 'insurance_pushed_at' },
    voucher: { status: 'voucher_push_status', pushedAt: 'voucher_pushed_at' },
    salary: { status: 'salary_push_status', pushedAt: 'salary_pushed_at' }
  }
  const { status: statusColumn, pushedAt: pushedAtColumn } = columns[target]
  const pushedAt = status === 'success' ? new Date().toISOString() : null
  await run(
    database,
    `UPDATE monthly_payroll_runs
        SET ${statusColumn} = ?,
            ${pushedAtColumn} = CASE WHEN ? IS NULL THEN ${pushedAtColumn} ELSE ? END
      WHERE id = ?`,
    [status, pushedAt, pushedAt, id]
  )
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  if (!rows[0]) throw new Error('未找到工资报账记录')
  return mapRunRow(rows[0])
}

// 工资自动送审完成后回写。分两次报（先工资后社保）时，第二次“全部推送”据此跳过重复送审。
export async function updateMonthlyPayrollReviewStatus(
  id: number,
  status: MonthlyPayrollReviewStatus
): Promise<MonthlyPayrollRun> {
  const database = await getDatabase()
  const reviewedAt = status === 'success' ? new Date().toISOString() : null
  await run(
    database,
    `UPDATE monthly_payroll_runs
        SET salary_review_status = ?,
            salary_reviewed_at = CASE WHEN ? IS NULL THEN salary_reviewed_at ELSE ? END
      WHERE id = ?`,
    [status, reviewedAt, reviewedAt, id]
  )
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  if (!rows[0]) throw new Error('未找到工资报账记录')
  return mapRunRow(rows[0])
}

export async function assertMonthlyPayrollRunPushable(
  id: number
): Promise<MonthlyPayrollPushGuardResult> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  if (!rows[0]) {
    return { ok: false, reason: '未找到工资报账记录' }
  }
  const run = mapRunRow(rows[0])
  if (run.isOutdated) {
    return { ok: false, reason: '这条报账记录已过期，请使用最新生成的记录重新推送' }
  }
  const reconciliation = run.reportSnapshot?.reconciliation ?? null
  if (!reconciliation) {
    return {
      ok: false,
      reason: '这条报账记录没有自动复核结果，请重新生成报表后再推送。',
      reconciliation
    }
  }
  // 白名单：只放行 passed 和 warning，其余状态（failed、not_run 及以后新增的状态）一律拦下。
  // warning 是"提醒"，例如个税文件里有不在在职工资表的临时人员，金额已核对正确，不能因此
  // 挡住工资/保险/凭证推送（对 warning 的处理与生成侧 monthlyPayroll.ts 一致）。
  // 注意：warning 是整体放行的，以后在复核里新增任何 warning 类型都会自动不挡推送，
  // 新增前要确认这是否符合预期；不该放行的问题应记为 error。
  if (reconciliation.status !== 'passed' && reconciliation.status !== 'warning') {
    const firstIssue = reconciliation.issues.find((issue) => issue.severity === 'error') ??
      reconciliation.issues[0]
    return {
      ok: false,
      reason: firstIssue?.message ?? reconciliation.summary,
      reconciliation
    }
  }
  return { ok: true }
}

/**
 * 按需把一条月结记录的四个一体化导入文件落到本机。
 * 主要场景：另一台机器通过统一同步拿到了这条记录（report_snapshot 会同步、路径列不会），
 * 推送一体化前先用这个把文件重出来，推送链路就不用改。
 */
export async function ensureMonthlyPayrollImportFiles(
  id: number
): Promise<MonthlyPayrollImportFileResult> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  const payrollRun = rows[0] ? mapRunRow(rows[0]) : null
  if (!payrollRun) throw new Error('未找到该工资报账记录')
  const before = payrollRun.reportSnapshot
  if (before && !payrollRun.archivedAt) {
    const updated = await refreshInsuranceBackpaySnapshot(id, payrollRun.unitFullName, payrollRun.year, payrollRun.month, before)
    if (JSON.stringify(updated) !== JSON.stringify(before)) payrollRun.payrollBackpayPath = null
    payrollRun.reportSnapshot = updated
  }
  return rebuildMonthlyPayrollImportFiles(payrollRun, payrollRun.reportSnapshot ?? null)
}

export async function getMonthlyPayrollRunById(id: number): Promise<MonthlyPayrollRun | null> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  return rows[0] ? mapRunRow(rows[0]) : null
}

export async function getMonthlyPayrollRunReport(
  id: number
): Promise<MonthlyPayrollReportResult | null> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs WHERE id = ? LIMIT 1`,
    [id]
  )
  const payrollRun = rows[0] ? mapRunRow(rows[0]) : null
  if (!payrollRun) return null
  if (payrollRun.reportSnapshot) {
    return ensureReportSnapshotVoucherPages(payrollRun, payrollRun.reportSnapshot)
  }

  const sheets = (await loadHistoryExportSheets(payrollRun))
  if (sheets.length === 0) return null
  return {
    ok: true,
    message: '该历史记录没有完整报表快照，已从已导出的文件恢复可查看表格',
    insuranceImportPath: payrollRun.insuranceImportPath ?? undefined,
    salaryImportPath: payrollRun.salaryImportPath ?? undefined,
    payrollBackpayPath: payrollRun.payrollBackpayPath ?? undefined,
    voucherImportPath: payrollRun.voucherImportPath ?? undefined,
    retiredSalaryImportPath: payrollRun.retiredSalaryImportPath ?? undefined,
    retiredBackpayPath: payrollRun.retiredBackpayPath ?? undefined,
    sheets
  }
}

export function resolvePayrollPeriod(input?: MonthlyPayrollWorkflowInput): { year: number; month: number } {
  const today = new Date()
  return {
    year: input?.year ?? today.getFullYear(),
    month: input?.month ?? today.getMonth() + 1
  }
}

export async function isMonthlyPayrollMonthArchived(year: number, month: number): Promise<boolean> {
  const database = await getDatabase()
  const rows = await all<{ count: number }>(
    database,
    `SELECT COUNT(*) AS count
       FROM monthly_payroll_runs
      WHERE year = ? AND month = ? AND archived_at IS NOT NULL`,
    [year, month]
  )
  return (rows[0]?.count ?? 0) > 0
}

export async function findSameMonthlyPayrollRun(
  year: number,
  month: number,
  reportFingerprint: string,
  dataSourceMode?: MonthlyPayrollDataSourceMode
): Promise<MonthlyPayrollRun | null> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT * FROM monthly_payroll_runs
     WHERE year = ? AND month = ? AND report_fingerprint = ?
       AND COALESCE(data_source_mode, 'salary-workbook') = ?
       AND COALESCE(is_outdated, 0) = 0
     ORDER BY created_at DESC LIMIT 1`,
    [year, month, reportFingerprint, normalizeMonthlyPayrollDataSourceMode(dataSourceMode)]
  )
  return rows[0] ? mapRunRow(rows[0]) : null
}

export async function findMonthlyPayrollSourceSalaryOriginalPath(
  year: number,
  month: number,
  sourceSalaryPath: string
): Promise<string | null> {
  const database = await getDatabase()
  const rows = await all<Record<string, unknown>>(
    database,
    `SELECT report_snapshot
       FROM monthly_payroll_runs
      WHERE year = ? AND month = ? AND source_salary_path = ?
        AND report_snapshot IS NOT NULL
      ORDER BY id DESC LIMIT 20`,
    [year, month, sourceSalaryPath]
  )
  for (const row of rows) {
    const snapshot = parseReportSnapshot(row.report_snapshot)
    const originalPath = snapshot?.sourceSalaryOriginalPath
    if (originalPath && existsSync(originalPath)) return originalPath
  }
  return null
}

async function loadHistoryExportSheets(run: MonthlyPayrollRun): Promise<MonthlyPayrollReportSheet[]> {
  const sheets: MonthlyPayrollReportSheet[] = []
  if (run.voucherImportPath) sheets.push(...(await readExportWorkbookSheets(run.voucherImportPath, '凭证')))
  if (run.insuranceImportPath) sheets.push(...(await readExportWorkbookSheets(run.insuranceImportPath, '保险导入')))
  if (run.salaryImportPath) sheets.push(...(await readExportWorkbookSheets(run.salaryImportPath, '工资导入')))
  if (run.payrollBackpayPath) sheets.push(...(await readExportWorkbookSheets(run.payrollBackpayPath, '补发工资')))
  if (run.retiredSalaryImportPath) sheets.push(...(await readExportWorkbookSheets(run.retiredSalaryImportPath, '退休房补变动')))
  if (run.retiredBackpayPath) sheets.push(...(await readExportWorkbookSheets(run.retiredBackpayPath, '退休补发')))
  return sheets
}

async function ensureReportSnapshotVoucherPages(
  payrollRun: MonthlyPayrollRun,
  snapshot: MonthlyPayrollReportResult
): Promise<MonthlyPayrollReportResult> {
  const normalizedSnapshot: MonthlyPayrollReportResult = {
    ...snapshot,
    insuranceImportPath: snapshot.insuranceImportPath ?? payrollRun.insuranceImportPath ?? undefined,
    salaryImportPath: snapshot.salaryImportPath ?? payrollRun.salaryImportPath ?? undefined,
    payrollBackpayPath: snapshot.payrollBackpayPath ?? payrollRun.payrollBackpayPath ?? undefined,
    voucherImportPath: snapshot.voucherImportPath ?? payrollRun.voucherImportPath ?? undefined,
    retiredSalaryImportPath: snapshot.retiredSalaryImportPath ?? payrollRun.retiredSalaryImportPath ?? undefined,
    retiredBackpayPath: snapshot.retiredBackpayPath ?? payrollRun.retiredBackpayPath ?? undefined
  }
  if (normalizedSnapshot.voucherPageCounts && hasVoucherPageColumn(normalizedSnapshot.sheets)) {
    return normalizedSnapshot
  }
  const sheets = normalizedSnapshot.sheets.map((sheet) => ({
    ...sheet,
    columns: [...sheet.columns],
    rows: sheet.rows.map((row) => [...row])
  }))
  const voucherPageCounts = await buildSnapshotVoucherPageCounts(payrollRun, sheets)
  applyVoucherPageCounts(sheets, voucherPageCounts)
  const nextSnapshot: MonthlyPayrollReportResult = {
    ...normalizedSnapshot,
    voucherPageCounts,
    sheets
  }
  await saveReportSnapshot(payrollRun.id, nextSnapshot)
  return nextSnapshot
}

function hasVoucherPageColumn(sheets: MonthlyPayrollReportSheet[]): boolean {
  const sheet = sheets.find((item) => item.name === '报销凭证')
  return Boolean(sheet?.columns.includes(VOUCHER_ATTACHMENT_PAGES_COLUMN))
}

async function buildSnapshotVoucherPageCounts(
  payrollRun: MonthlyPayrollRun,
  sheets: MonthlyPayrollReportSheet[]
): Promise<MonthlyPayrollVoucherPageCounts> {
  let salaryWorkbookPages = 0
  let survivorWorkbookPages = 0
  if (payrollRun.sourceSalaryPath || payrollRun.dataSourceMode === 'integrated') {
    try {
      const printSettings = await readMonthlyPayrollPrintSettings()
      const paper = normalizeSalaryPrintPaper(printSettings.salaryPaper)
      const summary = await getCachedSalaryPrintSummary({
        salaryWorkbookPath: payrollRun.sourceSalaryPath ?? '',
        integratedPeriod: payrollRun.dataSourceMode === 'integrated' ? { year: payrollRun.year, month: payrollRun.month } : undefined,
        salaryWorkbookFallbackPaths: archivedSalaryWorkbookPaths(payrollRun),
        taxWorkbookPath: payrollRun.sourceTaxPath ?? undefined,
        taxWorkbookFallbackPaths: archivedTaxWorkbookPaths(payrollRun),
        paper,
        printProfiles: {
          salary: getReportPrintProfile(printSettings, 'salary', paper),
          survivor: getReportPrintProfile(printSettings, 'survivor', paper)
        }
      })
      salaryWorkbookPages = summary.items.filter((item) => ['工资表', '在职工资', '退休工资'].includes(item.label))
        .reduce((sum, item) => sum + item.pages, 0)
      survivorWorkbookPages = summary.items
        .filter((item) => ['遗补', '其他工资'].includes(item.label))
        .reduce((sum, item) => sum + item.pages, 0)
    } catch (error) {
      console.warn('历史报表补写工资表页数失败：', error)
    }
  }
  const retiredHousingPages = await countRetiredHousingPrintPages(sheets)
  return {
    insuranceAttachmentPages: INSURANCE_VOUCHER_ATTACHMENT_PAGES,
    salaryWorkbookPages,
    survivorWorkbookPages,
    retiredHousingPages,
    salaryAttachmentPages: salaryWorkbookPages + survivorWorkbookPages + retiredHousingPages
  }
}

function archivedSalaryWorkbookPaths(payrollRun: MonthlyPayrollRun): string[] {
  return findMonthlyPayrollArchivedSourcePaths(
    payrollRun.archiveManifest,
    payrollRun.sourceSalaryPath,
    ['写入个税工资表', '工资表']
  )
}

function archivedTaxWorkbookPaths(payrollRun: MonthlyPayrollRun): string[] {
  return findMonthlyPayrollArchivedSourcePaths(
    payrollRun.archiveManifest,
    payrollRun.sourceTaxPath,
    ['个税']
  )
}

async function countRetiredHousingPrintPages(sheets: MonthlyPayrollReportSheet[]): Promise<number> {
  const sheet = sheets.find((item) => RETIRED_HOUSING_REPORT_SHEET_NAMES.has(item.name))
  if (!sheet) return 0
  if (sheet.rows.length === 0) return 0
  try {
    const printSettings = await readMonthlyPayrollPrintSettings()
    const paper = normalizeSalaryPrintPaper(printSettings.salaryPaper)
    return await countReportSheetPrintPages(
      {
        name: '退休房补',
        rows: sheet.rows,
        merges: sheet.merges,
        columnWidths: sheet.columnWidths
      },
      paper,
      { 'retired-housing': getReportPrintProfile(printSettings, 'retired-housing', paper) }
    )
  } catch (error) {
    console.warn('历史报表按实际渲染统计退休房补页数失败，退回行数估算：', error)
    if (sheet.rows.length <= 3) return 1
    const dataCount = Math.max(0, sheet.rows.length - 3)
    return Math.max(1, Math.ceil(dataCount / 20))
  }
}

function applyVoucherPageCounts(
  sheets: MonthlyPayrollReportSheet[],
  counts: MonthlyPayrollVoucherPageCounts
): void {
  const sheet = sheets.find((item) => item.name === '报销凭证')
  if (!sheet) return
  let pageColumnIndex = sheet.columns.indexOf(VOUCHER_ATTACHMENT_PAGES_COLUMN)
  if (pageColumnIndex < 0) {
    sheet.columns.push(VOUCHER_ATTACHMENT_PAGES_COLUMN)
    pageColumnIndex = sheet.columns.length - 1
  }
  for (const row of sheet.rows) {
    row[pageColumnIndex] = isSalaryVoucherRow(row)
      ? counts.salaryAttachmentPages
      : counts.insuranceAttachmentPages
  }
}

function isSalaryVoucherRow(row: Array<string | number>): boolean {
  return String(row[0] ?? '').includes('工资')
}

async function saveReportSnapshot(id: number, snapshot: MonthlyPayrollReportResult): Promise<void> {
  const database = await getDatabase()
  const current = await all<{ report_snapshot: string }>(database, 'SELECT report_snapshot FROM monthly_payroll_runs WHERE id=?', [id])
  await run(database, `UPDATE monthly_payroll_runs SET report_snapshot = ? WHERE id = ?`, [
    preserveInsuranceResults(current[0]?.report_snapshot, snapshot),
    id
  ])
}

async function readExportWorkbookSheets(filePath: string, fallbackName: string): Promise<MonthlyPayrollReportSheet[]> {
  if (!existsSync(filePath)) return []
  try {
    const workbook = (await readExternalWorkbook(filePath, { cellDates: false }))
    return workbook.SheetNames.flatMap((name, index) => {
      const worksheet = workbook.Sheets[name]
      if (!worksheet) return []
      const rows = XLSX.utils.sheet_to_json<Array<string | number>>(worksheet, {
        header: 1,
        defval: '',
        raw: false
      })
      if (rows.length === 0) return []
      const columns = rows[0].map((cell, columnIndex) => text(cell) || columnLabel(columnIndex))
      return [{
        name: index === 0 ? fallbackName : name,
        columns,
        rows: rows.slice(1).map((row) => row.map((cell) => {
          const value = text(cell)
          const numberText = value.replace(/,/g, '')
          return /^-?\d+(\.\d+)?$/.test(numberText) ? Number(numberText) : value
        }))
      }]
    })
  } catch {
    return []
  }
}

function mapRunRow(row: Record<string, unknown>): MonthlyPayrollRun {
  const reportSnapshot = parseReportSnapshot(row.report_snapshot)
  return {
    id: Number(row.id),
    year: Number(row.year),
    month: Number(row.month),
    unitFullName: String(row.unit_full_name ?? ''),
    activeCount: Number(row.active_count ?? 0),
    survivorCount: Number(row.survivor_count ?? 0),
    retiredHousingCount: Number(row.retired_housing_count ?? 0),
    salaryTotal: Number(row.salary_total ?? 0),
    withholdingTotal: Number(row.withholding_total ?? 0),
    taxTotal: Number(row.tax_total ?? 0),
    actualPay: Number(row.actual_pay ?? 0),
    activeActualPay:
      row.active_actual_pay !== null && row.active_actual_pay !== undefined
        ? Number(row.active_actual_pay)
        : Math.max(
            0,
            Number(row.actual_pay ?? 0) -
              Number(row.survivor_actual_pay ?? 0) -
              Number(row.retired_housing_actual_pay ?? row.retired_housing ?? 0)
          ),
    survivorActualPay: Number(row.survivor_actual_pay ?? 0),
    retiredHousingActualPay: Number(row.retired_housing_actual_pay ?? 0) || Number(row.retired_housing ?? 0),
    retiredHousing: Number(row.retired_housing ?? 0),
    sourceSalaryPath: (row.source_salary_path as string) ?? null,
    sourceSocialPath: (row.source_social_path as string) ?? null,
    sourceTaxPath: (row.source_tax_path as string) ?? null,
    insuranceImportPath: (row.insurance_import_path as string) ?? null,
    voucherImportPath: (row.voucher_import_path as string) ?? null,
    salaryImportPath: (row.salary_import_path as string) ?? null,
    payrollBackpayPath: (row.payroll_backpay_path as string) ?? null,
    retiredSalaryImportPath: (row.retired_salary_import_path as string) ?? null,
    retiredBackpayPath: (row.retired_backpay_path as string) ?? null,
    pushFileResults: parsePushFileResults(row.push_file_results),
    reportFingerprint: (row.report_fingerprint as string) ?? null,
    taxField: row.tax_field ? normalizeMonthlyPayrollTaxField(row.tax_field) : null,
    dataSourceMode: normalizeMonthlyPayrollDataSourceMode(row.data_source_mode ?? reportSnapshot?.dataSourceMode),
    archivedAt: (row.archived_at as string) ?? null,
    archiveDir: (row.archive_dir as string) ?? null,
    archiveManifest: parseArchiveManifest(row.archive_manifest),
    reportSnapshot,
    isOutdated: Boolean(Number(row.is_outdated ?? 0)),
    outdatedAt: (row.outdated_at as string) ?? null,
    outdatedReason: (row.outdated_reason as string) ?? null,
    insurancePushStatus: normalizeMonthlyPayrollPushStatus(row.insurance_push_status),
    voucherPushStatus: normalizeMonthlyPayrollPushStatus(row.voucher_push_status),
    salaryPushStatus: normalizeMonthlyPayrollPushStatus(row.salary_push_status),
    insurancePushedAt: (row.insurance_pushed_at as string) ?? null,
    voucherPushedAt: (row.voucher_pushed_at as string) ?? null,
    salaryPushedAt: (row.salary_pushed_at as string) ?? null,
    salaryReviewStatus: normalizeMonthlyPayrollReviewStatus(row.salary_review_status),
    salaryReviewedAt: (row.salary_reviewed_at as string) ?? null,
    quotaMatchLocalSummary: parseQuotaMatchLocalSummary(row.quota_match_local_summary),
    createdAt: String(row.created_at ?? '')
  }
}

function parseQuotaMatchLocalSummary(value: unknown): SalaryQuotaMatchLocalSummary | null {
  if (!value || typeof value !== 'string') return null
  try {
    return JSON.parse(value) as SalaryQuotaMatchLocalSummary
  } catch {
    return null
  }
}

function normalizeMonthlyPayrollReviewStatus(value: unknown): MonthlyPayrollReviewStatus {
  return value === 'success' || value === 'failed' ? value : 'not-reviewed'
}

function normalizeMonthlyPayrollPushStatus(value: unknown): MonthlyPayrollPushStatus {
  return value === 'queued' ||
    value === 'success' ||
    value === 'failed' ||
    value === 'unknown' ||
    value === 'needs-repush'
    ? value
    : 'not-pushed'
}

const PUSH_FILE_KINDS = new Set(['salary', 'retired-salary', 'backpay', 'retired-backpay'])
const PUSH_FILE_OUTCOMES = new Set(['success', 'failed', 'unknown'])

function parsePushFileResults(value: unknown): MonthlyPayrollPushFileResult[] {
  if (!value || typeof value !== 'string') return []
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const source = item as Record<string, unknown>
      if (!PUSH_FILE_KINDS.has(String(source.kind)) || !PUSH_FILE_OUTCOMES.has(String(source.outcome))) return []
      return [
        {
          kind: source.kind as MonthlyPayrollPushFileResult['kind'],
          fileName: String(source.fileName ?? ''),
          salaryType: source.salaryType ? String(source.salaryType) : undefined,
          outcome: source.outcome as MonthlyPayrollPushFileResult['outcome'],
          message: source.message ? String(source.message) : undefined,
          rowKeys: Array.isArray(source.rowKeys) ? source.rowKeys.map(String) : undefined,
          at: String(source.at ?? '')
        }
      ]
    })
  } catch {
    return []
  }
}

/**
 * 追加一条逐文件推送结果。只追加不改写：同一个文件先 unknown 后人工处理，
 * 两条都留着，判断时以"本期有没有成功或不明的记录"为准。
 */
export async function recordMonthlyPayrollPushFileResult(
  runId: number,
  result: MonthlyPayrollPushFileResult
): Promise<void> {
  if (!PUSH_FILE_KINDS.has(result.kind) || !PUSH_FILE_OUTCOMES.has(result.outcome)) {
    throw new Error('推送结果格式不正确')
  }
  const database = await getDatabase()
  const rows = await all<{ year: number; month: number; push_file_results: string | null }>(
    database,
    'SELECT year, month, push_file_results FROM monthly_payroll_runs WHERE id = ? LIMIT 1',
    [runId]
  )
  if (!rows[0]) throw new Error('未找到工资报账记录，推送结果未保存')
  const next = [...parsePushFileResults(rows[0].push_file_results), { ...result, at: result.at || new Date().toISOString() }]
  await run(database, 'BEGIN IMMEDIATE')
  try {
    await run(database, 'UPDATE monthly_payroll_runs SET push_file_results = ? WHERE id = ?', [JSON.stringify(next), runId])
    if (
      (result.kind === 'backpay' || result.kind === 'retired-backpay') &&
      (result.outcome === 'success' || result.outcome === 'unknown')
    ) {
      for (const rowKey of new Set((result.rowKeys ?? []).map((value) => String(value).trim()).filter(Boolean))) {
        await run(
          database,
          `INSERT INTO monthly_payroll_backpay_push_ledger
             (year, month, kind, row_key, outcome, file_name, message, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [rows[0].year, rows[0].month, result.kind, rowKey, result.outcome, result.fileName, result.message ?? null, result.at || new Date().toISOString()]
        )
      }
    }
    await run(database, 'COMMIT')
  } catch (error) {
    await run(database, 'ROLLBACK')
    throw error
  }
}

/**
 * 同一业务月所有记录（含已过期、已月结、反月结后重新生成的）的逐文件推送结果。
 * 补发防重复要跨记录判断：重新生成报表会新增记录、换文件名，但一体化里已经累加过的补发还在。
 */
export async function listPeriodPushFileResults(
  year: number,
  month: number
): Promise<Array<MonthlyPayrollPushFileResult & { runId: number }>> {
  const database = await getDatabase()
  const rows = await all<{ id: number; push_file_results: string | null }>(
    database,
    'SELECT id, push_file_results FROM monthly_payroll_runs WHERE year = ? AND month = ? ORDER BY id',
    [year, month]
  )
  const runResults = rows.flatMap((row) => parsePushFileResults(row.push_file_results).map((item) => ({ ...item, runId: Number(row.id) })))
  const ledgerRows = await all<{
    kind: 'backpay' | 'retired-backpay'
    row_key: string
    outcome: 'success' | 'unknown'
    file_name: string | null
    message: string | null
    created_at: string
  }>(
    database,
    `SELECT kind, row_key, outcome, file_name, message, created_at
       FROM monthly_payroll_backpay_push_ledger
      WHERE year = ? AND month = ?`,
    [year, month]
  )
  const ledgerResults = ledgerRows.map((row) => ({
    kind: row.kind,
    fileName: row.file_name || '永久补发防重复账本',
    outcome: row.outcome,
    message: row.message || undefined,
    rowKeys: [row.row_key],
    at: row.created_at,
    runId: 0
  }))
  return [...runResults, ...ledgerResults]
}

function parseArchiveManifest(value: unknown): string[] {
  if (!value || typeof value !== 'string') return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function parseReportSnapshot(value: unknown): MonthlyPayrollReportResult | null {
  if (!value || typeof value !== 'string') return null
  try {
    return JSON.parse(value) as MonthlyPayrollReportResult
  } catch {
    return null
  }
}

function monthlyPayrollArchiveDir(run: MonthlyPayrollRun): string {
  return getSalaryPeriodOutputPath(run.year, run.month)
}

export interface CompletedArchiveMove {
  sourcePath: string
  targetPath: string
  label: string
}

async function readCompletedArchiveMoves(
  database: Awaited<ReturnType<typeof getDatabase>>,
  year: number,
  month: number
): Promise<CompletedArchiveMove[]> {
  const targetName = `${year}-${String(month).padStart(2, '0')}`
  const rows = await all<{
    sourcePath: string
    targetPath: string
    label: string | null
  }>(
    database,
    `SELECT file_log.file_path AS sourcePath,
            file_log.target_path AS targetPath,
            file_log.file_label AS label
       FROM file_operation_logs file_log
       JOIN operation_batches batch_log ON batch_log.id = file_log.batch_id
      WHERE batch_log.kind = 'monthly-payroll.archive-month'
        AND batch_log.target_name = ?
        AND batch_log.id > COALESCE((SELECT MAX(id) FROM operation_batches WHERE kind IN ('monthly-payroll.cancel-month-close', 'monthly-payroll.cancel-incomplete') AND target_name=batch_log.target_name),0)
        AND file_log.action = 'move-to-archive'
        AND file_log.target_path IS NOT NULL
      ORDER BY file_log.id DESC`,
    [targetName]
  )
  const seen = new Set<string>()
  const result: CompletedArchiveMove[] = []
  for (const row of rows) {
    const key = `${row.sourcePath}\u0000${row.label ?? ''}`
    if (!row.sourcePath || !row.targetPath || seen.has(key)) continue
    seen.add(key)
    result.push({ sourcePath: row.sourcePath, targetPath: row.targetPath, label: row.label ?? '' })
  }
  return result
}

export function findCompletedArchiveTarget(
  moves: CompletedArchiveMove[],
  sourcePath: string | null,
  label: string
): string | null {
  if (!sourcePath) return null
  return moves.find((move) => move.sourcePath === sourcePath && move.label === label)?.targetPath ?? null
}

export async function copyArchiveFileAndRemoveSource(
  sourcePath: string,
  targetPath: string,
  fileOps: { copyFile: typeof copyFile; unlink: typeof unlink } = { copyFile, unlink }
): Promise<void> {
  await fileOps.copyFile(developmentCheckedPath(sourcePath), developmentCheckedPath(targetPath))
  try {
    await fileOps.unlink(developmentCheckedPath(sourcePath))
  } catch (error) {
    // 复制只是 rename 失败后的降级方案；源文件没删成时，目标件不能成为无日志孤儿。
    try {
      await fileOps.unlink(developmentCheckedPath(targetPath))
    } catch {
      // 保留原始删除源文件错误，它更能说明月结为何没有完成。
    }
    throw error
  }
}

export async function moveArchiveFile(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  sourcePath: string | null,
  targetDir: string,
  label: string,
  archiveDate: string,
  archiveNameSourcePath?: string,
  completedTargetPath?: string | null
): Promise<string | null> {
  if (!sourcePath) return null
  assertDevelopmentFilePath(sourcePath)
  assertDevelopmentFilePath(targetDir)
  if (completedTargetPath) assertDevelopmentFilePath(completedTargetPath)
  if (!existsSync(sourcePath)) {
    return completedTargetPath && existsSync(completedTargetPath) ? completedTargetPath : null
  }
  mkdirSync(developmentCheckedPath(targetDir), { recursive: true })
  const targetPath = uniqueArchivePath(
    targetDir,
    buildMonthlyPayrollArchiveFileName(
      label,
      archiveDate,
      basename(archiveNameSourcePath ?? sourcePath)
    )
  )
  try {
    await rename(developmentCheckedPath(sourcePath), developmentCheckedPath(targetPath))
  } catch {
    await copyArchiveFileAndRemoveSource(sourcePath, targetPath)
  }
  try {
    await logFileOperation(database, {
      batchId,
      action: 'move-to-archive',
      filePath: sourcePath,
      targetPath,
      snapshotPath: targetPath,
      fileLabel: label
    })
  } catch (error) {
    // 记录没有写成就不允许留下“无记录的已搬文件”，尽力退回原位后再报错。
    try {
      mkdirSync(developmentCheckedPath(dirname(sourcePath)), { recursive: true })
      await rename(developmentCheckedPath(targetPath), developmentCheckedPath(sourcePath))
    } catch {
      await copyFile(developmentCheckedPath(targetPath), developmentCheckedPath(sourcePath))
      await unlink(developmentCheckedPath(targetPath))
    }
    throw error
  }
  return targetPath
}

function stringifyReportSnapshotWithArchivePaths(
  snapshot: MonthlyPayrollReportResult | null | undefined,
  paths: {
    insuranceImportPath: string | null
    salaryImportPath: string | null
    payrollBackpayPath: string | null
    voucherImportPath: string | null
    retiredSalaryImportPath: string | null
    retiredBackpayPath: string | null
    sourceSalaryOriginalPath: string | null
  }
): string | null {
  if (!snapshot) return null
  return JSON.stringify({
    ...snapshot,
    insuranceImportPath: paths.insuranceImportPath ?? snapshot.insuranceImportPath,
    salaryImportPath: paths.salaryImportPath ?? snapshot.salaryImportPath,
    payrollBackpayPath: paths.payrollBackpayPath ?? snapshot.payrollBackpayPath,
    voucherImportPath: paths.voucherImportPath ?? snapshot.voucherImportPath,
    retiredSalaryImportPath: paths.retiredSalaryImportPath ?? snapshot.retiredSalaryImportPath,
    retiredBackpayPath: paths.retiredBackpayPath ?? snapshot.retiredBackpayPath,
    sourceSalaryOriginalPath: paths.sourceSalaryOriginalPath ?? snapshot.sourceSalaryOriginalPath
  })
}

async function cleanupMonthlyPayrollGeneratedFiles(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  runs: MonthlyPayrollRun[]
): Promise<void> {
  const removedDirs = new Set<string>()
  const removedFiles = new Set<string>()
  const runIds = new Set(runs.map((run) => run.id))
  for (const run of runs) {
    // 重新生成或取消月结时，旧导入/凭证文件不再作为最终结果保留。
    for (const filePath of [
      run.insuranceImportPath,
      run.salaryImportPath,
      run.payrollBackpayPath,
      run.voucherImportPath,
      run.retiredSalaryImportPath,
      run.retiredBackpayPath
    ]) {
      if (!filePath) continue
      if (removedFiles.has(filePath)) continue
      removedFiles.add(filePath)
      if (existsSync(filePath)) {
        try {
          if (await isFileReferencedByOtherRuns(database, filePath, runIds)) {
            await logFileOperation(database, {
              batchId,
              action: 'skip-delete-generated',
              filePath,
              fileLabel: '生成文件',
              error: '文件仍被其他工资报账记录引用'
            })
            continue
          }
          await logFileOperation(database, {
            batchId,
            action: 'delete-generated',
            filePath,
            fileLabel: '生成文件'
          })
          await unlink(developmentCheckedPath(filePath))
        } catch (error) {
          console.warn(`删除生成文件失败：${filePath}`, error)
          await logFileOperation(database, {
            batchId,
            action: 'delete-generated-failed',
            filePath,
            fileLabel: '生成文件',
            error
          })
        }
      }
    }
    for (const archivedPath of run.archiveManifest) {
      if (!archivedPath || !existsSync(archivedPath)) continue
      try {
        await logFileOperation(database, {
          batchId,
          action: 'delete-archive-copy',
          filePath: archivedPath,
          fileLabel: '归档副本'
        })
        await unlink(developmentCheckedPath(archivedPath))
      } catch (error) {
        console.warn(`删除归档副本失败：${archivedPath}`, error)
        await logFileOperation(database, {
          batchId,
          action: 'delete-archive-copy-failed',
          filePath: archivedPath,
          fileLabel: '归档副本',
          error
        })
      }
    }
    if (run.archiveDir && existsSync(run.archiveDir) && !removedDirs.has(run.archiveDir)) {
      removedDirs.add(run.archiveDir)
      try {
        const remaining = await readdir(run.archiveDir)
        if (remaining.length === 0) {
          await rmdir(developmentCheckedPath(run.archiveDir))
        }
      } catch (error) {
        console.warn(`清理归档目录失败：${run.archiveDir}`, error)
      }
    }
  }
}

async function advanceMonthCloseWorksheetPeriods(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  from: { year: number; month: number }
): Promise<MonthlyPayrollWorksheetPeriodAdvance> {
  const to = nextPayrollPeriod(from)
  const worksheetRows: MonthlyPayrollWorksheetPeriodAdvance['worksheetRows'] = []
  const updatedAt = new Date().toISOString()
  const snapshots: Array<{ worksheetName: (typeof monthCloseAdjustmentWorksheetNames)[number]; tableName: string; rows: Record<string, unknown>[] }> = []

  await run(database, 'SAVEPOINT advance_periods')
  try {
    for (const worksheetName of monthCloseAdjustmentWorksheetNames) {
      const target = resolveMonthClosePeriodTarget(worksheetName)
      if (!target) {
        worksheetRows.push({ worksheetName, rowCount: 0 })
        continue
      }

      const rows = await all<Record<string, unknown>>(database, `SELECT * FROM ${target.tableName}`)
      const rowsToAdvance = rows.filter((row) => {
        const period = toPayrollPeriod(row[target.yearColumn], row[target.monthColumn])
        return period?.year === from.year && period.month === from.month
      })

      if (rowsToAdvance.length > 0) {
        snapshots.push({ worksheetName, tableName: target.tableName, rows: rowsToAdvance })
        for (const row of rowsToAdvance) {
          const rowId = Number(row.id)
          if (!Number.isFinite(rowId)) continue
          await run(
            database,
            `UPDATE ${target.tableName}
                SET ${quoteIdentifier(target.yearColumn)} = ?,
                    ${quoteIdentifier(target.monthColumn)} = ?,
                    "md_updated_at" = ?
              WHERE "id" = ?`,
            [String(to.year), String(to.month), updatedAt, rowId]
          )
        }
      }
      worksheetRows.push({ worksheetName, rowCount: rowsToAdvance.length })
    }
    // 补扣已清零，必须先进入下月，避免重算仍套用源月的保险补缴分类。
    await recomputeMonthlyPayrollWorksheetsAfterAdjustmentChange()
    // 反月结比较的是下月最终金额，推进留痕必须包含重算后的值。
    for (const snapshot of snapshots) {
      const currentRows = await all<Record<string, unknown>>(database, `SELECT * FROM ${snapshot.tableName}`)
      const currentById = new Map(currentRows.map(row => [Number(row.id), row]))
      for (const before of snapshot.rows) {
        const after = currentById.get(Number(before.id))
        if (!after) throw new Error('月结重算后工资记录缺失，已停止推进')
        await logRecordSnapshots(database, {
          batchId, tableName: snapshot.worksheetName, worksheetName: snapshot.worksheetName,
          action: 'period-advance', rows: [before], afterValues: after
        })
      }
    }
    await run(database, 'RELEASE SAVEPOINT advance_periods')
  } catch (error) {
    await run(database, 'ROLLBACK TO SAVEPOINT advance_periods').catch(() => undefined)
    await run(database, 'RELEASE SAVEPOINT advance_periods').catch(() => undefined)
    throw error
  }

  return { from, to, worksheetRows }
}

type InspectedMonthCloseWorksheetPeriod = Omit<MonthCloseWorksheetPeriodState, 'worksheetName'> & {
  worksheetName: (typeof monthCloseAdjustmentWorksheetNames)[number]
  periodSummary: string
}

async function inspectMonthCloseWorksheetPeriods(
  database: Awaited<ReturnType<typeof getDatabase>>,
  from: { year: number; month: number }
): Promise<InspectedMonthCloseWorksheetPeriod[]> {
  const to = nextPayrollPeriod(from)
  const inspected: InspectedMonthCloseWorksheetPeriod[] = []

  for (const worksheetName of monthCloseAdjustmentWorksheetNames) {
    const target = resolveMonthClosePeriodTarget(worksheetName)
    if (!target) {
      throw new Error(`${worksheetName} 缺少业务年度或月份，不能执行本地主本月结。`)
    }
    const rows = await all<Record<string, unknown>>(database, `SELECT * FROM ${target.tableName}`)
    let fromRows = 0
    let toRows = 0
    const periodCounts = new Map<string, number>()
    for (const row of rows) {
      const period = toPayrollPeriod(row[target.yearColumn], row[target.monthColumn])
      if (period?.year === from.year && period.month === from.month) fromRows += 1
      if (period?.year === to.year && period.month === to.month) toRows += 1
      const label = period ? `${period.year}年${period.month}月` : '月份为空或无效'
      periodCounts.set(label, (periodCounts.get(label) ?? 0) + 1)
    }
    inspected.push({
      worksheetName,
      totalRows: rows.length,
      fromRows,
      toRows,
      periodSummary:
        rows.length === 0
          ? '无数据'
          : Array.from(periodCounts.entries())
              .map(([label, count]) => `${label}${count}行`)
              .join('、')
    })
  }
  return inspected
}

function assertMonthCloseWorksheetState(
  state: InspectedMonthCloseWorksheetPeriod[],
  from: { year: number; month: number }
): ReturnType<typeof decideMonthCloseWorksheetState> {
  const decision = decideMonthCloseWorksheetState(state)
  if (decision !== 'mixed') return decision
  const detail = state.map((item) => `${item.worksheetName}：${item.periodSummary}`).join('；')
  throw new Error(
    `三张工资表的月份与本次月结不一致，不能继续。当前为：${detail}；` +
      `本次应处理 ${from.year}年${from.month}月。请先把三张表统一到本月后再月结。`
  )
}

/** 所有记录都可恢复后才允许清理文件；不能跳过冲突行后删除整月历史。 */
async function assertMonthCloseCanBeReversed(
  database: Awaited<ReturnType<typeof getDatabase>>, year: number, month: number
): Promise<void> {
  await assertTemporaryMonthCloseCanReverse({ year, month })
  const batch = await latestArchiveOperationBatch(database, year, month)
  if (!batch) throw new Error('缺少月结操作记录，不能安全反月结。')
  const logs = await all<{ worksheetName: string; beforeValues: string; afterValues: string }>(database,
    "SELECT worksheet_name AS worksheetName, before_values AS beforeValues, after_values AS afterValues FROM record_change_logs WHERE batch_id = ? AND action = 'period-advance'", [batch.id])
  if (!logs.length) throw new Error('缺少工资月份推进快照，不能安全反月结。')
  for (const name of monthCloseAdjustmentWorksheetNames) {
    const target = resolveMonthClosePeriodTarget(name)
    if (!target) throw new Error(name + '结构不完整，不能安全反月结。')
    const currentRows = await all<Record<string, unknown>>(database, 'SELECT * FROM ' + target.tableName)
    const saved = logs.filter(log => log.worksheetName === name)
    if (currentRows.length !== saved.length) throw new Error(name + '在月结后新增或删除了人员，不能反月结。')
    for (const log of saved) {
      const before = parseJsonObject(log.beforeValues)
      const after = parseJsonObject(log.afterValues)
      const expected = { ...before, ...after }
      const current = currentRows.find(row => Number(row.id) === Number(before.id))
      const fields = Object.keys(expected).filter(key => !key.startsWith('md_') && key !== 'sync_uid' && key !== target.yearColumn && key !== target.monthColumn)
      const expectedPeriod = toPayrollPeriod(after[target.yearColumn], after[target.monthColumn])
      const currentPeriod = current && toPayrollPeriod(current[target.yearColumn], current[target.monthColumn])
      if (!current || !expectedPeriod || currentPeriod?.year !== expectedPeriod.year || currentPeriod?.month !== expectedPeriod.month || !fields.length || fields.some(key => String(current[key] ?? '') !== String(expected[key] ?? ''))) {
        throw new Error(name + '在月结后已被修改，不能反月结。请保留已封存历史，在当前月份处理调整。')
      }
    }
  }
}

async function restoreMonthCloseWorksheetPeriods(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  year: number,
  month: number
): Promise<void> {
  const archiveBatch = await latestArchiveOperationBatch(database, year, month, batchId)
  if (!archiveBatch) return

  const logs = await all<{
    worksheetName: string | null
    recordId: number | null
    beforeValues: string | null
    afterValues: string | null
  }>(
    database,
    `SELECT l.worksheet_name AS worksheetName,
            l.record_id AS recordId,
            l.before_values AS beforeValues,
            l.after_values AS afterValues
       FROM record_change_logs l
      WHERE l.batch_id = ? AND l.action = 'period-advance'
      ORDER BY l.table_name ASC, l.id ASC`,
    [archiveBatch.id]
  )
  if (logs.length === 0) return

  const restoredAt = new Date().toISOString()

  await run(database, 'SAVEPOINT reverse_periods')
  try {
    for (const worksheetName of monthCloseAdjustmentWorksheetNames) {
      const target = resolveMonthClosePeriodTarget(worksheetName)
      if (!target) continue
      const worksheetLogs = logs.filter((log) => log.worksheetName === worksheetName)

      for (const log of worksheetLogs) {
        const beforeValues = parseJsonObject(log.beforeValues)
        const afterValues = parseJsonObject(log.afterValues)
        const rowId = Number(beforeValues.id ?? log.recordId)
        const beforePeriod = toPayrollPeriod(
          beforeValues[target.yearColumn],
          beforeValues[target.monthColumn]
        )
        const expectedPeriod = toPayrollPeriod(
          afterValues[target.yearColumn],
          afterValues[target.monthColumn]
        )
        if (!Number.isFinite(rowId) || !beforePeriod || !expectedPeriod) {
          throw new Error('月结恢复记录不完整或工资数据已变化，反月结已取消')
        }

        const currentRows = await all<Record<string, unknown>>(
          database,
          `SELECT * FROM ${target.tableName} WHERE "id" = ? LIMIT 1`,
          [rowId]
        )
        const current = currentRows[0]
        const currentPeriod = current
          ? toPayrollPeriod(current[target.yearColumn], current[target.monthColumn])
          : undefined
        const unchangedSinceAdvance = Boolean(
          current &&
          currentPeriod?.year === expectedPeriod.year &&
          currentPeriod.month === expectedPeriod.month
        )
        if (!unchangedSinceAdvance) {
          throw new Error('工资期间在恢复过程中发生变化，反月结已取消')
        }

        await logRecordSnapshots(database, {
          batchId,
          tableName: worksheetName,
          worksheetName,
          action: 'period-restore',
          rows: [current],
          afterValues: {
            [target.yearColumn]: beforeValues[target.yearColumn],
            [target.monthColumn]: beforeValues[target.monthColumn],
            md_updated_at: restoredAt
          }
        })
        await run(
          database,
          `UPDATE ${target.tableName}
              SET ${quoteIdentifier(target.yearColumn)} = ?,
                  ${quoteIdentifier(target.monthColumn)} = ?,
                  "md_updated_at" = ?
            WHERE "id" = ?`,
          [beforeValues[target.yearColumn], beforeValues[target.monthColumn], restoredAt, rowId]
        )
      }
    }
    await run(database, 'RELEASE SAVEPOINT reverse_periods')
  } catch (error) {
    await run(database, 'ROLLBACK TO SAVEPOINT reverse_periods').catch(() => undefined)
    await run(database, 'RELEASE SAVEPOINT reverse_periods').catch(() => undefined)
    throw error
  }

}

async function clearMonthCloseAdjustmentFields(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number
): Promise<void> {
  const updatedAt = new Date().toISOString()

  for (const worksheetName of monthCloseAdjustmentWorksheetNames) {
    const target = resolveMonthCloseAdjustmentTarget(worksheetName)
    if (!target) continue

    const whereSql = target.columns
      .map((column) => `CAST(COALESCE(${quoteIdentifier(column.columnName)}, 0) AS REAL) <> 0`)
      .join(' OR ')
    const rows = await all<Record<string, unknown>>(
      database,
      `SELECT * FROM ${target.tableName} WHERE ${whereSql}`
    )
    if (rows.length === 0) continue

    await logRecordSnapshots(database, {
      batchId,
      tableName: worksheetName,
      worksheetName,
      action: 'update',
      rows,
      afterValues: Object.fromEntries(target.columns.map((column) => [column.columnName, 0]))
    })

    const assignments = [
      ...target.columns.map((column) => `${quoteIdentifier(column.columnName)} = 0`),
      '"md_updated_at" = ?'
    ].join(', ')
    for (const row of rows) {
      const rowId = Number(row.id)
      if (!Number.isFinite(rowId)) continue
      await run(
        database,
        `UPDATE ${target.tableName}
            SET ${assignments}
          WHERE "id" = ?`,
        [updatedAt, rowId]
      )
    }
  }
}

async function restoreMonthCloseAdjustmentFields(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  year: number,
  month: number
): Promise<void> {
  const archiveBatch = await latestArchiveOperationBatch(database, year, month, batchId)
  if (!archiveBatch) return

  const logs = await all<{
    worksheetName: string | null
    recordId: number | null
    beforeValues: string | null
  }>(
    database,
    `SELECT l.worksheet_name AS worksheetName,
            l.record_id AS recordId,
            l.before_values AS beforeValues
       FROM record_change_logs l
      WHERE l.batch_id = ?
        AND l.action = 'update'
        AND l.worksheet_name IN (${monthCloseAdjustmentWorksheetNames.map(() => '?').join(', ')})
      ORDER BY l.table_name ASC, l.id ASC`,
    [archiveBatch.id, ...monthCloseAdjustmentWorksheetNames]
  )
  if (logs.length === 0) return

  let touched = false
  const updatedAt = new Date().toISOString()
  for (const worksheetName of monthCloseAdjustmentWorksheetNames) {
    const target = resolveMonthCloseAdjustmentTarget(worksheetName)
    if (!target) continue

    const worksheetLogs = logs.filter((log) => log.worksheetName === worksheetName)
    if (worksheetLogs.length === 0) continue
    const currentRows: Record<string, unknown>[] = []

    for (const log of worksheetLogs) {
      const beforeValues = parseJsonObject(log.beforeValues)
      const rowId = Number(beforeValues.id ?? log.recordId)
      if (!Number.isFinite(rowId)) continue

      const current = await all<Record<string, unknown>>(
        database,
        `SELECT * FROM ${target.tableName} WHERE "id" = ? LIMIT 1`,
        [rowId]
      )
      if (!current[0]) continue
      currentRows.push(current[0])

      const restoreColumns = target.columns.filter((column) =>
        Object.prototype.hasOwnProperty.call(beforeValues, column.columnName)
      )
      if (restoreColumns.length === 0) continue

      const assignments = [
        ...restoreColumns.map((column) => `${quoteIdentifier(column.columnName)} = ?`),
        '"md_updated_at" = ?'
      ].join(', ')
      await run(
        database,
        `UPDATE ${target.tableName}
            SET ${assignments}
          WHERE "id" = ?`,
        [
          ...restoreColumns.map((column) => beforeValues[column.columnName]),
          updatedAt,
          rowId
        ]
      )
      touched = true
    }

    if (currentRows.length > 0) {
      await logRecordSnapshots(database, {
        batchId,
        tableName: worksheetName,
        worksheetName,
        action: 'restore',
        rows: currentRows
      })
    }
  }

  if (touched) {
    await recomputeMonthlyPayrollWorksheetsAfterAdjustmentChange()
  }
}

function resolveMonthCloseAdjustmentTarget(
  worksheetName: (typeof monthCloseAdjustmentWorksheetNames)[number]
): {
  tableName: string
  columns: Array<{ fieldName: string; columnName: string }>
} | null {
  try {
    const worksheet = getWorksheetByName(worksheetName)
    const localColumns = getWorksheetLocalColumns(worksheet)
    const columns: Array<{ fieldName: string; columnName: string }> = []
    for (const fieldName of monthCloseAdjustmentFieldNames) {
      const matched = localColumns.find((column) => column.field.name === fieldName)
      if (matched) columns.push({ fieldName, columnName: matched.columnName })
    }
    if (columns.length === 0) return null
    return {
      tableName: quoteIdentifier(worksheet.name),
      columns
    }
  } catch {
    return null
  }
}

function resolveMonthClosePeriodTarget(
  worksheetName: (typeof monthCloseAdjustmentWorksheetNames)[number]
): {
  tableName: string
  yearColumn: string
  monthColumn: string
} | null {
  try {
    const worksheet = getWorksheetByName(worksheetName)
    const localColumns = getWorksheetLocalColumns(worksheet)
    const yearColumn = localColumns.find((column) => column.field.name === '业务年度')?.columnName
    const monthColumn = localColumns.find((column) => column.field.name === '月份')?.columnName
    if (!yearColumn || !monthColumn) return null
    return {
      tableName: quoteIdentifier(worksheet.name),
      yearColumn,
      monthColumn
    }
  } catch {
    return null
  }
}

async function recomputeMonthlyPayrollWorksheetsAfterAdjustmentChange(): Promise<void> {
  await applyTaxAndRecomputeIntegratedActive({})
  await recomputeIntegratedOtherLikeWorksheet('退休工资')
  await recomputeIntegratedOtherLikeWorksheet('其他工资')
}

async function latestArchiveOperationBatch(
  database: Awaited<ReturnType<typeof getDatabase>>,
  year: number,
  month: number,
  excludeCancelBatchId?: number
): Promise<{ id: number; metaJson: string | null } | null> {
  const targetName = monthlyPayrollOperationTargetName(year, month)
  const rows = await all<{ id: number; metaJson: string | null }>(
    database,
    `SELECT id, meta_json AS metaJson
       FROM operation_batches
      WHERE kind = 'monthly-payroll.archive-month'
        AND target_name = ?
        AND id > COALESCE((
          SELECT MAX(id)
            FROM operation_batches
           WHERE kind IN ('monthly-payroll.cancel-month-close', 'monthly-payroll.cancel-incomplete')
             AND target_name = ?
             AND id <> ?
        ), 0)
      ORDER BY EXISTS (SELECT 1 FROM record_change_logs l WHERE l.batch_id = operation_batches.id AND l.action = 'period-advance') DESC, created_at DESC, id DESC
      LIMIT 1`,
    [targetName, targetName, excludeCancelBatchId ?? -1]
  )
  return rows[0] ?? null
}

function archiveBatchManagesAutomaticHistory(
  batch: { id: number; metaJson: string | null } | null
): boolean {
  if (!batch) return false
  const meta = parseJsonObject(batch.metaJson)
  const automaticHistory = meta.automaticHistory
  return Boolean(
    automaticHistory &&
      typeof automaticHistory === 'object' &&
      !Array.isArray(automaticHistory) &&
      (automaticHistory as Record<string, unknown>).enabled === true
  )
}

function monthlyPayrollOperationTargetName(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'string') return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

async function isFileReferencedByOtherRuns(
  database: Awaited<ReturnType<typeof getDatabase>>,
  filePath: string,
  currentRunIds: Set<number>
): Promise<boolean> {
  const rows = await all<{ id: number }>(
    database,
    `SELECT id FROM monthly_payroll_runs
      WHERE (insurance_import_path = ?
          OR salary_import_path = ?
          OR payroll_backpay_path = ?
          OR voucher_import_path = ?
          OR retired_salary_import_path = ?
          OR retired_backpay_path = ?)
      LIMIT 20`,
    [filePath, filePath, filePath, filePath, filePath, filePath]
  )
  return rows.some((row) => !currentRunIds.has(Number(row.id)))
}

async function restoreMonthlyPayrollSourceFiles(
  runs: MonthlyPayrollRun[],
  completedMoves: CompletedArchiveMove[] = [],
  copyOnly = false
): Promise<void> {
  const restoredTargets = new Set<string>()
  const sourceLabels = new Set(['原始工资表', '工资表', '写入个税工资表', '社保', '个税'])
  for (const move of completedMoves) {
    if (!sourceLabels.has(move.label)) continue
    await restoreCompletedArchiveMove(move, restoredTargets, copyOnly)
  }
  for (const run of runs) {
    await restoreArchiveSourceFile(run, run.sourceSalaryPath, ['原始工资表', '工资表', '写入个税工资表'], restoredTargets, copyOnly)
    await restoreArchiveSourceFile(run, run.sourceSocialPath, '社保', restoredTargets, copyOnly)
    await restoreArchiveSourceFile(run, run.sourceTaxPath, '个税', restoredTargets, copyOnly)
  }
}

export async function restoreCompletedArchiveMove(
  move: CompletedArchiveMove,
  restoredTargets: Set<string>,
  copyOnly = false
): Promise<void> {
  if (
    restoredTargets.has(move.sourcePath) ||
    existsSync(move.sourcePath) ||
    !existsSync(move.targetPath)
  ) {
    return
  }
  mkdirSync(developmentCheckedPath(dirname(move.sourcePath)), { recursive: true })
  if (copyOnly) {
    await copyFile(developmentCheckedPath(move.targetPath), developmentCheckedPath(move.sourcePath))
    restoredTargets.add(move.sourcePath)
    return
  }
  try {
    await rename(developmentCheckedPath(move.targetPath), developmentCheckedPath(move.sourcePath))
  } catch {
    await copyFile(developmentCheckedPath(move.targetPath), developmentCheckedPath(move.sourcePath))
    await unlink(developmentCheckedPath(move.targetPath))
  }
  restoredTargets.add(move.sourcePath)
}

export async function cleanupPartiallyArchivedGeneratedFiles(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  completedMoves: CompletedArchiveMove[]
): Promise<void> {
  const generatedLabels = new Set(['保险导入', '工资导入', '补发工资', '凭证', '退休房补变动', '退休补发'])
  for (const move of completedMoves) {
    if (!generatedLabels.has(move.label) || !existsSync(move.targetPath)) continue
    await logFileOperation(database, {
      batchId,
      action: 'delete-partial-archive',
      filePath: move.targetPath,
      fileLabel: move.label
    })
    await unlink(developmentCheckedPath(move.targetPath))
  }
}

async function cleanupPartiallyArchivedRestoredSources(
  database: Awaited<ReturnType<typeof getDatabase>>,
  batchId: number,
  completedMoves: CompletedArchiveMove[],
  archiveDir: string
): Promise<void> {
  const sourceLabels = new Set(['原始工资表', '工资表', '写入个税工资表', '社保', '个税'])
  const candidateDirs = new Set<string>()
  if (archiveDir) candidateDirs.add(archiveDir)
  for (const move of completedMoves) {
    if (move.targetPath) candidateDirs.add(dirname(move.targetPath))
    if (!sourceLabels.has(move.label)) continue
    if (!move.targetPath || move.targetPath === move.sourcePath) continue
    if (!existsSync(move.targetPath) || !existsSync(move.sourcePath)) continue
    try {
      await logFileOperation(database, {
        batchId,
        action: 'delete-partial-archive-source',
        filePath: move.targetPath,
        fileLabel: move.label
      })
      await unlink(developmentCheckedPath(move.targetPath))
    } catch (error) {
      console.warn(`清理未完成月结源归档副本失败：${move.targetPath}`, error)
    }
  }
  for (const dir of candidateDirs) {
    if (!dir || !existsSync(dir)) continue
    try {
      const remaining = await readdir(dir)
      if (remaining.length === 0) {
        await rmdir(developmentCheckedPath(dir))
      }
    } catch (error) {
      console.warn(`清理未完成月结空归档目录失败：${dir}`, error)
    }
  }
}

async function restoreArchiveSourceFile(
  run: MonthlyPayrollRun,
  originalPath: string | null,
  label: string | string[],
  restoredTargets: Set<string>,
  copyOnly = false
): Promise<void> {
  if (!originalPath || restoredTargets.has(originalPath) || existsSync(originalPath)) return
  const archivedPath = findArchivedSourcePath(run, originalPath, label)
  if (!archivedPath || !existsSync(archivedPath)) return

  mkdirSync(developmentCheckedPath(dirname(originalPath)), { recursive: true })
  const targetPath = uniqueArchivePath(dirname(originalPath), basename(originalPath))
  if (copyOnly) {
    await copyFile(developmentCheckedPath(archivedPath), developmentCheckedPath(targetPath))
    restoredTargets.add(originalPath)
    return
  }
  try {
    await rename(developmentCheckedPath(archivedPath), developmentCheckedPath(targetPath))
  } catch {
    await copyFile(developmentCheckedPath(archivedPath), developmentCheckedPath(targetPath))
    await unlink(developmentCheckedPath(archivedPath))
  }
  restoredTargets.add(originalPath)
}

function findArchivedSourcePath(
  run: MonthlyPayrollRun,
  originalPath: string,
  label: string | string[]
): string | null {
  const originalName = basename(originalPath)
  const labels = Array.isArray(label) ? label : [label]
  const match = run.archiveManifest.find((filePath) =>
    labels.some((item) => isArchivedFileForLabel(basename(filePath), item, originalName))
  )
  return match ?? null
}

function isArchivedFileForLabel(name: string, label: string, originalName: string): boolean {
  return isMonthlyPayrollArchivedFileForLabel(name, label, originalName)
}

function uniqueArchivePath(targetDir: string, fileName: string): string {
  let candidate = join(targetDir, fileName)
  if (!existsSync(candidate)) return candidate

  const dotIndex = fileName.lastIndexOf('.')
  const stem = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName
  const extension = dotIndex > 0 ? fileName.slice(dotIndex) : ''
  for (let index = 2; ; index += 1) {
    candidate = join(targetDir, `${stem}_${index}${extension}`)
    if (!existsSync(candidate)) return candidate
  }
}

const VOUCHER_ATTACHMENT_PAGES_COLUMN = '附件页数'
const RETIRED_HOUSING_REPORT_SHEET_NAMES = new Set(['退休工资', '退休房补'])
// 与 monthlyPayroll.ts 保持一致：保险凭证固定附件页数用于历史快照重建。
const INSURANCE_VOUCHER_ATTACHMENT_PAGES = 7

function dateStamp(): string {
  const date = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

function columnLabel(index: number): string {
  let label = ''
  let current = index + 1
  while (current > 0) {
    const remainder = (current - 1) % 26
    label = String.fromCharCode(65 + remainder) + label
    current = Math.floor((current - 1) / 26)
  }
  return label
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}
