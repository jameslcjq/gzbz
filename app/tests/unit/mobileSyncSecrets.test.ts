import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ settings: new Map<string, string>() }))
vi.mock('electron', () => ({ safeStorage: {
  isEncryptionAvailable: () => true,
  decryptString: (value: Buffer) => value.toString().slice(10)
} }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) => state.settings.get(key) || ''
}))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: vi.fn(), runInTransaction: vi.fn() }))
vi.mock('../../src/main/reimbursement/repositories', () => ({ repos: {} }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getInvoiceArchiveDir: vi.fn() }))
import { remoteSyncToken } from '../../src/main/reimbursement/services/mobileSyncSecrets'
import { saveMobileAccount } from '../../src/main/reimbursement/services/mobileInvoiceSyncService'
beforeEach(() => { state.settings.clear(); vi.stubEnv('FPGL_DESKTOP_SYNC_TOKEN', '') })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
describe('原有扫码凭据兼容', () => {
  it('保存账号不再被独立凭据检查阻断，并向原账号接口发送请求', async () => {
    state.settings.set('mobile.sync.accountServerUrl', 'https://account.example.test')
    const request = vi.fn(async (_url: unknown, _options?: RequestInit) => Response.json({ accounts: [{ id: 'saved-account' }] }))
    vi.stubGlobal('fetch', request)
    expect(await saveMobileAccount({ username: '13800000000', password: '123456' })).toEqual([{ id: 'saved-account' }])
    expect(String(request.mock.calls[0][0])).toBe('https://account.example.test/api/fpgl/desktop/mobile-accounts')
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer dev-desktop-token' } })
  })
  it('未配置独立凭据时沿用原有默认值，不拦截保存操作', () => {
    expect(remoteSyncToken()).toBe('dev-desktop-token')
  })
  it('保留本地设置优先、环境变量其次的原有顺序，不限制旧密钥长度', () => {
    vi.stubEnv('FPGL_DESKTOP_SYNC_TOKEN', 'env-token')
    expect(remoteSyncToken()).toBe('env-token')
    state.settings.set('mobile.sync.desktopToken', 'existing-token')
    expect(remoteSyncToken()).toBe('existing-token')
  })
  it('安全改造期间加密保存的密钥仍可读取', () => {
    state.settings.set('mobile.sync.desktopToken', 'safe:v1:' + Buffer.from('encrypted:existing-token').toString('base64'))
    expect(remoteSyncToken()).toBe('existing-token')
  })
})
