import { safeStorage } from 'electron'

const FALLBACK_BYTES = new TextEncoder().encode('LaoJiuGzXt_Mail_2026_Key')
const PREFIX = 'safe:v1:'

export function encryptAuthCode(plaintext: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    return PREFIX + safeStorage.encryptString(plaintext).toString('base64')
  }
  throw new Error('当前系统无法安全保存邮箱授权码，请确认 Windows 用户环境和系统密钥服务正常后重试。')
}

export function decryptAuthCode(encrypted: string): string {
  if (!safeStorage.isEncryptionAvailable() || !encrypted.startsWith(PREFIX)) {
    throw new Error('邮箱授权码尚未安全迁移，请重新保存邮箱账号。')
  }
  return safeStorage.decryptString(Buffer.from(encrypted.slice(PREFIX.length), 'base64'))
}

/** 只在持久化迁移中读取旧格式；正常解密失败绝不回退 XOR。 */
export function migrateAuthCode(encrypted: string): string {
  if (encrypted.startsWith(PREFIX)) return encrypted
  if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，无法迁移邮箱授权码')
  const bytes = Buffer.from(encrypted, 'base64')
  let plain: string
  try { plain = safeStorage.decryptString(bytes) }
  catch {
    // Windows DPAPI 数据损坏/换用户不能当作 XOR，否则会把乱码永久写回。
    if (bytes.subarray(0, 8).toString('hex') === '01000000d08c9ddf') throw new Error('邮箱凭据无法解密，请重新保存')
    plain = decryptLegacyXor(encrypted)
    if (!/^[\x20-\x7e]{4,512}$/.test(plain)) throw new Error('旧邮箱凭据无效，请重新保存')
  }
  return encryptAuthCode(plain)
}

function decryptLegacyXor(encrypted: string): string {
  const buf = Buffer.from(encrypted, 'base64')
  const out = new Uint8Array(buf.length)
  for (let i = 0; i < buf.length; i++) {
    out[i] = buf[i] ^ FALLBACK_BYTES[i % FALLBACK_BYTES.length]
  }
  return new TextDecoder().decode(out)
}
