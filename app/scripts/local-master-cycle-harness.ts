/**
 * 本地主本改造 · 阶段 1~2 端到端 harness。
 *
 * 在内存库里造一个月的三张表数据，跑通：
 *   月结快照 → 门禁（本地主本不被一体化覆盖 / 封存只读）
 *   → 月份推进 → 验收比对（一致 / 金额差 / 缺人 / 多人）
 *
 * 不触碰任何真实数据库。
 */

import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { app } from 'electron'
import type { Database as BetterSqliteDatabase } from 'better-sqlite3'
import { historyPeriodWriteRejection } from '../src/shared/historySalary'
import {
  integratedImportRole,
  isLocalMasterPeriod,
  nextPeriod,
  parseCutoverPeriod
} from '../src/shared/localMasterCutover'
import { reconcileSalaryRows, type ReconcileRow } from '../src/shared/salaryReconcile'
import {
  computeLocalReconcileFingerprint,
  evaluateSealReconcileGate,
  type ReconcileBatchMeta
} from '../src/shared/localReconcileState'

const require = createRequire(import.meta.url)
const BetterSqlite = require('better-sqlite3') as new (path: string) => BetterSqliteDatabase

type Row = Record<string, unknown>

const ACTIVE_COLUMNS = [
  '单位编码', '单位名称', '工资类别名称', '业务年度', '月份', '姓名', '证件号码',
  '岗位工资', '薪级工资', '住房补贴', '应发工资', '实发合计'
]
const RETIRED_COLUMNS = [
  '单位编码', '单位名称', '工资类别名称', '业务年度', '月份', '姓名', '证件号码',
  '住房补贴', '其他一', '应发工资小计', '实发合计'
]

function createDatabase(): BetterSqliteDatabase {
  const db = new BetterSqlite(':memory:')
  const columnsSql = (columns: string[]) =>
    ['id INTEGER PRIMARY KEY AUTOINCREMENT', ...columns.map((c) => `"${c}" TEXT`),
      'md_created_at TEXT', 'md_updated_at TEXT'].join(', ')
  db.exec(`CREATE TABLE "在职工资" (${columnsSql(ACTIVE_COLUMNS)});`)
  db.exec(`CREATE TABLE "退休工资" (${columnsSql(RETIRED_COLUMNS)});`)
  db.exec(`CREATE TABLE "其他工资" (${columnsSql(RETIRED_COLUMNS)});`)
  db.exec(`
    CREATE TABLE history_salary_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      unit_key TEXT NOT NULL, year INTEGER NOT NULL, month INTEGER NOT NULL,
      row_count INTEGER NOT NULL DEFAULT 0, raw_complete INTEGER NOT NULL DEFAULT 0,
      snapshot_source TEXT NOT NULL DEFAULT 'integrated', sealed INTEGER NOT NULL DEFAULT 0,
      UNIQUE(unit_key, year, month)
    );
    CREATE TABLE history_salary_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL,
      salary_category TEXT NOT NULL, name TEXT NOT NULL, id_card TEXT NOT NULL,
      values_json TEXT NOT NULL, raw_json TEXT NOT NULL DEFAULT '{}'
    );
  `)
  return db
}

function seedMonth(db: BetterSqliteDatabase, year: number, month: number): void {
  const active = [
    ['019052', '某某小学', '002事业', '金玲', '321322198903100085', '2669', '1033', '320', '4022', '3702'],
    ['019052', '某某小学', '002事业', '陈阵', '321322198809250853', '2160', '1980', '320', '4460', '4100']
  ]
  const insertActive = db.prepare(
    `INSERT INTO "在职工资" (${ACTIVE_COLUMNS.map((c) => `"${c}"`).join(',')}) VALUES (${ACTIVE_COLUMNS.map(() => '?').join(',')})`
  )
  for (const [unitCode, unitName, category, name, idCard, post, grade, housing, payable, net] of active) {
    insertActive.run(unitCode, unitName, category, String(year), String(month), name, idCard, post, grade, housing, payable, net)
  }
  const insertRetired = db.prepare(
    `INSERT INTO "退休工资" (${RETIRED_COLUMNS.map((c) => `"${c}"`).join(',')}) VALUES (${RETIRED_COLUMNS.map(() => '?').join(',')})`
  )
  insertRetired.run('019052', '某某小学', '006事业退休', String(year), String(month), '鲍俊峰', '320823196110010817', '320', '0', '1670', '1670')
}

