// 网页接收登记；接收后的原件、修改、作废状态由本地管理并同步。
import type { TravelApplication, TravelApplicationDeleteResult, TravelApplicationListResult, TravelListQuery, TravelSchoolSettings } from '../../../shared/travelReimbursement'
import { applyTravelEdit, matchesTravelQuery, normalizeTravelEdit, travelEditSyncUid, type TravelEditInput } from '../../../shared/travelLocalEdit'
import { getDb } from '../db/client'
import { sourceAlreadyReimbursed } from './sourceReimbursementService'

type MasterRow = {
  server_id: number; registration_json: string | null; settings_json: string | null
  edited_json: string | null; base_server_updated_at: string | null; edited_at: string; voided_at: string | null
}
function nowText(): string { return new Date().toISOString() }

/** 只接收一次；补旧记录原件时不覆盖本地修改或作废状态。 */
function receiveRegistration(app: TravelApplication, settings?: TravelSchoolSettings): void {
  const id = Number(app.id)
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('差旅登记编号无效，无法接收')
  const db = getDb()
  const existing = db.prepare('SELECT registration_json FROM travel_application_edit WHERE server_id = ?').get(id) as MasterRow | undefined
  if (existing?.registration_json) return
  const payload = JSON.stringify(app), settingsJson = JSON.stringify(settings ?? {})
  if (existing) {
    db.prepare('UPDATE travel_application_edit SET registration_json = ?, settings_json = ? WHERE server_id = ?').run(payload, settingsJson, id)
  } else {
    db.prepare(`INSERT INTO travel_application_edit
      (server_id, application_no, registration_json, settings_json, base_server_updated_at, edited_at, sync_uid)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, app.application_no || '', payload, settingsJson,
        app.updated_at || null, app.created_at || nowText(), travelEditSyncUid(id))
  }
}

/** 升级先承接旧副本，避免第一次联网覆盖此前收到的登记。 */
function receiveLegacyCache(): void {
  const db = getDb()
  const rows = db.prepare(`SELECT c.payload_json, c.settings_json FROM travel_application_cache c
    LEFT JOIN travel_application_edit e ON e.server_id = c.server_id
    WHERE e.registration_json IS NULL`).all() as Array<{ payload_json: string; settings_json: string | null }>
  // 由调用方管理事务，避免旧版数据库适配器不支持嵌套事务。
  for (const row of rows) receiveRegistration(JSON.parse(row.payload_json), row.settings_json ? JSON.parse(row.settings_json) : {})
}

/** 刷新只接收新登记；网页修改、删除均不覆盖主本。cache 仍只是传输缓存。 */
export function saveTravelServerSnapshot(result: TravelApplicationListResult): void {
  const db = getDb()
  db.transaction(() => {
    receiveLegacyCache()
    const upsert = db.prepare(`INSERT INTO travel_application_cache
      (server_id, school_id, application_no, server_updated_at, payload_json, settings_json, pulled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(server_id) DO UPDATE SET payload_json = excluded.payload_json,
        settings_json = excluded.settings_json, server_updated_at = excluded.server_updated_at, pulled_at = excluded.pulled_at`)
    for (const app of result.applications) {
      const settings = app.school_id == null ? {} : result.settingsBySchool?.[String(app.school_id)]
      receiveRegistration(app, settings)
      upsert.run(app.id, app.school_id ?? null, app.application_no || '', app.updated_at || null,
        JSON.stringify(app), JSON.stringify(settings ?? {}), nowText())
    }
  })()
}

/** 业务读取只认本地主本，对端同步的登记无需再次联网。 */
export function readTravelCachedResult(): TravelApplicationListResult & { cachePulledAt?: string } {
  getDb().transaction(receiveLegacyCache)()
  const rows = getDb().prepare('SELECT * FROM travel_application_edit ORDER BY server_id DESC').all() as MasterRow[]
  const applications: TravelApplication[] = [], settingsBySchool: Record<string, TravelSchoolSettings> = {}
  for (const row of rows) {
    if (!row.registration_json) throw new Error(`差旅登记 ${row.server_id} 缺少填报原件，请联网刷新接收原件后重试`)
    let app: TravelApplication
    try {
      app = JSON.parse(row.registration_json)
      const original = app
      if (row.edited_json) app = applyTravelEdit(app, { serverId: row.server_id, edited: JSON.parse(row.edited_json),
        baseServerUpdatedAt: row.base_server_updated_at, editedAt: row.edited_at })
      if (row.edited_json) app.registration_original = original
      if (app.school_id != null && row.settings_json && !settingsBySchool[String(app.school_id)]) {
        settingsBySchool[String(app.school_id)] = JSON.parse(row.settings_json)
      }
    } catch {
      throw new Error(`差旅登记 ${row.server_id} 的本地内容损坏，请恢复备份，不能退回网页旧值`)
    }
    if (row.voided_at) { app.status = 'voided'; app.voided_at = row.voided_at }
    applications.push(app)
  }
  applications.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || Number(b.id) - Number(a.id))
  const pulled = getDb().prepare('SELECT MAX(pulled_at) AS at FROM travel_application_cache').get() as { at?: string }
  return { applications, settingsBySchool, cachePulledAt: pulled?.at }
}

export function filterTravelResult(result: TravelApplicationListResult, query: TravelListQuery): TravelApplicationListResult {
  return { ...result, applications: result.applications.filter(app => matchesTravelQuery(app, query)) }
}

export async function listTravelWithLocalCopy(query: TravelListQuery, fetchAll: () => Promise<TravelApplicationListResult>): Promise<TravelApplicationListResult> {
  let fresh: TravelApplicationListResult | undefined, offlineReason: string | undefined
  // 仅网络失败降级；保存失败、主本损坏必须报错。
  try { fresh = await fetchAll() } catch (error) { offlineReason = error instanceof Error ? error.message : String(error) }
  if (fresh) saveTravelServerSnapshot(fresh)
  const local = readTravelCachedResult()
  if (!fresh && !local.applications.length) throw new Error(offlineReason || '本机尚未接收差旅登记')
  return filterTravelResult({ ...local, source: fresh ? 'server' : 'cache', offlineReason }, query)
}

function masterRecord(id: number): MasterRow {
  getDb().transaction(receiveLegacyCache)()
  const row = getDb().prepare('SELECT * FROM travel_application_edit WHERE server_id = ?').get(id) as MasterRow | undefined
  if (!row?.registration_json) throw new Error('本机没有这条差旅登记，请先刷新列表接收登记')
  return row
}
function assertEditable(id: number): MasterRow {
  const local = sourceAlreadyReimbursed(getDb(), 'travel', id)
  if (local?.batchNo) throw new Error(`该差旅登记已进入报账批次 ${local.batchNo}，请先在「已报发票」撤销该批次，再修改或作废登记`)
  const row = masterRecord(id)
  if (row.voided_at) throw new Error('该差旅登记已作废，不能修改或报账')
  return row
}
export function saveTravelEdit(serverId: number, input: TravelEditInput): TravelApplication {
  const id = Number(serverId), row = assertEditable(id)
  const original = JSON.parse(row.registration_json!) as TravelApplication
  const base = row.edited_json ? { ...original, ...JSON.parse(row.edited_json) } : original
  const edited = normalizeTravelEdit(input, base), editedAt = nowText()
  getDb().prepare('UPDATE travel_application_edit SET edited_json = ?, edited_at = ? WHERE server_id = ?').run(JSON.stringify(edited), editedAt, id)
  return { ...applyTravelEdit(original, { serverId: id, edited, baseServerUpdatedAt: original.updated_at, editedAt }), registration_original: original }
}
/** 恢复收到时的填报原件，不恢复网页后来的版本。 */
export function discardTravelEdit(serverId: number): void {
  const id = Number(serverId)
  assertEditable(id)
  getDb().prepare('UPDATE travel_application_edit SET edited_json = NULL, edited_at = ? WHERE server_id = ? AND edited_json IS NOT NULL').run(nowText(), id)
}
/** 整条作废保留原件和修改内容，并同步作废状态，网页刷新不会复活。 */
export function voidTravelApplication(serverId: number): TravelApplicationDeleteResult {
  const id = Number(serverId), row = assertEditable(id)
  const original = JSON.parse(row.registration_json!) as TravelApplication
  const current = row.edited_json ? { ...original, ...JSON.parse(row.edited_json) } : original
  const at = nowText()
  getDb().prepare('UPDATE travel_application_edit SET voided_at = ?, edited_at = ? WHERE server_id = ?').run(at, at, id)
  return { id, application_no: current.application_no, applicant_name: current.applicant_name,
    unit_name: current.unit_name, total_amount: current.total_amount, deleted_at: at }
}
