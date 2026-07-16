const pendingWindowMs = 10 * 60 * 1000

/**
 * SQLite CURRENT_TIMESTAMP is UTC but is returned without a timezone suffix.
 * Treat that precise form as UTC instead of letting the local (China) timezone
 * reinterpret it, otherwise a fresh pending package looks eight hours old.
 */
export function isRecentSalaryBackPending(updatedAt: string | null, now = Date.now()): boolean {
  if (!updatedAt) return false
  const value = updatedAt.trim()
  if (!value) return false
  const sqliteUtc = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
  const timestamp = Date.parse(sqliteUtc ? `${value.replace(' ', 'T')}Z` : value)
  if (!Number.isFinite(timestamp)) return false
  return timestamp <= now + pendingWindowMs && now - timestamp < pendingWindowMs
}
