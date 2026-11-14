import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 调资简表：预览 → 写入（本地数据模式）/ 导出差异清单（工资表模式）→ 人员编号记进payroll_personnel_snapshots → 撤销。
 */
const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined, root: '', mode: 'integrated' as 'integrated' | 'salary-workbook' }))

vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).all(...params),
  get: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).get(...params),
  run: async (_db: unknown, sql: string, params: any[] = []) => {
    if (/^\s*(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return
    state.db!.prepare(sql).run(...params)
  },
  runWithLastId: async (_db: unknown, sql: string, params: any[] = []) => {
    const result = state.db!.prepare(sql).run(...params)
    return { lastId: Number(result.lastInsertRowid), changes: result.changes }
  }
}))
vi.mock('../../src/main/db/schema', () => ({
  quoteIdentifier: (name: string) => `"${name}"`,
  getWorksheetLocalColumns: () => ['业务年度', '月份'].map(name => ({ columnName: name, field: { name } }))
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => ({ name }),
  tableNameOf: (sheet: { name: string }) => `"${sheet.name}"`,
  findColumnByName: (_sheet: unknown, name: string) => name
}))
vi.mock('../../src/main/config/paths', () => ({
  getUniqueDataOutputPath: (fileName: string) => join(state.root, fileName)
}))
vi.mock('../../src/main/services/readExternalWorkbook', async () => {
  const XLSXModule = await import('xlsx')
  const fs = await import('node:fs')
  return {
    readExternalWorkbook: async (filePath: string, options: XLSX.ParsingOptions) => XLSXModule.read(fs.readFileSync(filePath), options)
  }
})
vi.mock('../../src/main/services/monthly-payroll/monthlyPayrollSettings', () => ({
  readMonthlyPayrollSettings: async () => ({ dataSourceMode: state.mode })
}))
vi.mock('../../src/main/services/localSalaryCycle', () => ({ resolveCurrentSalaryPeriod: async () => ({ year: 2026, month: 10 }) }))

import { applySalaryBrief, previewSalaryBrief, revertLastSalaryBrief } from '../../src/main/services/salaryBrief/salaryBriefAdjustment'

const HEADER = ['序号', '单位名称', '人员\n编号', '姓名', '工资\n职级', '工资\n总额', '职务\n工资', '级别\n工资', '义教\n津贴', '义教\n补贴']

function writeBrief(rows: unknown[][]): string {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['测试学校（截止：2026.09）'], HEADER, ...rows]), '测试学校')
  const path = join(state.root, `简表_${Math.random().toString(36).slice(2)}.xls`)
  XLSX.writeFile(workbook, path, { bookType: 'xls' })
  return path
}

function addActive(idCard: string, name: string, amounts: [number, number, number, number], batch = '001'): void {
  state.db!.prepare(`INSERT INTO "在职工资" ("姓名","证件号码","工资批次编码","岗位工资","薪级工资","岗位津贴","生活补贴") VALUES (?,?,?,?,?,?,?)`)
    .run(name, idCard, batch, ...amounts)
}

function addHr(idCard: string, name: string, code = ''): void {
  state.db!.prepare(`INSERT INTO "payroll_personnel_snapshots" ("姓名","身份证号码","人员编号") VALUES (?,?,?)`).run(name, idCard, code)
}

const active = (idCard: string) =>
  state.db!.prepare(`SELECT "岗位工资","薪级工资" FROM "在职工资" WHERE "证件号码" = ? AND "工资批次编码" = '001'`).get(idCard) as { 岗位工资: number; 薪级工资: number }
const hrCode = (idCard: string) => (state.db!.prepare(`SELECT "人员编号" AS c FROM "payroll_personnel_snapshots" WHERE "身份证号码" = ?`).get(idCard) as { c: string }).c

beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'gzbz-brief-'))
  state.mode = 'integrated'
  state.db = new DatabaseSync(':memory:')
  state.db.exec(`
    CREATE TABLE "在职工资" (id INTEGER PRIMARY KEY, "姓名" TEXT, "证件号码" TEXT, "工资批次编码" TEXT, "业务年度" TEXT DEFAULT '2026', "月份" TEXT DEFAULT '10', "岗位工资" REAL, "薪级工资" REAL, "岗位津贴" REAL, "生活补贴" REAL, md_updated_at TEXT); ALTER TABLE "在职工资" ADD COLUMN sync_uid TEXT; CREATE TRIGGER "uid_在职工资" AFTER INSERT ON "在职工资" BEGIN UPDATE "在职工资" SET sync_uid='test-'||NEW.id WHERE id=NEW.id; END;
    CREATE TABLE app_settings(key TEXT,value TEXT); INSERT INTO app_settings VALUES('unit','{"unitImportCode":"999991","unitFullName":"虚构学校"}'); CREATE TABLE sync_conflicts(status TEXT,table_name TEXT);
    CREATE TABLE "payroll_personnel_snapshots" (单位编码 TEXT DEFAULT '999991',所属月份 TEXT DEFAULT '2026-10',id INTEGER PRIMARY KEY, "姓名" TEXT, "身份证号码" TEXT, "人员编号" TEXT, md_updated_at TEXT); ALTER TABLE "payroll_personnel_snapshots" ADD COLUMN sync_uid TEXT; CREATE TRIGGER "uid_payroll_personnel_snapshots" AFTER INSERT ON "payroll_personnel_snapshots" BEGIN UPDATE "payroll_personnel_snapshots" SET sync_uid='test-'||NEW.id WHERE id=NEW.id; END;
    CREATE TABLE operation_batches (id INTEGER PRIMARY KEY, sync_uid TEXT, kind TEXT, target_type TEXT, target_name TEXT, reason TEXT, meta_json TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TRIGGER batch_uid AFTER INSERT ON operation_batches WHEN NEW.sync_uid IS NULL BEGIN UPDATE operation_batches SET sync_uid='test-batch-'||NEW.id WHERE id=NEW.id; END;
    CREATE TABLE record_change_logs (id INTEGER PRIMARY KEY, batch_id INTEGER, table_name TEXT, worksheet_name TEXT, record_id INTEGER, action TEXT, before_values TEXT, after_values TEXT);
    CREATE TABLE monthly_payroll_runs (id INTEGER PRIMARY KEY, year INTEGER, month INTEGER, archived_at TEXT, is_outdated INTEGER DEFAULT 0, outdated_at TEXT, outdated_reason TEXT, salary_push_status TEXT DEFAULT 'success', insurance_push_status TEXT DEFAULT 'success', voucher_push_status TEXT DEFAULT 'success');
    INSERT INTO monthly_payroll_runs(id,year,month) VALUES(1,2026,10);
  `)
  addActive('A', '叶志中', [2404, 1100, 882, 985])
  addActive('A', '叶志中', [0, 0, 0, 0], '002') // 数币批次不参加比对
  addActive('H', '惠晶晶', [2398, 0, 578, 985])
  addHr('A', '叶志中')
  addHr('H', '惠晶晶')
})
afterEach(() => {
  state.db?.close()
  rmSync(state.root, { recursive: true, force: true })
})

const rows = [
  [1, '测试学校', '001', '叶志中', '专技10级', 5467, 2404, 1196, 882, 985],
  [2, '测试学校', '254', '慧晶晶', '见习试用', 1563, 0, 0, 578, 985]
]

describe('R-GZ-20261014-16 重复人员编号不得自动选人', () => {
  it.each([false, true])('不受人事记录顺序影响，reverse=%s', async (reverse) => {
    state.db!.exec('DELETE FROM "payroll_personnel_snapshots"; DELETE FROM "在职工资";')
    addActive('TEST-A', '虚构甲', [100, 0, 0, 0])
    addActive('TEST-B', '虚构乙', [100, 0, 0, 0])
    for (const id of reverse ? ['TEST-B', 'TEST-A'] : ['TEST-A', 'TEST-B']) addHr(id, id)
    state.db!.exec(`UPDATE "payroll_personnel_snapshots" SET "人员编号"='DUP'`)
    const filePath = writeBrief([[1, '虚构单位', 'DUP', '虚构乙', '测试级别', 150, 150, 0, 0, 0]])
    const preview = await previewSalaryBrief({ filePath })
    expect(preview.changes).toEqual([])
    expect(preview.unmatched).toHaveLength(1)
    expect(preview.unmatched[0].reason).toContain('重复')
    const result = await applySalaryBrief({ filePath, selectedKeys: ['TEST-A|岗位工资', 'TEST-B|岗位工资'] })
    expect(result.updatedFields).toBe(0)
    expect(active('TEST-A').岗位工资).toBe(100)
    expect(active('TEST-B').岗位工资).toBe(100)
    const assigned = await previewSalaryBrief({ filePath, assignments: { DUP: 'TEST-B' } })
    expect(assigned.changes).toHaveLength(1)
    await applySalaryBrief({ filePath, assignments: { DUP: 'TEST-B' }, selectedKeys: assigned.changes.map(c => c.key) })
    expect(active('TEST-A').岗位工资).toBe(100)
    expect(active('TEST-B').岗位工资).toBe(150)
  })
})

