const SENSITIVE_KEY_PATTERN =
  /(idcard|id_card|cardno|card_no|bankcard|bank_card|account|acct|payee_account|身份证|证件|银行卡|银行账号|账号|token|password|passwd|secret|license|salary|工资|amount|金额|实发|扣款|个税|tax)/i

const ID_CARD_PATTERN = /\b\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g
const BANK_CARD_PATTERN = /\b\d{12,22}\b/g
const TOKEN_PATTERN = /(HWACCESSTOKEN[-A-Za-z0-9]*)|((?:access|refresh)?token["'=:\s]+)[^"',\s}]+/gi

export function redactText(value: string): string {
  return value
    .replace(ID_CARD_PATTERN, (match) => `${match.slice(0, 6)}********${match.slice(-2)}`)
    .replace(BANK_CARD_PATTERN, (match) => `${match.slice(0, 4)}********${match.slice(-4)}`)
    .replace(TOKEN_PATTERN, (_match, hwToken, prefix) => {
      if (hwToken) return 'HWACCESSTOKEN-***'
      return `${prefix || 'token='}***`
    })
}

function shouldRedactKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key)
}

export function redactSensitiveValue(value: unknown, keyHint = '', depth = 0): unknown {
  if (depth > 8) return '[MaxDepth]'
  if (value === null || value === undefined) return value
  if (shouldRedactKey(keyHint)) {
    if (typeof value === 'number') return '[REDACTED_NUMBER]'
    if (typeof value === 'boolean') return value
    const text = String(value)
    if (!text) return text
    if (keyHint.toLowerCase().includes('token')) return '[REDACTED_TOKEN]'
    return redactText(text).replace(/^.*$/, (masked) => masked === text ? '[REDACTED]' : masked)
  }
  if (typeof value === 'string') return redactText(value)
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(item, keyHint, depth + 1))
  }
  const result: Record<string, unknown> = {}
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    result[key] = redactSensitiveValue(nested, key, depth + 1)
  }
  return result
}

export function redactSensitiveObject<T>(value: T): T {
  return redactSensitiveValue(value) as T
}

export function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(redactSensitiveValue(value))
  } catch {
    return redactText(String(value))
  }
}
