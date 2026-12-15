import { createHash, randomUUID } from 'node:crypto'
import type { Database } from 'better-sqlite3'
import type {
  ArchiveAutoMatchSummary,
  ArchivePageDetail,
  ArchiveRowDetail,
  ArchiveRowMatchStatus,
  ArchiveRowStructuredSummary,
  ArchiveTeacherCandidate
} from '../../shared/archiveTypes'
import {
  confirmArchiveBinding,
  getArchivePageDetail,
  revokeArchiveBinding,
  saveArchiveReviewRevision
} from './archiveService'

export type ArchiveRowDecision = {
  localOnly?: boolean
  dismissedSuspectedVoid?: boolean
  updatedBy?: string
  updatedAt?: string
}

type RowDecisionMap = Record<string, ArchiveRowDecision>

function tableExists(db: Database, name: string): boolean {
  const row = db
    .prepare<[string], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name)
  return Boolean(row?.name)
}

function hashIdentityNumber(raw: string): string | null {
  const normalized = String(raw ?? '').replace(/\s+/g, '').toUpperCase()
  if (normalized.length < 6) return null
  return createHash('sha256').update(normalized).digest('hex')
}

function maskIdentityNumber(raw: string): string {
  const normalized = String(raw ?? '').replace(/\s+/g, '').toUpperCase()
  if (normalized.length >= 10) {
    return `${normalized.slice(0, 3)}***********${normalized.slice(-4)}`
  }
  if (normalized.length >= 4) {
    return `****${normalized.slice(-4)}`
  }
  return ''
}

function identityLast4(raw: string): string {
  const normalized = String(raw ?? '').replace(/\s+/g, '').toUpperCase()
  return normalized.length >= 4 ? normalized.slice(-4) : normalized
}

export function normalizeWorkStartMonth(raw: unknown): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  const match = text.match(/((?:19|20)\d{2})\s*[-./年]?\s*(\d{1,2})/)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  if (year < 1950 || year > 2099 || month < 1 || month > 12) return ''
  return `${year}-${String(month).padStart(2, '0')}`
}

export function normalizeTeacherName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\s\u3000·•.]/g, '')
    .trim()
}

function isSummaryRowText(text: string): boolean {
  const clean = normalizeTeacherName(text)
  return /^(小计|合计|总计|本页小计|页小计|本页合计|人数合计|金额合计|累计)/.test(clean)
}

function normalizeHeading(text: string): string {
  return String(text ?? '').replace(/[\s\r\n()（）]/g, '')
}

function findHeadingIndex(headings: readonly string[], pattern: RegExp): number {
  return headings.findIndex((h) => pattern.test(normalizeHeading(h)))
}

