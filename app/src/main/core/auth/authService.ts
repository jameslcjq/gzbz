import { permissionsForRoles, splitRoleText, type PermissionId } from '../../../shared/permissions'

export type AuthUser = {
  username: string
  displayName: string
  roles: string[]
}

export type AuthSession = {
  authenticated: boolean
  username?: string
  displayName?: string
  roles: string[]
  permissions: PermissionId[]
}

export type AuthLoginInput = {
  username?: string
  password?: string
}

type LocalAuthUser = AuthUser & {
  password: string
}

const DEFAULT_USERS: readonly LocalAuthUser[] = [
  {
    username: 'admin',
    password: '123456',
    displayName: '系统管理员',
    roles: ['system-admin']
  },
  {
    username: 'payroll',
    password: '123456',
    displayName: '工资管理员',
    roles: ['payroll-admin']
  },
  {
    username: 'reimbursement',
    password: '123456',
    displayName: '报账管理员',
    roles: ['reimbursement-admin']
  },
  {
    username: 'viewer',
    password: '123456',
    displayName: '只读用户',
    roles: ['payroll-viewer', 'reimbursement-viewer']
  }
]

const anonymousSession: AuthSession = {
  authenticated: false,
  roles: [],
  permissions: []
}

let currentSession: AuthSession = anonymousSession
let cachedUsers: LocalAuthUser[] | undefined

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

function normalizeRoles(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean)
  }
  return splitRoleText(typeof value === 'string' ? value : '')
}

function normalizeConfiguredUsers(value: unknown): LocalAuthUser[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item): LocalAuthUser | null => {
      if (!item || typeof item !== 'object') return null
      const record = item as Record<string, unknown>
      const username = String(record.username || '').trim()
      const password = String(record.password || '')
      const roles = normalizeRoles(record.roles)
      if (!username || !password || roles.length === 0) return null
      return {
        username,
        password,
        displayName: String(record.displayName || record.name || username).trim() || username,
        roles
      }
    })
    .filter((item): item is LocalAuthUser => Boolean(item))
}

function loadConfiguredUsers(): LocalAuthUser[] {
  const raw = process.env.GONGZI_AUTH_USERS
  if (!raw) return []
  try {
    return normalizeConfiguredUsers(JSON.parse(raw))
  } catch {
    return []
  }
}

function getAuthUsers(): LocalAuthUser[] {
  if (!cachedUsers) {
    const configured = loadConfiguredUsers()
    cachedUsers = configured.length > 0 ? configured : [...DEFAULT_USERS]
  }
  return cachedUsers
}

function buildSession(user: AuthUser): AuthSession {
  return {
    authenticated: true,
    username: user.username,
    displayName: user.displayName,
    roles: [...user.roles],
    permissions: permissionsForRoles(user.roles)
  }
}

export function getCurrentAuthSession(): AuthSession {
  return currentSession
}

export function login(input: AuthLoginInput): AuthSession {
  const username = normalizeUsername(String(input?.username || ''))
  const password = String(input?.password || '')
  if (!username || !password) throw new Error('请输入用户名和密码')

  const user = getAuthUsers().find((item) => normalizeUsername(item.username) === username)
  if (!user || user.password !== password) {
    throw new Error('用户名或密码错误')
  }

  currentSession = buildSession(user)
  return currentSession
}

export function logout(): AuthSession {
  currentSession = anonymousSession
  return currentSession
}
