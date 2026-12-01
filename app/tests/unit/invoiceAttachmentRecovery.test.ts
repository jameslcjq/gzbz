import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import ts from 'typescript'

const state = vi.hoisted(() => ({ root: '', db: null as any, handlers: new Map<string, any>(), choose: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, fn: any) => state.handlers.set(name, fn) }, dialog: { showOpenDialog: (...args: any[]) => state.choose(...args) }, BrowserWindow: {} }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getInvoiceArchiveDir: () => state.root, getWatchDir: () => state.root }))
vi.mock('../../src/main/reimbursement/services/invoiceDedup', () => ({ findHardDuplicate: () => null }))
vi.mock('../../src/main/reimbursement/services/pendingFileStore', () => ({}))
vi.mock('../../src/main/core/audit/auditLog', () => ({ writeAuditLog: vi.fn() }))
vi.mock('../../src/main/reimbursement/services/paymentService', () => ({ paymentService: {} }))
vi.mock('../../src/main/reimbursement/services/mobileInvoiceSyncService', () => ({ schedulePushAccountSubjects: vi.fn() }))
import { setupInvoiceIpc } from '../../src/main/reimbursement/ipc/invoice'
import { setupCrudIpc } from '../../src/main/reimbursement/ipc/crud'
import { saveInstallment } from '../../src/main/reimbursement/services/invoiceInstallmentService'

let raw: DatabaseSync
let old: string
let source: string
const row = () => raw.prepare('SELECT * FROM invoice WHERE id=1').get() as any
const attach = () => state.handlers.get('invoice:attachFileToRecord')(null, { invoiceId: 1, currentFilePath: old })
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)])
beforeEach(() => {
  state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'invoice-attachment-test-'))
  old = path.join(state.root, 'old.pdf'); source = path.join(state.root, 'new.pdf')
  fs.writeFileSync(old, 'fictional old attachment'); fs.writeFileSync(source, 'fictional new attachment')
  raw = new DatabaseSync(':memory:')
  raw.exec(`CREATE TABLE invoice (id INTEGER PRIMARY KEY, file_path TEXT, file_hash TEXT,
    pay_amount REAL DEFAULT 100, total_amount REAL DEFAULT 100, status TEXT DEFAULT '待报销',
    reimbursement_entries TEXT DEFAULT '[]', reimbursement_date TEXT, batch_no TEXT,
    reimbursement_subject TEXT, summary TEXT, dept_eco_class TEXT)`)
  raw.prepare('INSERT INTO invoice (id, file_path, file_hash) VALUES (1, ?, ?)').run(old, 'old-hash')
  state.db = { prepare: (sql: string) => raw.prepare(sql), transaction: (fn: any) => () => {
    raw.exec('BEGIN'); try { const result = fn(); raw.exec('COMMIT'); return result } catch (error) { raw.exec('ROLLBACK'); throw error }
  } }
  state.choose.mockResolvedValue({ canceled: false, filePaths: [source] })
  setupInvoiceIpc()
  setupCrudIpc()
})
afterEach(() => { vi.restoreAllMocks(); state.choose.mockReset(); raw.close(); fs.rmSync(state.root, { recursive: true, force: true }) })

it('R-GZ-20261014-44: failed database write preserves the old link and removes the new orphan', async () => {
  raw.exec("CREATE TRIGGER reject_update BEFORE UPDATE ON invoice BEGIN SELECT RAISE(ABORT, 'injected write failure'); END")
  expect((await attach()).success).toBe(false)
  expect(row().file_path).toBe(old)
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(files(state.root).sort()).toEqual([old, source].sort())
})
it('R-GZ-20261014-44: failed old-file move leaves the database and old link unchanged', async () => {
  vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('injected move failure') })
  expect((await attach()).success).toBe(false)
  expect(row().file_path).toBe(old)
  expect(fs.existsSync(old)).toBe(true)
  expect(files(state.root).sort()).toEqual([old, source].sort())
})
it('R-GZ-20261014-44: rejects changes made while the file dialog is open', async () => {
  state.choose.mockImplementation(async () => { raw.prepare('UPDATE invoice SET file_path=? WHERE id=1').run(source); return { canceled: false, filePaths: [source] } })
  expect((await attach()).success).toBe(false)
  expect(row().file_path).toBe(source)
  expect(fs.existsSync(old)).toBe(true)
})
it('R-GZ-20261014-44: deleted record cannot report a successful attachment', async () => {
  raw.exec('DELETE FROM invoice')
  expect((await attach()).success).toBe(false)
  expect(files(state.root).sort()).toEqual([old, source].sort())
})
it('R-GZ-20261014-44: successful replacement preserves the old file in trash', async () => {
  const result = await attach()
  expect(result.success).toBe(true)
  expect(fs.readFileSync(row().file_path, 'utf8')).toBe('fictional new attachment')
  expect(fs.readFileSync(result.data.oldFileMovedTo, 'utf8')).toBe('fictional old attachment')
})
it('R-GZ-20261014-44: canceled selection makes no changes', async () => {
  state.choose.mockResolvedValue({ canceled: true, filePaths: [] })
  expect((await attach()).data.canceled).toBe(true)
  expect(row().file_path).toBe(old)
  expect(files(state.root).sort()).toEqual([old, source].sort())
})
it('R-GZ-20261014-44: transaction commit failure restores the moved file', async () => {
  state.db.transaction = (fn: any) => () => {
    raw.exec('BEGIN'); try { fn(); throw new Error('injected commit failure') } finally { raw.exec('ROLLBACK') }
  }
  expect((await attach()).success).toBe(false)
  expect(row().file_path).toBe(old)
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(files(state.root).sort()).toEqual([old, source].sort())
})
it('R-GZ-20261014-44: stale client path cannot move an unrelated file', async () => {
  const result = await state.handlers.get('invoice:attachFileToRecord')(null, { invoiceId: 1, currentFilePath: source })
  expect(result.success).toBe(true)
  expect(fs.existsSync(source)).toBe(true)
  expect(fs.existsSync(old)).toBe(false)
  expect(fs.readFileSync(result.data.oldFileMovedTo, 'utf8')).toBe('fictional old attachment')
})

