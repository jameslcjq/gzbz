<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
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
import TravelReimbursementDocuments from './TravelReimbursementDocuments.vue'
import { saveBankAccountRows } from './travelBankAccountSave'
import {
  loadReimbursementPrintOptions,
  printReimbursementTab,
  reimbursementPrinterLabel,
  reimbursementPrinters,
  reimbursementPrintSettings,
  saveReimbursementPrinter,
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
const documentsRef = ref<InstanceType<typeof TravelReimbursementDocuments> | null>(null)
const detailPrinting = ref(false)

function showApplication(row: TravelApplication): void {
  detailApplication.value = row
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
  } catch (error) {
    ElMessage.error('加载差旅数据失败：' + (error as Error).message)
  } finally {
    loading.value = false
  }
}

/**
 * 删除一条登记错了的差旅。
 *
 * 主本在 travel-web，所以删除是发到服务端去的（软删除），网页端和这里一起看不见 ——
 * 只在本地藏起来没有意义，下次刷新又回来。已经进了有效报账批次的会被主进程拦下，
 * 提示先去「已报发票」撤销批次。
 *
 * 这是本项目里少数几个还留确认框的地方：对方机器上的数据、用户这边撤不回来，
 * 属于「确实有风险且无法恢复」那一类。
 */
async function deleteApplication(row: TravelApplication): Promise<void> {
  const label = `${row.application_no || row.id}　${row.applicant_name || ''}　${money(row.total_amount)} 元`
  try {
    await ElMessageBox.confirm(
      `确定删除这条差旅登记吗？删除后网页端也看不到这条登记了。　${label}`,
      '删除差旅登记',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return
  }
  deletingId.value = Number(row.id)
  try {
    const deleted = await window.salaryApi.deleteTravelApplication(Number(row.id))
    applications.value = applications.value.filter((item) => Number(item.id) !== Number(row.id))
    selectedRows.value = selectedRows.value.filter((item) => Number(item.id) !== Number(row.id))
    ElMessage.success(`已删除登记 ${deleted.application_no || row.application_no || row.id}`)
  } catch (error) {
    ElMessage.error('删除失败：' + (error as Error).message)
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

async function printBatchDetail(): Promise<void> {
  if (!reimbursePackage.value) return
  await nextTick()
  await printReimbursementTab('detail')
}


onMounted(async () => {
  await loadStatus()
  if (status.value.licensed) await loadList()
})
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
      <!-- 所有行都能勾：已报账的单据也要能补打。能不能继续报账由「执行报账」那边把关。 -->
      <el-table-column type="selection" width="42" />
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
      />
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
      <!-- 删除发到服务端（软删除），网页端和这里一起看不见。已进有效批次的会被主进程拦下。 -->
      <el-table-column label="操作" width="160" align="center" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="showApplication(row)">查看填报</el-button>
          <el-button
            link
            type="danger"
            size="small"
            :loading="deletingId === Number(row.id)"
            @click="deleteApplication(row)"
          >删除</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty :description="filterStatus === 'unreimbursed' ? '当前没有未报账差旅登记' : '没有符合条件的差旅登记'" />
      </template>
    </el-table>

    <el-dialog v-model="detailVisible" title="差旅填报情况" width="90%" modal-class="travel-detail-overlay" :teleported="false">
      <template v-if="detailApplication">
        <el-descriptions :column="3" border>
          <el-descriptions-item label="登记单号">{{ detailApplication.application_no }}</el-descriptions-item>
          <el-descriptions-item label="姓名">{{ detailApplication.applicant_name }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ statusText(detailApplication) }}</el-descriptions-item>
          <el-descriptions-item label="单位">{{ detailApplication.unit_name }}</el-descriptions-item>
          <el-descriptions-item label="部门">{{ detailApplication.department || '—' }}</el-descriptions-item>
          <el-descriptions-item label="交通工具">{{ detailApplication.transport || '—' }}</el-descriptions-item>
          <el-descriptions-item label="出差人数">{{ detailApplication.traveler_count ?? 1 }}</el-descriptions-item>
          <el-descriptions-item label="总天数">{{ detailApplication.total_days }}</el-descriptions-item>
          <el-descriptions-item label="总金额">{{ money(detailApplication.total_amount) }}</el-descriptions-item>
          <el-descriptions-item label="填报时间">{{ detailApplication.created_at || '—' }}</el-descriptions-item>
          <el-descriptions-item label="更新时间" :span="2">{{ detailApplication.updated_at || '—' }}</el-descriptions-item>
          <el-descriptions-item label="备注" :span="3">{{ detailApplication.remark || '—' }}</el-descriptions-item>
        </el-descriptions>
        <p>以下为网上填报的逐项明细；核对无误后可直接打印报销单。网上修改后，请关闭窗口并刷新列表。</p>
        <el-table :data="detailApplication.lines || []" border size="small" max-height="440">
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
        <el-button type="primary" :loading="detailPrinting" :disabled="!detailApplication?.lines?.length" @click="printDetailApplication">打印此单报销单</el-button>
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

        <div class="reimburse-print-root travel-batch-print-root">
          <section class="travel-batch-print-sheet">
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
    padding: 0 !important;
  }
  @page {
    size: A4 portrait;
    margin: 12mm 14mm;
  }
}
</style>
