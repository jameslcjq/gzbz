<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { watchSyncDataRefresh } from '@renderer/syncDataRefresh'
import PageTipsButton from '@renderer/components/PageTipsButton.vue'
import type {
  TravelApplication,
  TravelIntegrationStatus,
  TravelMissingBankRow,
  TravelReimbursementPackage,
  TravelReimbursementSubject,
  TravelSchoolSettings
} from '../../../../../../shared/travelReimbursement'
import {
  TRAVEL_REIMBURSEMENT_SUBJECTS,
  isTravelReimbursementSubject
} from '../../../../../../shared/travelReimbursement'
import {
  normalizeTravelEdit,
  type TravelEditInput,
  type TravelEditLineInput
} from '../../../../../../shared/travelLocalEdit'
import TravelReimbursementDocuments from './TravelReimbursementDocuments.vue'
import { saveBankAccountRows } from './travelBankAccountSave'
import {
  loadReimbursementPrintOptions,
  printReimbursementTab,
  reimbursementPrinterLabel,
  reimbursementPrinters,
  reimbursementPrintSettings,
  saveReimbursementPrinter,
  vReimbursementPrintPreview,
} from './reimbursementPrint'

type TravelFilter = 'unreimbursed' | 'reimbursed' | 'all'
const detailMoneyColumns = [
  { prop: 'allowance_standard', label: '每日补助标准' },
  { prop: 'allowance_amount', label: '每日补助金额' },
  { prop: 'transport_fee', label: '城市间交通费' },
  { prop: 'hotel_fee', label: '住宿费' },
  { prop: 'meal_allowance', label: '伙食补助费' },
  { prop: 'city_transport_fee', label: '市内交通费' },
  { prop: 'insurance_fee', label: '交通保险费' },
  { prop: 'ticket_fee', label: '订（退）票费' },
  { prop: 'meeting_fee', label: '会务费' },
  { prop: 'line_amount', label: '行程合计' }
] as const
const status = ref<TravelIntegrationStatus>({ centerUrl: '', licensed: false })
const loading = ref(false)
const testing = ref(false)
const applications = ref<TravelApplication[]>([])
const settingsBySchool = ref<Record<string, TravelSchoolSettings>>({})
const selectedRows = ref<TravelApplication[]>([])
const filterStatus = ref<TravelFilter>('unreimbursed')
const month = ref('')
const keyword = ref('')
// 缺银行信息时不再把人挡在外面：把缺的人列出来当场补录，存进「银行账号」表后自动重试。
const bankDialogVisible = ref(false)
const bankRows = ref<TravelMissingBankRow[]>([])
const bankSaving = ref(false)
const deletingId = ref(0)
const detailVisible = ref(false)
const detailApplication = ref<TravelApplication | null>(null)
const showOriginalRegistration = ref(false)
const detailContent = computed(() => showOriginalRegistration.value && detailApplication.value?.registration_original
  ? detailApplication.value.registration_original : detailApplication.value)
const documentsRef = ref<InstanceType<typeof TravelReimbursementDocuments> | null>(null)
const detailPrinting = ref(false)
// 服务器连不上时列表用的是本机副本：说清楚是哪天拉的、为什么没连上。
const listSource = ref<{ source: 'server' | 'cache'; pulledAt?: string; reason?: string }>({ source: 'server' })

// === 本地修改 ===
// 申请人扫码提交后自己改不了，填错了在这里改。只存本机（两台同步），不回写服务器；
// 打印、报账都以改后的为准。已进报账批次的不能改，要改先撤销批次。
const editVisible = ref(false)
const editSaving = ref(false)
const editTarget = ref<TravelApplication | null>(null)
const editForm = ref<TravelEditInput>({ applicant_name: '', lines: [] })
const editMoneyFields = [
  { prop: 'transport_fee', label: '城市间交通费' },
  { prop: 'hotel_fee', label: '住宿费' },
  { prop: 'meal_allowance', label: '伙食补助费' },
  { prop: 'city_transport_fee', label: '市内交通费' },
  { prop: 'insurance_fee', label: '交通保险费' },
  { prop: 'ticket_fee', label: '订（退）票费' },
  { prop: 'meeting_fee', label: '会务费' }
] as const

function editLineFrom(line: TravelApplication['lines'][number]): TravelEditLineInput {
  return {
    travel_date: line.travel_date,
    start_place: line.start_place,
    end_place: line.end_place,
    purpose: line.purpose,
    days: Number(line.days || 0),
    hotel_nights: line.hotel_nights ?? Math.max(0, Number(line.days || 0) - 1),
    allowance_standard: Number(line.allowance_standard || 0),
    transport_fee: Number(line.transport_fee || 0),
    hotel_fee: Number(line.hotel_fee || 0),
    meal_allowance: Number(line.meal_allowance || 0),
    city_transport_fee: Number(line.city_transport_fee || 0),
    insurance_fee: Number(line.insurance_fee || 0),
    ticket_fee: Number(line.ticket_fee || 0),
    meeting_fee: Number(line.meeting_fee || 0)
  }
}

