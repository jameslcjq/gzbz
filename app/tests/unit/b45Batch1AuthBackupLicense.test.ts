import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync, sign } from 'node:crypto'

const state = vi.hoisted(() => ({
  root: '',
  device: 'device-a',
  available: true,
  secrets: new Map<string, string>(),
  unitLocked: false,
  unitFullName: '',
  unitImportCode: 'TEST',
  roles: ['system-admin']
}))

vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => state.root, getName: () => 'test', getVersion: () => '2.6.63' },
  ipcMain: {},
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  safeStorage: {
    isEncryptionAvailable: () => state.available,
    encryptString: (value: string) => {
      const token = 'protected-' + state.secrets.size
      state.secrets.set(token, value)
      return Buffer.from(token)
    },
    decryptString: (value: Buffer) => {
      const decoded = state.secrets.get(value.toString())
      if (!decoded) throw new Error('authentication failed')
      return decoded
    }
  }
}))

vi.mock('../../src/main/config/paths', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/main/config/paths')>()
  return {
    ...actual,
    getDataPath: (...parts: string[]) => join(state.root, ...parts)
  }
})

vi.mock('../../src/main/services/hardwareFingerprint', () => ({
  getHardwareIdentity: async () => ({ deviceId: state.device, hardware: 'fictional' })
}))

vi.mock('../../src/main/services/unitSettings', () => ({
  readUnitSettings: async () => ({
    unitImportCode: state.unitImportCode,
    unitFullName: state.unitFullName
  }),
  getUnitSettingsLockState: async () => ({
    locked: state.unitLocked,
    rowCount: state.unitLocked ? 5 : 0,
    tables: state.unitLocked ? [{ table: 'invoice', name: '发票登记', count: 5 }] : []
  })
}))

vi.mock('../../src/main/services/sync/syncBusinessGuard', () => ({
  assertIpcInitialSyncReady: async () => undefined
}))

vi.mock('../../src/main/core/audit/auditLog', () => ({
  writeAuditLog: () => undefined
}))

vi.mock('../../src/main/core/permissions/permissions', () => ({
  assertPermission: () => undefined
}))

import { getCachedLicenseStatus, importOfflineLicenseText } from '../../src/main/services/licenseService'
import { assertIpcSecurity } from '../../src/main/ipc/ipcSecurity'
import { trustMainWindow } from '../../src/main/ipc/ipcGuard'
import { copyWatchRestoreContents } from '../../src/main/reimbursement/services/globalBackupService'
import { setSetting } from '../../src/main/reimbursement/services/settingsService'

function saveOnlineCache(value: object) {
  const token = 'cache-' + state.secrets.size
  state.secrets.set(token, JSON.stringify(value))
  writeFileSync(
    join(state.root, 'license', 'license_cache.json'),
    JSON.stringify({
      format: 'payroll.license-cache',
      version: 1,
      protected: Buffer.from(token).toString('base64')
    })
  )
}

