import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const state = vi.hoisted(() => ({ root: '', db: null as any, handlers: new Map<string, any>(), choose: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, fn: any) => state.handlers.set(name, fn) }, dialog: { showOpenDialog: (...args: any[]) => state.choose(...args) }, BrowserWindow: {} }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getInvoiceArchiveDir: () => state.root, getWatchDir: () => state.root }))
vi.mock('../../src/main/reimbursement/services/invoiceDedup', () => ({}))
vi.mock('../../src/main/reimbursement/services/pendingFileStore', () => ({}))
import { setupInvoiceIpc } from '../../src/main/reimbursement/ipc/invoice'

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
  raw.exec('CREATE TABLE invoice (id INTEGER PRIMARY KEY, file_path TEXT, file_hash TEXT)')
  raw.prepare('INSERT INTO invoice VALUES (1, ?, ?)').run(old, 'old-hash')
  state.db = { prepare: (sql: string) => raw.prepare(sql), transaction: (fn: any) => () => {
    raw.exec('BEGIN'); try { const result = fn(); raw.exec('COMMIT'); return result } catch (error) { raw.exec('ROLLBACK'); throw error }
  } }
  state.choose.mockResolvedValue({ canceled: false, filePaths: [source] })
  setupInvoiceIpc()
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