/** 从 OCR 识别单元格与表头中结构化提取姓名、工作时间、人员编号、合计行标记与变动摘要。 */
export function extractRowStructuredSummary(
  cells: readonly string[],
  headings: readonly string[] = []
): ArchiveRowStructuredSummary {
  const safeCells = cells.map((c) => String(c ?? '').trim())
  const normHeadings = headings.map((h) => String(h ?? '').trim())

  let nameIdx = findHeadingIndex(normHeadings, /^姓名$|姓名/)
  if (nameIdx < 0) {
    // 25/26 列人社定级/职称/晋级花名册：第 0 列通常为序号或姓名，第 1 列常为姓名
    if (safeCells.length >= 2 && /^\d{1,3}$/.test(safeCells[0])) {
      nameIdx = 1
    } else if (safeCells.length >= 1) {
      nameIdx = 0
    }
  }
  const genderIdx = findHeadingIndex(normHeadings, /^性别$|性别/)
  const personnelNoIdx = findHeadingIndex(normHeadings, /人员编号|个人编号|工号|档案号/)
  const workStartIdx = findHeadingIndex(normHeadings, /参加工作|工作时间|入职时间/)

  const name = nameIdx >= 0 ? (safeCells[nameIdx] ?? '').trim() : ''
  const gender = genderIdx >= 0 ? (safeCells[genderIdx] ?? '').trim() : ''
  const personnelNo = personnelNoIdx >= 0 ? (safeCells[personnelNoIdx] ?? '').trim() : ''
  const workStartMonth = workStartIdx >= 0 ? normalizeWorkStartMonth(safeCells[workStartIdx]) : ''

  const firstThree = safeCells.slice(0, 3).join('')
  const isSummaryRow = isSummaryRowText(name) || isSummaryRowText(firstThree)

  const fields: Record<string, string> = {}
  const maxLen = Math.max(safeCells.length, normHeadings.length)
  for (let i = 0; i < maxLen; i += 1) {
    const val = safeCells[i] ?? ''
    if (!val) continue
    const key = normHeadings[i] ? normHeadings[i] : `列${i + 1}`
    fields[key] = val
  }

  // 提炼关键变动摘要供财务核对与教师自助查看
  const summaryParts: string[] = []
  const pickSummary = (label: string, regex: RegExp) => {
    const idx = findHeadingIndex(normHeadings, regex)
    if (idx >= 0 && safeCells[idx]) {
      summaryParts.push(`${label}：${safeCells[idx]}`)
    }
  }
  pickSummary('岗位', /变动后.*岗位|新岗位|聘任岗位|岗位等级/)
  pickSummary('薪级', /变动后.*薪级|新薪级|薪级/)
  pickSummary('月增资', /月增资|增资额|增加/)
  pickSummary('起薪', /起薪|执行时间|变动时间/)
  pickSummary('补发', /补发金额|补发合计|补发月/)
  if (summaryParts.length === 0) {
    const fallback = safeCells
      .map((val, idx) => (idx === nameIdx || !val ? '' : val))
      .filter(Boolean)
      .slice(0, 4)
    if (fallback.length) summaryParts.push(fallback.join(' / '))
  }

  return {
    name,
    personnelNo,
    workStartMonth,
    gender,
    isSummaryRow,
    changeSummary: summaryParts.join(' · '),
    fields
  }
}

