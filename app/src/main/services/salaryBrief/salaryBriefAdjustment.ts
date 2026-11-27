import { basename } from 'node:path'
import * as XLSX from 'xlsx'
import { all, getDatabase } from '../../db/connection'
import { getUniqueDataOutputPath } from '../../config/paths'
import { readExternalWorkbook } from '../readExternalWorkbook'
import { applyLoggedUpdates, revertLatestLoggedUpdates, type LoggedRowUpdate } from '../loggedFieldUpdates'
import { withExclusiveBusinessOperation } from '../businessOperationGate'
import { findColumnByName, getWorksheetByName, tableNameOf } from '../worksheetTable'
import { readMonthlyPayrollSettings } from '../monthly-payroll/monthlyPayrollSettings'
import { resolveCurrentSalaryPeriod } from '../localSalaryCycle'
import {
  SALARY_BRIEF_FIELDS,
  diffSalaryBrief,
  matchSalaryBrief,
  parseSalaryBrief,
  type SalaryBriefLocalPerson
} from '../../../shared/salaryBrief'
import type {
  SalaryBriefApplyInput,
  SalaryBriefApplyResult,
  SalaryBriefPreview,
  SalaryBriefPreviewInput,
  SalaryBriefRevertResult
} from '../../../shared/types'

/**
 * 调资简表比对与写入（方案见 docs/business-rules.md「调资简表」）。
 *
 * 两种报账模式都要用：
 *   - 本地数据模式：确认后直接改「在职工资」。下次生成月度报表时对比上月封存，自动出在职变动文件回传一体化；
 *   - 工资表模式：工资表才是源头，这里只导出差异清单，照清单改工资表；预处理时工资表会写回本地。
 */

const ACTIVE = '在职工资'
const APPLY_KIND = 'salary-brief.apply'
const REVERT_KIND = 'salary-brief.revert'

type ActiveRow = Record<string, unknown> & { id: number }

async function readBrief(filePath: string) {
  const workbook = await readExternalWorkbook(filePath, { type: 'buffer', cellDates: false })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  if (!sheet) throw new Error('调资简表是空的')
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true })
  return parseSalaryBrief(aoa)
}

type Context = Awaited<ReturnType<typeof buildContext>>

async function buildContext(input: SalaryBriefPreviewInput) {
  const parsed = await readBrief(input.filePath)
  const database = await getDatabase()
  const active = getWorksheetByName(ACTIVE)
  const col = {
    idCard: findColumnByName(active, '证件号码'),
    name: findColumnByName(active, '姓名'),
    batch: findColumnByName(active, '工资批次编码'),
    fields: Object.fromEntries(SALARY_BRIEF_FIELDS.map((field) => [field.local, findColumnByName(active, field.local)]))
  }
  const activeRows = await all<ActiveRow>(database, `SELECT * FROM ${tableNameOf(active)} ORDER BY id`)
  // 简表只对应 001 工资批次；002 数币只有交通费，不在比对范围。
  const rowsByIdCard = new Map<string, ActiveRow[]>()
  for (const row of activeRows) {
    if (String(row[col.batch] ?? '').trim() !== '001') continue
    const idCard = normalizeIdCard(row[col.idCard])
    if (!idCard) continue
    const list = rowsByIdCard.get(idCard) ?? []
    list.push(row)
    rowsByIdCard.set(idCard, list)
  }
  const warnings = [...parsed.warnings]
  const people: SalaryBriefLocalPerson[] = []
  const rowByIdCard = new Map<string, ActiveRow>()
  for (const [idCard, rows] of rowsByIdCard) {
    if (rows.length > 1) {
      warnings.push(`在职工资里 ${String(rows[0][col.name] ?? idCard)} 的 001 批次有 ${rows.length} 行，未参加比对，请先清理`)
      continue
    }
    const row = rows[0]
    rowByIdCard.set(idCard, row)
    people.push({
      idCard,
      name: String(row[col.name] ?? '').replace(/\s+/g, ''),
      amounts: Object.fromEntries(SALARY_BRIEF_FIELDS.map((field) => [field.local, num(row[col.fields[field.local]])]))
    })
  }

  const match = matchSalaryBrief({
    records: parsed.records,
    active: people,
    assignments: input.assignments ?? {}
  })
  const changes = diffSalaryBrief(match.matches)
  const { dataSourceMode } = await readMonthlyPayrollSettings()
  const period = await resolveCurrentSalaryPeriod()
  // R-GZ-20261014-15：勾选绑定当时的现值/目标值/期间/模式，不能复用过期确认。
  for (const change of changes) change.key = JSON.stringify([change, period, dataSourceMode, rowByIdCard.get(change.idCard)?.id])
  return { parsed, database, active, col, rowByIdCard, match, changes, warnings, dataSourceMode, period }
}

export async function previewSalaryBrief(input: SalaryBriefPreviewInput): Promise<SalaryBriefPreview> {
  return toPreview(input.filePath, await buildContext(input))
}