function buildSignedOfflineFile(
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'],
  overrides: Record<string, unknown> = {}
): string {
  const payload = {
    product_key: 'payroll',
    license_key: 'TEST-KEY',
    expires_at: '2099-12-31',
    device_ids: ['device-a'],
    customer_code: 'TEST',
    customer_name: '虚构学校',
    ...overrides
  }
  const canonical = JSON.stringify(
    Object.fromEntries(Object.entries(payload).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  )
  const signature = sign('sha256', Buffer.from(canonical), privateKey).toString('base64')
  return JSON.stringify({ format: 'yunbg.offline-license', version: 1, payload, signature })
}

describe('B45 Batch 1 回归测试：未授权空库开通试用、离线授权续期、单位锁与旧备份单子目录保护', () => {
  const frame = { url: 'file:///app/index.html' }
  const sender = { isDestroyed: () => false, mainFrame: frame } as never
  trustMainWindow(sender, frame.url)
  const event = { sender, senderFrame: frame } as never

  beforeEach(() => {
    state.root = mkdtempSync(join(tmpdir(), 'b45-auth-bak-'))
    state.device = 'device-a'
    state.available = true
    state.secrets.clear()
    state.unitLocked = false
    state.unitFullName = ''
    state.unitImportCode = ''
    mkdirSync(join(state.root, 'license'), { recursive: true })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(state.root, { recursive: true, force: true })
  })

  it('R-GZ-20261128-10: 未授权状态下仅允许空库未锁定且未填单位时首次调用 unit-settings:set，已填单位或锁库立即拦截', async () => {
    // 空库首次建账：允许通过以便紧接着自动开通试用
    await expect(assertIpcSecurity(event, 'unit-settings:set')).resolves.toMatchObject({
      action: 'unit-settings:set'
    })

    // 已有单位名称但未获得有效授权：拦截篡改
    state.unitFullName = '虚构学校'
    await expect(assertIpcSecurity(event, 'unit-settings:set')).rejects.toThrow(/授权|未找到|校验/)

    // 已有业务数据锁库但未授权：拦截篡改
    state.unitFullName = ''
    state.unitLocked = true
    await expect(assertIpcSecurity(event, 'unit-settings:set')).rejects.toThrow(/授权|未找到|校验/)
  })

  it('R-GZ-20261128-34: 曾留下 expired/not_found 在线缓存的断网机器允许导入新签发的有效离线授权续期，但同码 disabled 仍拦截', async () => {
    state.unitFullName = '虚构学校'
    state.unitImportCode = 'TEST'
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
    vi.stubEnv('PAYROLL_LICENSE_PUBLIC_KEY', keys.publicKey.export({ type: 'spki', format: 'pem' }).toString())
    writeFileSync(
      join(state.root, 'license', 'license_config.json'),
      JSON.stringify({ license_key: 'b64:' + Buffer.from('TEST-KEY').toString('base64') })
    )

    // 旧在线缓存记录了已到期 expired
    saveOnlineCache({
      valid: false,
      reason: 'expired',
      source: 'online',
      product_key: 'payroll',
      license_key: 'TEST-KEY',
      device_id: 'device-a',
      customer_code: 'TEST',
      customer_name: '虚构学校',
      expires_at: '2026-06-01',
      cachedAt: new Date().toISOString()
    })

    const imported = await importOfflineLicenseText(buildSignedOfflineFile(keys.privateKey, { expires_at: '2099-12-31' }))
    expect(imported).toMatchObject({ valid: true, source: 'offline' })
    expect(await getCachedLicenseStatus()).toMatchObject({ valid: true, source: 'offline' })

    // 若服务器明确停用同一授权码（disabled），同码离线文件仍不得绕过
    saveOnlineCache({
      valid: false,
      reason: 'disabled',
      source: 'online',
      product_key: 'payroll',
      license_key: 'TEST-KEY',
      device_id: 'device-a',
      customer_code: 'TEST',
      customer_name: '虚构学校',
      expires_at: '2099-12-31',
      cachedAt: new Date().toISOString()
    })
    const blockedDisabled = await importOfflineLicenseText(buildSignedOfflineFile(keys.privateKey, { expires_at: '2099-12-31' }))
    expect(blockedDisabled).toMatchObject({ valid: false, reason: 'disabled' })
  })

  it('R-GZ-20261128-34: 通用报账 setSetting 禁止写 unit_code/unit_name/unit_short；旧备份恢复不剥离「已导入」与单月归档子目录', () => {
    expect(() => setSetting('unit_code', '999999')).toThrow(/单位设置/)
    expect(() => setSetting('unit_name', '外校')).toThrow(/单位设置/)
    expect(() => setSetting('unit_short', '外校')).toThrow(/单位设置/)

    // 1) 仅含「已导入」单子目录时不能平铺到导入根目录
    const srcImport = join(state.root, 'src-import')
    const dstImport = join(state.root, '数据导入')
    mkdirSync(join(srcImport, '已导入'), { recursive: true })
    writeFileSync(join(srcImport, '已导入', '旧表.xlsx'), 'sheet-data')
    copyWatchRestoreContents(srcImport, dstImport)
    expect(existsSync(join(dstImport, '已导入', '旧表.xlsx'))).toBe(true)
    expect(existsSync(join(dstImport, '旧表.xlsx'))).toBe(false)

    // 2) 仅含单个 YYYY-MM 月份归档目录时不能剥离月份目录名
    const srcSalary = join(state.root, 'src-salary')
    const dstSalary = join(state.root, '工资数据')
    mkdirSync(join(srcSalary, '2026-08'), { recursive: true })
    writeFileSync(join(srcSalary, '2026-08', '月结归档.xlsx'), 'archive-data')
    copyWatchRestoreContents(srcSalary, dstSalary)
    expect(existsSync(join(dstSalary, '2026-08', '月结归档.xlsx'))).toBe(true)
    expect(existsSync(join(dstSalary, '月结归档.xlsx'))).toBe(false)

    // 3) 外层同名包装目录「工资数据/2026-08/...」仍正常剥离一层避免双层嵌套
    const srcWrapped = join(state.root, 'src-wrapped')
    const dstWrapped = join(state.root, '工资数据2')
    mkdirSync(join(srcWrapped, '工资数据', '2026-08'), { recursive: true })
    writeFileSync(join(srcWrapped, '工资数据', '2026-08', '月结归档.xlsx'), 'archive-data')
    copyWatchRestoreContents(srcWrapped, dstWrapped)
    expect(existsSync(join(dstWrapped, '2026-08', '月结归档.xlsx'))).toBe(true)
  })
})