/** 只读聚合本机在职/退休/其他工资表与历史工资表，构建全校教师匹配索引（绝不回写任何工资表）。 */
export function buildSchoolTeacherIndex(db: Database, unitKey?: string): ArchiveTeacherCandidate[] {
  const byKey = new Map<string, ArchiveTeacherCandidate>()
  const defaultMonth = Number(`${new Date().getFullYear()}01`)

  const upsert = (input: {
    name: unknown
    idCard?: unknown
    personnelNo?: unknown
    gender?: unknown
    workStartMonth?: unknown
    category: string
    department?: unknown
    sourceLabel: string
    earliestMonth?: number
  }) => {
    const name = String(input.name ?? '').trim()
    if (!name) return
    const idCard = String(input.idCard ?? '').replace(/\s+/g, '').toUpperCase()
    const idHash = hashIdentityNumber(idCard)
    const personnelNo = String(input.personnelNo ?? '').trim()
    const gender = String(input.gender ?? '').trim()
    const workStartMonth = normalizeWorkStartMonth(input.workStartMonth)
    const department = String(input.department ?? '').trim()
    const earliestMonth =
      input.earliestMonth && input.earliestMonth >= 190001 && input.earliestMonth <= 999912
        ? input.earliestMonth
        : defaultMonth

    const key = idHash ? `id:${idHash}` : `name:${normalizeTeacherName(name)}:${personnelNo || input.category}`
    const prev = byKey.get(key)
    if (prev) {
      if (!prev.personnelNo && personnelNo) prev.personnelNo = personnelNo
      if (!prev.gender && gender) prev.gender = gender
      if (!prev.workStartMonth && workStartMonth) prev.workStartMonth = workStartMonth
      if (!prev.department && department) prev.department = department
      if (earliestMonth < prev.earliestMonth) prev.earliestMonth = earliestMonth
      return
    }

    byKey.set(key, {
      key,
      name,
      gender,
      category: input.category,
      department,
      workStartMonth,
      personnelNo,
      identityHash: idHash,
      identityMask: maskIdentityNumber(idCard),
      identityLast4: identityLast4(idCard),
      sourceLabel: input.sourceLabel,
      earliestMonth
    })
  }

  const sheetSpecs: Array<{ sheet: '在职工资' | '退休工资' | '其他工资'; category: string }> = [
    { sheet: '在职工资', category: '在职' },
    { sheet: '退休工资', category: '退休' },
    { sheet: '其他工资', category: '其他' }
  ]

  for (const { sheet, category } of sheetSpecs) {
    if (!tableExists(db, sheet)) continue
    const cols = (db.pragma(`table_info("${sheet}")`) as Array<{ name: string }>).map((c) => c.name)
    const nameCol = cols.find((c) => c === '姓名' || c === '姓名*')
    if (!nameCol) continue
    const idCol = cols.find((c) => c === '证件号码*' || c === '证件号码' || c === '身份证号码' || c === '身份证号')
    const noCol = cols.find((c) => c === '人员编号' || c === '个人编号' || c === '工号')
    const genderCol = cols.find((c) => c === '性别')
    const workCol = cols.find((c) => c === '参加工作时间' || c === '工作时间')
    const deptCol = cols.find((c) => c === '部门名称' || c === '部门' || c === '工资类别名称' || c === '单位名称')

    const sql = `SELECT
      "${nameCol}" AS name_val,
      ${idCol ? `"${idCol}"` : "''"} AS id_val,
      ${noCol ? `"${noCol}"` : "''"} AS no_val,
      ${genderCol ? `"${genderCol}"` : "''"} AS gender_val,
      ${workCol ? `"${workCol}"` : "''"} AS work_val,
      ${deptCol ? `"${deptCol}"` : "''"} AS dept_val
      FROM "${sheet}"`

    const rows = db.prepare(sql).all() as Array<{
      name_val: unknown
      id_val: unknown
      no_val: unknown
      gender_val: unknown
      work_val: unknown
      dept_val: unknown
    }>
    for (const row of rows) {
      upsert({
        name: row.name_val,
        idCard: row.id_val,
        personnelNo: row.no_val,
        gender: row.gender_val,
        workStartMonth: row.work_val,
        category,
        department: row.dept_val,
        sourceLabel: sheet
      })
    }
  }

  if (tableExists(db, 'history_salary_periods') && tableExists(db, 'history_salary_records')) {
    const cleanKey = String(unitKey ?? '').trim()
    const rows = (
      cleanKey
        ? db
            .prepare<
              [string, string, string],
              {
                name: string
                id_card: string
                salary_category: string
                min_period: number
                latest_values: string | null
              }
            >(
              `SELECT r.name, r.id_card, MAX(r.salary_category) AS salary_category,
                      MIN(p.year * 100 + p.month) AS min_period,
                      MAX(r.values_json) AS latest_values
               FROM history_salary_records r
               JOIN history_salary_periods p ON p.id = r.period_id
               WHERE (p.unit_key = ? OR p.unit_code = ? OR p.unit_name = ?)
                 AND r.batch_id NOT LIKE 'schoolhire-close:%'
               GROUP BY r.name, r.id_card`
            )
            .all(cleanKey, cleanKey, cleanKey)
        : db
            .prepare<
              [],
              {
                name: string
                id_card: string
                salary_category: string
                min_period: number
                latest_values: string | null
              }
            >(
              `SELECT r.name, r.id_card, MAX(r.salary_category) AS salary_category,
                      MIN(p.year * 100 + p.month) AS min_period,
                      MAX(r.values_json) AS latest_values
               FROM history_salary_records r
               JOIN history_salary_periods p ON p.id = r.period_id
               WHERE r.batch_id NOT LIKE 'schoolhire-close:%'
               GROUP BY r.name, r.id_card`
            )
            .all()
    )
    for (const row of rows) {
      let parsed: Record<string, unknown> = {}
      if (row.latest_values) {
        try {
          parsed = JSON.parse(row.latest_values) as Record<string, unknown>
        } catch {
          parsed = {}
        }
      }
      upsert({
        name: row.name,
        idCard: row.id_card,
        personnelNo: parsed['人员编号'] ?? parsed['个人编号'] ?? parsed['工号'] ?? '',
        gender: parsed['性别'] ?? '',
        workStartMonth: parsed['参加工作时间'] ?? parsed['工作时间'] ?? '',
        category: row.salary_category || '历史人员',
        department: parsed['部门名称'] ?? parsed['部门'] ?? parsed['工资类别名称'] ?? '',
        sourceLabel: '历史工资',
        earliestMonth: Number(row.min_period)
      })
    }
  }

  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

function decisionTargetRef(pageId: string): string {
  return `row-decisions:${pageId}`
}

export function loadPageRowDecisions(db: Database, unitId: string, pageId: string): RowDecisionMap {
  const row = db
    .prepare<[string, string], { payload_json: string }>(
      `SELECT payload_json FROM archive_jobs
       WHERE unit_id = ? AND job_kind = 'hub_sync' AND target_ref = ?
       ORDER BY rowid DESC LIMIT 1`
    )
    .get(unitId, decisionTargetRef(pageId))
  if (!row?.payload_json) return {}
  try {
    const parsed = JSON.parse(row.payload_json) as Record<string, unknown>
    const map = parsed.decisions
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      return map as RowDecisionMap
    }
  } catch {
    // ignore malformed
  }
  return {}
}

