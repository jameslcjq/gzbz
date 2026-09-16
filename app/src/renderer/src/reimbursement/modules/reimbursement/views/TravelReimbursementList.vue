<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type {
  TravelApplication,
  TravelIntegrationStatus,
  TravelSchoolSettings
} from '../../../../../../shared/travelReimbursement'
import TravelReimbursementDocuments from './TravelReimbursementDocuments.vue'
import {
  loadReimbursementPrintOptions,
  printReimbursementTab,
  reimbursementPrinterLabel,
  reimbursementPrinters,
  reimbursementPrintSettings,
  saveReimbursementPrinter,
} from './reimbursementPrint'

type TravelFilter = 'unreimbursed' | 'reimbursed' | 'all'
type TravelSubject = '差旅费' | '培训费'
type TravelBatchPackage = {
  batchNo: string
  date: string
  unitName: string
  count: number
  totalAmount: number
  detailRows: Array<{
    id: number
    sourceId: number
    sourceNo: string
    payeeName: string
    amount: number
    payeeBank: string
    payeeAccount: string
    reimbursementSubject: string
    summary: string
    deptEcoClass: string
  }>
  importPath: string
  reportFingerprint: string
}

const TRAVEL_SUBJECTS: TravelSubject[] = ['差旅费', '培训费']
const status = ref<TravelIntegrationStatus>({ centerUrl: '', licensed: false })
const loading = ref(false)
const testing = ref(false)
const applications = ref<TravelApplication[]>([])
const settingsBySchool = ref<Record<string, TravelSchoolSettings>>({})
const selectedRows = ref<TravelApplication[]>([])
const filterStatus = ref<TravelFilter>('unreimbursed')
const month = ref('')
const keyword = ref('')
const documentsVisible = ref(false)
// 缺银行信息时不再把人挡在外面：把缺的人列出来当场补录，存进「银行账号」表后自动重试。
type MissingBankRow = { payeeName: string; payeeBank: string; payeeAccount: string; bankAccountId?: number }
const bankDialogVisible = ref(false)
const bankRows = ref<MissingBankRow[]>([])
const bankSaving = ref(false)
const documentsHostRef = ref<HTMLElement | null>(null)

const reimburseDialogVisible = ref(false)
const reimbursePreparing = ref(false)
const reimburseSubmitting = ref(false)
const reimburseDate = ref(todayText())
const reimburseSelected = ref<TravelApplication[]>([])
const reimbursePackage = ref<TravelBatchPackage | null>(null)
const reimburseSubjectSelections = ref<Record<string, TravelSubject>>({})

// 打印范围：勾了就打勾的，没勾就打当前筛选出来的全部。
const rowsForPrint = computed(() =>
  selectedRows.value.length ? selectedRows.value : filteredApplications.value
)

const filteredApplications = computed(() => applications.value.filter((app) => {
  const current = String(app.status || '')
  if (filterStatus.value === 'unreimbursed') return current === 'registered' || current === 'approved'
  if (filterStatus.value === 'reimbursed') return current === 'reimbursed'
  return true
}))

const selectedTotal = computed(() => selectedRows.value.reduce((sum, row) => sum + Number(row.total_amount || 0), 0))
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

function defaultTravelSubject(app: TravelApplication): TravelSubject {
  const settings = app.school_id == null ? undefined : settingsBySchool.value[String(app.school_id)]
  const configured = String(settings?.reimbursementSubject || '').trim()
  return TRAVEL_SUBJECTS.includes(configured as TravelSubject) ? configured as TravelSubject : '差旅费'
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
    // 状态在桌面端统一过滤：本地已经确认、但远端暂时未回写成功的记录也能立即显示为已报账。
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
  const invalid = selectedRows.value.find((row) => !['registered', 'approved'].includes(String(row.status || '')))
  if (invalid) {
    ElMessage.warning(`登记 ${invalid.application_no || invalid.id} 不是未报账状态`)
    return
  }
  reimburseSelected.value = [...selectedRows.value]
  reimburseSubjectSelections.value = Object.fromEntries(
    reimburseSelected.value.map(row => [String(row.id), defaultTravelSubject(row)])
  ) as Record<string, TravelSubject>
  reimburseDate.value = todayText()
  reimbursePackage.value = null
  reimburseDialogVisible.value = true
}

async function travelReimbursementCommand<T>(payload: any): Promise<T> {
  const invoke = window.salaryApi.markTravelReimbursed as unknown as (command: any) => Promise<T>
  // subjectSelections 这类字段直接取自 ref/reactive，取出来的是 Vue 的 Proxy。
  // Electron IPC 用结构化克隆传参，克隆不了 Proxy，会抛「An object could not be cloned」。
  // 在这个唯一出口处统一深拷成普通对象，调用方就不必各自记得 toRaw；
  // 负载全是数字、字符串和纯记录，JSON 往返是安全的，而且能把嵌套层的 Proxy 一起剥掉。
  return invoke(JSON.parse(JSON.stringify(payload)))
}