function openEdit(row: TravelApplication): void {
  if (!canReimburse(row)) {
    ElMessage.warning(`登记 ${row.application_no || row.id} 已报账，要修改请先在「已报发票」撤销该批次`)
    return
  }
  editTarget.value = row
  editForm.value = {
    applicant_name: row.applicant_name || '',
    department: row.department || '',
    transport: row.transport || '',
    traveler_count: Number(row.traveler_count || 1),
    remark: row.remark || '',
    lines: (row.lines || []).map(editLineFrom)
  }
  editVisible.value = true
}

function addEditLine(): void {
  const last = editForm.value.lines[editForm.value.lines.length - 1]
  editForm.value.lines.push({
    travel_date: last?.travel_date || todayText(),
    start_place: last?.end_place || '',
    end_place: '',
    purpose: last?.purpose || '',
    days: 1,
    hotel_nights: 0,
    allowance_standard: 0
  })
}

function removeEditLine(index: number): void {
  editForm.value.lines.splice(index, 1)
}

// 预览：与主进程保存时同一个函数算，界面上看到的合计就是存下去、打印出来的合计。
const editPreview = computed(() => {
  if (!editTarget.value) return { ok: false as const, error: '' }
  try {
    return { ok: true as const, content: normalizeTravelEdit(plain(editForm.value), editTarget.value) }
  } catch (error) {
    return { ok: false as const, error: (error as Error).message }
  }
})

function replaceApplication(next: TravelApplication): void {
  applications.value = applications.value.map((app) => (Number(app.id) === Number(next.id) ? { ...next, status: app.status, batch_no: app.batch_no } : app))
  selectedRows.value = selectedRows.value.filter((app) => Number(app.id) !== Number(next.id))
  if (detailApplication.value && Number(detailApplication.value.id) === Number(next.id)) detailApplication.value = next
}

async function saveEdit(): Promise<void> {
  const target = editTarget.value
  if (!target) return
  if (!editPreview.value.ok) {
    ElMessage.warning(editPreview.value.error || '请检查填写内容')
    return
  }
  editSaving.value = true
  try {
    const saved = await window.salaryApi.saveTravelEdit(Number(target.id), plain(editForm.value))
    replaceApplication(saved)
    editVisible.value = false
    ElMessage.success(`已保存登记 ${target.application_no || target.id} 的本地修改（不回写服务器）`)
  } catch (error) {
    ElMessage.error('保存修改失败：' + (error as Error).message)
  } finally {
    editSaving.value = false
  }
}

// 恢复的是接收时的原件，不读取网页后续版本。
async function discardEdit(row: TravelApplication): Promise<void> {
  try {
    await window.salaryApi.discardTravelEdit(Number(row.id))
    editVisible.value = false
    ElMessage.success(`登记 ${row.application_no || row.id} 已恢复填报原件`)
    await loadList()
  } catch (error) {
    ElMessage.error('恢复失败：' + (error as Error).message)
  }
}

function showApplication(row: TravelApplication): void {
  detailApplication.value = row
  showOriginalRegistration.value = false
  detailVisible.value = true
}

async function printDetailApplication(): Promise<void> {
  if (!detailApplication.value || detailPrinting.value) return
  detailPrinting.value = true
  try {
    await documentsRef.value?.printApplication(detailApplication.value)
  } finally {
    detailPrinting.value = false
  }
}

const reimburseDialogVisible = ref(false)
const reimbursePreparing = ref(false)
const reimburseSubmitting = ref(false)
const reimburseDate = ref(todayText())
const reimburseSelected = ref<TravelApplication[]>([])
const reimbursePackage = ref<TravelReimbursementPackage | null>(null)
const reimburseSubjectSelections = ref<Record<string, TravelReimbursementSubject>>({})

// 打印范围只认勾选。规则在 TravelReimbursementDocuments 的 doPrint 里，
// 这里只负责把勾中的行递过去；没勾时递空数组，那边会提示先勾选。
const rowsForPrint = computed(() => selectedRows.value)

const filteredApplications = computed(() => applications.value.filter((app) => {
  const current = String(app.status || '')
  if (filterStatus.value === 'unreimbursed') return current === 'registered' || current === 'approved'
  if (filterStatus.value === 'reimbursed') return current === 'reimbursed'
  return true
}))

const selectedTotal = computed(() => selectedRows.value.reduce((sum, row) => sum + Number(row.total_amount || 0), 0))

// 已报账的单据要能补打，所以列表允许勾选；能不能继续报账在这里把关。
// 勾选里只要掺了已报账的，就不给点「执行报账」，并在旁边说清楚为什么。
function canReimburse(app: TravelApplication): boolean {
  return app.status === 'registered' || app.status === 'approved'
}
function canSelectApplication(app: TravelApplication): boolean {
  return app.status !== 'voided'
}
const reimbursedSelectedCount = computed(() => selectedRows.value.filter((row) => !canReimburse(row)).length)
const canReimburseSelection = computed(
  () => selectedRows.value.length > 0 && reimbursedSelectedCount.value === 0
)
const reimburseDraftTotal = computed(() => reimburseSelected.value.reduce((sum, row) => sum + Number(row.total_amount || 0), 0))
const printMonth = computed(() => {
  const date = reimbursePackage.value?.date || reimburseDate.value
  const match = /^(\d{4})-(\d{2})/.exec(date)
  return match ? `${Number(match[2])}` : ''
})