export function savePageRowDecision(
  db: Database,
  unitId: string,
  pageId: string,
  rowId: string,
  patch: Partial<ArchiveRowDecision>,
  actor: string
): RowDecisionMap {
  const cleanActor = String(actor ?? '').trim() || 'system'
  const existing = loadPageRowDecisions(db, unitId, pageId)
  const next: RowDecisionMap = {
    ...existing,
    [rowId]: {
      ...(existing[rowId] ?? {}),
      ...patch,
      updatedBy: cleanActor,
      updatedAt: new Date().toISOString()
    }
  }
  const targetRef = decisionTargetRef(pageId)
  const existingJob = db
    .prepare<[string, string], { job_id: string }>(
      `SELECT job_id FROM archive_jobs
       WHERE unit_id = ? AND job_kind = 'hub_sync' AND target_ref = ?
       ORDER BY rowid DESC LIMIT 1`
    )
    .get(unitId, targetRef)
  const payload = JSON.stringify({ kind: 'row-decisions', pageId, decisions: next })
  if (existingJob) {
    db.prepare(
      `UPDATE archive_jobs SET payload_json = ?, status = 'succeeded', updated_at = CURRENT_TIMESTAMP
       WHERE unit_id = ? AND job_id = ?`
    ).run(payload, unitId, existingJob.job_id)
  } else {
    db.prepare(
      `INSERT INTO archive_jobs(unit_id, job_id, job_kind, status, target_ref, engine_version, payload_json, attempts, created_by)
       VALUES(?, ?, 'hub_sync', 'succeeded', ?, 'workflow-v1', ?, 1, ?)`
    ).run(unitId, randomUUID(), targetRef, payload, cleanActor)
  }
  return next
}