async function generateReimbursementPackage(): Promise<void> {
  if (!reimburseSelected.value.length) return
  const invalidSubject = reimburseSelected.value.find(row =>
    !TRAVEL_SUBJECTS.includes(reimburseSubjectSelections.value[String(row.id)])
  )
  if (invalidSubject) {
    ElMessage.warning(`请为 ${invalidSubject.applicant_name || invalidSubject.application_no} 选择差旅费或培训费`)
    return
  }
  reimbursePreparing.value = true
  try {
    const data = await travelReimbursementCommand<TravelBatchPackage>({
      action: 'prepare',
      applicationIds: reimburseSelected.value.map((row) => Number(row.id)),
      dateStr: reimburseDate.value,
      subjectSelections: reimburseSubjectSelections.value,
    })
    const pending = data as unknown as { needsBankInfo?: boolean; missingBanks?: MissingBankRow[] }
    if (pending?.needsBankInfo) {
      bankRows.value = (pending.missingBanks || []).map(one => ({ ...one }))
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
    for (const row of bankRows.value) {
      const payload = {
        payee_name: row.payeeName,
        payee_bank: row.payeeBank.trim(),
        payee_account: row.payeeAccount.trim()
      }
      // 已有记录只是缺字段就更新，没有记录才新增，避免同名重复行。
      const res = row.bankAccountId
        ? await window.api.crud.update('bankAccount', row.bankAccountId, payload)
        : await window.api.crud.insert('bankAccount', { ...payload, created_at: new Date().toISOString() })
      if (!res.success) throw new Error(`${row.payeeName}：${res.error}`)
    }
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
    const result = await travelReimbursementCommand<{ batchNo: string; count: number; syncWarnings?: string[] }>({
      action: 'confirm',
      applicationIds: reimburseSelected.value.map((row) => Number(row.id)),
      dateStr: reimburseDate.value,
      batchNo: pkg.batchNo,
      generated: {
        importPath: pkg.importPath,
        reportFingerprint: pkg.reportFingerprint,
      },
      subjectSelections: reimburseSubjectSelections.value,
    })
    reimburseDialogVisible.value = false
    reimbursePackage.value = null
    reimburseSelected.value = []
    reimburseSubjectSelections.value = {}
    selectedRows.value = []
    if (result.syncWarnings?.length) {
      ElMessage.warning(`批次 ${result.batchNo} 已确认；差旅状态将在刷新时继续自动回写`)
    } else {
      ElMessage.success(`批次 ${result.batchNo} 已确认并进入已报账批次`)
    }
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

function openDocuments(): void {
  documentsVisible.value = true
}

// 旧页面此前“未勾选时打印当前列表全部记录”。现把它作为只负责单据打印的子页保留，
// 外层捕获打印点击：没有勾选任何行时直接拦截，避免误打印整批。
function guardDocumentPrint(event: MouseEvent): void {
  const button = (event.target as HTMLElement | null)?.closest('button')
  const text = String(button?.textContent || '').replace(/\s+/g, '')
  if (!button || !/打印登记单|打印报销单|学校报销单|财务审核监督表|全部打印/.test(text)) return
  const host = documentsHostRef.value
  const checked = host?.querySelectorAll('.el-table__body-wrapper .el-checkbox.is-checked').length || 0
  if (checked > 0) return
  event.preventDefault()
  event.stopPropagation()
  ElMessage.warning('请先勾选需要打印的差旅登记')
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
      <div class="travel-toolbar-right">
        <!-- 打印按钮就放在这条工具栏上，不要藏进二级面板。
             单据渲染和套打参数都在 TravelReimbursementDocuments 里，
             这里用 printOnly 只借它的打印能力，打哪些行跟着本页勾选走。 -->
        <TravelReimbursementDocuments
          print-only
          :rows="rowsForPrint"
          :school-settings="settingsBySchool"
        />
        <el-button size="small" @click="openDocuments">查看全部单据</el-button>
        <el-button size="small" :loading="testing" @click="testConnection">测试连接</el-button>
      </div>
    </div>

    <div v-if="selectedRows.length" class="travel-batch-bar">
      <span>已选 {{ selectedRows.length }} 条，合计 <b>{{ money(selectedTotal) }}</b></span>
      <el-button type="primary" size="small" @click="openReimbursement">执行报账</el-button>
    </div>

    <el-table
      v-loading="loading"
      :data="filteredApplications"
      border
      size="small"
      style="width: 100%"
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="42" :selectable="(row: TravelApplication) => row.status === 'registered' || row.status === 'approved'" />
      <el-table-column prop="application_no" label="登记单号" width="170" show-overflow-tooltip />
      <el-table-column prop="applicant_name" label="姓名" width="120" />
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
      <template #empty>
        <el-empty :description="filterStatus === 'unreimbursed' ? '当前没有未报账差旅登记' : '没有符合条件的差旅登记'" />
      </template>
    </el-table>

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
                <el-option v-for="subject in TRAVEL_SUBJECTS" :key="subject" :label="subject" :value="subject" />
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
                  <td>{{ row.id ? reimbursePackage.detailRows.indexOf(row) + 1 : '' }}</td>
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

    <el-drawer v-model="documentsVisible" title="差旅单据查看与打印" size="96%" destroy-on-close>
      <div ref="documentsHostRef" class="travel-documents-host" @click.capture="guardDocumentPrint">
        <TravelReimbursementDocuments />
      </div>
    </el-drawer>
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