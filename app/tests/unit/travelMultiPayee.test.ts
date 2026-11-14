import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const state = vi.hoisted(() => ({ db: null as any, dir: '', apps: [] as any[] }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getReimbursementExportDir: () => state.dir, getUniqueReimbursementExportPath: (name: string) => require('node:path').join(state.dir, name) }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) => ({ unit_code: '019124', unit_name: '测试学校', unit_short: '测试' } as Record<string, string>)[key] || ''
}))
vi.mock('../../src/main/services/travel-reimbursement/travelReimbursementService', () => ({
  listTravelApplications: async () => ({ applications: state.apps, settingsBySchool: { 1: { reimbursementSubject: '差旅费' } } }),
  deleteTravelApplication: async () => ({ ok: true })
}))

import { saveTravelServerSnapshot } from '../../src/main/reimbursement/services/travelLocalCopyService'
import { prepareTravelReimbursement, splitTravelPayee } from '../../src/main/reimbursement/services/travelBatchReimbursementService'

function makeDb() {
  const raw = new DatabaseSync(':memory:')
  const db = { prepare: (sql: string) => raw.prepare(sql), exec: (sql: string) => raw.exec(sql), close: () => raw.close(),
    transaction: (fn: any) => () => { raw.exec('BEGIN'); try { const r = fn(); raw.exec('COMMIT'); return r } catch (e) { raw.exec('ROLLBACK'); throw e } } }
  db.exec(`CREATE TABLE invoice (id INTEGER PRIMARY KEY, batch_no TEXT, reimbursement_date TEXT, reimbursement_entries TEXT DEFAULT '[]');
    CREATE TABLE account_subject (id INTEGER PRIMARY KEY, name TEXT, default_summary TEXT, dept_eco_class TEXT);
    CREATE TABLE bank_account (id INTEGER PRIMARY KEY, payee_name TEXT, payee_bank TEXT, payee_account TEXT, directory_state TEXT DEFAULT 'active',directory_conflict INTEGER DEFAULT 0);
    INSERT INTO account_subject (id, name, default_summary, dept_eco_class) VALUES (1, '差旅费', '支付差旅费', '30211');`)
  db.exec(readFileSync('src/main/reimbursement/db/migrations/021_reimbursement_batches.sql', 'utf8'))
  db.exec(readFileSync('src/main/reimbursement/db/migrations/027_reimbursement_batch_push_status.sql', 'utf8'))
  db.exec(readFileSync('src/main/reimbursement/db/migrations/033_reimbursement_source_items.sql', 'utf8'))
  db.exec(readFileSync('src/main/reimbursement/db/migrations/035_travel_application_local.sql', 'utf8'))
  db.exec(readFileSync('src/main/reimbursement/db/migrations/036_travel_local_master.sql', 'utf8'))
  return db
}

const app = (id: number, applicant: string) => ({
  id, application_no: `CL20260922000${id}`, school_id: 1, unit_name: '测试学校', applicant_name: applicant,
  status: 'registered', total_amount: 1800, remark: ''
})

beforeEach(() => {
  state.db = makeDb()
  state.dir = mkdtempSync(join(tmpdir(), 'travel-payee-'))
})
afterEach(() => {
  state.db.close()
  rmSync(state.dir, { recursive: true, force: true })
})

// 回测发现：多人出差时「申请人」一格写着全部出差人，整格当收款人去匹配银行账号永远匹配不上，
// 补录后导入表的收款账户名称是几个人名连在一起。业务规则定为整笔付给第一个人。
describe('多人出差整笔付给第一个人', () => {
  it('空格、中文逗号、顿号分隔都能拆出第一个人', () => {
    expect(splitTravelPayee('张三 李四 王五')).toEqual({ payeeName: '张三', companions: ['李四', '王五'] })
    expect(splitTravelPayee('张三，李四，王五')).toEqual({ payeeName: '张三', companions: ['李四', '王五'] })
    expect(splitTravelPayee('张三、李四')).toEqual({ payeeName: '张三', companions: ['李四'] })
    expect(splitTravelPayee(' 张三 ')).toEqual({ payeeName: '张三', companions: [] })
    expect(splitTravelPayee('')).toEqual({ payeeName: '', companions: [] })
  })

  it('缺银行信息时只要求补第一个人，不再出现几个人名连在一起的"收款人"', async () => {
    state.apps = [app(1, '张三 李四 王五 赵六')]
    saveTravelServerSnapshot({ applications: state.apps, settingsBySchool: { 1: { reimbursementSubject: '差旅费' } } })
    const res = await prepareTravelReimbursement([1], '2026-10-07')
    expect(res.needsBankInfo).toBe(true)
    expect(res.missingBanks.map((one: any) => one.payeeName)).toEqual(['张三'])
  })

  it('第一个人有银行账号时，导入表收款人是他，同行人记进备注', async () => {
    state.db.exec(`INSERT INTO bank_account (payee_name, payee_bank, payee_account) VALUES ('张三', '工行沭阳支行', '6217001')`)
    state.apps = [app(1, '张三，李四，王五')]
    saveTravelServerSnapshot({ applications: state.apps, settingsBySchool: { 1: { reimbursementSubject: '差旅费' } } })
    const res = await prepareTravelReimbursement([1], '2026-10-07')
    expect(res.errors).toEqual([])
    expect(res.detailRows[0]).toMatchObject({ payeeName: '张三', payeeAccount: '6217001', amount: 1800, remark: '同行：李四、王五' })
    expect(res.importRows[0]['*收款账户名称']).toBe('张三')
    expect(res.importRows[0]['*收款账户账号']).toBe('6217001')
  })
})
