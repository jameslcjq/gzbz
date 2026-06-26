const AUTH_SESSION_KEY = 'fpgl_auth_session'

export const LOCAL_ADMIN_USERNAME = 'admin'
export const LOCAL_ADMIN_PASSWORD = '123456'

interface LocalAuthSession {
  username: string
  loginAt: string
}

export function isLocalAuthenticated(): boolean {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY)
    if (!raw) return false
    const session = JSON.parse(raw) as Partial<LocalAuthSession>
    return session.username === LOCAL_ADMIN_USERNAME && Boolean(session.loginAt)
  } catch {
    return false
  }
}

export function loginLocalAdmin(username: string, password: string): boolean {
  if (username.trim() !== LOCAL_ADMIN_USERNAME || password !== LOCAL_ADMIN_PASSWORD) {
    return false
  }

  localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify({
    username: LOCAL_ADMIN_USERNAME,
    loginAt: new Date().toISOString(),
  }))
  return true
}

export function logoutLocalAdmin() {
  localStorage.removeItem(AUTH_SESSION_KEY)
}
