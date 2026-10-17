import type { MasterSyncSelectionItem } from '../../shared/types'

type ConfirmableDiff = {
  idCard: string
  name: string
  masterRecordId?: number
  action?: 'insert' | 'update'
  changes: Array<{ fieldName: string; currentValue: string; nextValue: string }>
}

/** 只接受用户看到的那份差异；选中项失效时整批退出，不能换成新值或静默漏项。 */
export function selectConfirmedMasterSyncDiffs<T extends ConfirmableDiff>(
  diffs: T[],
  selections: MasterSyncSelectionItem[] | undefined,
  sourceRecordId: (diff: T) => number | undefined
): T[] {
  if (!Array.isArray(selections)) throw new Error('缺少人事同步预览，请重新预览后确认。')
  const current = new Map<string, { diff: T; change: T['changes'][number] }>()
  for (const diff of diffs) {
    for (const change of diff.changes) {
      const key = selectionKey(sourceRecordId(diff), diff.idCard, change.fieldName)
      if (current.has(key)) throw stalePreviewError()
      current.set(key, { diff, change })
    }
  }
  const confirmed = new Set<string>()
  for (const selected of selections) {
    if (!selected || typeof selected.idCard !== 'string' || typeof selected.fieldName !== 'string') {
      throw stalePreviewError()
    }
    const key = selectionKey(selected.sourceRecordId, selected.idCard, selected.fieldName)
    const found = current.get(key)
    if (!found || confirmed.has(key)
      || selected.masterRecordId !== found.diff.masterRecordId
      || selected.name !== found.diff.name
      || selected.action !== (found.diff.action ?? 'update')
      || selected.currentValue !== found.change.currentValue
      || selected.nextValue !== found.change.nextValue) {
      throw stalePreviewError()
    }
    confirmed.add(key)
  }
  return diffs.map((diff) => ({
    ...diff,
    changes: diff.changes.filter((change) =>
      confirmed.has(selectionKey(sourceRecordId(diff), diff.idCard, change.fieldName)))
  })).filter((diff) => diff.changes.length > 0)
}

function selectionKey(sourceRecordId: number | undefined, idCard: string, fieldName: string): string {
  return JSON.stringify([sourceRecordId ?? null, idCard.replace(/[\s,]/g, '').toUpperCase(), fieldName])
}

function stalePreviewError(): Error {
  return new Error('人事同步预览后来源或目标数据已变化，本次未写入。请重新预览并确认。')
}
