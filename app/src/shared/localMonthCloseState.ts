export type LocalMonthCloseBatch = {
  id: number
  kind: string
  meta_json: string | null
}

export function parseLocalMonthCloseBatchMeta(value: string | null): {
  from?: { year: number; month: number }
  to?: { year: number; month: number }
  sourceBatchId?: number
} {
  try {
    const parsed = JSON.parse(value ?? '{}') as Record<string, unknown>
    return {
      from: parsed.from as { year: number; month: number } | undefined,
      to: parsed.to as { year: number; month: number } | undefined,
      sourceBatchId: Number(parsed.sourceBatchId) || undefined
    }
  } catch {
    return {}
  }
}

export function selectLatestUnreversedAdvanceBatch<T extends LocalMonthCloseBatch>(
  batches: T[]
): T | undefined {
  const reversedAdvanceIds = new Set<number>()
  for (const batch of batches) {
    if (batch.kind !== 'local-master.reverse-month-close') continue
    const sourceBatchId = parseLocalMonthCloseBatchMeta(batch.meta_json).sourceBatchId
    if (sourceBatchId) reversedAdvanceIds.add(sourceBatchId)
  }
  return batches.find(
    (batch) => batch.kind === 'local-master.advance-month' && !reversedAdvanceIds.has(batch.id)
  )
}
