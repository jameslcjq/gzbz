import type { RequestOptions } from 'node:https'

/** Only the separately installed test product uses the existing EasyTier route. */
export function licenseTransport(url: URL, appName: string): RequestOptions {
  if (appName !== '老九工资报账测试版' || url.protocol !== 'https:' ||
      url.hostname !== 'jyj.yunbg.vip' || (url.port && url.port !== '443') ||
      !url.pathname.startsWith('/api/license/')) return {}
  return {
    hostname: '10.10.1.20',
    servername: 'jyj.yunbg.vip',
    rejectUnauthorized: true,
    headers: { Host: url.host }
  }
}
