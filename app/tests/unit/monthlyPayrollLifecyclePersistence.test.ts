import { integratedActivePayFields, integratedActiveInsuranceFields } from '../../src/main/services/monthly-payroll/integratedPayrollRules'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined, root: '', failLog: 0, logged: 0, failRecompute: false, failCancelSave: false, columns: [] as string[] }))
const names = ['在职工资', '退休工资', '其他工资']
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).all(...params),
  get: async (_db: unknown, sql: string, params: any[] = []) => state.db!.prepare(sql).get(...params),
  run: async (_db: unknown, sql: string, params: any[] = []) => {
    if (sql.includes('INSERT INTO file_operation_logs') && ++state.logged === state.failLog) throw new Error('模拟文件日志失败')
    if (state.failCancelSave && sql.includes('SET archived_at = NULL')) throw new Error('模拟解除月结保存失败')
    state.db!.prepare(sql).run(...params)
  },
  runWithLastId: async (_db: unknown, sql: string, params: any[] = []) => {
    const result = state.db!.prepare(sql).run(...params)
    return { lastId: Number(result.lastInsertRowid), changes: result.changes }
  }
}))
vi.mock('../../src/main/db/schema', () => ({
  quoteIdentifier: (name: string) => `"${name}"`,
  getWorksheetLocalColumns: () => state.columns.map(name => ({ columnName: name, field: { name } }))
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => ({ name }), tableNameOf: (sheet: any) => `"${sheet.name}"`,
  findColumnByName: (_sheet: unknown, name: string) => name
}))
vi.mock('../../src/main/services/unitSettings', () => ({ readUnitSettings: async () => ({ unitImportCode: 'u', unitFullName: '测试学校' }) }))
vi.mock('../../src/main/config/paths', () => ({ getSalaryPeriodOutputPath: (...parts: any[]) => join(state.root, 'archive', ...parts.map(String)) }))
vi.mock('../../src/main/services/mainLog', () => ({ appendMainLog: () => undefined }))
vi.mock('../../src/main/services/monthly-payroll/integratedPayroll', async original => {
  const actual = await original<typeof import('../../src/main/services/monthly-payroll/integratedPayroll')>()
  return { ...actual, applyTaxAndRecomputeIntegratedActive: async (...args: Parameters<typeof actual.applyTaxAndRecomputeIntegratedActive>) => {
    if (state.failRecompute) throw new Error('模拟重算失败')
    return actual.applyTaxAndRecomputeIntegratedActive(...args)
  } }
})
vi.mock('../../src/main/services/monthly-payroll/salaryHtmlPrintService', () => ({ countReportSheetPrintPages: async () => 1 }))
vi.mock('../../src/main/services/historySalary', () => ({
  historyUnitKey: () => 'u',
  savePeriod: async (_unit: string, period: any, records: any[]) => {
    const r = state.db!.prepare('INSERT INTO history_salary_periods (unit_key, year, month, row_count, snapshot_source, sealed) VALUES (?,?,?,?,?,1)').run('u', period.year, period.month, records.length, 'local')
    for (const record of records) state.db!.prepare('INSERT INTO history_salary_records (period_id,id_card,values_json) VALUES (?,?,?)').run(Number(r.lastInsertRowid), record.idCard, JSON.stringify(record.values))
  }
}))

import { archiveMonthlyPayrollRun, cancelMonthlyPayrollMonthClose } from '../../src/main/services/monthly-payroll/monthlyPayrollRuns'

function rows(name = '在职工资') { return (state.db!.prepare(`SELECT * FROM "${name}" ORDER BY id`).all() as any[]).map(row => ({ ...row, 补发工资: String(Number(row.补发工资)), 补扣工资: String(Number(row.补扣工资)) })) }
function historyCount() { return state.db!.prepare('SELECT count(*) n FROM history_salary_records').get()!.n }
function runRow() { return state.db!.prepare('SELECT * FROM monthly_payroll_runs WHERE id=1').get() as any }

beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'payroll-real-cycle-'))
  state.db = new DatabaseSync(':memory:'); state.failLog = 0; state.logged = 0; state.failRecompute = false; state.failCancelSave = false
  state.columns = [...new Set(['业务年度', '月份', '姓名', '证件号码', '工资类别名称', '补扣工资', '当月个人所得税', '应发工资', '应发工资小计', '代扣工资', '代扣合计', '实发合计', ...integratedActivePayFields, ...integratedActiveInsuranceFields])]
  state.db.exec(`
    CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE monthly_payroll_runs (id INTEGER PRIMARY KEY, year INTEGER, month INTEGER, unit_full_name TEXT,
      source_salary_path TEXT, source_social_path TEXT, source_tax_path TEXT, insurance_import_path TEXT,
      salary_import_path TEXT, payroll_backpay_path TEXT, voucher_import_path TEXT, report_snapshot TEXT,
      archived_at TEXT, archive_dir TEXT, archive_manifest TEXT, is_outdated INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE operation_batches (id INTEGER PRIMARY KEY, kind TEXT, target_type TEXT, target_name TEXT, reason TEXT, meta_json TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE record_change_logs (id INTEGER PRIMARY KEY, batch_id INTEGER, table_name TEXT, worksheet_name TEXT, record_id INTEGER, action TEXT, before_values TEXT, after_values TEXT);
    CREATE TABLE file_operation_logs (id INTEGER PRIMARY KEY, batch_id INTEGER, action TEXT, file_path TEXT, target_path TEXT, file_label TEXT, existed INTEGER, file_size INTEGER, sha256 TEXT, error TEXT);
    CREATE TABLE history_salary_periods (id INTEGER PRIMARY KEY, unit_key TEXT, year INTEGER, month INTEGER, row_count INTEGER, snapshot_source TEXT, sealed INTEGER);
    CREATE TABLE history_salary_records (id INTEGER PRIMARY KEY, period_id INTEGER, id_card TEXT, values_json TEXT);
  `)
  for (const name of names) {
    state.db.exec(`CREATE TABLE "${name}" (id INTEGER PRIMARY KEY, ${state.columns.map(column => '"' + column + '" TEXT').join(',')}, md_updated_at TEXT)`)
    state.db.prepare(`INSERT INTO "${name}" (id,"业务年度","月份","姓名","证件号码","工资类别名称","补发工资","补扣工资",md_updated_at) VALUES (1,'2026','8','甲','identity-${name}','002事业','100','20','initial')`).run()
  }
  mkdirSync(join(state.root, 'input'))
  const salary = join(state.root, 'input', '工资.xlsx'), social = join(state.root, 'input', '社保.xls'), insurance = join(state.root, 'input', '保险导入.xls')
  for (const file of [salary, social, insurance]) writeFileSync(file, file)
  state.db.prepare('INSERT INTO monthly_payroll_runs (id,year,month,unit_full_name,source_salary_path,source_social_path,insurance_import_path) VALUES (1,2026,8,?,?,?,?)').run('测试学校', salary, social, insurance)
})
afterEach(() => { state.db?.close(); rmSync(state.root, { recursive: true, force: true }) })

