// 差旅登记的本地副本与本地修改（主进程）。
//
// 主本在 travel-web。这里做两件事：
// 1. 每次从服务器拉到登记就原样存一份（travel_application_cache，本机），服务器连不上时
//    列表、查看、打印照常可用；
// 2. 申请人扫码提交后自己改不了，填错了在本机改（travel_application_edit，两台同步），
//    不回写服务器。打印、报账都以改后的为准。
//
// 已进有效报账批次的登记不许改、也不许恢复：批次里存的是报账那一刻的金额和收款人，
// 改了登记，单据和批次就对不上。要改先去「已报发票」撤销批次。
import type {
  TravelApplication,
  TravelApplicationListResult,
  TravelListQuery,
  TravelSchoolSettings
} from '../../../shared/travelReimbursement'
import {
  applyTravelEdit,
  matchesTravelQuery,
  normalizeTravelEdit,
  travelEditSyncUid,
  type TravelEditInput,
  type TravelEditRecord
} from '../../../shared/travelLocalEdit'
import { getDb } from '../db/client'
import { sourceAlreadyReimbursed } from './sourceReimbursementService'

type CacheRow = {
  server_id: number
  school_id: number | null
  server_updated_at: string | null
  payload_json: string
  settings_json: string | null
  pulled_at: string
}

type EditRow = {
  server_id: number
  edited_json: string | null
  base_server_updated_at: string | null
  edited_at: string
}

function nowText(): string {
  return new Date().toISOString()
}

/**
 * 把一次完整拉取的结果存进本机副本。
 * 完整拉取（不带任何筛选）时，副本里有、这次却没拉到的登记就是服务器上删掉了，一并移除。
 */
export function saveTravelServerSnapshot(result: TravelApplicationListResult): void {
  const db = getDb()
  const pulledAt = nowText()
  const upsert = db.prepare(`
    INSERT INTO travel_application_cache
      (server_id, school_id, application_no, server_updated_at, payload_json, settings_json, pulled_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(server_id) DO UPDATE SET
      school_id = excluded.school_id,
      application_no = excluded.application_no,
      server_updated_at = excluded.server_updated_at,
      payload_json = excluded.payload_json,
      settings_json = excluded.settings_json,
      pulled_at = excluded.pulled_at
  `)
  db.transaction(() => {
    const keep = new Set<number>()
    for (const app of result.applications) {
      const serverId = Number(app.id)
      if (!Number.isSafeInteger(serverId) || serverId <= 0) continue
      keep.add(serverId)
      const settings = app.school_id == null ? undefined : result.settingsBySchool?.[String(app.school_id)]
      upsert.run(
        serverId,
        app.school_id ?? null,
        app.application_no || '',
        app.updated_at || null,
        JSON.stringify(app),
        settings ? JSON.stringify(settings) : null,
        pulledAt
      )
    }
    const cached = db.prepare('SELECT server_id FROM travel_application_cache').all() as Array<{ server_id: number }>
    const remove = db.prepare('DELETE FROM travel_application_cache WHERE server_id = ?')
    for (const row of cached) if (!keep.has(Number(row.server_id))) remove.run(row.server_id)
  })()
}

/** 读本机副本，组装成和服务器同样形状的结果。 */
export function readTravelCachedResult(): TravelApplicationListResult & { cachePulledAt?: string } {
  const rows = getDb().prepare('SELECT * FROM travel_application_cache ORDER BY server_id DESC').all() as CacheRow[]
  const applications: TravelApplication[] = []
  const settingsBySchool: Record<string, TravelSchoolSettings> = {}
  let pulledAt = ''
  for (const row of rows) {
    try {
      applications.push(JSON.parse(row.payload_json))
    } catch {
      continue
    }
    if (row.school_id != null && row.settings_json && !settingsBySchool[String(row.school_id)]) {
      try { settingsBySchool[String(row.school_id)] = JSON.parse(row.settings_json) } catch { /* 坏的设置当没有 */ }
    }
    if (row.pulled_at > pulledAt) pulledAt = row.pulled_at
  }
  // 与服务器同序：登记时间倒序。
  applications.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || Number(b.id) - Number(a.id))
  return { applications, settingsBySchool, cachePulledAt: pulledAt || undefined }
}

function readTravelEdits(): Map<number, TravelEditRecord> {
  const rows = getDb().prepare('SELECT server_id, edited_json, base_server_updated_at, edited_at FROM travel_application_edit').all() as EditRow[]
  const edits = new Map<number, TravelEditRecord>()
  for (const row of rows) {
    if (!row.edited_json) continue // 已恢复为服务器版本
    try {
      edits.set(Number(row.server_id), {
        serverId: Number(row.server_id),
        edited: JSON.parse(row.edited_json),
        baseServerUpdatedAt: row.base_server_updated_at,
        editedAt: row.edited_at
      })
    } catch {
      // 修改内容损坏时按没改过显示，不让整张列表打不开。
    }
  }
  return edits
}