/** 后台静默维护 archive_people / archive_positions / archive_identities，用户无需手工建档。 */
export function ensureSilentArchivePersonForTeacher(
  db: Database,
  unitId: string,
  teacher: ArchiveTeacherCandidate,
  actor: string
): string {
  const cleanActor = String(actor ?? '').trim() || 'auto-match'
  if (teacher.identityHash) {
    const byIdentity = db
      .prepare<[string, string], { person_id: string }>(
        `SELECT person_id FROM archive_identities
         WHERE unit_id = ? AND source = 'payroll_id_card' AND identity_hash = ? AND revoked_at IS NULL
         LIMIT 1`
      )
      .get(unitId, teacher.identityHash)
    if (byIdentity?.person_id) return byIdentity.person_id
  }

  const baseArchiveNo =
    teacher.personnelNo ||
    (teacher.identityHash ? `AUTO-${teacher.identityHash.slice(0, 8).toUpperCase()}` : `AUTO-${randomUUID().slice(0, 8).toUpperCase()}`)

  const byArchiveNo = db
    .prepare<[string, string], { person_id: string }>(
      'SELECT person_id FROM archive_people WHERE unit_id = ? AND archive_no = ? LIMIT 1'
    )
    .get(unitId, baseArchiveNo)
  if (byArchiveNo?.person_id) {
    if (teacher.identityHash) {
      const hasId = db
        .prepare<[string, string], { identity_id: string }>(
          `SELECT identity_id FROM archive_identities
           WHERE unit_id = ? AND source = 'payroll_id_card' AND identity_hash = ? AND revoked_at IS NULL`
        )
        .get(unitId, teacher.identityHash)
      if (!hasId) {
        db.prepare(
          `INSERT INTO archive_identities(unit_id, identity_id, person_id, source, identity_hash, identity_mask, valid_from, confirmed_by)
           VALUES(?, ?, ?, 'payroll_id_card', ?, ?, ?, ?)`
        ).run(
          unitId,
          randomUUID(),
          byArchiveNo.person_id,
          teacher.identityHash,
          teacher.identityMask,
          teacher.earliestMonth,
          cleanActor
        )
      }
    }
    return byArchiveNo.person_id
  }

  let archiveNo = baseArchiveNo
  let suffix = 2
  while (
    db
      .prepare<[string, string], { person_id: string }>(
        'SELECT person_id FROM archive_people WHERE unit_id = ? AND archive_no = ? LIMIT 1'
      )
      .get(unitId, archiveNo)
  ) {
    archiveNo = `${baseArchiveNo}-${suffix}`
    suffix += 1
  }

  const personId = randomUUID()
  const positionId = randomUUID()
  const firstMonth =
    teacher.earliestMonth >= 190001 && teacher.earliestMonth <= 999912
      ? teacher.earliestMonth
      : Number(`${new Date().getFullYear()}01`)

  db.transaction(() => {
    db.prepare('INSERT INTO archive_people(unit_id, person_id, archive_no, person_uid) VALUES(?, ?, ?, NULL)').run(
      unitId,
      personId,
      archiveNo
    )
    db.prepare(
      `INSERT INTO archive_positions(unit_id, position_id, person_id, historical_name, personnel_no, first_month, last_month)
       VALUES(?, ?, ?, ?, ?, ?, NULL)`
    ).run(unitId, positionId, personId, teacher.name, teacher.personnelNo || archiveNo, firstMonth)

    if (teacher.identityHash && /^[0-9a-f]{64}$/.test(teacher.identityHash)) {
      db.prepare(
        `INSERT INTO archive_identities(unit_id, identity_id, person_id, source, identity_hash, identity_mask, valid_from, confirmed_by)
         VALUES(?, ?, ?, 'payroll_id_card', ?, ?, ?, ?)`
      ).run(unitId, randomUUID(), personId, teacher.identityHash, teacher.identityMask, firstMonth, cleanActor)
    }

    db.prepare(
      `INSERT INTO archive_activity(unit_id, activity_id, action, actor, target_type, target_id, basis_ref, detail_json)
       VALUES(?, ?, 'auto_ensure_person', ?, 'person', ?, ?, ?)`
    ).run(
      unitId,
      randomUUID(),
      cleanActor,
      personId,
      archiveNo,
      JSON.stringify({ name: teacher.name, category: teacher.category, hasIdentityHash: Boolean(teacher.identityHash) })
    )
  })()

  return personId
}

function findTeacherCandidatesForRow(
  structured: ArchiveRowStructuredSummary,
  indexByName: Map<string, ArchiveTeacherCandidate[]>
): {
  unique: ArchiveTeacherCandidate | null
  candidates: ArchiveTeacherCandidate[]
  disambiguatedBy: string
} {
  const normName = normalizeTeacherName(structured.name)
  if (!normName) return { unique: null, candidates: [], disambiguatedBy: '' }
  const hits = indexByName.get(normName) ?? []
  if (hits.length === 0) return { unique: null, candidates: [], disambiguatedBy: '' }
  if (hits.length === 1) return { unique: hits[0], candidates: hits, disambiguatedBy: '唯一姓名命中' }

  // 重名二次消歧：优先按人员编号精确命中，其次按参加工作时间(YYYY-MM)精确命中
  if (structured.personnelNo) {
    const byNo = hits.filter((t) => t.personnelNo && t.personnelNo === structured.personnelNo)
    if (byNo.length === 1) {
      return { unique: byNo[0], candidates: hits, disambiguatedBy: '重名已按人员编号自动消歧' }
    }
  }
  if (structured.workStartMonth) {
    const byWork = hits.filter((t) => t.workStartMonth && t.workStartMonth === structured.workStartMonth)
    if (byWork.length === 1) {
      return { unique: byWork[0], candidates: hits, disambiguatedBy: '重名已按参加工作时间自动消歧' }
    }
  }

  // 仍存在 >= 2 名同名教师：严禁自动绑定，交给人工强提醒点选
  return { unique: null, candidates: hits, disambiguatedBy: '' }
}

function buildNameLookup(teachers: readonly ArchiveTeacherCandidate[]): Map<string, ArchiveTeacherCandidate[]> {
  const map = new Map<string, ArchiveTeacherCandidate[]>()
  for (const teacher of teachers) {
    const key = normalizeTeacherName(teacher.name)
    if (!key) continue
    const list = map.get(key) ?? []
    list.push(teacher)
    map.set(key, list)
  }
  return map
}

