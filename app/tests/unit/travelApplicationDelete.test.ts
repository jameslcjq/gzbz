import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
const state = vi.hoisted(() => ({ db: null as any, activeBatch: '' }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/services/sourceReimbursementService', () => ({
  sourceAlreadyReimbursed: () => state.activeBatch ? { batchNo: state.activeBatch } : null
}))
import { readTravelCachedResult, saveTravelServerSnapshot, voidTravelApplication } from '../../src/main/reimbursement/services/travelLocalCopyService'
import { travelEditSyncUid } from '../../src/shared/travelLocalEdit'
beforeEach(() => {
  const raw = new DatabaseSync(':memory:')
  state.db = { prepare: (sql: string) => raw.prepare(sql), transaction: (fn: () => any) => () => {
    raw.exec('BEGIN'); try { const result = fn(); raw.exec('COMMIT'); return result } catch (error) { raw.exec('ROLLBACK'); throw error }
  }, close: () => raw.close() }
  for (const file of ['035_travel_application_local.sql', '036_travel_local_master.sql']) raw.exec(readFileSync(`src/main/reimbursement/db/migrations/${file}`, 'utf8'))
  state.activeBatch = ''
  saveTravelServerSnapshot({ applications: [{ id: 7, application_no: 'CL7', applicant_name: '测试人员', unit_name: '测试学校', school_id: 1,
    status: 'registered', total_days: 1, total_amount: 120, created_at: '2026-10-08', updated_at: '2026-10-08', lines: [] }], settingsBySchool: {} })
})
afterEach(() => state.db.close())
describe('本地整单作废', () => {
  it('升级即将旧缓存补入同步主本，保留已有修改和同步身份', () => {
    const old = new DatabaseSync(':memory:')
    try {
      old.exec(readFileSync('src/main/reimbursement/db/migrations/035_travel_application_local.sql', 'utf8'))
      for (const id of [4, 5]) old.prepare(`INSERT INTO travel_application_cache
        (server_id, application_no, payload_json, settings_json, pulled_at) VALUES (?, ?, ?, ?, '2026-10-07')`)
        .run(id, `CL${id}`, JSON.stringify({ id, applicant_name: '原姓名' }), '{"reimbursementSubject":"差旅费"}')
      old.prepare(`INSERT INTO travel_application_edit (server_id, application_no, edited_json, edited_at, sync_uid)
        VALUES (4, 'CL4', '{"applicant_name":"已修改"}', '2026-10-07', ?)`).run(travelEditSyncUid(4))
      old.exec(readFileSync('src/main/reimbursement/db/migrations/036_travel_local_master.sql', 'utf8'))
      const edited = old.prepare('SELECT * FROM travel_application_edit WHERE server_id = 4').get()!
      expect(JSON.parse(String(edited.registration_json)).applicant_name).toBe('原姓名')
      expect(JSON.parse(String(edited.edited_json)).applicant_name).toBe('已修改')
      expect(edited.sync_uid).toBe(travelEditSyncUid(4))
      const received = old.prepare('SELECT * FROM travel_application_edit WHERE server_id = 5').get()!
      expect(received.sync_uid).toBe(travelEditSyncUid(5))
      expect(JSON.parse(String(received.settings_json)).reimbursementSubject).toBe('差旅费')
    } finally { old.close() }
  })
  it('保留原件，标注作废，重新接收网页原件不会复活', () => {
    const original = readTravelCachedResult()
    expect(voidTravelApplication(7)).toMatchObject({ id: 7, application_no: 'CL7', total_amount: 120 })
    saveTravelServerSnapshot(original)
    expect(readTravelCachedResult().applications[0]).toMatchObject({ status: 'voided', total_amount: 120 })
    expect(state.db.prepare('SELECT registration_json FROM travel_application_edit WHERE server_id = 7').get().registration_json).toContain('测试人员')
  })
  it('有效报账批次阻止作废，原记录不变', () => {
    state.activeBatch = 'T20261008'
    expect(() => voidTravelApplication(7)).toThrow('撤销该批次')
    expect(readTravelCachedResult().applications[0].status).toBe('registered')
  })
  it('未知登记不得作废', () => expect(() => voidTravelApplication(999)).toThrow('本机没有'))
})
