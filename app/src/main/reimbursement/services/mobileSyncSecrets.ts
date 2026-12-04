import { safeStorage } from 'electron'
import { getSetting, setSetting } from './settingsService'

const ACCOUNT_TOKEN_KEY = 'mobile.sync.accountSessionToken'
const ACCOUNT_META_KEY = 'mobile.sync.accountMeta'

export type MobileSyncAccountMeta = {
  loginName: string
  displayName: string
  schoolCode: string
  schoolName: string
  expiresAt: number
}

function decryptSecretValue(raw: string): string {
  if (!raw) return ''
  if (raw.startsWith('safe:v1:')) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，无法读取同步凭据')
    return safeStorage.decryptString(Buffer.from(raw.slice('safe:v1:'.length), 'base64'))
  }
  return raw
}

function encryptSecretValue(plain: string): string {
  if (!plain) return ''
  if (safeStorage.isEncryptionAvailable()) {
    return 'safe:v1:' + safeStorage.encryptString(plain).toString('base64')
  }
  return plain
}

export function readAccountSessionToken(): string {
  const raw = getSetting(ACCOUNT_TOKEN_KEY)
  if (!raw) return ''
  try {
    return decryptSecretValue(raw).trim()
  } catch {
    return ''
  }
}

export function readAccountSessionMeta(): MobileSyncAccountMeta | null {
  const raw = getSetting(ACCOUNT_META_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<MobileSyncAccountMeta>
    if (!parsed || typeof parsed !== 'object' || !parsed.loginName) return null
    return {
      loginName: String(parsed.loginName || ''),
      displayName: String(parsed.displayName || ''),
      schoolCode: String(parsed.schoolCode || ''),
      schoolName: String(parsed.schoolName || ''),
      expiresAt: Number(parsed.expiresAt || 0),
    }
  } catch {
    return null
  }
}

export function saveAccountSession(token: string, meta: MobileSyncAccountMeta): void {
  setSetting(ACCOUNT_TOKEN_KEY, encryptSecretValue(String(token || '').trim()))
  setSetting(ACCOUNT_META_KEY, JSON.stringify(meta))
}

export function clearAccountSession(): void {
  setSetting(ACCOUNT_TOKEN_KEY, '')
  setSetting(ACCOUNT_META_KEY, '')
}

/** 优先使用统一财务账号登录后签发的会话令牌，其次沿用原有静态配置与环境变量。 */
export function remoteSyncToken(): string {
  const sessionToken = readAccountSessionToken()
  if (sessionToken) return sessionToken
  const configured = getSetting('mobile.sync.desktopToken')
  if (configured.startsWith('safe:v1:')) {
    return decryptSecretValue(configured)
  }
  return configured || process.env.FPGL_DESKTOP_SYNC_TOKEN || 'dev-desktop-token'
}