describe('调资简表写入（本地数据模式）', () => {
  it('R-GZ-20261014-15 从工资表模式切到本地写入必须重新确认', async () => {
    state.mode = 'salary-workbook'
    const filePath = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath })
    state.mode = 'integrated'
    const result = await applySalaryBrief({ filePath, selectedKeys: preview.changes.map(c => c.key) })
    expect(result.updatedFields).toBe(0)
    expect(active('A').薪级工资).toBe(1100)
  })
  it('R-GZ-20261014-15 预览后本地金额变化不沿用旧勾选', async () => {
    const filePath = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath })
    state.db!.exec(`UPDATE "在职工资" SET "薪级工资"=2000 WHERE "证件号码"='A' AND "工资批次编码"='001'`)
    const result = await applySalaryBrief({ filePath, selectedKeys: preview.changes.map(c => c.key) })
    expect(result.updatedFields).toBe(0)
    expect(active('A').薪级工资).toBe(2000)
  })
  it('R-GZ-20261014-15 预览后简表目标变化不沿用旧勾选', async () => {
    const filePath = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath })
    const changed = rows.map(row => [...row]); changed[0][7] = 900
    copyFileSync(writeBrief(changed), filePath)
    const result = await applySalaryBrief({ filePath, selectedKeys: preview.changes.map(c => c.key) })
    expect(result.updatedFields).toBe(0)
    expect(active('A').薪级工资).toBe(1100)
  })
  it('预览：按姓名对上的记编号；错别字给候选；清零默认要人确认', async () => {
    const path = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath: path })
    expect(preview.mode).toBe('integrated')
    expect(preview.cutoff).toBe('2026-09')
    expect(preview.matchedCount).toBe(1)
    expect(preview.unmatched[0]).toMatchObject({ personCode: '254', name: '慧晶晶', candidates: [{ idCard: 'H', name: '惠晶晶' }] })
    expect(preview.changes.map((change) => [change.name, change.field, change.flag])).toEqual([['叶志中', '薪级工资', 'normal']])
  })

  it('写入只改勾选的项、只改 001 批次；人员编号记进payroll_personnel_snapshots；第二年按编号对', async () => {
    const path = writeBrief(rows)
    const assignments = { '254': 'H' }
    const preview = await previewSalaryBrief({ filePath: path, assignments })
    const zeroing = preview.changes.find((change) => change.flag === 'zeroing')!
    expect(zeroing).toMatchObject({ name: '惠晶晶', field: '岗位工资', localValue: 2398, briefValue: 0 })
    const normal = preview.changes.filter((change) => change.flag === 'normal').map((change) => change.key)

    const result = await applySalaryBrief({ filePath: path, assignments, selectedKeys: normal })
    expect(result.updatedFields).toBe(1)
    expect(active('A')).toEqual({ 岗位工资: 2404, 薪级工资: 1196 })
    expect(active('H').岗位工资).toBe(2398) // 清零没勾，不动
    expect(hrCode('A')).toBe('001')
    expect(hrCode('H')).toBe('254')
    expect(state.db!.prepare('SELECT is_outdated FROM monthly_payroll_runs WHERE id=1').get()!.is_outdated).toBe(1)

    // 第二年：不用再指定，按编号对上
    const next = await previewSalaryBrief({ filePath: path })
    expect(next.unmatched).toEqual([])
    expect(next.changes.map((change) => change.name)).toEqual(['惠晶晶'])
  })

  it('撤销上次写入：只恢复写入后没再改过的格子', async () => {
    const path = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath: path, assignments: { '254': 'H' } })
    await applySalaryBrief({ filePath: path, assignments: { '254': 'H' }, selectedKeys: preview.changes.map((change) => change.key) })
    expect(active('H').岗位工资).toBe(0)
    state.db!.exec(`UPDATE "在职工资" SET "岗位工资" = 100 WHERE "证件号码" = 'H' AND "工资批次编码" = '001'`)
    state.db!.exec(`UPDATE monthly_payroll_runs SET is_outdated=0,outdated_at=NULL,outdated_reason=NULL,salary_push_status='success',insurance_push_status='success',voucher_push_status='success'`)

    const reverted = await revertLastSalaryBrief()
    expect(active('A').薪级工资).toBe(1100)
    expect(active('H').岗位工资).toBe(100) // 写入后被改过：不覆盖
    expect(reverted.skippedRows).toBe(1)
    expect(hrCode('A')).toBe('')
    expect(state.db!.prepare('SELECT is_outdated FROM monthly_payroll_runs WHERE id=1').get()!.is_outdated).toBe(1)
    await expect(revertLastSalaryBrief()).rejects.toThrow('没有可撤销')
  })
})

