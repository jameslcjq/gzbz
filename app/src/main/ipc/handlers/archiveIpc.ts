import { dialog, type IpcMain } from 'electron'
import { basename } from 'node:path'
import { readFileSync } from 'node:fs'
import {
  archiveOriginalsRoot,
  businessImportRoot,
  dataOutputRoot,
  dataRoot,
  desktopInstallRoot,
  payrollInstance,
  salaryOutputRoot
} from '../../config/paths'
import { closeDatabase, getDatabase, getDatabasePath } from '../../db/connection'
import { getCurrentAuthSession } from '../../core/auth/authService'
import { hasPermission } from '../../core/permissions/permissions'
import { readUnitSettings } from '../../services/unitSettings'
import { getBackupFolder } from '../../services/backup'
import { withExclusiveBusinessOperation } from '../../services/businessOperationGate'
import {
  ARCHIVE_BACKUP_EXTENSION,
  createArchiveOfflineBackup,
  restoreArchiveOfflineBackup,
  type RestoreArchiveOfflineBackupMode
} from '../../services/archiveBackup'
import {
  cancelArchiveBatchOcr,
  cancelArchiveOcrJob,
  getArchiveOcrEngineStatus,
  runArchiveBatchOcr,
  runArchivePageOcr
} from '../../services/archiveOcrService'
import {
  lookupArchiveForSalaryPerson,
  queryArchivePersonHistoryMatch,
  rebuildArchiveMatchIndex
} from '../../services/archiveHistoryMatch'
import {
  batchCreateArchivePeopleFromCandidates,
  buildArchiveAuditSummary,
  confirmArchiveBinding,
  createArchivePerson,
  ensureArchiveUnit,
  getArchiveOverview,
  getArchivePageDetail,
  getArchivePersonTimeline,
  importArchiveBatchFiles,
  listArchiveBatches,
  listArchiveBatchPages,
  listArchivePeople,
  listSalaryCandidatePeople,
  markArchiveRowVoided,
  readArchiveFilePreview,
  recordArchiveEvent,
  recordArchiveOcrRun,
  revokeArchiveBinding,
  saveArchiveReviewRevision
} from '../../services/archiveService'
import type {
  ArchiveAuditSummary,
  ArchiveBatchCreatePeopleResult,
  ArchiveBatchCreatePersonItem,
  ArchiveBatchImportResult,
  ArchiveBatchOcrResult,
  ArchiveBatchSummary,
  ArchiveConfirmBindingInput,
  ArchiveCreatePersonInput,
  ArchiveOcrEngineStatus,
  ArchiveOfflineExportResult,
  ArchiveOfflineRestoreResult,
  ArchiveOriginalPreview,
  ArchiveOverview,
  ArchivePageDetail,
  ArchivePageOcrResult,
  ArchivePageSummary,
  ArchivePersonHistoryMatchReport,
  ArchivePersonSummary,
  ArchivePersonTimeline,
  ArchiveRebuildMatchIndexResult,
  ArchiveRecordEventInput,
  ArchiveRevokeBindingInput,
  ArchiveRowKind,
  ArchiveRowRevisionItem,
  ArchiveSalaryCandidatePerson,
  ArchiveSalaryPersonLookupInput,
  ArchiveSalaryPersonLookupResult,
  ArchiveSaveRevisionInput
} from '../../../shared/archiveTypes'

function getForbiddenRoots(): string[] {
  return [dataRoot, businessImportRoot, salaryOutputRoot, dataOutputRoot, desktopInstallRoot]
}

function resolveSessionActor(): string {
  const session = getCurrentAuthSession()
  if (!session.authenticated) {
    throw new Error('请先登录后再执行工资档案操作。')
  }
  const actor = String(session.displayName || session.username || '').trim()
  if (!actor) throw new Error('当前登录会话缺少有效用户名。')
  return actor
}

async function resolveCurrentArchiveUnit() {
  const [database, unitSettings] = await Promise.all([getDatabase(), readUnitSettings()])
  const unitKey = String(unitSettings.unitImportCode || unitSettings.unitFullName || '').trim()
  if (!unitKey) {
    throw new Error('请先在「单位设置」中填写单位全称或预算编码，再使用工资档案模块。')
  }
  const unit = ensureArchiveUnit(database, unitKey)
  return { database, unit }
}

