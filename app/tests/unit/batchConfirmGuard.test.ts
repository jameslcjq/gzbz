import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const state = vi.hoisted(() => ({
  db: null as any,
  dir: '',
  handlers: new Map<string, (...args: any[]) => any>(),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, fn: any) => state.handlers.set(name, fn) },
  shell: {},
}))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/paths', () => ({
  getReimbursementExportDir: () => state.dir,
  getUniqueReimbursementExportPath: (name: string) => join(state.dir, name),
}))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) =>
    ({ unit_code: '019124', unit_name: '测试学校', unit_short: '测试' } as Record<string, string>)[key] || '',
}))

import { setupReimbursementIpc } from '../../src/main/reimbursement/ipc/reimbursement'
import { confirmTravelReimbursement, prepareTravelReimbursement } from '../../src/main/reimbursement/services/travelBatchReimbursementService'
import { listTravelWithLocalCopy, saveTravelEdit } from '../../src/main/reimbursement/services/travelLocalCopyService'

const travelLine = {
  id: 10, application_id: 10, travel_date: '2026-10-01', start_place: '沭阳', end_place: '宿迁',
  purpose: '培训', days: 2, hotel_nights: 1, allowance_standard: 0, allowance_amount: 0, transport_fee: 0,
  hotel_fee: 300, meal_allowance: 200, city_transport_fee: 100, insurance_fee: 0, ticket_fee: 0, meeting_fee: 0,
  line_amount: 600, sort_order: 1,
}

const sampleApp = {
  id: 10, application_no: 'CL202610010001', school_id: 24, unit_name: '测试学校',
  applicant_name: '张三 李四', department: '教务处', transport: '火车', status: 'registered',
  traveler_count: 2, total_days: 2, total_amount: 600, remark: '',
  created_at: '2026-10-01 09:00:00', updated_at: '2026-10-01 09:00:00',
  lines: [{ ...travelLine }],
}