function todayText(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function money(value: unknown): string {
  const n = Number(value || 0)
  return Number.isFinite(n) ? `¥${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '¥0.00'
}

function dateRange(app: TravelApplication): string {
  const dates = (app.lines || []).map((line) => line.travel_date).filter(Boolean).sort()
  if (!dates.length) return ''
  const first = dates[0]
  const last = dates[dates.length - 1]
  return first === last ? first : `${first} ~ ${last}`
}

function statusText(app: TravelApplication): string {
  if (app.status === 'voided') return '已作废'
  if (app.status === 'reimbursed') return '已报账'
  if (app.status === 'registered' || app.status === 'approved') return '未报账'
  if (app.status === 'archived') return '已归档'
  return '历史状态'
}

function statusType(app: TravelApplication): 'success' | 'warning' | 'info' {
  if (app.status === 'reimbursed') return 'success'
  if (app.status === 'registered' || app.status === 'approved') return 'warning'
  return 'info'
}

function defaultTravelSubject(app: TravelApplication): TravelReimbursementSubject {
  const settings = app.school_id == null ? undefined : settingsBySchool.value[String(app.school_id)]
  const configured = String(settings?.reimbursementSubject || '').trim()
  return isTravelReimbursementSubject(configured) ? configured : '差旅费'
}

async function loadStatus(): Promise<void> {
  try {
    status.value = await window.salaryApi.getTravelIntegrationStatus()
  } catch (error) {
    ElMessage.error('读取授权状态失败：' + (error as Error).message)
  }
}

async function loadList(): Promise<void> {
  if (!status.value.licensed) {
    ElMessage.warning('未检测到有效授权，请先在「授权」页激活工资报账授权')
    return
  }
  loading.value = true
  try {
    // 「已报账」由主进程按本机批次标注：差旅系统只管登记和打印，不记录报账状态。
    const result = await window.salaryApi.listTravelApplications({
      month: month.value,
      keyword: keyword.value,
    })
    applications.value = result.applications || []
    settingsBySchool.value = result.settingsBySchool || {}
    selectedRows.value = []
    listSource.value = result.source === 'cache'
      ? { source: 'cache', pulledAt: result.cachePulledAt, reason: result.offlineReason }
      : { source: 'server' }
  } catch (error) {
    ElMessage.error('加载差旅数据失败：' + (error as Error).message)
  } finally {
    loading.value = false
  }
}

/** 整单作废保留原件和修改内容，已报账的须先撤销批次。 */
async function deleteApplication(row: TravelApplication): Promise<void> {
  const label = `${row.application_no || row.id}　${row.applicant_name || ''}　${money(row.total_amount)} 元`
  try {
    await ElMessageBox.confirm(
      `确定作废这条差旅登记吗？作废后不能再修改或报账，完整填报内容仍保留供核查。　${label}`,
      '作废差旅登记',
      { confirmButtonText: '作废', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return
  }
  deletingId.value = Number(row.id)
  try {
    const deleted = await window.salaryApi.deleteTravelApplication(Number(row.id))
    applications.value = applications.value.map((item) => Number(item.id) === Number(row.id) ? { ...item, status: 'voided', voided_at: deleted.deleted_at } : item)
    selectedRows.value = selectedRows.value.filter((item) => Number(item.id) !== Number(row.id))
    ElMessage.success(`已作废登记 ${deleted.application_no || row.application_no || row.id}`)
  } catch (error) {
    ElMessage.error('作废失败：' + (error as Error).message)
  } finally {
    deletingId.value = 0
  }
}

// 仅开发版：载入示例数据试打单据版式。差旅数据来自 travel-web 的生产库，
// 上面挂着十几所真实学校，不能往那里塞测试登记。
// import.meta.env.DEV 在生产构建里是 false，这段连同动态 import 的那个模块
// 一起被 Vite 剔除 —— 打包出来的程序里没有这个按钮，也没有那份假数据。
const isDev = import.meta.env.DEV

async function loadSampleData(): Promise<void> {
  if (!isDev) return
  const { buildTravelSampleApplications } = await import('./travelSampleData')
  const sample = buildTravelSampleApplications(8)
  applications.value = sample.applications
  settingsBySchool.value = sample.settingsBySchool
  selectedRows.value = []
  filterStatus.value = 'all'
  ElMessage.success(`已载入 ${sample.applications.length} 条示例登记（仅开发版，未写入任何真实数据）`)
}

async function testConnection(): Promise<void> {
  testing.value = true
  try {
    const result = await window.salaryApi.testTravelIntegration()
    ElMessage.success(`连接正常，当前可读取 ${result.count} 条差旅登记`)
  } catch (error) {
    ElMessage.error('连接失败：' + (error as Error).message)
  } finally {
    testing.value = false
  }
}

function handleSelectionChange(rows: TravelApplication[]): void {
  selectedRows.value = rows
}

function openReimbursement(): void {
  if (!selectedRows.value.length) {
    ElMessage.warning('请先勾选需要报账的差旅登记')
    return
  }
  // 界面上按钮已经禁用了，这里是防误调用的兜底。
  const invalid = selectedRows.value.find((row) => !canReimburse(row))
  if (invalid) {
    ElMessage.warning(`登记 ${invalid.application_no || invalid.id} 已报账，不能再次报账；补打单据请直接用上方打印按钮`)
    return
  }
  reimburseSelected.value = [...selectedRows.value]
  reimburseSubjectSelections.value = Object.fromEntries(
    reimburseSelected.value.map(row => [String(row.id), defaultTravelSubject(row)])
  ) as Record<string, TravelReimbursementSubject>
  reimburseDate.value = todayText()
  reimbursePackage.value = null
  reimburseDialogVisible.value = true
}

// subjectSelections 这类字段直接取自 ref/reactive，取出来的是 Vue 的 Proxy。
// Electron IPC 用结构化克隆传参，克隆不了 Proxy，会抛「An object could not be cloned」。
// 过一遍 JSON 深拷成普通对象，嵌套层的 Proxy 也一起剥掉；里面全是数字、字符串和纯记录，
// JSON 往返是安全的。
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

async function generateReimbursementPackage(): Promise<void> {
  if (!reimburseSelected.value.length) return
  const invalidSubject = reimburseSelected.value.find(row =>
    !isTravelReimbursementSubject(reimburseSubjectSelections.value[String(row.id)])
  )
  if (invalidSubject) {
    ElMessage.warning(`请为 ${invalidSubject.applicant_name || invalidSubject.application_no} 选择差旅费或培训费`)
    return
  }
  reimbursePreparing.value = true
  try {
    const data = await window.salaryApi.prepareTravelReimbursement(
      reimburseSelected.value.map((row) => Number(row.id)),
      reimburseDate.value,
      plain(reimburseSubjectSelections.value)
    )
    if (data.needsBankInfo) {
      bankRows.value = data.missingBanks.map(one => ({ ...one }))
      bankDialogVisible.value = true
      return
    }
    reimbursePackage.value = data
    await loadReimbursementPrintOptions()
  } catch (error) {
    ElMessage.error('生成报账表失败：' + (error as Error).message)
  } finally {
    reimbursePreparing.value = false
  }
}

async function saveBankRowsAndRetry(): Promise<void> {
  const blank = bankRows.value.find(row => !row.payeeBank.trim() || !row.payeeAccount.trim())
  if (blank) {
    ElMessage.warning(`请填写 ${blank.payeeName} 的开户行和银行账号`)
    return
  }
  bankSaving.value = true
  try {
    // 保存循环连同"新增成功就回填 id、重试走 update"的幂等约定都在 travelBankAccountSave 里，
    // 单测直接跑那一份，不需要把整个视图挂起来。
    await saveBankAccountRows(bankRows.value, window.api.crud)
    bankDialogVisible.value = false
    ElMessage.success('银行信息已保存，正在重新生成报账表')
    await generateReimbursementPackage()
  } catch (error) {
    ElMessage.error('保存银行信息失败：' + (error as Error).message)
  } finally {
    bankSaving.value = false
  }
}

async function confirmReimbursement(): Promise<void> {
  const pkg = reimbursePackage.value
  if (!pkg) return
  reimburseSubmitting.value = true
  try {
    const result = await window.salaryApi.confirmTravelReimbursement(
      reimburseSelected.value.map((row) => Number(row.id)),
      reimburseDate.value,
      pkg.batchNo,
      { importPath: pkg.importPath, reportFingerprint: pkg.reportFingerprint },
      plain(reimburseSubjectSelections.value)
    )
    reimburseDialogVisible.value = false
    reimbursePackage.value = null
    reimburseSelected.value = []
    reimburseSubjectSelections.value = {}
    selectedRows.value = []
    ElMessage.success(`批次 ${result.batchNo} 已确认并进入已报账批次`)
    await loadList()
  } catch (error) {
    ElMessage.error('确认报账失败：' + (error as Error).message)
  } finally {
    reimburseSubmitting.value = false
  }
}

async function openImportFile(): Promise<void> {
  const filePath = reimbursePackage.value?.importPath
  if (!filePath) return
  const res = await window.api.invoice.openFile(filePath)
  if (!res.success) ElMessage.error('打开导入表失败：' + res.error)
}

const batchPrintRootRef = ref<HTMLElement | null>(null)
async function printBatchDetail(): Promise<void> {
  if (!reimbursePackage.value) return
  await nextTick()
  await printReimbursementTab('detail', batchPrintRootRef.value)
}


onMounted(async () => {
  await loadStatus()
  if (status.value.licensed) await loadList()
})

watchSyncDataRefresh(
  () => true,
  async () => {
    if (editVisible.value) return
    await loadStatus()
    if (status.value.licensed) await loadList()
  },
  (error) => {
    console.warn("同步后刷新差旅费列表失败", error)
  }
)
</script>

<template>
  <div class="travel-reimbursement-page">
    <div class="travel-toolbar">
      <div class="travel-toolbar-left">
        <el-select v-model="filterStatus" size="small" style="width: 120px">
          <el-option label="未报账" value="unreimbursed" />
          <el-option label="已报账" value="reimbursed" />
          <el-option label="全部" value="all" />
        </el-select>
        <el-date-picker
          v-model="month"
          type="month"
          value-format="YYYY-MM"
          placeholder="月份"
          clearable
          size="small"
          style="width: 130px"
          @change="loadList"
        />
        <el-input
          v-model="keyword"
          placeholder="姓名/登记单号/地点"
          clearable
          size="small"
          style="width: 220px"
          @keyup.enter="loadList"
          @clear="loadList"
        />
        <el-button size="small" type="primary" @click="loadList">查询</el-button>
        <el-button size="small" :loading="loading" @click="loadList">刷新</el-button>
      </div>
      <div class="page-tips-slot">
        <PageTipsButton tip-key="reimbursement.travel" />
      </div>
      <div class="travel-toolbar-right">
        <!-- 打印按钮就放在这条工具栏上，不要藏进二级面板。
             单据渲染和套打参数都在 TravelReimbursementDocuments 里，
             打哪些行跟着本页勾选走。 -->
        <TravelReimbursementDocuments
          ref="documentsRef"
          :rows="rowsForPrint"
          :school-settings="settingsBySchool"
        />
        <el-button size="small" :loading="testing" @click="testConnection">测试连接</el-button>
        <!-- 仅开发版可见；生产构建会被整段剔除。 -->
        <el-button v-if="isDev" size="small" type="warning" plain @click="loadSampleData">载入示例数据</el-button>
      </div>
    </div>

    <el-alert
      v-if="listSource.source === 'cache'"
      type="warning"
      show-icon
      :closable="false"
      :title="`服务器暂时连不上，下面是本机保存的副本（拉取于 ${listSource.pulledAt ? new Date(listSource.pulledAt).toLocaleString('zh-CN') : '未知时间'}）。已接收登记可照常查看、修改、作废、打印和报账；新登记将在联网后接收。`"
      :description="listSource.reason"
    />

    <div v-if="selectedRows.length" class="travel-batch-bar">
      <span>已选 {{ selectedRows.length }} 条，合计 <b>{{ money(selectedTotal) }}</b></span>
      <span v-if="reimbursedSelectedCount" class="travel-batch-note">
        其中 {{ reimbursedSelectedCount }} 条已报账，可以补打单据，但不能再次报账
      </span>
      <el-button
        type="primary"
        size="small"
        :disabled="!canReimburseSelection"
        @click="openReimbursement"
      >执行报账</el-button>
    </div>

    <el-table
      v-loading="loading"
      :data="filteredApplications"
      border
      size="small"
      style="width: 100%"
      @selection-change="handleSelectionChange"
    >
      <!-- 已报账可以补打，作废登记仅供查看核查。 -->
      <el-table-column type="selection" width="42" :selectable="canSelectApplication" />
      <el-table-column prop="application_no" label="登记单号" width="170" show-overflow-tooltip />
      <!-- 按姓名排序：同一个人的多张登记排到一起，勾选和打印顺序跟着表格走，
           合并出来的报销单/学校表也就按人成组，不会东一张西一张。 -->
      <el-table-column
        prop="applicant_name"
        label="姓名"
        width="120"
        sortable
        :sort-method="(a: TravelApplication, b: TravelApplication) =>
          String(a.applicant_name || '').localeCompare(String(b.applicant_name || ''), 'zh-CN')"
      >
        <template #default="{ row }">
          {{ row.applicant_name }}
          <el-tag v-if="row.local_edited" size="small" type="primary" effect="plain" class="travel-edited-tag">本地已改</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="出差日期" min-width="190">
        <template #default="{ row }">{{ dateRange(row) }}</template>
      </el-table-column>
      <el-table-column prop="department" label="部门" min-width="120" show-overflow-tooltip />
      <el-table-column label="金额" width="120" align="right">
        <template #default="{ row }"><b>{{ money(row.total_amount) }}</b></template>
      </el-table-column>
      <el-table-column label="状态" width="100" align="center">
        <template #default="{ row }">
          <el-tag :type="statusType(row)" size="small">{{ statusText(row) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="batch_no" label="报账批次" width="150" show-overflow-tooltip />
      <!-- 作废只更新本地主本并同步；保留原件供核查。 -->
      <el-table-column label="操作" width="200" align="center" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="showApplication(row)">查看填报</el-button>
          <el-button link type="primary" size="small" :disabled="!canReimburse(row)" @click="openEdit(row)">修改</el-button>
          <el-button
            link
            type="danger"
            size="small"
            :loading="deletingId === Number(row.id)"
            :disabled="!canReimburse(row)"
            @click="deleteApplication(row)"
          >作废</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty :description="filterStatus === 'unreimbursed' ? '当前没有未报账差旅登记' : '没有符合条件的差旅登记'" />
      </template>
    </el-table>

    <el-dialog v-model="detailVisible" title="差旅填报情况" width="90%" modal-class="travel-detail-overlay" :teleported="false">
      <template v-if="detailApplication">
        <el-radio-group v-if="detailApplication.registration_original" v-model="showOriginalRegistration" class="travel-original-switch">
          <el-radio-button :value="false">本地审核修改结果</el-radio-button>
          <el-radio-button :value="true">接收时的填报原件</el-radio-button>
        </el-radio-group>
        <el-descriptions v-if="detailContent" :column="3" border>
          <el-descriptions-item label="登记单号">{{ detailContent?.application_no }}</el-descriptions-item>
          <el-descriptions-item label="姓名">{{ detailContent?.applicant_name }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ statusText(detailApplication) }}</el-descriptions-item>
          <el-descriptions-item label="单位">{{ detailContent?.unit_name }}</el-descriptions-item>
          <el-descriptions-item label="部门">{{ detailContent?.department || '—' }}</el-descriptions-item>
          <el-descriptions-item label="交通工具">{{ detailContent?.transport || '—' }}</el-descriptions-item>
          <el-descriptions-item label="出差人数">{{ detailContent?.traveler_count ?? 1 }}</el-descriptions-item>
          <el-descriptions-item label="总天数">{{ detailContent?.total_days }}</el-descriptions-item>
          <el-descriptions-item label="总金额">{{ money(detailContent?.total_amount) }}</el-descriptions-item>
          <el-descriptions-item v-if="detailApplication.voided_at" label="作废时间">{{ new Date(detailApplication.voided_at).toLocaleString('zh-CN') }}</el-descriptions-item>
          <el-descriptions-item label="填报时间">{{ detailContent?.created_at || '—' }}</el-descriptions-item>
          <el-descriptions-item label="更新时间" :span="2">{{ detailContent?.updated_at || '—' }}</el-descriptions-item>
          <el-descriptions-item label="备注" :span="3">{{ detailContent?.remark || '—' }}</el-descriptions-item>
        </el-descriptions>
        <p v-if="detailApplication.local_edited && !showOriginalRegistration">
          这条登记已在本机修改（{{ detailApplication.local_edited_at ? new Date(detailApplication.local_edited_at).toLocaleString('zh-CN') : '' }}），以下为修改后的明细，打印和报账都以它为准；填报原件保留在本地。
        </p>
        <p v-else>以下为本地保存的填报原件逐项明细；核对无误后可直接打印报销单。填错了可以点列表里的「修改」在本机更正。</p>
        <el-table :data="detailContent?.lines || []" border size="small" max-height="440">
          <el-table-column type="index" label="序号" width="55" fixed />
          <el-table-column prop="travel_date" label="出差日期" width="110" />
          <el-table-column prop="start_place" label="出发地" min-width="160" />
          <el-table-column prop="end_place" label="目的地" min-width="160" />
          <el-table-column prop="purpose" label="出差事由" min-width="220" />
          <el-table-column prop="days" label="天数" width="65" />
          <el-table-column label="住宿晚数" width="95">
            <template #default="{ row }">{{ row.hotel_nights ?? Math.max(0, Number(row.days || 0) - 1) }}</template>
          </el-table-column>
          <el-table-column v-for="column in detailMoneyColumns" :key="column.prop" :label="column.label" width="125" align="right">
            <template #default="{ row }">{{ money(row[column.prop]) }}</template>
          </el-table-column>
        </el-table>
        <p>“每日补助金额”和“市内交通费”在纸质报销单中合并列入“市内交通费”，这里分别显示原填报金额。</p>
      </template>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
        <el-button type="primary" :loading="detailPrinting" :disabled="!detailApplication?.lines?.length || detailApplication.status === 'voided'" @click="printDetailApplication">打印本地报销单</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="reimburseDialogVisible"
      title="差旅执行报账"
      width="1000px"
      :close-on-click-modal="false"
      :teleported="false"
      class="travel-batch-dialog"
    >
      <div v-if="!reimbursePackage" class="travel-draft">
        <div class="travel-summary-row">
          <span>本次选择 {{ reimburseSelected.length }} 条</span>
          <b>合计 {{ money(reimburseDraftTotal) }}</b>
          <span>报账日期</span>
          <el-date-picker v-model="reimburseDate" type="date" value-format="YYYY-MM-DD" size="small" style="width: 150px" />
        </div>
        <el-table :data="reimburseSelected" border size="small" max-height="480">
          <el-table-column type="index" label="序号" width="60" />
          <el-table-column prop="application_no" label="登记单号" min-width="170" />
          <el-table-column prop="applicant_name" label="姓名" min-width="130" />
          <el-table-column label="记账科目" width="140">
            <template #default="{ row }">
              <el-select v-model="reimburseSubjectSelections[String(row.id)]" size="small" style="width: 110px">
                <el-option v-for="subject in TRAVEL_REIMBURSEMENT_SUBJECTS" :key="subject" :label="subject" :value="subject" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="金额" width="130" align="right">
            <template #default="{ row }">{{ money(row.total_amount) }}</template>
          </el-table-column>
        </el-table>
        <div class="travel-hint">银行信息按姓名从现有“银行账号”表自动匹配；记账科目仅允许选择“差旅费”或“培训费”。</div>
      </div>

      <div v-else class="travel-package">
        <div class="travel-summary-row reimburse-no-print">
          <el-tag type="primary">批次 {{ reimbursePackage.batchNo }}</el-tag>
          <span>{{ reimbursePackage.date }}</span>
          <span>{{ reimbursePackage.count }} 笔</span>
          <b>{{ money(reimbursePackage.totalAmount) }}</b>
          <el-select
            v-model="reimbursementPrintSettings.reportPrinterName"
            size="small"
            filterable
            clearable
            placeholder="报表打印机"
            style="width: 220px"
            @change="saveReimbursementPrinter('report')"
          >
            <el-option
              v-for="printer in reimbursementPrinters"
              :key="printer.name"
              :label="reimbursementPrinterLabel(printer)"
              :value="printer.name"
            />
          </el-select>
          <el-button size="small" @click="printBatchDetail">打印报账明细</el-button>
          <el-button size="small" type="success" @click="openImportFile">打开导入表</el-button>
        </div>

        <div ref="batchPrintRootRef" v-reimbursement-print-preview="'detail'" class="reimburse-print-root travel-batch-print-root">
          <section class="print-sheet travel-batch-print-sheet">
            <h2>{{ reimbursePackage.unitName }}{{ printMonth }}月份报账明细表</h2>
            <div class="travel-batch-meta">批次：{{ reimbursePackage.batchNo }}　日期：{{ reimbursePackage.date }}</div>
            <table>
              <thead>
                <tr>
                  <th>序号</th>
                  <th>姓名</th>
                  <th>记账科目</th>
                  <th>金额</th>
                  <th>开户行</th>
                  <th>账号</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in reimbursePackage.detailRows" :key="row.sourceId">
                  <td>{{ row.seq }}</td>
                  <td>{{ row.payeeName }}</td>
                  <td>{{ row.reimbursementSubject }}</td>
                  <td class="money-cell">{{ money(row.amount) }}</td>
                  <td>{{ row.payeeBank }}</td>
                  <td>{{ row.payeeAccount }}</td>
                </tr>
                <tr class="total-row">
                  <td colspan="3">合计</td>
                  <td class="money-cell">{{ money(reimbursePackage.totalAmount) }}</td>
                  <td colspan="2"></td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>
      </div>

      <template #footer>
        <el-button @click="reimburseDialogVisible = false">取消</el-button>
        <el-button v-if="!reimbursePackage" type="primary" :loading="reimbursePreparing" @click="generateReimbursementPackage">生成报账表</el-button>
        <template v-else>
          <el-button @click="printBatchDetail">打印报账明细</el-button>
          <el-button type="success" @click="openImportFile">打开导入表</el-button>
          <el-button type="primary" :loading="reimburseSubmitting" @click="confirmReimbursement">确认报账并入批次</el-button>
        </template>
      </template>
    </el-dialog>

    <el-dialog
      v-model="editVisible"
      :title="`修改差旅登记 ${editTarget?.application_no || ''}`"
      width="96%"
      :close-on-click-modal="false"
      :teleported="false"
    >
      <template v-if="editTarget">
        <div class="travel-edit-tip">
          登记接收后以本地为准，审核修改结果在两台机器间同步。打印、报账都以改后的为准；金额按差旅系统同一套算法重算。
        </div>
        <el-form label-width="90px" size="small" class="travel-edit-head">
          <el-form-item label="出差人">
            <el-input v-model="editForm.applicant_name" placeholder="多人出差时第一个人为收款人" />
          </el-form-item>
          <el-form-item label="部门">
            <el-input v-model="editForm.department" />
          </el-form-item>
          <el-form-item label="交通工具">
            <el-input v-model="editForm.transport" />
          </el-form-item>
          <el-form-item label="出差人数">
            <el-input-number v-model="editForm.traveler_count" :min="1" :max="99" :step="1" controls-position="right" />
          </el-form-item>
          <el-form-item label="备注" class="travel-edit-remark">
            <el-input v-model="editForm.remark" />
          </el-form-item>
        </el-form>
        <el-table :data="editForm.lines" border size="small" max-height="420">
          <el-table-column type="index" label="序号" width="55" fixed />
          <el-table-column label="出差日期" width="140">
            <template #default="{ row }">
              <el-date-picker v-model="row.travel_date" type="date" value-format="YYYY-MM-DD" size="small" style="width: 125px" :clearable="false" />
            </template>
          </el-table-column>
          <el-table-column label="出发地" min-width="140">
            <template #default="{ row }"><el-input v-model="row.start_place" size="small" /></template>
          </el-table-column>
          <el-table-column label="目的地" min-width="140">
            <template #default="{ row }"><el-input v-model="row.end_place" size="small" /></template>
          </el-table-column>
          <el-table-column label="出差事由" min-width="160">
            <template #default="{ row }"><el-input v-model="row.purpose" size="small" /></template>
          </el-table-column>
          <el-table-column label="天数" width="90">
            <template #default="{ row }"><el-input-number v-model="row.days" :min="0" :step="1" size="small" controls-position="right" style="width: 78px" /></template>
          </el-table-column>
          <el-table-column label="住宿晚数" width="90">
            <template #default="{ row }"><el-input-number v-model="row.hotel_nights" :min="0" :step="1" size="small" controls-position="right" style="width: 78px" /></template>
          </el-table-column>
          <el-table-column v-for="field in editMoneyFields" :key="field.prop" :label="field.label" width="115">
            <template #default="{ row }">
              <el-input-number v-model="row[field.prop]" :min="0" :precision="2" :step="10" size="small" :controls="false" style="width: 100px" />
            </template>
          </el-table-column>
          <el-table-column label="行程合计" width="110" align="right">
            <template #default="{ $index }">
              {{ editPreview.ok ? money(editPreview.content.lines[$index]?.line_amount) : '—' }}
            </template>
          </el-table-column>
          <el-table-column label="" width="60" align="center" fixed="right">
            <template #default="{ $index }">
              <el-button link type="danger" size="small" :disabled="editForm.lines.length <= 1" @click="removeEditLine($index)">删行</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="travel-edit-foot">
          <el-button size="small" @click="addEditLine">添加一行</el-button>
          <span v-if="editPreview.ok">
            共 {{ editPreview.content.total_days }} 天，合计 <b>{{ money(editPreview.content.total_amount) }}</b>
            （修改前 {{ money(editTarget.total_amount) }}）
          </span>
          <span v-else class="travel-edit-warn">{{ editPreview.error }}</span>
        </div>
      </template>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button v-if="editTarget?.local_edited" type="warning" plain @click="discardEdit(editTarget)">恢复填报原件</el-button>
        <el-button type="primary" :loading="editSaving" :disabled="!editPreview.ok" @click="saveEdit">保存到本机</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="bankDialogVisible" title="补录收款银行信息" width="720px" :close-on-click-modal="false">
      <div class="travel-bank-tip">
        以下人员还没有收款账户，填完会存进「银行账号」表并自动重新生成报账表，下次不用再填。
      </div>
      <el-table :data="bankRows" size="small" border>
        <el-table-column prop="payeeName" label="收款人" width="110" />
        <el-table-column label="开户行">
          <template #default="{ row }">
            <el-input v-model="row.payeeBank" size="small" placeholder="如：中国农业银行沭阳支行" />
          </template>
        </el-table-column>
        <el-table-column label="银行账号" width="230">
          <template #default="{ row }">
            <el-input v-model="row.payeeAccount" size="small" placeholder="收款账号" />
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="bankDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="bankSaving" @click="saveBankRowsAndRetry">保存并继续</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.travel-original-switch { margin-bottom: 12px; }
.travel-edited-tag {
  margin-left: 4px;
}

.travel-edit-tip {
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.travel-edit-warn {
  color: var(--el-color-warning);
}

.travel-edit-head {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  column-gap: 12px;
}

.travel-edit-head .travel-edit-remark {
  grid-column: span 4;
}

.travel-edit-foot {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 10px;
}

.travel-bank-tip {
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--text-2, #888);
}

.travel-reimbursement-page {
  min-height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.travel-toolbar,
.travel-batch-bar,
.travel-summary-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.travel-toolbar-left,
.travel-toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.travel-batch-bar {
  padding: 8px 12px;
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 6px;
  background: var(--el-color-primary-light-9);
}

.travel-summary-row {
  justify-content: flex-start;
  margin-bottom: 12px;
}

.travel-batch-note {
  font-size: 12px;
  color: var(--el-color-warning);
}

.travel-hint {
  margin-top: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.travel-batch-print-root {
  background: #fff;
  padding: 12mm 14mm;
  color: #000;
}

.travel-batch-print-sheet h2 {
  margin: 0 0 6mm;
  text-align: center;
  font-size: 20px;
}

.travel-batch-meta {
  margin-bottom: 4mm;
  text-align: right;
  font-size: 12px;
}

.travel-batch-print-sheet table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.travel-batch-print-sheet th,
.travel-batch-print-sheet td {
  border: 1px solid #000;
  padding: 7px 6px;
  text-align: center;
  word-break: break-all;
}

.travel-batch-print-sheet th:nth-child(1) { width: 7%; }
.travel-batch-print-sheet th:nth-child(2) { width: 13%; }
.travel-batch-print-sheet th:nth-child(3) { width: 13%; }
.travel-batch-print-sheet th:nth-child(4) { width: 12%; }
.travel-batch-print-sheet th:nth-child(5) { width: 27%; }
.travel-batch-print-sheet th:nth-child(6) { width: 28%; }

.money-cell { text-align: right !important; white-space: nowrap; }
.total-row { font-weight: 700; }
.travel-batch-print-root :deep(.reimbursement-generated-pages) { display: none; }
.travel-batch-print-root :deep(.reimbursement-preview-error) { padding: 10px 12px; color: #a12622; background: #fff2ee; font-size: 13px; }

@media print {
  :global(.travel-detail-overlay) {
    display: none !important;
  }
  :global(body *) {
    visibility: hidden !important;
  }
  :global(.travel-batch-print-root),
  :global(.travel-batch-print-root *) {
    visibility: visible !important;
  }
  :global(.travel-batch-print-root) {
    position: absolute !important;
    left: 0 !important;
    top: 0 !important;
    width: 100% !important;
    padding: 0 !important; }
  :global(.travel-batch-print-root .reimbursement-preview-source),
  :global(.travel-batch-print-root .reimbursement-preview-error),
  :global(.travel-batch-print-root .report-preview-page-label),
  :global(.travel-batch-print-root .reimbursement-preview-measuring) { display: none !important; }
  :global(.travel-batch-print-root .reimbursement-generated-pages) { display: block !important; }
  :global(.travel-batch-print-root .print-preview-page) {
    height: 297mm !important; margin: 0 !important; box-shadow: none;
    break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always;
  }
  :global(.travel-batch-print-root .print-preview-page:last-child) { break-after: auto; page-break-after: auto;
  }
  @page {
    size: A4 portrait;
    margin: 12mm 14mm;
  }
}
</style>
