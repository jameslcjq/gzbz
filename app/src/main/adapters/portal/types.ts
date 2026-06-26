export type PortalSelectorMap = Record<string, string>

export type PortalFlowStep =
  | { kind: 'open-menu'; path: string[] }
  | { kind: 'wait'; selector: string; timeoutMs?: number }
  | { kind: 'click'; selector: string }
  | { kind: 'input'; selector: string; valueKey: string }
  | { kind: 'upload'; selector: string; filePathKey: string }
  | { kind: 'submit' }
  | { kind: 'query-status'; criteriaKey: string }

export type PortalFlowDefinition = {
  adapter: 'integrated-portal'
  module: 'payroll' | 'reimbursement'
  flow: string
  selectors: PortalSelectorMap
  steps: PortalFlowStep[]
}
