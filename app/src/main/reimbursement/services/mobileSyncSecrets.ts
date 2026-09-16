import { safeStorage } from 'electron'
import { getSetting } from './settingsService'

/** 沿用原有配置优先级，同时兼容安全改造期间已经加密保存的凭据。 */
export function remoteSyncToken(): string {
  const configured = getSetting('mobile.sync.desktopToken')
  if (configured.startsWith('safe:v1:')) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，无法读取同步凭据')
    return safeStorage.decryptString(Buffer.from(configured.slice('safe:v1:'.length), 'base64'))
  }
  return configured || process.env.FPGL_DESKTOP_SYNC_TOKEN || 'dev-desktop-token'
}
