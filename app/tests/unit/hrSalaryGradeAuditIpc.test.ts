vi.mock('../../src/main/services/payrollPublication',()=>({exportPayrollPublication:vi.fn()}))
vi.mock('../../src/main/services/payrollPersonnelSnapshot',()=>({importPayrollPersonnelSnapshot:vi.fn()}))
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { beforeEach, expect, it, vi } from 'vitest'
import { roleHasPermission } from '../../src/shared/permissions'

const state = vi.hoisted(() => ({ roles: ['payroll-viewer'], licensed: true, ready: true, preview: vi.fn(), export: vi.fn(), audit: vi.fn(), list: vi.fn(), save: vi.fn(), standard: vi.fn(), void: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: {} }))
vi.mock('../../src/main/services/hrWorksheetExchange', () => ({ writeHrWorksheetExport: vi.fn(), previewHrWorksheets: vi.fn(), applyHrWorksheets: vi.fn() }))
vi.mock('../../src/main/services/hrGradeAuditQueue', () => ({ hrGradeAuditCollaboration: vi.fn(async () => ({tasks:[]})) }))
vi.mock('../../src/main/core/audit/auditLog', () => ({ writeAuditLog: state.audit }))
vi.mock('../../src/main/core/permissions/permissions', () => ({ assertPermission: (permission: Parameters<typeof roleHasPermission>[1]) => {
  if (!roleHasPermission(state.roles, permission)) throw new Error('缺少权限')
} }))
vi.mock('../../src/main/services/licenseService', () => ({ getCachedLicenseStatus: async () => ({ valid: state.licensed, message: '测试授权无效' }) }))
vi.mock('../../src/main/services/sync/syncBusinessGuard', () => ({ assertIpcInitialSyncReady: async () => { if (!state.ready) throw new Error('请完成首次同步') } }))
vi.mock('../../src/main/services/hrSalaryGradeAudit', () => ({ previewHrSalaryGradeAudit: state.preview, exportHrSalaryGradeAudit: state.export }))
vi.mock('../../src/main/services/hrSalaryGradeEvidence', () => ({ listHrSalaryGradeEvidence: state.list, saveHrPostAppointment: state.save, saveSalaryPostStandard: state.standard, voidHrSalaryGradeEvidence: state.void }))
// 只替换本次通道不调用的其他业务边界，防止注册模块引入生产路径。
vi.mock('../../src/main/services/hrMasterSync', () => ({}))
vi.mock('../../src/main/services/teacherDetailHrSync', () => ({}))
vi.mock('../../src/main/services/townshipHrSync', () => ({}))
vi.mock('../../src/main/services/backup', () => ({ listFullBackups: vi.fn() }))
vi.mock('../../src/main/services/pivot', () => ({}))
vi.mock('../../src/main/services/pivotExport', () => ({}))
vi.mock('../../src/main/services/lookupFailureQueries', () => ({}))
vi.mock('../../src/main/services/statReports', () => ({}))

import { registerSyncReportsIpc } from '../../src/main/ipc/handlers/syncReportsIpc'
import { createSecureIpcMain, getIpcChannelPolicy } from '../../src/main/ipc/ipcSecurity'
import { trustMainWindow } from '../../src/main/ipc/ipcGuard'

const handlers = new Map<string, (event: never, ...args: unknown[]) => unknown>()
const frame = { url: 'file:///fictional-app/index.html' }
const sender = { isDestroyed: () => false, mainFrame: frame }
const event = { sender, senderFrame: frame }
let api: import('../../src/preload/preload').SalaryApi

beforeEach(() => {
  state.roles = ['payroll-viewer']; state.licensed = true; state.ready = true
  state.preview.mockReset().mockResolvedValue({ period: { year: 2026, month: 11 }, rows: [] }); state.audit.mockClear()
  handlers.clear()
  trustMainWindow(sender as never, frame.url)
  registerSyncReportsIpc(createSecureIpcMain({ handle: (channel, listener) => { handlers.set(channel, listener as never) } }))
  const source = readFileSync(new URL('../../src/preload/preload.ts', import.meta.url), 'utf8')
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs', target: 'es2022' })
  const electron = {
    contextBridge: { exposeInMainWorld: (name: string, value: unknown) => { if (name === 'salaryApi') api = value as typeof api } },
    ipcRenderer: { invoke: (channel: string, ...args: unknown[]) => handlers.get(channel)!(event as never, ...args) }
  }
  const module = { exports: {} }
  new Function('require', 'exports', 'module', 'process', code)(
    (id: string) => { if (id === 'electron') return electron; throw new Error('意外运行期依赖：' + id) },
    module.exports, module, { argv: ['test', '--payroll-instance-summary=' + encodeURIComponent('{}')] }
  )
})

