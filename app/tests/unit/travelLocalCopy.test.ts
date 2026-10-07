import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const state = vi.hoisted(() => ({ db: null as any, dir: '', server: null as any, fail: '' }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getReimbursementExportDir: () => state.dir }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) => ({ unit_code: '019124', unit_name: '测试学校', unit_short: '测试' } as Record<string, string>)[key] || ''
}))
vi.mock('../../src/main/services/travel-reimbursement/travelReimbursementService', () => ({
  listTravelApplications: async () => {
    if (state.fail) throw new Error(state.fail)
    return JSON.parse(JSON.stringify(state.server))
  },
  deleteTravelApplication: async (id: number) => ({ id, application_no: `CL${id}` })
}))

import {
  applyTravelEdit,
  matchesTravelQuery,
  normalizeTravelEdit,
  travelEditSyncUid
} from '../../src/shared/travelLocalEdit'
import {
  discardTravelEdit,
  listTravelWithLocalCopy,
  saveTravelEdit
} from '../../src/main/reimbursement/services/travelLocalCopyService'
import { prepareTravelReimbursement, removeTravelApplication } from '../../src/main/reimbursement/services/travelBatchReimbursementService'
import { listTravelApplications } from '../../src/main/services/travel-reimbursement/travelReimbursementService'
import { saveSourceReimbursementItem } from '../../src/main/reimbursement/services/sourceReimbursementService'

// 塘沟高中 CL202609220001（#4）的真实登记，2026-10-06 自服务器只读快照取出。
const realLine = {
  id: 4, application_id: 4, travel_date: '2026-09-17', start_place: '江苏省 宿迁市 沭阳县', end_place: '江苏省 盐城市',
  purpose: '校际交流', days: 2, hotel_nights: 1, allowance_standard: 0, allowance_amount: 0, transport_fee: 0,
  hotel_fee: 360, meal_allowance: 800, city_transport_fee: 640, insurance_fee: 0, ticket_fee: 0, meeting_fee: 0,
  line_amount: 1800, sort_order: 1
}
const app = (id: number, extra: Record<string, unknown> = {}) => ({
  id, application_no: `CL20260922000${id}`, school_id: 24, unit_name: '测试学校', applicant_name: '卢其胜 李毅 单建昌 陈远航',
  department: '高三', transport: '小汽车', status: 'registered', traveler_count: 4, total_days: 2, total_amount: 1800,
  remark: '', created_at: `2026-09-22 09:3${id}:00`, updated_at: '2026-10-07 19:08:18',
  lines: [{ ...realLine, id, application_id: id }], ...extra
})
const editInput = (overrides: Record<string, unknown> = {}) => ({
  applicant_name: '李毅 卢其胜', department: '高三', transport: '小汽车', traveler_count: 4, remark: '',
  lines: [{ ...realLine, hotel_fee: 400 }], ...overrides
})

function makeDb() {
  const raw = new DatabaseSync(':memory:')
  const db = { prepare: (sql: string) => raw.prepare(sql), exec: (sql: string) => raw.exec(sql), close: () => raw.close(),
    transaction: (fn: any) => () => { raw.exec('BEGIN'); try { const r = fn(); raw.exec('COMMIT'); return r } catch (e) { raw.exec('ROLLBACK'); throw e } } }
  db.exec(`CREATE TABLE invoice (id INTEGER PRIMARY KEY, batch_no TEXT, reimbursement_date TEXT, reimbursement_entries TEXT DEFAULT '[]');
    CREATE TABLE account_subject (id INTEGER PRIMARY KEY, name TEXT, default_summary TEXT, dept_eco_class TEXT);
    CREATE TABLE bank_account (id INTEGER PRIMARY KEY, payee_name TEXT, payee_bank TEXT, payee_account TEXT);
    INSERT INTO account_subject (id, name, default_summary, dept_eco_class) VALUES (1, '差旅费', '支付差旅费', '30211');
    INSERT INTO bank_account (payee_name, payee_bank, payee_account) VALUES ('卢其胜', '工行', '6217001'), ('李毅', '工行', '6215002');`)
  for (const file of ['021_reimbursement_batches.sql', '027_reimbursement_batch_push_status.sql', '033_reimbursement_source_items.sql', '035_travel_application_local.sql']) {
    db.exec(readFileSync(`src/main/reimbursement/db/migrations/${file}`, 'utf8'))
  }
  return db
}

