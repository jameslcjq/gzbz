import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { temporaryPayrollOutputFixture } from '../fixtures/temporaryPayrollLedgerOutput'

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined, appVersion: '2.6.52' }))
vi.mock('electron', () => ({
  app: { isPackaged: true, getName: () => 'temporary-ledger-sync-test', getVersion: () => state.appVersion, getPath: () => '/tmp' },
  dialog: {}
}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (db: DatabaseSync, sql: string, params: unknown[] = []) => db.prepare(sql).all(...params as []),
  get: async (db: DatabaseSync, sql: string, params: unknown[] = []) => db.prepare(sql).get(...params as []),
  run: async (db: DatabaseSync, sql: string, params: unknown[] = []) => { db.prepare(sql).run(...params as []) },
  exec: async (db: DatabaseSync, sql: string) => { db.exec(sql) },
  runWithLastId: async (db: DatabaseSync, sql: string, params: unknown[] = []) => {
    const result = db.prepare(sql).run(...params as [])
    return { lastId: Number(result.lastInsertRowid), changes: Number(result.changes) }
  }
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: 'TEST-SYNC', unitFullName: '虚构同步学校', hasTemporaryStaff: true })
}))
vi.mock('../../src/main/services/historySalary', () => ({ historyUnitKey: (code: string, name: string) => `${code}|${name}` }))
vi.mock('../../src/main/services/localSalaryCycle', () => ({ resolveCurrentSalaryPeriod: async () => ({ year: 2026, month: 10 }) }))
vi.mock('../../src/main/services/monthly-payroll/integratedPayroll', () => ({ loadIntegratedRows: async () => [] }))
vi.mock('../../src/main/reimbursement/services/mobileSyncServer', () => ({
  pauseMobileSyncServerForDatabaseWork: async () => async () => {}
}))

import { ensureHistorySalarySchema } from '../../src/main/db/historySalarySchema'
import { ensureTemporaryPayrollSchema } from '../../src/main/db/temporaryPayrollSchema'
import { ensureSyncSchema } from '../../src/main/services/sync/syncSchema'
import { ensureSyncTableRegistry } from '../../src/main/services/sync/syncRegistryStore'
import { getLocalSyncIdentity } from '../../src/main/services/sync/syncIdentity'
import { readSyncPackage } from '../../src/main/services/sync/syncPackageFile'
import {
  createUnifiedSyncInitialPackage, importUnifiedSyncInitialPackage,
  initializeUnifiedSyncRuntime, performUnifiedSync
} from '../../src/main/services/sync/syncEngine'
import { getTemporaryPayrollLedger, saveTemporaryPayrollLedger } from '../../src/main/services/temporary-payroll/temporaryPayrollLedgerService'
import type { TemporaryPayrollLedger } from '../../src/shared/temporaryPayrollLedger'

let a: DatabaseSync, b: DatabaseSync, root: string, media: string
const key = Buffer.alloc(32, 27) // 虚构测试密钥，不使用用户的配对凭据。
const period = '2026-10'
async function open(node: string): Promise<DatabaseSync> {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE app_settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)')
  await ensureHistorySalarySchema(db as never)
  await ensureTemporaryPayrollSchema(db as never)
  await ensureSyncTableRegistry(db as never, { strict: true })
  await ensureSyncSchema(db as never)
  db.prepare("INSERT INTO sync_nodes(node_id,role) VALUES(?,'self')").run(node)
  await initializeUnifiedSyncRuntime(db as never)
  return db
}
function rowInput(ledger: TemporaryPayrollLedger) {
  return { period, expectedVersion: ledger.importVersion, rows: ledger.rows, funding: ledger.funding, remark: ledger.remark }
}
async function ledger(db: DatabaseSync, version?: number): Promise<TemporaryPayrollLedger> {
  state.db = db
  return getTemporaryPayrollLedger({ period, version })
}
async function save(db: DatabaseSync, value: TemporaryPayrollLedger): Promise<TemporaryPayrollLedger> {
  state.db = db
  return saveTemporaryPayrollLedger(rowInput(value))
}
const currentId = (db: DatabaseSync) => Number(db.prepare('SELECT id FROM temporary_payroll_periods WHERE is_current=1').get()!.id)
const sync = (db: DatabaseSync) => performUnifiedSync(db as never, { mediaFolder: media, pairingKey: key })

