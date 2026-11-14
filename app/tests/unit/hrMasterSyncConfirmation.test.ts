import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MasterSyncSelectionItem } from '../../src/shared/types'

const state = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined,
  columns: {} as Record<string, string[]>,
  onMasterRead: undefined as (() => Promise<void>) | undefined
}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: any[] = []) => {
    if (sql === 'SELECT * FROM "人事信息"' && state.onMasterRead) await state.onMasterRead()
    return state.db!.prepare(sql).all(...params)
  },
  run: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).run(...params),
  runWithLastId: async (_db: unknown, sql: string, params: any[] = []) => Number(state.db!.prepare(sql).run(...params).lastInsertRowid),
  loadPersonnelStatusIdentitySets: async () => ({ activeIds: new Set(['TEST-A']), retiredIds: new Set(), otherIds: new Set() }),
  refreshWorksheetPersonnelStatus: async () => undefined
}))
vi.mock('../../src/main/db/schema', () => ({
  quoteIdentifier: (name: string) => `"${name}"`,
  getWorksheetLocalColumns: (sheet: any) => sheet.fields.map((field: any) => ({ columnName: field.name, field }))
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => {
    if (!state.columns[name]) throw new Error(`Missing fixture table ${name}`)
    return { name, fields: state.columns[name].map(field => ({ name: field })) }
  },
  tableNameOf: (sheet: any) => `"${sheet.name}"`,
  tryFindColumnByName: (sheet: any, field: string) => state.columns[sheet.name].includes(field) ? field : undefined,
  findColumnByName: (_sheet: any, field: string) => field
}))

import { applyHrMasterSyncFromIntegrated, previewHrMasterSyncFromIntegrated } from '../../src/main/services/hrMasterSync'
import { applyTeacherDetailMasterSync, previewTeacherDetailMasterSync } from '../../src/main/services/teacherDetailHrSync'
import { applyTownshipMasterSync, previewTownshipMasterSync } from '../../src/main/services/townshipHrSync'
import { withBusinessOperation } from '../../src/main/services/businessOperationGate'
import { flattenSyncDiffRows, toMasterSyncSelection } from '../../src/renderer/src/syncDiffHelpers'

import { loadRetainedService } from '../fixtures/loadRetainedService'
const legacyHr = await loadRetainedService('hrMasterSync.ts', 'applyLegacyHrMasterSync')
const legacyTeacher = await loadRetainedService('teacherDetailHrSync.ts', 'applyLegacyTeacherDetailMasterSync')
const legacyTownship = await loadRetainedService('townshipHrSync.ts', 'applyLegacyTownshipMasterSync')

beforeEach(() => {
  state.db = new DatabaseSync(':memory:')
  state.onMasterRead = undefined
  state.columns = {
    人事信息: ['姓名', '身份证号码', '单位名称', '人员状态', '工龄'],
    在职工资: ['姓名', '证件号码', '单位名称', '岗位工资', '薪级工资'],
    在编教职工基本信息: ['姓名', '身份证号码', '单位名称'],
    乡镇补贴: ['姓名', '身份证号', '工龄'],
    岗位工资对照: ['金额'], 薪级工资对照: ['薪级工资']
  }
  for (const [name, columns] of Object.entries(state.columns)) {
    state.db.exec(`CREATE TABLE "${name}" (id INTEGER PRIMARY KEY, ${columns.map(col => `"${col}" TEXT`).join(', ')}, md_created_at TEXT, md_updated_at TEXT)`)
  }
  state.db.exec(`INSERT INTO "人事信息" (id, 姓名, 身份证号码, 单位名称, 人员状态, 工龄) VALUES (21, '测试甲', 'TEST-A', '原单位', '在职', '10');
    INSERT INTO "在职工资" (id, 姓名, 证件号码, 单位名称) VALUES (11, '测试甲', 'TEST-A', '新单位');
    INSERT INTO "在编教职工基本信息" (id, 姓名, 身份证号码, 单位名称) VALUES (11, '测试甲', 'TEST-A', '新单位');
    INSERT INTO "乡镇补贴" (id, 姓名, 身份证号, 工龄) VALUES (11, '测试甲', 'TEST-A', '15')`)
})
afterEach(() => state.db?.close())

