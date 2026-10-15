export function isSameCachedInvoiceFile(cachedHash: unknown, currentHash: string | null): boolean {
  const stored = String(cachedHash || '').trim()
  return Boolean(stored && currentHash && stored === currentHash)
}
