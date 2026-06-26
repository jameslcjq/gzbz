export type AutomationModule = 'payroll' | 'reimbursement'

export type AutomationFailureKind =
  | 'navigation-timeout'
  | 'selector-not-found'
  | 'upload-failed'
  | 'portal-error'
  | 'permission-denied'
  | 'manual-recovery-required'
  | 'unknown'

export type AutomationTaskResult<T = unknown> = {
  success: boolean
  data?: T
  error?: {
    kind: AutomationFailureKind
    message: string
    screenshotPath?: string
    recoverable?: boolean
  }
}

export type BrowserDriver = {
  open(url: string): Promise<void>
  waitFor(selector: string, timeoutMs?: number): Promise<void>
  click(selector: string): Promise<void>
  type(selector: string, value: string): Promise<void>
  upload(selector: string, filePath: string): Promise<void>
  screenshot(label: string): Promise<string>
}

export type PortalAdapter = {
  ensureLoggedIn(): Promise<void>
  openMenu(path: string[]): Promise<void>
  submitCurrentForm(): Promise<void>
  queryStatus(criteria: Record<string, unknown>): Promise<unknown>
}

export type AutomationLogger = {
  info(step: string, detail?: unknown): void
  warn(step: string, detail?: unknown): void
  error(step: string, detail?: unknown): void
}

export type AutomationContext = {
  browser: BrowserDriver
  portal: PortalAdapter
  logger: AutomationLogger
  retry<T>(step: string, fn: () => Promise<T>): Promise<T>
  screenshot(label: string): Promise<string>
  requireManualRecovery(reason: string): Promise<void>
}

export type AutomationTask<I = unknown, O = unknown> = {
  module: AutomationModule
  flow: string
  version: string
  run(ctx: AutomationContext, input: I): Promise<AutomationTaskResult<O>>
}
