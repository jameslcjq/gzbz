import { describe, expect, it } from 'vitest'
import { isAllowedPortalUrl } from '../../src/shared/portalHost'

const env = { PAYROLL_PORTAL_HOST: '172.24.147.202' }

describe('一体化门户脚本来源判定', () => {
  it('允许配置的一体化门户地址', () => {
    expect(isAllowedPortalUrl('http://172.24.147.202/portal/login', env)).toBe(true)
  })

  it('拒绝外观相似但实际不同的地址', () => {
    expect(isAllowedPortalUrl('http://172.24.147.202.example.com/portal', env)).toBe(false)
  })

  it('拒绝已经跳转到外部站点的页面', () => {
    expect(isAllowedPortalUrl('https://example.com/', env)).toBe(false)
  })

  it('拒绝空白页', () => {
    expect(isAllowedPortalUrl('about:blank', env)).toBe(false)
  })
})
