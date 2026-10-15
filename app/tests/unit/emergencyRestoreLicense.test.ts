import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, safeStorage: {} }))
vi.mock('../../src/main/config/paths', () => ({ getDataPath: (...parts: string[]) => parts.join('/') }))
vi.mock('../../src/main/services/unitSettings', () => ({ readUnitSettings: () => { throw new Error('不应打开损坏的当前库') } }))
vi.mock('../../src/main/services/hardwareFingerprint', () => ({ getHardwareIdentity: vi.fn() }))
vi.mock('node:fs', () => ({ default: {
  existsSync: (path: string) => !path.endsWith('offline_license.lic'),
  readFileSync: () => JSON.stringify({ valid: true, source: 'online', cachedAt: new Date().toISOString(),
    expires_at: '2099-12-31', customer_code: 'TEST', customer_name: '虚构学校' })
} }))

import { getEmergencyRestoreLicenseStatus } from '../../src/main/services/licenseService'

describe('R-GZ-20261013-37 应急恢复单位核对', () => {
  it('使用候选单位核对授权，不依赖当前库', async () => {
    expect(await getEmergencyRestoreLicenseStatus({ unitImportCode: 'TEST', unitFullName: '虚构学校' })).toMatchObject({ valid: true })
  })
  it('其他单位的备份仍被拒绝', async () => {
    expect(await getEmergencyRestoreLicenseStatus({ unitImportCode: 'OTHER', unitFullName: '其他学校' })).toMatchObject({ valid: false, reason: 'unit_mismatch' })
  })
})