function resolveTeacherForBoundPerson(
  db: Database,
  unitId: string,
  personId: string,
  teachers: readonly ArchiveTeacherCandidate[]
): ArchiveTeacherCandidate | null {
  const identity = db
    .prepare<[string, string], { identity_hash: string; identity_mask: string }>(
      `SELECT identity_hash, identity_mask FROM archive_identities
       WHERE unit_id = ? AND person_id = ? AND revoked_at IS NULL
       ORDER BY confirmed_at DESC LIMIT 1`
    )
    .get(unitId, personId)
  if (identity?.identity_hash) {
    const hit = teachers.find((t) => t.identityHash === identity.identity_hash)
    if (hit) return hit
  }
  const pos = db
    .prepare<[string, string], { historical_name: string; personnel_no: string; first_month: number }>(
      `SELECT historical_name, personnel_no, first_month FROM archive_positions
       WHERE unit_id = ? AND person_id = ?
       ORDER BY first_month DESC LIMIT 1`
    )
    .get(unitId, personId)
  if (!pos) return null
  const byName = teachers.filter((t) => normalizeTeacherName(t.name) === normalizeTeacherName(pos.historical_name))
  if (byName.length === 1) return byName[0]
  return {
    key: identity?.identity_hash ? `id:${identity.identity_hash}` : `person:${personId}`,
    name: pos.historical_name,
    gender: '',
    category: '档案人员',
    department: '',
    workStartMonth: '',
    personnelNo: pos.personnel_no,
    identityHash: identity?.identity_hash ?? null,
    identityMask: identity?.identity_mask ?? '',
    identityLast4: identity?.identity_mask ? identity.identity_mask.slice(-4) : '',
    sourceLabel: '本地档案',
    earliestMonth: pos.first_month
  }
}

/** 对指定档案页执行自动人员匹配：唯一命中静默落账，重名/划掉/查无此人自动拦截待人工确认。 */
export function autoMatchArchivePageRows(
  db: Database,
  unitId: string,
  pageId: string,
  unitKey: string,
  actor: string
): ArchiveAutoMatchSummary {
  const detail = getArchivePageDetail(db, unitId, pageId)
  const teachers = buildSchoolTeacherIndex(db, unitKey)
  const indexByName = buildNameLookup(teachers)
  const decisions = loadPageRowDecisions(db, unitId, pageId)
  const headings = detail.layoutMeta?.headings ?? []
  const suspectedSet = new Set(detail.layoutMeta?.suspectedVoidIndices ?? [])
  const latestRunId = detail.runs[detail.runs.length - 1]?.runId ?? ''

  let readyCount = 0
  let duplicateCount = 0
  let unmatchedCount = 0
  let suspectedVoidCount = 0
  let voidedCount = 0
  let localOnlyCount = 0

  for (const row of detail.rows) {
    if (latestRunId && row.runId !== latestRunId) continue
    if (row.kind !== 'main') continue
    if (row.voided) {
      voidedCount += 1
      continue
    }
    const decision = decisions[row.rowId]
    if (decision?.localOnly) {
      localOnlyCount += 1
      continue
    }

    const cells = row.latestRevision?.reviewedCells ?? row.rawCells
    const structured = extractRowStructuredSummary(cells, headings)
    if (structured.isSummaryRow) {
      continue
    }

    const isSuspectedVoid = suspectedSet.has(row.rowIndex) && !decision?.dismissedSuspectedVoid
    if (isSuspectedVoid) {
      suspectedVoidCount += 1
      continue
    }

    if (row.activeBinding) {
      readyCount += 1
      continue
    }

    const match = findTeacherCandidatesForRow(structured, indexByName)
    if (match.unique) {
      const personId = ensureSilentArchivePersonForTeacher(db, unitId, match.unique, actor)
      let revision = row.latestRevision?.revision
      if (!revision) {
        const saved = saveArchiveReviewRevision(
          db,
          unitId,
          { pageId, rowId: row.rowId, runId: row.runId, reviewedCells: cells },
          actor
        )
        revision = saved.revision
      }
      confirmArchiveBinding(db, unitId, { pageId, rowId: row.rowId, revision, personId }, actor)
      readyCount += 1
    } else if (match.candidates.length >= 2) {
      duplicateCount += 1
    } else {
      unmatchedCount += 1
    }
  }

  return {
    pageId,
    readyCount,
    duplicateCount,
    unmatchedCount,
    suspectedVoidCount,
    voidedCount,
    localOnlyCount
  }
}

