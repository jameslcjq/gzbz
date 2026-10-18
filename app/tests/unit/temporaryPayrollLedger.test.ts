import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import declarationFixture from '../fixtures/social-declaration-2026-09.json'

const state = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined,
  workbooks: new Map<string, unknown>(),
  enabled: true,
  unitCode: 'TEST-TEMP',
  activeIds: new Set<string>(),
  workbookReads: 0,
  activeMonth: 9,
  activeError: '', beforeStatement: undefined as ((sql: string) => void) | undefined
}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: unknown[] = []) => state.db!.prepare(sql).all(...(params as [])),
  get: async (_db: unknown, sql: string, params: unknown[] = []) => state.db!.prepare(sql).get(...(params as [])),
  run: async (_db: unknown, sql: string, params: unknown[] = []) => {
    state.beforeStatement?.(sql)
    return state.db!.prepare(sql).run(...(params as []))
  },
  runWithLastId: async (_db: unknown, sql: string, params: unknown[] = []) => {
    const result = state.db!.prepare(sql).run(...(params as []))
    return { lastId: Number(result.lastInsertRowid), changes: result.changes }
  }
}))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({
    unitImportCode: state.unitCode,
    unitFullName: '虚构临时工资单位',
    hasTemporaryStaff: state.enabled,
    largeMedicalMonthlyRate: 5
  })
}))
vi.mock('../../src/main/services/historySalary', () => ({
  historyUnitKey: (code: string, name: string) => `${code}|${name}`
}))
vi.mock('../../src/main/services/localSalaryCycle', () => ({
  resolveCurrentSalaryPeriod: async () => {
    if (state.activeError) throw new Error(state.activeError)
    return { year: 2026, month: state.activeMonth }
  }
}))
vi.mock('../../src/main/services/monthly-payroll/integratedPayroll', () => ({
  loadIntegratedRows: async () => [...state.activeIds].map((idCard) => ({ idCard, name: '虚构在职' }))
}))
vi.mock('../../src/main/services/temporary-payroll/activeSideTotals', () => ({
  loadActiveSideTotals: async () => {
    if (state.activeError) throw new Error(state.activeError)
    return {
    idCards: new Set(state.activeIds), names: new Set<string>(), personal: {}, headcount: 0,
    medicalPersonalMerged: 0, housingPersonal: 0, personalTax: 0, personalTaxSource: 'integrated',
    personalTaxNote: '', source: 'current-tables'
  }}
}))
vi.mock('../../src/main/services/readExternalWorkbook', () => ({
  readExternalWorkbook: async (path: string) => {
    state.workbookReads += 1
    if (!state.workbooks.has(path)) throw new Error(`没有准备虚构工作簿 ${path}`)
    return state.workbooks.get(path)
  }
}))

import { ensureHistorySalarySchema } from '../../src/main/db/historySalarySchema'
import { ensureTemporaryPayrollSchema } from '../../src/main/db/temporaryPayrollSchema'
import {
  getTemporaryPayrollLedger,
  listTemporaryPayrollLedgerPeriods,
  saveTemporaryPayrollLedger
} from '../../src/main/services/temporary-payroll/temporaryPayrollLedgerService'
import { commitTemporaryPayrollImport, previewTemporaryPayrollImport } from '../../src/main/services/temporary-payroll/temporaryPayrollStore'
import { runTemporaryPayrollReconcile } from '../../src/main/services/temporary-payroll/temporaryPayrollReconcileService'
import {
  emptyTemporaryPayrollFunding,
  TEMPORARY_PAYROLL_COVERAGE_FIELDS,
  TEMPORARY_PAYROLL_EARNING_FIELDS,
  TEMPORARY_PAYROLL_EMPLOYER_ITEMS,
  TEMPORARY_PAYROLL_OTHER_DEDUCTION_FIELDS,
  TEMPORARY_PAYROLL_PERSONAL_ITEMS,
  type TemporaryPayrollLedgerRowInput
} from '../../src/shared/temporaryPayrollLedger'

