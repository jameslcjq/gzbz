import { describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ safeStorage: {
  isEncryptionAvailable: () => true,
  encryptString: (text: string) => Buffer.from('encrypted:' + text),
  decryptString: (bytes: Buffer) => {
    if (!bytes.toString().startsWith('encrypted:')) throw new Error('invalid ciphertext')
    return bytes.toString().slice(10)
  }
} }))
import { decryptAuthCode, encryptAuthCode, migrateAuthCode } from '../../src/main/services/mail/encryption'
describe('邮箱凭据迁移', () => {
  it('旧 XOR 和未标版本的系统密文迁入安全存储', () => {
    const plain = 'abcdefghijklmnop'
    const key = Buffer.from('LaoJiuGzXt_Mail_2026_Key')
    const legacy = Buffer.from(plain).map((byte, index) => byte ^ key[index % key.length]).toString('base64')
    for (const source of [legacy, Buffer.from('encrypted:' + plain).toString('base64')]) {
      const migrated = migrateAuthCode(source)
      expect(migrated).toMatch(/^safe:v1:/)
      expect(decryptAuthCode(migrated)).toBe(plain)
      expect(migrateAuthCode(migrated)).toBe(migrated)
    }
  })
  it('新格式解密失败绝不回退，损坏的 DPAPI 也不当成 XOR', () => {
    expect(() => decryptAuthCode('safe:v1:' + Buffer.from('invalid').toString('base64'))).toThrow()
    expect(() => migrateAuthCode(Buffer.from('01000000d08c9ddf00000000', 'hex').toString('base64'))).toThrow('无法解密')
    expect(decryptAuthCode(encryptAuthCode('unchanged-code'))).toBe('unchanged-code')
  })
})
