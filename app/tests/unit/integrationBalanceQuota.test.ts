import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import ExcelJS from 'exceljs'

const state = vi.hoisted(() => ({
  db: null as any,
  dir: '',
  handlers: new Map<string, (...args: any[]) => any>(),
}))

vi.mock('electron', () => ({
  app: { getName: () => 'gongzi-reimbursement-electron', getPath: () => state.dir },
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: { handle: (name: string, fn: any) => state.handlers.set(name, fn) },
}))
vi.mock('../../src/main/reimbursement/db/client', () => ({
  getDb: () => state.db,
  runInTransaction: (fn: () => any) => state.db.transaction(fn)(),
}))
vi.mock('../../src/main/security/externalFileGuard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/security/externalFileGuard')>()
  return {
    ...actual,
    assertExternalArchiveForRead: async () => undefined,
  }
})
vi.mock('../../src/main/reimbursement/security/paths', () => ({
  assertImportReadableFile: (p: string) => p,
  authorizeImportFile: (p: string) => p,
  revokeImportFile: () => undefined,
}))
vi.mock('../../src/main/reimbursement/services/mobileInvoiceSyncService', () => ({
  schedulePushAccountSubjects: () => undefined,
}))
vi.mock('../../src/main/core/audit/auditLog', () => ({
  writeAuditLog: () => undefined,
}))

import { setupImportIpc } from '../../src/main/reimbursement/ipc/import'
import { setupCrudIpc } from '../../src/main/reimbursement/ipc/crud'
import { balanceService, integrationService } from '../../src/main/reimbursement/services/balanceService'