function row(overrides: Partial<TemporaryPayrollLedgerRowInput> = {}): TemporaryPayrollLedgerRowInput {
  return {
    rowIndex: 1, name: '虚构甲', idCard: 'TEMP-001', department: '虚构组', jobTitle: '岗位甲',
    businessType: '临聘', bankName: '测试银行', bankAccount: 'TEST-BANK-001', taxIncomeCategory: '工资薪金',
    earnings: { ...Object.fromEntries(TEMPORARY_PAYROLL_EARNING_FIELDS.map((key) => [key, 0])), basicSalary: 1000 },
    personalInsurance: { ...Object.fromEntries(TEMPORARY_PAYROLL_PERSONAL_ITEMS.map((key) => [key, 0])), 'pension-enterprise': 80 },
    employerInsurance: Object.fromEntries(TEMPORARY_PAYROLL_EMPLOYER_ITEMS.map((key, index) => [key, index + 1])),
    otherDeductions: { ...Object.fromEntries(TEMPORARY_PAYROLL_OTHER_DEDUCTION_FIELDS.map((key) => [key, 0])), personalTax: 20 },
    coverage: {}, bases: Object.fromEntries(TEMPORARY_PAYROLL_COVERAGE_FIELDS.map((key) => [key, null])),
    remark: '虚构测试', ...overrides
  }
}
const input = (rows: TemporaryPayrollLedgerRowInput[] = [row()], expectedVersion = 0) => ({
  period: '2026-09', expectedVersion, rows, funding: emptyTemporaryPayrollFunding()
})
function workbook(basicSalary = 1000, name = '虚构甲'): void {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['虚构单位临时人员9月份工资表'],
    ['所属月份', '2026-09'],
    ['姓名', '证件号码', '基本工资', '个税', '养老单位', '大额医疗单位', '基本医疗个人', '银行账号', '部门'],
    [name, 'TEMP-001', basicSalary, 20, 160, 0, '', 'TEST-BANK-001', '虚构组']
  ]), '临时人员工资')
  state.workbooks.set('/virtual/payroll.xlsx', book)
}

beforeEach(async () => {
  state.db = new DatabaseSync(':memory:')
  state.db.exec('PRAGMA foreign_keys = ON')
  state.enabled = true
  state.unitCode = 'TEST-TEMP'
  state.activeIds.clear()
  state.workbooks.clear()
  state.workbookReads = 0
  state.activeError = ''
  state.activeMonth = 9
  state.beforeStatement = undefined
  await ensureHistorySalarySchema(state.db as never)
  await ensureTemporaryPayrollSchema(state.db as never)
})
afterEach(() => state.db?.close())

async function importConfirmed() {
  const preview=await previewTemporaryPayrollImport('/virtual/payroll.xlsx','2026-09')
  return commitTemporaryPayrollImport('/virtual/payroll.xlsx','2026-09',{previewId:preview.previewId,expectedVersion:preview.existingVersion,sourceContentHash:preview.sourceContentHash,confirmReplaceManualEdits:true})
}

