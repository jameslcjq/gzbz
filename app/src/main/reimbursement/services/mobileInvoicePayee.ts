import { extractProxyCompanyName } from '../../../shared/invoiceRules'

function text(value: unknown, fallback = ''): string {
  return value === undefined || value === null ? fallback : String(value).trim()
}

export function extractMobileProxyPayeeName(...sources: unknown[]): string {
  const queue = [...sources]
  const seen = new Set<object>()

  while (queue.length) {
    const current = queue.shift()
    if (current === undefined || current === null) continue

    if (typeof current === 'string' || typeof current === 'number') {
      const payee = extractProxyCompanyName(String(current))
      if (payee) return payee
      continue
    }

    if (typeof current !== 'object') continue
    if (seen.has(current)) continue
    seen.add(current)

    for (const value of Object.values(current as Record<string, unknown>)) {
      if (value !== undefined && value !== null) queue.push(value)
    }
  }

  return ''
}

export function resolveMobileVendorPayeeName(capture: unknown, ...sources: unknown[]): string {
  const proxyPayee = extractMobileProxyPayeeName(capture, ...sources)
  if (proxyPayee) return proxyPayee
  return text((capture as any)?.seller_name)
}
