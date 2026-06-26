import type { AutomationTask } from './injector-core/types'

const tasks = new Map<string, AutomationTask<any, any>>()

function taskKey(module: string, flow: string): string {
  return `${module}:${flow}`
}

export function registerAutomationTask<I, O>(task: AutomationTask<I, O>): void {
  const key = taskKey(task.module, task.flow)
  if (tasks.has(key)) throw new Error(`自动化任务重复注册：${key}`)
  tasks.set(key, task)
}

export function getAutomationTask<I = unknown, O = unknown>(
  module: string,
  flow: string
): AutomationTask<I, O> | null {
  return (tasks.get(taskKey(module, flow)) as AutomationTask<I, O> | undefined) ?? null
}

export function listAutomationTasks(): Array<Pick<AutomationTask, 'module' | 'flow' | 'version'>> {
  return Array.from(tasks.values()).map((task) => ({
    module: task.module,
    flow: task.flow,
    version: task.version,
  }))
}