describe('临时工资月度台账：版本保存与独立核算', () => {
  it('R-GZ-20261017-WF: 历史月份只读，不在旧月份新建或覆盖台账', async () => {
    const empty = await getTemporaryPayrollLedger({ period: '2024-01' })
    expect(empty).toMatchObject({ importVersion: 0, isCurrent: true, status: 'draft', rows: [] })
    expect(empty.readOnlyReason).toContain('历史月份只读')
    await expect(saveTemporaryPayrollLedger({ ...input([]), period: '2024-01' })).rejects.toThrow('当前工资月份')
    expect(await listTemporaryPayrollLedgerPeriods()).toEqual([])
    expect((await getTemporaryPayrollLedger({})).period).toBe('2026-09')
  })

  it('完整单位七项单独汇总，既有个人应发/代扣/实发不随单位部分变化', async () => {
    const saved = await saveTemporaryPayrollLedger(input())
    expect(saved.totals).toMatchObject({ grossPay: 1000, deductionTotal: 100, netPay: 900, employerTotal: 28, complete: { employerTotal: true, netPay: true } })
    expect(saved.rows[0]).toMatchObject({ jobTitle: '岗位甲', businessType: '临聘', bankName: '测试银行', bankAccount: 'TEST-BANK-001', taxIncomeCategory: '工资薪金', bases: { medical: null } })
    expect(saved.rows[0].amountSources['employerInsurance.medical-large']).toBe('manual')
    const edited = await saveTemporaryPayrollLedger(input([row({ employerInsurance: { ...row().employerInsurance, 'medical-large': 900 } })], 1))
    expect(edited.totals).toMatchObject({ grossPay: 1000, deductionTotal: 100, netPay: 900, employerTotal: 925 })
  })

  it('更正形成新版本，旧明细保留、旧输出过期，资金归属及付款事实不会重置', async () => {
    const first = await saveTemporaryPayrollLedger({ ...input(), funding: { ...emptyTemporaryPayrollFunding(), salary: { fundNature: '单位资金', budgetProject: '虚构项目', paymentChannel: '银行' } } })
    state.db!.exec("UPDATE temporary_payroll_periods SET salary_payment_status='paid', insurance_payment_status='paid', housing_payment_status='paid'")
    state.db!.exec("INSERT INTO temporary_payroll_outputs (period_id,kind) SELECT id,'excel' FROM temporary_payroll_periods WHERE is_current=1")
    const saved = await saveTemporaryPayrollLedger({ ...input([row({ earnings: { ...row().earnings, basicSalary: 1200 } })], 1), funding: first.funding })
    expect(saved).toMatchObject({ importVersion: 2, salaryPaymentStatus: 'paid', insurancePaymentStatus: 'paid', housingPaymentStatus: 'paid', funding: first.funding, lastReconciliation: null })
    const old = await getTemporaryPayrollLedger({ period: '2026-09', version: 1 })
    expect(old).toMatchObject({ isCurrent: false, totals: { grossPay: 1000 } })
    expect(old.readOnlyReason).toContain('历史版本')
    expect(state.db!.prepare('SELECT outdated FROM temporary_payroll_outputs').get()).toMatchObject({ outdated: 1 })
    expect(saved.versions.map((item) => [item.importVersion, item.isCurrent])).toEqual([[2, true], [1, false]])
  })

  it('过时 expectedVersion 和同时保存不会覆盖新版本', async () => {
    await saveTemporaryPayrollLedger(input())
    const results = await Promise.allSettled([
      saveTemporaryPayrollLedger(input([row({ name: '虚构乙' })], 1)),
      saveTemporaryPayrollLedger(input([row({ name: '虚构丙' })], 1))
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    await expect(saveTemporaryPayrollLedger(input([row()], 1))).rejects.toThrow(/版本|刷新/)
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 2 })
  })

  it('停用后仍可读历史但禁止保存，已归档版本也不能写', async () => {
    await saveTemporaryPayrollLedger(input())
    state.enabled = false
    expect((await getTemporaryPayrollLedger({ period: '2026-09' })).readOnlyReason).toContain('停用')
    await expect(saveTemporaryPayrollLedger(input([row()], 1))).rejects.toThrow(/启用|停用/)
    state.enabled = true
    state.db!.exec("UPDATE temporary_payroll_periods SET status='archived'")
    await expect(saveTemporaryPayrollLedger(input([row()], 1))).rejects.toThrow('归档')
  })

  it('未知金额和显式 0 分开持久化，参保未知与未参保也保留三态', async () => {
    const saved = await saveTemporaryPayrollLedger(input([row({
      employerInsurance: { ...row().employerInsurance, 'medical-large': 0, maternity: null },
      coverage: { medical: null, maternity: false }, bases: { medical: 0, maternity: null }
    })]))
    expect(saved.rows[0]).toMatchObject({
      employerInsurance: { 'medical-large': 0, maternity: null }, coverage: { medical: null, maternity: false },
      bases: { medical: 0, maternity: null },
      amountSources: { 'employerInsurance.medical-large': 'manual', 'employerInsurance.maternity': 'missing' }
    })
    expect(saved.totals.complete.employerTotal).toBe(false)
    expect(saved.totals.netPay).toBe(900)
  })

  it('旧记录无金额来源时保留非零数值，旧 0 不冒充已经核定', async () => {
    await saveTemporaryPayrollLedger(input())
    state.db!.exec("UPDATE temporary_payroll_records SET amount_sources_json='{}',medical_large_employer=0,medical_basic_employer=35")
    const result = await getTemporaryPayrollLedger({ period: '2026-09' })
    expect(result.rows[0]).toMatchObject({ employerInsurance: { 'medical-large': null, 'medical-basic': 35 }, amountSources: { 'employerInsurance.medical-large': 'legacy' } })
    expect(result.totals.complete.employerTotal).toBe(false)
  })

  it.each([
    ['temporary_payroll_records', 'amount_sources_json', '{bad'],
    ['temporary_payroll_records', 'amount_sources_json', '[]'],
    ['temporary_payroll_periods', 'funding_json', '{bad'],
    ['temporary_payroll_periods', 'funding_json', 'null']
  ])('损坏的 %s.%s 必须明确报错，不降级成空来源/空资金', async (table, column, value) => {
    await saveTemporaryPayrollLedger(input())
    state.db!.prepare(`UPDATE ${table} SET ${column}=?`).run(value)
    await expect(getTemporaryPayrollLedger({ period: '2026-09' })).rejects.toThrow(/损坏|无效/)
  })

  it('损坏的核对快照不能被当成有效结果或悄悄变空', async () => {
    await saveTemporaryPayrollLedger(input())
    state.db!.exec("INSERT INTO temporary_payroll_reconciliations (period_id,result_json) SELECT id,'{bad' FROM temporary_payroll_periods")
    await expect(getTemporaryPayrollLedger({ period: '2026-09' })).rejects.toThrow(/损坏|无效/)
  })

  it.each(['2026-00', '2026-13', 'bad-period'])('后台拒绝非法月份 %s', async (period) => {
    await expect(saveTemporaryPayrollLedger({ ...input(), period })).rejects.toThrow(/月份|期间/)
  })

  it('后台拒绝非有限/负金额、重复证件和当期在职身份重叠', async () => {
    await expect(saveTemporaryPayrollLedger(input([row({ earnings: { basicSalary: Number.NaN } })]))).rejects.toThrow(/金额|数字/)
    await expect(saveTemporaryPayrollLedger(input([row({ earnings: { basicSalary: -1 } })]))).rejects.toThrow(/金额|负/)
    await expect(saveTemporaryPayrollLedger(input([row(), row({ rowIndex: 2 })]))).rejects.toThrow('重复')
    state.activeIds.add('TEMP-001')
    await expect(saveTemporaryPayrollLedger(input())).rejects.toThrow('重叠')
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 0 })
  })

  it('R-GZ-20261017-WF: 三表为空或读取错误时停止当前写入，历史只读仍保留', async () => {
    await saveTemporaryPayrollLedger(input())
    state.activeError = '三张工资表里没有数据，无法判断当前月份。'
    await expect(saveTemporaryPayrollLedger(input([row()], 1))).rejects.toThrow('无法判断当前月份')
    await expect(getTemporaryPayrollLedger({})).rejects.toThrow('无法判断当前月份')
    const old = await getTemporaryPayrollLedger({ period: '2026-09' })
    expect(old.importVersion).toBe(1)
    expect(old.readOnlyReason).toContain('历史月份只读')
    state.activeError = 'SQL读取失败'
    await expect(saveTemporaryPayrollLedger(input([row()], 1))).rejects.toThrow('SQL读取失败')
    const readable = await getTemporaryPayrollLedger({ period: '2026-09', version: 1 })
    expect(readable.rows).toHaveLength(1)
    expect(readable.readOnlyReason).toContain('SQL读取失败')
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 1 })
  })

  it('R-GZ-20261017-WF: 半完成月结封存后，保存与导入均拒绝，不依赖临时archived状态', async () => {
    await saveTemporaryPayrollLedger(input())
    state.db!.prepare("INSERT INTO history_salary_periods(unit_key,year,month,row_count,salary_categories,sealed) VALUES(?,2026,9,0,'[]',1)")
      .run('TEST-TEMP|虚构临时工资单位')
    await expect(saveTemporaryPayrollLedger(input([row()], 1))).rejects.toThrow('封存')
    workbook()
    const preview = await previewTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09')
    expect(preview.blockers.join()).toContain('封存')
    await expect(commitTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09', {previewId:preview.previewId,expectedVersion:preview.existingVersion,sourceContentHash:preview.sourceContentHash})).rejects.toThrow('封存')
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(declarationFixture.rows as unknown[][]), '申报')
    state.workbooks.set('/virtual/sealed-declaration.xlsx', book)
    await expect(runTemporaryPayrollReconcile('2026-09', '/virtual/sealed-declaration.xlsx')).rejects.toThrow('封存')
    expect((await getTemporaryPayrollLedger({})).readOnlyReason).toContain('封存')
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 1 })
  })

  it('事务内重新检查期间版本、单位及开关，失败后旧行和输出一起回滚', async () => {
    await saveTemporaryPayrollLedger(input())
    state.beforeStatement = (sql) => {
      if (sql !== 'BEGIN IMMEDIATE') return
      state.beforeStatement = undefined
      state.enabled = false
    }
    await expect(saveTemporaryPayrollLedger(input([row({ name: '不得写入' })], 1))).rejects.toThrow('停用')
    state.enabled = true
    expect((await getTemporaryPayrollLedger({ period: '2026-09' })).rows[0].name).toBe('虚构甲')
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 1 })
  })

  it('R-GZ-20261017-WF: 进入事务时正式工资月份已变化，旧页面不能继续保存', async () => {
    await saveTemporaryPayrollLedger(input())
    state.beforeStatement = (sql) => {
      if (sql !== 'BEGIN IMMEDIATE') return
      state.beforeStatement = undefined
      state.activeMonth = 10
    }
    await expect(saveTemporaryPayrollLedger(input([row({ name: '不得写入新月' })], 1))).rejects.toThrow('当前工资月份')
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 1 })
    expect((await getTemporaryPayrollLedger({ period: '2026-09', version: 1 })).rows[0].name).toBe('虚构甲')
  })

  it('新版本插入失败时回滚旧版本 current 和输出状态，不留下半月明细', async () => {
    await saveTemporaryPayrollLedger(input())
    state.db!.exec("INSERT INTO temporary_payroll_outputs (period_id,kind) SELECT id,'excel' FROM temporary_payroll_periods")
    state.beforeStatement = (sql) => {
      if (!sql.startsWith('INSERT INTO temporary_payroll_records')) return
      state.beforeStatement = undefined
      throw new Error('虚构写入失败')
    }
    await expect(saveTemporaryPayrollLedger(input([row({ name: '不得留下' })], 1))).rejects.toThrow('虚构写入失败')
    expect(state.db!.prepare('SELECT import_version,is_current FROM temporary_payroll_periods').all()).toEqual([{ import_version: 1, is_current: 1 }])
    expect(state.db!.prepare('SELECT outdated FROM temporary_payroll_outputs').get()).toMatchObject({ outdated: 0 })
    expect((await getTemporaryPayrollLedger({ period: '2026-09' })).rows[0].name).toBe('虚构甲')
  })

  it('只改备注或姓名保持未改金额原来源，不接受客户端伪造金额来源', async () => {
    workbook()
    await importConfirmed()
    const original = await getTemporaryPayrollLedger({ period: '2026-09' })
    const edited = { ...original.rows[0], name: '虚构姓名更正', remark: '仅改资料', amountSources: { 'earnings.basicSalary': 'manual' } }
    const next = await saveTemporaryPayrollLedger(input([edited], 1))
    expect(next.rows[0].amountSources['earnings.basicSalary']).toBe('imported')
    expect(next.rows[0].amountSources['personalInsurance.medical-basic']).toBe('missing')
  })
})