it('DEPT-GRADE-20261113 真实preload和注册路径允许工资查看角色，按原值返回且无写入接口', async () => {
  await expect(api.previewHrSalaryGradeAudit()).rejects.toThrow('已转到网页')
  expect(state.preview).not.toHaveBeenCalled()
  expect([...handlers.keys()].filter(key => key.startsWith('hr-salary-grade:'))).toEqual(['hr-salary-grade:collaboration', 'hr-salary-grade:preview', 'hr-salary-grade:export'])
  expect(getIpcChannelPolicy('hr-salary-grade:preview')).toMatchObject({ permission: 'payroll.view', sensitiveLevel: 'restricted' })
  expect(getIpcChannelPolicy('hr-salary-grade:preview').licenseFree).not.toBe(true)
  expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({success:false,channel:'hr-salary-grade:preview'}))
})
it('自动核对通道沿真实preload受登录、授权和首次同步检查', async () => {
  await expect(api.hrGradeAuditCollaboration('list')).rejects.toThrow('已转到网页')
  expect(getIpcChannelPolicy('hr-salary-grade:collaboration').licenseFree).not.toBe(true)
  state.licensed=false
  await expect(api.hrGradeAuditCollaboration('collect')).rejects.toThrow('授权')
  state.licensed=true;state.ready=false
  await expect(api.hrGradeAuditCollaboration('receipt',{})).rejects.toThrow('首次同步')
})
it('拒绝报账角色、无授权、首次同步未完成，不进入读取服务', async () => {
  state.roles = ['reimbursement-user']
  await expect(api.previewHrSalaryGradeAudit()).rejects.toThrow('权限')
  state.roles = ['payroll-viewer']; state.licensed = false
  await expect(api.previewHrSalaryGradeAudit()).rejects.toThrow('授权')
  state.licensed = true; state.ready = false
  await expect(api.previewHrSalaryGradeAudit()).rejects.toThrow('首次同步')
  expect(state.preview).not.toHaveBeenCalled()
})
it('拒绝其他窗口和子框架，不进入读取服务', async () => {
  const handler = handlers.get('hr-salary-grade:preview')!
  await expect(handler({ sender: { ...sender }, senderFrame: frame } as never)).rejects.toThrow()
  await expect(handler({ sender, senderFrame: { ...frame } } as never)).rejects.toThrow()
  expect(state.preview).not.toHaveBeenCalled()
})

it('依据管理沿真实preload执行管理员权限及授权检查', async () => {
  state.list.mockResolvedValue({ appointments: [], standards: [], people: [], canManage: false })
  await expect(api.listHrSalaryGradeEvidence()).rejects.toThrow('已转到网页')
  const value = { data: {} } as never
  await expect(api.saveHrPostAppointment(value)).rejects.toThrow('权限')
  await expect(api.saveSalaryPostStandard(value)).rejects.toThrow('权限')
  await expect(api.voidHrSalaryGradeEvidence(value)).rejects.toThrow('权限')
  state.roles = ['system-admin']
  await expect(api.saveHrPostAppointment(value)).rejects.toThrow('已转到网页'); expect(state.save).not.toHaveBeenCalled()
  await expect(api.saveSalaryPostStandard(value)).rejects.toThrow('已转到网页'); expect(state.standard).not.toHaveBeenCalled()
  await expect(api.voidHrSalaryGradeEvidence(value)).rejects.toThrow('已转到网页'); expect(state.void).not.toHaveBeenCalled()
  state.licensed = false
  await expect(api.saveHrPostAppointment(value)).rejects.toThrow('授权')
  for (const channel of ['grade-evidence:save-appointment', 'grade-evidence:save-standard', 'grade-evidence:void']) {
    expect(getIpcChannelPolicy(channel).permission).toBe('system.admin')
    expect(getIpcChannelPolicy(channel).licenseFree).not.toBe(true)
  }
})

it('七表交换导出、预览、采纳均要求管理员及授权',async()=>{
  await expect(api.exportHrWorksheets()).rejects.toThrow('权限')
  await expect(api.previewHrWorksheets({})).rejects.toThrow('权限')
  await expect(api.applyHrWorksheets({},'fixture')).rejects.toThrow('权限')
  state.roles=['system-admin'];await expect(api.exportHrWorksheets()).rejects.toThrow('已转到网页');await expect(api.previewHrWorksheets({})).rejects.toThrow('已转到网页');await expect(api.applyHrWorksheets({},'fixture')).rejects.toThrow('已转到网页')
  state.licensed=false;await expect(api.applyHrWorksheets({},'fixture')).rejects.toThrow('授权')
  for(const channel of ['hr-worksheets:export','hr-worksheets:preview','hr-worksheets:apply'])expect(getIpcChannelPolicy(channel).licenseFree).not.toBe(true)
})

it('核对结果导出经真实授权及审计入口，无授权不执行导出', async () => {
  state.roles=['payroll-admin']
  state.export.mockReset().mockResolvedValue({filePath:'fixture.json',rowCount:1})
  await expect(api.exportHrSalaryGradeAudit()).rejects.toThrow('已转到网页')
  expect(state.export).not.toHaveBeenCalled()
  expect(getIpcChannelPolicy('hr-salary-grade:export')).toMatchObject({permission:'payroll.export',audit:true,sensitiveLevel:'restricted'})
  expect(getIpcChannelPolicy('hr-salary-grade:export').licenseFree).not.toBe(true)
  state.roles=['reimbursement-user'];await expect(api.exportHrSalaryGradeAudit()).rejects.toThrow('权限')
  state.roles=['payroll-viewer'];await expect(api.exportHrSalaryGradeAudit()).rejects.toThrow('权限')
  state.roles=['payroll-admin'];state.licensed=false;await expect(api.exportHrSalaryGradeAudit()).rejects.toThrow('授权')
  expect(state.export).not.toHaveBeenCalled()
})
