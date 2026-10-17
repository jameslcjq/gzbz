import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined, root: '', failExport: false, failWrite: false, failReview: false,
  unit: '虚构学校', amount: 100, missing: false, empty: false
}))
const fields = ['业务年度', '月份', '姓名', '证件号码', '工资批次编码', '公积金', '养老保险缴费',
  '职业年金缴费', '医疗保险', '失业保险', '岗位工资', '应发工资', '代扣工资', '实发合计']
vi.mock('electron', () => ({ app: { isPackaged: true, getName: () => 'test', getPath: () => '' }, dialog: {} }))
vi.mock('../../src/main/services/excelImportWatcher', () => ({}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, args: any[] = []) => state.db!.prepare(sql).all(...args),
  get: async (_db: unknown, sql: string, args: any[] = []) => state.db!.prepare(sql).get(...args),
  run: async (_db: unknown, sql: string, args: any[] = []) => {
    if (state.failWrite && sql.startsWith('UPDATE "在职工资"') && args.at(-1) === 2) throw new Error('simulated second row failure')
    state.db!.prepare(sql).run(...args)
  },
  runWithLastId: async () => { throw new Error('unexpected insert') },
  refreshAllPersonnelStatuses: async () => undefined
}))
vi.mock('../../src/main/db/schema', () => ({
  quoteIdentifier: (name: string) => '"' + name + '"',
  getWorksheetLocalColumns: () => fields.map(name => ({ columnName: name, field: { name } }))
}))
vi.mock('../../src/main/services/worksheetTable', () => ({
  getWorksheetByName: (name: string) => ({ name, fields: fields.map(name => ({ name })) }),
  tableNameOf: (sheet: { name: string }) => '"' + sheet.name + '"'
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: 'fictional', unitFullName: state.unit })
}))
vi.mock('../../src/main/services/monthly-payroll/monthlyPayrollSettings', () => ({
  readMonthlyPayrollSettings: async () => ({ taxField: '补扣工资', dataSourceMode: 'integrated' })
}))
vi.mock('../../src/main/config/paths', () => ({
  getDataOutputPath: () => state.root,
  getUniqueDataOutputPath: (name: string) => join(state.root, ...(state.failReview && name.includes('年度调整核对') ? ['missing-folder'] : []), name),
  getDataPath: (...parts: string[]) => join(state.root, ...parts)
}))
vi.mock('../../src/main/services/annualAdjustmentHelpers', async original => {
  const actual = await original<typeof import('../../src/main/services/annualAdjustmentHelpers')>()
  return {
    ...actual,
    resolveBuiltinTemplatePath: () => undefined,
    resolveSocialBaseSource: async () => ({
      salaryRows: [{ rowNumber: 1, idCard: 'FICTIONAL-ID', name: '虚构人员', socialBase: 1000, housing: 50,
        pension: state.amount, annuity: 0, medical: 0, unemployment: 0 }],
      people: [{ idCard: state.missing ? 'MISSING-ID' : 'FICTIONAL-ID', name: '虚构人员',
        values: { 公积金: 50, 养老保险缴费: state.amount, 职业年金缴费: 0, 医疗保险: 0, 失业保险: 0 } }],
      housingByIdCard: new Map(), unitName: state.unit, canWriteSalaryWorkbook: true, warnings: []
    }),
    writeSocialInsuranceBaseWorkbook: async (...args: Parameters<typeof actual.writeSocialInsuranceBaseWorkbook>) => {
      if (state.failExport) throw new Error('simulated export failure')
      // The test verifies source fingerprinting and file contents, without launching Excel COM.
      return actual.writeSocialInsuranceBaseWorkbook(args[0], undefined, args[2])
    }
  }
})
import { previewSocialInsuranceBase, exportSocialInsuranceBase, applySocialInsuranceBase } from '../../src/main/services/annualAdjustment'
import type { SocialBasePreview, SocialBasePreviewInput } from '../../src/shared/types'

beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'annual-safe-test-'))
  state.db = new DatabaseSync(':memory:')
  state.failExport = false; state.failWrite = false; state.failReview = false; state.unit = '虚构学校'; state.amount = 100; state.missing = false
  for (const name of ['在职工资', '退休工资', '其他工资']) {
    state.db.exec('CREATE TABLE "' + name + '" (id INTEGER PRIMARY KEY, ' + fields.map(f => '"' + f + '" TEXT').join(',') + ', md_updated_at TEXT)')
  }
  for (const [id, batch] of [[1, '001'], [2, '002']]) {
    state.db.prepare('INSERT INTO "在职工资" (id,"业务年度","月份","姓名","证件号码","工资批次编码","公积金","养老保险缴费","职业年金缴费","医疗保险","失业保险","岗位工资") VALUES (?,2026,10,?,?,?,?,10,0,0,0,1000)')
      .run(id, '虚构人员', 'FICTIONAL-ID', batch, '25')
  }
  state.db.exec(`
    CREATE TABLE history_salary_periods (unit_key TEXT, year INTEGER, month INTEGER, sealed INTEGER);
    CREATE TABLE monthly_payroll_runs (id INTEGER PRIMARY KEY, year INTEGER, month INTEGER, is_outdated INTEGER,
      outdated_at TEXT, outdated_reason TEXT, insurance_push_status TEXT, voucher_push_status TEXT, salary_push_status TEXT, archived_at TEXT);
    INSERT INTO monthly_payroll_runs (id,year,month,is_outdated) VALUES (1,2026,10,0);
  `)
})
afterEach(() => { state.db?.close(); rmSync(state.root, { recursive: true, force: true }) })
const values = () => state.db!.prepare('SELECT * FROM "在职工资" ORDER BY id').all()
const preview = (extra: Partial<SocialBasePreviewInput> = {}) => previewSocialInsuranceBase({ dataSourceMode: 'integrated', includeHousing: false, ...extra })
const exportDraft = (p: SocialBasePreview, batchCode = '001') => exportSocialInsuranceBase({
  previewId: p.previewId, version: p.version,
  batchSelections: p.manualChanges.map(row => ({ idCard: row.idCard, fieldName: row.fieldName, batchCode }))
})

it('R-GZ-20261017-ANNUAL-A preview and new-file export never mutate payroll or source Excel', async () => {
  const source = join(state.root, 'original.xlsx')
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['虚构源', 123]]), 'source')
  XLSX.writeFile(wb, source)
  const original = readFileSync(source), before = values()
  const p = await preview({ dataSourceMode: 'salary-workbook', salaryWorkbookPath: source })
  expect(values()).toEqual(before)
  await expect(applySocialInsuranceBase(p)).rejects.toThrow('先成功生成')
  const output = await exportDraft(p)
  expect(values()).toEqual(before)
  expect(readFileSync(source)).toEqual(original)
  expect(output.canApply).toBe(false)
  expect(output.blockers.join()).toContain('兼容模式')
  expect(existsSync(output.reviewPath)).toBe(true)
  const review = XLSX.read(readFileSync(output.reviewPath), { type: 'buffer' })
  expect(review.Sheets['逐项批次核对']['B2'].t).toBe('s')
  expect(JSON.stringify(XLSX.utils.sheet_to_json(review.Sheets['核对说明'], { header: 1 }))).toContain('尚未写入工资数据库')
})

it('R-GZ-20261017-ANNUAL-A confirmed batch writes once, clears other batch and recomputes totals', async () => {
  const p = await preview(), output = await exportDraft(p)
  expect(output.reviewRows.map(r => [r.batchCode, r.oldValue, r.newValue])).toEqual([['001', 10, 100], ['002', 10, 0]])
  expect(output.reviewRows[1].reason).toContain('清零')
  await expect(applySocialInsuranceBase(p)).rejects.toThrow('失效')
  const applied = await applySocialInsuranceBase(output)
  expect(applied.status).toBe('applied')
  const after = values()
  expect(after.map(r => Number(r['养老保险缴费']))).toEqual([100, 0])
  expect(after.map(r => Number(r['公积金']))).toEqual([25, 25])
  expect(Number(after[0]['实发合计'])).toBe(875)
  expect(state.db!.prepare('SELECT is_outdated FROM monthly_payroll_runs').get()!.is_outdated).toBe(1)
  expect(await applySocialInsuranceBase(output)).toEqual(applied)
  expect(values()).toEqual(after)
})

it.each(['工资', '批次', '月份', '封存', '单位'] as const)('R-GZ-20261017-ANNUAL-A rejects stale %s after export', async kind => {
  const output = await exportDraft(await preview())
  if (kind === '工资') state.db!.exec('UPDATE "在职工资" SET "岗位工资"=2000 WHERE id=1')
  if (kind === '批次') state.db!.exec('UPDATE "在职工资" SET "工资批次编码"=3 WHERE id=1')
  if (kind === '月份') state.db!.exec('UPDATE "在职工资" SET "月份"=11')
  if (kind === '封存') state.db!.exec("INSERT INTO history_salary_periods VALUES ('fictional|虚构学校',2026,10,1)")
  if (kind === '单位') state.unit = '另一虚构单位'
  const before = values()
  await expect(applySocialInsuranceBase(output)).rejects.toThrow('变化')
  expect(values()).toEqual(before)
})

