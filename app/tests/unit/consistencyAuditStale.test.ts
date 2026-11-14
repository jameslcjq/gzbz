import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
const state = vi.hoisted(() => ({ db: null as any }))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db, refreshAllPersonnelStatuses: async () => {},
  run: async (_db: unknown, sql: string, params: any[] = []) => state.db.prepare(sql).run(...params)
}))
vi.mock('../../src/main/db/metadata', () => ({ readWorksheetMetadata: () => [{ name: '人事信息' }, { name: '来源表' }] }))
vi.mock('../../src/main/db/schema', () => ({ quoteIdentifier: (s: string) => `"${s}"`,
  getWorksheetLocalColumns: () => ['身份证号码', '职称', '学历'].map(name => ({ columnName: name, field: { name } })) }))
import { applyConsistencyAuditUpdates } from '../../src/main/services/consistencyAudit'
import type { ConsistencyAuditIssue } from '../../src/shared/types'
import { loadRetainedService } from '../fixtures/loadRetainedService'
const legacyAudit = await loadRetainedService('consistencyAudit.ts', 'applyLegacyConsistencyAuditUpdates')
const issue = (field = '职称'): ConsistencyAuditIssue => ({ key: field, idCard: 'TEST-A', name: '虚构人员', fieldKey: field, fieldLabel: field, severity: 'warning',
  master: { worksheetName: '人事信息', fieldName: field, recordId: 1, value: '旧主值', updatedAt: 'old' },
  source: { worksheetName: '来源表', fieldName: field, recordId: 1, value: '来源值', updatedAt: 'old' } })
beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  for (const [table, value] of [['人事信息', '旧主值'], ['来源表', '来源值']]) {
    state.db.exec(`CREATE TABLE "${table}" (id INTEGER PRIMARY KEY, 身份证号码 TEXT, 职称 TEXT, 学历 TEXT, md_updated_at TEXT)`)
    state.db.prepare(`INSERT INTO "${table}" VALUES (1,'TEST-A',?,?,'old')`).run(value, value)
  }
})
afterEach(() => state.db.close())
it.each(['source-to-master', 'master-to-source'] as const)('R-GZ-20261114-CROSS: public audit entry refuses direction %s without changing either table', async direction => {
  const before = ['人事信息', '来源表'].map(table => state.db.prepare(`SELECT * FROM "${table}"`).all())
  await expect(applyConsistencyAuditUpdates(direction, [issue(), issue('学历')])).rejects.toThrow('跨部门直接更新已停用')
  expect(['人事信息', '来源表'].map(table => state.db.prepare(`SELECT * FROM "${table}"`).all())).toEqual(before)
})
it.each(['人事信息', '来源表'])('R-GZ-20261015-05: changed %s invalidates the whole audit batch', async (table) => {
  state.db.prepare(`UPDATE "${table}" SET 学历='后来修改',md_updated_at='new' WHERE id=1`).run()
  await expect(legacyAudit('source-to-master', [issue(), issue('学历')])).rejects.toThrow('重新审计')
  expect(state.db.prepare('SELECT 职称 FROM 人事信息').get().职称).toBe('旧主值')
  expect(state.db.prepare(`SELECT 学历 FROM "${table}"`).get().学历).toBe('后来修改')
})
it('R-GZ-20261015-05: deleted or replaced identity cannot be updated by old integer id', async () => {
  state.db.exec("UPDATE 人事信息 SET 身份证号码='TEST-B'")
  await expect(legacyAudit('source-to-master', [issue()])).rejects.toThrow('重新审计')
  state.db.exec('DELETE FROM 人事信息')
  await expect(legacyAudit('source-to-master', [issue()])).rejects.toThrow('重新审计')
})
it.each(['source-to-master', 'master-to-source'] as const)('R-GZ-20261015-05: unchanged multi-field batch works in direction %s', async (direction) => {
  const result = await legacyAudit(direction, [issue(), issue('学历')])
  expect(result.updatedRows).toBe(2)
  const table = direction === 'source-to-master' ? '人事信息' : '来源表'
  const value = direction === 'source-to-master' ? '来源值' : '旧主值'
  expect(state.db.prepare(`SELECT 职称,学历 FROM "${table}"`).get()).toMatchObject({ 职称: value, 学历: value })
})
