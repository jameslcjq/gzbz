import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined }))

vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: unknown[] = []) => state.db!.prepare(sql).all(...params),
  get: async (_db: unknown, sql: string, params: unknown[] = []) => state.db!.prepare(sql).get(...params),
  run: async (_db: unknown, sql: string, params: unknown[] = []) => { state.db!.prepare(sql).run(...params) },
  runWithLastId: async (_db: unknown, sql: string, params: unknown[] = []) => {
    const result = state.db!.prepare(sql).run(...params)
    return { lastId: Number(result.lastInsertRowid), changes: result.changes }
  },
  refreshAllPersonnelStatuses: async () => undefined
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => ({ worksheetId: name, name, fields: [] }),
  tableNameOf: (worksheet: { name: string }) => `"${worksheet.name}"`,
  findColumnByName: (_worksheet: unknown, name: string) => name,
  tryFindColumnByName: () => undefined
}))
vi.mock('../../src/main/services/monthly-payroll/invalidateWorksheetPayrollRuns', () => ({
  invalidateWorksheetPayrollRuns: async () => 0
}))

import {
  previewActiveRetirementRevert,
  revertActiveRetirement
} from '../../src/main/services/activeRetirementTransfer'

beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  state.db.exec(`
    CREATE TABLE operation_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_uid TEXT,
      kind TEXT,
      target_type TEXT,
      target_name TEXT,
      reason TEXT,
      meta_json TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE record_change_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER,
      table_name TEXT,
      worksheet_name TEXT,
      record_id INTEGER,
      action TEXT,
      before_values TEXT,
      after_values TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE "在职工资" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_uid TEXT,
      姓名 TEXT,
      证件号码 TEXT,
      md_created_at TEXT,
      md_updated_at TEXT
    );
    CREATE TABLE "退休工资" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_uid TEXT,
      姓名 TEXT,
      证件号码 TEXT,
      md_created_at TEXT,
      md_updated_at TEXT
    );
  `)
  state.db.prepare(`INSERT INTO operation_batches
    (id,sync_uid,kind,target_type,target_name,reason,meta_json) VALUES (?,?,?,?,?,?,?)`).run(
      20,
      'batch-A',
      'worksheet.retire-active-employee',
      'worksheet',
      '在职工资->退休工资',
      '测试',
      JSON.stringify({
        idCard: 'TARGET-ID',
        name: '目标人员',
        activeRecordIds: [1],
        insertedRetiredIds: [5],
        insertedRetiredSyncUids: ['retired-target'],
        batches: ['001']
      })
    )
  state.db.prepare(`INSERT INTO record_change_logs
    (batch_id,table_name,worksheet_name,record_id,action,before_values) VALUES (?,?,?,?,?,?)`).run(
      20,
      '在职工资',
      '在职工资',
      1,
      'delete',
      JSON.stringify({ id: 1, sync_uid: 'active-target', 姓名: '目标人员', 证件号码: 'TARGET-ID' })
    )
  state.db.prepare('INSERT INTO "退休工资" (id,sync_uid,姓名,证件号码,md_created_at,md_updated_at) VALUES (?,?,?,?,?,?)')
    .run(5, 'retired-other', '其他人员', 'OTHER-ID', 'same', 'same')
  state.db.prepare('INSERT INTO "退休工资" (id,sync_uid,姓名,证件号码,md_created_at,md_updated_at) VALUES (?,?,?,?,?,?)')
    .run(99, 'retired-target', '目标人员', 'TARGET-ID', 'same', 'same')
})

afterEach(() => state.db?.close())

describe('R-GZ-20261013-22 跨机撤销转退休', () => {
  it('按 sync_uid 删除目标退休行，不使用原机整数 id', async () => {
    const preview = await previewActiveRetirementRevert(20)
    expect(preview).toMatchObject({ canRevert: true, retiredRowsToDelete: 1 })

    const result = await revertActiveRetirement(20)
    expect(result).toMatchObject({ restoredActiveRows: 1, deletedRetiredRows: 1 })
    expect(state.db!.prepare('SELECT sync_uid,证件号码 FROM "退休工资" ORDER BY id').all())
      .toEqual([{ sync_uid: 'retired-other', 证件号码: 'OTHER-ID' }])
    expect(state.db!.prepare('SELECT sync_uid,证件号码 FROM "在职工资"').get())
      .toMatchObject({ sync_uid: 'active-target', 证件号码: 'TARGET-ID' })
  })
})
