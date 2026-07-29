<template>
  <div class="archived-page">
    <div class="filter-bar">
      <el-date-picker
        v-model="yearMonth"
        type="month"
        format="YYYY-MM"
        value-format="YYYY-MM"
        placeholder="选择年月"
        clearable
        size="small"
        style="width: 150px"
        @change="onMonthChange"
      />
      <el-input
        v-model="keyword"
        placeholder="发票号/销方/收款人"
        clearable
        size="small"
        style="width: 220px"
        @keyup.enter="loadData"
      />
      <el-button size="small" type="primary" @click="loadData">查询</el-button>
      <el-button size="small" @click="resetFilter">重置</el-button>
    </div>

    <div class="archive-workbench">
      <aside class="batch-panel">
        <div class="batch-panel-head">
          <span>批次列表</span>
          <el-tag size="small" effect="plain">{{ batches.length }} 批</el-tag>
        </div>
        <div class="batch-list">
          <button
            v-for="b in batches"
            :key="b.batch_no"
            type="button"
            class="batch-card"
            :class="[`push-${b.push_status || 'pending'}`, { active: batchNo === b.batch_no }]"
            @click="selectBatch(b.batch_no)"
          >
            <span class="batch-card-main">
              <b>{{ b.batch_no }}</b>
              <small>{{ b.date || '未记录日期' }} · {{ b.cnt }} 张</small>
            </span>
            <span class="batch-card-side">
              <span class="batch-amount">¥{{ Number(b.total_amount || 0).toFixed(2) }}</span>
              <el-tag size="small" :type="pushStatusTagType(b.push_status)" effect="plain">
                {{ pushStatusLabel(b.push_status) }}
              </el-tag>
            </span>
          </button>
          <el-empty v-if="!batches.length" description="暂无已报销批次" :image-size="72" />
        </div>
        <button
          type="button"
          class="batch-card batch-card-all"
          :class="{ active: !batchNo }"
          @click="selectBatch('')"
        >
          <span class="batch-card-main">
            <b>全部批次</b>
            <small>汇总查看，不执行批次动作</small>
          </span>
          <span class="batch-amount">¥{{ allBatchAmount }}</span>
        </button>
      </aside>

      <section class="archive-detail">
        <div class="batch-action-bar">
          <div class="batch-action-title">
            <strong>{{ selectedBatch ? `批次 ${selectedBatch.batch_no}` : '全部已报销发票' }}</strong>
            <el-tag v-if="selectedBatch" size="small" :type="pushStatusTagType(selectedBatch.push_status)">
              {{ pushStatusLabel(selectedBatch.push_status) }}
            </el-tag>
            <el-tag v-else size="small" effect="plain">汇总查看</el-tag>
            <span v-if="selectedBatch?.push_message" class="batch-message">{{ selectedBatch.push_message }}</span>
            <span v-if="selectedBatch?.last_error" class="batch-error">{{ selectedBatch.last_error }}</span>
          </div>
          <div v-if="selectedBatch" class="batch-actions">
            <el-button size="small" type="success" :loading="openingBatchReport" @click="viewBatchReport(selectedBatch.batch_no)">查看报表</el-button>
            <el-button size="small" :loading="openingBatchReport" @click="openBatchImport(selectedBatch.batch_no)">打开导入表</el-button>
            <el-button size="small" type="primary" :loading="preparingBatchPush" @click="prepareBatchPush(selectedBatch.batch_no)">推送报账</el-button>
            <el-button v-if="legacyExchangeEnabled" size="small" type="primary" plain :loading="buildingReimbursementPackage" @click="buildReimbursementPackage(selectedBatch.batch_no)">生成报账交换包</el-button>
            <el-button size="small" type="danger" @click="revertBatch">撤销该批</el-button>
          </div>
        </div>

        <div class="stat-bar">
          <span>共 <b>{{ tableData.length }}</b> 张发票，合计 <b>¥{{ totalAmount }}</b></span>
          <span v-if="batchNo" class="batch-info">当前批次：{{ batchNo }}</span>
          <span v-else class="batch-info">已按左侧批次区分显示</span>
        </div>

        <el-table
          :data="tableData"
          border
          size="small"
          :height="tableHeight"
          highlight-current-row
          :row-class-name="archivedRowClassName"
          @row-click="handleRowClick"
        >
          <el-table-column prop="batch_no" label="批次号" width="120" show-overflow-tooltip />
          <el-table-column label="推送状态" width="100" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="pushStatusTagType(batchMeta(row.batch_no)?.push_status)" effect="plain">
                {{ pushStatusLabel(batchMeta(row.batch_no)?.push_status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="payee_name" label="实际收款人" min-width="140" show-overflow-tooltip>
            <template #default="{ row }">{{ displayActualPayee(row) }}</template>
          </el-table-column>
          <el-table-column prop="seller_name" label="原收款人/销方" min-width="160" show-overflow-tooltip />
          <el-table-column prop="payee_bank" label="实际收款人开户行" min-width="180" show-overflow-tooltip />
          <el-table-column prop="payee_account" label="实际收款人账号" min-width="160" show-overflow-tooltip />
          <el-table-column prop="reimbursement_subject" label="记账科目" min-width="120" show-overflow-tooltip />
          <el-table-column prop="pay_amount" label="支付金额" width="120" align="right">
            <template #default="{ row }">{{ row.pay_amount != null ? `¥${Number(row.pay_amount).toFixed(2)}` : '' }}</template>
          </el-table-column>
          <el-table-column prop="summary" label="摘要" min-width="160" show-overflow-tooltip />
          <el-table-column prop="remark" label="备注" min-width="180" show-overflow-tooltip />
          <el-table-column label="预览" width="60" align="center">
            <template #default="{ row }">
              <el-button v-if="row.file_path" link type="primary" size="small" @click.stop="openPreviewDialog(row)">查看</el-button>
            </template>
          </el-table-column>
          <el-table-column label="批次报表" width="90" align="center" fixed="right">
            <template #default="{ row }">
              <el-button v-if="row.batch_no" link type="success" size="small" @click.stop="viewBatchReport(row.batch_no)">查看</el-button>
            </template>
          </el-table-column>
        </el-table>
      </section>
    </div>

    <!-- 全屏预览弹窗：左预览 + 右核心字段 -->
    <el-dialog v-model="previewDialogVisible" width="92%" top="3vh" :show-close="true" class="preview-dialog">
      <template #header>
        <div class="preview-header">
          <span>{{ selectedRow?.invoice_no || '' }} - {{ selectedRow?.seller_name || '' }}</span>
          <el-button-group size="small">
            <el-button :disabled="!hasPrev" @click="navigatePreview(-1)">上一张</el-button>
            <el-button :disabled="!hasNext" @click="navigatePreview(1)">下一张</el-button>
          </el-button-group>
          <span class="pos-hint">{{ currentIndex + 1 }} / {{ tableData.length }}</span>
          <el-button size="small" link @click="openExternal">外部打开</el-button>
        </div>
      </template>
      <div class="preview-split">
        <div class="preview-pane">
          <iframe v-if="previewKind === 'pdf'" :src="previewUrl" class="preview-frame" />
          <img v-else-if="previewKind === 'image'" :src="previewUrl" class="preview-image" />
          <el-empty v-else-if="previewKind === 'ofd'" description="OFD 文件暂不支持内置预览">
            <el-button type="primary" @click="openExternal">用系统默认程序打开</el-button>
          </el-empty>
        </div>
        <div class="info-pane">
          <el-descriptions :column="1" border size="small" class="info-desc">
            <el-descriptions-item label="实际收款人">{{ displayActualPayee(selectedRow) }}</el-descriptions-item>
            <el-descriptions-item label="原收款人/销方">{{ selectedRow?.seller_name }}</el-descriptions-item>
            <el-descriptions-item label="记账科目">{{ selectedRow?.reimbursement_subject }}</el-descriptions-item>
            <el-descriptions-item label="支付金额">
              <span v-if="selectedRow?.pay_amount != null" class="amount">¥{{ Number(selectedRow.pay_amount).toFixed(2) }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="摘要">{{ selectedRow?.summary }}</el-descriptions-item>
            <el-descriptions-item label="备注">{{ selectedRow?.remark }}</el-descriptions-item>
          </el-descriptions>
          <el-divider />
          <el-descriptions :column="1" border size="small" class="info-desc">
            <el-descriptions-item label="批次号">{{ selectedRow?.batch_no }}</el-descriptions-item>
            <el-descriptions-item label="发票号">{{ selectedRow?.invoice_no }}</el-descriptions-item>
            <el-descriptions-item label="开票日期">{{ selectedRow?.invoice_date }}</el-descriptions-item>
            <el-descriptions-item label="报账日期">{{ selectedRow?.reimbursement_date }}</el-descriptions-item>
            <el-descriptions-item label="销方">{{ selectedRow?.seller_name }}</el-descriptions-item>
            <el-descriptions-item label="价税合计">
              <span v-if="selectedRow?.total_amount != null">¥{{ Number(selectedRow.total_amount).toFixed(2) }}</span>
            </el-descriptions-item>
          </el-descriptions>
        </div>
      </div>
    </el-dialog>

    <el-dialog v-model="batchReportDialogVisible" width="94%" top="3vh" :show-close="true" class="batch-report-dialog" destroy-on-close>
      <template #header>
        <div class="preview-header">
          <span>批次报表 {{ batchReportData?.batchNo || activeBatchReportNo }}</span>
        </div>
      </template>
      <div v-if="batchReportData" class="batch-report-print-bar reimburse-no-print">
        <span class="batch-report-printer-label">报表打印机</span>
        <el-select
          v-model="reimbursementPrintSettings.reportPrinterName"
          size="small"
          filterable
          clearable
          placeholder="报表打印机"
          class="batch-report-printer-select"
          @change="saveReimbursementPrinter('report')"
        >
          <el-option
            v-for="printer in reimbursementPrinters"
            :key="printer.name"
            :label="reimbursementPrinterLabel(printer)"
            :value="printer.name"
          />
        </el-select>
        <span class="batch-report-printer-label">票据打印机</span>
        <el-select
          v-model="reimbursementPrintSettings.voucherPrinterName"
          size="small"
          filterable
          clearable
          placeholder="票据打印机"
          class="batch-report-printer-select"
          @change="saveReimbursementPrinter('voucher')"
        >
          <el-option
            v-for="printer in reimbursementPrinters"
            :key="printer.name"
            :label="reimbursementPrinterLabel(printer)"
            :value="printer.name"
          />
        </el-select>
        <el-button size="small" @click="printCurrentBatchReportTab">打印当前表（{{ batchReportPrinterLabel }}）</el-button>
        <ReimbursementPrintControls :tab="batchReportActiveTab" />
      </div>
      <el-tabs v-if="batchReportData" v-model="batchReportActiveTab" class="reimburse-tabs">
        <el-tab-pane label="报账明细" name="detail">
          <div class="reimburse-print-root" :class="{ 'a4-frame': reimbursementShowA4Frame }" :style="reimbursementReportPrintStyle">
            <section class="print-sheet">
              <h2>{{ batchReportData.unitName }}{{ batchReportPrintMonth }}月份报账明细表</h2>
              <table class="print-table detail-print-table">
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>收款人</th>
                    <th>记账科目</th>
                    <th>金额</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in batchReportData.detailRows" :key="row.id">
                    <td>{{ row.seq }}</td>
                    <td>{{ row.payeeName }}</td>
                    <td>{{ row.reimbursementSubject }}</td>
                    <td class="money">{{ formatAmount(row.amount) }}</td>
                  </tr>
                  <tr>
                    <td colspan="3"><b>合计</b></td>
                    <td class="money"><b>{{ formatAmount(batchReportData.totalAmount) }}</b></td>
                  </tr>
                </tbody>
              </table>
            </section>
          </div>
        </el-tab-pane>

        <el-tab-pane label="报销凭证" name="voucher">
          <div class="reimburse-print-root voucher-print-root" :style="reimbursementVoucherPrintStyle">
            <section class="print-sheet voucher-print-sheet">
              <div
                class="voucher-template-sheet"
                :style="{ backgroundImage: `url(${voucherTemplateBackgroundUrl})` }"
              >
                <span
                  v-for="item in reimbursementVoucherTemplateItems"
                  :key="item.id"
                  class="voucher-template-field"
                  :class="{ 'voucher-template-field-multiline': item.multiline }"
                  :style="voucherTemplateItemStyle(item)"
                >
                  {{ formatVoucherTemplateItem(item) }}
                </span>
              </div>
            </section>
          </div>
        </el-tab-pane>

        <el-tab-pane label="导入用" name="import">
          <div class="reimburse-print-root" :style="reimbursementReportPrintStyle">
            <section class="print-sheet">
              <h2>导入用电子表格</h2>
              <table class="print-table import-print-table">
                <thead>
                  <tr>
                    <th v-for="header in batchReportData.importHeaders" :key="header">{{ header }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rowIndex) in batchReportData.importRows" :key="rowIndex">
                    <td v-for="header in batchReportData.importHeaders" :key="header">
                      {{ formatImportCell(row, header) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </div>
        </el-tab-pane>
      </el-tabs>
      <el-empty v-else description="暂无报表数据" />
      <template #footer>
        <el-button v-if="batchReportData" @click="printCurrentBatchReportTab">打印当前表（{{ batchReportPrinterLabel }}）</el-button>
        <el-button @click="batchReportDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import voucherTemplateBackgroundUrl from '../../../assets/reimbursement-voucher.background.jpg'
import { pendingPushQueue, requestSwitchToIntegration } from '@renderer/automation/portalPushQueue'
import { loadReimbursementPrintOptions, printReimbursementTab, reimbursementPrintPrinterLabel, reimbursementPrintSettings, reimbursementPrinterLabel, reimbursementPrinters, reimbursementReportPrintStyle, reimbursementShowA4Frame, reimbursementVoucherPrintStyle, saveReimbursementPrinter } from './reimbursementPrint'
import ReimbursementPrintControls from './ReimbursementPrintControls.vue'

// 工作台宿主用 v-if+v-show 保活本页；切回时靠 active 变化刷新批次和列表，否则报账后要重启才看到新批次。
const props = defineProps<{ active?: boolean }>()
watch(
  () => props.active,
  (now, was) => {
    if (now && was === false) {
      void loadBatches()
      void loadData()
    }
  }
)

type VoucherTemplateItem = {
  id: string
  field: string
  format: string
  left: number
  top: number
  width: number
  height: number
  fontSize: number
  alignment?: 0 | 1 | 2
  multiline?: boolean
}

type BatchSummary = {
  batch_no: string
  cnt: number
  total_amount: number
  date: string
  import_path?: string
  import_status?: string
  push_status?: string
  push_started_at?: string
  push_finished_at?: string
  push_message?: string
  last_error?: string
}

const VOUCHER_TEMPLATE_DPI = 96
const reimbursementVoucherTemplateItems: VoucherTemplateItem[] = [
  { id: 'actual-accounting', field: '实际付款金额', format: '会计专用', left: 490, top: 317.22046, width: 100, height: 16, fontSize: 11 },
  { id: 'actual-upper', field: '实际付款金额', format: '大写金额', left: 250, top: 317.22046, width: 230, height: 16, fontSize: 11 },
  { id: 'payment-order-accounting', field: '支付令', format: '会计专用', left: 490, top: 351.22046, width: 100, height: 16, fontSize: 11 },
  { id: 'payment-order-upper', field: '支付令', format: '大写金额', left: 250, top: 351.22046, width: 230, height: 16, fontSize: 11 },
  { id: 'subjects', field: '科目', format: '无', left: 603, top: 246.22047, width: 200, height: 225, fontSize: 11, multiline: true },
  { id: 'unpaid-upper', field: '未付款金额', format: '大写金额', left: 250, top: 287.22046, width: 230, height: 16, fontSize: 11 },
  { id: 'unpaid-accounting', field: '未付款金额', format: '会计专用', left: 490, top: 287.22046, width: 100, height: 16, fontSize: 11 },
  { id: 'reimburse-upper', field: '报销金额', format: '大写金额', left: 250, top: 192.22047, width: 230, height: 16, fontSize: 11 },
  { id: 'reimburse-accounting', field: '报销金额', format: '会计专用', left: 490, top: 192.22047, width: 100, height: 16, fontSize: 11 },
  { id: 'month', field: '报账单位', format: '当前月', left: 482, top: 133.22047, width: 35, height: 16, fontSize: 11 },
  { id: 'day', field: '报账单位', format: '当前日', left: 530, top: 133.22047, width: 35, height: 16, fontSize: 11 },
  { id: 'year', field: '报账单位', format: '当前年', left: 415, top: 133.22047, width: 35, height: 16, fontSize: 11 },
  { id: 'unit', field: '报账单位', format: '无', left: 160, top: 133.22047, width: 140, height: 16, fontSize: 11 },
]

const yearMonth = ref<string>('')
const batchNo = ref<string>('')
const keyword = ref<string>('')
const tableData = ref<any[]>([])
const batches = ref<BatchSummary[]>([])
const tableHeight = 'calc(100vh - 248px)'
const selectedRow = ref<any>(null)
const previewDialogVisible = ref(false)
const openingBatchReport = ref(false)
const preparingBatchPush = ref(false)
const legacyExchangeEnabled = ref(true)
// 内网执行端：生成报账独立交换包（外网封包 → 摆渡 → 内网导入推送）。详见 docs/runner-executor-redesign-2026-06.md §4.5。
const buildingReimbursementPackage = ref(false)
const batchReportDialogVisible = ref(false)
const batchReportData = ref<any | null>(null)
const activeBatchReportNo = ref('')
const batchReportActiveTab = ref<'detail' | 'voucher' | 'import'>('detail')

const currentIndex = computed(() => {
  if (!selectedRow.value) return -1
  return tableData.value.findIndex((r: any) => r.id === selectedRow.value.id)
})
const hasPrev = computed(() => currentIndex.value > 0)
const hasNext = computed(() => currentIndex.value >= 0 && currentIndex.value < tableData.value.length - 1)

const previewKind = computed<'pdf' | 'image' | 'ofd' | 'unknown' | 'none'>(() => {
  const p = (selectedRow.value?.file_path || '').toLowerCase()
  if (!p) return 'none'
  if (p.endsWith('.pdf')) return 'pdf'
  if (/\.(jpe?g|png|bmp|webp|tiff?|gif)$/.test(p)) return 'image'
  if (p.endsWith('.ofd')) return 'ofd'
  return 'unknown'
})

const previewUrl = computed(() => {
  const p = selectedRow.value?.file_path
  if (!p) return ''
  const url = 'safe-file://local/file?p=' + encodeURIComponent(p)
  return previewKind.value === 'pdf' ? `${url}#pagemode=none&navpanes=0&zoom=100` : url
})

const totalAmount = computed(() =>
  tableData.value.reduce((sum, r) => sum + (r.pay_amount ?? r.total_amount ?? 0), 0).toFixed(2)
)

const allBatchAmount = computed(() =>
  batches.value.reduce((sum, row) => sum + Number(row.total_amount || 0), 0).toFixed(2)
)

function displayActualPayee(row?: any) {
  if (!row) return '-'
  return row.payee_type === 'advance'
    ? (row.reimburser_name || row.payee_name || '-')
    : (row.payee_name || row.seller_name || '-')
}

const batchMap = computed(() => new Map(batches.value.map(row => [row.batch_no, row])))
const selectedBatch = computed(() => batchNo.value ? batchMap.value.get(batchNo.value) || null : null)

const batchReportPrintMonth = computed(() => {
  const date = String(batchReportData.value?.date || '')
  const month = date.slice(5, 7).replace(/^0/, '')
  return month ? `${month}` : ''
})

const reimbursementVoucherData = computed<Record<string, string>>(() => {
  const total = Number(batchReportData.value?.totalAmount || 0)
  const actualAmount = Math.max(0, total)
  const subjectSummary = buildExpenseSubjectSummary(batchReportData.value?.voucherRows || [], total)
  return {
    '项目': '报账',
    '报账单位': String(batchReportData.value?.unitName || ''),
    '报销金额': formatGridAmount(total),
    '未付款金额': '',
    '实际付款金额': formatGridAmount(actualAmount),
    '支付令': formatGridAmount(actualAmount),
    '科目': subjectSummary,
  }
})

function defaultMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

async function loadBatches(selectLatest = false) {
  const res = await window.api.reimbursement.listBatches(yearMonth.value || undefined)
  if (res.success) {
    batches.value = res.data || []
    if (selectLatest) {
      batchNo.value = batches.value[0]?.batch_no || ''
    } else if (batchNo.value && !batches.value.some(row => row.batch_no === batchNo.value)) {
      batchNo.value = ''
    }
  }
}

async function loadData() {
  const res = await window.api.reimbursement.listArchived({
    yearMonth: yearMonth.value || undefined,
    batchNo: batchNo.value || undefined,
    keyword: keyword.value || undefined,
  })
  if (res.success) tableData.value = res.data || []
}

function selectBatch(targetBatchNo: string) {
  batchNo.value = targetBatchNo
  loadData()
}

async function onMonthChange() {
  await loadBatches(true)
  await loadData()
}

async function resetFilter() {
  yearMonth.value = defaultMonth()
  keyword.value = ''
  await loadBatches(true)
  await loadData()
}

function batchMeta(targetBatchNo: string): BatchSummary | undefined {
  return batchMap.value.get(targetBatchNo)
}

function pushStatusLabel(status?: string) {
  switch (status) {
    case 'success':
      return '已推送'
    case 'failed':
      return '推送失败'
    case 'pushing':
      return '推送中'
    case 'unknown':
      return '待核对'
    case 'pending':
    default:
      return '待推送'
  }
}

function pushStatusTagType(status?: string): 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'success':
      return 'success'
    case 'failed':
      return 'danger'
    case 'pushing':
      return 'warning'
    case 'unknown':
      return 'info'
    case 'pending':
    default:
      return 'info'
  }
}

function archivedRowClassName({ row }: { row: any }) {
  if (!batchNo.value) return ''
  return row.batch_no === batchNo.value ? 'row-current-batch' : 'row-other-batch'
}

function handleRowClick(row: any) {
  openPreviewDialog(row)
}

function openPreviewDialog(row: any) {
  if (!row.file_path) {
    ElMessage.warning('该发票没有原件')
    return
  }
  selectedRow.value = row
  previewDialogVisible.value = true
}

function navigatePreview(delta: number) {
  const idx = currentIndex.value + delta
  if (idx >= 0 && idx < tableData.value.length) {
    selectedRow.value = tableData.value[idx]
  }
}

async function openExternal() {
  if (selectedRow.value?.file_path) await window.api.invoice.openFile(selectedRow.value.file_path)
}

function formatCurrency(value: any) {
  const n = Number(value || 0)
  return `¥${Number.isFinite(n) ? n.toFixed(2) : '0.00'}`
}

// 打印表里的金额：纯数字，不带 ¥。屏幕上的汇总仍用 formatCurrency 带符号。
function formatAmount(value: any) {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n.toFixed(2) : '0.00'
}

function formatImportCell(row: Record<string, any>, header: string) {
  const value = row?.[header]
  if (header.includes('金额') || header.includes('实际付款')) {
    const n = Number(value || 0)
    return Number.isFinite(n) ? n.toFixed(2) : '0.00'
  }
  return value ?? ''
}

function pxToTemplateMm(px: number) {
  return px / VOUCHER_TEMPLATE_DPI * 25.4
}

function voucherTemplateItemStyle(item: VoucherTemplateItem) {
  const textAlign: CSSProperties['textAlign'] = item.alignment === 1 ? 'center' : item.alignment === 2 ? 'right' : 'left'
  return {
    left: `${pxToTemplateMm(item.left)}mm`,
    top: `${pxToTemplateMm(item.top)}mm`,
    width: `${pxToTemplateMm(item.width)}mm`,
    height: `${pxToTemplateMm(item.height)}mm`,
    fontSize: `${item.fontSize}pt`,
    textAlign,
  } satisfies CSSProperties
}

function formatVoucherTemplateItem(item: VoucherTemplateItem) {
  if (item.format === '当前年' || item.format === '当前月' || item.format === '当前日') {
    const parts = getDateParts(String(batchReportData.value?.date || ''))
    if (item.format === '当前年') return parts.year
    if (item.format === '当前月') return parts.month
    return parts.day
  }
  const value = reimbursementVoucherData.value[item.field] || ''
  return convertVoucherValueByFormat(value, item.format)
}

function getDateParts(dateText: string) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? new Date(`${dateText}T00:00:00`) : new Date()
  return {
    year: String(d.getFullYear()),
    month: String(d.getMonth() + 1),
    day: String(d.getDate()),
  }
}

function buildExpenseSubjectSummary(rows: any[], total: number) {
  const lines = rows
    .filter(row => row?.reimbursementSubject && Number(row?.amount || 0) > 0)
    .map(row => `${row.reimbursementSubject} ${formatGridAmount(row.amount)}`)
  if (lines.length) lines.push(`汇总 ${formatGridAmount(total)}`)
  return lines.join('\n')
}

function formatGridAmount(value: any) {
  const n = Number(value || 0)
  if (!Number.isFinite(n) || n === 0) return ''
  return Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
}

function convertVoucherValueByFormat(value: string, format: string) {
  if (!value || !format || format === '无') return value
  if (format === '大写金额' || format === '支票大写金额' || format === '24' || format === '1') {
    return toUpperMoney(value)
  }
  if (format === '会计专用' || format === '货币数字' || format === '4') {
    return toAccountingMoney(value)
  }
  return value
}

const UPPER_DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']

function toAccountingMoney(value: string) {
  const n = Number(String(value).replace(/[¥￥,\s]/g, ''))
  if (!Number.isFinite(n)) return value
  return `¥${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function toUpperMoney(value: string) {
  const n = Number(String(value).replace(/[¥￥,\s]/g, ''))
  if (!Number.isFinite(n)) return value
  if (n === 0) return '零元整'
  const negative = n < 0
  const amount = Math.abs(Math.round(n * 100) / 100)
  const intPart = Math.floor(amount)
  const cents = Math.round((amount - intPart) * 100)
  const jiao = Math.floor(cents / 10)
  const fen = cents % 10
  let text = negative ? '负' : ''
  if (intPart > 0) text += `${convertUpperInteger(intPart)}元`
  if (jiao > 0) {
    text += `${UPPER_DIGITS[jiao]}角`
  } else if (intPart > 0 && fen > 0) {
    text += '零'
  }
  text += fen > 0 ? `${UPPER_DIGITS[fen]}分` : '整'
  return text
}

function convertUpperInteger(value: number) {
  const yi = Math.floor(value / 100000000)
  const wan = Math.floor((value % 100000000) / 10000)
  const rest = value % 10000
  let text = ''
  if (yi > 0) {
    text += `${convertUpperFour(yi)}亿`
    if (wan === 0 && rest > 0) text += '零'
    else if (wan > 0 && wan < 1000) text += '零'
  }
  if (wan > 0) {
    text += `${convertUpperFour(wan)}万`
    if (rest > 0 && rest < 1000) text += '零'
  }
  if (rest > 0) text += convertUpperFour(rest)
  return text || '零'
}

function convertUpperFour(value: number) {
  const qian = Math.floor(value / 1000)
  const bai = Math.floor((value % 1000) / 100)
  const shi = Math.floor((value % 100) / 10)
  const ge = value % 10
  let text = ''
  if (qian > 0) text += `${UPPER_DIGITS[qian]}仟`
  if (bai > 0) text += `${UPPER_DIGITS[bai]}佰`
  else if (qian > 0 && (shi > 0 || ge > 0)) text += '零'
  if (shi > 0) text += `${UPPER_DIGITS[shi]}拾`
  else if ((qian > 0 || bai > 0) && ge > 0 && !text.endsWith('零')) text += '零'
  if (ge > 0) text += UPPER_DIGITS[ge]
  return text
}

async function viewBatchReport(targetBatchNo: string) {
  if (!targetBatchNo) return
  openingBatchReport.value = true
  try {
    const res = await window.api.reimbursement.getBatchReport(targetBatchNo)
    if (!res.success) {
      ElMessage.error('查看批次报表失败: ' + res.error)
      return
    }
    activeBatchReportNo.value = targetBatchNo
    batchReportData.value = res.data || null
    batchReportActiveTab.value = 'detail'
    batchReportDialogVisible.value = true
    void loadReimbursementPrintOptions()
  } catch (error: any) {
    ElMessage.error('查看批次报表失败: ' + (error?.message || String(error || '未知错误')))
  } finally {
    openingBatchReport.value = false
  }
}

const batchReportPrinterLabel = computed(() => reimbursementPrintPrinterLabel(batchReportActiveTab.value))

async function printCurrentBatchReportTab() {
  if (!batchReportData.value) return
  await printReimbursementTab(batchReportActiveTab.value)
}

async function openBatchImport(targetBatchNo: string) {
  if (!targetBatchNo) return
  openingBatchReport.value = true
  try {
    const res = await window.api.reimbursement.openBatchReport(targetBatchNo, 'import')
    if (!res.success) {
      ElMessage.error('打开导入表失败: ' + res.error)
      return
    }
    if (res.data?.regenerated) {
      ElMessage.success('原导入表未找到，已按该批已报销发票重建并打开')
    }
    await loadBatches()
  } catch (error: any) {
    ElMessage.error('打开导入表失败: ' + (error?.message || String(error || '未知错误')))
  } finally {
    openingBatchReport.value = false
  }
}

async function prepareBatchPush(targetBatchNo: string) {
  if (!targetBatchNo) return
  preparingBatchPush.value = true
  try {
    const res = await window.api.reimbursement.prepareBatchImportPush(targetBatchNo)
    if (!res.success) {
      ElMessage.error('准备推送失败: ' + res.error)
      return
    }
    const data = res.data
    requestSwitchToIntegration()
    pendingPushQueue.value.push({
      kind: 'direct-pay',
      batchNo: data?.batchNo || targetBatchNo,
      importPath: data?.importPath || '',
      regenerated: Boolean(data?.regenerated),
      importFileHash: data?.importFileHash || '',
      recordCount: Number(data?.recordCount || data?.records?.length || 0),
      records: data?.records || [],
      label: `报账批次 ${data?.batchNo || targetBatchNo}`,
    })
    ElMessage.success(data?.regenerated ? '导入表已重建，正在打开一体化系统推送' : '导入表已准备，正在打开一体化系统推送')
    await loadBatches()
  } catch (error: any) {
    ElMessage.error('准备推送失败: ' + (error?.message || String(error || '未知错误')))
  } finally {
    preparingBatchPush.value = false
  }
}

// 外网：把该批次封成独立报账交换包，输出到交换 outbox 并复制到摆渡盘，供内网执行端导入推送。
async function buildReimbursementPackage(targetBatchNo: string) {
  if (!targetBatchNo) return
  buildingReimbursementPackage.value = true
  try {
    const res = await window.api.reimbursement.buildPushExchangePackage(targetBatchNo)
    if (!res.success || !res.data) {
      ElMessage.error('生成报账交换包失败: ' + (res.error || '未知错误'))
      return
    }
    const data = res.data
    const mediaText = data.copiedToMedia ? '，已复制到摆渡盘' : '，已存到本机交换 outbox（摆渡盘未连接）'
    ElMessage.success(`已生成报账交换包（${data.recordCount} 条）${mediaText}`)
  } catch (error: any) {
    ElMessage.error('生成报账交换包失败: ' + (error?.message || String(error || '未知错误')))
  } finally {
    buildingReimbursementPackage.value = false
  }
}

async function revertBatch() {
  if (!batchNo.value) return
  try {
    const { value: confirmText } = await ElMessageBox.prompt(
      `确认要撤销批次 ${batchNo.value} 吗？此操作会把所有发票退回"待报销"状态。请输入 ok 确认：`,
      '撤销报账',
      {
        confirmButtonText: '确认撤销',
        cancelButtonText: '取消',
        inputPattern: /^\s*ok\s*$/i,
        inputErrorMessage: '请输入 ok 确认',
      }
    )
    const res = await window.api.reimbursement.revertBatch(batchNo.value, confirmText || '')
    if (!res.success) { ElMessage.error(res.error || '撤销失败'); return }
    ElMessage.success(`已撤销 ${res.data?.affected} 张发票`)
    batchNo.value = ''
    await loadBatches()
    await loadData()
  } catch {
    // 用户取消
  }
}

onMounted(async () => {
  try {
    legacyExchangeEnabled.value = !(await window.salaryApi.getUnifiedSyncStatus()).paired
  } catch {
    legacyExchangeEnabled.value = true
  }
  yearMonth.value = defaultMonth()
  await loadBatches(true)
  await loadData()
})
</script>

<style scoped>
.archived-page { display: flex; flex-direction: column; height: 100%; }
.filter-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.archive-workbench {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 12px;
  flex: 1;
  min-height: 0;
}
.batch-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  overflow: hidden;
}
.batch-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  margin-bottom: 10px;
  color: var(--text-2);
  font-weight: 600;
}
.batch-list {
  flex: 1;
  min-height: 0;
  padding-right: 2px;
  overflow-y: auto;
}
.batch-card {
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 76px;
  margin: 0 0 8px;
  padding: 10px 11px;
  border: 1px solid var(--border);
  border-left: 4px solid var(--primary);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}
.batch-card:hover {
  border-color: var(--primary-soft-2);
  background: #f8fbff;
}
.batch-card.active {
  border-color: var(--primary);
  background: var(--primary-soft);
}
.batch-card.push-success { border-left-color: var(--success); }
.batch-card.push-failed { border-left-color: var(--danger); }
.batch-card.push-pushing { border-left-color: var(--warn); }
.batch-card.push-unknown { border-left-color: var(--text-muted); }
.batch-card-all {
  flex-shrink: 0;
  margin-top: 8px;
  margin-bottom: 0;
  border-left-color: var(--text-muted);
  box-shadow: 0 -8px 18px rgba(15, 23, 42, 0.04), var(--shadow-sm);
}
.batch-card-main {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.batch-card-main b {
  font-size: 13px;
}
.batch-card-main small {
  color: var(--text-3);
  font-size: 12px;
}
.batch-card-side {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: space-between;
  flex-shrink: 0;
}
.batch-amount {
  color: var(--text-2);
  font-weight: 700;
  white-space: nowrap;
}
.archive-detail {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.batch-action-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 42px;
  margin-bottom: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
}
.batch-action-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.batch-message {
  color: var(--text-3);
  font-size: 12px;
}
.batch-error {
  color: var(--danger);
  font-size: 12px;
}
.batch-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.stat-bar {
  display: flex;
  gap: 16px;
  padding: 6px 10px;
  margin-bottom: 8px;
  background: #f5f7fa;
  border-radius: 4px;
  font-size: 13px;
  color: #606266;
}
.batch-info { color: #409eff; }
:deep(.row-current-batch) {
  background-color: #f5f9ff !important;
}
:deep(.row-other-batch) {
  color: var(--text-3);
}
.preview-header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-right: 30px;
}
.preview-header .pos-hint {
  color: #909399;
  font-size: 13px;
}
.preview-split {
  display: flex;
  gap: 12px;
  height: 82vh;
}
.preview-pane {
  flex: 1;
  min-width: 0;
  background: #f5f7fa;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  display: flex;
  align-items: stretch;
  justify-content: center;
  overflow: hidden;
}
.info-pane {
  flex: 0 0 360px;
  overflow-y: auto;
}
.info-desc :deep(.el-descriptions__label) {
  width: 90px;
}
.info-pane .amount {
  color: #f56c6c;
  font-weight: bold;
}
.preview-frame {
  width: 100%;
  height: 100%;
  border: 0;
}
.preview-image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
:deep(.preview-dialog .el-dialog__body) {
  padding: 0 20px 20px;
}
.reimburse-tabs :deep(.el-tabs__content) {
  overflow: visible;
}
.reimburse-print-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.print-sheet {
  padding: 18px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  background: #fff;
}
.print-sheet h2 {
  margin: 0 0 14px;
  text-align: center;
  font-size: 18px;
  font-weight: 700;
}
.print-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 13px;
}
.print-table th,
.print-table td {
  border: 1px solid #303133;
  padding: 6px 8px;
  line-height: 1.45;
  word-break: break-word;
}
.print-table th {
  text-align: center;
  background: #f2f6fc;
}
.print-table .money {
  text-align: right;
}
.import-print-table {
  min-width: 980px;
  table-layout: auto;
}
/* 报账明细表：整张表按内容收缩后居中，不再撑满纸面。
   撑满时富余宽度会摊给各列，内容短的时候列就显得空。 */
.detail-print-table {
  table-layout: auto;
  width: auto;
  max-width: 100%;
  margin: 0 auto;
  font-size: 12px;
}
.detail-print-table .money {
  white-space: nowrap;
}
/* 序号列表头本来就居中，单元格走默认左对齐，两边对不齐。 */
.detail-print-table td:first-child {
  text-align: center;
}
/* 收款人吃掉大部分宽度后序号列会被挤到"序/号"两行，钉住不换行。 */
.detail-print-table th:first-child {
  white-space: nowrap;
}
/* 列宽：收款人目标 12cm，记账科目与金额各不少于 2.5cm，内容超出再自动加宽。
   只写在表头单元格上——自动布局按整列取最大值定宽，而合计行是 colspan 合并单元格，
   写在 td 上会用 nth-child 错位命中金额列。
   收款人用 width 而不是 min-width：12+2.5+2.5+序号 ≈ 18.1cm 超过纸面可用的 17cm
   （A4 减左右各 2cm），min-width 是硬下限会把表顶出纸外、打印裁掉一截；
   width 是软目标，放得下就给 12cm，放不下自动收窄。想真拿到 12cm 就把左右边距调小。 */
.detail-print-table thead th:nth-child(2) {
  width: 120mm;
}
.detail-print-table thead th:nth-child(3),
.detail-print-table thead th:nth-child(4) {
  min-width: 25mm;
}
/* 表头不要底色，打印出来才是干净的白底黑框。 */
.detail-print-table th {
  background: transparent;
}
/* 报表打印偏移：变量由打印根节点按当前设置注入，未设置时为 0。
   页边距不能走变量（@page 不认 var），打印前在 reimbursementPrint.ts 里注入。 */
/* A4 参考框只在屏幕上画：虚线是纸边，内缩的留白就是当前页边距。
   必须限定 @media screen，否则打印时会把框线打出来、页边距还会叠一遍。 */
@media screen {
  /* 灰底是"桌面"：弹窗底色和纸都是白的，不铺灰就分不清哪里是纸边、
     页边距留了多少。纸居中摆在上面，横向放不下时可以滚。 */
  .reimburse-print-root.a4-frame {
    padding: 16px;
    overflow-x: auto;
    background: #7f8288;
    border-radius: 4px;
  }
  .reimburse-print-root.a4-frame .print-sheet {
    width: 210mm;
    min-height: 297mm;
    margin: 0 auto;
    box-sizing: border-box;
    padding: var(--report-margin, 12mm) var(--report-side-margin, 20mm);
    border: 0;
    border-radius: 0;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    background: #fff;
  }
}
.reimburse-print-root:not(.voucher-print-root) .print-sheet {
  transform: translate(var(--report-offset-x, 0mm), var(--report-offset-y, 0mm));
  transform-origin: top left;
}
.voucher-print-root {
  overflow-x: auto;
}
.voucher-print-sheet {
  width: 230mm;
  min-height: 132mm;
  box-sizing: border-box;
  padding: 0;
}
.voucher-template-sheet {
  position: relative;
  width: 230mm;
  height: 132mm;
  box-sizing: border-box;
  background-color: #fff;
  background-repeat: no-repeat;
  background-position: 0 0;
  background-size: 100% 100%;
  overflow: hidden;
}
.voucher-template-field {
  position: absolute;
  box-sizing: border-box;
  display: block;
  overflow: hidden;
  color: #000;
  font-family: SimSun, "宋体", serif;
  line-height: 1.16;
  white-space: nowrap;
  /* 套打对位：字段整体相对模板挪动，屏幕上看到的位移就是打印出来的位移。 */
  transform: translate(var(--voucher-offset-x, 0mm), var(--voucher-offset-y, 0mm));
}
.voucher-template-field-multiline {
  white-space: pre-wrap;
  line-height: 1.25;
}
:deep(.batch-report-dialog .el-dialog__body) {
  padding-top: 0;
}
.batch-report-print-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.batch-report-printer-label {
  font-size: 13px;
  color: #606266;
}
.batch-report-printer-select {
  width: 240px;
}
/* 打印隔离：与 InvoiceList 报账弹窗同一套规则——只让当前可见的 .reimburse-print-root 上纸。 */
@media print {
  :global(body *) {
    visibility: hidden !important;
  }
  .reimburse-print-root,
  .reimburse-print-root * {
    visibility: visible !important;
  }
  .reimburse-print-root {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    display: block;
    color: #000;
    background: #fff;
  }
  .reimburse-no-print,
  :deep(.el-dialog__header),
  :deep(.el-dialog__footer) {
    display: none !important;
  }
  .print-sheet {
    border: none;
    border-radius: 0;
    padding: 0;
    margin: 0;
  }
  .voucher-print-root,
  .voucher-print-sheet {
    width: 230mm;
  }
  .voucher-print-sheet {
    min-height: 132mm;
    box-sizing: border-box;
    padding: 0;
  }
  .voucher-template-sheet {
    width: 230mm;
    height: 132mm;
    background-image: none !important;
  }
  @page {
    size: A4 portrait;
    margin: 12mm;
  }
}
</style>
