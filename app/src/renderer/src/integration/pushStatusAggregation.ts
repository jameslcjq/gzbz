import type { MonthlyPayrollPushStatus } from '@shared/types'

interface PushStatusGroupState {
  remaining: number
  started: boolean
  failed: boolean
}

function groupKey(step: unknown): string | null {
  if (!step || typeof step !== 'object') return null
  const candidate = step as { runId?: unknown; pushTarget?: unknown }
  if (typeof candidate.runId !== 'number' || candidate.runId <= 0) return null
  if (candidate.pushTarget !== 'salary' && candidate.pushTarget !== 'voucher' && candidate.pushTarget !== 'insurance') {
    return null
  }
  return `${candidate.runId}:${candidate.pushTarget}`
}

/**
 * 同一报账记录、同一推送目标可能拆成多个文件。目标状态必须按整组汇总，
 * 不能让后完成的单个文件覆盖前面已经发生的失败。
 */
export function createPushStatusAggregation(steps: readonly unknown[]): {
  start(step: unknown): MonthlyPayrollPushStatus | null
  finish(step: unknown, succeeded: boolean): MonthlyPayrollPushStatus | null
} {
  const groups = new Map<string, PushStatusGroupState>()
  for (const step of steps) {
    const key = groupKey(step)
    if (!key) continue
    const current = groups.get(key)
    if (current) current.remaining += 1
    else groups.set(key, { remaining: 1, started: false, failed: false })
  }

  return {
    start(step) {
      const key = groupKey(step)
      if (!key) return null
      const group = groups.get(key)
      if (!group || group.started) return null
      group.started = true
      return 'queued'
    },
    finish(step, succeeded) {
      const key = groupKey(step)
      if (!key) return null
      const group = groups.get(key)
      if (!group) return null
      group.remaining = Math.max(0, group.remaining - 1)
      if (!succeeded) {
        group.failed = true
        return 'failed'
      }
      if (group.remaining === 0 && !group.failed) return 'success'
      return null
    }
  }
}
