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
const event = { sender: { getType: () => 'window' } } as any
describe('工资写接口权限矩阵', () => {
  it('只读角色不能月结、反月结、删记录或运行写工作流', async () => {
    state.roles = ['payroll-viewer']
    for (const channel of ['monthly-payroll:archive-run', 'monthly-payroll:cancel-month-close', 'monthly-payroll:delete-run', 'app:run-workflow', 'monthly-payroll:update-review-status', 'monthly-payroll:export-import-files']) {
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
})