async function pair(): Promise<void> {
  const created = await createUnifiedSyncInitialPackage(a as never, {
    saveFilePath: join(root, 'initial.zip'), pairingKey: key, syncPairId: 'fixture-pair', receiverNodeId: 'fixture-B',
    storeKey: async () => 'fictional-key-reference'
  })
  expect(created.ok).toBe(true)
  const imported = await importUnifiedSyncInitialPackage(b as never, {
    openFilePath: created.filePath!, storeKey: async () => 'fictional-key-reference',
    createBaselineBackup: async (database) => {
      const path = join(root, 'receiver-before-baseline.sqlite')
      ;(database as unknown as DatabaseSync).prepare('VACUUM INTO ?').run(path)
      return path
    }
  })
  expect(imported.ok).toBe(true)
  expect((await stat(join(root, 'receiver-before-baseline.sqlite'))).size).toBeGreaterThan(0)
  await initializeUnifiedSyncRuntime(a as never)
  await initializeUnifiedSyncRuntime(b as never)
  await sync(b); await sync(a)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'temporary-payroll-sync-')); media = join(root, 'media'); await mkdir(media)
  state.appVersion = '2.6.52'; a = await open('fixture-A'); b = await open('fixture-B')
})
afterEach(async () => { a?.close(); b?.close(); await rm(root, { recursive: true, force: true }) })

