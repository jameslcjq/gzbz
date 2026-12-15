<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { PermissionId } from '@shared/permissions'
import type {
  ArchiveAuditSummary,
  ArchiveBatchImportResult,
  ArchiveBatchIssueItem,
  ArchiveBatchIssueKind,
  ArchiveBatchOcrResult,
  ArchiveBatchPublishState,
  ArchiveBatchSummary,
  ArchiveDropImportItem,
  ArchiveImportWatcherStatus,
  ArchiveOcrEngineStatus,
  ArchiveOriginalPreview,
  ArchiveOverview,
  ArchivePageDetail,
  ArchivePageSummary,
  ArchivePageWhitelistMaskLayout,
  ArchivePersonHistoryMatchReport,
  ArchiveRowDetail,
  ArchiveRowMatchStatus,
  ArchiveTeacherCandidate
} from '@shared/archiveTypes'

const props = defineProps<{
  active: boolean
  permissions: PermissionId[]
}>()

const emit = defineEmits<{
  (e: 'disable-entry'): void
}>()

const hasPerm = (perm: PermissionId): boolean =>
  props.permissions.includes('system.admin') || props.permissions.includes(perm)

const canCollect = computed(() => hasPerm('archive.collect'))
const canViewOriginal = computed(() => hasPerm('archive.view_original'))
const canReview = computed(() => hasPerm('archive.review'))
const canExport = computed(() => hasPerm('archive.export'))

const activeTab = ref<'workspace' | 'issues' | 'backup'>('workspace')
const issueFilter = ref<'all' | 'duplicate_name' | 'suspected_void' | 'unmatched' | 'other'>('all')
const batchDirtySincePublish = ref(false)
const issueActionBusy = ref(false)
const previewMode = ref<'mask' | 'original'>('mask')
const loading = ref(false)
const overview = ref<ArchiveOverview | null>(null)
const watcherStatus = ref<ArchiveImportWatcherStatus | null>(null)
const watcherBusy = ref(false)
const ocrStatus = ref<ArchiveOcrEngineStatus | null>(null)

const batches = ref<ArchiveBatchSummary[]>([])
const selectedBatchId = ref('')
const batchPublishState = ref<ArchiveBatchPublishState | null>(null)
const pages = ref<ArchivePageSummary[]>([])
const selectedPageId = ref('')
const pageDetail = ref<ArchivePageDetail | null>(null)
const maskLayout = ref<ArchivePageWhitelistMaskLayout | null>(null)
const teachers = ref<ArchiveTeacherCandidate[]>([])

const importBatchId = ref(`${new Date().toISOString().slice(0, 10)} 自动采集`)
const isDraggingFiles = ref(false)
const lastImportResult = ref<ArchiveBatchImportResult | null>(null)
const batchOcrRunning = ref(false)
const lastBatchOcrResult = ref<ArchiveBatchOcrResult | null>(null)
const batchMatching = ref(false)
const batchMatchProgress = ref('')
const ocrRunning = ref(false)
const publishBusy = ref(false)

const originalPreview = ref<ArchiveOriginalPreview | null>(null)
const orientedOriginalUrl = ref('')
const originalLoading = ref(false)
const originalZoomOpen = ref(false)
const activeRowId = ref('')
const maskCanvasRef = ref<HTMLCanvasElement | null>(null)
const maskPreviewError = ref('')

// 改错字重配弹窗
const fixDialogVisible = ref(false)
const fixTargetRow = ref<ArchiveRowDetail | null>(null)
const fixCells = ref<string[]>([])
const fixSaving = ref(false)

// 手工选人弹窗（查无此人 / 重名更换）
const assignDialogVisible = ref(false)
const assignTargetRow = ref<ArchiveRowDetail | null>(null)
const assignKeyword = ref('')
const assignSaving = ref(false)

// 只读历史工资极简联查弹窗
const historyDialogVisible = ref(false)
const historyMatchLoading = ref(false)
const historyMatchReport = ref<ArchivePersonHistoryMatchReport | null>(null)

// Tab 2: 原件与离线备份
const auditSummary = ref<ArchiveAuditSummary | null>(null)
const backupBusy = ref(false)

let pollTimer: number | null = null

const latestRunId = computed(() => {
  const runs = pageDetail.value?.runs ?? []
  return runs.length ? runs[runs.length - 1].runId : ''
})

const currentRunRows = computed<ArchiveRowDetail[]>(() => {
  const rows = pageDetail.value?.rows ?? []
  if (!latestRunId.value) return rows
  return rows.filter((r) => r.runId === latestRunId.value)
})

const unmatchedRowsOnPage = computed(() =>
  currentRunRows.value.filter((r) => r.matchStatus === 'unmatched')
)

const batchIssues = computed<ArchiveBatchIssueItem[]>(() => batchPublishState.value?.issues ?? [])
const batchCriticalIssueCount = computed(
  () =>
    (batchPublishState.value?.duplicateRowCount ?? 0) +
    (batchPublishState.value?.suspectedVoidCount ?? 0) +
    (batchPublishState.value?.unknownLayoutRowCount ?? 0) +
    (batchPublishState.value?.unprocessedPageCount ?? 0)
)
const batchOtherIssueCount = computed(
  () => (batchPublishState.value?.unknownLayoutRowCount ?? 0) + (batchPublishState.value?.unprocessedPageCount ?? 0)
)
const filteredBatchIssues = computed<ArchiveBatchIssueItem[]>(() => {
  const list = batchIssues.value
  if (issueFilter.value === 'all') return list
  if (issueFilter.value === 'other') {
    return list.filter((item) => item.kind === 'unknown_layout' || item.kind === 'unprocessed_page')
  }
  return list.filter((item) => item.kind === issueFilter.value)
})

function issueKindBadge(kind: ArchiveBatchIssueKind): { label: string; type: 'danger' | 'warning' | 'info' } {
  switch (kind) {
    case 'duplicate_name':
      return { label: '重名待选', type: 'danger' }
    case 'suspected_void':
      return { label: '疑似划掉', type: 'warning' }
    case 'unmatched':
      return { label: '查无此人(跳过)', type: 'info' }
    case 'unknown_layout':
      return { label: '未知版式', type: 'warning' }
    case 'unprocessed_page':
      return { label: '未识别页', type: 'warning' }
  }
}

function markEditedIfPublished(): void {
  if (batchPublishState.value?.status === 'published') {
    batchDirtySincePublish.value = true
  }
}

const activeRow = computed<ArchiveRowDetail | null>(() => {
  if (!activeRowId.value) return currentRunRows.value.find((r) => r.matchStatus === 'ready') ?? currentRunRows.value[0] ?? null
  return currentRunRows.value.find((r) => r.rowId === activeRowId.value) ?? null
})

const filteredTeachersForAssign = computed(() => {
  const kw = assignKeyword.value.trim().toLowerCase()
  const list = teachers.value
  if (!kw) return list.slice(0, 60)
  return list
    .filter(
      (t) =>
        t.name.toLowerCase().includes(kw) ||
        t.personnelNo.toLowerCase().includes(kw) ||
        t.identityLast4.toLowerCase().includes(kw) ||
        t.department.toLowerCase().includes(kw)
    )
    .slice(0, 60)
})

const publishStatusMeta = computed(() => {
  const st = batchPublishState.value?.status ?? 'draft'
  if (st === 'published') return { label: '已确认发布', type: 'success' as const }
  if (st === 'recalled') return { label: '已撤回发布', type: 'warning' as const }
  return { label: '待确认（草稿）', type: 'info' as const }
})

function matchStatusBadge(status?: ArchiveRowMatchStatus): { label: string; type: 'success' | 'danger' | 'warning' | 'info' } {
  switch (status) {
    case 'ready':
      return { label: '自动就绪', type: 'success' }
    case 'duplicate_name':
      return { label: '重名待选', type: 'danger' }
    case 'suspected_void':
      return { label: '疑似划掉', type: 'warning' }
    case 'unmatched':
      return { label: '查无此人(跳过)', type: 'info' }
    case 'voided':
      return { label: '已标作废', type: 'info' }
    case 'local_only':
      return { label: '已跳过(留档)', type: 'info' }
    default:
      return { label: '非主行/合计', type: 'info' }
  }
}

function rowBoxColor(row: ArchiveRowDetail): { fill: string; stroke: string } {
  if (row.rowId === activeRowId.value) {
    return { fill: 'rgba(37, 99, 235, 0.22)', stroke: '#2563eb' }
  }
  switch (row.matchStatus) {
    case 'ready':
      return { fill: 'rgba(22, 163, 74, 0.14)', stroke: '#16a34a' }
    case 'duplicate_name':
      return { fill: 'rgba(220, 38, 38, 0.22)', stroke: '#dc2626' }
    case 'suspected_void':
      return { fill: 'rgba(217, 119, 6, 0.20)', stroke: '#d97706' }
    case 'unmatched':
      return { fill: 'rgba(107, 114, 128, 0.16)', stroke: '#6b7280' }
    default:
      return { fill: 'rgba(107, 114, 128, 0.14)', stroke: '#6b7280' }
  }
}