/** 读取档案页详情并附带每行自动匹配状态、重名候选列表、疑似划掉标记与结构化字段。 */
export function getEnrichedArchivePageDetail(
  db: Database,
  unitId: string,
  pageId: string,
  unitKey?: string
): ArchivePageDetail {
  const detail = getArchivePageDetail(db, unitId, pageId)
  const teachers = buildSchoolTeacherIndex(db, unitKey)
  const indexByName = buildNameLookup(teachers)
  const decisions = loadPageRowDecisions(db, unitId, pageId)
  const headings = detail.layoutMeta?.headings ?? []
  const suspectedSet = new Set(detail.layoutMeta?.suspectedVoidIndices ?? [])

  const enrichedRows: ArchiveRowDetail[] = detail.rows.map((row) => {
    const decision = decisions[row.rowId]
    const cells = row.latestRevision?.reviewedCells ?? row.rawCells
    const structured = extractRowStructuredSummary(cells, headings)
    const suspectedVoid = suspectedSet.has(row.rowIndex)
    const suspectedVoidDismissed = Boolean(decision?.dismissedSuspectedVoid)
    const localOnly = Boolean(decision?.localOnly)

    let matchStatus: ArchiveRowMatchStatus = 'non_main'
    let matchNote = ''
    let matchedTeacher: ArchiveTeacherCandidate | null = null
    let duplicateCandidates: ArchiveTeacherCandidate[] = []

    if (row.voided) {
      matchStatus = 'voided'
      matchNote = row.voidReason || '已标作废'
    } else if (row.kind !== 'main' || structured.isSummaryRow) {
      matchStatus = 'non_main'
      matchNote = structured.isSummaryRow ? '小计/合计行（遮罩隐藏）' : row.kind === 'continuation' ? '续行' : '未知版式待核'
    } else if (localOnly) {
      matchStatus = 'local_only'
      matchNote = '仅本地留档，不对教师公开'
    } else if (suspectedVoid && !suspectedVoidDismissed) {
      matchStatus = 'suspected_void'
      matchNote = '检测到疑似手写横线划掉，请确认「标作废」或「保留有效」'
    } else if (row.activeBinding) {
      matchStatus = 'ready'
      matchedTeacher = resolveTeacherForBoundPerson(db, unitId, row.activeBinding.personId, teachers)
      matchNote = matchedTeacher?.identityLast4
        ? `已匹配（身份证后4位 ${matchedTeacher.identityLast4}）`
        : '已匹配本校人员'
    } else {
      const match = findTeacherCandidatesForRow(structured, indexByName)
      if (match.candidates.length >= 2) {
        matchStatus = 'duplicate_name'
        duplicateCandidates = match.candidates
        matchNote = `全校重名（${match.candidates.length} 人），请根据类别/参加工作时间/身份证后4位人工点选`
      } else if (match.unique) {
        matchStatus = 'unmatched'
        duplicateCandidates = [match.unique]
        matchNote = '待自动确认匹配'
      } else {
        matchStatus = 'unmatched'
        matchNote = structured.name ? `工资库未找到「${structured.name}」` : '未识别到姓名，请修正错字或手工选人'
      }
    }

    return {
      ...row,
      suspectedVoid,
      suspectedVoidDismissed,
      localOnly,
      matchStatus,
      matchNote,
      matchedTeacher,
      duplicateCandidates,
      structured
    }
  })

  return {
    ...detail,
    rows: enrichedRows
  }
}