describe('临时台账真实 SQLite + 加密同步包', () => {
  it('首次同步保留月度旧版、单位分项、来源和资金快照，机器文件路径留在本机', async () => {
    const first = { ...temporaryPayrollOutputFixture(), importVersion: 0 }
    first.rows[0].employerInsurance.maternity = null
    const v1 = await save(a, first)
    const changed = structuredClone(v1)
    changed.rows[0].earnings.basicSalary = 1100
    await save(a, changed)
    a.prepare('INSERT INTO temporary_payroll_local_files(period_id,role,absolute_path) VALUES(?,?,?)')
      .run(currentId(a), 'import', '/fictional-machine-A/private/工资来源.xlsx')
    await pair()
    const copy = await ledger(b)
    expect(copy).toEqual(await ledger(a))
    expect(copy).toMatchObject({ importVersion: 2, hasManualEdits: true, versionSource: 'manual', funding: first.funding })
    expect(copy.rows[0]).toMatchObject({
      employerInsurance: { maternity: null, 'medical-large': 5 },
      amountSources: { 'employerInsurance.maternity': 'missing', 'employerInsurance.medical-large': 'manual' }
    })
    expect((await ledger(b, 1)).rows[0].earnings.basicSalary).toBe(1000)
    expect(copy.totals.netPay).toBe(1330)
    expect(b.prepare('SELECT * FROM temporary_payroll_local_files').all()).toEqual([])
    expect(b.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('接收端更正经增量回传，核对和输出按 period UID 关联；重传幂等且付款事实保留', async () => {
    await save(a, { ...temporaryPayrollOutputFixture(), importVersion: 0 })
    a.exec("UPDATE temporary_payroll_periods SET salary_payment_status='paid'")
    await pair()
    const fromB = await ledger(b)
    fromB.rows[0].employerInsurance['medical-large'] = 0
    fromB.funding.insurance.budgetProject = '虚构更正项目'
    const v2 = await save(b, fromB)
    b.prepare('INSERT INTO temporary_payroll_reconciliations(period_id,passed,result_json) VALUES(?,?,?)')
      .run(currentId(b), 0, JSON.stringify({ period, importVersion: 2, passed: false, rows: [], blockers: ['虚构待核对'] }))
    b.prepare('INSERT INTO temporary_payroll_outputs(period_id,kind,report_json,output_file_name) VALUES(?,?,?,?)')
      .run(currentId(b), 'ledger-excel', JSON.stringify({ period, version: 2, rows: v2.rows, funding: v2.funding }), '临时工资-2026-10-v2.xlsx')
    b.prepare('INSERT INTO temporary_payroll_local_files(period_id,role,absolute_path) VALUES(?,?,?)')
      .run(currentId(b), 'export', '/fictional-machine-B/private/临时工资.xlsx')
    const sent = await sync(b)
    expect(sent.failedPackages).toBe(0); expect(sent.sentChanges).toBeGreaterThan(0)
    // 使用真实解密器检查发出的 payload：逐字段同步，不包含机器路径。
    const identity = await getLocalSyncIdentity(a as never)
    let decodedChanges = ''
    for (const name of await readdir(media)) {
      const read = await readSyncPackage(await readFile(join(media, name)), key, identity)
      if (read.ok) decodedChanges += JSON.stringify(read.payload)
    }
    expect(decodedChanges).toContain('amount_sources_json')
    expect(decodedChanges).toContain('funding_json')
    expect(decodedChanges).not.toContain('temporary_payroll_local_files')
    expect(decodedChanges).not.toContain('/fictional-machine-B/private')
    const received = await sync(a)
    expect(received.failedPackages).toBe(0); expect(received.conflicts).toBe(0)
    const copy = await ledger(a)
    expect(copy).toEqual(await ledger(b))
    expect(copy).toMatchObject({ importVersion: 2, salaryPaymentStatus: 'paid', totals: { netPay: 1230, employerTotal: 314 } })
    expect(copy.rows[0].employerInsurance['medical-large']).toBe(0)
    expect(copy.lastReconciliation?.importVersion).toBe(2)
    const output = a.prepare('SELECT o.report_json,p.import_version FROM temporary_payroll_outputs o JOIN temporary_payroll_periods p ON p.id=o.period_id').get()!
    expect(output.import_version).toBe(2)
    expect(JSON.parse(String(output.report_json)).funding).toEqual(v2.funding)
    expect(a.prepare('SELECT COUNT(*) n FROM temporary_payroll_periods').get()!.n).toBe(2)
    await sync(b); await sync(a)
    const idle = await sync(b)
    expect(idle.sentChanges).toBe(0); expect(idle.conflicts).toBe(0)
    expect(a.prepare('SELECT COUNT(*) n FROM temporary_payroll_outputs').get()!.n).toBe(1)
    expect(a.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('未升级的接收端在清空任何业务数据前拒绝新版本首次同步包', async () => {
    await save(a, { ...temporaryPayrollOutputFixture(), importVersion: 0 })
    const oldB = temporaryPayrollOutputFixture(); oldB.importVersion = 0; oldB.rows[0].earnings.basicSalary = 700
    await save(b, oldB)
    const created = await createUnifiedSyncInitialPackage(a as never, {
      saveFilePath: join(root, 'initial.zip'), pairingKey: key, storeKey: async () => 'fixture-key'
    })
    state.appVersion = '2.6.51'
    await expect(importUnifiedSyncInitialPackage(b as never, { openFilePath: created.filePath! })).rejects.toThrow('两端版本不一致')
    expect((await ledger(b)).rows[0].earnings.basicSalary).toBe(700)
    expect(b.prepare("SELECT COUNT(*) n FROM sync_nodes WHERE role='peer'").get()!.n).toBe(0)
  })

  it('删除通过真实增量传播及外键级联，已删除人员不能被空回包复活', async () => {
    await save(a, { ...temporaryPayrollOutputFixture(), importVersion: 0 })
    await pair()
    a.exec('DELETE FROM temporary_payroll_periods')
    const sent = await sync(a)
    expect(sent.failedPackages).toBe(0); expect(sent.sentChanges).toBeGreaterThan(0)
    const received = await sync(b)
    expect(received.failedPackages).toBe(0); expect(received.conflicts).toBe(0)
    expect(await ledger(b)).toMatchObject({ importVersion: 0, rows: [], versions: [] })
    expect(b.prepare('SELECT COUNT(*) n FROM temporary_payroll_records').get()!.n).toBe(0)
    await sync(a); await sync(b)
    expect((await ledger(a)).rows).toEqual([])
    expect((await ledger(b)).rows).toEqual([])
    expect(b.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })
})