function makeDb() {
  const raw = new DatabaseSync(':memory:')
  const db = {
    prepare: (sql: string) => raw.prepare(sql),
    exec: (sql: string) => raw.exec(sql),
    close: () => raw.close(),
    transaction: (fn: any) => () => {
      raw.exec('BEGIN')
      try {
        const r = fn()
        raw.exec('COMMIT')
        return r
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
  }
  db.exec(`
    CREATE TABLE invoice (
      id INTEGER PRIMARY KEY, invoice_code TEXT, invoice_no TEXT, invoice_date TEXT,
      total_amount REAL, pay_amount REAL, status TEXT DEFAULT '待报销', batch_no TEXT, reimbursement_date TEXT,
      seller_tax_no TEXT, seller_name TEXT, reimbursement_subject TEXT, summary TEXT, dept_eco_class TEXT,
      payee_name TEXT, payee_bank TEXT, payee_account TEXT, reimburser_name TEXT, remark TEXT, notes TEXT DEFAULT '',
      dup_warning_id INTEGER, file_hash TEXT, qr_raw TEXT
    );
    CREATE TABLE account_subject (id INTEGER PRIMARY KEY, name TEXT, default_summary TEXT, dept_eco_class TEXT);
    CREATE TABLE bank_account (id INTEGER PRIMARY KEY, payee_name TEXT, payee_bank TEXT, payee_account TEXT);
    CREATE TABLE app_settings (key TEXT, value TEXT);
    INSERT INTO account_subject (id, name, default_summary, dept_eco_class) VALUES
      (1, '办公费', '支付办公费', '30201'),
      (2, '差旅费', '支付差旅费', '30211'),
      (3, '培训费', '支付培训费', '30216');
    INSERT INTO bank_account (payee_name, payee_bank, payee_account) VALUES
      ('张三', '工行沭阳支行', '62170001'),
      ('王五', '农行沭阳支行', '62280002');
    INSERT INTO invoice (
      id, invoice_no, total_amount, pay_amount, payee_name, payee_bank, payee_account,
      reimburser_name, reimbursement_subject, summary, dept_eco_class
    ) VALUES (
      1, 'INV-001', 1000, 1000, '张三', '工行沭阳支行', '62170001',
      '经办甲', '办公费', '支付办公费', '30201'
    );
  `)
  for (const file of [
    '021_reimbursement_batches.sql',
    '027_reimbursement_batch_push_status.sql',
    '032_invoice_installments.sql',
    '033_reimbursement_source_items.sql',
    '035_travel_application_local.sql',
    '036_travel_local_master.sql',
  ]) {
    db.exec(readFileSync(`src/main/reimbursement/db/migrations/${file}`, 'utf8'))
  }
  return db
}

const call = (name: string, ...args: any[]) => state.handlers.get(`reimbursement:${name}`)!(null, ...args)

beforeEach(() => {
  state.db = makeDb()
  state.dir = mkdtempSync(join(tmpdir(), 'batch-confirm-guard-'))
  state.handlers.clear()
  setupReimbursementIpc()
})

afterEach(() => {
  state.db.close()
  rmSync(state.dir, { recursive: true, force: true })
})

describe('BUG-11 普通发票报账确认防绕过与失效校验', () => {
  it('缺少 generatedFiles / importPath / reportFingerprint 一律拒绝确认', async () => {
    const prepared = await call('prepareBatchPackage', [1], '2026-10-15')
    expect(prepared.success).toBe(true)
    const { batchNo, importPath, reportFingerprint } = prepared.data

    expect((await call('confirmBatch', [1], '2026-10-15', batchNo)).success).toBe(false)
    expect((await call('confirmBatch', [1], '2026-10-15', batchNo, undefined, { reportFingerprint })).success).toBe(false)
    expect((await call('confirmBatch', [1], '2026-10-15', batchNo, undefined, { importPath })).success).toBe(false)
  })

  it('原生成的导入表文件缺失时拒绝确认', async () => {
    const prepared = await call('prepareBatchPackage', [1], '2026-10-15')
    expect(prepared.success).toBe(true)
    const { batchNo, importPath, reportFingerprint } = prepared.data
    unlinkSync(importPath)

    const res = await call('confirmBatch', [1], '2026-10-15', batchNo, undefined, { importPath, reportFingerprint })
    expect(res.success).toBe(false)
    expect(String(res.error)).toContain('重新生成')
  })

  it.each([
    ['金额', "UPDATE invoice SET pay_amount = 800, total_amount = 800 WHERE id = 1"],
    ['收款人', "UPDATE invoice SET payee_name = '王五' WHERE id = 1"],
    ['开户行', "UPDATE invoice SET payee_bank = '建行沭阳支行' WHERE id = 1"],
    ['银行账号', "UPDATE invoice SET payee_account = '62279999' WHERE id = 1"],
    ['记账科目', "UPDATE invoice SET reimbursement_subject = '差旅费', dept_eco_class = '30211' WHERE id = 1"],
    ['经办人', "UPDATE invoice SET reimburser_name = '经办乙' WHERE id = 1"],
  ])('生成后修改%s，确认报账必须拒绝', async (_label, sql) => {
    const prepared = await call('prepareBatchPackage', [1], '2026-10-15')
    const { batchNo, importPath, reportFingerprint } = prepared.data
    state.db.exec(sql)

    const res = await call('confirmBatch', [1], '2026-10-15', batchNo, undefined, { importPath, reportFingerprint })
    expect(res.success).toBe(false)
    expect(String(res.error)).toContain('重新生成')
  })

  it('生成后修改报账日期，确认报账必须拒绝', async () => {
    const prepared = await call('prepareBatchPackage', [1], '2026-10-15')
    const { batchNo, importPath, reportFingerprint } = prepared.data

    const res = await call('confirmBatch', [1], '2026-10-16', batchNo, undefined, { importPath, reportFingerprint })
    expect(res.success).toBe(false)
    expect(String(res.error)).toContain('重新生成')
  })
})

describe('BUG-11 差旅报账确认防绕过与失效校验', () => {
  async function seedTravel() {
    await listTravelWithLocalCopy({}, async () => ({
      applications: [JSON.parse(JSON.stringify(sampleApp))],
      settingsBySchool: { 24: { reimbursementSubject: '差旅费' } },
    }))
  }

  it('缺少 importPath / reportFingerprint 或导入表文件缺失时一律拒绝确认（不得静默重建）', async () => {
    await seedTravel()
    const pkg = await prepareTravelReimbursement([10], '2026-10-15')
    await expect(confirmTravelReimbursement([10], '2026-10-15', pkg.batchNo)).rejects.toThrow('重新生成')
    await expect(
      confirmTravelReimbursement([10], '2026-10-15', pkg.batchNo, { reportFingerprint: pkg.reportFingerprint })
    ).rejects.toThrow('重新生成')
    await expect(
      confirmTravelReimbursement([10], '2026-10-15', pkg.batchNo, { importPath: pkg.importPath })
    ).rejects.toThrow('重新生成')

    unlinkSync(pkg.importPath)
    await expect(
      confirmTravelReimbursement([10], '2026-10-15', pkg.batchNo, {
        importPath: pkg.importPath,
        reportFingerprint: pkg.reportFingerprint,
      })
    ).rejects.toThrow('重新生成')
  })

  it('生成后仅修改行程明细（日期/地点/事由，总金额不变）、收款人、银行账号、科目或日期，均必须拒绝确认', async () => {
    await seedTravel()
    const pkg = await prepareTravelReimbursement([10], '2026-10-15')
    const gen = { importPath: pkg.importPath, reportFingerprint: pkg.reportFingerprint }

    // 修改报账日期
    await expect(confirmTravelReimbursement([10], '2026-10-16', pkg.batchNo, gen)).rejects.toThrow('重新生成')

    // 修改记账科目
    await expect(
      confirmTravelReimbursement([10], '2026-10-15', pkg.batchNo, gen, { 10: '培训费' })
    ).rejects.toThrow('重新生成')

    // 仅修改行程地点/事由（总金额仍为 600）
    saveTravelEdit(10, {
      applicant_name: '张三 李四',
      department: '教务处',
      transport: '火车',
      traveler_count: 2,
      remark: '',
      lines: [{ ...travelLine, end_place: '南京', purpose: '教研' }],
    })
    await expect(confirmTravelReimbursement([10], '2026-10-15', pkg.batchNo, gen)).rejects.toThrow('重新生成')

    // 重新生成后修改银行账号，必须再次拦截
    const pkg2 = await prepareTravelReimbursement([10], '2026-10-15')
    state.db.exec("UPDATE bank_account SET payee_account = '62179999' WHERE payee_name = '张三'")
    await expect(
      confirmTravelReimbursement([10], '2026-10-15', pkg2.batchNo, {
        importPath: pkg2.importPath,
        reportFingerprint: pkg2.reportFingerprint,
      })
    ).rejects.toThrow('重新生成')
  })
})
