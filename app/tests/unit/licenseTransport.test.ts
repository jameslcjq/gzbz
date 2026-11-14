import { describe, it, expect } from 'vitest'
import { licenseTransport } from '../../src/main/services/licenseTransport'

describe('R-TEST-LICENSE-EASYTIER-20261114', () => {
  it('routes official test licensing over EasyTier while retaining TLS and HTTP identity', () => {
    const options=licenseTransport(new URL('https://jyj.yunbg.vip/api/license/v2/verify'),'老九工资报账测试版')
    expect(options.hostname).toBe('10.10.1.20')
    expect(options.servername).toBe('jyj.yunbg.vip')
    expect(options.headers).toEqual({Host:'jyj.yunbg.vip'})
    expect(options.rejectUnauthorized).toBe(true)
    expect(options.checkServerIdentity).toBeUndefined()
  })
  it.each(['老九工资报账系统','老九工资报账系统2'])('keeps %s on its original route', name => {
    expect(licenseTransport(new URL('https://jyj.yunbg.vip/api/license/v2/status'),name)).toEqual({})
  })
  it.each(['http://jyj.yunbg.vip/api/license/v2/status','https://other.example/api/license/v2/status','https://jyj.yunbg.vip:8443/api/license/v2/status','https://jyj.yunbg.vip/travel/'])('does not reroute unrelated endpoint %s', url => {
    expect(licenseTransport(new URL(url),'老九工资报账测试版')).toEqual({})
  })
})