/** 复刻 localSalarySnapshot 的读取与映射 */
function collectSnapshot(db: BetterSqliteDatabase, year: number, month: number): {
  records: Array<{ salaryCategory: string; name: string; idCard: string; values: Row; rawValues: Row }>
} {
  const records: Array<{ salaryCategory: string; name: string; idCard: string; values: Row; rawValues: Row }> = []
  for (const [table, columns] of [['在职工资', ACTIVE_COLUMNS], ['退休工资', RETIRED_COLUMNS], ['其他工资', RETIRED_COLUMNS]] as const) {
    const rows = db.prepare(`SELECT * FROM "${table}" WHERE "业务年度" = ? AND "月份" = ?`).all(String(year), String(month)) as Row[]
    for (const row of rows) {
      const values: Row = {}
      const rawValues: Row = {}
      for (const c of columns) { values[c] = row[c] ?? ''; rawValues[c] = row[c] ?? '' }
      records.push({
        salaryCategory: String(row['工资类别名称'] ?? ''),
        name: String(row['姓名'] ?? ''),
        idCard: String(row['证件号码'] ?? ''),
        values,
        rawValues
      })
    }
  }
  return { records }
}

function savePeriod(
  db: BetterSqliteDatabase, year: number, month: number,
  records: ReturnType<typeof collectSnapshot>['records'], source: 'integrated' | 'local'
): void {
  const existing = db.prepare(`SELECT snapshot_source, sealed FROM history_salary_periods WHERE year=? AND month=?`).get(year, month) as
    { snapshot_source: string; sealed: number } | undefined
  const rejection = historyPeriodWriteRejection(
    existing ? { snapshotSource: existing.snapshot_source === 'local' ? 'local' : 'integrated', sealed: existing.sealed === 1 } : undefined,
    source
  )
  if (rejection) throw new Error(rejection)

  db.prepare(
    `INSERT INTO history_salary_periods (unit_key, year, month, row_count, raw_complete, snapshot_source, sealed)
     VALUES (?,?,?,?,1,?,?)
     ON CONFLICT(unit_key, year, month) DO UPDATE SET
       row_count=excluded.row_count,
       snapshot_source=excluded.snapshot_source,
       raw_complete=1,
       sealed=excluded.sealed`
  ).run('u', year, month, records.length, source, source === 'local' ? 1 : 0)
  const pid = (db.prepare(`SELECT id FROM history_salary_periods WHERE year=? AND month=?`).get(year, month) as { id: number }).id
  db.prepare(`DELETE FROM history_salary_records WHERE period_id=?`).run(pid)
  const ins = db.prepare(`INSERT INTO history_salary_records (period_id, salary_category, name, id_card, values_json, raw_json) VALUES (?,?,?,?,?,?)`)
  for (const r of records) ins.run(pid, r.salaryCategory, r.name, r.idCard, JSON.stringify(r.values), JSON.stringify(r.rawValues))
}

/**
 * 复刻 advanceSalaryMonth：三张表只放当月，推进是**就地改月份**，不是复制。
 * 推进后源月在三张表里必须消失——档案只存在于历史工资信息表。
 */
function advanceMonth(db: BetterSqliteDatabase, from: { year: number; month: number }): number {
  const to = nextPeriod(from)
  let moved = 0
  for (const table of ['在职工资', '退休工资', '其他工资'] as const) {
    const exists = db.prepare(`SELECT COUNT(*) c FROM "${table}" WHERE "业务年度"=? AND "月份"=?`).get(String(to.year), String(to.month)) as { c: number }
    assert.equal(exists.c, 0, `${table} 目标月已有数据，推进应被拒绝`)
    const info = db.prepare(`UPDATE "${table}" SET "业务年度"=?, "月份"=? WHERE "业务年度"=? AND "月份"=?`)
      .run(String(to.year), String(to.month), String(from.year), String(from.month))
    moved += info.changes
  }
  return moved
}


/**
 * 复刻 appendNewPeopleFromWorkbook 的核心约束：**只增不改**。
 * 证件号码在当月已存在的一律跳过，绝不更新既有行——这是这条通道存在的全部理由，
 * 否则误选一份整月全量导出就会把本地改过的金额悄悄盖回去。
 */
