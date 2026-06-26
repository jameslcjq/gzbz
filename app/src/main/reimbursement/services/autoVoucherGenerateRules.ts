import { dialog } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { getSetting, setSetting } from './settingsService'
import {
  createDefaultAutoVoucherGenerateRuleLibrary,
  normalizeAutoVoucherGenerateRuleLibrary,
  type AutoVoucherGenerateRuleFileResult,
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

export function resetAutoVoucherGenerateRuleLibrary(): AutoVoucherGenerateRuleLibrary {
  return writeAutoVoucherGenerateRuleLibrary(createDefaultAutoVoucherGenerateRuleLibrary())
}

export async function exportAutoVoucherGenerateRuleLibrary(): Promise<AutoVoucherGenerateRuleFileResult> {
  const library = readAutoVoucherGenerateRuleLibrary()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const result = await dialog.showSaveDialog({
    title: '导出自动生成凭证规则库',
    defaultPath: `自动生成凭证规则库-${stamp}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  })
  if (result.canceled || !result.filePath) {
    return { ok: false, canceled: true, reason: '用户取消' }
  }
  await writeFile(result.filePath, JSON.stringify(library, null, 2) + '\n', 'utf-8')
  return { ok: true, filePath: result.filePath, library }
}

export async function importAutoVoucherGenerateRuleLibrary(): Promise<AutoVoucherGenerateRuleFileResult> {
  const result = await dialog.showOpenDialog({
    title: '导入自动生成凭证规则库',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  })
  if (result.canceled || !result.filePaths[0]) {
    return { ok: false, canceled: true, reason: '用户取消' }
  }
  const raw = await readFile(result.filePaths[0], 'utf-8')
  const parsed = JSON.parse(raw)
  if (parsed?.kind && parsed.kind !== 'auto-voucher-generate-rules') {
    return { ok: false, reason: '文件不是自动生成凭证规则库' }
  }
  const library = writeAutoVoucherGenerateRuleLibrary(normalizeAutoVoucherGenerateRuleLibrary(parsed))
  return { ok: true, filePath: result.filePaths[0], library }
}