/** 把本地修改叠到登记上。列表、打印、报账都从这里过，三处看到的是同一份。 */
export function applyTravelLocalEdits(result: TravelApplicationListResult): TravelApplicationListResult {
  const edits = readTravelEdits()
  if (!edits.size) return result
  return { ...result, applications: result.applications.map((app) => applyTravelEdit(app, edits.get(Number(app.id)))) }
}

/** 按月份、关键字筛选。必须在叠加本地修改之后做，按服务器上的旧值筛会筛错。 */
export function filterTravelResult(result: TravelApplicationListResult, query: TravelListQuery): TravelApplicationListResult {
  if (!query.month && !query.keyword) return result
  return { ...result, applications: result.applications.filter((app) => matchesTravelQuery(app, query)) }
}

/**
 * 列表：先从服务器完整拉一遍并存进本机副本；服务器连不上就用本机副本，并说明原因。
 * @param fetchAll 不带筛选的完整拉取（由调用方注入，便于测试）
 */
export async function listTravelWithLocalCopy(
  query: TravelListQuery,
  fetchAll: () => Promise<TravelApplicationListResult>
): Promise<TravelApplicationListResult> {
  let base: TravelApplicationListResult
  try {
    const fresh = await fetchAll()
    saveTravelServerSnapshot(fresh)
    base = { ...fresh, source: 'server' }
  } catch (error) {
    const cached = readTravelCachedResult()
    if (!cached.applications.length) throw error
    base = {
      ...cached,
      source: 'cache',
      offlineReason: error instanceof Error ? error.message : String(error)
    }
  }
  return filterTravelResult(applyTravelLocalEdits(base), query)
}

function assertEditable(serverId: number): void {
  const local = sourceAlreadyReimbursed(getDb(), 'travel', serverId)
  if (local?.batchNo) {
    throw new Error(`该差旅登记已进入报账批次 ${local.batchNo}，请先在「已报发票」撤销该批次，再修改登记`)
  }
}

function cachedServerApplication(serverId: number): CacheRow {
  const row = getDb().prepare('SELECT * FROM travel_application_cache WHERE server_id = ?').get(serverId) as CacheRow | undefined
  if (!row) throw new Error('本机没有这条差旅登记的副本，请先刷新列表再修改')
  return row
}

/**
 * 保存本地修改。基准取本机副本里的服务器版本（明细 ID、补助标准从它带出）；
 * 记下当时服务器版本的更新时间，之后服务器再改，列表上会提示。
 */
export function saveTravelEdit(serverId: number, input: TravelEditInput): TravelApplication {
  const id = Number(serverId)
  assertEditable(id)
  const cache = cachedServerApplication(id)
  const server = JSON.parse(cache.payload_json) as TravelApplication
  const edited = normalizeTravelEdit(input, server)
  const editedAt = nowText()
  const db = getDb()
  const existing = db.prepare('SELECT id FROM travel_application_edit WHERE server_id = ?').get(id) as { id: number } | undefined
  if (existing) {
    db.prepare(`UPDATE travel_application_edit
      SET edited_json = ?, base_server_updated_at = ?, edited_at = ?, application_no = ?
      WHERE server_id = ?`).run(JSON.stringify(edited), cache.server_updated_at, editedAt, server.application_no || '', id)
  } else {
    db.prepare(`INSERT INTO travel_application_edit
      (server_id, application_no, edited_json, base_server_updated_at, edited_at, sync_uid)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, server.application_no || '', JSON.stringify(edited), cache.server_updated_at, editedAt, travelEditSyncUid(id))
  }
  return applyTravelEdit(server, { serverId: id, edited, baseServerUpdatedAt: cache.server_updated_at, editedAt })
}

/**
 * 放弃本地修改，恢复服务器版本。
 * 只清空修改内容、不删行：sync_uid 是按登记 ID 固定算的，删了再改会用同一个 sync_uid
 * 重新插入，同步引擎会把版本号从 1 重新数，对方机器就当成冲突。
 */
export function discardTravelEdit(serverId: number): void {
  const id = Number(serverId)
  assertEditable(id)
  getDb().prepare(`UPDATE travel_application_edit SET edited_json = NULL, edited_at = ?
    WHERE server_id = ? AND edited_json IS NOT NULL`).run(nowText(), id)
}

/** 服务器上删掉登记后，本机副本和本地修改一起清掉。 */
export function forgetTravelApplication(serverId: number): void {
  const db = getDb()
  const id = Number(serverId)
  db.transaction(() => {
    db.prepare('DELETE FROM travel_application_edit WHERE server_id = ?').run(id)
    db.prepare('DELETE FROM travel_application_cache WHERE server_id = ?').run(id)
  })()
}
