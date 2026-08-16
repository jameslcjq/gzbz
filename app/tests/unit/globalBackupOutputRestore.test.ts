import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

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
  getDatabase: async () => ({})
}))

import {
  createGlobalBackup,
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
    const backup = await createGlobalBackup()

    fs.rmSync(salaryFile, { force: true })
    fs.rmSync(dataFile, { force: true })
    const result = await restoreGlobalBackup(backup.filePath)

    expect(fs.readFileSync(salaryFile, 'utf8')).toBe('salary-output')
    expect(fs.readFileSync(dataFile, 'utf8')).toBe('data-output')
    expect(result.restoredFileCount).toBeGreaterThanOrEqual(3)
  })
})
