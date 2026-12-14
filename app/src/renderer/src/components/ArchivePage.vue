<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { PermissionId } from '@shared/permissions'
import type {
  ArchiveAuditSummary,
  ArchiveBatchImportResult,
  ArchiveBatchOcrResult,
  ArchiveBatchSummary,
  ArchiveEventKind,
  ArchiveOcrEngineStatus,
  ArchiveOriginalPreview,
  ArchiveOverview,
  ArchivePageDetail,
  ArchivePageSummary,
  ArchivePersonHistoryMatchReport,
  ArchivePersonSummary,
  ArchivePersonTimeline,
  ArchiveRowDetail,
  ArchiveRowKind,
  ArchiveSalaryCandidatePerson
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

const activeTab = ref<'collect' | 'review' | 'people' | 'backup'>('collect')
const loading = ref(false)
const overview = ref<ArchiveOverview | null>(null)
const batches = ref<ArchiveBatchSummary[]>([])
const selectedBatchId = ref('')
const pages = ref<ArchivePageSummary[]>([])
const selectedPageId = ref('')
const pageDetail = ref<ArchivePageDetail | null>(null)

const importBatchId = ref(`${new Date().getFullYear()}-审批批次`)
const lastImportResult = ref<ArchiveBatchImportResult | null>(null)

const originalPreview = ref<ArchiveOriginalPreview | null>(null)
const orientedOriginalUrl = ref('')
const originalLoading = ref(false)
const originalZoomOpen = ref(false)
const activeRowId = ref('')

const batchOcrRunning = ref(false)
const lastBatchOcrResult = ref<ArchiveBatchOcrResult | null>(null)

const manualRowKind = ref<ArchiveRowKind>('main')
const manualRowText = ref('')
const editingRowId = ref('')
const editingCells = ref<string[]>([])
const bindingRowTarget = ref<ArchiveRowDetail | null>(null)
const bindingPersonId = ref('')

const candidateDialogVisible = ref(false)
const candidateLoading = ref(false)
const candidateSubmitting = ref(false)
const salaryCandidates = ref<ArchiveSalaryCandidatePerson[]>([])
const selectedCandidateKeys = ref<string[]>([])

const peopleKeyword = ref('')
const people = ref<ArchivePersonSummary[]>([])
const selectedPersonId = ref('')
const personTimeline = ref<ArchivePersonTimeline | null>(null)
const newPersonForm = ref({
  archiveNo: '',
  historicalName: '',
  personnelNo: '',
  firstMonth: Number(`${new Date().getFullYear()}01`)
})
const newEventForm = ref<{
  eventKind: ArchiveEventKind
  approvalDate: string
  benefitMonth: string
  payMonth: string
  rawAmountText: string
  basisRef: string
}>({
  eventKind: 'qualification',
  approvalDate: '',
  benefitMonth: '',
  payMonth: '',
  rawAmountText: '',
  basisRef: ''
})

const auditSummary = ref<ArchiveAuditSummary | null>(null)
const backupBusy = ref(false)
const ocrStatus = ref<ArchiveOcrEngineStatus | null>(null)
const ocrRunning = ref(false)
const historyMatchReport = ref<ArchivePersonHistoryMatchReport | null>(null)
const historyMatchLoading = ref(false)
const rebuildIndexBusy = ref(false)

const formatCents = (cents: number | null): string =>
  cents === null ? '-' : (cents / 100).toFixed(2)

const eventKindLabels: Record<ArchiveEventKind, string> = {
  qualification: '资格取得',
  appointment: '岗位聘任',
  salary_approval: '工资审批',
  adjustment: '调资补发',
  other: '其他依据'
}

const rowKindLabels: Record<ArchiveRowKind, string> = {
  main: '主行',
  continuation: '续行',
  unknown: '未知版式待核'
}

async function refreshAll(): Promise<void> {
  loading.value = true
  try {
    const [ov, batchList, peopleList, engineStatus] = await Promise.all([
      window.salaryApi.payrollArchive.getOverview(),
      window.salaryApi.payrollArchive.listBatches(),
      window.salaryApi.payrollArchive.listPeople(peopleKeyword.value),
      window.salaryApi.payrollArchive.getOcrStatus()
    ])
    overview.value = ov
    batches.value = batchList
    people.value = peopleList
    ocrStatus.value = engineStatus

    if (selectedBatchId.value && batchList.some((b) => b.batchId === selectedBatchId.value)) {
      await loadBatchPages(selectedBatchId.value)
    } else if (batchList.length > 0) {
      selectedBatchId.value = batchList[0].batchId
      await loadBatchPages(batchList[0].batchId)
    } else {
      selectedBatchId.value = ''
      pages.value = []
      selectedPageId.value = ''
      pageDetail.value = null
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    loading.value = false
  }
}

async function loadBatchPages(batchId: string): Promise<void> {
  selectedBatchId.value = batchId
  pages.value = await window.salaryApi.payrollArchive.listPages(batchId)
  if (selectedPageId.value && pages.value.some((p) => p.pageId === selectedPageId.value)) {
    await loadPageDetail(selectedPageId.value)
  } else {
    selectedPageId.value = ''
    pageDetail.value = null
    originalPreview.value = null
  }
}

async function renderOrientedOriginal(dataUrl: string, turn: 0 | 1 | 2 | 3): Promise<string> {
  if (!turn) return dataUrl
  return await new Promise<string>((resolve) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      const swap = turn === 1 || turn === 3
      canvas.width = swap ? img.naturalHeight : img.naturalWidth
      canvas.height = swap ? img.naturalWidth : img.naturalHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(dataUrl)
        return
      }
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((turn * Math.PI) / 2)
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2)
      resolve(canvas.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

const activeLayoutMeta = computed(() => pageDetail.value?.layoutMeta ?? null)

const overlayBands = computed(() => {
  const meta = activeLayoutMeta.value
  const detail = pageDetail.value
  if (!meta || !detail || !meta.bands.length || meta.width <= 0 || meta.height <= 0) return []
  const xLeft = meta.xs.length >= 2 ? meta.xs[0] : 0
  const xRight = meta.xs.length >= 2 ? meta.xs[meta.xs.length - 1] : meta.width
  return detail.rows
    .filter((row) => row.runId === meta.runId && row.rowIndex < meta.bands.length)
    .map((row) => {
      const [y1, y2] = meta.bands[row.rowIndex]
      return {
        rowId: row.rowId,
        x: xLeft,
        y: y1,
        width: Math.max(10, xRight - xLeft),
        height: Math.max(8, y2 - y1),
        active: activeRowId.value === row.rowId,
        warn: Boolean(row.warning),
        voided: row.voided
      }
    })
})

function rowFieldPairs(row: ArchiveRowDetail, useReviewed = false): Array<{ label: string; value: string }> {
  const cells = useReviewed && row.latestRevision ? row.latestRevision.reviewedCells : row.rawCells
  const headings = activeLayoutMeta.value?.runId === row.runId ? activeLayoutMeta.value.headings : []
  return cells.map((val, idx) => ({
    label: headings[idx] || `列${idx + 1}`,
    value: val
  }))
}

async function handleRunBatchOcr(): Promise<void> {
  if (!selectedBatchId.value) return
  batchOcrRunning.value = true
  try {
    const res = await window.salaryApi.payrollArchive.runBatchOcr({
      batchId: selectedBatchId.value,
      onlyUnprocessed: true
    })
    lastBatchOcrResult.value = res
    ElMessage[res.failedCount > 0 ? 'warning' : 'success'](
      `批次 ${res.batchId} 识别完成：成功 ${res.succeededCount}，跳过 ${res.skippedCount}，失败 ${res.failedCount}${res.cancelled ? '（已中止）' : ''}`
    )
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    batchOcrRunning.value = false
  }
}

async function handleCancelBatchOcr(): Promise<void> {
  if (!selectedBatchId.value) return
  await window.salaryApi.payrollArchive.cancelBatchOcr(selectedBatchId.value)
  ElMessage.info('已发送中止指令，当前页结束后立即停止')
}

async function handleMarkRowVoided(row: ArchiveRowDetail): Promise<void> {
  if (!pageDetail.value) return
  try {
    const { value } = await ElMessageBox.prompt(
      '确认将该行标记为纸面划掉/作废？（保留原识别值与审计，标记后不可关联档案人员）',
      '标记纸面划掉/作废行',
      { confirmButtonText: '确认作废', cancelButtonText: '取消', inputValue: '纸面手动画线划掉' }
    )
    await window.salaryApi.payrollArchive.markRowVoided({
      pageId: pageDetail.value.page.pageId,
      rowId: row.rowId,
      runId: row.runId,
      reason: String(value || '').trim() || '纸面划掉/作废'
    })
    ElMessage.success('已标记为纸面划掉/作废行')
    await loadPageDetail(pageDetail.value.page.pageId)
    await refreshAll()
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function openCandidateImportDialog(): Promise<void> {
  candidateDialogVisible.value = true
  candidateLoading.value = true
  try {
    const list = await window.salaryApi.payrollArchive.listSalaryCandidates()
    salaryCandidates.value = list
    selectedCandidateKeys.value = list.filter((c) => !c.alreadyInArchive).map((c) => c.key)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    candidateLoading.value = false
  }
}

function handleCandidateSelectionChange(rows: ArchiveSalaryCandidatePerson[]): void {
  selectedCandidateKeys.value = rows.map((r) => r.key)
}

async function handleBatchCreatePeople(): Promise<void> {
  const chosen = salaryCandidates.value.filter(
    (c) => !c.alreadyInArchive && selectedCandidateKeys.value.includes(c.key)
  )
  if (chosen.length === 0) {
    ElMessage.warning('请先勾选至少一名未建档候选人员')
    return
  }
  candidateSubmitting.value = true
  try {
    const res = await window.salaryApi.payrollArchive.batchCreatePeople(
      chosen.map((c) => ({
        archiveNo: c.suggestedArchiveNo,
        historicalName: c.name,
        personnelNo: c.personnelNo || c.suggestedArchiveNo,
        firstMonth: c.suggestedFirstMonth,
        identityHash: c.identityHash,
        identityMask: c.identityMask
      }))
    )
    ElMessage.success(`批量建档完成：新增 ${res.createdCount} 人（跳过 ${res.skippedCount} 人）`)
    candidateDialogVisible.value = false
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    candidateSubmitting.value = false
  }
}

async function loadPageDetail(pageId: string): Promise<void> {
  selectedPageId.value = pageId
  originalPreview.value = null
  orientedOriginalUrl.value = ''
  activeRowId.value = ''
  editingRowId.value = ''
  bindingRowTarget.value = null
  pageDetail.value = await window.salaryApi.payrollArchive.getPageDetail(pageId)
  if (pageDetail.value.rows.length > 0) {
    activeRowId.value = pageDetail.value.rows[0].rowId
  }
}

async function openReviewForPage(pageId: string): Promise<void> {
  await loadPageDetail(pageId)
  activeTab.value = 'review'
}

async function handleBatchImport(): Promise<void> {
  if (!importBatchId.value.trim()) {
    ElMessage.warning('请先填写采集批次编号')
    return
  }
  try {
    const result = await window.salaryApi.payrollArchive.pickAndImport(importBatchId.value.trim())
    if ('cancelled' in result) return
    lastImportResult.value = result
    ElMessage.success(
      `导入完成：新增 ${result.importedCount} 页（去重 ${result.deduplicatedCount}），跳过 ${result.skippedCount}，失败 ${result.failedCount}`
    )
    selectedBatchId.value = result.batchId
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function handleLoadOriginal(): Promise<void> {
  if (!pageDetail.value) return
  originalLoading.value = true
  try {
    const preview = await window.salaryApi.payrollArchive.viewOriginal(pageDetail.value.page.fileId)
    originalPreview.value = preview
    orientedOriginalUrl.value = await renderOrientedOriginal(
      preview.dataUrl,
      pageDetail.value.layoutMeta?.turn ?? 0
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    originalLoading.value = false
  }
}

async function handleRunPageOcr(): Promise<void> {
  if (!pageDetail.value) return
  ocrRunning.value = true
  try {
    const res = await window.salaryApi.payrollArchive.runPageOcr(pageDetail.value.page.pageId)
    ElMessage.success(
      `离线 OCR 完成（${res.template}）：共 ${res.rowCount} 行（主行 ${res.mainRowCount}，续行 ${res.continuationRowCount}，未知版式待核 ${res.unknownRowCount}）`
    )
    await loadPageDetail(pageDetail.value.page.pageId)
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    ocrRunning.value = false
  }
}

async function handleRecordManualRow(): Promise<void> {
  if (!pageDetail.value) return
  const cells = manualRowText.value
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  if (cells.length === 0) {
    ElMessage.warning('请输入以竖线 | 分隔的列内容')
    return
  }
  try {
    await window.salaryApi.payrollArchive.recordManualRow({
      pageId: pageDetail.value.page.pageId,
      kind: manualRowKind.value,
      cells
    })
    manualRowText.value = ''
    ElMessage.success('已登记待核原值行（未复核前不会关联人员或影响工资）')
    await loadPageDetail(pageDetail.value.page.pageId)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function startEditRow(row: ArchiveRowDetail): void {
  activeRowId.value = row.rowId
  editingRowId.value = row.rowId
  const base = row.latestRevision && !row.voided ? row.latestRevision.reviewedCells : row.rawCells
  editingCells.value = [...base]
}

async function saveRowRevision(row: ArchiveRowDetail): Promise<void> {
  if (!pageDetail.value) return
  const cells = editingCells.value.map((s) => String(s ?? '').trim())
  try {
    await window.salaryApi.payrollArchive.saveRevision({
      pageId: pageDetail.value.page.pageId,
      rowId: row.rowId,
      runId: row.runId,
      reviewedCells: cells
    })
    editingRowId.value = ''
    ElMessage.success('已保存人工复核版本（原始识别值保留不变）')
    await loadPageDetail(pageDetail.value.page.pageId)
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function openBindRow(row: ArchiveRowDetail): void {
  bindingRowTarget.value = row
  bindingPersonId.value = people.value[0]?.personId ?? ''
}

async function confirmBind(): Promise<void> {
  if (!pageDetail.value || !bindingRowTarget.value || !bindingRowTarget.value.latestRevision) return
  if (!bindingPersonId.value) {
    ElMessage.warning('请选择要关联的档案人员')
    return
  }
  try {
    await window.salaryApi.payrollArchive.confirmBinding({
      pageId: pageDetail.value.page.pageId,
      rowId: bindingRowTarget.value.rowId,
      revision: bindingRowTarget.value.latestRevision.revision,
      personId: bindingPersonId.value
    })
    bindingRowTarget.value = null
    ElMessage.success('已完成人工复核人员关联')
    await loadPageDetail(pageDetail.value.page.pageId)
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function handleRevokeBinding(bindingId: string): Promise<void> {
  try {
    const { value } = await ElMessageBox.prompt('请输入撤销关联的理由（必填，将记入不可变审计）', '撤销人员关联', {
      confirmButtonText: '确认撤销',
      cancelButtonText: '取消',
      inputValidator: (v) => (String(v || '').trim() ? true : '撤销理由不能为空')
    })
    await window.salaryApi.payrollArchive.revokeBinding({ bindingId, reason: value.trim() })
    ElMessage.success('已撤销绑定，现在可重新复核或改绑')
    if (pageDetail.value) await loadPageDetail(pageDetail.value.page.pageId)
    await refreshAll()
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function handleCreatePerson(): Promise<void> {
  try {
    const created = await window.salaryApi.payrollArchive.createPerson({
      archiveNo: newPersonForm.value.archiveNo.trim(),
      historicalName: newPersonForm.value.historicalName.trim(),
      personnelNo: newPersonForm.value.personnelNo.trim(),
      firstMonth: Number(newPersonForm.value.firstMonth)
    })
    newPersonForm.value.archiveNo = ''
    newPersonForm.value.historicalName = ''
    newPersonForm.value.personnelNo = ''
    ElMessage.success(`已建档人员：${created.latestName}（档案号 ${created.archiveNo}）`)
    await refreshAll()
    await loadPersonTimeline(created.personId)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function loadPersonTimeline(personId: string): Promise<void> {
  selectedPersonId.value = personId
  historyMatchLoading.value = true
  try {
    const [timeline, match] = await Promise.all([
      window.salaryApi.payrollArchive.getPersonTimeline(personId),
      window.salaryApi.payrollArchive.getPersonHistoryMatch(personId)
    ])
    personTimeline.value = timeline
    historyMatchReport.value = match
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    historyMatchLoading.value = false
  }
}

async function handleRebuildMatchIndex(): Promise<void> {
  rebuildIndexBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.rebuildMatchIndex()
    ElMessage.success(
      `已重建派生对照索引：覆盖 ${res.rebuiltPeopleCount} 人、${res.indexedRows} 条（一致 ${res.matchedCount}，差异 ${res.diffCount}，待核 ${res.pendingReviewCount}）`
    )
    if (selectedPersonId.value) await loadPersonTimeline(selectedPersonId.value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    rebuildIndexBusy.value = false
  }
}

async function handleRecordEvent(): Promise<void> {
  if (!selectedPersonId.value) return
  const toMonthOrNull = (v: string): number | null => {
    const s = v.trim()
    return s ? Number(s) : null
  }
  const rawAmt = newEventForm.value.rawAmountText.trim()
  const parsedYuan = rawAmt ? Number(rawAmt) : NaN
  const amountCents = Number.isFinite(parsedYuan) ? Math.round(parsedYuan * 100) : null
  try {
    await window.salaryApi.payrollArchive.recordEvent({
      personId: selectedPersonId.value,
      eventKind: newEventForm.value.eventKind,
      approvalDate: newEventForm.value.approvalDate.trim() || null,
      benefitMonth: toMonthOrNull(newEventForm.value.benefitMonth),
      payMonth: toMonthOrNull(newEventForm.value.payMonth),
      amountCents,
      rawAmountText: rawAmt,
      basisRef: newEventForm.value.basisRef.trim()
    })
    newEventForm.value.approvalDate = ''
    newEventForm.value.benefitMonth = ''
    newEventForm.value.payMonth = ''
    newEventForm.value.rawAmountText = ''
    newEventForm.value.basisRef = ''
    ElMessage.success('已登记历程事件（资格与聘任/审批分开留痕，不自动触发调薪）')
    await loadPersonTimeline(selectedPersonId.value)
    await refreshAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

async function handleAuditOriginals(): Promise<void> {
  backupBusy.value = true
  try {
    auditSummary.value = await window.salaryApi.payrollArchive.auditOriginals()
    ElMessage[auditSummary.value.healthy ? 'success' : 'warning'](
      auditSummary.value.healthy ? '原件目录核验通过，无缺件、坏件或孤件' : '原件目录发现异常，请查看下方清单'
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    backupBusy.value = false
  }
}

async function handleExportOfflineBackup(): Promise<void> {
  backupBusy.value = true
  try {
    const res = await window.salaryApi.payrollArchive.exportOfflineBackup()
    if (res.cancelled) return
    ElMessage.success(`已导出离线档案包：含 ${res.totalRows} 条索引记录与 ${res.originalCount} 张原件`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    backupBusy.value = false
  }
}

async function handleRestoreOfflineBackup(mode: 'fresh-directory' | 'replace-archive-only'): Promise<void> {
  const title = mode === 'fresh-directory' ? '换机空目录恢复档案' : '同校受控回灌档案索引'
  const tip =
    mode === 'fresh-directory'
      ? '将校验包内清单、索引库与全部原件哈希后恢复到空目录，不会改动任何工资表。是否继续？'
      : '将先自动生成恢复前档案快照，再用离线包仅替换本机档案索引与补齐原件，绝不回滚工资表或月结状态。是否继续？'
  try {
    await ElMessageBox.confirm(tip, title, { confirmButtonText: '选择离线包并恢复', cancelButtonText: '取消', type: 'warning' })
    backupBusy.value = true
    const res = await window.salaryApi.payrollArchive.restoreOfflineBackup(mode)
    if (res.cancelled) return
    ElMessage.success(
      `恢复完成：还原 ${res.totalRows} 条档案记录，新写入原件 ${res.restoredOriginals} 张（去重 ${res.deduplicatedOriginals} 张）`
    )
    await refreshAll()
  } catch (error) {
    if (error === 'cancel' || error === 'close') return
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    backupBusy.value = false
  }
}

async function handleDisableEntry(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '停用仅隐藏本机顶部「工资档案」入口，不删除任何数据库表或原件文件，也不影响工资与报账流程。随时可从顶部按钮重新启用。',
      '暂时停用档案入口',
      { confirmButtonText: '确认停用', cancelButtonText: '取消', type: 'info' }
    )
    emit('disable-entry')
  } catch {
    // cancelled
  }
}

watch(
  () => props.active,
  (isActive) => {
    if (isActive) void refreshAll()
  }
)

onMounted(() => {
  if (props.active) void refreshAll()
})
</script>

<template>
  <main class="archive-page">
    <div class="archive-header">
      <div>
        <h2>工资档案工作台</h2>
        <p class="archive-subtitle">
          单机归档隔离模式 · 仅写本地档案表与受控原件目录 · 严禁直接修改工资表/社保/已封存月份
          <span v-if="overview"> · 当前单位：{{ overview.unit.unitKey }}</span>
        </p>
      </div>
      <div class="archive-header-actions">
        <el-button size="small" :loading="loading" @click="refreshAll">刷新</el-button>
        <el-button size="small" plain type="info" @click="handleDisableEntry">停用档案入口</el-button>
      </div>
    </div>

    <div v-if="overview" class="archive-stats">
      <div class="stat-card"><span class="stat-label">批次</span><strong>{{ overview.stats.batches }}</strong></div>
      <div class="stat-card"><span class="stat-label">已入库页</span><strong>{{ overview.stats.pages }}</strong></div>
      <div class="stat-card"><span class="stat-label">去重原件</span><strong>{{ overview.stats.files }}</strong></div>
      <div class="stat-card"><span class="stat-label">待核/原值行</span><strong>{{ overview.stats.rows }}</strong></div>
      <div class="stat-card"><span class="stat-label">已复核行</span><strong>{{ overview.stats.reviewedRows }}</strong></div>
      <div class="stat-card"><span class="stat-label">有效关联</span><strong>{{ overview.stats.activeBindings }}</strong></div>
      <div class="stat-card"><span class="stat-label">建档人员</span><strong>{{ overview.stats.people }}</strong></div>
      <div class="stat-card"><span class="stat-label">历程事件</span><strong>{{ overview.stats.events }}</strong></div>
    </div>

    <el-tabs v-model="activeTab" class="archive-tabs">
      <el-tab-pane label="1. 批量采集与批次" name="collect">
        <div v-if="canCollect" class="archive-toolbar">
          <el-input v-model="importBatchId" placeholder="输入采集批次编号（如 2026-调资）" style="width: 260px" />
          <el-button type="primary" @click="handleBatchImport">批量选择扫描原件导入（JPEG/PNG）</el-button>
        </div>
        <el-alert
          v-if="lastImportResult"
          class="mb-12"
          :type="lastImportResult.failedCount > 0 || lastImportResult.missingPageNos.length > 0 ? 'warning' : 'success'"
          :closable="true"
          :title="`最近导入批次 ${lastImportResult.batchId}：成功 ${lastImportResult.importedCount}，去重 ${lastImportResult.deduplicatedCount}，跳过 ${lastImportResult.skippedCount}，失败 ${lastImportResult.failedCount}${lastImportResult.missingPageNos.length ? '；缺页提醒：第 ' + lastImportResult.missingPageNos.join('、') + ' 页' : ''}`"
        />

        <div class="archive-split">
          <div class="archive-panel">
            <h4>批次列表</h4>
            <el-table :data="batches" size="small" highlight-current-row @row-click="(r: ArchiveBatchSummary) => loadBatchPages(r.batchId)">
              <el-table-column prop="batchId" label="批次" min-width="140" />
              <el-table-column prop="pageCount" label="页数" width="60" />
              <el-table-column label="页序检测" width="120">
                <template #default="{ row }">
                  <el-tag v-if="row.missingPageNos.length" type="warning" size="small">
                    缺 {{ row.missingPageNos.slice(0, 3).join(',') }}{{ row.missingPageNos.length > 3 ? '…' : '' }}
                  </el-tag>
                  <el-tag v-else type="success" size="small">连续</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="已绑/总行" width="90">
                <template #default="{ row }">{{ row.boundRowCount }}/{{ row.rowCount }}</template>
              </el-table-column>
            </el-table>
          </div>

          <div class="archive-panel">
            <div class="panel-head">
              <h4>批次页面 {{ selectedBatchId ? `（${selectedBatchId}）` : '' }}</h4>
              <div v-if="canCollect && selectedBatchId" class="archive-header-actions">
                <el-button
                  size="small"
                  type="primary"
                  plain
                  :loading="batchOcrRunning"
                  :disabled="!ocrStatus?.available || pages.length === 0"
                  @click="handleRunBatchOcr"
                >
                  一键批量识别未处理页
                </el-button>
                <el-button v-if="batchOcrRunning" size="small" type="danger" plain @click="handleCancelBatchOcr">
                  停止
                </el-button>
              </div>
            </div>
            <el-alert
              v-if="lastBatchOcrResult && lastBatchOcrResult.batchId === selectedBatchId"
              class="mb-12"
              :type="lastBatchOcrResult.failedCount > 0 ? 'warning' : 'success'"
              :closable="true"
              :title="`批量识别结果：成功 ${lastBatchOcrResult.succeededCount} 页，跳过 ${lastBatchOcrResult.skippedCount} 页，失败 ${lastBatchOcrResult.failedCount} 页${lastBatchOcrResult.cancelled ? '（已中途停止）' : ''}`"
            />
            <el-table :data="pages" size="small">
              <el-table-column prop="pageNo" label="页码" width="65" />
              <el-table-column label="原件哈希" min-width="140">
                <template #default="{ row }"><code>{{ row.sha256.slice(0, 12) }}</code></template>
              </el-table-column>
              <el-table-column label="复核/绑定" width="100">
                <template #default="{ row }">{{ row.reviewedRowCount }} / {{ row.boundRowCount }}</template>
              </el-table-column>
              <el-table-column label="未知版式" width="85">
                <template #default="{ row }">
                  <el-tag v-if="row.unknownRowCount > 0" type="warning" size="small">{{ row.unknownRowCount }} 待核</el-tag>
                  <span v-else>-</span>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="90">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openReviewForPage(row.pageId)">复核对照</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="2. 原图对照与人工复核" name="review">
        <div v-if="!pageDetail" class="archive-empty">请先在「批量采集与批次」中点击某一页的「复核对照」。</div>
        <div v-else class="archive-split">
          <div class="archive-panel">
            <div class="panel-head">
              <h4>第 {{ pageDetail.page.pageNo }} 页原件（批次：{{ pageDetail.page.batchId }}）</h4>
              <el-button v-if="canViewOriginal" size="small" type="primary" :loading="originalLoading" @click="handleLoadOriginal">
                {{ originalPreview ? '重新校验加载原图' : '加载原图（记审计）' }}
              </el-button>
              <el-tag v-else type="info" size="small">当前角色无查看原图权限</el-tag>
            </div>
            <div v-if="originalPreview" class="original-box">
              <div class="original-stage" @click="originalZoomOpen = true">
                <img :src="orientedOriginalUrl || originalPreview.dataUrl" alt="档案原件" class="original-img" />
                <svg
                  v-if="activeLayoutMeta && overlayBands.length"
                  class="original-overlay"
                  :viewBox="`0 0 ${activeLayoutMeta.width} ${activeLayoutMeta.height}`"
                  preserveAspectRatio="none"
                >
                  <rect
                    v-for="box in overlayBands"
                    :key="box.rowId"
                    :x="box.x"
                    :y="box.y"
                    :width="box.width"
                    :height="box.height"
                    :class="{
                      'band-active': box.active,
                      'band-warn': !box.active && box.warn,
                      'band-voided': box.voided
                    }"
                    @click.stop="activeRowId = box.rowId"
                  />
                </svg>
              </div>
              <p class="hint">
                点击原图放大 · 点击右侧行或原图框可双向高亮定位
                <span v-if="activeLayoutMeta"> · 版式：{{ activeLayoutMeta.template }}</span>
                · SHA-256：<code>{{ originalPreview.sha256.slice(0, 16) }}…</code>
              </p>
            </div>
            <div v-else class="archive-empty">原图按需经 SHA-256 校验后加载，不暴露本机绝对路径。</div>
          </div>

          <div class="archive-panel">
            <h4>识别原值与人工复核（复核保留原值，仅主行最新复核版可绑定）</h4>
            <div v-if="canCollect" class="archive-toolbar mb-12">
              <el-button
                size="small"
                type="primary"
                plain
                :loading="ocrRunning"
                :disabled="!ocrStatus?.available"
                @click="handleRunPageOcr"
              >
                执行离线 OCR 识别
              </el-button>
              <span class="hint">{{ ocrStatus?.message || '' }}</span>
            </div>
            <div v-if="canCollect" class="archive-toolbar mb-12">
              <el-select v-model="manualRowKind" size="small" style="width: 130px">
                <el-option label="主行" value="main" />
                <el-option label="续行" value="continuation" />
                <el-option label="未知版式待核" value="unknown" />
              </el-select>
              <el-input v-model="manualRowText" size="small" placeholder="录入待核列（用 | 分隔，如 0001 | 姓名 | 3600）" />
              <el-button size="small" @click="handleRecordManualRow">新增原值行</el-button>
            </div>

            <div
              v-for="row in pageDetail.rows"
              :key="row.rowId"
              class="row-card"
              :class="{ 'row-card-active': activeRowId === row.rowId, 'row-card-voided': row.voided }"
              @click="activeRowId = row.rowId"
            >
              <div class="row-card-head">
                <el-tag :type="row.kind === 'main' ? 'primary' : 'warning'" size="small">{{ rowKindLabels[row.kind] }}</el-tag>
                <el-tag v-if="row.voided" type="info" size="small">已划掉/作废（{{ row.voidReason }}）</el-tag>
                <el-tag v-if="row.warning" type="warning" size="small">复核提示：{{ row.warning }}</el-tag>
                <span class="row-meta">第 {{ row.rowIndex + 1 }} 行</span>
              </div>
              <div class="field-chips">
                <span v-for="(pair, idx) in rowFieldPairs(row, false)" :key="idx" class="field-chip">
                  <em>{{ pair.label }}</em>{{ pair.value || '—' }}
                </span>
              </div>
              <div v-if="row.latestRevision && !row.voided" class="row-meta">
                最新复核 v{{ row.latestRevision.revision }}（{{ row.latestRevision.reviewer }}）：
                <strong>{{ row.latestRevision.reviewedCells.join(' | ') }}</strong>
              </div>
              <div v-if="row.activeBinding" class="row-meta">
                <el-tag type="success" size="small">已关联：{{ row.activeBinding.historicalName }}（档案号 {{ row.activeBinding.archiveNo }}）</el-tag>
                <el-button v-if="canReview" link type="danger" size="small" @click.stop="handleRevokeBinding(row.activeBinding.bindingId)">撤销关联</el-button>
              </div>
              <div v-if="canReview" class="row-actions" @click.stop>
                <template v-if="editingRowId === row.rowId">
                  <div class="edit-grid">
                    <label v-for="(val, idx) in editingCells" :key="idx" class="edit-cell">
                      <span>{{ (activeLayoutMeta?.runId === row.runId && activeLayoutMeta.headings[idx]) || `列${idx + 1}` }}</span>
                      <el-input v-model="editingCells[idx]" size="small" />
                    </label>
                  </div>
                  <div class="archive-toolbar">
                    <el-button size="small" type="primary" @click="saveRowRevision(row)">保存复核版</el-button>
                    <el-button size="small" @click="editingRowId = ''">取消</el-button>
                  </div>
                </template>
                <template v-else>
                  <el-button size="small" :disabled="Boolean(row.activeBinding)" @click="startEditRow(row)">人工复核更正</el-button>
                  <el-button
                    size="small"
                    type="success"
                    :disabled="row.kind !== 'main' || row.voided || !row.latestRevision || Boolean(row.activeBinding)"
                    @click="openBindRow(row)"
                  >
                    关联档案人员
                  </el-button>
                  <el-button
                    size="small"
                    type="info"
                    plain
                    :disabled="row.voided || Boolean(row.activeBinding)"
                    @click="handleMarkRowVoided(row)"
                  >
                    标记纸面划掉
                  </el-button>
                </template>
              </div>
            </div>

            <div v-if="bindingRowTarget && canReview" class="bind-box">
              <span>选择目标档案人员（需人工确认，不按姓名自动绑定）：</span>
              <el-select v-model="bindingPersonId" size="small" filterable style="width: 240px">
                <el-option v-for="p in people" :key="p.personId" :label="`${p.latestName}（档案号 ${p.archiveNo} / 编号 ${p.latestPersonnelNo}）`" :value="p.personId" />
              </el-select>
              <el-button size="small" type="primary" @click="confirmBind">确认绑定</el-button>
              <el-button size="small" @click="bindingRowTarget = null">取消</el-button>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="3. 人员档案与历程" name="people">
        <div class="archive-split">
          <div class="archive-panel">
            <div class="archive-toolbar mb-12">
              <el-input v-model="peopleKeyword" size="small" placeholder="按档案号/姓名/人员编号筛选" style="flex: 1" @keyup.enter="refreshAll" />
              <el-button size="small" @click="refreshAll">搜索</el-button>
              <el-button v-if="canReview" size="small" type="success" plain @click="openCandidateImportDialog">
                从工资表批量导入候选
              </el-button>
            </div>
            <div v-if="canReview" class="person-form mb-12">
              <el-input v-model="newPersonForm.archiveNo" size="small" placeholder="校内档案号（唯一）" />
              <el-input v-model="newPersonForm.historicalName" size="small" placeholder="历史姓名" />
              <el-input v-model="newPersonForm.personnelNo" size="small" placeholder="文本人员编号" />
              <el-input v-model.number="newPersonForm.firstMonth" size="small" placeholder="起任月如 202401" />
              <el-button size="small" type="primary" @click="handleCreatePerson">新增档案人员</el-button>
            </div>
            <el-table :data="people" size="small" highlight-current-row @row-click="(r: ArchivePersonSummary) => loadPersonTimeline(r.personId)">
              <el-table-column prop="archiveNo" label="档案号" width="90" />
              <el-table-column prop="latestName" label="姓名" width="90" />
              <el-table-column prop="latestPersonnelNo" label="编号" width="90" />
              <el-table-column prop="bindingCount" label="审批页" width="70" />
              <el-table-column prop="eventCount" label="事件" width="60" />
            </el-table>
          </div>

          <div class="archive-panel">
            <h4>个人档案历程 {{ personTimeline ? `· ${personTimeline.person.latestName}` : '' }}</h4>
            <div v-if="!personTimeline" class="archive-empty">点击左侧人员查看任期、已关联原件与审批事件。</div>
            <template v-else>
              <div v-if="canReview" class="event-form mb-12">
                <el-select v-model="newEventForm.eventKind" size="small" style="width: 110px">
                  <el-option v-for="(label, kind) in eventKindLabels" :key="kind" :label="label" :value="kind" />
                </el-select>
                <el-input v-model="newEventForm.approvalDate" size="small" placeholder="审批日 YYYY-MM-DD" style="width: 135px" />
                <el-input v-model="newEventForm.benefitMonth" size="small" placeholder="待遇月 YYYYMM" style="width: 115px" />
                <el-input v-model="newEventForm.payMonth" size="small" placeholder="发放月 YYYYMM" style="width: 115px" />
                <el-input v-model="newEventForm.rawAmountText" size="small" placeholder="金额原文" style="width: 95px" />
                <el-input v-model="newEventForm.basisRef" size="small" placeholder="文件依据/文号" style="width: 150px" />
                <el-button size="small" type="primary" @click="handleRecordEvent">登记事件</el-button>
              </div>
              <el-table :data="personTimeline.events" size="small">
                <el-table-column label="类型" width="90">
                  <template #default="{ row }">{{ eventKindLabels[row.eventKind as ArchiveEventKind] }}</template>
                </el-table-column>
                <el-table-column prop="approvalDate" label="审批日" width="100" />
                <el-table-column prop="benefitMonth" label="待遇月" width="80" />
                <el-table-column prop="payMonth" label="发放月" width="80" />
                <el-table-column prop="rawAmountText" label="金额原文" width="90" />
                <el-table-column prop="basisRef" label="依据" min-width="130" />
                <el-table-column prop="recordedBy" label="经办" width="80" />
              </el-table>

              <div class="panel-head" style="margin-top: 14px">
                <h4>历史工资只读对照（不改工资表与封存状态）</h4>
                <el-button v-if="canReview" size="small" :loading="rebuildIndexBusy" @click="handleRebuildMatchIndex">
                  重建派生对照索引
                </el-button>
              </div>
              <el-alert
                v-if="historyMatchReport && !historyMatchReport.amountsVisible"
                class="mb-12"
                type="info"
                :closable="false"
                title="当前角色不含工资查看权限（payroll.view），历史工资金额列已按权限脱敏隐藏。"
              />
              <el-alert
                v-if="historyMatchReport && !historyMatchReport.hasConfirmedIdentityHash && historyMatchReport.items.length > 0"
                class="mb-12"
                type="warning"
                :closable="false"
                title="该人员尚未登记确认身份哈希，以下仅按历史姓名与任期展示候选对照（标注待核，不会自动绑定）。"
              />
              <el-table v-if="historyMatchReport" v-loading="historyMatchLoading" :data="historyMatchReport.items" size="small">
                <el-table-column prop="period" label="期间" width="75" />
                <el-table-column prop="category" label="类别" width="85" />
                <el-table-column label="来源/封存" width="105">
                  <template #default="{ row }">
                    <el-tag size="small" :type="row.snapshotSource === 'local' ? 'success' : 'info'">
                      {{ row.snapshotSource === 'local' ? '本地' : '一体化' }}{{ row.sealed ? '·封存' : '' }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column label="岗位/薪级" width="120">
                  <template #default="{ row }">{{ formatCents(row.postSalaryCents) }} / {{ formatCents(row.gradeSalaryCents) }}</template>
                </el-table-column>
                <el-table-column label="应发" width="85">
                  <template #default="{ row }">{{ formatCents(row.grossPayCents) }}</template>
                </el-table-column>
                <el-table-column label="对照状态" width="90">
                  <template #default="{ row }">
                    <el-tag
                      size="small"
                      :type="row.matchStatus === 'matched' ? 'success' : row.matchStatus === 'diff' ? 'danger' : 'warning'"
                    >
                      {{ row.matchStatus === 'matched' ? '一致' : row.matchStatus === 'diff' ? '差异' : row.matchStatus === 'pending_review' ? '待核' : '无事件' }}
                    </el-tag>
                  </template>
                </el-table-column>
              </el-table>
            </template>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="4. 原件盘点与离线备份" name="backup">
        <div v-if="!canExport" class="archive-empty">当前角色无原件盘点与离线档案备份权限（需 archive.export）。</div>
        <template v-else>
          <div class="archive-toolbar mb-12">
            <el-button :loading="backupBusy" @click="handleAuditOriginals">核验原件完整性与孤件盘点</el-button>
            <el-button type="primary" :loading="backupBusy" @click="handleExportOfflineBackup">导出独立离线档案包（.ljarchive）</el-button>
            <el-button type="warning" plain :loading="backupBusy" @click="handleRestoreOfflineBackup('fresh-directory')">换机空目录恢复</el-button>
            <el-button type="danger" plain :loading="backupBusy" @click="handleRestoreOfflineBackup('replace-archive-only')">同校回灌档案（不动工资）</el-button>
          </div>
          <el-descriptions v-if="auditSummary" :column="3" border size="small">
            <el-descriptions-item label="状态">
              <el-tag :type="auditSummary.healthy ? 'success' : 'danger'">{{ auditSummary.healthy ? '健康' : '存在异常' }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="库登记原件">{{ auditSummary.totalDbFiles }}</el-descriptions-item>
            <el-descriptions-item label="核验通过">{{ auditSummary.verifiedCount }}</el-descriptions-item>
            <el-descriptions-item label="缺失原件">{{ auditSummary.missingCount }}</el-descriptions-item>
            <el-descriptions-item label="哈希损坏">{{ auditSummary.corruptedCount }}</el-descriptions-item>
            <el-descriptions-item label="磁盘孤件 / 暂存残留">{{ auditSummary.orphanCount }} / {{ auditSummary.stagingLeftoverCount }}</el-descriptions-item>
          </el-descriptions>
        </template>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="originalZoomOpen" title="档案原件放大对照（正立视图 + 行高亮）" width="90%">
      <div v-if="originalPreview" class="original-stage">
        <img :src="orientedOriginalUrl || originalPreview.dataUrl" alt="档案原件放大" style="width: 100%; height: auto; display: block" />
        <svg
          v-if="activeLayoutMeta && overlayBands.length"
          class="original-overlay"
          :viewBox="`0 0 ${activeLayoutMeta.width} ${activeLayoutMeta.height}`"
          preserveAspectRatio="none"
        >
          <rect
            v-for="box in overlayBands"
            :key="box.rowId"
            :x="box.x"
            :y="box.y"
            :width="box.width"
            :height="box.height"
            :class="{
              'band-active': box.active,
              'band-warn': !box.active && box.warn,
              'band-voided': box.voided
            }"
            @click.stop="activeRowId = box.rowId"
          />
        </svg>
      </div>
    </el-dialog>

    <el-dialog v-model="candidateDialogVisible" title="从本机工资表一键批量建档（自动写入身份哈希）" width="760px">
      <p class="hint" style="margin-top: 0">
        仅只读本机在职/退休/其他与历史工资记录，绝不修改工资表；已建档人员自动跳过，未建档人员勾选确认后批量入库并同步登记身份哈希。
      </p>
      <el-table
        v-loading="candidateLoading"
        :data="salaryCandidates"
        size="small"
        max-height="420"
        @selection-change="handleCandidateSelectionChange"
      >
        <el-table-column type="selection" width="44" :selectable="(r: ArchiveSalaryCandidatePerson) => !r.alreadyInArchive" />
        <el-table-column prop="name" label="姓名" width="95" />
        <el-table-column prop="identityMask" label="证件脱敏" width="150" />
        <el-table-column prop="sourceLabel" label="来源" width="90" />
        <el-table-column label="建议档案号" width="130">
          <template #default="{ row }">
            <el-input v-model="row.suggestedArchiveNo" size="small" :disabled="row.alreadyInArchive" />
          </template>
        </el-table-column>
        <el-table-column label="起任月" width="105">
          <template #default="{ row }">
            <el-input v-model.number="row.suggestedFirstMonth" size="small" :disabled="row.alreadyInArchive" />
          </template>
        </el-table-column>
        <el-table-column label="状态" width="85">
          <template #default="{ row }">
            <el-tag size="small" :type="row.alreadyInArchive ? 'info' : 'success'">
              {{ row.alreadyInArchive ? '已建档' : '待建档' }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="candidateDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="candidateSubmitting" @click="handleBatchCreatePeople">
          确认批量建档（已选 {{ selectedCandidateKeys.length }} 人）
        </el-button>
      </template>
    </el-dialog>
  </main>
</template>

<style scoped>
.archive-page { flex: 1; display: flex; flex-direction: column; padding: 16px 20px; overflow: auto; background: #f8fafc; }
.archive-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; }
.archive-header h2 { margin: 0; font-size: 18px; color: #0f172a; }
.archive-subtitle { margin: 4px 0 0; font-size: 12px; color: #64748b; }
.archive-header-actions { display: flex; gap: 8px; }
.archive-stats { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.stat-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; display: flex; flex-direction: column; }
.stat-label { font-size: 12px; color: #64748b; }
.stat-card strong { font-size: 18px; color: #0f172a; margin-top: 2px; }
.archive-tabs { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; flex: 1; }
.archive-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mb-12 { margin-bottom: 12px; }
.archive-split { display: grid; grid-template-columns: 1fr 1.2fr; gap: 16px; }
.archive-panel { border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; background: #fff; }
.archive-panel h4 { margin: 0 0 10px; font-size: 14px; color: #1e293b; }
.panel-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.original-box { text-align: center; }
.original-stage { position: relative; display: inline-block; max-width: 100%; }
.original-img { max-width: 100%; max-height: 480px; display: block; border: 1px solid #cbd5e1; cursor: zoom-in; }
.original-overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: auto; }
.original-overlay rect { fill: transparent; stroke: transparent; stroke-width: 2; cursor: pointer; }
.original-overlay rect.band-warn { stroke: #f59e0b; stroke-dasharray: 6 4; fill: rgba(245, 158, 11, 0.08); }
.original-overlay rect.band-active { stroke: #ef4444; stroke-width: 4; fill: rgba(239, 68, 68, 0.14); }
.original-overlay rect.band-voided { stroke: #94a3b8; stroke-dasharray: 4 4; fill: rgba(148, 163, 184, 0.2); }
.hint { font-size: 12px; color: #64748b; margin-top: 6px; }
.row-card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; margin-bottom: 8px; background: #f8fafc; cursor: pointer; }
.row-card-active { border-color: #ef4444; background: #fff5f5; }
.row-card-voided { opacity: 0.72; text-decoration: line-through; }
.row-card-head { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.field-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
.field-chip { font-size: 11px; background: #fff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 2px 6px; color: #0f172a; }
.field-chip em { font-style: normal; color: #64748b; margin-right: 4px; }
.edit-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; width: 100%; margin-bottom: 8px; }
.edit-cell { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: #475569; }
.row-meta { font-size: 12px; color: #334155; margin-bottom: 4px; }
.row-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 6px; }
.bind-box { display: flex; gap: 8px; align-items: center; margin-top: 10px; padding: 8px; background: #eff6ff; border-radius: 6px; font-size: 12px; }
.person-form, .event-form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.archive-empty { padding: 32px; text-align: center; color: #94a3b8; font-size: 13px; }
</style>
