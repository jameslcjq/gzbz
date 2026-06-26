import type { DirectPayRawRecord } from '~/types/ipc'

export type PendingDirectPayPush = {
  id: string
  batchNo: string
  importPath: string
  regenerated: boolean
  importFileHash: string
  recordCount: number
  records: DirectPayRawRecord[]
  message: string
}

let pendingTask: PendingDirectPayPush | null = null

export function setPendingDirectPayPush(task: PendingDirectPayPush) {
  pendingTask = task
}

export function takePendingDirectPayPush(id: string): PendingDirectPayPush | null {
  if (!pendingTask || pendingTask.id !== id) return null
  const task = pendingTask
  pendingTask = null
  return task
}