describe('临时工资导入：人工修改保护与预览绑定', () => {
  it('R-GZ-20261018-DIFF: 明确预览确认，新来源保存显式 0 与空白', async () => {
    workbook()
    const first = await importConfirmed()
    expect(first.importVersion).toBe(1)
    expect(state.workbookReads).toBe(2)
    const ledger = await getTemporaryPayrollLedger({ period: '2026-09' })
    expect(ledger).toMatchObject({ hasManualEdits: false, versionSource: 'import' })
    expect(ledger.rows[0]).toMatchObject({
      employerInsurance: { 'medical-large': 0 }, personalInsurance: { 'medical-basic': null },
      amountSources: { 'employerInsurance.medical-large': 'imported', 'personalInsurance.medical-basic': 'missing' }
    })
    expect(ledger.sourceContentHash).toMatch(/^[a-f0-9]{64}$/)
    expect((await importConfirmed()).importVersion).toBe(2)
  })

  it('人工修改后旧调用不能覆盖，精确预览确认后新建版本并保留旧人工版本', async () => {
    const saved = await saveTemporaryPayrollLedger({ ...input(), funding: { ...emptyTemporaryPayrollFunding(), insurance: { fundNature: '测试专项资金', budgetProject: 'TEST-PROJECT', paymentChannel: '测试渠道' } } })
    state.db!.exec("UPDATE temporary_payroll_periods SET salary_payment_status='paid',insurance_payment_status='paid',housing_payment_status='paid'")
    workbook(1400)
    const preview = await previewTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09')
    expect(preview.hasManualEdits).toBe(true)
    expect(preview.personDifferences).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'changed', idCard: 'TEMP-001', changes: expect.arrayContaining([{ field: 'earnings.basicSalary', before: 1000, after: 1400 }]) })
    ]))
    await expect(commitTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09')).rejects.toThrow('预览')
    await expect(commitTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09', { previewId: preview.previewId, expectedVersion: 1, sourceContentHash: preview.sourceContentHash })).rejects.toThrow('人工')
    const result = await commitTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09', { previewId: preview.previewId, expectedVersion: 1, sourceContentHash: preview.sourceContentHash, confirmReplaceManualEdits: true })
    expect(result.importVersion).toBe(2)
    expect((await getTemporaryPayrollLedger({ period: '2026-09', version: 1 })).rows).toEqual(saved.rows)
    expect(await getTemporaryPayrollLedger({ period: '2026-09' })).toMatchObject({
      hasManualEdits: true, funding: saved.funding, salaryPaymentStatus: 'paid', insurancePaymentStatus: 'paid', housingPaymentStatus: 'paid'
    })
  })

  it('同文件名内容变化或预览后版本变化必须重新预览，不能用旧确认覆盖', async () => {
    workbook()
    const preview = await previewTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09')
    workbook(1800)
    await expect(commitTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09', { previewId: preview.previewId, expectedVersion: 0, sourceContentHash: preview.sourceContentHash })).rejects.toThrow(/内容|预览/)
    workbook()
    await importConfirmed()
    await expect(commitTemporaryPayrollImport('/virtual/payroll.xlsx', '2026-09', { previewId: preview.previewId, expectedVersion: 0, sourceContentHash: preview.sourceContentHash })).rejects.toThrow(/版本|刷新/)
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_periods').get()).toMatchObject({ n: 1 })
  })
})

