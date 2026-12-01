import { getDb } from '../db/client';

type UnifiedUnitSettings = Record<string, unknown> & {
  unitFullName?: string
  unitImportCode?: string
  unitShort?: string
}

const UNIFIED_UNIT_KEY = 'unit'
const LEGACY_UNIT_KEYS = new Set(['unit_name', 'unit_code', 'unit_short'])

function readRawSetting(key: string): string {
  try {
    const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value?: string } | undefined;
    return row?.value || '';
  } catch {
    return '';
  }
}

function writeRawSetting(key: string, value: string): void {
  getDb().prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `).run(key, value);
}

function readUnifiedUnitSettings(): UnifiedUnitSettings {
  const value = readRawSetting(UNIFIED_UNIT_KEY)
  if (!value) return {}
  try {
    return JSON.parse(value) as UnifiedUnitSettings
  } catch {
    return {}
  }
}

function getLegacyUnitSetting(key: string): string {
  const unit = readUnifiedUnitSettings()
  if (key === 'unit_name') return String(unit.unitFullName || '').trim()
  if (key === 'unit_code') return String(unit.unitImportCode || '').trim()
  if (key === 'unit_short') {
    return String(unit.unitShort || unit.unitFullName || '').trim()
  }
  return ''
}

function writeLegacyUnitSetting(key: string, value: string): void {
  const trimmed = String(value || '').trim()
  const current = readUnifiedUnitSettings()
  if (key === 'unit_name') current.unitFullName = trimmed
  if (key === 'unit_code') current.unitImportCode = trimmed
  if (key === 'unit_short') current.unitShort = trimmed
  writeRawSetting(UNIFIED_UNIT_KEY, JSON.stringify(current))
}

export function getSetting(key: string): string {
  if (LEGACY_UNIT_KEYS.has(key)) {
    const unifiedValue = getLegacyUnitSetting(key)
    if (unifiedValue) return unifiedValue
  }
  return readRawSetting(key)
}

export function setSetting(key: string, value: string): void {
  if (LEGACY_UNIT_KEYS.has(key)) {
    throw new Error('单位基础信息受锁定规则保护，请通过「系统设置 → 单位设置」修改')
  }
  writeRawSetting(key, value)
}