const settings = { 24: { reimbursementSubject: '差旅费' } }
const list = (query = {}) => listTravelWithLocalCopy(query, () => listTravelApplications({}))

beforeEach(() => {
  state.db = makeDb()
  state.dir = mkdtempSync(join(tmpdir(), 'travel-local-'))
  state.fail = ''
  state.server = { applications: [app(4), app(5, { applicant_name: '卢其胜 姚惠文 沈少峰', total_amount: 450 })], settingsBySchool: settings }
})
afterEach(() => {
  state.db.close()
  rmSync(state.dir, { recursive: true, force: true })
})

describe('本地修改的计算口径与差旅系统一致', () => {
  it('真实登记原样提交，算出的金额与服务器存的一致', () => {
    const content = normalizeTravelEdit({ ...editInput(), applicant_name: '卢其胜', lines: [realLine] }, app(4) as any)
    expect(content.lines[0].line_amount).toBe(1800)
    expect(content.total_amount).toBe(1800)
    expect(content.total_days).toBe(2)
  })

  it('改住宿费后行程合计与总额跟着重算；每日补助按原登记标准', () => {
    const content = normalizeTravelEdit(editInput({ lines: [{ ...realLine, hotel_fee: 400, allowance_standard: undefined, days: 2 }] }), app(4, { lines: [{ ...realLine, allowance_standard: 40 }] }) as any)
    expect(content.lines[0].allowance_amount).toBe(80)
    expect(content.lines[0].line_amount).toBe(80 + 400 + 800 + 640)
    expect(content.total_amount).toBe(1920)
  })

  it('缺事由、天数为 0、金额为负都拒绝，口径与服务端校验一致', () => {
    expect(() => normalizeTravelEdit(editInput({ lines: [{ ...realLine, purpose: '' }] }), app(4) as any)).toThrow('缺少事由')
    expect(() => normalizeTravelEdit(editInput({ lines: [{ ...realLine, days: 0 }] }), app(4) as any)).toThrow('天数必须大于0')
    expect(() => normalizeTravelEdit(editInput({ lines: [{ ...realLine, hotel_fee: -1 }] }), app(4) as any)).toThrow('不能为负数')
    expect(() => normalizeTravelEdit(editInput({ applicant_name: ' ' }), app(4) as any)).toThrow('缺少出差人')
  })

  it('sync_uid 由登记 ID 固定算出，两台机器算出来是同一个', () => {
    expect(travelEditSyncUid(4)).toBe(travelEditSyncUid(4))
    expect(travelEditSyncUid(4)).not.toBe(travelEditSyncUid(5))
    expect(travelEditSyncUid(4)).toMatch(/^[0-9a-f]{32}$/)
  })

  it('筛选按合并后的值：改了出差日期后按新月份能筛到', () => {
    const merged = applyTravelEdit(app(4) as any, {
      serverId: 4, editedAt: '', baseServerUpdatedAt: null,
      edited: normalizeTravelEdit(editInput({ lines: [{ ...realLine, travel_date: '2026-08-30' }] }), app(4) as any)
    })
    expect(matchesTravelQuery(merged, { month: '2026-08' })).toBe(true)
    expect(matchesTravelQuery(merged, { month: '2026-09' })).toBe(false)
    expect(matchesTravelQuery(merged, { keyword: '李毅' })).toBe(true)
  })
})

describe('差旅登记本地副本', () => {
  it('拉取后存进本机副本；服务器连不上时用副本，并说明原因', async () => {
    expect((await list()).source).toBe('server')
    state.fail = '无法连接授权中心'
    const offline = await list()
    expect(offline.source).toBe('cache')
    expect(offline.offlineReason).toContain('无法连接授权中心')
    expect(offline.applications.map(a => a.id)).toEqual([5, 4])
    expect(offline.settingsBySchool[24]).toEqual(settings[24])
  })

  it('本机从没拉到过时，连不上就照实报错，不给一张空列表', async () => {
    state.fail = '无法连接授权中心'
    await expect(list()).rejects.toThrow('无法连接授权中心')
  })

  it('服务器上删掉的登记，下次完整拉取后从副本里移除', async () => {
    await list()
    state.server.applications = [app(5)]
    await list()
    state.fail = 'x'
    expect((await list()).applications.map(a => a.id)).toEqual([5])
  })
})