describe('人员编号唯一', () => {
  it('编号记在已调出的人名下：人工指定给别人时不写，提示更正', async () => {
    addHr('X', '已调出的人', '001') // 不在在职工资里
    const path = writeBrief(rows)
    const first = await previewSalaryBrief({ filePath: path })
    expect(first.unmatched.find((item) => item.personCode === '001')?.reason).toContain('不在在职工资里')
    const assignments = { '001': 'A', '254': 'H' }
    const preview = await previewSalaryBrief({ filePath: path, assignments })
    expect(preview.warnings.join(' ')).toContain('已记在工资期间资料的另一人名下')
    await applySalaryBrief({ filePath: path, assignments, selectedKeys: [] })
    expect(hrCode('A')).toBe('')
    expect(hrCode('H')).toBe('254')
  })

  it('此人已有不同的编号：不改，提示核实', async () => {
    state.db!.exec(`UPDATE "payroll_personnel_snapshots" SET "人员编号" = '999' WHERE "身份证号码" = 'A'`)
    const path = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath: path, assignments: { '001': 'A', '254': 'H' } })
    expect(preview.warnings.join(' ')).toContain('已记人员编号 999，与简表 001 不一致')
    await applySalaryBrief({ filePath: path, assignments: { '001': 'A', '254': 'H' }, selectedKeys: [] })
    expect(hrCode('A')).toBe('999')
  })
})

describe('工资表模式', () => {
  it('不改在职工资，只导出差异清单；人员编号照样记下', async () => {
    state.mode = 'salary-workbook'
    const path = writeBrief(rows)
    const preview = await previewSalaryBrief({ filePath: path, assignments: { '254': 'H' } })
    const result = await applySalaryBrief({ filePath: path, assignments: { '254': 'H' }, selectedKeys: preview.changes.map((change) => change.key) })
    expect(result.updatedRows).toBe(0)
    expect(active('A').薪级工资).toBe(1100)
    expect(result.exportPath && existsSync(result.exportPath)).toBe(true)
    const sheet = XLSX.readFile(result.exportPath!).Sheets['调资差异']
    const exported = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 })
    expect(exported.slice(1).map((row) => [row[1], row[3], row[7] ?? ''])).toEqual([
      ['叶志中', '薪级工资', ''],
      ['惠晶晶', '岗位工资', '简表为 0']
    ])
    expect(hrCode('H')).toBe('254')
  })
})

it('人员编号跨期间沿用，不依赖旧人事档案且不改历史快照',async()=>{
 state.db!.exec("UPDATE payroll_personnel_snapshots SET 所属月份='2026-09',人员编号=CASE 身份证号码 WHEN 'A' THEN '001' ELSE '254' END");
 addHr('A','叶志中');addHr('H','惠晶晶');
 const path=writeBrief(rows);const preview=await previewSalaryBrief({filePath:path});expect(preview.matchedCount).toBe(2);expect(preview.matchedByName).toBe(0);
 await applySalaryBrief({filePath:path,selectedKeys:[]});expect(state.db!.prepare("SELECT 人员编号 FROM payroll_personnel_snapshots WHERE 所属月份='2026-09' AND 身份证号码='A'").get()?.人员编号).toBe('001')
})