function deleteFromList(selected: any[] = []) {
  const component = fs.readFileSync(path.resolve('src/renderer/src/reimbursement/modules/reimbursement/views/InvoiceList.vue'), 'utf8')
  const script = component.slice(component.indexOf('async function handleDelete('), component.indexOf('// 软挡警告的展示逻辑'))
  const messages = { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
  const bindings = {
    window: { api: {
      invoice: { deleteFile: (filePath: string) => state.handlers.get('invoice:deleteFile')(null, filePath) },
      crud: { delete: (repo: string, id: number) => state.handlers.get('crud:delete')(null, repo, id) }
    } },
    selectedRows: { value: selected }, ElMessage: messages, fetchData: vi.fn()
  }
  const js = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const api = new Function(...Object.keys(bindings), `${js}; return { handleDelete, handleBatchDelete };`)(...Object.values(bindings))
  return { ...api, messages }
}

function reimburse(amount: number) {
  saveInstallment(state.db, 1, '2026-01-15', 'TEST-BATCH', {
    amount, invoiceNo: 'TEST-INVOICE', payeeName: '测试收款人', payeeBank: '测试银行', payeeAccount: 'TEST-ACCOUNT',
    reimbursementSubject: '办公费', summary: '测试报账', deptEcoClass: '30201', remark: ''
  })
}

it.each([40, 100])('R-GZ-20261014-44: list deletion rejected after reimbursement of %s retains the attachment', async amount => {
  reimburse(amount)
  const h = deleteFromList()
  await h.handleDelete(row())
  expect(row().file_path).toBe(old)
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining('先撤销相关批次'))
  expect(h.messages.success).not.toHaveBeenCalled()
})

it('R-GZ-20261014-44: failed record deletion leaves the record and file together', async () => {
  raw.exec("CREATE TRIGGER reject_delete BEFORE DELETE ON invoice BEGIN SELECT RAISE(ABORT, 'injected delete failure'); END")
  const h = deleteFromList()
  await h.handleDelete(row())
  expect(row().file_path).toBe(old)
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining('injected delete failure'))
})

it('R-GZ-20261014-44: failed trash move rolls back record deletion', async () => {
  vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('injected move failure') })
  const h = deleteFromList()
  await h.handleDelete(row())
  expect(row()?.file_path).toBe(old)
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining('injected move failure'))
})

function failDeleteCommit() {
  state.db.transaction = (fn: any) => () => {
    raw.exec('BEGIN'); try { fn(); throw new Error('injected delete commit failure') } finally { raw.exec('ROLLBACK') }
  }
}

it('R-GZ-20261014-44: failed delete commit restores the attachment after the database rollback', async () => {
  failDeleteCommit()
  const h = deleteFromList()
  await h.handleDelete(row())
  expect(row()?.file_path).toBe(old)
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(files(state.root).sort()).toEqual([old, source].sort())
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining('injected delete commit failure'))
})

it('R-GZ-20261014-44: compensation failure is reported with the retained trash path', async () => {
  failDeleteCommit()
  const rename = fs.renameSync.bind(fs)
  vi.spyOn(fs, 'renameSync').mockImplementationOnce(rename).mockImplementation(() => { throw new Error('injected restore failure') })
  const h = deleteFromList()
  await h.handleDelete(row())
  expect(row()?.file_path).toBe(old)
  const retained = files(state.root).find(file => file.includes(`${path.sep}_trash${path.sep}`))
  expect(retained).toBeTruthy()
  expect(fs.readFileSync(retained!, 'utf8')).toBe('fictional old attachment')
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining('injected restore failure'))
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining(retained!))
  expect(h.messages.success).not.toHaveBeenCalled()
})

it('R-GZ-20261014-44: mixed batch deletion keeps rejected files and reports both outcomes', async () => {
  reimburse(40)
  const second = path.join(state.root, 'second.pdf')
  fs.writeFileSync(second, 'fictional second attachment')
  raw.prepare('INSERT INTO invoice (id, file_path) VALUES (2, ?)').run(second)
  const h = deleteFromList([row(), raw.prepare('SELECT * FROM invoice WHERE id=2').get()])
  await h.handleBatchDelete()
  expect(row().file_path).toBe(old)
  expect(fs.existsSync(old)).toBe(true)
  expect(raw.prepare('SELECT * FROM invoice WHERE id=2').get()).toBeUndefined()
  expect(fs.existsSync(second)).toBe(false)
  expect(h.messages.success).toHaveBeenCalledWith(expect.stringContaining('已删除 1 张'))
  expect(h.messages.error).toHaveBeenCalledWith(expect.stringContaining('先撤销相关批次'))
})

it('R-GZ-20261014-44: deletion uses the current database attachment and leaves a stale UI path alone', async () => {
  const stale = row()
  raw.prepare('UPDATE invoice SET file_path=? WHERE id=1').run(source)
  const h = deleteFromList()
  await h.handleDelete(stale)
  expect(row()).toBeUndefined()
  expect(fs.readFileSync(old, 'utf8')).toBe('fictional old attachment')
  expect(fs.existsSync(source)).toBe(false)
  expect(files(state.root).some(file => file.includes(`${path.sep}_trash${path.sep}`) && fs.readFileSync(file, 'utf8') === 'fictional new attachment')).toBe(true)
  expect(h.messages.success).toHaveBeenCalled()
})