const cases = [
  { name: '在职工资', preview: previewHrMasterSyncFromIntegrated, apply: applyHrMasterSyncFromIntegrated, legacy: legacyHr, field: '单位名称', old: '原单位', next: '新单位', changed: '再次修改单位' },
  { name: '在编教职工基本信息', preview: previewTeacherDetailMasterSync, apply: applyTeacherDetailMasterSync, legacy: legacyTeacher, field: '单位名称', old: '原单位', next: '新单位', changed: '再次修改单位' },
  { name: '乡镇补贴', preview: previewTownshipMasterSync, apply: applyTownshipMasterSync, legacy: legacyTownship, field: '工龄', old: '10', next: '15', changed: '20' }
]
function selections(preview: any): MasterSyncSelectionItem[] {
  return preview.diffs.flatMap((diff: any) => diff.changes.map((change: any) => ({
    sourceRecordId: diff.sourceRecordId ?? diff.townshipRecordId,
    masterRecordId: diff.masterRecordId, idCard: diff.idCard, name: diff.name,
    action: diff.action ?? 'update', ...change
  })))
}
const master = () => state.db!.prepare('SELECT * FROM "人事信息" ORDER BY id').all()

it.each(cases)('R-GZ-20261114-CROSS: $name public entry refuses even a fresh confirmed preview', async (entry) => {
  const selected = selections(await entry.preview())
  const before = master()
  await expect(entry.apply(selected)).rejects.toThrow('跨部门直接更新已停用')
  expect(master()).toEqual(before)
})

it('R-GZ-20261114-CROSS: empty HR cannot be initialized through the old wage entry', async () => {
  state.db!.exec('DELETE FROM "人事信息"')
  const selected = selections(await previewHrMasterSyncFromIntegrated())
  await expect(applyHrMasterSyncFromIntegrated(selected)).rejects.toThrow('跨部门直接更新已停用')
  expect(master()).toEqual([])
})

