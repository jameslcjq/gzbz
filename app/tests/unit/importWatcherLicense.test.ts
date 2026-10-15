import { afterEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const state = vi.hoisted(() => ({ root: '', valid: false, commits: 0 }))
vi.mock('electron', () => ({ shell: {} }))
vi.mock('chokidar', () => ({ watch: () => ({ on: () => {}, close: async () => {} }) }))
vi.mock('../../src/main/config/paths', () => ({ get importFolder() { return state.root }, get importSucceededFolder() { return path.join(state.root, '已导入') }, get importFailedFolder() { return path.join(state.root, '导入失败') } }))
vi.mock('../../src/main/db/connection', () => ({ getDatabase: async () => ({}), all: async () => [], run: async () => {} }))
vi.mock('../../src/main/services/readExternalWorkbook', () => ({ readExternalWorkbook: async () => ({ SheetNames: ['测试'], Sheets: { 测试: {} } }) }))
vi.mock('../../src/main/services/worksheetInference', () => ({ inferWorksheet: async () => ({ worksheet: { name: '在职工资', worksheetId: 'test-active' } }) }))
vi.mock('../../src/main/services/personnelExpensePlanPrefill', () => ({ isPersonnelExpensePlanWorkbook: async () => false }))
vi.mock('../../src/main/reimbursement/services/invoiceWorkbookImport', () => ({ shouldRouteToInvoiceWorkbookFile: async () => false }))
vi.mock('../../src/main/services/licenseService', () => ({ getCachedLicenseStatus: async () => ({ valid: state.valid }) }))
vi.mock('../../src/main/services/excelImport', () => ({ commitExcelImport: async (_path: string, _sheet: string, options: any) => {
  expect(options.backgroundImport).toBe(true)
  const { assertBackgroundImportLicense } = await import('../../src/main/services/backgroundImportLicense')
  await assertBackgroundImportLicense()
  state.commits += 1
  return { id: 1, rowCount: 1 }
} }))
afterEach(() => { vi.useRealTimers(); fs.rmSync(state.root, { recursive: true, force: true }) })
it('R-GZ-20261014-26: paused watcher retains the source and resumes it after license recovery', async () => {
  vi.useFakeTimers(); vi.resetModules()
  state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-license-test-'))
  state.valid = false; state.commits = 0
  const source = path.join(state.root, 'fictional.xlsx')
  fs.writeFileSync(source, 'fictional workbook; parsing replaced in this test')
  const watcher = await import('../../src/main/services/excelImportWatcher')
  try {
    await watcher.startExcelImportWatcher()
    await vi.advanceTimersByTimeAsync(10000)
    expect(state.commits).toBe(0)
    expect(fs.existsSync(source)).toBe(true)
    expect(fs.readdirSync(path.join(state.root, '导入失败'))).toEqual([])
    expect((await watcher.getImportWatcherStatus()).logs.some(log => log.message.includes('授权恢复后自动重试'))).toBe(true)
    state.valid = true
    await vi.advanceTimersByTimeAsync(30000)
    expect(state.commits).toBe(1)
    expect(fs.existsSync(source)).toBe(false)
    expect(fs.existsSync(path.join(state.root, '已导入', 'fictional.xlsx'))).toBe(true)
  } finally { await watcher.stopExcelImportWatcher() }
})