function makeDb() {
  const raw = new DatabaseSync(':memory:')
  const db = {
    prepare: (sql: string) => raw.prepare(sql),
    exec: (sql: string) => raw.exec(sql),
    close: () => raw.close(),
    transaction: (fn: any) => () => {
      raw.exec('BEGIN')
      try {
        const r = fn()
        raw.exec('COMMIT')
        return r
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
  }
  db.exec(readFileSync('src/main/reimbursement/db/migrations/002_init_reimbursement.sql', 'utf8'))
  // 为重复跳过/覆盖测试建业务唯一索引（贴合生产中按摘要+收款人+科目或主键导入的重复检测）
  db.exec(`CREATE UNIQUE INDEX uniq_integration_test_key ON integration(summary, payee_account)`)
  db.exec(`
    INSERT INTO balance (id, unit_name, dept_eco_class, indicator_source, plan_available, reimbursed_this_time, remaining, is_public_fund)
    VALUES
      (1, '测试学校', '30201', '公用经费', 5000.00, 0, 5000.00, 1),
      (2, '测试学校', '30211', '公用经费', 3000.00, 0, 3000.00, 1);
  `)
  return db
}

async function writeIntegrationXlsx(filePath: string, rows: Array<Record<string, unknown>>) {
  const wb = new ExcelJS.Workbook()
  const sheet = wb.addWorksheet('Sheet1')
  sheet.addRow(['金额', '摘要', '部门经济科目', '收款人', '账号'])
  for (const row of rows) {
    sheet.addRow([row.pay_amount, row.summary, row.dept_eco_class, row.payee_name, row.payee_account])
  }
  await wb.xlsx.writeFile(filePath)
}

const mapping = {
  '金额': 'pay_amount',
  '摘要': 'summary',
  '部门经济科目': 'dept_eco_class',
  '收款人': 'payee_name',
  '账号': 'payee_account',
}

function getBalance(deptEcoClass: string) {
  return state.db.prepare('SELECT id, plan_available, reimbursed_this_time, remaining FROM balance WHERE dept_eco_class = ?').get(deptEcoClass) as {
    id: number
    plan_available: number
    reimbursed_this_time: number
    remaining: number
  }
}

beforeEach(() => {
  state.db = makeDb()
  state.dir = mkdtempSync(join(tmpdir(), 'integration-quota-'))
  state.handlers.clear()
  setupImportIpc()
  setupCrudIpc()
})

afterEach(() => {
  state.db.close()
  rmSync(state.dir, { recursive: true, force: true })
})

describe('BUG-14 一体化支付数据预算额度扣减与恢复', () => {
  it('首次导入扣减、重复跳过不扣、增减覆盖按差额、换科目移转、有效撤销恢复，全部同步更新剩余额度且精确到分', async () => {
    const execute = state.handlers.get('import:execute')!
    const file1 = join(state.dir, 'import1.xlsx')
    await writeIntegrationXlsx(file1, [
      { pay_amount: 1000, summary: '支付办公费1', dept_eco_class: '30201', payee_name: '张三', payee_account: '6217001' },
    ])

    // 1. 首次成功导入 1000 元 -> 扣减 1000 元
    const r1 = await execute(null, { filePath: file1, tableName: 'integration', mapping, duplicateStrategy: 'skip' })
    expect(r1).toMatchObject({ success: true, insertedCount: 1, skippedCount: 0 })
    expect(getBalance('30201')).toMatchObject({ reimbursed_this_time: 1000, remaining: 4000 })

    // 2. 重复导入 1000 元（跳过）-> 额度不变
    const r2 = await execute(null, { filePath: file1, tableName: 'integration', mapping, duplicateStrategy: 'skip' })
    expect(r2).toMatchObject({ success: true, insertedCount: 0, skippedCount: 1 })
    expect(getBalance('30201')).toMatchObject({ reimbursed_this_time: 1000, remaining: 4000 })

    // 3. 1000 元覆盖为 1200 元 -> 再扣减 200 元
    const file2 = join(state.dir, 'import2.xlsx')
    await writeIntegrationXlsx(file2, [
      { pay_amount: 1200, summary: '支付办公费1', dept_eco_class: '30201', payee_name: '张三', payee_account: '6217001' },
    ])
    const r3 = await execute(null, { filePath: file2, tableName: 'integration', mapping, duplicateStrategy: 'overwrite' })
    expect(r3).toMatchObject({ success: true, insertedCount: 1 })
    expect(getBalance('30201')).toMatchObject({ reimbursed_this_time: 1200, remaining: 3800 })

    // 4. 1200 元覆盖为 800 元 -> 恢复 400 元
    const file3 = join(state.dir, 'import3.xlsx')
    await writeIntegrationXlsx(file3, [
      { pay_amount: 800, summary: '支付办公费1', dept_eco_class: '30201', payee_name: '张三', payee_account: '6217001' },
    ])
    const r4 = await execute(null, { filePath: file3, tableName: 'integration', mapping, duplicateStrategy: 'overwrite' })
    expect(r4).toMatchObject({ success: true, insertedCount: 1 })
    expect(getBalance('30201')).toMatchObject({ reimbursed_this_time: 800, remaining: 4200 })

    // 5. 覆盖变更记账科目（30201 -> 30211，金额仍 800）-> 恢复原科目 800，扣减新科目 800
    const file4 = join(state.dir, 'import4.xlsx')
    await writeIntegrationXlsx(file4, [
      { pay_amount: 800, summary: '支付办公费1', dept_eco_class: '30211', payee_name: '张三', payee_account: '6217001' },
    ])
    const r5 = await execute(null, { filePath: file4, tableName: 'integration', mapping, duplicateStrategy: 'overwrite' })
    expect(r5).toMatchObject({ success: true, insertedCount: 1 })
    expect(getBalance('30201')).toMatchObject({ reimbursed_this_time: 0, remaining: 5000 })
    expect(getBalance('30211')).toMatchObject({ reimbursed_this_time: 800, remaining: 2200 })

    // 6. 有效撤销 800 元记录 -> 恢复 800 元；重复撤销无效，不重复恢复
    const row = state.db.prepare('SELECT id FROM integration LIMIT 1').get() as { id: number }
    expect((integrationService as any).revoke(row.id)).toBe(true)
    expect(getBalance('30211')).toMatchObject({ reimbursed_this_time: 0, remaining: 3000 })
    expect((integrationService as any).revoke(row.id)).toBe(false)
    expect(getBalance('30211')).toMatchObject({ reimbursed_this_time: 0, remaining: 3000 })
  }, 15_000)

  it('分精度计算不产生浮点尾差，CRUD 新增与更新同步扣减/调整额度', async () => {
    const crudInsert = state.handlers.get('crud:insert')!
    const crudUpdate = state.handlers.get('crud:update')!

    const res1 = await crudInsert(null, 'integration', {
      pay_amount: 0.1,
      summary: '尾差1',
      dept_eco_class: '30201',
      payee_name: '甲',
      payee_account: 'A1',
    })
    expect(res1.success).toBe(true)
    const res2 = await crudInsert(null, 'integration', {
      pay_amount: 0.2,
      summary: '尾差2',
      dept_eco_class: '30201',
      payee_name: '乙',
      payee_account: 'A2',
    })
    expect(res2.success).toBe(true)
    expect(getBalance('30201').reimbursed_this_time).toBe(0.3)
    expect(getBalance('30201').remaining).toBe(4999.7)

    // 修改金额并换科目
    const upd = await crudUpdate(null, 'integration', Number(res2.data), {
      pay_amount: 100.05,
      dept_eco_class: '30211',
    })
    expect(upd.success).toBe(true)
    expect(getBalance('30201')).toMatchObject({ reimbursed_this_time: 0.1, remaining: 4999.9 })
    expect(getBalance('30211')).toMatchObject({ reimbursed_this_time: 100.05, remaining: 2899.95 })

    balanceService.recalculate()
    expect(getBalance('30211').remaining).toBe(2899.95)
  })
})