describe('差旅登记本地修改', () => {
  it('保存后列表、筛选、离线副本都显示改后的；服务器原登记不动', async () => {
    await list()
    const saved = saveTravelEdit(4, editInput())
    expect(saved).toMatchObject({ applicant_name: '李毅 卢其胜', total_amount: 1840, local_edited: true, server_changed_since_edit: false })
    const online = await list({ keyword: '李毅' })
    expect(online.applications.map(a => a.id)).toEqual([4])
    expect(online.applications[0].lines[0].hotel_fee).toBe(400)
    expect(state.server.applications[0].total_amount).toBe(1800)
    state.fail = 'x'
    expect((await list()).applications.find(a => a.id === 4)!.total_amount).toBe(1840)
  })

  it('再改一次是更新同一行，sync_uid 固定不变', async () => {
    await list()
    saveTravelEdit(4, editInput())
    saveTravelEdit(4, editInput({ remark: '第二次' }))
    const rows = state.db.prepare('SELECT * FROM travel_application_edit').all()
    expect(rows).toHaveLength(1)
    expect(rows[0].sync_uid).toBe(travelEditSyncUid(4))
    expect(JSON.parse(rows[0].edited_json).remark).toBe('第二次')
  })

  it('服务器在本地修改之后又改过，列表上标出来', async () => {
    await list()
    saveTravelEdit(4, editInput())
    state.server.applications[0].updated_at = '2026-10-08 08:00:00'
    expect((await list()).applications.find(a => a.id === 4)!.server_changed_since_edit).toBe(true)
  })

  it('恢复服务器版本：删掉本地修改，回到服务器的金额', async () => {
    await list()
    saveTravelEdit(4, editInput())
    discardTravelEdit(4)
    const restored = (await list()).applications.find(a => a.id === 4)!
    expect(restored.total_amount).toBe(1800)
    expect(restored.local_edited).toBeUndefined()
    // 只清空内容、不删行：同一个 sync_uid 删了再插会被对方当冲突（见同步回归脚本）。
    const row = state.db.prepare('SELECT edited_json, sync_uid FROM travel_application_edit WHERE server_id = 4').get()
    expect(row).toMatchObject({ edited_json: null, sync_uid: travelEditSyncUid(4) })
    saveTravelEdit(4, editInput())
    expect(state.db.prepare('SELECT COUNT(*) n FROM travel_application_edit').get().n).toBe(1)
    expect((await list()).applications.find(a => a.id === 4)!.total_amount).toBe(1840)
  })

  it('没拉到过的登记不能改', () => {
    expect(() => saveTravelEdit(4, editInput())).toThrow('请先刷新列表')
  })

  it('已进有效报账批次的登记不能改、也不能恢复', async () => {
    await list()
    saveTravelEdit(4, editInput())
    saveSourceReimbursementItem(state.db, {
      batchNo: 'T1', date: '2026-10-07', sourceType: 'travel', sourceId: 4, sourceNo: 'CL4', payeeName: '李毅', amount: 1840,
      payeeBank: '工行', payeeAccount: '6215002', reimbursementSubject: '差旅费', summary: '支付差旅费', deptEcoClass: '30211', remark: ''
    })
    expect(() => saveTravelEdit(4, editInput())).toThrow('已进入报账批次 T1')
    expect(() => discardTravelEdit(4)).toThrow('已进入报账批次 T1')
  })

  it('报账用改后的金额和收款人，与打印出来的单据一致', async () => {
    await list()
    saveTravelEdit(4, editInput())
    const pkg = await prepareTravelReimbursement([4], '2026-10-07')
    expect(pkg.errors).toEqual([])
    expect(pkg.detailRows[0]).toMatchObject({ payeeName: '李毅', amount: 1840, payeeAccount: '6215002' })
  })

  it('报账不退回本机副本：服务器连不上就不能报，免得报掉服务器上已删的登记', async () => {
    await list()
    state.fail = '无法连接授权中心'
    await expect(prepareTravelReimbursement([4], '2026-10-07')).rejects.toThrow('无法连接授权中心')
  })

  it('删除登记后本机副本和本地修改一起清掉', async () => {
    await list()
    saveTravelEdit(4, editInput())
    await removeTravelApplication(4)
    expect(state.db.prepare('SELECT COUNT(*) n FROM travel_application_edit').get().n).toBe(0)
    expect(state.db.prepare('SELECT COUNT(*) n FROM travel_application_cache WHERE server_id = 4').get().n).toBe(0)
  })
})
