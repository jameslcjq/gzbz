<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Edit, Plus, Printer, Refresh, Search, Upload } from '@element-plus/icons-vue'
import type { ImportWatcherStatus, MonthlyPayrollPrintSettings, PrinterSummary, SalaryPrintPaper } from '@shared/types'
import SystemPrintFontSelect from './SystemPrintFontSelect.vue'
import { getRecommendedReportPrintProfile, getReportPrintProfile, normalizeReportPrintProfile, reportPrintProfileKey, type ReportPrintProfile } from '@shared/reportPrintSettings'
import { saveMonthlyPrintSettingsPatch } from '../printing/printSettings'
import type {
  TemporaryPayrollLedger,
  TemporaryPayrollLedgerPeriod,
  TemporaryPayrollLedgerRowInput
} from '@shared/temporaryPayrollLedger'
import type { TemporaryPayrollReportRequest } from '@shared/temporaryPayrollReport'
import type { CoverageFlagKey } from '@shared/temporaryPayroll'
import { watchSyncDataRefresh } from '../syncDataRefresh'
import {
  buildTemporaryPayrollImportConfirmation,
  cloneTemporaryPayrollRow,
  computeTemporaryPayrollLedgerRowTotals,
  createTemporaryPayrollDraft,
  filterTemporaryPayrollRows,
  newTemporaryPayrollRow,
  setTemporaryPayrollAmount,
  summarizeTemporaryPayrollLedger,
  temporaryAmountColumns,
  temporaryCoverageColumns,
  temporaryEarningColumns,
  temporaryEmployerColumns,
  temporaryFundingColumns,
  temporaryFundingGroups,
  temporaryPayrollAmount,
  temporaryPayrollDraftSignature,
  temporaryPayrollFieldLabel,
  temporaryPayrollMoney,
  temporaryPayrollPersonChanges,
  temporaryPayrollRowSourceLabel,
  temporaryPayrollStatusLabel,
  temporaryPayrollTotalText,
  temporaryPayrollValueText,
  temporaryPersonalColumns,
  temporaryProfileColumns,
  type TemporaryPayrollAmountColumn
} from '../temporary-payroll/temporaryPayrollPresentation'

const props = withDefaults(defineProps<{
  importWatcher?: ImportWatcherStatus | null
  active?: boolean
  canEdit?: boolean
  canExport?: boolean
  refreshKey?: number
}>(), { importWatcher: null, active: true, canEdit: true, canExport: true, refreshKey: 0 })
const emit = defineEmits<{ (event: 'changed'): void }>()

