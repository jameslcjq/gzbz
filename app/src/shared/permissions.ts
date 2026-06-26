export type ModuleName = 'core' | 'payroll' | 'reimbursement' | 'automation' | 'portal'

export type PermissionId =
  | 'system.admin'
  | 'core.read'
  | 'core.write'
  | 'core.backup'
  | 'audit.read'
  | 'payroll.view'
  | 'payroll.edit'
  | 'payroll.submit'
  | 'payroll.export'
  | 'payroll.approve'
  | 'payroll.manage'
  | 'reimbursement.view'
  | 'reimbursement.edit'
  | 'reimbursement.submit'
  | 'reimbursement.export'
  | 'reimbursement.approve'
  | 'reimbursement.manage'
  | 'automation.execute'
  | 'automation.record'
  | 'portal.access'

type WildcardPermission = '*'

export type RolePermissionMap = Record<string, readonly PermissionId[] | readonly [WildcardPermission]>

export const ALL_PERMISSION_IDS: readonly PermissionId[] = [
  'system.admin',
  'core.read',
  'core.write',
  'core.backup',
  'audit.read',
  'payroll.view',
  'payroll.edit',
  'payroll.submit',
  'payroll.export',
  'payroll.approve',
  'payroll.manage',
  'reimbursement.view',
  'reimbursement.edit',
  'reimbursement.submit',
  'reimbursement.export',
  'reimbursement.approve',
  'reimbursement.manage',
  'automation.execute',
  'automation.record',
  'portal.access'
]

export const ROLE_PERMISSIONS: RolePermissionMap = {
  'system-admin': ['*'],
  'payroll-admin': [
    'core.read',
    'payroll.view',
    'payroll.edit',
    'payroll.submit',
    'payroll.export',
    'payroll.approve',
    'payroll.manage',
    'automation.execute',
    'automation.record',
    'portal.access',
    'audit.read'
  ],
  'payroll-user': ['core.read', 'payroll.view', 'payroll.edit', 'payroll.submit', 'portal.access'],
  'payroll-viewer': ['core.read', 'payroll.view'],
  'reimbursement-admin': [
    'core.read',
    'reimbursement.view',
    'reimbursement.edit',
    'reimbursement.submit',
    'reimbursement.export',
    'reimbursement.approve',
    'reimbursement.manage',
    'automation.execute',
    'automation.record',
    'portal.access',
    'audit.read'
  ],
  'reimbursement-user': [
    'core.read',
    'reimbursement.view',
    'reimbursement.edit',
    'reimbursement.submit',
    'portal.access'
  ],
  'reimbursement-viewer': ['core.read', 'reimbursement.view']
}

export function splitRoleText(value: string | undefined): string[] {
  return String(value || '')
    .split(/[,\s;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function permissionsForRoles(roles: readonly string[]): PermissionId[] {
  const granted = new Set<PermissionId>()
  for (const role of roles) {
    const permissions = ROLE_PERMISSIONS[role]
    if (!permissions) continue
    if (permissions[0] === '*') return [...ALL_PERMISSION_IDS]
    for (const permission of permissions as readonly PermissionId[]) {
      granted.add(permission)
    }
  }
  return [...granted]
}

export function roleHasPermission(roles: readonly string[], permission: PermissionId): boolean {
  return permissionsForRoles(roles).includes(permission)
}