describe.each(cases)('R-GZ-20261017-05 $name 人事同步确认', (entry) => {
  it('applies an unchanged confirmed preview', async () => {
    await expect(entry.legacy(selections(await entry.preview()))).resolves.toMatchObject({ affectedRows: 1 })
    expect(master()[0][entry.field]).toBe(entry.next)
  })

  it('rejects a changed source instead of applying an unseen replacement value', async () => {
    const selected = selections(await entry.preview())
    state.db!.prepare(`UPDATE "${entry.name}" SET "${entry.field}" = ? WHERE id = 11`).run(entry.changed)
    const before = master()
    await expect(entry.legacy(selected)).rejects.toThrow(/预览.*变化|变化.*预览/)
    expect(master()).toEqual(before)
    await expect(entry.legacy(selections(await entry.preview()))).resolves.toMatchObject({ affectedRows: 1 })
    expect(master()[0][entry.field]).toBe(entry.changed)
  })

  it('rejects a target edit without overwriting the later local value', async () => {
    const selected = selections(await entry.preview())
    state.db!.prepare(`UPDATE "人事信息" SET "${entry.field}" = ? WHERE id = 21`).run(entry.changed)
    const before = master()
    await expect(entry.legacy(selected)).rejects.toThrow(/预览.*变化|变化.*预览/)
    expect(master()).toEqual(before)
  })

  it('rejects a target replacement even when its displayed values are identical', async () => {
    const selected = selections(await entry.preview())
    state.db!.exec('UPDATE "人事信息" SET id = 22 WHERE id = 21')
    const before = master()
    await expect(entry.legacy(selected)).rejects.toThrow(/预览.*变化|变化.*预览/)
    expect(master()).toEqual(before)
  })

  it('rejects a removed target and missing confirmation data', async () => {
    const selected = selections(await entry.preview())
    state.db!.exec('DELETE FROM "人事信息"')
    await expect(entry.legacy(selected)).rejects.toThrow(/预览.*变化|变化.*预览/)
    expect(master()).toEqual([])
    await expect(entry.legacy()).rejects.toThrow(/预览/)
    expect(master()).toEqual([])
  })

  it('keeps the verified read and write exclusive across asynchronous service steps', async () => {
    const selected = selections(await entry.preview())
    let started!: () => void
    let release!: () => void
    const reading = new Promise<void>(resolve => { started = resolve })
    const resume = new Promise<void>(resolve => { release = resolve })
    state.onMasterRead = async () => { started(); await resume }
    const applying = withBusinessOperation(() => entry.legacy(selected))
    await reading
    try {
      await expect(withBusinessOperation(async () => {
        state.db!.prepare(`UPDATE "人事信息" SET "${entry.field}" = ?`).run(entry.changed)
      })).rejects.toThrow(/等待|正在/)
    } finally { release() }
    await expect(applying).resolves.toMatchObject({ affectedRows: 1 })
    expect(master()[0][entry.field]).toBe(entry.next)
  })

  it('rejects a replaced source identity even when its values are unchanged', async () => {
    const selected = selections(await entry.preview())
    state.db!.exec(`UPDATE "${entry.name}" SET id = 12 WHERE id = 11`)
    const before = master()
    await expect(entry.legacy(selected)).rejects.toThrow(/预览.*变化|变化.*预览/)
    expect(master()).toEqual(before)
  })

  it('rejects incomplete old confirmation payloads without writing', async () => {
    const selected = selections(await entry.preview())
      .map(({ sourceRecordId, idCard, fieldName }) => ({ sourceRecordId, idCard, fieldName }))
    const before = master()
    await expect(entry.legacy(selected as MasterSyncSelectionItem[])).rejects.toThrow(/预览/)
    expect(master()).toEqual(before)
  })
})

it('R-GZ-20261017-05: the renderer carries the displayed target identity and values', async () => {
  const preview = await previewHrMasterSyncFromIntegrated()
  const rows = flattenSyncDiffRows('在职工资', preview.diffs, 'sourceRecordId')
  expect(rows[0]).toMatchObject({ sourceRecordId: 11, masterRecordId: 21, currentValue: '原单位', nextValue: '新单位', action: 'update' })
  expect(toMasterSyncSelection(rows[0])).toEqual(selections(preview)[0])
})

it('R-GZ-20261017-05: direct empty-master initialization remains bound to its displayed preview', async () => {
  state.db!.exec('DELETE FROM "人事信息"')
  const preview = await previewHrMasterSyncFromIntegrated()
  const selected = flattenSyncDiffRows('在职工资', preview.diffs, 'sourceRecordId').map(toMasterSyncSelection)
  await expect(legacyHr(selected)).resolves.toMatchObject({ insertedRows: 1, affectedRows: 1 })
  expect(master()[0]).toMatchObject({ 姓名: '测试甲', 身份证号码: 'TEST-A', 单位名称: '新单位' })
})

it('R-GZ-20261017-05: one stale selected row prevents all earlier selected writes', async () => {
  state.db!.exec(`INSERT INTO "人事信息" (id, 姓名, 身份证号码, 单位名称) VALUES (22, '测试乙', 'TEST-B', '原单位');
    INSERT INTO "在职工资" (id, 姓名, 证件号码, 单位名称) VALUES (12, '测试乙', 'TEST-B', '新单位')`)
  const selected = selections(await previewHrMasterSyncFromIntegrated())
  state.db!.exec(`UPDATE "在职工资" SET 单位名称 = '后改单位' WHERE id = 12`)
  const before = master()
  await expect(legacyHr(selected)).rejects.toThrow(/预览/)
  expect(master()).toEqual(before)
})