describe('临时工资核对：版本绑定和大额医疗观察值', () => {
  function declaration(): void {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(declarationFixture.rows as unknown[][]), '申报')
    state.workbooks.set('/virtual/declaration.xlsx', book)
  }

  it('个税 null 草稿只显示已填小计，补成明确 0 不改变在职税源和保险关卡', async () => {
    declaration()
    await saveTemporaryPayrollLedger(input([row({ otherDeductions: { ...row().otherDeductions, personalTax: null } })]))
    const missing = await runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')
    expect(missing.tax.temporaryPersonalTax).toBe(0)
    expect(missing.tax.temporaryPersonalTaxComplete).toBe(false)
    expect(missing.tax.note).toContain('已填小计')
    const ledger = await getTemporaryPayrollLedger({ period: '2026-09' })
    expect(ledger.rows[0].otherDeductions.personalTax).toBeNull()
    expect(ledger.lastReconciliation?.report.tax.temporaryPersonalTaxComplete).toBe(false)

    const explicitZero = { ...ledger.rows[0], otherDeductions: { ...ledger.rows[0].otherDeductions, personalTax: 0 } }
    await saveTemporaryPayrollLedger(input([explicitZero], 1))
    const complete = await runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')
    expect(complete.tax.temporaryPersonalTaxComplete).toBe(true)
    expect(complete.tax.temporaryPersonalTax).toBe(0)
    expect(complete.tax.activePersonalTax).toBe(missing.tax.activePersonalTax)
    expect(complete.tax.note).toBeUndefined()
    expect(complete.insurance).toEqual(missing.insurance)
    expect(complete.blockers).toEqual(missing.blockers)
    expect(complete.passed).toBe(missing.passed)
  })

  it('台账明确填写的大额医疗 0 不会被核对推算替换', async () => {
    declaration()
    await saveTemporaryPayrollLedger(input([row({
      personalInsurance: { ...row().personalInsurance, 'medical-large': 0 },
      employerInsurance: { ...row().employerInsurance, 'medical-large': 0 }, coverage: { medical: true }
    })]))
    const report = await runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')
    expect(report).toMatchObject({ importVersion: 1, largeMedical: { source: 'reported' }, ledgerAmounts: { largeMedicalPersonal: 0, largeMedicalEmployer: 0, largeMedicalPersonalComplete: true, largeMedicalEmployerComplete: true } })
    expect(report.insurance.items.find((item) => item.item === 'medical-large')?.personal?.temporary).toBe(0)
  })

  it('缺失的大额医疗推算只用于核对，旧版核对快照不能跟随新版生效', async () => {
    declaration()
    const saved = await saveTemporaryPayrollLedger(input([row({
      personalInsurance: { ...row().personalInsurance, 'medical-large': null },
      employerInsurance: { ...row().employerInsurance, 'medical-large': null }, coverage: { medical: true }
    })]))
    const report = await runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')
    expect(report).toMatchObject({ importVersion: 1, largeMedical: { source: 'derived', derivedAmount: 5 } })
    const current = await getTemporaryPayrollLedger({ period: '2026-09' })
    expect(current.rows).toEqual(saved.rows)
    expect(current.lastReconciliation?.importVersion).toBe(1)
    expect(current.lastReconciliation?.note).toContain('未写入')
    const next = await saveTemporaryPayrollLedger(input(current.rows, 1))
    expect(next.lastReconciliation).toBeNull()
    expect((await getTemporaryPayrollLedger({ period: '2026-09', version: 1 })).lastReconciliation?.importVersion).toBe(1)
  })

  it('仅缺一侧时不覆盖另一侧显式金额，部分人员缺额时不能按整月人数覆盖', async () => {
    declaration()
    const first = await saveTemporaryPayrollLedger(input([row({
      personalInsurance: { ...row().personalInsurance, 'medical-large': null },
      employerInsurance: { ...row().employerInsurance, 'medical-large': 0 }, coverage: { medical: true }
    })]))
    const oneSide = await runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')
    const large = oneSide.insurance.items.find((item) => item.item === 'medical-large')
    expect(large?.personal?.temporary).toBe(5)
    expect(large?.employer?.temporary).toBe(0)
    await saveTemporaryPayrollLedger(input([
      first.rows[0], row({ rowIndex: 2, idCard: 'TEMP-002', personalInsurance: { ...row().personalInsurance, 'medical-large': 5 }, coverage: { medical: true } })
    ], 1))
    const partial = await runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')
    expect(partial.insurance.items.find((item) => item.item === 'medical-large')?.personal?.temporary).toBe(5)
    expect(partial.blockers.join()).toContain('仅部分人员有来源')
  })

  it('核对保存时发现版本已变化，不能给新的当前版本写 passed/reconciling', async () => {
    declaration()
    await saveTemporaryPayrollLedger(input())
    state.beforeStatement = (sql) => {
      if (sql !== 'BEGIN IMMEDIATE') return
      state.beforeStatement = undefined
      state.db!.exec('UPDATE temporary_payroll_periods SET import_version=2')
    }
    await expect(runTemporaryPayrollReconcile('2026-09', '/virtual/declaration.xlsx')).rejects.toThrow(/版本|重新核对/)
    expect(state.db!.prepare('SELECT status FROM temporary_payroll_periods').get()).toMatchObject({ status: 'draft' })
    expect(state.db!.prepare('SELECT COUNT(*) AS n FROM temporary_payroll_reconciliations').get()).toMatchObject({ n: 0 })
  })
})

// R-GZ-20261018-DIFF: 新净额列使用普通同步字段规则，旧行NULL不改变计算。
it('净额及公积金口径持久化，旧版保持，普通同步列不会丢失',async()=>{
 const saved=await saveTemporaryPayrollLedger(input([row({preTaxNetPay:900,netHousingIncluded:true})]))
 expect(saved.rows[0].preTaxNetPay).toBe(900)
 expect(saved.rows[0].netHousingIncluded).toBe(true)
 const {isSynchronizedBusinessColumn}=await import('../../src/shared/sync/columnPolicy')
 const columns=state.db!.prepare('PRAGMA table_info(temporary_payroll_records)').all()
 for(const name of ['pre_tax_net_pay','net_housing_included']){
  const col=columns.find(c=>c.name===name)!
  expect(isSynchronizedBusinessColumn(col as never,{tableName:'temporary_payroll_records',hasFilePathColumns:false})).toBe(true)
 }
})