function parsePageNoFromFileName(fileName: string): number | undefined {
  const stem = fileName.replace(/\.[^.]+$/, '')
  const match = stem.match(/(?:^|[^\d])(\d{1,4})$/)
  if (!match) return undefined
  const num = Number(match[1])
  return Number.isInteger(num) && num > 0 ? num : undefined
}

export function registerArchiveIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('payroll-archive:overview', async (): Promise<ArchiveOverview> => {
    const { database, unit } = await resolveCurrentArchiveUnit()
    return getArchiveOverview(database, unit)
  })

  ipcMain.handle('payroll-archive:list-batches', async (): Promise<ArchiveBatchSummary[]> => {
    const { database, unit } = await resolveCurrentArchiveUnit()
    return listArchiveBatches(database, unit.unitId)
  })

  ipcMain.handle(
    'payroll-archive:list-pages',
    async (_event, batchId: string): Promise<ArchivePageSummary[]> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      return listArchiveBatchPages(database, unit.unitId, String(batchId ?? '').trim())
    }
  )

  ipcMain.handle(
    'payroll-archive:get-page-detail',
    async (_event, pageId: string): Promise<ArchivePageDetail> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      return getArchivePageDetail(database, unit.unitId, String(pageId ?? '').trim())
    }
  )

  ipcMain.handle(
    'payroll-archive:list-people',
    async (_event, keyword?: string): Promise<ArchivePersonSummary[]> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      return listArchivePeople(database, unit.unitId, String(keyword ?? ''))
    }
  )

  ipcMain.handle(
    'payroll-archive:person-timeline',
    async (_event, personId: string): Promise<ArchivePersonTimeline> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      return getArchivePersonTimeline(database, unit.unitId, String(personId ?? '').trim())
    }
  )

  ipcMain.handle(
    'payroll-archive:view-original',
    async (_event, fileId: string): Promise<ArchiveOriginalPreview> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return readArchiveFilePreview(
        database,
        archiveOriginalsRoot,
        unit.unitId,
        String(fileId ?? '').trim(),
        actor,
        getForbiddenRoots()
      )
    }
  )

  ipcMain.handle(
    'payroll-archive:pick-and-import',
    async (_event, batchId: string): Promise<ArchiveBatchImportResult | { cancelled: true }> => {
      const actor = resolveSessionActor()
      const cleanBatch = String(batchId ?? '').trim()
      if (!cleanBatch) throw new Error('请先输入采集批次编号（例如 2026-调资审批）。')

      const picked = await dialog.showOpenDialog({
        title: '选择工资档案扫描原件（JPEG/PNG）',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '扫描图片', extensions: ['jpg', 'jpeg', 'png'] }]
      })
      if (picked.canceled || picked.filePaths.length === 0) {
        return { cancelled: true }
      }

      const files = picked.filePaths
        .map((filePath) => {
          const fileName = basename(filePath)
          return {
            fileName,
            bytes: readFileSync(filePath),
            pageNo: parsePageNoFromFileName(fileName)
          }
        })
        .sort((a, b) => (a.pageNo ?? 999999) - (b.pageNo ?? 999999) || a.fileName.localeCompare(b.fileName, 'zh-CN'))

      const { database, unit } = await resolveCurrentArchiveUnit()
      return importArchiveBatchFiles(database, archiveOriginalsRoot, {
        unitId: unit.unitId,
        batchId: cleanBatch,
        files,
        actor,
        deviceId: `desktop-${payrollInstance.id}`,
        forbiddenRoots: getForbiddenRoots()
      })
    }
  )

  ipcMain.handle(
    'payroll-archive:record-manual-row',
    async (
      _event,
      input: { pageId: string; kind: ArchiveRowKind; cells: string[]; template?: string }
    ): Promise<{ runId: string; rowIds: string[] }> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return recordArchiveOcrRun(database, {
        unitId: unit.unitId,
        pageId: String(input?.pageId ?? '').trim(),
        engine: 'manual',
        template: String(input?.template ?? 'manual-entry').trim() || 'manual-entry',
        rotation: 0,
        rows: [{ kind: input?.kind ?? 'unknown', cells: Array.isArray(input?.cells) ? input.cells : [] }],
        actor
      })
    }
  )

  ipcMain.handle(
    'payroll-archive:save-revision',
    async (_event, input: ArchiveSaveRevisionInput): Promise<ArchiveRowRevisionItem> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return saveArchiveReviewRevision(database, unit.unitId, input, actor)
    }
  )

  ipcMain.handle(
    'payroll-archive:create-person',
    async (_event, input: ArchiveCreatePersonInput): Promise<ArchivePersonSummary> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return createArchivePerson(database, unit.unitId, input, actor)
    }
  )

  ipcMain.handle(
    'payroll-archive:confirm-binding',
    async (_event, input: ArchiveConfirmBindingInput): Promise<{ bindingId: string }> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return confirmArchiveBinding(database, unit.unitId, input, actor)
    }
  )

  ipcMain.handle(
    'payroll-archive:revoke-binding',
    async (_event, input: ArchiveRevokeBindingInput): Promise<{ ok: true }> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      revokeArchiveBinding(database, unit.unitId, input, actor)
      return { ok: true }
    }
  )

  ipcMain.handle(
    'payroll-archive:record-event',
    async (_event, input: ArchiveRecordEventInput): Promise<{ eventId: string }> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return recordArchiveEvent(database, unit.unitId, input, actor)
    }
  )

  ipcMain.handle('payroll-archive:audit-originals', async (): Promise<ArchiveAuditSummary> => {
    const { database } = await resolveCurrentArchiveUnit()
    return buildArchiveAuditSummary(database, archiveOriginalsRoot, getForbiddenRoots())
  })

  ipcMain.handle(
    'payroll-archive:export-offline-backup',
    async (): Promise<ArchiveOfflineExportResult> => {
      const { unit } = await resolveCurrentArchiveUnit()
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const picked = await dialog.showSaveDialog({
        title: '导出独立离线工资档案备份包',
        defaultPath: `${unit.unitKey}-工资档案-${stamp}.${ARCHIVE_BACKUP_EXTENSION}`,
        filters: [{ name: '工资档案离线备份包', extensions: [ARCHIVE_BACKUP_EXTENSION] }]
      })
      if (picked.canceled || !picked.filePath) {
        return { cancelled: true }
      }

      const result = await createArchiveOfflineBackup({
        sourceDbPath: getDatabasePath(),
        originalsRoot: archiveOriginalsRoot,
        outputFilePath: picked.filePath,
        instanceId: payrollInstance.id,
        forbiddenRoots: getForbiddenRoots()
      })
      return {
        outputFilePath: result.outputFilePath,
        totalRows: result.manifest.indexDatabase.totalRows,
        originalCount: result.manifest.originals.length,
        orphanCount: result.orphanCount
      }
    }
  )

  ipcMain.handle(
    'payroll-archive:restore-offline-backup',
    async (_event, mode: RestoreArchiveOfflineBackupMode = 'fresh-directory'): Promise<ArchiveOfflineRestoreResult> => {
      const { unit } = await resolveCurrentArchiveUnit()
      const picked = await dialog.showOpenDialog({
        title: '选择离线工资档案备份包进行恢复',
        properties: ['openFile'],
        filters: [{ name: '工资档案离线备份包', extensions: [ARCHIVE_BACKUP_EXTENSION] }]
      })
      if (picked.canceled || picked.filePaths.length === 0) {
        return { cancelled: true }
      }

      const backupFilePath = picked.filePaths[0]
      const targetDbPath = getDatabasePath()
      const restoreMode: RestoreArchiveOfflineBackupMode =
        mode === 'replace-archive-only' ? 'replace-archive-only' : 'fresh-directory'

      return withExclusiveBusinessOperation('恢复离线工资档案包', async () => {
        await closeDatabase()
        const restored = await restoreArchiveOfflineBackup({
          backupFilePath,
          targetDbPath,
          targetOriginalsRoot: archiveOriginalsRoot,
          mode: restoreMode,
          expectedInstanceId: payrollInstance.id,
          expectedUnitKeys: [unit.unitKey],
          preRestoreSnapshotDir: getBackupFolder(),
          forbiddenRoots: getForbiddenRoots()
        })
        return {
          backupFilePath,
          restoredOriginals: restored.restoredOriginals,
          deduplicatedOriginals: restored.deduplicatedOriginals,
          totalRows: restored.manifest.indexDatabase.totalRows
        }
      })
    }
  )

  ipcMain.handle('payroll-archive:ocr-status', (): ArchiveOcrEngineStatus => {
    return getArchiveOcrEngineStatus()
  })

  ipcMain.handle(
    'payroll-archive:run-page-ocr',
    async (_event, pageId: string): Promise<ArchivePageOcrResult> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return runArchivePageOcr(database, archiveOriginalsRoot, {
        unitId: unit.unitId,
        pageId: String(pageId ?? '').trim(),
        actor,
        forbiddenRoots: getForbiddenRoots()
      })
    }
  )

  ipcMain.handle('payroll-archive:cancel-ocr', (_event, jobId: string): { cancelled: boolean } => {
    return { cancelled: cancelArchiveOcrJob(String(jobId ?? '').trim()) }
  })

  ipcMain.handle(
    'payroll-archive:person-history-match',
    async (_event, personId: string): Promise<ArchivePersonHistoryMatchReport> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      // 严守“人事角色无默认工资明细权限”红线：仅具备 payroll.view 时才返回工资金额列。
      const includeAmounts = hasPermission('payroll.view')
      return queryArchivePersonHistoryMatch(database, unit.unitId, String(personId ?? '').trim(), {
        includeAmounts,
        unitKeyFilter: unit.unitKey
      })
    }
  )

  ipcMain.handle('payroll-archive:rebuild-match-index', async (): Promise<ArchiveRebuildMatchIndexResult> => {
    const { database, unit } = await resolveCurrentArchiveUnit()
    return rebuildArchiveMatchIndex(database, unit.unitId, unit.unitKey)
  })

  ipcMain.handle(
    'payroll-archive:lookup-by-salary-person',
    async (_event, input: ArchiveSalaryPersonLookupInput): Promise<ArchiveSalaryPersonLookupResult> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      return lookupArchiveForSalaryPerson(database, unit.unitId, input ?? {})
    }
  )

  ipcMain.handle(
    'payroll-archive:list-salary-candidates',
    async (): Promise<ArchiveSalaryCandidatePerson[]> => {
      const { database, unit } = await resolveCurrentArchiveUnit()
      return listSalaryCandidatePeople(database, unit.unitId, unit.unitKey)
    }
  )

  ipcMain.handle(
    'payroll-archive:batch-create-people',
    async (_event, items: ArchiveBatchCreatePersonItem[]): Promise<ArchiveBatchCreatePeopleResult> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return batchCreateArchivePeopleFromCandidates(database, unit.unitId, Array.isArray(items) ? items : [], actor)
    }
  )

  ipcMain.handle(
    'payroll-archive:run-batch-ocr',
    async (_event, input: { batchId: string; onlyUnprocessed?: boolean }): Promise<ArchiveBatchOcrResult> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return runArchiveBatchOcr(database, archiveOriginalsRoot, {
        unitId: unit.unitId,
        batchId: String(input?.batchId ?? '').trim(),
        onlyUnprocessed: input?.onlyUnprocessed !== false,
        actor,
        forbiddenRoots: getForbiddenRoots()
      })
    }
  )

  ipcMain.handle('payroll-archive:cancel-batch-ocr', (_event, batchId: string): { cancelled: boolean } => {
    return { cancelled: cancelArchiveBatchOcr(String(batchId ?? '').trim()) }
  })

  ipcMain.handle(
    'payroll-archive:mark-row-voided',
    async (
      _event,
      input: { pageId: string; rowId: string; runId: string; reason?: string }
    ): Promise<ArchiveRowRevisionItem> => {
      const actor = resolveSessionActor()
      const { database, unit } = await resolveCurrentArchiveUnit()
      return markArchiveRowVoided(database, unit.unitId, input, actor)
    }
  )
}
