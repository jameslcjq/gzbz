import { describe, expect, it, vi } from 'vitest'
import { roleHasPermission } from '../../src/shared/permissions'
const state = vi.hoisted(() => ({ roles: ['payroll-viewer'] }))
vi.mock('electron', () => ({ ipcMain: {} }))
vi.mock('../../src/main/core/audit/auditLog', () => ({ writeAuditLog: () => undefined }))
vi.mock('../../src/main/services/licenseService', () => ({ getCachedLicenseStatus: async () => ({ valid: true }) }))
vi.mock('../../src/main/core/permissions/permissions', () => ({
  assertPermission: (permission: any) => { if (!roleHasPermission(state.roles, permission)) throw new Error('缺少权限') }
}))
import { assertIpcSecurity } from '../../src/main/ipc/ipcSecurity'
import { trustMainWindow } from '../../src/main/ipc/ipcGuard'
const frame = { url: 'file:///app/index.html' }
const sender = { isDestroyed: () => false, mainFrame: frame } as any
trustMainWindow(sender, frame.url)
const event = { sender, senderFrame: frame } as any
describe('工资写接口权限矩阵', () => {
  it('只读角色不能月结、反月结、删记录或运行写工作流', async () => {
    state.roles = ['payroll-viewer']
    for (const channel of ['monthly-payroll:archive-run', 'monthly-payroll:cancel-month-close', 'monthly-payroll:delete-run', 'app:run-workflow', 'monthly-payroll:update-review-status', 'monthly-payroll:export-import-files', 'integrated-salary:initialize', 'mail:check', 'performance-payroll:generate', 'personnel-expense-plan:prefill']) {
      await expect(assertIpcSecurity(event, channel)).rejects.toThrow('缺少权限')
    }
    await expect(assertIpcSecurity(event, 'monthly-payroll:get-run-report')).resolves.toBeDefined()
  })
  it('普通工资用户可处理工资，但月结管理需管理员', async () => {
    state.roles = ['payroll-user']
    await expect(assertIpcSecurity(event, 'app:run-workflow')).resolves.toBeDefined()
    await expect(assertIpcSecurity(event, 'monthly-payroll:archive-run')).rejects.toThrow()
    state.roles = ['payroll-admin']
    await expect(assertIpcSecurity(event, 'monthly-payroll:archive-run')).resolves.toBeDefined()
    await expect(assertIpcSecurity(event, 'monthly-payroll:cancel-month-close')).resolves.toBeDefined()
  })
  it('未知工资接口默认需要写权限', async () => {
    state.roles = ['payroll-viewer']
    await expect(assertIpcSecurity(event, 'monthly-payroll:future-operation')).rejects.toThrow()
  })
  it('只读报账角色不能执行迁移或移动写操作', async () => {
    state.roles = ['reimbursement-viewer']
    for (const channel of ['db:runMigrations', 'mobileSync:pull', 'mobileSync:recover', 'mobileSync:importCapture', 'mobileSync:ignoreCapture', 'mobileSync:uploadAttachment', 'mobileSync:saveAccount', 'mobileSync:resetAccountPassword', 'mobileSync:disableAccount', 'mobileSync:startServer', 'mobileSync:stopServer']) {
      await expect(assertIpcSecurity(event, `reimbursement:${channel}`)).rejects.toThrow()
    }
    for (const channel of ['serverStatus', 'listPending', 'listAccounts']) {
      await expect(assertIpcSecurity(event, `reimbursement:mobileSync:${channel}`)).resolves.toBeDefined()
    }
  })
  it('普通报账用户可导入，管理账号需要报账管理员，启停服务和迁移需要系统管理员', async () => {
    state.roles = ['reimbursement-user']
    await expect(assertIpcSecurity(event, 'reimbursement:mobileSync:importCapture')).resolves.toBeDefined()
    for (const action of ['saveAccount', 'resetAccountPassword', 'disableAccount']) {
      await expect(assertIpcSecurity(event, `reimbursement:mobileSync:${action}`)).rejects.toThrow()
    }
    state.roles = ['reimbursement-admin']
    for (const action of ['saveAccount', 'resetAccountPassword', 'disableAccount']) {
      const policy = await assertIpcSecurity(event, `reimbursement:mobileSync:${action}`)
      expect(policy.audit).toBe(true)
    }
    for (const channel of ['mobileSync:startServer', 'mobileSync:stopServer', 'db:runMigrations']) {
      await expect(assertIpcSecurity(event, `reimbursement:${channel}`)).rejects.toThrow()
    }
    state.roles = ['system-admin']
    for (const channel of ['mobileSync:startServer', 'mobileSync:stopServer', 'db:runMigrations']) {
      await expect(assertIpcSecurity(event, `reimbursement:${channel}`)).resolves.toBeDefined()
    }
    await expect(assertIpcSecurity(event, 'reimbursement:mobileSync:futureAction')).rejects.toThrow('未配置权限策略')
  })
})
