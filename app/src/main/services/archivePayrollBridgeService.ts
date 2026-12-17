import type { Database } from 'better-sqlite3'
import type {
  ArchiveBatchCalibrationRowIssue,
  ArchiveBatchChangeType,
  ArchiveBatchPayrollSummary,
  ArchivePayrollYearReadiness
} from '../../shared/archiveTypes'
import type { SalaryBriefRecord } from '../../shared/salaryBrief'
import type {
  ParsedRosterEntry,
  ParsedRosterFile,
  PayFieldKey,
  RosterType
} from '../../shared/salaryRosterParser'
import { ROSTER_TYPE_LABELS } from '../../shared/salaryRosterParser'
import type { BackpayActivePerson } from '../../shared/salaryAdjustmentBackpay'
import { compareYm, isValidYm } from '../../shared/salaryAdjustmentBackpay'
import { getArchiveBatchMetadata, listArchiveBatches, listArchiveBatchPages } from './archiveService'
import { getEnrichedArchivePageDetail } from './archiveAutoMatchService'
import { getArchiveWatcherStatus } from './archiveImportWatcher'

function mapChangeTypeToRosterType(changeType: ArchiveBatchChangeType | '', title: string): RosterType {
  if (changeType === 'probation_regular' || /定级|见习|转正/.test(title)) return 'new_hire_grade'
  if (changeType === 'grade_promotion' || /晋级|晋薪/.test(title)) return 'annual_promotion'
  return 'title_change'
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export type ExtractedArchiveBatchRoster = {
  summary: ArchiveBatchPayrollSummary
  roster: ParsedRosterFile
}

/**
 * 将「工资档案」中已识别的批次转为年度调资 / 绩效工资可直接消费的结构化花名册与校准汇总：
 * - 自动执行岗位工资/薪级工资/津补贴官方标准表 + 行内算式校准；
 * - 全部吻合的行直接入算，仅将不一致项收集进 summary.issues 交人工介入。
 */
export function extractArchiveBatchForPayroll(
  db: Database,
  unitId: string,
  unitKey: string,
  batchId: string
): ExtractedArchiveBatchRoster {
  const meta = getArchiveBatchMetadata(db, unitId, batchId)
  const pages = listArchiveBatchPages(db, unitId, batchId)
  const recognizedPages = pages.filter((p) => p.runCount > 0)
  const rosterType = mapChangeTypeToRosterType(meta.changeType, meta.title || batchId)
  const sourceLabel = `工资档案：${meta.title || batchId}`

  const entries: ParsedRosterEntry[] = []
  const issues: ArchiveBatchCalibrationRowIssue[] = []
  const warnings: string[] = []
  let autoVerifiedCount = 0
  let rowSeq = 0

  if (pages.length === 0) {
    warnings.push(`档案批次「${meta.title || batchId}」暂无扫描页`)
  } else if (recognizedPages.length < pages.length) {
    warnings.push(`档案批次「${meta.title || batchId}」尚有 ${pages.length - recognizedPages.length} 页未识别`)
  }

  for (const page of recognizedPages) {
    const detail = getEnrichedArchivePageDetail(db, unitId, page.pageId, unitKey)
    const latestRunId = detail.runs[detail.runs.length - 1]?.runId ?? ''
    const headings = detail.layoutMeta?.headings ?? []
    const rows = latestRunId ? detail.rows.filter((r) => r.runId === latestRunId) : detail.rows

    for (const row of rows) {
      if (row.kind === 'unknown' || row.voided || row.localOnly) continue
      if (row.matchStatus === 'non_main' || row.structured?.isSummaryRow) continue

      const cells = row.latestRevision?.reviewedCells ?? row.rawCells
      const name = String(row.matchedTeacher?.name || row.structured?.name || '').trim()
      const personCode = String(row.matchedTeacher?.personnelNo || row.structured?.personnelNo || '').trim()
      const cal = row.calibration

      if (cal && cal.status === 'mismatch' && cal.issues.length > 0) {
        issues.push({
          batchId,
          pageId: page.pageId,
          pageNo: page.pageNo,
          fileId: page.fileId,
          rowId: row.rowId,
          runId: row.runId,
          rowIndex: row.rowIndex,
          name: name || `第${row.rowIndex + 1}行`,
          matchStatus: row.matchStatus ?? 'unmatched',
          headings,
          cells,
          issues: cal.issues
        })
      } else if (cal && cal.status === 'ok') {
        autoVerifiedCount += 1
      }

      if (!name || !cal) continue
      const s = cal.salary
      const before: Partial<Record<PayFieldKey, number>> = {}
      const after: Partial<Record<PayFieldKey, number>> = {}
      if (s.beforePostSalary !== null) before['岗位工资'] = s.beforePostSalary
      if (s.beforeGradeSalary !== null) before['薪级工资'] = s.beforeGradeSalary
      if (s.beforePostAllowance !== null) before['岗位津贴'] = s.beforePostAllowance
      if (s.beforeLivingAllowance !== null) before['生活补贴'] = s.beforeLivingAllowance

      if (s.afterPostSalary !== null) after['岗位工资'] = s.afterPostSalary
      if (s.afterGradeSalary !== null) after['薪级工资'] = s.afterGradeSalary
      if (s.afterPostAllowance !== null) after['岗位津贴'] = s.afterPostAllowance
      if (s.afterLivingAllowance !== null) after['生活补贴'] = s.afterLivingAllowance

      const hasAnyPayValue = Object.keys(before).length > 0 || Object.keys(after).length > 0
      if (!hasAnyPayValue && !s.effectiveYm) continue

      const beforeSubtotal =
        s.beforeSubtotal ??
        round2(Object.values(before).reduce((acc, v) => acc + (v ?? 0), 0))
      const afterSubtotal =
        s.afterSubtotal ??
        round2(Object.values(after).reduce((acc, v) => acc + (v ?? 0), 0))
      const monthlyDelta =
        s.monthlyDelta ?? round2(afterSubtotal - beforeSubtotal)

      rowSeq += 1
      entries.push({
        sourceFileName: sourceLabel,
        rosterType,
        rowNumber: rowSeq,
        personCode,
        name,
        ...(s.workStartYm || row.structured?.workStartMonth
          ? { workStartYm: s.workStartYm || row.structured?.workStartMonth }
          : {}),
        effectiveYm: s.effectiveYm || `${meta.archiveYear}-01`,
        before,
        after,
        beforeSubtotal,
        afterSubtotal,
        monthlyDelta
      })
    }
  }

  const parsedMonthlyTotal = round2(entries.reduce((acc, item) => acc + item.monthlyDelta, 0))
  const roster: ParsedRosterFile = {
    filePath: `archive-batch:${batchId}`,
    sourceFileName: sourceLabel,
    rosterType,
    rosterTypeLabel: ROSTER_TYPE_LABELS[rosterType],
    title: meta.title || batchId,
    entries,
    approvalCheck: {
      declaredCount: null,
      declaredMonthlyTotal: null,
      parsedCount: entries.length,
      parsedMonthlyTotal,
      passed: issues.length === 0,
      warnings:
        issues.length > 0
          ? [`有 ${issues.length} 条记录与官方工资标准表或行内算式不一致，建议校准后落账`]
          : []
    },
    warnings
  }

  const summary: ArchiveBatchPayrollSummary = {
    batchId,
    title: meta.title || batchId,
    archiveYear: meta.archiveYear,
    changeType: meta.changeType,
    pageCount: pages.length,
    recognizedPageCount: recognizedPages.length,
    entryCount: entries.length,
    autoVerifiedCount,
    issueCount: issues.length,
    issues,
    warnings
  }

  return { summary, roster }
}

/**
 * 无《工资简表》Excel 时，根据本地在职工资 001 台账 + 已引入的花名册（含档案批次识别结果）自动合成目标简表记录：
 * - 未出现在花名册中的在职人员保持本地现行标准（差额 0）；
 * - 出现在花名册中的人员，将花名册中变动后的各工资项目叠加到现行标准上，并回填起薪年月作为任职时间。
 */
export function synthesizeBriefFromRostersAndActive(
  rosters: readonly ParsedRosterFile[],
  activePeople: readonly BackpayActivePerson[]
): {
  title: string
  cutoff: string
  records: SalaryBriefRecord[]
  warnings: string[]
  hasTeachingAllowanceColumn: boolean
  hasRaiseTenPercentColumn: boolean
} {
  const entriesByName = new Map<string, ParsedRosterEntry[]>()
  for (const roster of rosters) {
    for (const entry of roster.entries) {
      const cleanName = entry.name.replace(/\s+/g, '')
      if (!cleanName) continue
      const list = entriesByName.get(cleanName) ?? []
      list.push(entry)
      entriesByName.set(cleanName, list)
    }
  }

  const records: SalaryBriefRecord[] = []
  const matchedNames = new Set<string>()
  let rowNumber = 1

  for (const person of activePeople) {
    const cleanName = person.name.replace(/\s+/g, '')
    const matchedEntries = entriesByName.get(cleanName)
    if (!matchedEntries?.length) continue
    matchedNames.add(cleanName)

    const sorted = [...matchedEntries].sort((a, b) => compareYm(a.effectiveYm || '0000-00', b.effectiveYm || '0000-00'))
    const targetAmounts: Record<string, number> = {
      岗位工资: Number(person.amounts['岗位工资'] ?? 0),
      薪级工资: Number(person.amounts['薪级工资'] ?? 0),
      岗位津贴: Number(person.amounts['岗位津贴'] ?? 0),
      生活补贴: Number(person.amounts['生活补贴'] ?? 0)
    }
    let latestEffectiveYm = ''
    let workStartYm = person.workStartYm || ''
    let personCode = ''

    for (const entry of sorted) {
      for (const field of ['岗位工资', '薪级工资', '岗位津贴', '生活补贴'] as const) {
        const afterVal = entry.after[field]
        if (afterVal !== undefined && Number.isFinite(afterVal) && afterVal > 0) {
          targetAmounts[field] = afterVal
        }
      }
      if (isValidYm(entry.effectiveYm) && (!latestEffectiveYm || compareYm(entry.effectiveYm, latestEffectiveYm) >= 0)) {
        latestEffectiveYm = entry.effectiveYm
      }
      if (entry.workStartYm && !workStartYm) workStartYm = entry.workStartYm
      if (entry.personCode && !personCode) personCode = entry.personCode
    }

    const total = round2(
      targetAmounts['岗位工资'] +
        targetAmounts['薪级工资'] +
        targetAmounts['岗位津贴'] +
        targetAmounts['生活补贴']
    )
    records.push({
      rowNumber: rowNumber++,
      personCode: personCode || `ARC-${rowNumber}`,
      name: person.name,
      rank: '',
      total,
      amounts: targetAmounts,
      workStartYm,
      appointmentYm: latestEffectiveYm,
      levelGrade: '',
      raiseTenPercent: 0,
      teachingAllowance: Number(person.amounts['教护津贴'] ?? 0),
      remark: '由照片识别/工资档案自动合成'
    })
  }

  // 未在在职台账匹配到的花名册人员仍保留（由核算引擎归入非在职/未匹配隔离列表）
  for (const [cleanName, list] of entriesByName.entries()) {
    if (matchedNames.has(cleanName)) continue
    const last = list[list.length - 1]
    const amounts: Record<string, number> = {
      岗位工资: Number(last.after['岗位工资'] ?? 0),
      薪级工资: Number(last.after['薪级工资'] ?? 0),
      岗位津贴: Number(last.after['岗位津贴'] ?? 0),
      生活补贴: Number(last.after['生活补贴'] ?? 0)
    }
    records.push({
      rowNumber: rowNumber++,
      personCode: last.personCode || `ARC-${rowNumber}`,
      name: last.name,
      rank: '',
      total: round2(amounts['岗位工资'] + amounts['薪级工资'] + amounts['岗位津贴'] + amounts['生活补贴']),
      amounts,
      workStartYm: last.workStartYm || '',
      appointmentYm: last.effectiveYm || '',
      levelGrade: '',
      raiseTenPercent: 0,
      teachingAllowance: 0,
      remark: '由照片识别/工资档案提取（在职台账未匹配）'
    })
  }

  return {
    title: rosters.map((r) => r.title || r.sourceFileName).join(' + ') || '照片/工资档案调资测算',
    cutoff: '',
    records,
    warnings: [],
    hasTeachingAllowanceColumn: false,
    hasRaiseTenPercentColumn: false
  }
}

/** 从选中的工资档案批次提取绩效工资所需的变动简表记录（用于自动判定晋级分段月份与新进起薪月）。 */
export function extractBriefRecordsFromArchiveBatches(
  db: Database,
  unitId: string,
  unitKey: string,
  batchIds: readonly string[]
): {
  records: Array<{
    rowNumber: number
    personCode: string
    name: string
    workStartYm: string
    appointmentYm: string
    amounts: Record<string, number>
  }>
  summaries: ArchiveBatchPayrollSummary[]
  warnings: string[]
} {
  const summaries: ArchiveBatchPayrollSummary[] = []
  const warnings: string[] = []
  const byName = new Map<
    string,
    {
      rowNumber: number
      personCode: string
      name: string
      workStartYm: string
      appointmentYm: string
      amounts: Record<string, number>
    }
  >()

  let seq = 1
  for (const batchId of batchIds) {
    const cleanId = String(batchId ?? '').trim()
    if (!cleanId) continue
    const { summary, roster } = extractArchiveBatchForPayroll(db, unitId, unitKey, cleanId)
    summaries.push(summary)
    warnings.push(...summary.warnings)
    for (const entry of roster.entries) {
      const key = entry.name.replace(/\s+/g, '')
      if (!key) continue
      const existing = byName.get(key)
      const nextAmounts: Record<string, number> = { ...(existing?.amounts ?? {}) }
      for (const field of ['岗位工资', '薪级工资', '岗位津贴', '生活补贴'] as const) {
        const val = entry.after[field]
        if (val !== undefined && Number.isFinite(val) && val > 0) {
          nextAmounts[field] = val
        }
      }
      const nextAppt =
        isValidYm(entry.effectiveYm) &&
        (!existing?.appointmentYm || compareYm(entry.effectiveYm, existing.appointmentYm) >= 0)
          ? entry.effectiveYm
          : existing?.appointmentYm || ''
      byName.set(key, {
        rowNumber: existing?.rowNumber ?? seq++,
        personCode: entry.personCode || existing?.personCode || '',
        name: entry.name,
        workStartYm: entry.workStartYm || existing?.workStartYm || '',
        appointmentYm: nextAppt,
        amounts: nextAmounts
      })
    }
  }

  return {
    records: Array.from(byName.values()),
    summaries,
    warnings
  }
}

let readinessCache: {
  key: string
  batches: ArchiveBatchPayrollSummary[]
  totalEntryCount: number
  totalIssueCount: number
} | null = null

function computeArchiveStateSignature(db: Database, unitId: string): string {
  const row = db
    .prepare<
      [string, string, string, string],
      { p: number; r: number; v: number; j: string | null }
    >(
      `SELECT
        (SELECT COUNT(*) FROM archive_pages WHERE unit_id = ?) AS p,
        (SELECT COUNT(*) FROM archive_runs WHERE unit_id = ?) AS r,
        (SELECT COUNT(*) FROM archive_revisions WHERE unit_id = ?) AS v,
        (SELECT MAX(updated_at) || ':' || COUNT(*) FROM archive_jobs WHERE unit_id = ?) AS j`
    )
    .get(unitId, unitId, unitId, unitId)
  return `${row?.p ?? 0}:${row?.r ?? 0}:${row?.v ?? 0}:${row?.j ?? ''}`
}

/**
 * 查询指定年度（默认当年）在「工资档案」中的识别就绪度与标准表校准汇总，
 * 用于驱动左侧菜单圆点（绿点 / 橙点 / 无点）与进入页面后的自动挂载。
 */
export function getArchivePayrollYearReadiness(
  db: Database,
  unitId: string,
  unitKey: string,
  targetYear: number = new Date().getFullYear()
): ArchivePayrollYearReadiness {
  const watcher = getArchiveWatcherStatus()
  const sigKey = `${unitId}:${unitKey}:${targetYear}:${computeArchiveStateSignature(db, unitId)}`
  if (readinessCache && readinessCache.key === sigKey) {
    return {
      year: targetYear,
      watcherProcessingCount: watcher.processingCount,
      watcherQueueLength: watcher.queueLength,
      batches: readinessCache.batches,
      totalEntryCount: readinessCache.totalEntryCount,
      totalIssueCount: readinessCache.totalIssueCount
    }
  }

  const batches = listArchiveBatches(db, unitId).filter(
    (b) => b.archiveYear === targetYear && b.recognizedPageCount > 0 && b.publishStatus !== 'recalled'
  )
  const summaries: ArchiveBatchPayrollSummary[] = []
  for (const b of batches) {
    const { summary } = extractArchiveBatchForPayroll(db, unitId, unitKey, b.batchId)
    if (summary.entryCount > 0 || summary.issueCount > 0) {
      summaries.push(summary)
    }
  }
  const totalEntryCount = summaries.reduce((acc, s) => acc + s.entryCount, 0)
  const totalIssueCount = summaries.reduce((acc, s) => acc + s.issueCount, 0)
  readinessCache = {
    key: sigKey,
    batches: summaries,
    totalEntryCount,
    totalIssueCount
  }
  return {
    year: targetYear,
    watcherProcessingCount: watcher.processingCount,
    watcherQueueLength: watcher.queueLength,
    batches: summaries,
    totalEntryCount,
    totalIssueCount
  }
}
