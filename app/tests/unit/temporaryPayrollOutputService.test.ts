import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import * as XLSX from 'xlsx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { temporaryPayrollOutputFixture } from '../fixtures/temporaryPayrollLedgerOutput'

const state = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined, root: '', enabled: true,
  windows: [] as Array<{ html: string; path: string; options: any; destroyed: boolean; printOptions?: any;
    events: Map<string, (event: { preventDefault(): void }) => void>; open?: () => { action: string } }>,
  cancelPrint: false, failPrint: false, failLoad: false, failCommit: false, failFileWrite: false, failFileCleanup: false,
  pdfWait: undefined as Promise<void> | undefined, pdfStarted: undefined as (() => void) | undefined
}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => state.db,
  all: async (_db: unknown, sql: string, params: unknown[] = []) => state.db!.prepare(sql).all(...params as []),
  get: async (_db: unknown, sql: string, params: unknown[] = []) => state.db!.prepare(sql).get(...params as []),
  run: async (_db: unknown, sql: string, params: unknown[] = []) => {
    if (state.failCommit && /^COMMIT/.test(sql)) throw new Error('虚构提交失败')
    state.db!.prepare(sql).run(...params as [])
  },
  runWithLastId: async (_db: unknown, sql: string, params: unknown[] = []) => {
    const result = state.db!.prepare(sql).run(...params as [])
    return { lastId: Number(result.lastInsertRowid), changes: result.changes }
  }
}))
vi.mock('../../src/main/config/paths', () => ({
  getUniqueDataOutputPath: (fileName: string) => {
    let filePath = join(state.root, fileName)
    for (let number = 2; existsSync(filePath); number += 1) filePath = join(state.root, fileName.replace(/(\.[^.]+)$/, `(${number})$1`))
    return filePath
  }
}))
vi.mock('../../src/main/services/historySalary', () => ({ historyUnitKey: (code: string, name: string) => `${code}|${name}` }))
vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({ unitImportCode: 'FICTIONAL', unitFullName: '虚构学校', hasTemporaryStaff: state.enabled })
}))
vi.mock('../../src/main/services/temporary-payroll/activeSideTotals', () => ({
  loadActiveSideTotals: async () => ({ idCards: new Set<string>(), names: new Set<string>() })
}))
vi.mock('node:fs', async (importActual) => {
  const original = await importActual<typeof import('node:fs')>()
  return { ...original,
    writeFileSync: (...args: Parameters<typeof original.writeFileSync>) => {
      if (state.failFileWrite && typeof args[0] === 'number') throw new Error('虚构写文件失败')
      return original.writeFileSync(...args)
    },
    rmSync: (...args: Parameters<typeof original.rmSync>) => {
      if (state.failFileCleanup && String(args[0]).endsWith('.xlsx')) throw new Error('虚构清理失败')
      return original.rmSync(...args)
    }
  }
})
vi.mock('electron', () => ({
  app: { getPath: () => state.root },
  BrowserWindow: class {
    stored: (typeof state.windows)[number]
    constructor(options: unknown) {
      this.stored = { html: '', path: '', options, destroyed: false, events: new Map() }
      state.windows.push(this.stored)
    }
    async loadFile(path: string) {
      this.stored.path = path
      this.stored.html = readFileSync(path, 'utf8')
      if (state.failLoad) throw new Error('虚构加载失败')
    }
    webContents = {
      setWindowOpenHandler: (handler: () => { action: string }) => { this.stored.open = handler },
      on: (event: string, handler: (event: { preventDefault(): void }) => void) => { this.stored.events.set(event, handler) },
      printToPDF: async () => { state.pdfStarted?.(); await state.pdfWait; return Buffer.from('%PDF-虚构窗口替身') },
      print: (options: unknown, callback: (success: boolean, reason: string) => void) => {
        this.stored.printOptions = options
        callback(!state.cancelPrint && !state.failPrint, state.cancelPrint ? 'Print job canceled' : state.failPrint ? '虚构打印失败' : '')
      }
    }
    showInactive() {}
    isDestroyed() { return this.stored.destroyed }
    destroy() { this.stored.destroyed = true }
  }
}))

import { saveTemporaryPayrollLedger } from '../../src/main/services/temporary-payroll/temporaryPayrollLedgerService'
import { ensureHistorySalarySchema } from '../../src/main/db/historySalarySchema'
import {
  exportTemporaryPayrollReportExcel,
  exportTemporaryPayrollReportPdf,
  getTemporaryPayrollReportHtml,
  printTemporaryPayrollReport
} from '../../src/main/services/temporary-payroll/temporaryPayrollOutputService'

