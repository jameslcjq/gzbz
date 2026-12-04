import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({ settings: new Map<string, string>() }))
vi.mock('electron', () => ({ safeStorage: {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from('encrypted:' + value),
  decryptString: (value: Buffer) => value.toString().slice(10)
} }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: (key: string) => state.settings.get(key) || '',
  setSetting: (key: string, value: string) => { state.settings.set(key, value) }
}))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: vi.fn(), runInTransaction: vi.fn() }))
vi.mock('../../src/main/reimbursement/repositories', () => ({ repos: {} }))
vi.mock('../../src/main/reimbursement/paths', () => ({ getInvoiceArchiveDir: vi.fn() }))
import { remoteSyncToken } from '../../src/main/reimbursement/services/mobileSyncSecrets'
import {
  getMobileSyncAuthStatus,
  loginMobileSyncAccount,
  logoutMobileSyncAccount,
  saveMobileAccount,
} from '../../src/main/reimbursement/services/mobileInvoiceSyncService'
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
  it('统一财务账号登录配对后优先使用会话令牌，退出后清除本机配对', async () => {
    state.settings.set('mobile.sync.captureServerUrl', 'https://platform.example.test')
    state.settings.set('unit_code', '019085')
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      if (String(url).endsWith('/api/fpgl/desktop/session') && init?.method === 'POST') {
        return Response.json({
          token: 'session-token-from-platform-123456',
          expiresAt: Date.now() + 86_400_000,
          loginName: '13800138000',
          displayName: '财务张三',
          schoolCode: '019085',
          schoolName: '测试中学',
        })
      }
      if (String(url).endsWith('/api/fpgl/desktop/session') && init?.method === 'DELETE') {
        return Response.json({ ok: true })
      }
      return Response.json({ error: 'Invalid desktop token' }, { status: 401 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const status = await loginMobileSyncAccount({ loginName: '13800138000', password: 'secret' })
    expect(status.paired).toBe(true)
    expect(status.displayName).toBe('财务张三')
    expect(status.schoolName).toBe('测试中学')
    expect(state.settings.get('mobile.sync.accountSessionToken')).toMatch(/^safe:v1:/)
    expect(remoteSyncToken()).toBe('session-token-from-platform-123456')

    await logoutMobileSyncAccount()
    expect(getMobileSyncAuthStatus().paired).toBe(false)
    expect(remoteSyncToken()).toBe('dev-desktop-token')

    await expect(saveMobileAccount({ username: '13900000000', password: '123456' })).rejects.toThrow('服务中台财务账号未配对或登录已失效')
  })
})
