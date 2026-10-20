import { backup, DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import JSZip from 'jszip'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ root: '', db: undefined as DatabaseSync | undefined, reader: undefined as DatabaseSync | undefined, failSnapshot: false }))
vi.mock('electron', () => ({ app: { isPackaged: true, getName: () => 'test', getVersion: () => 'test' }, dialog: {} }))
vi.mock('../../src/main/config/paths', () => ({
  get dataRoot() { return join(state.root, 'data') },
  get businessImportRoot() { return join(state.root, 'import') },
  get importFolder() { return join(state.root, 'import') },
  get salaryOutputRoot() { return join(state.root, 'salary') },
  get dataOutputRoot() { return join(state.root, 'output') },
  payrollInstance: { id: 'instance-1', displayName: '测试' }, ensureBusinessFolders: () => {}
}))
vi.mock('../../src/main/services/licenseService', () => ({}))
vi.mock('../../src/main/services/emergencyRestoreDatabase', () => ({}))
vi.mock('../../src/main/db/connection', () => ({
  getDatabasePath: () => join(state.root, 'data', 'salary-system.sqlite'),
  getDatabase: async () => ({
    backup: async (destination: string) => {
      if (state.failSnapshot) throw new Error('模拟快照失败')
      return backup(state.db!, destination)
    }
  }),
  exec: async (_db: unknown, sql: string) => { state.db!.exec(sql) },
  closeDatabase: async () => {}
}))
import { createBackup, createFullBackupAtPath } from '../../src/main/services/backup'

beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'payroll-wal-regression-'))
  state.failSnapshot = false
  mkdirSync(join(state.root, 'data'))
  const source = join(state.root, 'data', 'salary-system.sqlite')
  state.db = new DatabaseSync(source)
  state.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=0; CREATE TABLE sample(amount INTEGER); INSERT INTO sample VALUES(100); PRAGMA wal_checkpoint(TRUNCATE)')
  state.reader = new DatabaseSync(source)
  state.reader.exec('BEGIN')
  state.reader.prepare('SELECT * FROM sample').all()
  state.db.exec('INSERT INTO sample VALUES(200)')
  expect(state.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()).toMatchObject({ busy: 1 })
})
afterEach(() => {
  state.reader?.close()
  state.db?.close()
  rmSync(state.root, { recursive: true, force: true })
})
function expectCompleteSnapshot(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    expect(db.prepare('SELECT amount FROM sample ORDER BY amount').all()).toEqual([{ amount: 100 }, { amount: 200 }])
    expect(db.prepare('PRAGMA integrity_check').get()).toMatchObject({ integrity_check: 'ok' })
  } finally { db.close() }
}

it('R-GZ-20261020-BACKUP-WAL: 读连接阻止 checkpoint 时，普通备份仍包含 WAL 中已提交数据', async () => {
  expectCompleteSnapshot((await createBackup()).filePath)
})
it('R-GZ-20261020-BACKUP-WAL: 全量包中数据库是完整快照，清单与快照字节一致', async () => {
  const result = await createFullBackupAtPath(join(state.root, 'full.ljgzbackup'))
  const zip = await JSZip.loadAsync(readFileSync(result.filePath))
  const bytes = await zip.file('data/salary-system.sqlite')!.async('nodebuffer')
  const path = join(state.root, 'extracted.sqlite')
  writeFileSync(path, bytes)
  expectCompleteSnapshot(path)
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
  const entries = manifest.files.filter((entry: { zipPath: string }) => entry.zipPath === 'data/salary-system.sqlite')
  expect(entries).toHaveLength(1)
  expect(entries[0]).toMatchObject({ sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
  expect(zip.file('data/salary-system.sqlite-wal')).toBeNull()
})
it('R-GZ-20261020-BACKUP-WAL: 快照失败不能返回成功或发布半份备份', async () => {
  state.failSnapshot = true
  await expect(createBackup()).rejects.toThrow('模拟快照失败')
  await expect(createFullBackupAtPath(join(state.root, 'failed.ljgzbackup'))).rejects.toThrow('模拟快照失败')
  expect(readdirSync(state.root)).not.toContain('failed.ljgzbackup')
  expect(state.db!.prepare('SELECT COUNT(*) AS n FROM sample').get()).toMatchObject({ n: 2 })
})