function appendNewPeople(
  db: BetterSqliteDatabase,
  period: { year: number; month: number },
  incoming: Array<{ idCard: string; name: string; 岗位工资: string }>
): { appended: number; skipped: number } {
  let appended = 0
  let skipped = 0
  const table = '在职工资'
  const existing = new Set(
    (db.prepare(`SELECT "证件号码" k FROM "${table}"`).all() as Array<{ k: string }>)
      .map((row) => String(row.k ?? '').toUpperCase())
  )
  for (const person of incoming) {
    if (existing.has(person.idCard.toUpperCase())) {
      skipped += 1
      continue
    }
    db.prepare(`INSERT INTO "${table}" ("业务年度","月份","证件号码","姓名","岗位工资") VALUES (?,?,?,?,?)`)
      .run(String(period.year), String(period.month), person.idCard, person.name, person.岗位工资)
    existing.add(person.idCard.toUpperCase())
    appended += 1
  }
  return { appended, skipped }
}


/**
 * 复刻 reverseMonthClose 的核心判断：**推进后动过新月份数据就拒绝回退**。
 * 判断不靠时间戳（推进本身也刷 md_updated_at），而是拿推进时记的整行快照
 * 跟当前行逐字段比，除年月外有一处不同即视为动过。
 */
function canReverse(
  db: BetterSqliteDatabase,
  snapshots: Array<{ id: number; row: Row }>
): { ok: boolean; touched: string[] } {
  const touched: string[] = []
  for (const snap of snapshots) {
    const current = db.prepare(`SELECT * FROM "在职工资" WHERE "id"=?`).get(snap.id) as Row | undefined
    if (!current) {
      touched.push(`id=${snap.id} 已删除`)
      continue
    }
    for (const column of ACTIVE_COLUMNS) {
      if (column === '业务年度' || column === '月份') continue
      if (String(current[column] ?? '') !== String(snap.row[column] ?? '')) {
        touched.push(`id=${snap.id} 的 ${column}`)
        break
      }
    }
  }
  return { ok: touched.length === 0, touched }
}

function toReconcileRows(db: BetterSqliteDatabase, year: number, month: number): ReconcileRow[] {
  const out: ReconcileRow[] = []
  for (const [table, columns] of [['在职工资', ACTIVE_COLUMNS], ['退休工资', RETIRED_COLUMNS], ['其他工资', RETIRED_COLUMNS]] as const) {
    const rows = db.prepare(`SELECT * FROM "${table}" WHERE "业务年度"=? AND "月份"=?`).all(String(year), String(month)) as Row[]
    for (const row of rows) {
      const values: Row = {}
      for (const c of columns) values[c] = row[c]
      out.push({ idCard: String(row['证件号码'] ?? ''), name: String(row['姓名'] ?? ''), values })
    }
  }
  return out
}