const now = new Date()
const selectedPeriod = ref(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'))
const selectedVersion = ref<number | 'current'>('current')
const periods = ref<TemporaryPayrollLedgerPeriod[]>([])
const ledger = ref<TemporaryPayrollLedger | null>(null)
const draft = ref(createTemporaryPayrollDraft())
const savedSignature = ref(temporaryPayrollDraftSignature(draft.value))
const loading = ref(false)
const saving = ref(false)
const importing = ref(false)
const loadError = ref('')
const saveError = ref('')
const incomingChanges = ref(false)
const keyword = ref('')
const showEmployer = ref(true)
const fundingExpanded = ref<string[]>([])
let loadSequence = 0

const editorVisible = ref(false)
const editorRow = ref<TemporaryPayrollLedgerRowInput | null>(null)
const editorOriginalSignature = ref('')
const editingRowIndex = ref<number | null>(null)
const savePreviewVisible = ref(false)
const previewVisible = ref(false)
const previewHtml = ref('')
const previewWarnings = ref<string[]>([])
const previewLoading = ref(false)
const previewError = ref('')
const includeEmployerInOutput = ref(false)
const outputBusy = ref(false)
const printerName = ref('')
const printers = ref<PrinterSummary[]>([])
const outputPaper = ref<SalaryPrintPaper>('a4')
const printPreferences = ref<Partial<MonthlyPayrollPrintSettings>>({})
const printOptionsLoading = ref(false)
const outputPrintProfile = computed(() => getReportPrintProfile(
  printPreferences.value, 'temporary-payroll', outputPaper.value, printerName.value
))
let printPreferenceSaveId = 0
let printOptionsSequence = 0
const lastExportPath = ref('')
let previewSequence = 0

const dirty = computed(() => temporaryPayrollDraftSignature(draft.value) !== savedSignature.value)
const editorDirty = computed(() => editorVisible.value && editorRow.value !== null &&
  JSON.stringify(editorRow.value) !== editorOriginalSignature.value)
const hasUnsavedChanges = computed(() => dirty.value || editorDirty.value)
const mutating = computed(() => saving.value || importing.value || outputBusy.value)
const readOnlyReason = computed(() => {
  if (!props.canEdit) return '当前账号仅可查看临时工资。'
  if (!ledger.value) return '请先读取月份。'
  return ledger.value.readOnlyReason || (!ledger.value.isCurrent ? '这是保留的旧版本，只能查看和输出。' : '')
})
const editable = computed(() => Boolean(ledger.value) && !readOnlyReason.value && !mutating.value && !loading.value)
const filteredRows = computed(() => filterTemporaryPayrollRows(draft.value.rows, keyword.value))
const allTotals = computed(() => summarizeTemporaryPayrollLedger(draft.value.rows))
const filteredTotals = computed(() => summarizeTemporaryPayrollLedger(filteredRows.value))
const originalTotals = computed(() => summarizeTemporaryPayrollLedger(ledger.value?.rows ?? []))
const personChanges = computed(() => temporaryPayrollPersonChanges(ledger.value?.rows ?? [], draft.value.rows))
const addedCount = computed(() => personChanges.value.filter((person) => person.kind === 'added').length)
const removedCount = computed(() => personChanges.value.filter((person) => person.kind === 'removed').length)
const changedCount = computed(() => personChanges.value.filter((person) => person.kind === 'changed').length)
const fundingChanges = computed(() => temporaryFundingGroups.flatMap((group) =>
  temporaryFundingColumns.flatMap((column) => {
    const before = ledger.value?.funding[group.key][column.key] ?? ''
    const after = draft.value.funding[group.key][column.key]
    return before === after ? [] : [{ label: group.label + ' · ' + column.label, before, after }]
  })
))
const importFileName = computed(() => props.importWatcher?.monthlyPayroll?.temporaryPayrollWorkbookName ?? '')
const savedRowsByIndex = computed(() => new Map((ledger.value?.rows ?? []).map((row) => [row.rowIndex, row])))
const versionLabel = computed(() => ledger.value?.importVersion
  ? '第 ' + ledger.value.importVersion + ' 版' + (ledger.value.isCurrent ? ' · 当前版本' : ' · 历史版本')
  : '尚未保存')
const outputEnabled = computed(() => Boolean(ledger.value?.importVersion) && !hasUnsavedChanges.value &&
  !loading.value && !saving.value && !importing.value && !outputBusy.value)
const editorTotals = computed(() => editorRow.value ? computeTemporaryPayrollLedgerRowTotals(editorRow.value) : null)

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function dialogCancelled(error: unknown): boolean {
  return error === 'cancel' || error === 'close'
}

function installLedger(value: TemporaryPayrollLedger): void {
  ledger.value = value
  draft.value = createTemporaryPayrollDraft(value)
  savedSignature.value = temporaryPayrollDraftSignature(draft.value)
  saveError.value = ''
  loadError.value = ''
  incomingChanges.value = false
  lastExportPath.value = ''
}

async function loadMonth(): Promise<void> {
  const sequence = ++loadSequence
  const period = selectedPeriod.value
  const version = selectedVersion.value
  loading.value = true
  loadError.value = ''
  try {
    const [nextPeriods, nextLedger] = await Promise.all([
      window.salaryApi.listTemporaryPayrollLedgerPeriods(),
      window.salaryApi.getTemporaryPayrollLedger({
        period,
        ...(version === 'current' ? {} : { version })
      })
    ])
    if (sequence !== loadSequence || period !== selectedPeriod.value || version !== selectedVersion.value) return
    if (nextLedger.period !== period || (version !== 'current' && nextLedger.importVersion !== version)) {
      throw new Error('读取的月份或版本不一致，请重新读取。')
    }
    periods.value = nextPeriods
    installLedger(nextLedger)
  } catch (error) {
    if (sequence === loadSequence) loadError.value = errorMessage(error, '读取临时工资失败')
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

function closePreviews(): void {
  previewSequence += 1
  previewVisible.value = false
  previewLoading.value = false
  previewHtml.value = ''
  savePreviewVisible.value = false
}

async function confirmLeave(action = '离开'): Promise<boolean> {
  if (mutating.value) {
    ElMessage.warning('正在保存或输出，请完成后再切换。')
    return false
  }
  if (hasUnsavedChanges.value) {
    try {
      await ElMessageBox.confirm(
        '临时工资还有未保存的修改。' + action + '会放弃这些修改，已保存的工资不受影响。',
        action + '前请确认',
        { type: 'warning', confirmButtonText: '放弃修改并' + action, cancelButtonText: '继续编辑', distinguishCancelAndClose: true }
      )
    } catch (error) {
      if (!dialogCancelled(error)) ElMessage.error(errorMessage(error, '无法确认离开'))
      return false
    }
    draft.value = createTemporaryPayrollDraft(ledger.value)
    savedSignature.value = temporaryPayrollDraftSignature(draft.value)
  }
  editorVisible.value = false
  editorRow.value = null
  closePreviews()
  return true
}

defineExpose({ confirmLeave, hasUnsavedChanges })

async function changePeriod(value: string | null): Promise<void> {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || value === selectedPeriod.value) return
  if (!(await confirmLeave('切换月份'))) return
  selectedPeriod.value = value
  selectedVersion.value = 'current'
  keyword.value = ''
  ledger.value = null
  draft.value = createTemporaryPayrollDraft()
  savedSignature.value = temporaryPayrollDraftSignature(draft.value)
  await loadMonth()
}

async function changeVersion(value: number | 'current'): Promise<void> {
  if (value === selectedVersion.value || !(await confirmLeave('切换版本'))) return
  selectedVersion.value = value
  ledger.value = null
  draft.value = createTemporaryPayrollDraft()
  savedSignature.value = temporaryPayrollDraftSignature(draft.value)
  await loadMonth()
}

async function refreshMonth(): Promise<void> {
  if (!(await confirmLeave('重新读取'))) return
  await loadMonth()
}

async function refreshAfterChange(): Promise<void> {
  if (hasUnsavedChanges.value || editorVisible.value || mutating.value || previewVisible.value) {
    incomingChanges.value = true
    return
  }
  await loadMonth()
}

watchSyncDataRefresh(() => props.active, refreshAfterChange, (error) =>
  ElMessage.error(errorMessage(error, '刷新临时工资失败'))
)
watch(() => props.refreshKey, () => {
  if (props.active) void refreshAfterChange()
})
onMounted(() => {
  if (props.active) void loadMonth()
  window.addEventListener('beforeunload', preventUnsavedClose)
})
onBeforeUnmount(() => {
  loadSequence += 1
  previewSequence += 1
  window.removeEventListener('beforeunload', preventUnsavedClose)
})

function preventUnsavedClose(event: BeforeUnloadEvent): void {
  if (!hasUnsavedChanges.value && !mutating.value) return
  event.preventDefault()
  event.returnValue = ''
}

function openEditor(row?: TemporaryPayrollLedgerRowInput): void {
  if ((!row && !editable.value) || !ledger.value || mutating.value || loading.value) return
  editingRowIndex.value = row?.rowIndex ?? null
  editorRow.value = row
    ? cloneTemporaryPayrollRow(row)
    : newTemporaryPayrollRow([...(ledger.value?.rows ?? []), ...draft.value.rows])
  editorOriginalSignature.value = JSON.stringify(editorRow.value)
  editorVisible.value = true
}

async function closeEditor(done?: () => void): Promise<void> {
  if (editorDirty.value) {
    try {
      await ElMessageBox.confirm('此人的修改尚未加入本月工资，确定放弃吗？', '放弃人员修改', {
        confirmButtonText: '放弃修改', cancelButtonText: '继续编辑', type: 'warning', distinguishCancelAndClose: true
      })
    } catch (error) {
      if (!dialogCancelled(error)) ElMessage.error(errorMessage(error, '无法关闭编辑'))
      return
    }
  }
  editorVisible.value = false
  editorRow.value = null
  done?.()
}

function applyEditor(): void {
  const row = editorRow.value
  if (!row || !editable.value) return
  if (!row.name.trim()) {
    ElMessage.warning('请填写姓名。')
    return
  }
  for (const column of temporaryAmountColumns) {
    const value = temporaryPayrollAmount(row, column)
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      ElMessage.warning(column.label + '请填写有效的非负金额，未核实的金额可以留空。')
      return
    }
  }
  const next = cloneTemporaryPayrollRow(row)
  next.name = next.name.trim()
  if (editingRowIndex.value === null) draft.value.rows.push(next)
  else {
    const index = draft.value.rows.findIndex((item) => item.rowIndex === editingRowIndex.value)
    if (index < 0) {
      ElMessage.error('本月已没有这条记录，请重新读取后核对。')
      return
    }
    draft.value.rows[index] = next
  }
  editorVisible.value = false
  editorRow.value = null
  saveError.value = ''
}

async function removeRow(row: TemporaryPayrollLedgerRowInput): Promise<void> {
  if (!editable.value) return
  try {
    await ElMessageBox.confirm(
      '将从本月工资中移除“' + row.name + '”。保存前仍可重新读取放弃修改，已保存的旧版本会保留。',
      '移除人员',
      { type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消', distinguishCancelAndClose: true }
    )
    draft.value.rows = draft.value.rows.filter((item) => item.rowIndex !== row.rowIndex)
  } catch (error) {
    if (!dialogCancelled(error)) ElMessage.error(errorMessage(error, '移除人员失败'))
  }
}

function setEditorAmount(column: TemporaryPayrollAmountColumn, value: number | null | undefined): void {
  if (editorRow.value) setTemporaryPayrollAmount(editorRow.value, column, value)
}

function coverageValue(key: CoverageFlagKey): string {
  const value = editorRow.value?.coverage[key]
  return value === true ? 'yes' : value === false ? 'no' : 'unknown'
}

function setCoverage(key: CoverageFlagKey, value: string): void {
  if (editorRow.value) editorRow.value.coverage[key] = value === 'yes' ? true : value === 'no' ? false : null
}

function setBase(key: CoverageFlagKey, value: number | null | undefined): void {
  if (editorRow.value) editorRow.value.bases[key] = value ?? null
}

function beginSave(): void {
  if (!editable.value || editorVisible.value || (!dirty.value && ledger.value?.importVersion !== 0)) return
  saveError.value = ''
  savePreviewVisible.value = true
}

async function confirmSave(): Promise<void> {
  const current = ledger.value
  if (!current || !editable.value) return
  saving.value = true
  saveError.value = ''
  try {
    const next = await window.salaryApi.saveTemporaryPayrollLedger({
      period: current.period,
      expectedVersion: current.importVersion,
      rows: draft.value.rows.map(cloneTemporaryPayrollRow),
      funding: {
        salary: { ...draft.value.funding.salary },
        insurance: { ...draft.value.funding.insurance },
        housing: { ...draft.value.funding.housing }
      },
      remark: draft.value.remark
    })
    selectedVersion.value = 'current'
    installLedger(next)
    savePreviewVisible.value = false
    emit('changed')
    ElMessage.success('已保存 ' + next.period + ' 第 ' + next.importVersion + ' 版临时工资，旧版本保留。')
    try {
      periods.value = await window.salaryApi.listTemporaryPayrollLedgerPeriods()
    } catch (error) {
      loadError.value = '工资已保存，月份列表刷新失败：' + errorMessage(error, '请稍后重新读取')
    }
  } catch (error) {
    saveError.value = '保存未完成，您的编辑已保留。' + errorMessage(error, '请核对后重试。')
  } finally {
    saving.value = false
  }
}

async function importWorkbook(): Promise<void> {
  if (!editable.value || !importFileName.value || !(await confirmLeave('导入新工资表'))) return
  const fileName = importFileName.value
  const period = selectedPeriod.value
  importing.value = true
  try {
    const preview = await window.salaryApi.previewTemporaryPayrollImport(fileName, period)
    if (preview.blockers.length) {
      await ElMessageBox.alert(
        h('div', { style: { whiteSpace: 'pre-wrap', maxHeight: '55vh', overflow: 'auto' } }, buildTemporaryPayrollImportConfirmation(preview)),
        '临时工资尚不能导入', { type: 'error', confirmButtonText: '返回核对' }
      )
      return
    }
    await ElMessageBox.confirm(
      h('div', { style: { whiteSpace: 'pre-wrap', maxHeight: '55vh', overflow: 'auto' } }, buildTemporaryPayrollImportConfirmation(preview)),
      preview.hasManualEdits ? '整月替换人工修改，请确认' : '确认临时工资导入',
      {
        type: preview.hasManualEdits ? 'warning' : 'info',
        confirmButtonText: preview.existingVersion ? '整月替换，保留旧版' : '确认导入',
        cancelButtonText: '取消', distinguishCancelAndClose: true
      }
    )
    const result = await window.salaryApi.commitTemporaryPayrollImport(fileName, period, {
      expectedVersion: preview.existingVersion,
      sourceContentHash: preview.sourceContentHash,
      confirmReplaceManualEdits: preview.hasManualEdits
    })
    selectedVersion.value = 'current'
    emit('changed')
    ElMessage.success('已导入 ' + result.period + ' 第 ' + result.importVersion + ' 版临时工资。')
    await loadMonth()
  } catch (error) {
    if (!dialogCancelled(error)) ElMessage.error(errorMessage(error, '临时工资导入失败'))
  } finally {
    importing.value = false
  }
}

function outputRequest(): TemporaryPayrollReportRequest | null {
  if (!ledger.value?.importVersion || hasUnsavedChanges.value) {
    ElMessage.warning('请先保存本月工资，再预览或输出。')
    return null
  }
  return {
    period: ledger.value.period,
    version: ledger.value.importVersion,
    includeEmployer: includeEmployerInOutput.value,
    requireCurrent: ledger.value.isCurrent,
    paper: outputPaper.value,
    layout: { ...outputPrintProfile.value },
    ...(printerName.value ? { printerName: printerName.value } : {})
  }
}

async function refreshPreview(): Promise<void> {
  const request = outputRequest()
  if (!request) return
  const sequence = ++previewSequence
  previewLoading.value = true
  previewError.value = ''
  previewHtml.value = ''
  try {
    const result = await window.salaryApi.getTemporaryPayrollReportHtml(request)
    if (sequence !== previewSequence || !previewVisible.value) return
    if (result.period !== request.period || result.version !== request.version ||
        result.includeEmployer !== request.includeEmployer) throw new Error('预览的月份或显示范围不一致，请重新预览。')
    previewHtml.value = result.html
    previewWarnings.value = result.warnings
  } catch (error) {
    if (sequence === previewSequence) previewError.value = errorMessage(error, '生成打印预览失败')
  } finally {
    if (sequence === previewSequence) previewLoading.value = false
  }
}

async function openPreview(): Promise<void> {
  if (!outputEnabled.value) return
  const sequence = ++printOptionsSequence
  previewVisible.value = true
  previewSequence += 1
  previewHtml.value = ''
  previewWarnings.value = []
  printOptionsLoading.value = true
  previewError.value = ''
  try {
    const [printerResult, settings] = await Promise.all([
      window.salaryApi.listPrinters().then((value) => ({ value }), () => ({ value: [] as PrinterSummary[] })),
      window.salaryApi.getMonthlyPayrollPrintSettings()
    ])
    if (sequence !== printOptionsSequence || !previewVisible.value) return
    printers.value = printerResult.value
    printPreferences.value = settings
    printerName.value = settings.temporaryPayrollPrinterName ?? ''
    outputPaper.value = settings.temporaryPayrollPaper === 'small' ? 'small' : 'a4'
    await nextTick()
    await refreshPreview()
  } catch (error) {
    if (sequence === printOptionsSequence) previewError.value = errorMessage(error, '读取本机打印设置失败，请关闭后重试')
  } finally {
    if (sequence === printOptionsSequence) printOptionsLoading.value = false
  }
}

async function saveTemporaryPrintSelection(): Promise<void> {
  const sequence = ++printPreferenceSaveId
  try {
    const saved = await saveMonthlyPrintSettingsPatch({
      temporaryPayrollPrinterName: printerName.value, temporaryPayrollPaper: outputPaper.value
    })
    if (sequence === printPreferenceSaveId) printPreferences.value = saved
  } catch (error) {
    ElMessage.error(errorMessage(error, '临时工资打印设置未保存，请重试'))
  }
}

async function updateTemporaryPrintProfile(patch: Partial<ReportPrintProfile>): Promise<void> {
  if (Object.values(patch).some((value) => typeof value === 'number' && !Number.isFinite(value))) return
  const sequence = ++printPreferenceSaveId
  const profile = normalizeReportPrintProfile({ ...outputPrintProfile.value, ...patch })
  const key = reportPrintProfileKey(printerName.value, 'temporary-payroll', outputPaper.value)
  printPreferences.value = {
    ...printPreferences.value, reportProfiles: { ...printPreferences.value.reportProfiles, [key]: profile }
  }
  try {
    const saved = await saveMonthlyPrintSettingsPatch({
      temporaryPayrollPrinterName: printerName.value, temporaryPayrollPaper: outputPaper.value,
      reportProfiles: { [key]: profile }
    })
    if (sequence === printPreferenceSaveId) printPreferences.value = saved
  } catch (error) {
    ElMessage.error(errorMessage(error, '本次排版已预览，但设置未保存，请重试'))
  }
}

watch(() => [includeEmployerInOutput.value, outputPaper.value, printerName.value, JSON.stringify(outputPrintProfile.value)], () => {
  if (previewVisible.value && !printOptionsLoading.value) void refreshPreview()
})
watch(previewVisible, (visible) => {
  if (!visible) {
    previewSequence += 1
    printOptionsSequence += 1
    printOptionsLoading.value = false
    previewHtml.value = ''
    previewLoading.value = false
  }
})

async function exportReport(kind: 'excel' | 'pdf'): Promise<void> {
  if (!props.canExport || printOptionsLoading.value) return
  const request = outputRequest()
  if (!request || outputBusy.value || previewLoading.value) return
  outputBusy.value = true
  try {
    const result = kind === 'excel'
      ? await window.salaryApi.exportTemporaryPayrollReportExcel(request)
      : await window.salaryApi.exportTemporaryPayrollReportPdf(request)
    lastExportPath.value = result.filePath
    ElMessage.success('已导出到数据输出文件夹。')
  } catch (error) {
    ElMessage.error(errorMessage(error, '导出临时工资失败'))
  } finally {
    outputBusy.value = false
  }
}

async function printReport(): Promise<void> {
  if (!props.canExport || printOptionsLoading.value) return
  const request = outputRequest()
  if (!request || outputBusy.value || previewLoading.value) return
  outputBusy.value = true
  try {
    const result = await window.salaryApi.printTemporaryPayrollReport(request)
    if (!result.cancelled) ElMessage.success('临时工资已发送打印。')
  } catch (error) {
    ElMessage.error(errorMessage(error, '打印临时工资失败'))
  } finally {
    outputBusy.value = false
  }
}

async function openExport(): Promise<void> {
  if (!lastExportPath.value) return
  try {
    const result = await window.salaryApi.openLocalPath(lastExportPath.value)
    if (result) ElMessage.error(result)
  } catch (error) {
    ElMessage.error(errorMessage(error, '打开导出文件失败'))
  }
}
</script>

<template>
  <section class="temporary-payroll-page" data-testid="temporary-payroll-page">
    <header class="ledger-header">
      <div>
        <h2>临时工资 <el-tag v-if="dirty" type="warning" size="small">有未保存修改</el-tag></h2>
        <p>{{ ledger?.unitName || '按月管理临时人员工资' }}<span v-if="ledger"> · {{ versionLabel }}</span></p>
      </div>
      <div class="ledger-period-controls">
        <label>工资月份</label>
        <el-date-picker
          :model-value="selectedPeriod" type="month" value-format="YYYY-MM" format="YYYY年MM月"
          :clearable="false" :disabled="mutating" data-testid="ledger-month"
          @update:model-value="changePeriod"
        />
        <el-select
          :model-value="selectedPeriod" placeholder="已保存月份" :disabled="mutating"
          class="saved-period-select" data-testid="ledger-saved-month" @change="changePeriod"
        >
          <el-option v-for="period in periods" :key="period.period" :label="period.period + ' · ' + period.peopleCount + '人'" :value="period.period" />
        </el-select>
        <el-select
          :model-value="selectedVersion" :disabled="mutating || !ledger" data-testid="ledger-version"
          @change="changeVersion"
        >
          <el-option label="当前版本" value="current" />
          <el-option
            v-for="version in ledger?.versions ?? []" :key="version.importVersion" :value="version.importVersion"
            :label="'第 ' + version.importVersion + ' 版 · ' + (version.versionSource === 'manual' ? '人工维护' : '工资表导入') + (version.isCurrent ? '（当前）' : '')"
          />
        </el-select>
      </div>
    </header>

    <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" show-icon />
    <el-alert v-if="readOnlyReason && ledger" :title="readOnlyReason" type="info" :closable="false" show-icon />
    <el-alert
      v-if="incomingChanges" title="收到数据更新。当前编辑已保留，保存时会再次核对本月是否已经变化。"
      type="warning" :closable="false" show-icon
    />
    <el-alert v-if="saveError && !savePreviewVisible" :title="saveError" type="error" :closable="false" show-icon />

    <div class="ledger-toolbar">
      <el-input v-model="keyword" :prefix-icon="Search" clearable placeholder="搜索姓名、证件号码、部门或账号" data-testid="ledger-search" />
      <el-button :icon="Plus" :disabled="!editable" data-testid="ledger-add" @click="openEditor()">新增人员</el-button>
      <el-button type="primary" :disabled="!editable || editorVisible || (!dirty && ledger?.importVersion !== 0)" data-testid="ledger-save" @click="beginSave">保存本月</el-button>
      <el-button :icon="Refresh" :loading="loading" :disabled="mutating" data-testid="ledger-refresh" @click="refreshMonth">重新读取</el-button>
      <el-button :icon="Upload" :loading="importing" :disabled="!editable || !importFileName" data-testid="ledger-import" @click="importWorkbook">导入工资表</el-button>
      <el-button :icon="Printer" :disabled="!outputEnabled" data-testid="ledger-preview" @click="openPreview">预览与输出</el-button>
      <el-checkbox v-model="showEmployer" data-testid="ledger-show-employer">展开单位承担</el-checkbox>
    </div>
    <div class="ledger-hint">
      <span>空白金额显示“未填”；确认未发生的项目请填 0。单位承担不扣减个人实发。</span>
      <span v-if="ledger">状态：{{ temporaryPayrollStatusLabel(ledger.status) }}</span>
      <span v-if="importFileName" :title="importFileName">待导入：{{ importFileName }}</span>
      <span v-else>导入文件请放入本机数据导入文件夹。</span>
    </div>

    <div class="ledger-total-row" data-testid="ledger-month-totals">
      <strong>全月合计 · {{ allTotals.peopleCount }} 人 / {{ allTotals.rowCount }} 行</strong>
      <span>应发 <b>{{ temporaryPayrollTotalText(allTotals.grossPay, allTotals.complete.grossPay) }}</b></span>
      <span>个人代扣 <b>{{ temporaryPayrollTotalText(allTotals.deductionTotal, allTotals.complete.deductionTotal) }}</b></span>
      <span>实发 <b>{{ temporaryPayrollTotalText(allTotals.netPay, allTotals.complete.netPay) }}</b></span>
      <span>单位承担 <b>{{ temporaryPayrollTotalText(allTotals.employerTotal, allTotals.complete.employerTotal) }}</b></span>
    </div>
    <div v-if="keyword.trim()" class="ledger-total-row filtered" data-testid="ledger-filtered-totals">
      <strong>当前筛选 · {{ filteredTotals.peopleCount }} 人 / {{ filteredRows.length }} 行</strong>
      <span>应发 {{ temporaryPayrollTotalText(filteredTotals.grossPay, filteredTotals.complete.grossPay) }}</span>
      <span>个人代扣 {{ temporaryPayrollTotalText(filteredTotals.deductionTotal, filteredTotals.complete.deductionTotal) }}</span>
      <span>实发 {{ temporaryPayrollTotalText(filteredTotals.netPay, filteredTotals.complete.netPay) }}</span>
      <span>单位承担 {{ temporaryPayrollTotalText(filteredTotals.employerTotal, filteredTotals.complete.employerTotal) }}</span>
    </div>
    <p v-if="allTotals.missingAmountCount" class="missing-amount-note">还有 {{ allTotals.missingAmountCount }} 个金额未填，相关合计仅为已填金额小计，可先保存后继续核实。</p>

    <div class="ledger-table-wrap" v-loading="loading">
      <el-table :data="filteredRows" row-key="rowIndex" border stripe height="100%" empty-text="本月暂无人员。可新增人员或导入本月工资表。" data-testid="ledger-table">
        <el-table-column type="index" label="序号" width="58" fixed="left" />
        <el-table-column prop="name" label="姓名" width="110" fixed="left" />
        <el-table-column prop="idCard" label="证件号码" width="175" />
        <el-table-column prop="department" label="部门或年级" width="130" />
        <el-table-column prop="jobTitle" label="工作岗位" width="120" />
        <el-table-column label="工资收入">
          <el-table-column v-for="column in temporaryEarningColumns" :key="column.key" :label="column.label" width="116" align="right">
            <template #default="{ row }"><span :class="{ 'amount-unknown': temporaryPayrollAmount(row, column) === null }" :title="temporaryPayrollRowSourceLabel(row, column, savedRowsByIndex.get(row.rowIndex))">{{ temporaryPayrollMoney(temporaryPayrollAmount(row, column)) }}</span></template>
          </el-table-column>
          <el-table-column label="应发合计" width="166" align="right">
            <template #default="{ row }">{{ temporaryPayrollTotalText(computeTemporaryPayrollLedgerRowTotals(row).grossPay, computeTemporaryPayrollLedgerRowTotals(row).complete.grossPay) }}</template>
          </el-table-column>
        </el-table-column>
        <el-table-column label="个人代扣">
          <el-table-column v-for="column in temporaryPersonalColumns" :key="column.key" :label="column.label" width="120" align="right">
            <template #default="{ row }"><span :class="{ 'amount-unknown': temporaryPayrollAmount(row, column) === null }" :title="temporaryPayrollRowSourceLabel(row, column, savedRowsByIndex.get(row.rowIndex))">{{ temporaryPayrollMoney(temporaryPayrollAmount(row, column)) }}</span></template>
          </el-table-column>
          <el-table-column label="代扣合计" width="166" align="right">
            <template #default="{ row }">{{ temporaryPayrollTotalText(computeTemporaryPayrollLedgerRowTotals(row).deductionTotal, computeTemporaryPayrollLedgerRowTotals(row).complete.deductionTotal) }}</template>
          </el-table-column>
        </el-table-column>
        <el-table-column label="实发工资" width="166" align="right">
          <template #default="{ row }"><strong>{{ temporaryPayrollTotalText(computeTemporaryPayrollLedgerRowTotals(row).netPay, computeTemporaryPayrollLedgerRowTotals(row).complete.netPay) }}</strong></template>
        </el-table-column>
        <el-table-column v-if="showEmployer" label="单位承担（不扣个人实发）">
          <el-table-column v-for="column in temporaryEmployerColumns" :key="column.key" :label="column.label" width="125" align="right">
            <template #default="{ row }"><span :class="{ 'amount-unknown': temporaryPayrollAmount(row, column) === null }" :title="temporaryPayrollRowSourceLabel(row, column, savedRowsByIndex.get(row.rowIndex))">{{ temporaryPayrollMoney(temporaryPayrollAmount(row, column)) }}</span></template>
          </el-table-column>
          <el-table-column label="单位承担合计" width="166" align="right">
            <template #default="{ row }">{{ temporaryPayrollTotalText(computeTemporaryPayrollLedgerRowTotals(row).employerTotal, computeTemporaryPayrollLedgerRowTotals(row).complete.employerTotal) }}</template>
          </el-table-column>
        </el-table-column>
        <el-table-column prop="bankAccount" label="银行账号" width="180" />
        <el-table-column prop="remark" label="备注" width="180" />
        <el-table-column label="人员维护" width="132" fixed="right">
          <template #default="{ row }">
            <el-button text :icon="Edit" :disabled="mutating || loading" :data-testid="'ledger-edit-' + row.rowIndex" @click="openEditor(row)">{{ editable ? '编辑' : '详情' }}</el-button>
            <el-button text type="danger" :icon="Delete" :disabled="!editable" :data-testid="'ledger-delete-' + row.rowIndex" @click="removeRow(row)">移除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-collapse v-model="fundingExpanded" class="ledger-extra">
      <el-collapse-item title="本月资金归属与付款渠道" name="funding">
        <p>按已确认的业务依据填写；工资、社保、公积金各自保存。本页不会执行付款。</p>
        <div class="funding-grid">
          <section v-for="group in temporaryFundingGroups" :key="group.key">
            <h3>{{ group.label }}</h3>
            <el-form label-position="top" :disabled="!editable">
              <el-form-item v-for="column in temporaryFundingColumns" :key="column.key" :label="column.label">
                <el-input v-model="draft.funding[group.key][column.key]" :data-testid="'funding-' + group.key + '-' + column.key" placeholder="按本月实际依据填写" />
              </el-form-item>
            </el-form>
          </section>
        </div>
        <el-input v-model="draft.remark" :disabled="!editable" type="textarea" :rows="2" placeholder="本月备注或资金归属说明" data-testid="ledger-remark" />
      </el-collapse-item>
      <el-collapse-item v-if="ledger?.lastReconciliation" title="本版本最近一次核对" name="reconciliation">
        <p>核对对应第 {{ ledger.lastReconciliation.importVersion }} 版 · {{ ledger.lastReconciliation.checkedAt }} · {{ ledger.lastReconciliation.report.passed ? '核对通过' : '待核对' }}</p>
        <p>{{ ledger.lastReconciliation.note }}</p>
        <p v-if="ledger.lastReconciliation.report.ledgerAmounts">{{ ledger.lastReconciliation.report.ledgerAmounts.note }}</p>
        <ul v-if="ledger.lastReconciliation.report.blockers.length"><li v-for="reason in ledger.lastReconciliation.report.blockers" :key="reason">{{ reason }}</li></ul>
        <p>临时人员核对结果继续在工资报账中展示，不影响在职、退休、其他工资的月结。</p>
      </el-collapse-item>
    </el-collapse>

    <el-dialog :model-value="editorVisible && active" :title="!editable ? '本月人员详情' : editingRowIndex === null ? '新增本月人员' : '编辑本月人员'" width="min(1080px, 94vw)" :close-on-click-modal="false" :before-close="closeEditor" data-testid="ledger-editor" @update:model-value="editorVisible = $event">
      <template v-if="editorRow">
        <el-form label-position="top" class="editor-form" :disabled="!editable" data-testid="ledger-editor-form">
          <h3>人员与发放信息</h3>
          <div class="editor-grid">
            <el-form-item v-for="column in temporaryProfileColumns" :key="column.key" :label="column.label" :required="column.key === 'name'">
              <el-input v-model="editorRow[column.key]" :data-testid="'person-' + column.key" :placeholder="column.key === 'idCard' ? '选填；未填时按姓名核对' : ''" />
            </el-form-item>
          </div>
          <p class="editor-note">金额未核实可以留空；明确未发生请填 0。清空金额会恢复为“未填”。</p>
          <section v-for="group in [
            { key: 'earnings', title: '工资收入', columns: temporaryEarningColumns },
            { key: 'personal', title: '个人代扣', columns: temporaryPersonalColumns },
            { key: 'employer', title: '单位承担', columns: temporaryEmployerColumns }
          ]" :key="group.key">
            <h3>{{ group.title }}</h3>
            <div class="editor-grid">
              <el-form-item v-for="column in group.columns" :key="column.group + column.key" :label="column.label">
                <el-input-number
                  :model-value="temporaryPayrollAmount(editorRow, column) ?? undefined" :min="0" :precision="2"
                  :controls="false" placeholder="未填" :data-testid="'amount-' + column.group + '-' + column.key"
                  @update:model-value="(value: number | undefined) => setEditorAmount(column, value)"
                />
              </el-form-item>
            </div>
          </section>
          <h3>参保状态与基数</h3>
          <p class="editor-note">未注明、参保、未参保分别保留。基数只用于留存和差异诊断，不自动计算应缴金额。</p>
          <div class="coverage-grid">
            <div v-for="column in temporaryCoverageColumns" :key="column.key">
              <label>{{ column.label }}</label>
              <el-select :model-value="coverageValue(column.key)" :data-testid="'coverage-' + column.key" @change="(value: string) => setCoverage(column.key, value)">
                <el-option label="未注明" value="unknown" /><el-option label="参保" value="yes" /><el-option label="未参保" value="no" />
              </el-select>
              <el-input-number :model-value="editorRow.bases[column.key] ?? undefined" :min="0" :precision="2" :controls="false" placeholder="基数未填" :data-testid="'base-' + column.key" @update:model-value="(value: number | undefined) => setBase(column.key, value)" />
            </div>
          </div>
          <el-form-item label="备注"><el-input v-model="editorRow.remark" type="textarea" :rows="2" data-testid="person-remark" /></el-form-item>
        </el-form>
        <div v-if="editorTotals" class="editor-totals" data-testid="editor-totals">
          <span>应发 {{ temporaryPayrollTotalText(editorTotals.grossPay, editorTotals.complete.grossPay) }}</span>
          <span>个人代扣 {{ temporaryPayrollTotalText(editorTotals.deductionTotal, editorTotals.complete.deductionTotal) }}</span>
          <strong>实发 {{ temporaryPayrollTotalText(editorTotals.netPay, editorTotals.complete.netPay) }}</strong>
          <span>单位承担 {{ temporaryPayrollTotalText(editorTotals.employerTotal, editorTotals.complete.employerTotal) }}</span>
        </div>
      </template>
      <template #footer>
        <el-button @click="closeEditor()">取消</el-button>
        <el-button v-if="!readOnlyReason" type="primary" :disabled="!editable" data-testid="editor-apply" @click="applyEditor">加入本月修改</el-button>
      </template>
    </el-dialog>

    <el-dialog :model-value="savePreviewVisible && active" title="确认保存本月工资" width="min(960px, 94vw)" :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" data-testid="ledger-save-preview" @update:model-value="savePreviewVisible = $event">
      <p>{{ selectedPeriod }} · 新增 {{ addedCount }} 人，移除 {{ removedCount }} 人，修改 {{ changedCount }} 人。保存为新版本，旧版本保留。</p>
      <el-alert v-if="saveError" :title="saveError" type="error" :closable="false" show-icon />
      <table class="save-summary">
        <thead><tr><th>全月金额</th><th>保存前</th><th>本次保存</th></tr></thead>
        <tbody>
          <tr v-for="item in [
            { key: 'grossPay' as const, label: '应发' },
            { key: 'deductionTotal' as const, label: '个人代扣' },
            { key: 'netPay' as const, label: '实发' },
            { key: 'employerTotal' as const, label: '单位承担' }
          ]" :key="item.key">
            <th>{{ item.label }}</th><td>{{ temporaryPayrollTotalText(originalTotals[item.key], originalTotals.complete[item.key]) }}</td>
            <td>{{ temporaryPayrollTotalText(allTotals[item.key], allTotals.complete[item.key]) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="allTotals.missingAmountCount" class="missing-amount-note">{{ allTotals.missingAmountCount }} 个金额仍未填写，本次保留为空，不会当作 0。</p>
      <div class="save-change-list">
        <section v-for="person in personChanges" :key="person.kind + person.rowIndex">
          <strong>{{ { added: '新增', removed: '移除', changed: '修改' }[person.kind] }}：{{ person.name }}<span v-if="person.idCard">（{{ person.idCard }}）</span></strong>
          <div v-for="change in person.changes" :key="change.field">
            {{ temporaryPayrollFieldLabel(change.field) }}：{{ temporaryPayrollValueText(change.before) }} → {{ temporaryPayrollValueText(change.after) }}
          </div>
        </section>
        <p v-for="change in fundingChanges" :key="change.label">{{ change.label }}：{{ change.before || '未填' }} → {{ change.after || '未填' }}</p>
        <p v-if="draft.remark !== ledger?.remark">本月备注：{{ ledger?.remark || '未填' }} → {{ draft.remark || '未填' }}</p>
        <p v-if="!personChanges.length && !fundingChanges.length && draft.remark === ledger?.remark">保存本月空草稿。</p>
      </div>
      <template #footer>
        <el-button :disabled="saving" @click="savePreviewVisible = false">继续编辑</el-button>
        <el-button type="primary" :loading="saving" data-testid="ledger-confirm-save" @click="confirmSave">确认保存</el-button>
      </template>
    </el-dialog>

    <el-dialog :model-value="previewVisible && active" title="临时工资预览与输出" width="min(1440px, 96vw)" :close-on-click-modal="false" :close-on-press-escape="!outputBusy" :show-close="!outputBusy" class="temporary-output-dialog" data-testid="ledger-output-dialog" @update:model-value="previewVisible = $event">
      <div class="output-toolbar">
        <strong>{{ selectedPeriod }} · {{ versionLabel }} · 全月工资</strong>
        <el-checkbox v-model="includeEmployerInOutput" :disabled="outputBusy || printOptionsLoading" data-testid="output-include-employer">输出包含单位承担</el-checkbox>
        <el-select v-model="printerName" :disabled="outputBusy || printOptionsLoading" placeholder="系统打印对话框" @change="saveTemporaryPrintSelection">
          <el-option label="系统打印对话框" value="" />
          <el-option v-for="printer in printers" :key="printer.name" :label="printer.displayName || printer.name" :value="printer.name" />
        </el-select>
        <el-button :disabled="!canExport || outputBusy || printOptionsLoading || previewLoading || !previewHtml" data-testid="ledger-export-excel" @click="exportReport('excel')">导出 Excel</el-button>
        <el-button :disabled="!canExport || outputBusy || printOptionsLoading || previewLoading || !previewHtml" data-testid="ledger-export-pdf" @click="exportReport('pdf')">导出 PDF</el-button>
        <el-button type="primary" :icon="Printer" :loading="outputBusy" :disabled="!canExport || printOptionsLoading || previewLoading || !previewHtml" data-testid="ledger-print" @click="printReport">打印</el-button>
      </div>
      <div class="output-print-settings">
        <label><span>纸张规格</span><el-select v-model="outputPaper" size="small" :disabled="outputBusy || printOptionsLoading" data-testid="temporary-print-paper" @change="saveTemporaryPrintSelection">
          <el-option value="a4" label="A4 整页（横向）" /><el-option value="small" label="A4 裁剪版（210×130）" />
        </el-select></label>
        <label><span>最终缩放 %</span><el-input-number :model-value="outputPrintProfile.scalePercent" size="small" :min="10" :max="200" :step="0.1" :precision="1" :disabled="outputBusy || printOptionsLoading" data-testid="temporary-print-scale"
          @change="(value: number | undefined) => updateTemporaryPrintProfile({ scalePercent: Number(value) })" /></label>
        <label><span>横向偏移 mm</span><el-input-number :model-value="outputPrintProfile.offsetXmm" size="small" :min="-20" :max="20" :step="0.5" :precision="1" :disabled="outputBusy || printOptionsLoading"
          @change="(value: number | undefined) => updateTemporaryPrintProfile({ offsetXmm: Number(value) })" /></label>
        <label><span>纵向偏移 mm</span><el-input-number :model-value="outputPrintProfile.offsetYmm" size="small" :min="-20" :max="20" :step="0.5" :precision="1" :disabled="outputBusy || printOptionsLoading"
          @change="(value: number | undefined) => updateTemporaryPrintProfile({ offsetYmm: Number(value) })" /></label>
        <label class="output-font-select"><span>本机中文字体</span><SystemPrintFontSelect :model-value="outputPrintProfile.fontFamily" :disabled="outputBusy || printOptionsLoading" data-testid="temporary-print-font"
          @change="(fontFamily: string) => updateTemporaryPrintProfile({ fontFamily })" /></label>
        <el-button size="small" :disabled="outputBusy || printOptionsLoading" @click="updateTemporaryPrintProfile(getRecommendedReportPrintProfile('temporary-payroll', outputPaper))">恢复推荐值</el-button>
      </div>
      <p class="output-note">预览、打印和导出均使用已保存的这个版本及当前列选项。搜索不会缩减全月输出。</p>
      <p v-if="!canExport" class="output-note">当前账号可以查看预览；导出或打印需要工资导出权限。</p>
      <el-alert v-if="previewError" :title="previewError" type="error" :closable="false" show-icon />
      <ul v-if="previewWarnings.length" class="output-warnings"><li v-for="warning in previewWarnings" :key="warning">{{ warning }}</li></ul>
      <div v-loading="printOptionsLoading || previewLoading" class="output-preview">
        <iframe v-if="previewHtml" :srcdoc="previewHtml" sandbox="" title="临时工资打印预览" data-testid="ledger-print-frame" />
        <el-empty v-else :description="printOptionsLoading || previewLoading ? '正在生成预览' : '暂无预览，可关闭后重试'" />
      </div>
      <template #footer><el-button v-if="lastExportPath" @click="openExport">打开刚导出的文件</el-button><el-button :disabled="outputBusy || printOptionsLoading" @click="previewVisible = false">关闭</el-button></template>
    </el-dialog>
  </section>
</template>

<style scoped>
.temporary-payroll-page { display: flex; flex-direction: column; gap: 10px; min-height: 0; height: 100%; padding: 18px 20px 10px; overflow: auto; box-sizing: border-box; color: var(--text); }
.ledger-header { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.ledger-header h2 { margin: 0; font-size: 20px; }
.ledger-header p { margin: 6px 0 0; font-size: 13px; color: var(--text-3); }
.ledger-period-controls, .ledger-toolbar, .ledger-hint, .ledger-total-row, .output-toolbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.output-print-settings { display: grid; grid-template-columns: repeat(4, minmax(130px, 1fr)); gap: 10px; margin-top: 12px; align-items: end; }
.output-print-settings label { display: grid; gap: 5px; font-size: 12px; }
.output-print-settings .el-input-number { width: 100%; }
.output-print-settings .output-font-select { grid-column: span 3; }
.ledger-period-controls { font-size: 13px; }
.ledger-period-controls .el-select { width: 200px; }
.ledger-period-controls .saved-period-select { width: 172px; }
.ledger-period-controls :deep(.el-date-editor) { width: 160px; }
.ledger-toolbar { gap: 8px; }
.ledger-toolbar > .el-input { width: 290px; margin-right: 4px; }
.ledger-toolbar :deep(.el-button + .el-button) { margin-left: 0; }
.ledger-toolbar .el-checkbox { margin-left: auto; margin-right: 0; }
.ledger-hint { color: var(--text-3); font-size: 12px; justify-content: space-between; }
.ledger-hint span { overflow-wrap: anywhere; }
.ledger-total-row { padding: 11px 14px; border: 1px solid var(--border); background: var(--surface-2); font-size: 13px; gap: 12px 24px; border-radius: 6px; }
.ledger-total-row strong { color: var(--primary-text); }
.ledger-total-row b { font-variant-numeric: tabular-nums; }
.ledger-total-row.filtered { background: var(--surface); border-style: dashed; }
.missing-amount-note, .amount-unknown { color: #9a6700; }
.missing-amount-note { margin: 0; font-size: 12px; }
.ledger-table-wrap { flex: 1; min-height: 300px; overflow: hidden; }
.ledger-table-wrap :deep(.el-table) { font-size: 12px; }
.ledger-table-wrap :deep(.el-table__header-wrapper th) { background: var(--surface-2); }
.ledger-table-wrap :deep(.el-button) { padding: 5px; margin: 0; font-size: 12px; }
.ledger-extra { flex: none; }
.ledger-extra p { margin: 8px 0 12px; font-size: 13px; color: var(--text-3); }
.funding-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.funding-grid h3, .editor-form h3 { font-size: 14px; margin: 10px 0; }
.funding-grid .el-form-item { margin-bottom: 12px; }
.editor-form { max-height: 60vh; overflow-y: auto; padding: 0 8px 6px 0; }
.editor-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0 16px; }
.editor-grid .el-input-number { width: 100%; }
.editor-note, .output-note { color: var(--text-3); font-size: 12px; margin: 8px 0 12px; }
.coverage-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.coverage-grid > div { display: grid; gap: 6px; }
.coverage-grid .el-input-number { width: 100%; }
.editor-totals { display: flex; justify-content: space-between; gap: 12px; padding-top: 14px; flex-wrap: wrap; font-size: 13px; }
.save-summary { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
.save-summary th, .save-summary td { border: 1px solid var(--border); padding: 8px 12px; text-align: right; }
.save-summary th:first-child { text-align: left; }
.save-change-list { max-height: 38vh; overflow-y: auto; margin-top: 14px; }
.save-change-list section { padding: 10px 0; border-bottom: 1px solid var(--border); line-height: 1.8; font-size: 13px; }
.save-change-list section div { padding-left: 18px; overflow-wrap: anywhere; }
.output-toolbar .el-select { width: 200px; }
.output-warnings { max-height: 100px; overflow-y: auto; margin: 8px 0; color: #9a6700; font-size: 12px; }
.output-preview { height: 66vh; min-height: 300px; border: 1px solid var(--border); background: #e9edf2; }
.output-preview iframe { width: 100%; height: 100%; border: 0; background: white; }
@media (max-width: 1000px) {
  .editor-grid, .coverage-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .funding-grid { grid-template-columns: 1fr; gap: 8px; }
  .ledger-toolbar .el-checkbox { margin-left: 0; }
}
</style>
