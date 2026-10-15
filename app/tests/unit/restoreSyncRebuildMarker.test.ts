import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = join(tmpdir(), `restore-sync-marker-${Date.now()}-${Math.random().toString(16).slice(2)}`)
mkdirSync(root, { recursive: true })

vi.mock('electron', () => ({ app: { getPath: () => root } }))

import {
  clearSyncRebuildRequiredAfterRestore,
  isSyncRebuildRequiredAfterRestore,
  markBusinessDataRestored,
  readLastBusinessRestoreAt
} from '../../src/main/services/restoreMarker'

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('R-GZ-20261013-33 恢复后同步重建标记', () => {
  it('恢复成功后持续阻止沿用旧同步序号，重建后只解除同步阻止并保留恢复时间', () => {
    const restoredAt = new Date('2026-10-15T12:34:56.000Z')
    markBusinessDataRestored(restoredAt)

    expect(existsSync(join(root, 'last-business-restore.json'))).toBe(true)
    expect(isSyncRebuildRequiredAfterRestore()).toBe(true)
    expect(readLastBusinessRestoreAt()?.toISOString()).toBe(restoredAt.toISOString())

    clearSyncRebuildRequiredAfterRestore()

    expect(isSyncRebuildRequiredAfterRestore()).toBe(false)
    expect(readLastBusinessRestoreAt()?.toISOString()).toBe(restoredAt.toISOString())
  })
})