const formatCents = (cents: number | null): string => (cents === null ? '-' : (cents / 100).toFixed(2))

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('原图解码失败'))
    img.src = src
  })
}

async function buildOrientedImageDataUrl(dataUrl: string, turn: 0 | 1 | 2 | 3): Promise<string> {
  if (!turn) return dataUrl
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  const swap = turn === 1 || turn === 3
  canvas.width = swap ? img.naturalHeight : img.naturalWidth
  canvas.height = swap ? img.naturalWidth : img.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((turn * Math.PI) / 2)
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2)
  return canvas.toDataURL('image/jpeg', 0.92)
}

/** 渲染「教师手机视角白名单遮罩图」：只放行公共标题/红章/表头、底部盖章与当前选中老师本人行，其余同事与合计行全实色盖死并叠淡水印。 */
async function renderWhitelistMaskCanvas(): Promise<void> {
  maskPreviewError.value = ''
  const canvas = maskCanvasRef.value
  const srcUrl = orientedOriginalUrl.value
  const layout = maskLayout.value
  const row = activeRow.value
  if (!canvas || !srcUrl || !layout) return

  try {
    const img = await loadImage(srcUrl)
    const imgW = img.naturalWidth || layout.width
    const imgH = img.naturalHeight || layout.height
    if (imgW <= 0 || imgH <= 0) return

    const scaleX = imgW / layout.width
    const scaleY = imgH / layout.height
    canvas.width = imgW
    canvas.height = imgH
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // 1. 全画布实色遮罩底色（默认全部遮死）
    ctx.fillStyle = '#e5e7eb'
    ctx.fillRect(0, 0, imgW, imgH)

    const revealRect = (rect: [number, number, number, number]) => {
      const [x0, y0, x1, y1] = rect
      const sx = Math.max(0, Math.round(x0 * scaleX))
      const sy = Math.max(0, Math.round(y0 * scaleY))
      const sw = Math.max(0, Math.min(imgW - sx, Math.round((x1 - x0) * scaleX)))
      const sh = Math.max(0, Math.min(imgH - sy, Math.round((y1 - y0) * scaleY)))
      if (sw <= 0 || sh <= 0) return
      ctx.drawImage(img, sx, sy, sw, sh, sx, sy, sw, sh)
    }

    // 2. 白名单放行：公共标题 + 审批意见 + 红章 + 表头
    revealRect(layout.headerBox)

    // 3. 白名单放行：表格底部单位盖章/签字日期
    for (const footerRect of layout.footerStampBoxes) {
      revealRect(footerRect)
    }

    // 4. 白名单放行：当前选中老师本人行（同页含续行时一并放行同一位老师的所有已就绪行，上下内缩 2px 防蹭邻行）
    const rowsToReveal: ArchiveRowDetail[] = []
    if (row && row.matchStatus !== 'voided' && row.matchStatus !== 'local_only') {
      const targetPersonId = row.activeBinding?.personId
      const targetTeacherKey = row.matchedTeacher?.key
      if (targetPersonId || targetTeacherKey) {
        for (const candidate of currentRunRows.value) {
          if (candidate.matchStatus === 'voided' || candidate.matchStatus === 'local_only') continue
          const samePerson =
            (targetPersonId && candidate.activeBinding?.personId === targetPersonId) ||
            (targetTeacherKey && candidate.matchedTeacher?.key === targetTeacherKey)
          if (samePerson) rowsToReveal.push(candidate)
        }
      }
      if (rowsToReveal.length === 0) rowsToReveal.push(row)
    }
    for (const revealRow of rowsToReveal) {
      const box = layout.rowBoxes[revealRow.rowId]
      if (!box) continue
      revealRect(box)
      const [x0, y0, x1, y1] = box
      ctx.strokeStyle = '#16a34a'
      ctx.lineWidth = Math.max(2, Math.round(imgW / 600))
      ctx.strokeRect(
        Math.round(x0 * scaleX),
        Math.round(y0 * scaleY),
        Math.round((x1 - x0) * scaleX),
        Math.round((y1 - y0) * scaleY)
      )
    }

    // 5. 遮罩区域提示文字 + 斜向本人防泄密淡水印
    const teacherName = row?.matchedTeacher?.name || row?.structured?.name || '当前人员'
    const last4 = row?.matchedTeacher?.identityLast4 || '****'
    const watermarkText = `仅限本人核对 · ${teacherName}（${last4}）`

    ctx.save()
    ctx.fillStyle = 'rgba(30, 41, 59, 0.11)'
    const fontSize = Math.max(16, Math.round(imgW / 44))
    ctx.font = `600 ${fontSize}px "Microsoft YaHei", sans-serif`
    ctx.rotate(-Math.PI / 8)
    const stepX = Math.max(320, fontSize * 16)
    const stepY = Math.max(150, fontSize * 6)
    for (let y = -imgH; y < imgH * 2; y += stepY) {
      for (let x = -imgW; x < imgW * 2; x += stepX) {
        ctx.fillText(watermarkText, x, y)
      }
    }
    ctx.restore()
  } catch (error) {
    maskPreviewError.value = error instanceof Error ? error.message : String(error)
  }
}

async function refreshAll(): Promise<void> {
  loading.value = true
  try {
    const [ov, batchList, wStatus, engineStatus, teacherList] = await Promise.all([
      window.salaryApi.payrollArchive.getOverview(),
      window.salaryApi.payrollArchive.listBatches(),
      window.salaryApi.payrollArchive.getWatcherStatus(),
      window.salaryApi.payrollArchive.getOcrStatus(),
      window.salaryApi.payrollArchive.listTeachers()
    ])
    overview.value = ov
    batches.value = batchList
    watcherStatus.value = wStatus
    ocrStatus.value = engineStatus
    teachers.value = teacherList

    if (selectedBatchId.value && batchList.some((b) => b.batchId === selectedBatchId.value)) {
      await loadBatch(selectedBatchId.value)
    } else if (batchList.length > 0) {
      selectedBatchId.value = batchList[0].batchId
      await loadBatch(batchList[0].batchId)
    } else {
      selectedBatchId.value = ''
      batchPublishState.value = null
      pages.value = []
      selectedPageId.value = ''
      pageDetail.value = null
      maskLayout.value = null
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    loading.value = false
  }
}

async function refreshWatcherOnly(): Promise<void> {
  try {
    const prevCount = overview.value?.stats.pages ?? 0
    const [wStatus, ov] = await Promise.all([
      window.salaryApi.payrollArchive.getWatcherStatus(),
      window.salaryApi.payrollArchive.getOverview()
    ])
    watcherStatus.value = wStatus
    if (ov.stats.pages !== prevCount || ov.stats.rows !== (overview.value?.stats.rows ?? 0)) {
      await refreshAll()
    }
  } catch {
    // 后台轮询静默忽略
  }
}

async function loadBatch(batchId: string): Promise<void> {
  if (selectedBatchId.value !== batchId) {
    batchDirtySincePublish.value = false
  }
  selectedBatchId.value = batchId
  const [pageList, pubState] = await Promise.all([
    window.salaryApi.payrollArchive.listPages(batchId),
    window.salaryApi.payrollArchive.getBatchPublishState(batchId)
  ])
  pages.value = pageList
  batchPublishState.value = pubState

  if (selectedPageId.value && pageList.some((p) => p.pageId === selectedPageId.value)) {
    await loadPageDetail(selectedPageId.value)
  } else if (pageList.length > 0) {
    await loadPageDetail(pageList[0].pageId)
  } else {
    selectedPageId.value = ''
    pageDetail.value = null
    maskLayout.value = null
    originalPreview.value = null
    orientedOriginalUrl.value = ''
  }
}

async function loadPageDetail(pageId: string): Promise<void> {
  selectedPageId.value = pageId
  const [detail, layout] = await Promise.all([
    window.salaryApi.payrollArchive.getPageDetail(pageId),
    window.salaryApi.payrollArchive.getMaskLayout(pageId)
  ])
  pageDetail.value = detail
  maskLayout.value = layout

  const rows = currentRunRows.value
  if (!rows.some((r) => r.rowId === activeRowId.value)) {
    const preferred =
      rows.find((r) => r.matchStatus === 'duplicate_name') ??
      rows.find((r) => r.matchStatus === 'suspected_void') ??
      rows.find((r) => r.matchStatus === 'ready') ??
      rows[0]
    activeRowId.value = preferred?.rowId ?? ''
  }

  if (canViewOriginal.value && detail.page.fileId) {
    await loadOriginalImage(detail.page.fileId, detail.layoutMeta?.turn ?? 0)
  } else {
    originalPreview.value = null
    orientedOriginalUrl.value = ''
  }
  await nextTick()
  await renderWhitelistMaskCanvas()
}

async function loadOriginalImage(fileId: string, turn: 0 | 1 | 2 | 3): Promise<void> {
  originalLoading.value = true
  try {
    const preview = await window.salaryApi.payrollArchive.viewOriginal(fileId)
    originalPreview.value = preview
    orientedOriginalUrl.value = await buildOrientedImageDataUrl(preview.dataUrl, turn)
  } catch (error) {
    originalPreview.value = null
    orientedOriginalUrl.value = ''
    ElMessage.warning(error instanceof Error ? error.message : String(error))
  } finally {
    originalLoading.value = false
  }
}

async function toggleWatcher(enabled: boolean): Promise<void> {
  watcherBusy.value = true
  try {
    watcherStatus.value = await window.salaryApi.payrollArchive.setWatcherEnabled(enabled)
    ElMessage.success(enabled ? '已开启自动目录监听' : '已暂停自动目录监听')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    watcherBusy.value = false
  }
}

async function scanWatchFolder(): Promise<void> {
  watcherBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.scanWatchFolderNow()
    watcherStatus.value = res.status
    ElMessage.success(res.queuedCount > 0 ? `发现 ${res.queuedCount} 张原图，已进入自动识别匹配队列` : '待导入目录暂无新图片')
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    watcherBusy.value = false
  }
}

