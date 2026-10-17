import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { roleHasPermission } from '../../src/shared/permissions'
import { temporaryPayrollOutputFixture } from '../fixtures/temporaryPayrollLedgerOutput'
import type { SaveTemporaryPayrollLedgerInput } from '../../src/shared/temporaryPayrollLedger'

const state = vi.hoisted(() => ({
  roles: ['payroll-user'], licensed: true, initialized: true, logs: [] as string[],
  preview: vi.fn(), commit: vi.fn(), reconcile: vi.fn(), list: vi.fn(), get: vi.fn(), save: vi.fn(),
  html: vi.fn(), excel: vi.fn(), pdf: vi.fn(), print: vi.fn()
}))
vi.mock('electron', () => ({ ipcMain: {} }))
vi.mock('../../src/main/config/paths', () => ({ getImportPath: () => '/fictional-instance/import' }))
vi.mock('../../src/main/services/mainLog', () => ({
  appendMainLog: (_kind: string, _title: string, body: string) => state.logs.push(body)
}))
vi.mock('../../src/main/services/licenseService', () => ({
  getCachedLicenseStatus: async () => ({ valid: state.licensed, message: '测试授权无效' })
}))
vi.mock('../../src/main/core/permissions/permissions', () => ({
  assertPermission: (permission: Parameters<typeof roleHasPermission>[1]) => {
    if (!roleHasPermission(state.roles, permission)) throw new Error('缺少权限')
  }
}))
vi.mock('../../src/main/services/sync/syncBusinessGuard', () => ({
  assertIpcInitialSyncReady: async () => { if (!state.initialized) throw new Error('请完成首次同步') }
}))
vi.mock('../../src/main/services/temporary-payroll/temporaryPayrollStore', () => ({
  previewTemporaryPayrollImport: state.preview, commitTemporaryPayrollImport: state.commit
}))
vi.mock('../../src/main/services/temporary-payroll/temporaryPayrollReconcileService', () => ({ runTemporaryPayrollReconcile: state.reconcile }))
vi.mock('../../src/main/services/temporary-payroll/temporaryPayrollLedgerService', () => ({
  listTemporaryPayrollLedgerPeriods: state.list, getTemporaryPayrollLedger: state.get, saveTemporaryPayrollLedger: state.save
}))
vi.mock('../../src/main/services/temporary-payroll/temporaryPayrollOutputService', () => ({
  getTemporaryPayrollReportHtml: state.html, exportTemporaryPayrollReportExcel: state.excel,
  exportTemporaryPayrollReportPdf: state.pdf, printTemporaryPayrollReport: state.print
}))
import { registerTemporaryPayrollIpc } from '../../src/main/ipc/handlers/temporaryPayrollIpc'
import { createSecureIpcMain } from '../../src/main/ipc/ipcSecurity'
import { trustMainWindow } from '../../src/main/ipc/ipcGuard'

const handlers = new Map<string, (event: never, ...args: unknown[]) => unknown>()
const frame = { url: 'file:///fictional-app/index.html' }
const sender = { isDestroyed: () => false, mainFrame: frame }
const event = { sender, senderFrame: frame }
let api: import('../../src/preload/preload').SalaryApi

beforeEach(() => {
  state.roles = ['payroll-user']; state.licensed = true; state.initialized = true; state.logs.length = 0
  for (const value of Object.values(state)) if (vi.isMockFunction(value)) value.mockReset()
  handlers.clear()
  trustMainWindow(sender as never, frame.url)
  registerTemporaryPayrollIpc(createSecureIpcMain({ handle: (channel, listener) => { handlers.set(channel, listener as never) } }))
  // 执行真正的 preload：校验参数经过 contextBridge、授权包装和业务 IPC 后仍完整。
  const source = readFileSync(new URL('../../src/preload/preload.ts', import.meta.url), 'utf8')
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs', target: 'es2022' })
  const module = { exports: {} }
  const electron = {
    contextBridge: { exposeInMainWorld: (name: string, value: unknown) => { if (name === 'salaryApi') api = value as typeof api } },
    ipcRenderer: { invoke: (channel: string, ...args: unknown[]) => {
      const handler = handlers.get(channel)
      if (!handler) throw new Error('未注册测试通道：' + channel)
      return handler(event as never, ...args)
    } }
  }
  new Function('require', 'exports', 'module', 'process', code)(
    (id: string) => { if (id === 'electron') return electron; throw new Error('意外运行期依赖：' + id) },
    module.exports, module, { argv: ['test', '--payroll-instance-summary=' + encodeURIComponent('{}')] }
  )
})