/** 财务一键点选候选老师（解决全校重名或查无此人手工指定）。 */
export function assignArchiveRowTeacher(
  db: Database,
  unitId: string,
  input: {
    pageId: string
    rowId: string
    runId: string
    teacherKey: string
    unitKey?: string
  },
  actor: string
): ArchivePageDetail {
  const teachers = buildSchoolTeacherIndex(db, input.unitKey)
  const teacher = teachers.find((t) => t.key === input.teacherKey)
  if (!teacher) throw new Error('未找到所选教师，请刷新后重试。')

  const detail = getArchivePageDetail(db, unitId, input.pageId)
  const row = detail.rows.find((r) => r.rowId === input.rowId && r.runId === input.runId)
  if (!row) throw new Error('未找到目标识别行。')
  if (row.kind !== 'main') throw new Error('仅主行可绑定教师身份。')

  if (row.activeBinding) {
    revokeArchiveBinding(db, unitId, { bindingId: row.activeBinding.bindingId, reason: '人工重新选择匹配教师' }, actor)
  }

  let revision = row.latestRevision?.revision
  if (!revision || row.voided) {
    const saved = saveArchiveReviewRevision(
      db,
      unitId,
      { pageId: input.pageId, rowId: input.rowId, runId: input.runId, reviewedCells: row.rawCells },
      actor
    )
    revision = saved.revision
  }

  const personId = ensureSilentArchivePersonForTeacher(db, unitId, teacher, actor)
  confirmArchiveBinding(db, unitId, { pageId: input.pageId, rowId: input.rowId, revision, personId }, actor)
  savePageRowDecision(db, unitId, input.pageId, input.rowId, { localOnly: false, dismissedSuspectedVoid: true }, actor)

  return getEnrichedArchivePageDetail(db, unitId, input.pageId, input.unitKey)
}

/** 改 OCR 错字并立即重新自动匹配（已有绑定先撤销再写入新复核版本）。 */
export function fixArchiveRowAndRematch(
  db: Database,
  unitId: string,
  input: {
    pageId: string
    rowId: string
    runId: string
    reviewedCells: string[]
    unitKey?: string
  },
  actor: string
): ArchivePageDetail {
  const detail = getArchivePageDetail(db, unitId, input.pageId)
  const row = detail.rows.find((r) => r.rowId === input.rowId && r.runId === input.runId)
  if (!row) throw new Error('未找到目标识别行。')
  if (row.activeBinding) {
    revokeArchiveBinding(db, unitId, { bindingId: row.activeBinding.bindingId, reason: '修正识别内容后重新匹配' }, actor)
  }
  saveArchiveReviewRevision(
    db,
    unitId,
    { pageId: input.pageId, rowId: input.rowId, runId: input.runId, reviewedCells: input.reviewedCells },
    actor
  )
  savePageRowDecision(db, unitId, input.pageId, input.rowId, { localOnly: false }, actor)
  autoMatchArchivePageRows(db, unitId, input.pageId, input.unitKey ?? '', actor)
  return getEnrichedArchivePageDetail(db, unitId, input.pageId, input.unitKey)
}

/** 标记/取消「仅本地留档，不对教师公开」。 */
export function setArchiveRowLocalOnly(
  db: Database,
  unitId: string,
  input: { pageId: string; rowId: string; localOnly: boolean; unitKey?: string },
  actor: string
): ArchivePageDetail {
  if (input.localOnly) {
    const detail = getArchivePageDetail(db, unitId, input.pageId)
    const row = detail.rows.find((r) => r.rowId === input.rowId)
    if (row?.activeBinding) {
      revokeArchiveBinding(db, unitId, { bindingId: row.activeBinding.bindingId, reason: '标为仅本地留档不公开' }, actor)
    }
  }
  savePageRowDecision(db, unitId, input.pageId, input.rowId, { localOnly: input.localOnly }, actor)
  if (!input.localOnly) {
    autoMatchArchivePageRows(db, unitId, input.pageId, input.unitKey ?? '', actor)
  }
  return getEnrichedArchivePageDetail(db, unitId, input.pageId, input.unitKey)
}

/** 对疑似手写划掉行确认「保留有效」并立即自动匹配。 */
export function dismissSuspectedVoidAndRematch(
  db: Database,
  unitId: string,
  input: { pageId: string; rowId: string; unitKey?: string },
  actor: string
): ArchivePageDetail {
  savePageRowDecision(db, unitId, input.pageId, input.rowId, { dismissedSuspectedVoid: true }, actor)
  autoMatchArchivePageRows(db, unitId, input.pageId, input.unitKey ?? '', actor)
  return getEnrichedArchivePageDetail(db, unitId, input.pageId, input.unitKey)
}
