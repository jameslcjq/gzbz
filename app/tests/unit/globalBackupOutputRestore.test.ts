import JSZip from 'jszip'
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const archiveGuard = vi.hoisted(() => vi.fn(() => 'safe'))
vi.mock('../../src/main/services/archiveRestoreGuard', () => ({ guardArchiveRestore: archiveGuard }))
const roots = vi.hoisted(() => {
  const root = `${(process.env.TEMP || process.env.TMPDIR || '/tmp').replace(/\\/g, '/')}/global-backup-output-${Date.now()}-${Math.random().toString(16).slice(2)}`
  return {
    root,
    dataRoot: `${root}/gzbzdata`,
    importRoot: `${root}/数据导入`,
    salaryOutputRoot: `${root}/工资数据`,
    dataOutputRoot: `${root}/数据输出`,
    databasePath: `${root}/gzbzdata/salary-system.sqlite`
  }
})

vi.mock('../../src/main/reimbursement/paths', () => ({
  getBusinessImportRootDir: () => roots.importRoot,
  getDataRootDir: () => roots.dataRoot,
  getDatabasePath: () => roots.databasePath,
  getWatchDir: () => roots.importRoot
}))

vi.mock('../../src/main/config/paths', () => ({
  dataRoot: roots.dataRoot, businessImportRoot: roots.importRoot, importFolder: roots.importRoot,
  ensureBusinessFolders: () => undefined, payrollInstance: { id: 'instance-1', displayName: '实例一' },
  salaryOutputRoot: roots.salaryOutputRoot,
  dataOutputRoot: roots.dataOutputRoot
}))

vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) => key === 'unit'
    ? JSON.stringify({ unitFullName: '测试小学', unitImportCode: 'TEST001', unitShort: '测试' })
    : '',
  setSetting: () => undefined
}))

vi.mock('../../src/main/reimbursement/db/client', async () => {
  const nodeFs = await import('node:fs')
  return {
    getDb: () => ({
      backup: async (snapshotPath: string) => {
        nodeFs.copyFileSync(roots.databasePath, snapshotPath)
      },
      pragma: () => undefined
    }),
    closeDb: () => undefined
  }
})

vi.mock('../../src/main/db/connection', () => ({
  getDatabase: async () => ({ backup: async (destination: string) => fs.copyFileSync(roots.databasePath, destination) }),
  exec: async () => undefined, closeDatabase: async () => undefined,
  getDatabasePath: () => roots.databasePath
}))

vi.mock('electron', () => ({
  app: { getName: () => 'test', getVersion: () => '2.6.6', getPath: () => roots.root, relaunch: () => undefined, exit: () => undefined },
  dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [path.join(roots.root, 'legacy.zip')] }), showMessageBox: async () => ({ response: 0 }) }
}))
vi.mock('../../src/main/services/licenseService', () => ({ getCachedLicenseStatus: async () => ({ valid: true }) }))
import { restoreFullBackup } from '../../src/main/services/backup'

import {
  restoreGlobalBackup
} from '../../src/main/reimbursement/services/globalBackupService'

function write(relativeRoot: string, relativePath: string, content: string): string {
  const target = path.join(relativeRoot, relativePath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content, 'utf8')
  return target
}

describe('全部备份恢复顶层输出目录', () => {
  beforeEach(() => {
    fs.rmSync(roots.root, { recursive: true, force: true })
    for (const dir of [roots.dataRoot, roots.importRoot, roots.salaryOutputRoot, roots.dataOutputRoot]) {
      fs.mkdirSync(dir, { recursive: true })
    }
    fs.writeFileSync(roots.databasePath, 'mock-sqlite-database')
  })

  afterAll(() => {
    fs.rmSync(roots.root, { recursive: true, force: true })
  })

  it('打包的工资数据与数据输出会在恢复时真正写回', async () => {
    const salaryFile = write(roots.salaryOutputRoot, '2026-08/工资归档.xlsx', 'salary-output')
    const dataFile = write(roots.dataOutputRoot, '统计报表.xlsx', 'data-output')
    const zip = new JSZip()
    zip.file('data/salary-system.sqlite', 'old-database')
    zip.file('salary-output/工资数据/2026-08/工资归档.xlsx', 'salary-output')
    zip.file('data-output/数据输出/统计报表.xlsx', 'data-output')
    zip.file('manifest.json', JSON.stringify({ unit: { unitName: '测试小学', unitCode: 'TEST001', unitShort: '测试' } }))
    const backup = { filePath: path.join(roots.root, 'legacy.zip') }
    fs.writeFileSync(backup.filePath, await zip.generateAsync({ type: 'nodebuffer' }))

    fs.rmSync(salaryFile, { force: true })
    fs.rmSync(dataFile, { force: true })
    fs.writeFileSync(salaryFile,'local-salary')
    archiveGuard.mockImplementationOnce(()=>{ throw new Error('档案不一致') })
    await expect(restoreGlobalBackup(backup.filePath)).rejects.toThrow('档案不一致')
    expect(fs.readFileSync(salaryFile,'utf8')).toBe('local-salary')
    expect(fs.readFileSync(roots.databasePath,'utf8')).toBe('mock-sqlite-database')
    const result = await restoreGlobalBackup(backup.filePath)

    expect(fs.readFileSync(salaryFile, 'utf8')).toBe('salary-output')
    expect(fs.readFileSync(dataFile, 'utf8')).toBe('data-output')
    expect(result.restoredFileCount).toBeGreaterThanOrEqual(3)
    expect(result.safetyBackupPath).toMatch(/\.ljgzbackup$/)
    expect(fs.existsSync(result.safetyBackupPath)).toBe(true)
    fs.rmSync(dataFile)
    const unified = await restoreFullBackup()
    expect(unified?.databaseIncluded).toBe(true)
    expect(fs.readFileSync(dataFile, 'utf8')).toBe('data-output')
  })
})