describe('实际月结与反月结服务（隔离 SQLite 和文件目录）', () => {
  it('历史保存原金额，归档后推进一次，反月结恢复月份与补发补扣', async () => {
    const result = await archiveMonthlyPayrollRun(1)
    expect(historyCount()).toBe(3)
    expect(JSON.parse(String(state.db!.prepare('SELECT values_json FROM history_salary_records LIMIT 1').get()!.values_json))['补发工资']).toBe('100')
    expect(rows()[0]).toMatchObject({ 补发工资: '0', 补扣工资: '0' })
    expect(result.files.every(existsSync)).toBe(true)
    await archiveMonthlyPayrollRun(1)
    expect(historyCount()).toBe(3); expect(Number(rows()[0].月份)).toBe(9)
    await cancelMonthlyPayrollMonthClose(1)
    expect(rows()[0]).toMatchObject({ 月份: '8', 补发工资: '100', 补扣工资: '20' })
    expect(historyCount()).toBe(0); expect(runRow().archived_at).toBeNull()
    expect(existsSync(runRow().source_salary_path)).toBe(true)
  })
  it.each(['edit', 'insert', 'delete'])('下月 %s 后拒绝反月结，数据、历史和归档文件均不动', async change => {
    const result = await archiveMonthlyPayrollRun(1)
    if (change === 'edit') state.db!.exec(`UPDATE "在职工资" SET "补发工资"='900', md_updated_at='changed'`)
    if (change === 'insert') state.db!.exec(`INSERT INTO "在职工资" (id,"业务年度","月份") VALUES (2,'2026','9')`)
    if (change === 'delete') state.db!.exec('DELETE FROM "在职工资"')
    const before = rows(), files = result.files.map(path => [path, readFileSync(path).toString('base64')])
    await expect(cancelMonthlyPayrollMonthClose(1)).rejects.toThrow('不能反月结')
    expect(rows()).toEqual(before); expect(historyCount()).toBe(3); expect(runRow().archived_at).toBeTruthy()
    for (const [path, content] of files) expect(readFileSync(path).toString('base64')).toBe(content)
  })
  it('归档中断后可重试，不重复历史或推进', async () => {
    state.failLog = 2
    await expect(archiveMonthlyPayrollRun(1)).rejects.toThrow('模拟文件日志失败')
    expect(Number(rows()[0].月份)).toBe(8); expect(historyCount()).toBe(3)
    state.failLog = 0
    await archiveMonthlyPayrollRun(1)
    expect(Number(rows()[0].月份)).toBe(9); expect(historyCount()).toBe(3)
    await cancelMonthlyPayrollMonthClose(1)
    expect(rows()[0].补发工资).toBe('100')
  })
  it('反月结重算失败时数据库整体回滚，重试可以完成', async () => {
    const archived = await archiveMonthlyPayrollRun(1)
    const files = archived.files.map(path => [path, readFileSync(path).toString('base64')])
    state.failRecompute = true
    await expect(cancelMonthlyPayrollMonthClose(1)).rejects.toThrow('模拟重算失败')
    expect(rows()[0]).toMatchObject({ 补发工资: '0' })
    expect(historyCount()).toBe(3); expect(runRow().archived_at).toBeTruthy()
    for (const [path, content] of files) expect(readFileSync(path).toString('base64')).toBe(content)
    state.failRecompute = false
    await cancelMonthlyPayrollMonthClose(1)
    expect(Number(rows()[0].月份)).toBe(8); expect(historyCount()).toBe(0)
  })
  it('月结重算失败不会留下被清空的补发补扣，重试仍能完成', async () => {
    state.failRecompute = true
    await expect(archiveMonthlyPayrollRun(1)).rejects.toThrow('模拟重算失败')
    expect(rows()[0]).toMatchObject({ 月份: '8', 补发工资: '100', 补扣工资: '20' })
    expect(historyCount()).toBe(3)
    state.failRecompute = false
    await archiveMonthlyPayrollRun(1)
    expect(Number(rows()[0].月份)).toBe(9)
    await cancelMonthlyPayrollMonthClose(1)
    expect(rows()[0]).toMatchObject({ 月份: '8', 补发工资: '100', 补扣工资: '20' })
  })
})

it('已过期的报表不能月结，工资和源文件保持不变', async () => {
 state.db!.exec('UPDATE monthly_payroll_runs SET is_outdated=1');
 const before=rows(), source=runRow().source_salary_path;
 await expect(archiveMonthlyPayrollRun(1)).rejects.toThrow('已过期');
 expect(rows()).toEqual(before); expect(historyCount()).toBe(0); expect(existsSync(source)).toBe(true);
});

it.each(['salary-workbook', 'integrated'] as const)('%s 模式遇到其他月份在重算前拒绝，工资保持原值', async dataSourceMode => {
 const now=new Date();
 for (const name of names) state.db!.prepare('UPDATE "'+name+'" SET "业务年度"=?').run(String(now.getFullYear()+1));
 const before=rows();
 const { generateMonthlyPayrollReportView }=await import('../../src/main/services/monthly-payroll/monthlyPayroll');
 await expect(generateMonthlyPayrollReportView({year:now.getFullYear(), month:now.getMonth()+1,dataSourceMode})).rejects.toThrow('三张工资表必须全部为');
 expect(rows()).toEqual(before); expect(historyCount()).toBe(0);
});

it('源文件已复制后数据库保存失败，完整归档仍保留且能重试', async () => {
 const archived=await archiveMonthlyPayrollRun(1);
 const files=archived.files.map(path=>[path,readFileSync(path).toString('base64')]);
 state.failCancelSave=true;
 await expect(cancelMonthlyPayrollMonthClose(1)).rejects.toThrow('模拟解除月结保存失败');
 expect(runRow().archived_at).toBeTruthy(); expect(historyCount()).toBe(3); expect(Number(rows()[0].月份)).toBe(9);
 for(const [path,content] of files) expect(readFileSync(path).toString('base64')).toBe(content);
 state.failCancelSave=false;
 await cancelMonthlyPayrollMonthClose(1);
 expect(runRow().archived_at).toBeNull(); expect(Number(rows()[0].月份)).toBe(8);
});
