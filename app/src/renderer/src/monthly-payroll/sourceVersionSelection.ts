import type { MonthlyPayrollSourceVersion } from '@shared/types'

export function resolveMonthlyPayrollSourceVersion(input: {
  detectedValue?: string
  selectedVersion: MonthlyPayrollSourceVersion | null
  currentVersion: MonthlyPayrollSourceVersion | null
  versionValue: (version: MonthlyPayrollSourceVersion) => string
}): string | undefined {
  if (input.selectedVersion) return input.versionValue(input.selectedVersion) || undefined
  if (input.detectedValue) return input.detectedValue
  return input.currentVersion ? input.versionValue(input.currentVersion) || undefined : undefined
}
