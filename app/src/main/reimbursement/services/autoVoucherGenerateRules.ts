import { getSetting, setSetting } from './settingsService'
import {
  createDefaultAutoVoucherGenerateRuleLibrary,
  normalizeAutoVoucherGenerateRuleLibrary,
  type AutoVoucherGenerateRuleLibrary
} from '../../../shared/autoVoucherGenerateRules'
const STORAGE_KEY = 'auto-voucher-generate-rules'

export function readAutoVoucherGenerateRuleLibrary(): AutoVoucherGenerateRuleLibrary {
  const raw = getSetting(STORAGE_KEY)
  if (!raw) return createDefaultAutoVoucherGenerateRuleLibrary()
  try {
    return normalizeAutoVoucherGenerateRuleLibrary(JSON.parse(raw))
  } catch {
    return createDefaultAutoVoucherGenerateRuleLibrary()
  }
}

export function writeAutoVoucherGenerateRuleLibrary(
  library: AutoVoucherGenerateRuleLibrary
): AutoVoucherGenerateRuleLibrary {
  const normalized = normalizeAutoVoucherGenerateRuleLibrary({
    ...library,
    updatedAt: new Date().toISOString()
  })
  setSetting(STORAGE_KEY, JSON.stringify(normalized))
  return normalized
}