async function openWatchFolder(): Promise<void> {
  try {
    await window.salaryApi.payrollArchive.openWatchFolder()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function pickAndImportFiles(): Promise<void> {
  const batch = importBatchId.value.trim() || `${new Date().toISOString().slice(0, 10)} 自动采集`
  try {
    const res = await window.salaryApi.payrollArchive.pickAndImport(batch)
    if ('cancelled' in res) return
    lastImportResult.value = res
    selectedBatchId.value = res.batchId
    ElMessage.success(`已入库 ${res.importedCount} 页，自动去重 ${res.deduplicatedCount} 页`)
    await refreshAll()
    if (res.importedCount > 0 && ocrStatus.value?.available) {
      await runBatchOcr(true)
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`))
    reader.readAsDataURL(file)
  })
}

async function handleFileDrop(event: DragEvent): Promise<void> {
  isDraggingFiles.value = false
  if (!canCollect.value) return
  const fileList = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
    /\.(jpe?g|png)$/i.test(f.name)
  )
  if (fileList.length === 0) {
    ElMessage.warning('请拖入 JPEG 或 PNG 扫描图片')
    return
  }
  const batch = importBatchId.value.trim() || `${new Date().toISOString().slice(0, 10)} 自动采集`
  loading.value = true
  try {
    const items: ArchiveDropImportItem[] = []
    for (const file of fileList) {
      items.push({ fileName: file.name, base64: await readFileAsBase64(file) })
    }
    const res = await window.salaryApi.payrollArchive.dropImportImages({ batchId: batch, items })
    lastImportResult.value = res
    selectedBatchId.value = res.batchId
    ElMessage.success(
      `已入库 ${res.importedCount} 页（去重 ${res.deduplicatedCount} 页，失败 ${res.failedCount} 页），已自动排队识别与匹配`
    )
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    loading.value = false
  }
}

async function runPageOcrNow(): Promise<void> {
  if (!selectedPageId.value) return
  ocrRunning.value = true
  try {
    const res = await window.salaryApi.payrollArchive.runPageOcr(selectedPageId.value)
    ElMessage.success(`识别完成：${res.rowCount} 行（${res.template}），已自动完成本校人员匹配`)
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    ocrRunning.value = false
  }
}

async function runBatchOcr(onlyUnprocessed = true): Promise<void> {
  if (!selectedBatchId.value) return
  batchOcrRunning.value = true
  try {
    const res = await window.salaryApi.payrollArchive.runBatchOcr({
      batchId: selectedBatchId.value,
      onlyUnprocessed
    })
    lastBatchOcrResult.value = res
    ElMessage.success(
      `批量识别完成：成功 ${res.succeededCount} 页，跳过 ${res.skippedCount} 页，失败 ${res.failedCount} 页`
    )
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    batchOcrRunning.value = false
  }
}

async function cancelBatchOcr(): Promise<void> {
  if (!selectedBatchId.value) return
  await window.salaryApi.payrollArchive.cancelBatchOcr(selectedBatchId.value)
  ElMessage.info('已发出中止批量识别请求')
}

async function autoMatchCurrentPage(): Promise<void> {
  if (!selectedPageId.value) return
  try {
    const sum = await window.salaryApi.payrollArchive.autoMatchPage(selectedPageId.value)
    ElMessage.success(
      `匹配完成：就绪 ${sum.readyCount} 行，重名待选 ${sum.duplicateCount} 行，疑似划掉 ${sum.suspectedVoidCount} 行，未匹配 ${sum.unmatchedCount} 行`
    )
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function autoMatchEntireBatch(): Promise<void> {
  if (!selectedBatchId.value || batchMatching.value) return
  const targets = [...pages.value]
    .filter((p) => p.runCount > 0)
    .sort((a, b) => a.pageNo - b.pageNo)
  if (!targets.length) {
    ElMessage.warning('当前批次暂无已识别页面，请先执行批量识别')
    return
  }
  batchMatching.value = true
  batchMatchProgress.value = `0/${targets.length}`
  let totalReady = 0
  let totalDuplicate = 0
  let totalSuspected = 0
  let totalUnmatched = 0
  try {
    for (let i = 0; i < targets.length; i += 1) {
      batchMatchProgress.value = `${i + 1}/${targets.length}`
      const sum = await window.salaryApi.payrollArchive.autoMatchPage(targets[i].pageId)
      totalReady += sum.readyCount
      totalDuplicate += sum.duplicateCount
      totalSuspected += sum.suspectedVoidCount
      totalUnmatched += sum.unmatchedCount
    }
    ElMessage.success(
      `整批 ${targets.length} 页按页序重配完成：就绪 ${totalReady} 行，重名待选 ${totalDuplicate} 行，疑似划掉 ${totalSuspected} 行，查无此人(跳过) ${totalUnmatched} 行`
    )
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    batchMatching.value = false
    batchMatchProgress.value = ''
  }
}

async function quickAssignTeacher(row: ArchiveRowDetail, teacherKey: string): Promise<void> {
  if (!selectedPageId.value || !teacherKey) return
  try {
    pageDetail.value = await window.salaryApi.payrollArchive.assignRowTeacher({
      pageId: selectedPageId.value,
      rowId: row.rowId,
      runId: row.runId,
      teacherKey
    })
    batchPublishState.value = await window.salaryApi.payrollArchive.getBatchPublishState(selectedBatchId.value)
    activeRowId.value = row.rowId
    markEditedIfPublished()
    ElMessage.success('已确认对应教师，该行已就绪')
    await nextTick()
    await renderWhitelistMaskCanvas()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function openAssignDialog(row: ArchiveRowDetail): void {
  assignTargetRow.value = row
  assignKeyword.value = row.structured?.name || ''
  assignDialogVisible.value = true
}

async function confirmAssignFromDialog(teacher: ArchiveTeacherCandidate): Promise<void> {
  if (!assignTargetRow.value) return
  assignSaving.value = true
  try {
    await quickAssignTeacher(assignTargetRow.value, teacher.key)
    assignDialogVisible.value = false
  } finally {
    assignSaving.value = false
  }
}

function openFixDialog(row: ArchiveRowDetail): void {
  fixTargetRow.value = row
  fixCells.value = [...(row.latestRevision?.reviewedCells ?? row.rawCells)]
  fixDialogVisible.value = true
}

async function saveFixAndRematch(): Promise<void> {
  if (!fixTargetRow.value || !selectedPageId.value) return
  fixSaving.value = true
  try {
    pageDetail.value = await window.salaryApi.payrollArchive.fixRowAndRematch({
      pageId: selectedPageId.value,
      rowId: fixTargetRow.value.rowId,
      runId: fixTargetRow.value.runId,
      reviewedCells: fixCells.value.map((cell) => String(cell ?? ''))
    })
    batchPublishState.value = await window.salaryApi.payrollArchive.getBatchPublishState(selectedBatchId.value)
    fixDialogVisible.value = false
    markEditedIfPublished()
    ElMessage.success('已保存修正内容并重新自动匹配')
    await nextTick()
    await renderWhitelistMaskCanvas()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    fixSaving.value = false
  }
}

async function markVoided(row: ArchiveRowDetail): Promise<void> {
  if (!selectedPageId.value) return
  try {
    await window.salaryApi.payrollArchive.markRowVoided({
      pageId: selectedPageId.value,
      rowId: row.rowId,
      runId: row.runId,
      reason: '纸面划掉/作废'
    })
    ElMessage.success('已标记作废，不会向教师公开')
    markEditedIfPublished()
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function dismissSuspectedVoid(row: ArchiveRowDetail): Promise<void> {
  if (!selectedPageId.value) return
  try {
    pageDetail.value = await window.salaryApi.payrollArchive.dismissSuspectedVoid({
      pageId: selectedPageId.value,
      rowId: row.rowId
    })
    batchPublishState.value = await window.salaryApi.payrollArchive.getBatchPublishState(selectedBatchId.value)
    markEditedIfPublished()
    ElMessage.success('已确认保留有效并重新匹配')
    await nextTick()
    await renderWhitelistMaskCanvas()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function toggleLocalOnly(row: ArchiveRowDetail, localOnly: boolean): Promise<void> {
  if (!selectedPageId.value) return
  try {
    pageDetail.value = await window.salaryApi.payrollArchive.setRowLocalOnly({
      pageId: selectedPageId.value,
      rowId: row.rowId,
      localOnly
    })
    batchPublishState.value = await window.salaryApi.payrollArchive.getBatchPublishState(selectedBatchId.value)
    markEditedIfPublished()
    ElMessage.success(localOnly ? '已跳过该行（仅本地留档，不对教师公开）' : '已恢复公开匹配')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function skipAllUnmatchedOnPage(): Promise<void> {
  if (!selectedPageId.value || unmatchedRowsOnPage.value.length === 0) return
  const targets = [...unmatchedRowsOnPage.value]
  try {
    for (const row of targets) {
      pageDetail.value = await window.salaryApi.payrollArchive.setRowLocalOnly({
        pageId: selectedPageId.value,
        rowId: row.rowId,
        localOnly: true
      })
    }
    batchPublishState.value = await window.salaryApi.payrollArchive.getBatchPublishState(selectedBatchId.value)
    ElMessage.success(`已一键跳过本页 ${targets.length} 条查无此人记录（仅本地留档）`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function openHistoryLookup(row: ArchiveRowDetail): Promise<void> {
  if (!row.activeBinding?.personId) return
  historyDialogVisible.value = true
  historyMatchLoading.value = true
  historyMatchReport.value = null
  try {
    historyMatchReport.value = await window.salaryApi.payrollArchive.getPersonHistoryMatch(
      row.activeBinding.personId
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    historyMatchLoading.value = false
  }
}

async function confirmPublishBatch(): Promise<void> {
  if (!selectedBatchId.value || !batchPublishState.value) return
  const st = batchPublishState.value
  const isUpdate = st.status === 'published'
  const skippedNotes: string[] = []
  if (st.duplicateRowCount > 0) skippedNotes.push(`重名待选 ${st.duplicateRowCount} 条`)
  if (st.suspectedVoidCount > 0) skippedNotes.push(`疑似划掉 ${st.suspectedVoidCount} 条`)
  if (st.unmatchedRowCount > 0) skippedNotes.push(`查无此人 ${st.unmatchedRowCount} 条`)
  if (st.unknownLayoutRowCount > 0) skippedNotes.push(`未知版式 ${st.unknownLayoutRowCount} 条`)
  if (st.unprocessedPageCount > 0) skippedNotes.push(`未识别页 ${st.unprocessedPageCount} 页`)
  if (st.voidedRowCount > 0) skippedNotes.push(`已作废 ${st.voidedRowCount} 条`)
  if (st.localOnlyRowCount > 0) skippedNotes.push(`仅留档 ${st.localOnlyRowCount} 条`)

  const summaryMsg = isUpdate
    ? `确认更新发布批次「${selectedBatchId.value}」？本次将按最新核对结果更新 ${st.readyRowCount} 条就绪教师记录。`
    : `确认发布批次「${selectedBatchId.value}」？本次将发布 ${st.readyRowCount} 条已匹配就绪的教师记录。`
  const detailMsg = skippedNotes.length
    ? `\n\n以下未确认/跳过项将暂不公开（严防错发，可随时在「2. 批次问题汇总」修正后点「更新发布」）：${skippedNotes.join('、')}。`
    : '\n\n当前批次无未处理异常。'

  try {
    await ElMessageBox.confirm(summaryMsg + detailMsg, isUpdate ? '更新发布批次' : '确认发布批次', {
      type: skippedNotes.length ? 'warning' : 'info',
      confirmButtonText: isUpdate ? '更新发布' : '确认发布',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  publishBusy.value = true
  try {
    batchPublishState.value = await window.salaryApi.payrollArchive.publishBatch(selectedBatchId.value)
    batchDirtySincePublish.value = false
    ElMessage.success(
      isUpdate
        ? `批次已更新发布（当前就绪 ${batchPublishState.value.readyRowCount} 条）`
        : `批次已确认发布（就绪 ${batchPublishState.value.readyRowCount} 条，未确认项已自动暂不公开）`
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    publishBusy.value = false
  }
}

async function locateIssueInWorkspace(issue: ArchiveBatchIssueItem): Promise<void> {
  activeTab.value = 'workspace'
  if (issue.rowId) activeRowId.value = issue.rowId
  previewMode.value = 'original'
  await loadPageDetail(issue.pageId)
  if (issue.rowId) {
    activeRowId.value = issue.rowId
  }
}

async function quickAssignIssueTeacher(issue: ArchiveBatchIssueItem, teacherKey: string): Promise<void> {
  if (!issue.rowId || !issue.runId || !teacherKey) return
  issueActionBusy.value = true
  try {
    await window.salaryApi.payrollArchive.assignRowTeacher({
      pageId: issue.pageId,
      rowId: issue.rowId,
      runId: issue.runId,
      teacherKey
    })
    markEditedIfPublished()
    ElMessage.success('已确认对应教师，修改后请点「更新发布」同步结果')
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    issueActionBusy.value = false
  }
}

async function markIssueVoided(issue: ArchiveBatchIssueItem): Promise<void> {
  if (!issue.rowId || !issue.runId) return
  issueActionBusy.value = true
  try {
    await window.salaryApi.payrollArchive.markRowVoided({
      pageId: issue.pageId,
      rowId: issue.rowId,
      runId: issue.runId,
      reason: '纸面划掉/作废'
    })
    markEditedIfPublished()
    ElMessage.success('已标记作废')
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    issueActionBusy.value = false
  }
}

async function dismissIssueSuspectedVoid(issue: ArchiveBatchIssueItem): Promise<void> {
  if (!issue.rowId) return
  issueActionBusy.value = true
  try {
    await window.salaryApi.payrollArchive.dismissSuspectedVoid({
      pageId: issue.pageId,
      rowId: issue.rowId
    })
    markEditedIfPublished()
    ElMessage.success('已确认保留有效并自动重新匹配')
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    issueActionBusy.value = false
  }
}

async function skipIssueUnmatched(issue: ArchiveBatchIssueItem): Promise<void> {
  if (!issue.rowId) return
  issueActionBusy.value = true
  try {
    await window.salaryApi.payrollArchive.setRowLocalOnly({
      pageId: issue.pageId,
      rowId: issue.rowId,
      localOnly: true
    })
    markEditedIfPublished()
    ElMessage.success('已跳过该行（仅本地留档）')
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    issueActionBusy.value = false
  }
}

async function skipAllUnmatchedInBatch(): Promise<void> {
  const targets = batchIssues.value.filter((item) => item.kind === 'unmatched' && item.rowId)
  if (!targets.length) return
  issueActionBusy.value = true
  try {
    for (const item of targets) {
      await window.salaryApi.payrollArchive.setRowLocalOnly({
        pageId: item.pageId,
        rowId: item.rowId!,
        localOnly: true
      })
    }
    markEditedIfPublished()
    ElMessage.success(`已一键跳过本批次全部 ${targets.length} 条查无此人记录`)
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    issueActionBusy.value = false
  }
}

async function runOcrForIssuePage(issue: ArchiveBatchIssueItem): Promise<void> {
  issueActionBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.runPageOcr(issue.pageId)
    markEditedIfPublished()
    ElMessage.success(`第 ${issue.pageNo} 页识别完成：${res.rowCount} 行`)
    await loadBatch(selectedBatchId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    issueActionBusy.value = false
  }
}

async function recallCurrentBatch(): Promise<void> {
  if (!selectedBatchId.value) return
  try {
    await ElMessageBox.confirm(
      `确认撤回批次「${selectedBatchId.value}」的发布状态？撤回后可继续调整匹配或作废行。`,
      '撤回发布',
      { type: 'warning', confirmButtonText: '确认撤回', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  publishBusy.value = true
  try {
    batchPublishState.value = await window.salaryApi.payrollArchive.recallBatch(selectedBatchId.value)
    ElMessage.success('已撤回本批次发布状态')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    publishBusy.value = false
  }
}

async function exportPublishPackage(): Promise<void> {
  if (!selectedBatchId.value) return
  publishBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.exportPublishPackage(selectedBatchId.value)
    ElMessage.success(
      `已导出核验包：${res.pageCount} 页 / ${res.itemCount} 条（单页最大 ${Math.round(res.maxImageBytes / 1024)} KB）→ ${res.filePath}`
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    publishBusy.value = false
  }
}

async function runAuditOriginals(): Promise<void> {
  backupBusy.value = true
  try {
    auditSummary.value = await window.salaryApi.payrollArchive.auditOriginals()
    ElMessage.success(auditSummary.value.healthy ? '原件校验全部通过' : '发现原件缺失或损坏，请查看明细')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    backupBusy.value = false
  }
}

async function exportOfflineBackup(): Promise<void> {
  backupBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.exportOfflineBackup()
    if (res.cancelled) return
    ElMessage.success(`已导出离线备份包（${res.originalCount ?? 0} 份原件）：${res.outputFilePath}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    backupBusy.value = false
  }
}

async function restoreOfflineBackup(mode: 'fresh-directory' | 'replace-archive-only'): Promise<void> {
  try {
    await ElMessageBox.confirm(
      mode === 'fresh-directory'
        ? '仅在目标目录为空时执行换机恢复，不覆盖现有工资表。是否继续？'
        : '将用离线包覆盖当前档案索引与原件（工资表保持不动），是否继续？',
      '恢复离线工资档案包',
      { type: 'warning' }
    )
  } catch {
    return
  }
  backupBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.restoreOfflineBackup(mode)
    if (res.cancelled) return
    ElMessage.success(`已恢复 ${res.restoredOriginals ?? 0} 份原件（去重 ${res.deduplicatedOriginals ?? 0} 份）`)
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    backupBusy.value = false
  }
}

function selectRow(row: ArchiveRowDetail): void {
  activeRowId.value = row.rowId
}

function tableRowClassName({ row }: { row: ArchiveRowDetail }): string {
  return row.rowId === activeRowId.value ? 'is-selected-row' : ''
}

function onWatcherSwitchChange(val: string | number | boolean): void {
  void toggleWatcher(Boolean(val))
}

watch([activeRowId, previewMode, orientedOriginalUrl, maskLayout], async () => {
  if (previewMode.value === 'mask') {
    await nextTick()
    await renderWhitelistMaskCanvas()
  }
})

watch(
  () => props.active,
  (isActive) => {
    if (isActive) {
      void refreshAll()
      if (!pollTimer) {
        pollTimer = window.setInterval(() => {
          if (props.active && activeTab.value === 'workspace') {
            void refreshWatcherOnly()
          }
        }, 4000)
      }
    } else if (pollTimer) {
      window.clearInterval(pollTimer)
      pollTimer = null
    }
  },
  { immediate: true }
)

onMounted(() => {
  if (props.active) void refreshAll()
})

onBeforeUnmount(() => {
  if (pollTimer) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
})
</script>

<template>
  <div class="archive-page">
    <header class="archive-header">
      <div class="archive-title-block">
        <h2>工资档案（自动采集与发布）</h2>
        <span class="archive-subtitle">
          免手工建档 · 丢图自动旋正识别 · 自动匹配本校教师（重名强提醒） · 白名单遮罩预览后确认发布
        </span>
      </div>
      <div class="archive-header-actions">
        <el-tag v-if="ocrStatus" :type="ocrStatus.available ? 'success' : 'warning'" size="small">
          离线 OCR：{{ ocrStatus.available ? '已就绪' : '未就绪' }}
        </el-tag>
        <el-button size="small" :loading="loading" @click="refreshAll">刷新</el-button>
        <el-button size="small" text @click="emit('disable-entry')">隐藏入口</el-button>
      </div>
    </header>

    <el-tabs v-model="activeTab" class="archive-tabs">
      <!-- Tab 1: 唯一日常工作台 -->
      <el-tab-pane label="1. 自动采集与发布" name="workspace">
        <!-- 固定监听目录状态栏 + 拖放区 -->
        <section
          class="watcher-bar"
          :class="{ 'is-dragging': isDraggingFiles }"
          @dragover.prevent="isDraggingFiles = true"
          @dragleave.prevent="isDraggingFiles = false"
          @drop.prevent="handleFileDrop"
        >
          <div class="watcher-row">
            <div class="watcher-info">
              <el-tag :type="watcherStatus?.running ? 'success' : 'info'" size="small">
                {{ watcherStatus?.running ? '自动监听运行中' : '自动监听已暂停' }}
              </el-tag>
              <span class="watcher-path" :title="watcherStatus?.folderPath">
                监听目录：<code>{{ watcherStatus?.folderPath || '初始化中…' }}</code>
              </span>
              <span v-if="watcherStatus && watcherStatus.processingCount > 0" class="watcher-busy">
                正在处理 {{ watcherStatus.processingCount }} 项（队列 {{ watcherStatus.queueLength }}）…
              </span>
            </div>
            <div class="watcher-actions">
              <el-switch
                v-if="canCollect && watcherStatus"
                :model-value="watcherStatus.enabled"
                :loading="watcherBusy"
                active-text="监听开"
                inactive-text="监听关"
                size="small"
                @change="onWatcherSwitchChange"
              />
              <el-button v-if="canCollect" size="small" :loading="watcherBusy" @click="scanWatchFolder">
                立即扫描
              </el-button>
              <el-button v-if="canCollect" size="small" @click="openWatchFolder">打开目录</el-button>
              <el-input
                v-if="canCollect"
                v-model="importBatchId"
                size="small"
                style="width: 170px"
                placeholder="手动/拖入批次名"
              />
              <el-button v-if="canCollect" size="small" type="primary" @click="pickAndImportFiles">
                选择/拖入图片
              </el-button>
            </div>
          </div>
          <div class="watcher-hint">
            把扫描件或手机拍照原图（JPG/PNG，≤ 12 MiB）丢进监听目录或直接拖到此处 → 自动 SHA-256 去重归档、旋正 OCR、检测划掉并匹配本校工资库。
          </div>
        </section>

        <!-- 顶部识别问题柔和提醒条（不阻断发布，可直达「2. 批次问题汇总」） -->
        <div class="alert-strip" v-if="batchPublishState && batchIssues.length > 0">
          <div class="issue-summary-banner" :class="{ 'has-critical': batchCriticalIssueCount > 0 }">
            <span>
              本批次识别提醒：
              <strong v-if="batchPublishState.duplicateRowCount">重名待选 {{ batchPublishState.duplicateRowCount }} 行</strong>
              <strong v-if="batchPublishState.suspectedVoidCount"> · 疑似划掉 {{ batchPublishState.suspectedVoidCount }} 行</strong>
              <span v-if="batchPublishState.unmatchedRowCount"> · 查无此人(自动跳过) {{ batchPublishState.unmatchedRowCount }} 行</span>
              <span v-if="batchOtherIssueCount"> · 未识别/未知版式 {{ batchOtherIssueCount }} 项</span>
              （均不拦停发布，未确认行暂不公开，可随时修改后点「更新发布」）
            </span>
            <el-button size="small" type="primary" plain @click="activeTab = 'issues'">
              查看批次问题汇总（{{ batchIssues.length }}）
            </el-button>
          </div>
        </div>

        <!-- 批次发布控制栏 -->
        <section v-if="selectedBatchId && batchPublishState" class="publish-bar">
          <div class="publish-summary">
            <strong>当前批次：{{ selectedBatchId }}</strong>
            <el-tag :type="publishStatusMeta.type" size="small">{{ publishStatusMeta.label }}</el-tag>
            <el-tag v-if="batchDirtySincePublish" type="warning" size="small">内容已改 · 待更新发布</el-tag>
            <span class="stat-pill ok">就绪 {{ batchPublishState.readyRowCount }}</span>
            <span
              v-if="batchPublishState.duplicateRowCount"
              class="stat-pill danger clickable"
              @click="issueFilter = 'duplicate_name'; activeTab = 'issues'"
            >
              重名 {{ batchPublishState.duplicateRowCount }}
            </span>
            <span
              v-if="batchPublishState.suspectedVoidCount"
              class="stat-pill warn clickable"
              @click="issueFilter = 'suspected_void'; activeTab = 'issues'"
            >
              疑似划掉 {{ batchPublishState.suspectedVoidCount }}
            </span>
            <span
              v-if="batchPublishState.unmatchedRowCount"
              class="stat-pill muted clickable"
              @click="issueFilter = 'unmatched'; activeTab = 'issues'"
            >
              查无此人(跳过) {{ batchPublishState.unmatchedRowCount }}
            </span>
            <span class="stat-pill muted">
              作废 {{ batchPublishState.voidedRowCount }} · 仅留档 {{ batchPublishState.localOnlyRowCount }}
            </span>
          </div>
          <div class="publish-actions">
            <el-button
              v-if="canCollect && !batchOcrRunning"
              size="small"
              :disabled="!ocrStatus?.available"
              @click="runBatchOcr(true)"
            >
              批量识别未处理页
            </el-button>
            <el-button v-if="batchOcrRunning" size="small" type="danger" @click="cancelBatchOcr">
              中止批量识别
            </el-button>
            <el-button
              v-if="canReview && pages.some((p) => p.runCount > 0)"
              size="small"
              :loading="batchMatching"
              :disabled="batchOcrRunning"
              @click="autoMatchEntireBatch"
            >
              {{ batchMatching ? `批量匹配中 (${batchMatchProgress})` : '批量重新自动匹配' }}
            </el-button>
            <el-button
              v-if="canReview && batchPublishState.status !== 'published'"
              size="small"
              type="success"
              :loading="publishBusy"
              @click="confirmPublishBatch"
            >
              确认发布
            </el-button>
            <el-button
              v-if="canReview && batchPublishState.status === 'published'"
              size="small"
              type="primary"
              :loading="publishBusy"
              @click="confirmPublishBatch"
            >
              更新发布{{ batchDirtySincePublish ? ' *' : '' }}
            </el-button>
            <el-button
              v-if="canReview && batchPublishState.status === 'published'"
              size="small"
              type="warning"
              plain
              :loading="publishBusy"
              @click="recallCurrentBatch"
            >
              撤回发布
            </el-button>
            <el-button
              v-if="canExport"
              size="small"
              :loading="publishBusy"
              :disabled="batchPublishState.readyRowCount === 0"
              @click="exportPublishPackage"
            >
              导出核验包 (.json)
            </el-button>
          </div>
        </section>

        <!-- 主体三栏：左侧批次/页 + 中间识别行清单 + 右侧遮罩/原图预览 -->
        <div class="workspace-grid">
          <aside class="sidebar-pane">
            <div class="pane-title">批次（{{ batches.length }}）</div>
            <div class="batch-list">
              <div
                v-for="b in batches"
                :key="b.batchId"
                class="list-item"
                :class="{ active: b.batchId === selectedBatchId }"
                @click="loadBatch(b.batchId)"
              >
                <div class="item-main">{{ b.batchId }}</div>
                <div class="item-sub">{{ b.pageCount }} 页 · 已配 {{ b.boundRowCount }}/{{ b.rowCount }}</div>
              </div>
              <div v-if="batches.length === 0" class="empty-hint">暂无批次，请放图进监听目录或拖入图片</div>
            </div>

            <div class="pane-title" style="margin-top: 12px">页序（{{ pages.length }}）</div>
            <div class="page-list">
              <div
                v-for="p in pages"
                :key="p.pageId"
                class="list-item"
                :class="{ active: p.pageId === selectedPageId }"
                @click="loadPageDetail(p.pageId)"
              >
                <div class="item-main">第 {{ p.pageNo }} 页</div>
                <div class="item-sub">
                  {{ p.runCount > 0 ? `已配 ${p.boundRowCount}/${p.rowCount}` : '待识别' }}
                </div>
              </div>
            </div>
          </aside>

          <!-- 中间行处理与重名消歧表 -->
          <section class="rows-pane">
            <div class="pane-toolbar">
              <span>
                识别与自动匹配明细（{{ currentRunRows.length }} 行）
              </span>
              <div class="toolbar-btns">
                <el-button
                  v-if="canCollect && selectedPageId"
                  size="small"
                  :loading="ocrRunning"
                  :disabled="!ocrStatus?.available"
                  @click="runPageOcrNow"
                >
                  识别本页
                </el-button>
                <el-button
                  v-if="canReview && selectedPageId && currentRunRows.length > 0"
                  size="small"
                  @click="autoMatchCurrentPage"
                >
                  重新自动匹配
                </el-button>
                <el-button
                  v-if="canReview && unmatchedRowsOnPage.length > 0"
                  size="small"
                  @click="skipAllUnmatchedOnPage"
                >
                  一键跳过本页查无此人（{{ unmatchedRowsOnPage.length }}）
                </el-button>
              </div>
            </div>

            <el-table
              :data="currentRunRows"
              size="small"
              border
              height="520"
              highlight-current-row
              :row-class-name="tableRowClassName"
              @row-click="selectRow"
            >
              <el-table-column label="#" width="44" align="center">
                <template #default="{ row }">{{ row.rowIndex + 1 }}</template>
              </el-table-column>
              <el-table-column label="姓名" width="90">
                <template #default="{ row }">
                  <strong>{{ row.matchedTeacher?.name || row.structured?.name || '-' }}</strong>
                  <div v-if="row.matchedTeacher?.identityLast4" class="cell-sub">
                    尾号 {{ row.matchedTeacher.identityLast4 }}
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="状态" width="96" align="center">
                <template #default="{ row }">
                  <el-tag :type="matchStatusBadge(row.matchStatus).type" size="small">
                    {{ matchStatusBadge(row.matchStatus).label }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="变动明细 / 处理说明" min-width="210">
                <template #default="{ row }">
                  <div class="cell-summary">{{ row.structured?.changeSummary || row.rawCells.filter(Boolean).slice(0, 4).join(' / ') }}</div>
                  <div class="cell-note" :class="{ 'is-danger': row.matchStatus === 'duplicate_name' }">
                    {{ row.matchNote }}
                  </div>
                  <!-- 重名一键点选候选列表 -->
                  <div
                    v-if="canReview && row.matchStatus === 'duplicate_name' && row.duplicateCandidates?.length"
                    class="dup-candidates"
                  >
                    <el-button
                      v-for="cand in row.duplicateCandidates"
                      :key="cand.key"
                      size="small"
                      type="danger"
                      plain
                      @click.stop="quickAssignTeacher(row, cand.key)"
                    >
                      选：{{ cand.name }}（{{ cand.category }}{{ cand.workStartMonth ? ' · ' + cand.workStartMonth : '' }}{{ cand.identityLast4 ? ' · 尾号' + cand.identityLast4 : '' }}）
                    </el-button>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="165" fixed="right">
                <template #default="{ row }">
                  <div class="row-actions" @click.stop>
                    <template v-if="row.matchStatus === 'suspected_void' && canReview">
                      <el-button size="small" type="danger" link @click="markVoided(row)">标作废</el-button>
                      <el-button size="small" type="success" link @click="dismissSuspectedVoid(row)">保留有效</el-button>
                    </template>
                    <template v-else-if="row.matchStatus === 'unmatched' && canReview">
                      <el-button size="small" link @click="toggleLocalOnly(row, true)">跳过</el-button>
                      <el-button size="small" type="primary" link @click="openFixDialog(row)">改错字</el-button>
                      <el-button size="small" link @click="openAssignDialog(row)">手选</el-button>
                    </template>
                    <template v-else-if="row.matchStatus === 'local_only' && canReview">
                      <el-button size="small" type="primary" link @click="toggleLocalOnly(row, false)">恢复公开</el-button>
                    </template>
                    <template v-else-if="row.matchStatus === 'ready'">
                      <el-button size="small" type="primary" link @click="previewMode = 'mask'; selectRow(row)">遮罩</el-button>
                      <el-button size="small" link @click="openHistoryLookup(row)">历史工资</el-button>
                      <el-button v-if="canReview" size="small" type="danger" link @click="markVoided(row)">作废</el-button>
                    </template>
                    <template v-else-if="row.matchStatus === 'duplicate_name' && canReview">
                      <el-button size="small" link @click="openFixDialog(row)">改错字</el-button>
                      <el-button size="small" type="danger" link @click="markVoided(row)">作废</el-button>
                    </template>
                  </div>
                </template>
              </el-table-column>
            </el-table>
          </section>

          <!-- 右侧：教师视角白名单遮罩预览 / 原图联动高亮 -->
          <section class="preview-pane">
            <div class="pane-toolbar">
              <el-radio-group v-model="previewMode" size="small">
                <el-radio-button value="mask">教师视角遮罩预览</el-radio-button>
                <el-radio-button value="original">原图行高亮</el-radio-button>
              </el-radio-group>
              <el-button
                v-if="orientedOriginalUrl"
                size="small"
                link
                @click="originalZoomOpen = true"
              >
                放大原图
              </el-button>
            </div>

            <div class="preview-body" v-loading="originalLoading">
              <template v-if="!canViewOriginal">
                <div class="empty-hint">当前账号无原件查看权限（archive.view_original）</div>
              </template>
              <template v-else-if="!orientedOriginalUrl">
                <div class="empty-hint">请选择左侧档案页查看预览</div>
              </template>
              <template v-else-if="previewMode === 'mask'">
                <div v-if="!maskLayout" class="empty-hint">本页尚未完成离线 OCR，识别后自动生成教师视角遮罩预览</div>
                <div v-else class="mask-preview-box">
                  <div class="mask-caption">
                    当前视角：<strong>{{ activeRow?.matchedTeacher?.name || activeRow?.structured?.name || '未选中行' }}</strong>
                    <span v-if="activeRow?.matchedTeacher?.identityLast4">（身份证尾号 {{ activeRow.matchedTeacher.identityLast4 }}）</span>
                    · 仅放行标题/红章/表头与本人行（内缩 2px），其余同事与合计行已全部遮死
                  </div>
                  <div v-if="maskPreviewError" class="empty-hint">{{ maskPreviewError }}</div>
                  <canvas ref="maskCanvasRef" class="mask-canvas" />
                </div>
              </template>
              <template v-else>
                <div class="original-svg-wrap">
                  <img :src="orientedOriginalUrl" class="original-img" alt="工资档案原件" />
                  <svg
                    v-if="pageDetail?.layoutMeta && pageDetail.layoutMeta.bands.length"
                    class="original-overlay"
                    :viewBox="`0 0 ${pageDetail.layoutMeta.width} ${pageDetail.layoutMeta.height}`"
                    preserveAspectRatio="none"
                  >
                    <g v-for="row in currentRunRows" :key="row.rowId">
                      <rect
                        v-if="pageDetail.layoutMeta.bands[row.rowIndex]"
                        :x="pageDetail.layoutMeta.xs[0] ?? 0"
                        :y="pageDetail.layoutMeta.bands[row.rowIndex][0]"
                        :width="(pageDetail.layoutMeta.xs[pageDetail.layoutMeta.xs.length - 1] ?? pageDetail.layoutMeta.width) - (pageDetail.layoutMeta.xs[0] ?? 0)"
                        :height="Math.max(4, pageDetail.layoutMeta.bands[row.rowIndex][1] - pageDetail.layoutMeta.bands[row.rowIndex][0])"
                        :fill="rowBoxColor(row).fill"
                        :stroke="rowBoxColor(row).stroke"
                        stroke-width="2"
                        style="cursor: pointer"
                        @click="selectRow(row)"
                      />
                    </g>
                  </svg>
                </div>
              </template>
            </div>
          </section>
        </div>
      </el-tab-pane>

      <!-- Tab 2: 批次问题汇总（独立标签页，集中查看整批异常并一键定位回改） -->
      <el-tab-pane
        :label="batchIssues.length > 0 ? `2. 批次问题汇总 (${batchIssues.length})` : '2. 批次问题汇总'"
        name="issues"
      >
        <div class="issues-panel" v-loading="issueActionBusy">
          <div class="issues-toolbar">
            <div class="issues-toolbar-left">
              <strong>当前批次：</strong>
              <el-select
                v-if="batches.length"
                :model-value="selectedBatchId"
                size="small"
                style="width: 220px"
                @change="(val: string) => loadBatch(val)"
              >
                <el-option
                  v-for="b in batches"
                  :key="b.batchId"
                  :label="`${b.batchId} (${b.pageCount}页)`"
                  :value="b.batchId"
                />
              </el-select>
              <el-tag v-if="batchPublishState" :type="publishStatusMeta.type" size="small">
                {{ publishStatusMeta.label }}
              </el-tag>
              <el-tag v-if="batchDirtySincePublish" type="warning" size="small">已修改 · 待更新发布</el-tag>
            </div>
            <div class="issues-toolbar-right">
              <el-button
                v-if="canReview && (batchPublishState?.unmatchedRowCount ?? 0) > 0"
                size="small"
                @click="skipAllUnmatchedInBatch"
              >
                一键跳过全部查无此人（{{ batchPublishState?.unmatchedRowCount }}）
              </el-button>
              <el-button
                v-if="canReview && pages.some((p) => p.runCount > 0)"
                size="small"
                :loading="batchMatching"
                @click="autoMatchEntireBatch"
              >
                {{ batchMatching ? `批量匹配中 (${batchMatchProgress})` : '批量重新自动匹配' }}
              </el-button>
              <el-button
                v-if="canReview && batchPublishState && batchPublishState.status !== 'published'"
                size="small"
                type="success"
                :loading="publishBusy"
                @click="confirmPublishBatch"
              >
                确认发布
              </el-button>
              <el-button
                v-if="canReview && batchPublishState && batchPublishState.status === 'published'"
                size="small"
                type="primary"
                :loading="publishBusy"
                @click="confirmPublishBatch"
              >
                更新发布{{ batchDirtySincePublish ? ' *' : '' }}
              </el-button>
            </div>
          </div>

          <div class="issues-filter-bar" v-if="batchPublishState">
            <el-radio-group v-model="issueFilter" size="small">
              <el-radio-button value="all">全部问题（{{ batchIssues.length }}）</el-radio-button>
              <el-radio-button value="duplicate_name">
                重名待选（{{ batchPublishState.duplicateRowCount }}）
              </el-radio-button>
              <el-radio-button value="suspected_void">
                疑似划掉（{{ batchPublishState.suspectedVoidCount }}）
              </el-radio-button>
              <el-radio-button value="unmatched">
                查无此人（{{ batchPublishState.unmatchedRowCount }}）
              </el-radio-button>
              <el-radio-button value="other">
                未识别/未知版式（{{ batchOtherIssueCount }}）
              </el-radio-button>
            </el-radio-group>
            <span class="issues-tip">
              所有未确认问题均不会拦停发布，且发布包会自动跳过未确认行；修正后点「更新发布」即可把新确认的教师补发出去。
            </span>
          </div>

          <el-table
            v-if="filteredBatchIssues.length > 0"
            :data="filteredBatchIssues"
            size="small"
            border
            height="540"
          >
            <el-table-column label="页码" width="76" align="center">
              <template #default="{ row }">第 {{ row.pageNo }} 页</template>
            </el-table-column>
            <el-table-column label="行号" width="70" align="center">
              <template #default="{ row }">{{ row.rowIndex !== undefined ? `第 ${row.rowIndex + 1} 行` : '整页' }}</template>
            </el-table-column>
            <el-table-column label="问题类型" width="116" align="center">
              <template #default="{ row }">
                <el-tag :type="issueKindBadge(row.kind).type" size="small">
                  {{ issueKindBadge(row.kind).label }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="识别姓名" width="100">
              <template #default="{ row }">
                <strong>{{ row.name }}</strong>
              </template>
            </el-table-column>
            <el-table-column label="变动摘要 / 问题说明" min-width="280">
              <template #default="{ row }">
                <div v-if="row.changeSummary" class="cell-summary">{{ row.changeSummary }}</div>
                <div class="cell-note" :class="{ 'is-danger': row.kind === 'duplicate_name' }">
                  {{ row.note }}
                </div>
                <div
                  v-if="canReview && row.kind === 'duplicate_name' && row.duplicateCandidates?.length"
                  class="dup-candidates"
                >
                  <el-button
                    v-for="cand in row.duplicateCandidates"
                    :key="cand.key"
                    size="small"
                    type="danger"
                    plain
                    @click="quickAssignIssueTeacher(row, cand.key)"
                  >
                    选：{{ cand.name }}（{{ cand.category }}{{ cand.workStartMonth ? ' · ' + cand.workStartMonth : '' }}{{ cand.identityLast4 ? ' · 尾号' + cand.identityLast4 : '' }}）
                  </el-button>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="快捷操作" width="210" fixed="right">
              <template #default="{ row }">
                <div class="row-actions">
                  <el-button size="small" type="primary" link @click="locateIssueInWorkspace(row)">
                    定位查看原图
                  </el-button>
                  <template v-if="canReview && row.kind === 'suspected_void'">
                    <el-button size="small" type="danger" link @click="markIssueVoided(row)">标作废</el-button>
                    <el-button size="small" type="success" link @click="dismissIssueSuspectedVoid(row)">保留有效</el-button>
                  </template>
                  <template v-else-if="canReview && row.kind === 'unmatched'">
                    <el-button size="small" link @click="skipIssueUnmatched(row)">跳过</el-button>
                  </template>
                  <template v-else-if="canCollect && row.kind === 'unprocessed_page'">
                    <el-button size="small" type="primary" link :disabled="!ocrStatus?.available" @click="runOcrForIssuePage(row)">
                      立即识别
                    </el-button>
                  </template>
                </div>
              </template>
            </el-table-column>
          </el-table>

          <div v-else class="issues-empty">
            <strong>{{ batchIssues.length === 0 ? '当前批次没有待处理的识别问题' : '当前筛选分类下暂无问题' }}</strong>
            <span>可直接确认发布或导出核验包；后续发现新情况随时可以回到此批次修改并更新发布。</span>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 原件与离线备份 -->
      <el-tab-pane label="3. 原件与离线备份" name="backup">
        <div class="backup-panel">
          <div class="backup-actions">
            <el-button v-if="canExport" type="primary" :loading="backupBusy" @click="runAuditOriginals">
              校验全部原件完整性
            </el-button>
            <el-button v-if="canExport" type="success" :loading="backupBusy" @click="exportOfflineBackup">
              导出离线备份包 (.ljarchive)
            </el-button>
            <el-button v-if="canExport" :loading="backupBusy" @click="restoreOfflineBackup('fresh-directory')">
              换机空目录恢复
            </el-button>
            <el-button
              v-if="canExport"
              type="warning"
              :loading="backupBusy"
              @click="restoreOfflineBackup('replace-archive-only')"
            >
              仅覆盖恢复档案
            </el-button>
          </div>

          <el-descriptions v-if="overview" :column="4" border size="small" style="margin-top: 16px">
            <el-descriptions-item label="归档单位">{{ overview.unit.unitKey }}</el-descriptions-item>
            <el-descriptions-item label="批次数">{{ overview.stats.batches }}</el-descriptions-item>
            <el-descriptions-item label="已归档原件">{{ overview.stats.files }} 份</el-descriptions-item>
            <el-descriptions-item label="已匹配行">{{ overview.stats.activeBindings }} 行</el-descriptions-item>
          </el-descriptions>

          <el-alert
            v-if="auditSummary"
            :type="auditSummary.healthy ? 'success' : 'error'"
            show-icon
            :closable="false"
            style="margin-top: 16px"
            :title="`核验完成（${auditSummary.checkedAt}）：总原件 ${auditSummary.totalDbFiles}，完整 ${auditSummary.verifiedCount}，缺失 ${auditSummary.missingCount}，损坏 ${auditSummary.corruptedCount}，孤立文件 ${auditSummary.orphanCount}`"
          />
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 改 OCR 错字并自动重配弹窗 -->
    <el-dialog v-model="fixDialogVisible" title="修正识别错字并重新自动匹配" width="640px">
      <div class="fix-grid">
        <div v-for="(val, idx) in fixCells" :key="idx" class="fix-field">
          <label>{{ pageDetail?.layoutMeta?.headings[idx] || `列 ${idx + 1}` }}</label>
          <el-input v-model="fixCells[idx]" size="small" />
        </div>
      </div>
      <template #footer>
        <el-button @click="fixDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="fixSaving" @click="saveFixAndRematch">保存并重新匹配</el-button>
      </template>
    </el-dialog>

    <!-- 手工选择本校老师弹窗 -->
    <el-dialog v-model="assignDialogVisible" title="从本校工资库选择对应教师" width="660px">
      <el-input
        v-model="assignKeyword"
        size="small"
        clearable
        placeholder="输入姓名 / 人员编号 / 身份证后4位 / 部门筛选"
        style="margin-bottom: 10px"
      />
      <el-table :data="filteredTeachersForAssign" size="small" border max-height="360">
        <el-table-column prop="name" label="姓名" width="90" />
        <el-table-column prop="category" label="类别" width="76" />
        <el-table-column prop="department" label="部门/工资类别" min-width="120" />
        <el-table-column prop="workStartMonth" label="参加工作" width="90" />
        <el-table-column prop="identityMask" label="身份证号(脱敏)" width="150" />
        <el-table-column label="操作" width="76" align="center">
          <template #default="{ row }">
            <el-button size="small" type="primary" link :loading="assignSaving" @click="confirmAssignFromDialog(row)">
              选择
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-dialog>

    <!-- 只读历史工资极简联查弹窗 -->
    <el-dialog v-model="historyDialogVisible" title="历史工资极简联查（只读）" width="760px">
      <div v-loading="historyMatchLoading">
        <template v-if="historyMatchReport">
          <div style="margin-bottom: 10px">
            <strong>{{ historyMatchReport.latestName }}</strong>
            <el-tag size="small" style="margin-left: 8px" :type="historyMatchReport.hasConfirmedIdentityHash ? 'success' : 'warning'">
              {{ historyMatchReport.hasConfirmedIdentityHash ? '已按身份证哈希精确关联' : '按姓名候选联查' }}
            </el-tag>
          </div>
          <el-table :data="historyMatchReport.items" size="small" border max-height="380">
            <el-table-column prop="period" label="年月" width="84" />
            <el-table-column prop="category" label="类别" width="80" />
            <el-table-column prop="batchName" label="批次" min-width="110" />
            <el-table-column v-if="historyMatchReport.amountsVisible" label="岗位工资" width="90" align="right">
              <template #default="{ row }">{{ formatCents(row.postSalaryCents) }}</template>
            </el-table-column>
            <el-table-column v-if="historyMatchReport.amountsVisible" label="薪级工资" width="90" align="right">
              <template #default="{ row }">{{ formatCents(row.gradeSalaryCents) }}</template>
            </el-table-column>
            <el-table-column v-if="historyMatchReport.amountsVisible" label="实发合计" width="96" align="right">
              <template #default="{ row }">{{ formatCents(row.netPayCents) }}</template>
            </el-table-column>
          </el-table>
        </template>
        <div v-else-if="!historyMatchLoading" class="empty-hint">暂无历史工资记录</div>
      </div>
    </el-dialog>

    <!-- 原图放大预览弹窗 -->
    <el-dialog v-model="originalZoomOpen" title="扫描原件高清预览" width="90%" top="3vh">
      <div class="zoom-wrap">
        <img v-if="orientedOriginalUrl" :src="orientedOriginalUrl" class="zoom-img" alt="工资档案原件放大" />
      </div>
    </el-dialog>
  </div>
</template>

<style scoped>
.archive-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 14px 18px;
  gap: 10px;
  overflow: auto;
}
.archive-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.archive-title-block h2 {
  margin: 0;
  font-size: 18px;
}
.archive-subtitle {
  font-size: 12px;
  color: var(--text-3);
}
.archive-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.watcher-bar {
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius);
  background: var(--surface);
  padding: 10px 12px;
  margin-bottom: 10px;
  transition: border-color 0.15s, background 0.15s;
}
.watcher-bar.is-dragging {
  border-color: var(--primary);
  background: var(--primary-soft);
}
.watcher-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.watcher-info {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.watcher-path code {
  font-family: var(--mono);
  background: var(--gray-soft);
  padding: 2px 6px;
  border-radius: 4px;
}
.watcher-busy {
  color: var(--primary);
  font-weight: 600;
}
.watcher-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.watcher-hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--text-3);
}
.alert-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
}
.publish-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 8px 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  margin-bottom: 10px;
}
.publish-summary,
.publish-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.stat-pill {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
}
.stat-pill.ok {
  background: var(--success-soft);
  color: var(--success);
}
.stat-pill.danger {
  background: var(--danger-soft);
  color: var(--danger);
  font-weight: 600;
}
.stat-pill.warn {
  background: var(--warn-soft);
  color: var(--warn);
}
.stat-pill.muted {
  background: var(--gray-soft);
  color: var(--text-3);
}
.workspace-grid {
  display: grid;
  grid-template-columns: 200px minmax(430px, 1.15fr) minmax(380px, 1fr);
  gap: 12px;
  align-items: start;
}
.sidebar-pane,
.rows-pane,
.preview-pane {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 10px;
}
.pane-title {
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 6px;
}
.batch-list,
.page-list {
  max-height: 240px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.list-item {
  padding: 6px 8px;
  border-radius: 4px;
  cursor: pointer;
  border: 1px solid transparent;
}
.list-item:hover {
  background: var(--surface-2);
}
.list-item.active {
  background: var(--primary-soft);
  border-color: var(--primary);
}
.item-main {
  font-weight: 600;
  font-size: 12px;
  word-break: break-all;
}
.item-sub {
  font-size: 11px;
  color: var(--text-3);
}
.pane-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  font-weight: 600;
}
.toolbar-btns {
  display: flex;
  gap: 6px;
}
.cell-sub {
  font-size: 11px;
  color: var(--text-3);
}
.cell-summary {
  font-size: 12px;
  color: var(--text);
}
.cell-note {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 2px;
}
.cell-note.is-danger {
  color: var(--danger);
  font-weight: 600;
}
.dup-candidates {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}
.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.preview-body {
  min-height: 480px;
  max-height: 560px;
  overflow: auto;
  background: var(--surface-2);
  border-radius: 4px;
  padding: 8px;
}
.mask-preview-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.mask-caption {
  font-size: 12px;
  color: var(--text-2);
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 6px 8px;
}
.mask-canvas {
  width: 100%;
  height: auto;
  display: block;
  border: 1px solid var(--border);
  border-radius: 4px;
}
.original-svg-wrap {
  position: relative;
  width: 100%;
}
.original-img {
  width: 100%;
  height: auto;
  display: block;
}
.original-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.empty-hint {
  color: var(--text-3);
  text-align: center;
  padding: 28px 12px;
  font-size: 12px;
}
.backup-panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 16px;
}
.backup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.fix-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  max-height: 440px;
  overflow-y: auto;
}
.fix-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fix-field label {
  font-size: 12px;
  color: var(--text-2);
}
.zoom-wrap {
  max-height: 82vh;
  overflow: auto;
  text-align: center;
}
.zoom-img {
  max-width: 100%;
  height: auto;
}
.issue-summary-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: var(--radius);
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  font-size: 12.5px;
}
.issue-summary-banner.has-critical {
  border-color: #fde68a;
  background: #fffbeb;
  color: #92400e;
}
.stat-pill.clickable {
  cursor: pointer;
}
.stat-pill.clickable:hover {
  opacity: 0.85;
  text-decoration: underline;
}
.issues-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px 16px;
}
.issues-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.issues-toolbar-left,
.issues-toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.issues-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.issues-tip {
  font-size: 12px;
  color: var(--text-2);
}
.issues-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 48px 16px;
  border: 1px dashed var(--border);
  border-radius: var(--radius);
  color: var(--text-2);
  text-align: center;
}
.issues-empty strong {
  color: #15803d;
  font-size: 14px;
}
</style>
