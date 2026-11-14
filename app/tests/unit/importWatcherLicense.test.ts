import { afterEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const state = vi.hoisted(() => ({ root: '', valid: false, waitForMonthClose: false, commits: 0, worksheetName: '在职工资' }))
vi.mock('electron', () => ({ shell: {} }))
vi.mock('chokidar', () => ({ watch: () => ({ on: () => {}, close: async () => {} }) }))
vi.mock('../../src/main/config/paths', () => ({ get importFolder() { return state.root }, get importSucceededFolder() { return path.join(state.root, '已导入') }, get importFailedFolder() { return path.join(state.root, '导入失败') } }))
vi.mock('../../src/main/db/connection', () => ({ getDatabase: async () => ({}), all: async () => [], run: async () => {} }))
vi.mock('../../src/main/services/readExternalWorkbook', () => ({ readExternalWorkbook: async () => ({ SheetNames: ['测试'], Sheets: { 测试: {} } }) }))
vi.mock('../../src/main/services/worksheetInference', () => ({ inferWorksheet: async () => ({ worksheet: { name: state.worksheetName, worksheetId: 'test-active' } }) }))
vi.mock('../../src/main/services/personnelExpensePlanPrefill', () => ({ isPersonnelExpensePlanWorkbook: async () => false }))
vi.mock('../../src/main/reimbursement/services/invoiceWorkbookImport', () => ({ shouldRouteToInvoiceWorkbookFile: async () => false }))
vi.mock('../../src/main/services/licenseService', () => ({ getCachedLicenseStatus: async () => ({ valid: state.valid }) }))
vi.mock('../../src/main/services/excelImport', () => ({ commitExcelImport: async (_path: string, _sheet: string, options: any) => {
  expect(options.backgroundImport).toBe(true)
  const { assertBackgroundImportLicense } = await import('../../src/main/services/backgroundImportLicense')
  await assertBackgroundImportLicense()
  if (state.waitForMonthClose) {
    const { ImportDeferredError } = await import('../../src/main/services/importDeferred')
    throw new ImportDeferredError('等待月结，原文件保留')
  }
  state.commits += 1
  return { id: 1, rowCount: 1 }
} }))
afterEach(() => { vi.useRealTimers(); fs.rmSync(state.root, { recursive: true, force: true }) })
it.each(['license', 'month-close'])('R-GZ-20261014-26 / R-GZ-20261013-11: %s pause retains the source and resumes it', async reason => {
  vi.useFakeTimers(); vi.resetModules()
  state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-license-test-'))
  state.valid = reason !== 'license'; state.waitForMonthClose = reason === 'month-close'; state.commits = 0
  state.worksheetName = '在职工资'
  const source = path.join(state.root, 'fictional.xlsx')
  fs.writeFileSync(source, 'fictional workbook; parsing replaced in this test')
  const watcher = await import('../../src/main/services/excelImportWatcher')
  try {
    await watcher.startExcelImportWatcher()
    await vi.advanceTimersByTimeAsync(10000)
    expect(state.commits).toBe(0)
    expect(fs.existsSync(source)).toBe(true)
    expect(fs.readdirSync(path.join(state.root, '导入失败'))).toEqual([])
    expect((await watcher.getImportWatcherStatus()).logs.some(log => log.message.includes(reason === 'license' ? '授权恢复后自动重试' : '等待月结'))).toBe(true)
    state.valid = true
    state.waitForMonthClose = false
    await vi.advanceTimersByTimeAsync(30000)
    expect(state.commits).toBe(1)
    expect(fs.existsSync(source)).toBe(false)
    expect(fs.existsSync(path.join(state.root, '已导入', 'fictional.xlsx'))).toBe(true)
  } finally { await watcher.stopExcelImportWatcher() }
})

it.each(['人事信息','在编教职工基本信息','教职工学历','教职工教师资格','教职工任教信息','教职工工作履历','职级简历'])('R-HR-WEB-ONLY-20261114: preserves %s file without importing or moving it', async name => {
  vi.useFakeTimers(); vi.resetModules()
  state.root=fs.mkdtempSync(path.join(os.tmpdir(),'hr-web-only-'))
  state.valid=true;state.waitForMonthClose=false;state.commits=0;state.worksheetName=name
  const source=path.join(state.root,'fictional.xlsx');fs.writeFileSync(source,'synthetic file, parser boundary replaced')
  const watcher=await import('../../src/main/services/excelImportWatcher')
  try {
    await watcher.startExcelImportWatcher();await vi.advanceTimersByTimeAsync(40000)
    expect(state.commits).toBe(0)
    expect(fs.existsSync(source)).toBe(true)
    expect(fs.readdirSync(path.join(state.root,'已导入'))).toEqual([])
    expect(fs.readdirSync(path.join(state.root,'导入失败'))).toEqual([])
    expect((await watcher.getImportWatcherStatus()).logs.some(log=>log.message.includes('网页端'))).toBe(true)
  } finally {await watcher.stopExcelImportWatcher()}
})
