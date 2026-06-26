import { afterEach, describe, expect, it } from 'vitest'
import { getCurrentAuthSession, login, logout } from '../../src/main/core/auth/authService'
import { getCurrentRoleNames, hasPermission } from '../../src/main/core/permissions/permissions'
import { permissionsForRoles } from '../../src/shared/permissions'

const originalLocalRoles = process.env.GONGZI_LOCAL_ROLES
const originalPayrollLocalRoles = process.env.PAYROLL_LOCAL_ROLES

afterEach(() => {
  logout()
  if (originalLocalRoles === undefined) delete process.env.GONGZI_LOCAL_ROLES
  else process.env.GONGZI_LOCAL_ROLES = originalLocalRoles
  if (originalPayrollLocalRoles === undefined) delete process.env.PAYROLL_LOCAL_ROLES
  else process.env.PAYROLL_LOCAL_ROLES = originalPayrollLocalRoles
})

describe('auth + permissions', () => {
  it('未登录时不再默认拥有 system-admin 权限', () => {
    logout()
    expect(getCurrentAuthSession().authenticated).toBe(false)
    expect(getCurrentRoleNames()).toEqual([])
    expect(hasPermission('payroll.view')).toBe(false)
  })

  it('本地登录后按角色授予权限', () => {
    const session = login({ username: 'payroll', password: '123456' })
    expect(session.authenticated).toBe(true)
    expect(session.roles).toEqual(['payroll-admin'])
    expect(hasPermission('payroll.manage')).toBe(true)
    expect(hasPermission('reimbursement.manage')).toBe(false)
  })

  it('系统管理员角色包含全部已声明权限', () => {
    const all = permissionsForRoles(['system-admin'])
    expect(all).toContain('system.admin')
    expect(all).toContain('payroll.export')
    expect(all).toContain('reimbursement.export')
    expect(all).toContain('automation.record')
  })

  it('环境角色覆盖当前会话，便于开发和灰度', () => {
    login({ username: 'admin', password: '123456' })
    process.env.GONGZI_LOCAL_ROLES = 'reimbursement-admin'

    expect(getCurrentRoleNames()).toEqual(['reimbursement-admin'])
    expect(hasPermission('reimbursement.manage')).toBe(true)
    expect(hasPermission('payroll.manage')).toBe(false)
  })
})