it('R-GZ-20261017-ANNUAL-A same-path source replacement invalidates export', async () => {
  const file = join(state.root, 'source.xlsx'); writeFileSync(file, 'version one')
  const p = await preview({ dataSourceMode: 'salary-workbook', salaryWorkbookPath: file })
  writeFileSync(file, 'version two')
  await expect(exportDraft(p)).rejects.toThrow('变化')
})

it('R-GZ-20261017-ANNUAL-A failed export cannot unlock apply and never writes salary', async () => {
  const p = await preview(), before = values()
  state.failExport = true
  await expect(exportDraft(p)).rejects.toThrow('export failure')
  await expect(applySocialInsuranceBase({ previewId: p.previewId, version: p.version + 1 })).rejects.toThrow('先成功生成')
  expect(values()).toEqual(before)
})

it('R-GZ-20261017-ANNUAL-A second row failure rolls back payroll, totals and report invalidation', async () => {
  const output = await exportDraft(await preview()), before = values()
  state.failWrite = true
  await expect(applySocialInsuranceBase(output)).rejects.toThrow('second row failure')
  expect(values()).toEqual(before)
  expect(state.db!.prepare('SELECT is_outdated FROM monthly_payroll_runs').get()!.is_outdated).toBe(0)
  state.failWrite = false
  expect((await applySocialInsuranceBase(output)).status).toBe('applied')
})

it('R-GZ-20261017-ANNUAL-A re-export changed selection invalidates old version', async () => {
  const p = await preview(), first = await exportDraft(p)
  const second = await exportDraft({ ...p, version: first.version }, '002')
  await expect(applySocialInsuranceBase(first)).rejects.toThrow('失效')
  await applySocialInsuranceBase(second)
  expect(values().map(r => Number(r['养老保险缴费']))).toEqual([0, 100])
})

it('R-GZ-20261017-ANNUAL-A modified review file is not a write instruction', async () => {
  const output = await exportDraft(await preview())
  writeFileSync(output.reviewPath, 'tampered')
  await expect(applySocialInsuranceBase(output)).rejects.toThrow('核对文件已变化')
  expect(values().map(r => Number(r['养老保险缴费']))).toEqual([10, 10])
})

it('R-GZ-20261017-ANNUAL-A no change can export but cannot write', async () => {
  state.amount = 20
  const output = await exportDraft(await preview())
  expect(output.status).toBe('no-changes'); expect(output.canApply).toBe(false)
  await expect(applySocialInsuranceBase(output)).rejects.toThrow('无需写入')
})

it('R-GZ-20261017-ANNUAL-A missing people or housing information blocks application', async () => {
  state.missing = true
  const output = await exportDraft(await preview({ includeHousing: true }))
  expect(output.canApply).toBe(false)
  expect(output.blockers.join()).toContain('未匹配')
  expect(output.blockers.join()).toContain('公积金个人信息')
  expect(output.housingDeclarationPath).toBeUndefined()
})

it('R-GZ-20261017-ANNUAL-A invalid manual batch is rejected before file generation', async () => {
  await expect(exportDraft(await preview(), '999')).rejects.toThrow('所选批次已变化')
})

it('R-GZ-20261017-ANNUAL-A unknown session token cannot apply', async () => {
  await expect(applySocialInsuranceBase({ previewId: 'old-session', version: 1 })).rejects.toThrow('当前会话')
})

it('R-GZ-20261017-ANNUAL-A late report failure revokes previous successful export', async () => {
  const p = await preview(), first = await exportDraft(p), before = values()
  state.failReview = true
  await expect(exportDraft({ ...p, version: first.version })).rejects.toThrow()
  await expect(applySocialInsuranceBase(first)).rejects.toThrow('失效')
  await expect(applySocialInsuranceBase({ previewId: first.previewId, version: first.version + 1 })).rejects.toThrow('先成功生成')
  expect(values()).toEqual(before)
})

it('R-GZ-20261017-ANNUAL-A template changed after export cannot apply old result', async () => {
  const path = join(state.root, 'template.xlsx')
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['虚构模板']]), 'sheet')
  XLSX.writeFile(wb, path)
  const output = await exportDraft(await preview({ socialBaseTemplatePath: path }))
  writeFileSync(path, 'replaced')
  await expect(applySocialInsuranceBase(output)).rejects.toThrow('变化')
  expect(values().map(r => Number(r['养老保险缴费']))).toEqual([10, 10])
})

it('R-GZ-20261017-ANNUAL-A simultaneous apply cannot execute a plan twice', async () => {
  const output = await exportDraft(await preview())
  const results = await Promise.allSettled([applySocialInsuranceBase(output), applySocialInsuranceBase(output)])
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  expect((await applySocialInsuranceBase(output)).status).toBe('applied')
  expect(values().map(r => Number(r['养老保险缴费']))).toEqual([100, 0])
})
