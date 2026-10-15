import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
const state = vi.hoisted(() => ({ db: null as any }))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  run: async (_db: unknown, sql: string, params: any[] = []) => state.db.prepare(sql).run(...params),
  runWithLastId: async (_db: unknown, sql: string, params: any[] = []) => ({ lastId: Number(state.db.prepare(sql).run(...params).lastInsertRowid) })
}))
vi.mock('../../src/main/db/schema', () => ({ quoteIdentifier: (s: string) => `"${s}"` }))
vi.mock('../../src/main/services/worksheetTable', () => ({ getWorksheetByName: (name: string) => ({ name }), tableNameOf: (s: any) => `"${s.name}"` }))
vi.mock('../../src/main/services/monthly-payroll/invalidateWorksheetPayrollRuns', () => ({ invalidateWorksheetPayrollRuns: async () => {} }))
import { applyLoggedUpdates } from '../../src/main/services/loggedFieldUpdates'
beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  state.db.exec(`CREATE TABLE "在职工资" (id INTEGER PRIMARY KEY, amount REAL, md_updated_at TEXT);
    INSERT INTO "在职工资" VALUES (1,100,NULL),(2,200,NULL);
    CREATE TABLE operation_batches (id INTEGER PRIMARY KEY, kind TEXT, target_type TEXT, target_name TEXT, reason TEXT, meta_json TEXT);
    CREATE TABLE record_change_logs (id INTEGER PRIMARY KEY, batch_id INTEGER, table_name TEXT, worksheet_name TEXT, record_id INTEGER, action TEXT, before_values TEXT, after_values TEXT);`)
})
afterEach(() => state.db.close())
const apply = (rows: any[]) => applyLoggedUpdates({ kind: 'test', targetName: '在职工资', reason: '虚构测试', updates: rows.map(row => ({ worksheetName: '在职工资', row, after: { amount: 150 } })) })
it('R-GZ-20261014-15: stale second row rolls back the first write and both logs', async () => {
  const rows = state.db.prepare('SELECT * FROM "在职工资" ORDER BY id').all()
  state.db.exec('UPDATE "在职工资" SET amount=300 WHERE id=2')
  await expect(apply(rows)).rejects.toThrow('重新预览')
  expect(state.db.prepare('SELECT amount FROM "在职工资" ORDER BY id').all().map((r: any) => r.amount)).toEqual([100, 300])
  expect(state.db.prepare('SELECT count(*) n FROM operation_batches').get().n).toBe(0)
  expect(state.db.prepare('SELECT count(*) n FROM record_change_logs').get().n).toBe(0)
})
it('R-GZ-20261014-15: unchanged row is written and logged', async () => {
  await apply(state.db.prepare('SELECT * FROM "在职工资" WHERE id=1').all())
  expect(state.db.prepare('SELECT amount FROM "在职工资" WHERE id=1').get().amount).toBe(150)
  expect(state.db.prepare('SELECT count(*) n FROM record_change_logs').get().n).toBe(1)
})