async function runLocalMasterCycleHarness(): Promise<void> {
  const db = createDatabase()
  const cutover = parseCutoverPeriod('202607')
  assert.ok(cutover)

  // ---------- 造数据 ----------
  seedMonth(db, 2026, 7)
  const july = { year: 2026, month: 7 }
  assert.equal(toReconcileRows(db, 2026, 7).length, 3, '7月应有 3 人')

  // ---------- 切换开关 ----------
  assert.equal(isLocalMasterPeriod(july, undefined), false, '未设切换月必须保持旧行为')
  assert.equal(integratedImportRole(july, undefined), 'import', '未设切换月导出仍直落')
  assert.equal(integratedImportRole(july, cutover), 'reconcile', '切换后导出降级为比对')
  assert.equal(integratedImportRole({ year: 2026, month: 6 }, cutover), 'import', '切换月之前仍直落')

  // ---------- 封存前的验收门禁 ----------
  // 「一体化与本地一致后才能封存」必须是硬门禁：没比对过 / 没通过 / 通过后又改过，都得拦下。
  const julyRows = toReconcileRows(db, 2026, 7)
  const julyFingerprint = computeLocalReconcileFingerprint(julyRows)
  assert.equal(
    evaluateSealReconcileGate(undefined, julyFingerprint)?.reason,
    'never-reconciled',
    '★没做过验收比对就不能封存'
  )
  assert.equal(
    evaluateSealReconcileGate({ consistent: false, diffCount: 2, fingerprint: julyFingerprint }, julyFingerprint)?.reason,
    'not-consistent',
    '★验收比对没通过不能封存'
  )
  const passedReconcile: ReconcileBatchMeta = {
    consistent: true,
    diffCount: 0,
    fingerprint: julyFingerprint
  }
  assert.equal(evaluateSealReconcileGate(passedReconcile, julyFingerprint), null, '验收通过应放行封存')
  // 验收通过之后改一笔工资，那次验收即作废
  db.prepare(`UPDATE "在职工资" SET "实发合计"='9999' WHERE "证件号码"=?`).run('321322198903100085')
  assert.equal(
    evaluateSealReconcileGate(passedReconcile, computeLocalReconcileFingerprint(toReconcileRows(db, 2026, 7)))?.reason,
    'stale',
    '★验收通过后又改了数据，必须要求重新比对'
  )
  db.prepare(`UPDATE "在职工资" SET "实发合计"=? WHERE "证件号码"=?`).run(
    String(julyRows.find((row) => row.idCard === '321322198903100085')?.values['实发合计'] ?? ''),
    '321322198903100085'
  )
  assert.equal(
    computeLocalReconcileFingerprint(toReconcileRows(db, 2026, 7)),
    julyFingerprint,
    '改回原值后指纹应恢复，验收重新有效'
  )
  // 人工核对确认：内外网隔离时外网拿不到导出文件，签字与机器比对同等放行；
  // 但指纹作废这条对两者一视同仁，签完再改照样得重新确认。
  const signoff: ReconcileBatchMeta = {
    consistent: true,
    diffCount: 0,
    fingerprint: julyFingerprint,
    bySignoff: true
  }
  assert.equal(evaluateSealReconcileGate(signoff, julyFingerprint), null, '人工核对确认应放行封存')
  db.prepare(`UPDATE "在职工资" SET "岗位工资"='1' WHERE "证件号码"=?`).run('321322198903100085')
  assert.equal(
    evaluateSealReconcileGate(signoff, computeLocalReconcileFingerprint(toReconcileRows(db, 2026, 7)))?.reason,
    'stale',
    '★人工确认之后改了数据，同样必须重新确认'
  )
  db.prepare(`UPDATE "在职工资" SET "岗位工资"=? WHERE "证件号码"=?`).run(
    String(julyRows.find((row) => row.idCard === '321322198903100085')?.values['岗位工资'] ?? ''),
    '321322198903100085'
  )
  assert.equal(
    computeLocalReconcileFingerprint(toReconcileRows(db, 2026, 7)),
    julyFingerprint,
    '改回原值后人工确认重新有效'
  )

  // ---------- 月结快照 ----------
  const snapshot = collectSnapshot(db, 2026, 7)
  assert.equal(snapshot.records.length, 3)
  savePeriod(db, 2026, 7, snapshot.records, 'local')
  const period = db.prepare(`SELECT snapshot_source, sealed, row_count FROM history_salary_periods WHERE year=2026 AND month=7`).get() as
    { snapshot_source: string; sealed: number; row_count: number }
  assert.equal(period.snapshot_source, 'local')
  assert.equal(period.sealed, 1, '本地月结快照写入时必须同时封存')
  assert.equal(period.row_count, 3)
  // 归类关键字必须保留，预算归类靠它
  const retired = db.prepare(`SELECT salary_category FROM history_salary_records WHERE name='鲍俊峰'`).get() as { salary_category: string }
  assert.equal(retired.salary_category, '006事业退休', '本地快照必须保留工资类别原值')

  // ---------- 门禁：核心陷阱 ----------
  assert.throws(
    () => savePeriod(db, 2026, 7, snapshot.records, 'integrated'),
    /sealed|local-owned/,
    '★本地快照月份必须拒绝一体化覆盖，无论是否已封存'
  )
  assert.throws(() => savePeriod(db, 2026, 7, snapshot.records, 'local'), /sealed/, '封存后一律只读')

  // ---------- 月份推进 ----------
  const moved = advanceMonth(db, july)
  assert.equal(moved, 3, '应把 3 人推进到 8 月')
  assert.equal(toReconcileRows(db, 2026, 8).length, 3, '推进后 8 月应有 3 人')
  // 关键契约：三张表只放当月，推进后源月必须为空（档案已在历史工资信息表里）
  assert.equal(toReconcileRows(db, 2026, 7).length, 0, '推进后源月必须从三张表消失')
  assert.throws(() => advanceMonth(db, july), /目标月已有数据/, '重复推进必须被拒绝')

  // ---------- 补入新增人员：只增不改 ----------
  const before = db.prepare(`SELECT "岗位工资" v FROM "在职工资" WHERE "证件号码"=?`).get('321322198903100085') as { v: string }
  const appendResult = appendNewPeople(db, { year: 2026, month: 8 }, [
    // 已存在的人，且金额跟本地不同：必须原样跳过，不得覆盖本地
    { idCard: '321322198903100085', name: '金玲', 岗位工资: '99999' },
    { idCard: '320000199001010099', name: '新来的', 岗位工资: '3000' }
  ])
  assert.equal(appendResult.appended, 1, '只应补入 1 个新人')
  assert.equal(appendResult.skipped, 1, '已存在的人必须跳过')
  const after = db.prepare(`SELECT "岗位工资" v FROM "在职工资" WHERE "证件号码"=?`).get('321322198903100085') as { v: string }
  assert.equal(after.v, before.v, '★已存在人员的金额绝不能被导出文件覆盖')
  assert.equal(toReconcileRows(db, 2026, 8).length, 4, '补入后 8 月应有 4 人')
  // 清掉测试补入的人，让后面的比对用例回到 3 人的现场
  db.prepare(`DELETE FROM "在职工资" WHERE "证件号码"=?`).run('320000199001010099')
  assert.equal(toReconcileRows(db, 2026, 8).length, 3, '清理后回到 3 人')

  // ---------- 反月结：动过就必须拒绝 ----------
  const advSnapshots = (db.prepare(`SELECT * FROM "在职工资" WHERE "业务年度"='2026' AND "月份"='8'`).all() as Row[])
    .map((row) => ({ id: Number(row.id), row: { ...row } }))
  assert.equal(canReverse(db, advSnapshots).ok, true, '没动过时应允许反月结')

  // 在新月份改一笔金额——这正是"改动会被算成上月"的危险场景
  db.prepare(`UPDATE "在职工资" SET "岗位工资"='8888' WHERE "证件号码"=?`).run('321322198903100085')
  const blocked = canReverse(db, advSnapshots)
  assert.equal(blocked.ok, false, '★新月份被改过时必须拒绝反月结')
  assert.ok(blocked.touched.some((item) => item.includes('岗位工资')), '拒绝理由要指出被改的字段')

  // 改回去，后面的比对用例继续用干净现场
  db.prepare(`UPDATE "在职工资" SET "岗位工资"='2669' WHERE "证件号码"=?`).run('321322198903100085')
  assert.equal(canReverse(db, advSnapshots).ok, true, '改回原值后应重新允许')

  // ---------- 验收比对 ----------
  const local = toReconcileRows(db, 2026, 8)
  const same = reconcileSalaryRows(local, local.map((r) => ({ ...r, values: { ...r.values } })))
  assert.equal(same.consistent, true, '一致时应放行封存')
  assert.equal(same.matched, 3)

  const changed = local.map((r) => ({ ...r, values: { ...r.values } }))
  changed[0].values['实发合计'] = '9999'
  const diff = reconcileSalaryRows(local, changed)
  assert.equal(diff.consistent, false)
  assert.equal(diff.valueDiff, 1)
  assert.equal(diff.diffs[0].fields[0].field, '实发合计')

  const missing = reconcileSalaryRows(local, local.slice(1))
  assert.equal(missing.localOnly, 1, '一体化缺人应被识别')

  const extra = reconcileSalaryRows(
    local,
    [...local, { idCard: '320000199001010000', name: '多出来的', values: { 岗位工资: '1' } }]
  )
  assert.equal(extra.integratedOnly, 1, '一体化多人应被识别')

  db.close()
  console.log('[local-master-cycle] 全部断言通过：造数 → 验收门禁 → 快照 → 门禁 → 推进 → 补入只增不改 → 反月结门禁 → 比对四态')
}

app.whenReady().then(async () => {
  try {
    await runLocalMasterCycleHarness()
    app.quit()
  } catch (error) {
    console.error(error)
    process.exitCode = 1
    app.quit()
  }
})