function toPreview(filePath: string, ctx: Context): SalaryBriefPreview {
  return {
    filePath,
    fileName: basename(filePath),
    title: ctx.parsed.title,
    cutoff: ctx.parsed.cutoff,
    mode: ctx.dataSourceMode,
    briefCount: ctx.parsed.records.length,
    matchedCount: ctx.match.matches.length,
    matchedByName: ctx.match.matches.filter((item) => item.via === 'name').length,
    changes: ctx.changes,
    unmatched: ctx.match.unmatched.map((item) => ({
      personCode: item.record.personCode,
      name: item.record.name,
      rank: item.record.rank,
      reason: item.reason,
      candidates: item.candidates
    })),
    localOnly: ctx.match.localOnly.map((person) => ({ idCard: person.idCard, name: person.name })),
    warnings: ctx.warnings
  }
}

/**
 * 按页面勾选写入。写入前重新比对：只写仍然存在、且本地值没变过的差异，避免照着过期的预览改。
 */
export function applySalaryBrief(input: SalaryBriefApplyInput): Promise<SalaryBriefApplyResult> {
  return withExclusiveBusinessOperation('写入调资简表', () => applySalaryBriefUnlocked(input))
}

async function applySalaryBriefUnlocked(input: SalaryBriefApplyInput): Promise<SalaryBriefApplyResult> {
  const ctx = await buildContext(input)
  const selected = new Set(input.selectedKeys ?? [])
  const chosen = ctx.changes.filter((change) => selected.has(change.key))
  const staleCount = selected.size - chosen.length
  const messages: string[] = []
  const period = ctx.period

  const updates: LoggedRowUpdate[] = []
  const touchedPeople = new Set<string>()
  if (ctx.dataSourceMode === 'integrated') {
    const byIdCard = new Map<string, typeof chosen>()
    for (const change of chosen) byIdCard.set(change.idCard, [...(byIdCard.get(change.idCard) ?? []), change])
    for (const [idCard, changes] of byIdCard) {
      const row = ctx.rowByIdCard.get(idCard)
      if (!row) continue
      const after: Record<string, number> = {}
      for (const change of changes) after[ctx.col.fields[change.field]] = change.briefValue
      updates.push({ worksheetName: ACTIVE, row, after })
      touchedPeople.add(idCard)
    }
  }
  const updatedRows = touchedPeople.size
  let exportPath: string | undefined
  // 操作批次与改写在同一事务里：写入失败回滚后不会留下空批次，「撤销上次写入」也就不会撤个空的。
  const batchId = await applyLoggedUpdates({
    kind: APPLY_KIND,
    targetName: ACTIVE,
    reason: `按调资简表 ${basename(input.filePath)} 更新在职工资`,
    meta: { filePath: input.filePath, mode: ctx.dataSourceMode, period, cutoff: ctx.parsed.cutoff },
    updates
  })

  if (ctx.dataSourceMode === 'integrated') {
    messages.unshift(`已按简表更新在职工资 ${updatedRows} 人、${chosen.length} 项`)
    messages.push('生成月度报表时会对比上月封存，自动出在职工资变动文件；如需追溯补发，请自行算好填入补发工资')
  } else {
    exportPath = writeDiffWorkbook(input.filePath, chosen.length ? chosen : ctx.changes)
    messages.unshift(`当前是工资表模式，本地在职工资未改动。差异清单已导出：${exportPath}`)
    messages.push('请照清单修改工资表，预处理时会把工资表写回本地并生成工资导入文件')
  }
  if (staleCount > 0) messages.push(`${staleCount} 项勾选的内容已变化或差异已消失，未写入，请重新预览确认`)
  return { batchId, mode: ctx.dataSourceMode, updatedRows, updatedFields: ctx.dataSourceMode === 'integrated' ? chosen.length : 0, exportPath, messages }
}

function writeDiffWorkbook(sourcePath: string, changes: Awaited<ReturnType<typeof buildContext>>['changes']): string {
  const flagText = { normal: '', decrease: '简表低于本地', zeroing: '简表为 0' } as const
  const aoa = [
    ['人员编号', '姓名', '证件号码', '项目', '本地现值', '简表值', '差额', '说明'],
    ...changes.map((change) => [
      change.personCode,
      change.name,
      change.idCard,
      change.field,
      change.localValue,
      change.briefValue,
      Math.round((change.briefValue - change.localValue) * 100) / 100,
      flagText[change.flag]
    ])
  ]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), '调资差异')
  const stem = basename(sourcePath).replace(/\.[^.]+$/, '')
  const outputPath = getUniqueDataOutputPath(`调资差异_${stem}_${stamp()}.xlsx`)
  XLSX.writeFile(workbook, outputPath)
  return outputPath
}

/**
 * 撤销最近一次调资写入：只恢复"写入后没再被改过"的格子；已被改过的跳过并报告，不覆盖后来的修改。
 */
export async function revertLastSalaryBrief(): Promise<SalaryBriefRevertResult> {
  return revertLatestLoggedUpdates({
    applyKind: APPLY_KIND,
    revertKind: REVERT_KIND,
    reason: '撤销调资简表写入',
    emptyMessage: '没有可撤销的调资写入'
  })
}

function stamp(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function normalizeIdCard(value: unknown): string {
  return String(value ?? '').replace(/[\s,]/g, '').toUpperCase()
}

function num(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number(String(value).replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : 0
}
