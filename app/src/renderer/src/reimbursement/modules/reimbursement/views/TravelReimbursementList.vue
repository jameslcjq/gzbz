<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type {
  TravelApplication,
  TravelIntegrationStatus,
  TravelSchoolSettings
} from '../../../../../../shared/travelReimbursement'

type PrintType = 'approval' | 'reimbursement' | 'both'

const status = reactive<TravelIntegrationStatus>({ centerUrl: '', licensed: false })
const loading = ref(false)
const testing = ref(false)
const applications = ref<TravelApplication[]>([])
const settingsBySchool = ref<Record<string, TravelSchoolSettings>>({})
const selectedRows = ref<TravelApplication[]>([])
const printHtml = ref('')

const filters = reactive({
  status: 'approved',
  month: '',
  keyword: ''
})

// 报账批次号（可选），标记已报销时写回 travel-web；内联输入，不弹窗。
const batchNo = ref('')

const statusOptions = [
  { value: 'approved', label: '待报销（已审批）' },
  { value: 'reimbursed', label: '已报销' },
  { value: 'approved,reimbursed', label: '全部' }
]

const statusLabels: Record<string, string> = {
  approved: '已审批',
  reimbursed: '已报销',
  archived: '已归档'
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function yuan(value: unknown): string {
  const num = Number(value ?? 0)
  return Number.isFinite(num) ? num.toFixed(2) : '0.00'
}

function settingsFor(app: TravelApplication): TravelSchoolSettings {
  return (app.school_id != null && settingsBySchool.value[String(app.school_id)]) || {}
}

async function loadStatus(): Promise<void> {
  try {
    const result = await window.salaryApi.getTravelIntegrationStatus()
    status.centerUrl = result.centerUrl
    status.licensed = result.licensed
  } catch (error) {
    ElMessage.error('读取授权状态失败：' + (error as Error).message)
  }
}

async function testConnection(): Promise<void> {
  testing.value = true
  try {
    const result = await window.salaryApi.testTravelIntegration()
    ElMessage.success(`连接正常，当前可读取 ${result.count} 条已审批差旅申请`)
  } catch (error) {
    ElMessage.error('连接失败：' + (error as Error).message)
  } finally {
    testing.value = false
  }
}

async function loadList(): Promise<void> {
  if (!status.licensed) {
    ElMessage.warning('未检测到有效授权，请先在「授权」页激活工资报账授权')
    return
  }
  loading.value = true
  try {
    const result = await window.salaryApi.listTravelApplications({
      status: filters.status,
      month: filters.month,
      keyword: filters.keyword
    })
    applications.value = result.applications
    settingsBySchool.value = result.settingsBySchool
  } catch (error) {
    ElMessage.error('加载差旅数据失败：' + (error as Error).message)
  } finally {
    loading.value = false
  }
}

function handleSelectionChange(rows: TravelApplication[]): void {
  selectedRows.value = rows
}

function dateRange(app: TravelApplication): string {
  const dates = (app.lines || []).map((line) => line.travel_date).filter(Boolean).sort()
  if (!dates.length) return ''
  const start = dates[0].slice(5)
  const end = dates[dates.length - 1].slice(5)
  return start === end ? start : `${start} ~ ${end}`
}

// ===== 打印：审批单（每条明细一页）与报销单（每单一页），版式对齐差旅系统 =====
function renderApprovalPage(app: TravelApplication, line: TravelApplication['lines'][number], index: number): string {
  const settings = settingsFor(app)
  return `
    <section class="tv-print-page">
      <div class="tv-print-title">${esc(settings.approvalTitle || '出差审批单')}</div>
      <div class="tv-print-meta">
        <div class="tv-print-cell label">工作单位</div>
        <div class="tv-print-cell span3">${esc(app.unit_name)}</div>
        <div class="tv-print-cell label">出差人</div>
        <div class="tv-print-cell">${esc(app.applicant_name)}</div>
        <div class="tv-print-cell label">申请编号</div>
        <div class="tv-print-cell">${esc(app.application_no)}-${index + 1}</div>
        <div class="tv-print-cell label">出差地点</div>
        <div class="tv-print-cell span3">${esc(line.start_place)} 至 ${esc(line.end_place)}</div>
        <div class="tv-print-cell label">出差事由</div>
        <div class="tv-print-cell span3">${esc(line.purpose)}</div>
        <div class="tv-print-cell label">出差时间</div>
        <div class="tv-print-cell">${esc(line.travel_date)}</div>
        <div class="tv-print-cell label">天数</div>
        <div class="tv-print-cell">${yuan(line.days)}</div>
        <div class="tv-print-cell label">交通工具</div>
        <div class="tv-print-cell">${esc(app.transport || settings.defaultTransport || '')}</div>
        <div class="tv-print-cell label">金额</div>
        <div class="tv-print-cell">${yuan(line.line_amount)} 元</div>
        <div class="tv-print-cell label">审批意见</div>
        <div class="tv-print-cell span3">同意</div>
        <div class="tv-print-cell label">审批领导签字</div>
        <div class="tv-print-cell">${esc(settings.approverName || '')}</div>
        <div class="tv-print-cell label">申请人</div>
        <div class="tv-print-cell">${esc(app.applicant_name)}</div>
        <div class="tv-print-cell label">申请日期</div>
        <div class="tv-print-cell">${esc((app.submitted_at || app.created_at || '').slice(0, 10))}</div>
        <div class="tv-print-cell label">备注</div>
        <div class="tv-print-cell span3">${esc(app.remark || '')}</div>
      </div>
      <div class="tv-print-note">${esc(settings.noteText || '')}</div>
    </section>
  `
}

function reimbursementLineHtml(line: TravelApplication['lines'][number]): string {
  const other = Number(line.meal_allowance || 0) + Number(line.insurance_fee || 0) + Number(line.ticket_fee || 0)
  return `
    <tr>
      <td>${esc((line.travel_date || '').slice(5))}</td>
      <td>${esc(line.start_place)}</td>
      <td>${esc(line.end_place)}</td>
      <td>${esc(line.purpose)}</td>
      <td class="amount">${yuan(line.days)}</td>
      <td class="amount">${yuan(line.allowance_amount)}</td>
      <td class="amount">${yuan(line.transport_fee)}</td>
      <td class="amount">${yuan(line.hotel_fee)}</td>
      <td class="amount">${yuan(line.city_transport_fee)}</td>
      <td class="amount">${yuan(other)}</td>
      <td class="amount">${yuan(line.line_amount)}</td>
    </tr>
  `
}

function renderReimbursementPage(app: TravelApplication): string {
  const settings = settingsFor(app)
  const today = new Date().toISOString().slice(0, 10)
  return `
    <section class="tv-print-page a4">
      <div class="tv-print-title">${esc(settings.reimbursementTitle || '差旅费报销单')}</div>
      <div class="tv-print-meta">
        <div class="tv-print-cell label">出差人员姓名</div>
        <div class="tv-print-cell">${esc(app.applicant_name)}</div>
        <div class="tv-print-cell label">填报日期</div>
        <div class="tv-print-cell">${esc(today)}</div>
        <div class="tv-print-cell label">工作单位</div>
        <div class="tv-print-cell span3">${esc(app.unit_name)}</div>
        <div class="tv-print-cell label">申请编号</div>
        <div class="tv-print-cell">${esc(app.application_no)}</div>
      </div>
      <table class="tv-print-table">
        <thead>
          <tr>
            <th>月日</th><th>起点</th><th>讫点</th><th>事由</th><th>天数</th>
            <th>补助</th><th>交通</th><th>住宿</th><th>市内交通</th><th>其他</th><th>金额</th>
          </tr>
        </thead>
        <tbody>
          ${(app.lines || []).map((line) => reimbursementLineHtml(line)).join('')}
          <tr>
            <td colspan="4">小计</td>
            <td class="amount">${yuan(app.total_days)}</td>
            <td colspan="5"></td>
            <td class="amount">${yuan(app.total_amount)}</td>
          </tr>
        </tbody>
      </table>
      <div class="tv-print-footer">
        <div>批准人意见：</div>
        <div>报销经手人：${esc(settings.handlerName || '')}</div>
      </div>
      <div class="tv-print-note">合计：${yuan(app.total_amount)} 元；记账科目：${esc(settings.reimbursementSubject || '差旅费')}</div>
    </section>
  `
}

function buildPages(type: PrintType, list: TravelApplication[]): string {
  const pages: string[] = []
  for (const app of list) {
    if (type === 'approval' || type === 'both') {
      ;(app.lines || []).forEach((line, index) => pages.push(renderApprovalPage(app, line, index)))
    }
    if (type === 'reimbursement' || type === 'both') {
      pages.push(renderReimbursementPage(app))
    }
  }
  return `<div class="tv-print-pages">${pages.join('')}</div>`
}

function installTravelPrintPageStyle(): () => void {
  const style = document.createElement('style')
  style.id = 'travel-print-page'
  style.textContent = `@media print { @page { size: A4 portrait; margin: 10mm; } }`
  document.head.appendChild(style)
  return () => style.remove()
}

async function doPrint(type: PrintType): Promise<void> {
  const list = selectedRows.value.length ? selectedRows.value : applications.value
  if (!list.length) {
    ElMessage.warning('没有可打印的差旅申请')
    return
  }
  printHtml.value = buildPages(type, list)
  const removeStyle = installTravelPrintPageStyle()
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
  try {
    await window.api.print.currentView({ scaleFactor: 100 })
  } catch (error) {
    ElMessage.error('打印失败：' + (error as Error).message)
  } finally {
    removeStyle()
    printHtml.value = ''
  }
}

async function markReimbursed(): Promise<void> {
  const rows = selectedRows.value.filter((row) => row.status === 'approved')
  if (!rows.length) {
    ElMessage.warning('请勾选“已审批”状态的申请')
    return
  }
  const batch = batchNo.value.trim()
  let ok = 0
  for (const row of rows) {
    try {
      await window.salaryApi.markTravelReimbursed(row.id, batch)
      ok += 1
    } catch (error) {
      ElMessage.error(`${row.application_no} 标记失败：${(error as Error).message}`)
    }
  }
  if (ok) ElMessage.success(`已标记 ${ok} 条为已报销`)
  await loadList()
}

onMounted(async () => {
  await loadStatus()
  if (status.licensed) await loadList()
})
</script>

<template>
  <div class="travel-page">
    <div class="travel-no-print">
      <div class="travel-toolbar">
        <div class="travel-filters">
          <el-select v-model="filters.status" size="small" class="travel-status" @change="loadList">
            <el-option v-for="opt in statusOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-input v-model="filters.month" size="small" placeholder="月份 YYYY-MM" class="travel-month" clearable />
          <el-input
            v-model="filters.keyword"
            size="small"
            placeholder="编号 / 出差人 / 单位"
            class="travel-keyword"
            clearable
            @keyup.enter="loadList"
          />
          <el-button size="small" type="primary" :loading="loading" @click="loadList">查询</el-button>
        </div>
        <div class="travel-actions">
          <el-button size="small" @click="doPrint('approval')">打印申请单</el-button>
          <el-button size="small" @click="doPrint('reimbursement')">打印报销单</el-button>
          <el-button size="small" @click="doPrint('both')">申请单+报销单</el-button>
          <el-input v-model="batchNo" size="small" placeholder="报账批次号(可选)" class="travel-batch" clearable />
          <el-button size="small" type="warning" @click="markReimbursed">标记已报销</el-button>
          <el-button size="small" text :loading="testing" @click="testConnection">检测连接</el-button>
        </div>
      </div>

      <el-alert
        v-if="!status.licensed"
        type="warning"
        show-icon
        :closable="false"
        title="未检测到有效授权"
        description="差旅报账凭工资报账授权自动读取本校数据。请先在「授权」页激活工资报账授权，无需单独填写令牌。"
        class="travel-alert"
      />

      <el-table
        :data="applications"
        size="small"
        border
        height="100%"
        class="travel-table"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="42" />
        <el-table-column prop="application_no" label="申请编号" width="150" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'reimbursed' ? 'success' : 'warning'">
              {{ statusLabels[row.status] || row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="applicant_name" label="出差人" width="90" />
        <el-table-column prop="school_name" label="学校/单位" min-width="160" show-overflow-tooltip />
        <el-table-column label="行程" width="130">
          <template #default="{ row }">{{ dateRange(row) }}</template>
        </el-table-column>
        <el-table-column label="天数" width="70" align="right">
          <template #default="{ row }">{{ yuan(row.total_days) }}</template>
        </el-table-column>
        <el-table-column label="金额" width="100" align="right">
          <template #default="{ row }">{{ yuan(row.total_amount) }}</template>
        </el-table-column>
        <el-table-column prop="batch_no" label="报账批次" width="130" show-overflow-tooltip />
        <el-table-column label="审批时间" width="150">
          <template #default="{ row }">{{ (row.approved_at || '').slice(0, 16) }}</template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 打印内容：屏幕隐藏，仅打印时可见 -->
    <div class="travel-print-root" v-html="printHtml"></div>
  </div>
</template>

<style scoped>
.travel-page {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  height: 100%;
}

.travel-no-print {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.travel-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
}

.travel-filters,
.travel-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.travel-status { width: 150px; }
.travel-month { width: 130px; }
.travel-keyword { width: 190px; }
.travel-batch { width: 150px; }

.travel-alert { margin-bottom: 10px; }

.travel-table {
  flex: 1;
  min-height: 0;
}

.travel-config-tip {
  font-size: 12px;
  color: var(--text-2, #888);
}

/* 打印内容在屏幕上隐藏 */
.travel-print-root {
  display: none;
}

@media print {
  .travel-no-print {
    display: none !important;
  }
  .travel-print-root {
    display: block !important;
  }
}

/* ===== 打印版式（对齐差旅系统 print.css，加 tv- 前缀避免冲突）===== */
.travel-print-root :deep(.tv-print-pages) {
  display: block;
}

.travel-print-root :deep(.tv-print-page) {
  width: 210mm;
  padding: 10mm;
  background: #fff;
  color: #111;
  page-break-after: always;
  box-sizing: border-box;
}

.travel-print-root :deep(.tv-print-title) {
  text-align: center;
  font-size: 21px;
  font-weight: 700;
  margin-bottom: 9mm;
}

.travel-print-root :deep(.tv-print-meta) {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border-top: 1px solid #222;
  border-left: 1px solid #222;
}

.travel-print-root :deep(.tv-print-cell) {
  min-height: 12mm;
  border-right: 1px solid #222;
  border-bottom: 1px solid #222;
  padding: 3mm;
  display: flex;
  align-items: center;
  font-size: 13px;
}

.travel-print-root :deep(.tv-print-cell.label) {
  background: #f4f4f4;
  justify-content: center;
  font-weight: 700;
}

.travel-print-root :deep(.tv-print-cell.span3) {
  grid-column: span 3;
}

.travel-print-root :deep(.tv-print-table) {
  width: 100%;
  border-collapse: collapse;
  margin-top: 6mm;
  font-size: 12px;
}

.travel-print-root :deep(.tv-print-table th),
.travel-print-root :deep(.tv-print-table td) {
  border: 1px solid #222;
  padding: 2.5mm;
  color: #111;
}

.travel-print-root :deep(.tv-print-table .amount) {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.travel-print-root :deep(.tv-print-footer) {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12mm;
  margin-top: 8mm;
}

.travel-print-root :deep(.tv-print-note) {
  margin-top: 6mm;
  font-size: 12px;
  color: #333;
}

@media print {
  .travel-print-root :deep(.tv-print-page) {
    width: auto;
    padding: 0;
    border: 0;
  }
}
</style>
