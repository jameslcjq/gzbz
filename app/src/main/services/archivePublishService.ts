import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import type { Database } from 'better-sqlite3'
import type {
  ArchiveBatchPublishPayload,
  ArchiveBatchPublishState,
  ArchiveBatchPublishStatus,
  ArchiveExportPublishPackageResult,
  ArchiveMaskRect,
  ArchivePageDetail,
  ArchivePageWhitelistMaskLayout,
  ArchivePublishPayloadItem,
  ArchivePublishPayloadPage,
  ArchiveUnitInfo
} from '../../shared/archiveTypes'
import { getUniqueDataOutputPath } from '../config/paths'
import { listArchiveBatchPages } from './archiveService'
import { getEnrichedArchivePageDetail } from './archiveAutoMatchService'
import { readArchiveOriginal } from './archiveStorage'

export const ARCHIVE_PUBLISH_MAX_IMAGE_BYTES = 500 * 1024 // <= 500 KB（对齐服务中台规范）
const ROW_INSET_PX = 2

type StoredPublishMeta = {
  kind: 'batch-publish'
  batchId: string
  status: ArchiveBatchPublishStatus
  publishedAt: string | null
  publishedBy: string | null
  recalledAt: string | null
  recalledBy: string | null
}

function publishTargetRef(batchId: string): string {
  return `batch-publish:${batchId}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * 计算单页白名单遮罩坐标（与中台规范一致）：
 * - headerBox: 公共标题 + 审批意见 + 红章 + 表头（从页顶到首行数据顶部）
 * - footerStampBoxes: 表格底部的单位盖章/签字日期（不包含表内小计/合计行）
 * - rowBoxes: 每条可公开个人行，上下各安全内缩 2px 防止蹭到相邻同事文字
 * - summaryRowIds: 合计/小计行 ID（遮罩时必须隐藏）
 */
export function computePageWhitelistMaskLayout(detail: ArchivePageDetail): ArchivePageWhitelistMaskLayout | null {
  const meta = detail.layoutMeta
  if (!meta || meta.width <= 0 || meta.height <= 0) return null

  const { width, height, xs, bands, turn } = meta
  const firstBandTop = bands.length > 0 ? clamp(bands[0][0], 0, height) : Math.round(height * 0.28)
  const lastBandBottom = bands.length > 0 ? clamp(bands[bands.length - 1][1], firstBandTop, height) : Math.round(height * 0.88)

  const headerBox: ArchiveMaskRect = [0, 0, width, firstBandTop]
  const footerStampBoxes: ArchiveMaskRect[] =
    height - lastBandBottom >= 16 ? [[0, lastBandBottom, width, height]] : []

  const tableLeft = xs.length >= 2 ? clamp(xs[0], 0, width) : 0
  const tableRight = xs.length >= 2 ? clamp(xs[xs.length - 1], tableLeft + 1, width) : width
  const latestRunId = detail.runs[detail.runs.length - 1]?.runId ?? meta.runId

  const rowBoxes: Record<string, ArchiveMaskRect> = {}
  const summaryRowIds: string[] = []

  for (const row of detail.rows) {
    if (latestRunId && row.runId !== latestRunId) continue
    const band = bands[row.rowIndex]
    if (!band) continue
    if (row.structured?.isSummaryRow) {
      summaryRowIds.push(row.rowId)
      continue
    }
    const y0 = clamp(band[0] + ROW_INSET_PX, 0, height - 1)
    const y1 = clamp(band[1] - ROW_INSET_PX, y0 + 1, height)
    rowBoxes[row.rowId] = [tableLeft, y0, tableRight, y1]
  }

  return {
    pageId: detail.page.pageId,
    turn,
    width,
    height,
    headerBox,
    footerStampBoxes,
    rowBoxes,
    summaryRowIds
  }
}

function loadStoredPublishMeta(db: Database, unitId: string, batchId: string): StoredPublishMeta {
  const row = db
    .prepare<[string, string], { payload_json: string }>(
      `SELECT payload_json FROM archive_jobs
       WHERE unit_id = ? AND job_kind = 'hub_sync' AND target_ref = ?
       ORDER BY rowid DESC LIMIT 1`
    )
    .get(unitId, publishTargetRef(batchId))
  if (row?.payload_json) {
    try {
      const parsed = JSON.parse(row.payload_json) as Partial<StoredPublishMeta>
      if (parsed.status === 'draft' || parsed.status === 'published' || parsed.status === 'recalled') {
        return {
          kind: 'batch-publish',
          batchId,
          status: parsed.status,
          publishedAt: parsed.publishedAt ?? null,
          publishedBy: parsed.publishedBy ?? null,
          recalledAt: parsed.recalledAt ?? null,
          recalledBy: parsed.recalledBy ?? null
        }
      }
    } catch {
      // ignore malformed
    }
  }
  return {
    kind: 'batch-publish',
    batchId,
    status: 'draft',
    publishedAt: null,
    publishedBy: null,
    recalledAt: null,
    recalledBy: null
  }
}

function persistPublishMeta(db: Database, unitId: string, meta: StoredPublishMeta, actor: string): void {
  const targetRef = publishTargetRef(meta.batchId)
  const existing = db
    .prepare<[string, string], { job_id: string }>(
      `SELECT job_id FROM archive_jobs
       WHERE unit_id = ? AND job_kind = 'hub_sync' AND target_ref = ?
       ORDER BY rowid DESC LIMIT 1`
    )
    .get(unitId, targetRef)
  const payload = JSON.stringify(meta)
  if (existing) {
    db.prepare(
      `UPDATE archive_jobs SET payload_json = ?, status = 'succeeded', updated_at = CURRENT_TIMESTAMP
       WHERE unit_id = ? AND job_id = ?`
    ).run(payload, unitId, existing.job_id)
  } else {
    db.prepare(
      `INSERT INTO archive_jobs(unit_id, job_id, job_kind, status, target_ref, engine_version, payload_json, attempts, created_by)
       VALUES(?, ?, 'hub_sync', 'succeeded', ?, 'publish-v1', ?, 1, ?)`
    ).run(unitId, randomUUID(), targetRef, payload, actor)
  }
}

/** 汇总指定批次的匹配就绪/重名/划掉/未匹配统计与当前发布状态（draft / published / recalled）。 */
export function getArchiveBatchPublishState(
  db: Database,
  unitId: string,
  batchId: string,
  unitKey?: string
): ArchiveBatchPublishState {
  const meta = loadStoredPublishMeta(db, unitId, batchId)
  const pages = listArchiveBatchPages(db, unitId, batchId)

  let readyRowCount = 0
  let duplicateRowCount = 0
  let suspectedVoidCount = 0
  let unmatchedRowCount = 0
  let voidedRowCount = 0
  let localOnlyRowCount = 0

  for (const page of pages) {
    const detail = getEnrichedArchivePageDetail(db, unitId, page.pageId, unitKey)
    const latestRunId = detail.runs[detail.runs.length - 1]?.runId ?? ''
    for (const row of detail.rows) {
      if (latestRunId && row.runId !== latestRunId) continue
      if (row.matchStatus === 'ready') readyRowCount += 1
      else if (row.matchStatus === 'duplicate_name') duplicateRowCount += 1
      else if (row.matchStatus === 'suspected_void') suspectedVoidCount += 1
      else if (row.matchStatus === 'unmatched') unmatchedRowCount += 1
      else if (row.matchStatus === 'voided') voidedRowCount += 1
      else if (row.matchStatus === 'local_only') localOnlyRowCount += 1
    }
  }

  return {
    batchId,
    status: meta.status,
    publishedAt: meta.publishedAt,
    publishedBy: meta.publishedBy,
    recalledAt: meta.recalledAt,
    recalledBy: meta.recalledBy,
    readyRowCount,
    duplicateRowCount,
    suspectedVoidCount,
    unmatchedRowCount,
    voidedRowCount,
    localOnlyRowCount
  }
}

/** 财务确认发布批次（方案 A）：存在未解决的全校重名行时强拦停，防止错发给同名同事。 */
export function publishArchiveBatch(
  db: Database,
  unitId: string,
  batchId: string,
  unitKey: string,
  actor: string
): ArchiveBatchPublishState {
  const cleanActor = String(actor ?? '').trim()
  if (!cleanActor) throw new Error('缺少经办人身份，无法确认发布。')

  const state = getArchiveBatchPublishState(db, unitId, batchId, unitKey)
  if (state.duplicateRowCount > 0) {
    throw new Error(
      `本批次仍有 ${state.duplicateRowCount} 行「全校重名待选」，请先确认对应教师后再发布，严禁误发。`
    )
  }
  if (state.suspectedVoidCount > 0) {
    throw new Error(
      `本批次仍有 ${state.suspectedVoidCount} 行「疑似手写划掉」，请先点「标作废」或「保留有效」后再发布。`
    )
  }
  if (state.readyRowCount === 0) {
    throw new Error('本批次当前没有已匹配就绪的教师记录，无法发布。')
  }

  const now = new Date().toISOString()
  persistPublishMeta(
    db,
    unitId,
    {
      kind: 'batch-publish',
      batchId,
      status: 'published',
      publishedAt: now,
      publishedBy: cleanActor,
      recalledAt: null,
      recalledBy: null
    },
    cleanActor
  )
  db.prepare(
    `INSERT INTO archive_activity(unit_id, activity_id, action, actor, target_type, target_id, basis_ref, detail_json)
     VALUES(?, ?, 'publish_batch', ?, 'batch', ?, ?, ?)`
  ).run(
    unitId,
    randomUUID(),
    cleanActor,
    batchId,
    batchId,
    JSON.stringify({
      readyRowCount: state.readyRowCount,
      voidedRowCount: state.voidedRowCount,
      localOnlyRowCount: state.localOnlyRowCount
    })
  )

  return getArchiveBatchPublishState(db, unitId, batchId, unitKey)
}

/** 撤回已发布批次（published -> recalled）。 */
export function recallArchiveBatch(
  db: Database,
  unitId: string,
  batchId: string,
  unitKey: string,
  actor: string
): ArchiveBatchPublishState {
  const cleanActor = String(actor ?? '').trim()
  if (!cleanActor) throw new Error('缺少经办人身份，无法撤回发布。')

  const prev = loadStoredPublishMeta(db, unitId, batchId)
  const now = new Date().toISOString()
  persistPublishMeta(
    db,
    unitId,
    {
      kind: 'batch-publish',
      batchId,
      status: 'recalled',
      publishedAt: prev.publishedAt,
      publishedBy: prev.publishedBy,
      recalledAt: now,
      recalledBy: cleanActor
    },
    cleanActor
  )
  db.prepare(
    `INSERT INTO archive_activity(unit_id, activity_id, action, actor, target_type, target_id, basis_ref, detail_json)
     VALUES(?, ?, 'recall_batch', ?, 'batch', ?, ?, '{}')`
  ).run(unitId, randomUUID(), cleanActor, batchId, batchId)

  return getArchiveBatchPublishState(db, unitId, batchId, unitKey)
}

/** 将原图按 <= 500 KB 上限压缩为 JPEG（仅在 Electron 运行时启用 nativeImage 压缩，超限时自动缩放降质）。 */
export function compressOriginalUnderLimit(
  bytes: Buffer,
  maxBytes = ARCHIVE_PUBLISH_MAX_IMAGE_BYTES
): { buffer: Buffer; mime: 'image/jpeg' } | null {
  if (!process.versions?.electron) {
    return bytes.length <= maxBytes ? { buffer: bytes, mime: 'image/jpeg' } : null
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as typeof import('electron')
    if (!electron?.nativeImage?.createFromBuffer) return null
    let img = electron.nativeImage.createFromBuffer(bytes)
    if (img.isEmpty()) return null

    for (const scale of [1, 0.85, 0.7, 0.55]) {
      const candidateImg =
        scale === 1
          ? img
          : img.resize({
              width: Math.max(800, Math.round(img.getSize().width * scale)),
              quality: 'good'
            })
      for (const quality of [82, 72, 62, 52, 42]) {
        const encoded = candidateImg.toJPEG(quality)
        if (encoded.length <= maxBytes) {
          return { buffer: encoded, mime: 'image/jpeg' }
        }
      }
    }
    const smallest = img.resize({ width: 1000, quality: 'good' }).toJPEG(38)
    return { buffer: smallest, mime: 'image/jpeg' }
  } catch {
    return null
  }
}

/** 生成标准化发布载荷（对齐服务中台规范：整页压缩图 + 白名单坐标 + 结构化变动明细，仅含 ready 行）。 */
export function buildArchiveBatchPublishPayload(
  db: Database,
  originalsRoot: string,
  unit: ArchiveUnitInfo,
  batchId: string,
  actor: string,
  options?: {
    includeCompressedImages?: boolean
    forbiddenRoots?: readonly string[]
  }
): ArchiveBatchPublishPayload {
  const publishState = getArchiveBatchPublishState(db, unit.unitId, batchId, unit.unitKey)
  const batchPages = listArchiveBatchPages(db, unit.unitId, batchId)
  const pages: ArchivePublishPayloadPage[] = []
  const items: ArchivePublishPayloadItem[] = []

  for (const page of batchPages) {
    const detail = getEnrichedArchivePageDetail(db, unit.unitId, page.pageId, unit.unitKey)
    const layout = computePageWhitelistMaskLayout(detail)
    const latestRunId = detail.runs[detail.runs.length - 1]?.runId ?? ''

    const readyItemsForPage: ArchivePublishPayloadItem[] = []
    for (const row of detail.rows) {
      if (latestRunId && row.runId !== latestRunId) continue
      if (row.matchStatus !== 'ready') continue
      const identityHash = row.matchedTeacher?.identityHash
      if (!identityHash) continue
      readyItemsForPage.push({
        rowId: row.rowId,
        pageId: page.pageId,
        pageNo: page.pageNo,
        identityHash,
        identityMask: row.matchedTeacher?.identityMask ?? '',
        teacherName: row.matchedTeacher?.name ?? row.structured?.name ?? '',
        rowBox: layout?.rowBoxes[row.rowId] ?? null,
        changeSummary: row.structured?.changeSummary ?? '',
        fields: row.structured?.fields ?? {}
      })
    }

    if (readyItemsForPage.length === 0) continue

    const payloadPage: ArchivePublishPayloadPage = {
      pageId: page.pageId,
      pageNo: page.pageNo,
      sha256: page.sha256,
      turn: layout?.turn ?? 0,
      width: layout?.width ?? 0,
      height: layout?.height ?? 0,
      headerBox: layout?.headerBox ?? [0, 0, 0, 0],
      footerStampBoxes: layout?.footerStampBoxes ?? []
    }

    if (options?.includeCompressedImages) {
      try {
        const original = readArchiveOriginal(
          originalsRoot,
          unit.unitId,
          page.sha256,
          page.byteLength,
          options.forbiddenRoots
        )
        const compressed = compressOriginalUnderLimit(original.bytes)
        if (compressed) {
          payloadPage.compressedImageBase64 = compressed.buffer.toString('base64')
          payloadPage.compressedImageMime = compressed.mime
          payloadPage.compressedByteLength = compressed.buffer.length
        }
      } catch {
        // 缺少原件时仍输出结构化与坐标载荷，供离线核验定位
      }
    }

    pages.push(payloadPage)
    items.push(...readyItemsForPage)
  }

  return {
    schemaVersion: '1.0',
    unitKey: unit.unitKey,
    schoolUid: unit.schoolUid,
    batchId,
    status: publishState.status,
    generatedAt: new Date().toISOString(),
    generatedBy: actor,
    pages,
    items
  }
}

/** 导出本地核验发布包 (.json) 到「数据输出」根目录（严格平铺、自动防覆盖）。 */
export function exportArchivePublishVerificationPackage(
  db: Database,
  originalsRoot: string,
  unit: ArchiveUnitInfo,
  batchId: string,
  actor: string,
  options?: {
    includeCompressedImages?: boolean
    forbiddenRoots?: readonly string[]
    outputPathOverride?: string
  }
): ArchiveExportPublishPackageResult {
  const payload = buildArchiveBatchPublishPayload(db, originalsRoot, unit, batchId, actor, {
    includeCompressedImages: options?.includeCompressedImages ?? true,
    forbiddenRoots: options?.forbiddenRoots
  })
  const safeBatch = batchId.replace(/[\\/:*?"<>|]/g, '_')
  const filePath =
    options?.outputPathOverride ?? getUniqueDataOutputPath(`工资档案发布核验包_${safeBatch}.json`)
  writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8')
  const maxImageBytes = payload.pages.reduce(
    (max, p) => Math.max(max, Number(p.compressedByteLength ?? 0)),
    0
  )
  return {
    filePath,
    batchId,
    pageCount: payload.pages.length,
    itemCount: payload.items.length,
    maxImageBytes
  }
}