const request = { period: '2026-10', version: 1 }
const count = (table: string): number => Number((state.db!.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count)
const seed = async () => {
  // 虚构三张表与历史库；退休表的一行确定当前工资期间，不引入在职身份。
  for (const name of ['在职工资', '退休工资', '其他工资']) state.db!.exec(`CREATE TABLE "${name}" ("业务年度" INTEGER,"月份" INTEGER)`)
  state.db!.exec('INSERT INTO "退休工资" ("业务年度","月份") VALUES (2026,10)')
  await ensureHistorySalarySchema(state.db as never)
  const fixture = temporaryPayrollOutputFixture()
  return saveTemporaryPayrollLedger({ period: fixture.period, expectedVersion: 0, rows: fixture.rows, funding: fixture.funding })
}

beforeEach(async () => {
  state.enabled = true
  state.root = mkdtempSync(join(tmpdir(), 'gzbz-temporary-output-'))
  state.db = new DatabaseSync(':memory:')
  state.db.exec('PRAGMA foreign_keys=ON')
  state.windows = []
  state.cancelPrint = state.failPrint = state.failLoad = state.failCommit = state.failFileWrite = state.failFileCleanup = false
  state.pdfWait = state.pdfStarted = undefined
  await seed()
})
afterEach(() => {
  state.failFileCleanup = false
  state.db?.close()
  state.db = undefined
  rmSync(state.root, { recursive: true, force: true })
})

describe('临时工资输出服务：实际台账服务、SQLite 与 XLSX，隔离打印设备', () => {
  it('R-GZ-20261018-TEMP：停用时拒绝全部输出且保留已保存数据', async () => {
    const before = state.db!.prepare('SELECT * FROM temporary_payroll_periods').all()
    state.enabled = false
    for (const output of [getTemporaryPayrollReportHtml, exportTemporaryPayrollReportExcel, exportTemporaryPayrollReportPdf, printTemporaryPayrollReport]) {
      await expect(output(request)).rejects.toThrow('未启用临时人员')
    }
    expect(state.db!.prepare('SELECT * FROM temporary_payroll_periods').all()).toEqual(before)
    expect(readdirSync(state.root)).toEqual([])
  })

  it('预览只读指定版本全月数据，不创建快照或本机文件记录', async () => {
    const result = await getTemporaryPayrollReportHtml(request)
    expect(result.outputId).toBe(0)
    expect(result.includeEmployer).toBe(false)
    expect(result.html).toContain('虚构乙')
    expect(result.html).toContain('1230.00')
    expect(result.html).not.toContain('单位承担合计')
    expect(count('temporary_payroll_outputs')).toBe(0)
    expect(count('temporary_payroll_local_files')).toBe(0)
    expect(readdirSync(state.root)).toEqual([])
  })

  it('Excel 为数值金额与明确文本单元格，导出完整台账并保留账号前导零及恶意公式样式文字', async () => {
    state.db!.prepare('UPDATE temporary_payroll_records SET remark=? WHERE row_index=7')
      .run('=HYPERLINK("https://example.test","虚构")')
    const result = await exportTemporaryPayrollReportExcel(request)
    const workbook = XLSX.readFile(result.filePath, { cellFormula: true, cellNF: true })
    expect(result.includeEmployer).toBe(true)
    expect(workbook.SheetNames).toEqual(['临时人员工资明细', '五险一金汇总', '资金归属', '人员及参保资料', '来源说明'])
    const salary = workbook.Sheets['临时人员工资明细']
    const rows = XLSX.utils.sheet_to_json<unknown[]>(salary, { header: 1 })
    const netColumn = rows[1].indexOf('实发工资')
    expect(salary[XLSX.utils.encode_cell({ r: 2, c: netColumn })]).toMatchObject({ t: 'n', v: 1030 })
    const remark = salary[XLSX.utils.encode_cell({ r: 2, c: rows[1].indexOf('备注') })]
    expect(remark.t).toBe('s')
    expect(remark.v).toBe('=HYPERLINK("https://example.test","虚构")')
    expect(remark.f).toBeUndefined()
    const profile = workbook.Sheets['人员及参保资料']
    expect(profile.H3).toMatchObject({ t: 's', v: '0012345678901234' })
    expect(basename(result.filePath)).toMatch(/^临时人员工资明细_2026-10_v1_\d{8}-\d{6}\.xlsx$/)
    const output = state.db!.prepare('SELECT * FROM temporary_payroll_outputs').get() as Record<string, unknown>
    const saved = JSON.parse(String(output.report_json))
    expect(saved.version).toBe(1)
    expect(saved.rows).toHaveLength(2)
    expect(saved.rows[0].employerInsurance.housing).toBe(75)
    expect(saved.outputOptions).toEqual({ format: 'excel', includeEmployer: true })
    expect(String(output.report_json)).not.toContain(state.root)
    expect(output.voucher_json).toBe('{}')
    const local = state.db!.prepare('SELECT absolute_path FROM temporary_payroll_local_files').get() as { absolute_path: string }
    expect(local.absolute_path).toBe(result.filePath)
  })

  it('同一版本再次导出不覆盖文件，Excel 可以显式匹配默认打印列', async () => {
    const first = await exportTemporaryPayrollReportExcel({ ...request, includeEmployer: false })
    const original = readFileSync(first.filePath)
    const second = await exportTemporaryPayrollReportExcel({ ...request, includeEmployer: false })
    expect(second.filePath).not.toBe(first.filePath)
    expect(readFileSync(first.filePath)).toEqual(original)
    const sheet = XLSX.readFile(second.filePath).Sheets['临时人员工资明细']
    expect(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 })[1]).not.toContain('养老单位')
    expect(count('temporary_payroll_outputs')).toBe(2)
  })

  it('当前版改变后拒绝旧版冒充当前，明确历史可从已保存快照重出旧金额与资金配置', async () => {
    const old = await exportTemporaryPayrollReportExcel(request)
    const changed = temporaryPayrollOutputFixture()
    changed.rows[0].earnings.basicSalary = 5000
    changed.funding.salary.fundNature = '新版资金'
    await saveTemporaryPayrollLedger({ period: request.period, expectedVersion: 1, rows: changed.rows, funding: changed.funding })
    await expect(getTemporaryPayrollReportHtml(request)).rejects.toThrow('新版本')
    await expect(exportTemporaryPayrollReportExcel(request)).rejects.toThrow('新版本')
    const history = await getTemporaryPayrollReportHtml({ ...request, requireCurrent: false })
    expect(history.outputId).toBe(old.outputId)
    expect(history.historical).toBe(true)
    expect(history.html).toContain('历史版本')
    expect(history.html).toContain('1230.00')
    expect(history.html).toContain('虚构工资资金')
    expect(history.html).not.toContain('新版资金')
    const historicFile = await exportTemporaryPayrollReportExcel({ ...request, requireCurrent: false })
    expect((state.db!.prepare('SELECT outdated FROM temporary_payroll_outputs WHERE id=?').get(historicFile.outputId) as { outdated: number }).outdated).toBe(1)
  })

  it('同步到另一数据库的快照可重出，不读取原始文件或另一台机器的绝对路径', async () => {
    const first = await exportTemporaryPayrollReportExcel(request)
    const saved = state.db!.prepare('SELECT report_json FROM temporary_payroll_outputs WHERE id=?').get(first.outputId) as { report_json: string }
    state.db!.close()
    state.db = new DatabaseSync(':memory:')
    await seed()
    state.db.prepare('INSERT INTO temporary_payroll_outputs(period_id,kind,report_json) VALUES(1,?,?)').run('ledger-excel', saved.report_json)
    const second = await exportTemporaryPayrollReportExcel(request)
    expect(second.filePath).not.toBe(first.filePath)
    expect(count('temporary_payroll_local_files')).toBe(1)
    const html = await getTemporaryPayrollReportHtml(request)
    expect(html.html).toContain('1230.00')
    expect(html.html).toContain('虚构工资项目')
  })

  it('PDF 与预览使用相同表格，安全窗口拒绝脚本、导航和新窗口，结束清理临时 HTML', async () => {
    const preview = await getTemporaryPayrollReportHtml({ ...request, includeEmployer: true })
    const result = await exportTemporaryPayrollReportPdf({ ...request, includeEmployer: true })
    expect(existsSync(result.filePath)).toBe(true)
    const window = state.windows[0]
    expect(window.html).toBe(preview.html)
    expect(window.options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false })
    expect(window.options.webPreferences.partition).not.toMatch(/^persist:/)
    expect(window.open?.()).toEqual({ action: 'deny' })
    for (const event of ['will-navigate', 'will-redirect']) {
      const preventDefault = vi.fn()
      window.events.get(event)!({ preventDefault })
      expect(preventDefault).toHaveBeenCalledOnce()
    }
    expect(window.destroyed).toBe(true)
    expect(existsSync(window.path)).toBe(false)
    expect(readdirSync(state.root)).toEqual([basename(result.filePath)])
  })

  it('打印取消和失败都不写输出；成功不改付款状态且记录包含原始完整金额', async () => {
    state.cancelPrint = true
    expect((await printTemporaryPayrollReport(request)).cancelled).toBe(true)
    expect(count('temporary_payroll_outputs')).toBe(0)
    state.cancelPrint = false
    state.failPrint = true
    await expect(printTemporaryPayrollReport(request)).rejects.toThrow('虚构打印失败')
    expect(count('temporary_payroll_outputs')).toBe(0)
    state.failPrint = false
    state.db!.prepare("UPDATE temporary_payroll_periods SET salary_payment_status='paid'").run()
    const printed = await printTemporaryPayrollReport({ ...request, printerName: 'FictionalPrinter' })
    expect(printed.cancelled).toBe(false)
    expect(printed.includeEmployer).toBe(false)
    expect(count('temporary_payroll_outputs')).toBe(1)
    expect(count('temporary_payroll_local_files')).toBe(0)
    expect(state.windows.at(-1)!.printOptions).toMatchObject({ silent: true, deviceName: 'FictionalPrinter', landscape: true, pageSize: 'A4' })
    expect(state.windows.at(-1)!.html).not.toContain('养老单位')
    const period = state.db!.prepare('SELECT status,salary_payment_status FROM temporary_payroll_periods').get()
    expect(period).toEqual({ status: 'draft', salary_payment_status: 'paid' })
    expect(state.windows.every((window) => window.destroyed && !existsSync(window.path))).toBe(true)
  })

  it('写文件失败或 DB 提交失败时清理本次文件及事务，不影响既有输出', async () => {
    const existing = await exportTemporaryPayrollReportExcel(request)
    const original = readFileSync(existing.filePath)
    state.failFileWrite = true
    await expect(exportTemporaryPayrollReportExcel(request)).rejects.toThrow('虚构写文件失败')
    state.failFileWrite = false
    state.failCommit = true
    await expect(exportTemporaryPayrollReportExcel(request)).rejects.toThrow('虚构提交失败')
    state.failCommit = false
    expect(count('temporary_payroll_outputs')).toBe(1)
    expect(count('temporary_payroll_local_files')).toBe(1)
    expect(readFileSync(existing.filePath)).toEqual(original)
    expect(readdirSync(state.root)).toEqual([basename(existing.filePath)])
  })

  it('补偿失败会同时报告原错误和保留文件路径，不吞掉清理错误', async () => {
    state.failCommit = true
    state.failFileCleanup = true
    let caught: unknown
    try { await exportTemporaryPayrollReportExcel(request) } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(AggregateError)
    expect((caught as Error).message).toContain(state.root)
    expect((caught as AggregateError).errors.map((error) => String(error))).toEqual([
      'Error: 虚构提交失败', 'Error: 虚构清理失败'
    ])
    expect(count('temporary_payroll_outputs')).toBe(0)
    expect(readdirSync(state.root).filter((file) => file.endsWith('.xlsx'))).toHaveLength(1)
  })

  it('HTML 加载失败清理窗口和临时目录，不生成 PDF 记录', async () => {
    state.failLoad = true
    await expect(exportTemporaryPayrollReportPdf(request)).rejects.toThrow('虚构加载失败')
    expect(state.windows[0].destroyed).toBe(true)
    expect(readdirSync(state.root)).toEqual([])
    expect(count('temporary_payroll_outputs')).toBe(0)
  })

  it('从读取版本到 PDF 写出期间占有业务锁，并发台账保存被拒绝', async () => {
    let release!: () => void
    const started = new Promise<void>((resolve) => { state.pdfStarted = resolve })
    state.pdfWait = new Promise<void>((resolve) => { release = resolve })
    const running = exportTemporaryPayrollReportPdf(request)
    await started
    const fixture = temporaryPayrollOutputFixture()
    await expect(saveTemporaryPayrollLedger({ period: request.period, expectedVersion: 1, rows: fixture.rows, funding: fixture.funding }))
      .rejects.toThrow('导出临时工资 PDF')
    release()
    const result = await running
    expect(result.version).toBe(1)
    expect(count('temporary_payroll_periods')).toBe(1)
    expect(count('temporary_payroll_outputs')).toBe(1)
  })

  it('月份版本与布尔选项严格验证，不能用字符串 false 绕过当前版本守卫', async () => {
    await expect(getTemporaryPayrollReportHtml({ ...request, version: 0 })).rejects.toThrow('已保存')
    await expect(getTemporaryPayrollReportHtml({ ...request, period: '2026-13' })).rejects.toThrow('已保存')
    await expect(getTemporaryPayrollReportHtml({ ...request, requireCurrent: 'false' as never })).rejects.toThrow('选项无效')
    await expect(getTemporaryPayrollReportHtml({ ...request, version: 99 })).rejects.toThrow('不存在')
    expect(count('temporary_payroll_outputs')).toBe(0)
  })
})