describe('临时工资真实 preload → 安全 IPC 边界', () => {
  it('人工重导确认、期版本和来源指纹没有在桥接中丢失', async () => {
    const proof = { expectedVersion: 3, sourceContentHash: 'a'.repeat(64), confirmReplaceManualEdits: true }
    state.commit.mockResolvedValue({ importVersion: 4 })
    await expect(api.commitTemporaryPayrollImport(' 临时人员工资.xlsx ', '2026-10', proof)).resolves.toEqual({ importVersion: 4 })
    expect(state.commit).toHaveBeenCalledWith('/fictional-instance/import/临时人员工资.xlsx', '2026-10', proof)
  })

  it('保存传送完整单位和个人数据，真实审计日志不写人员、卡号和缴费明细', async () => {
    const ledger = temporaryPayrollOutputFixture()
    const input: SaveTemporaryPayrollLedgerInput = { period: ledger.period, expectedVersion: ledger.importVersion, rows: ledger.rows, funding: ledger.funding }
    state.save.mockResolvedValue(ledger)
    await expect(api.saveTemporaryPayrollLedger(input)).resolves.toEqual(ledger)
    expect(state.save).toHaveBeenCalledWith(input)
    const logs = state.logs.join('\n')
    expect(logs).toContain('[REDACTED]')
    for (const row of ledger.rows) {
      expect(logs).not.toContain(row.name); expect(logs).not.toContain(row.idCard); expect(logs).not.toContain(row.bankAccount)
    }
    expect(logs).not.toContain('employerInsurance'); expect(logs).not.toContain('personalInsurance')
    expect(logs).toContain('"success":true')
  })

  it('只读工资角色可查询和预览，不能保存、重新导入或实际输出', async () => {
    state.roles = ['payroll-viewer']
    await api.getTemporaryPayrollLedger({ period: '2026-10' })
    await api.listTemporaryPayrollLedgerPeriods()
    await api.getTemporaryPayrollReportHtml({ period: '2026-10', version: 3 })
    await api.previewTemporaryPayrollImport('临时工资.xlsx', '2026-10')
    expect(state.get).toHaveBeenCalledOnce(); expect(state.html).toHaveBeenCalledOnce()
    for (const [channel, backend] of [
      ['temporary-payroll:save-ledger', state.save], ['temporary-payroll:commit-import', state.commit],
      ['temporary-payroll:export-report-excel', state.excel], ['temporary-payroll:export-report-pdf', state.pdf],
      ['temporary-payroll:print-report', state.print]
    ] as const) {
      await expect(handlers.get(channel)!(event as never, {})).rejects.toThrow('缺少权限')
      expect(backend).not.toHaveBeenCalled()
    }
  })

  it('报账角色不得借预览读取工资，授权和首次同步检查仍在新增入口生效', async () => {
    state.roles = ['reimbursement-admin']
    await expect(api.getTemporaryPayrollLedger({ period: '2026-10' })).rejects.toThrow('缺少权限')
    await expect(api.previewTemporaryPayrollImport('临时工资.xlsx', '2026-10')).rejects.toThrow('缺少权限')
    state.roles = ['payroll-user']; state.licensed = false
    await expect(api.getTemporaryPayrollLedger({ period: '2026-10' })).rejects.toThrow('授权无效')
    state.roles = ['payroll-admin']; state.licensed = true; state.initialized = false
    await expect(api.exportTemporaryPayrollReportExcel({ period: '2026-10', version: 3 })).rejects.toThrow('首次同步')
    expect(state.get).not.toHaveBeenCalled(); expect(state.preview).not.toHaveBeenCalled(); expect(state.excel).not.toHaveBeenCalled()
  })

  it.each(['../other.xlsx', 'folder/file.xlsx', 'folder\\file.xlsx', 'bad\0.xlsx', '', 42, null])('导入拒绝非法来源 %j，不能越过本实例目录', async (name) => {
    await expect(api.previewTemporaryPayrollImport(name as string, '2026-10')).rejects.toThrow(/来源文件|文件名/)
    expect(state.preview).not.toHaveBeenCalled()
  })

  it('不接受绕过审计保护层的旧式裸保存对象', async () => {
    await expect(handlers.get('temporary-payroll:save-ledger')!(event as never, { period: '2026-10', rows: [] })).rejects.toThrow('缺少临时工资保存内容')
    expect(state.save).not.toHaveBeenCalled()
  })
})
