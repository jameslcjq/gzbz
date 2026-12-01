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
          <span>报账批次（含分批）</span>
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
            <el-button size="small" type="danger" @click="revertBatch">撤销该批</el-button>
          </div>
        </div>

        <div class="stat-bar">
          <span>已报完 <b>{{ tableData.length }}</b> 张发票，支付总额 <b>¥{{ totalAmount }}</b></span>
          <span v-if="batchNo" class="batch-info">当前批次：{{ batchNo }}</span>
          <span v-else class="batch-info">已按左侧批次区分显示</span>
        </div>

        <el-alert title="未报完的发票保留在待报发票中；每次报账金额请从左侧批次的‘查看报表’查看。" type="info" :closable="false" />
        <el-table
          :data="tableData"
          border
          size="small"
          :height="tableHeight"
          highlight-current-row
          :row-class-name="archivedRowClassName"
          @row-click="handleRowClick"
        >
          <el-table-column prop="batch_no" label="报完归档批次" width="130" show-overflow-tooltip />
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
          <!-- remark 是 OCR 出来的发票明细行，notes 才是登记时手填的备注（见 012_invoice_notes.sql）。
               这里原来把 remark 标成「备注」，于是报账后那一列换了内容，登记时写的那条哪也看不到。 -->
          <el-table-column prop="remark" label="发票内容" min-width="180" show-overflow-tooltip />
          <el-table-column prop="notes" label="备注" min-width="180" show-overflow-tooltip />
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
          <span class="pos-hint">{{ currentIndex >= 0 ? currentIndex + 1 : 0 }} / {{ tableData.length }}</span>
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
          <el-empty v-else description="该记录暂无可预览的原始票据文件" />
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
            <el-descriptions-item label="发票内容">{{ selectedRow?.remark }}</el-descriptions-item>
            <el-descriptions-item label="备注">
              <span class="preview-notes">{{ selectedRow?.notes }}</span>
            </el-descriptions-item>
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
            :disabled="reimbursementPrinting"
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
            :disabled="reimbursementPrinting"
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
      <el-tabs v-if="batchReportData" v-model="batchReportActiveTab" class="reimburse-tabs" :before-leave="() => !reimbursementPrinting">
        <el-tab-pane label="报账明细" name="detail">
          <div v-reimbursement-print-preview="'detail'" data-print-tab="detail" class="reimburse-print-root" :class="{ 'a4-frame': reimbursementShowA4Frame }" :style="reimbursementReportPrintStyle">
            <section class="print-sheet">
              <h2>{{ batchReportData.unitName }}{{ batchReportPrintMonth }}月份报账明细表</h2>
              <table class="print-table detail-print-table">
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>收款人</th>
                    <th>记账科目</th>
                    <th>金额</th>
                    <th class="note-col">备注</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in batchReportData.detailRows" :key="row.id">
                    <td>{{ row.seq }}</td>
                    <td>{{ row.payeeName }}</td>
                    <td>{{ row.reimbursementSubject }}</td>
                    <td class="money">{{ formatAmount(row.amount) }}</td>
                    <td class="note-col">{{ row.notes }}</td>
                  </tr>
                  <tr class="report-total-row">
                    <td colspan="3"><b>合计</b></td>
                    <td class="money"><b>{{ formatAmount(batchReportData.totalAmount) }}</b></td>
                    <td class="note-col"></td>
                  </tr>
                </tbody>
              </table>
            </section>
          </div>
        </el-tab-pane>

        <el-tab-pane label="报销凭证" name="voucher">
          <div data-print-tab="voucher" class="reimburse-print-root voucher-print-root" :style="reimbursementVoucherPrintStyle">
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
          <div v-reimbursement-print-preview="'import'" data-print-tab="import" class="reimburse-print-root" :class="{ 'a4-frame': reimbursementShowA4Frame }" :style="reimbursementImportPrintStyle">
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
import { ElMessage, ElMessageBox } from 'element-plus'
import voucherTemplateBackgroundUrl from '../../../assets/reimbursement-voucher.background.jpg'
import { enqueueIntegratedPush } from '@renderer/integration/integratedPushController'
import { buildExpenseSubjectSummary, displayActualPayee, formatAmount, formatGridAmount, formatImportCell, reimbursementVoucherTemplateItems, voucherTemplateItemStyle, voucherTemplateItemText } from './invoiceListHelpers'
import type { VoucherTemplateItem } from './invoiceListHelpers'
import { loadReimbursementPrintOptions, printReimbursementTab, reimbursementPrintPrinterLabel, reimbursementPrintSettings, reimbursementPrinterLabel, reimbursementPrinters, reimbursementReportPrintStyle, reimbursementImportPrintStyle, vReimbursementPrintPreview, reimbursementPrinting, reimbursementShowA4Frame, reimbursementVoucherPrintStyle, saveReimbursementPrinter } from './reimbursementPrint'
import ReimbursementPrintControls from './ReimbursementPrintControls.vue'
import { watchSyncDataRefresh } from '@renderer/syncDataRefresh'

// 工作台宿主用 v-if+v-show 保活本页；切回时靠 active 变化刷新批次和列表，否则报账后要重启才看到新批次。
const props = defineProps<{ active?: boolean }>()
watchSyncDataRefresh(
  () => props.active !== false,
  async () => { await loadBatches(); await loadData() },
  () => ElMessage.error('刷新已报发票失败，请重试')
)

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

let batchLoadSeq = 0
let archivedListLoadSeq = 0

async function loadBatches(selectLatest = false) {
  const seq = ++batchLoadSeq
  const res = await window.api.reimbursement.listBatches(yearMonth.value || undefined)
  if (seq !== batchLoadSeq) return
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
  const seq = ++archivedListLoadSeq
  const res = await window.api.reimbursement.listArchived({
    yearMonth: yearMonth.value || undefined,
    batchNo: batchNo.value || undefined,
    keyword: keyword.value || undefined,
  })
  if (seq !== archivedListLoadSeq) return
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
      return '待人工核实'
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
    case 'unknown':
      return 'warning'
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

function formatVoucherTemplateItem(item: VoucherTemplateItem) {
  return voucherTemplateItemText(
    item,
    String(batchReportData.value?.date || ''),
    reimbursementVoucherData.value
  )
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
  const root = document.querySelector<HTMLElement>(`.batch-report-dialog .reimburse-print-root[data-print-tab="${batchReportActiveTab.value}"]`)
  await printReimbursementTab(batchReportActiveTab.value, root)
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
  const meta = batchMeta(targetBatchNo)
  if (meta?.push_status === 'unknown') {
    try {
      await ElMessageBox.confirm(
        `批次 ${targetBatchNo} 上次推送结果不明（待人工核实）。为防止在财政一体化生成重复待支付记录，请先登录一体化门户「直接支付外部数据」核实该批次是否已经生成：`,
        '推送结果待人工核实',
        {
          type: 'warning',
          distinguishCancelAndClose: true,
          confirmButtonText: '门户已生成，标为成功',
          cancelButtonText: '门户未生成，重新推送',
        }
      )
      const markRes = await window.api.reimbursement.markBatchImportPushResult({
        batchNo: targetBatchNo,
        success: true,
        status: 'success',
        message: '人工核实门户已生成，确认为已推送',
      })
      if (!markRes.success) {
        ElMessage.error('更新核实状态失败: ' + markRes.error)
      } else {
        ElMessage.success(`批次 ${targetBatchNo} 已人工确认为推送成功`)
      }
      await loadBatches()
      return
    } catch (action) {
      if (action !== 'cancel') return
      try {
        await ElMessageBox.confirm(
          `请再次确认：您已登录一体化门户核实，确认批次 ${targetBatchNo} 尚未生成待支付记录，现在重新推送？`,
          '二次确认重新推送',
          { type: 'warning', confirmButtonText: '确认重新推送', cancelButtonText: '取消' }
        )
      } catch {
        return
      }
      const resetRes = await window.api.reimbursement.markBatchImportPushResult({
        batchNo: targetBatchNo,
        success: false,
        status: 'failed',
        message: '人工核实门户未生成，允许重新推送',
      })
      if (!resetRes.success) {
        ElMessage.error('重置核实状态失败: ' + resetRes.error)
        return
      }
      await loadBatches()
    }
  }
  preparingBatchPush.value = true
  try {
    const res = await window.api.reimbursement.prepareBatchImportPush(targetBatchNo)
    if (!res.success) {
      ElMessage.error('准备推送失败: ' + res.error)
      return
    }
    const data = res.data
    const batchLabel = `报账批次 ${data?.batchNo || targetBatchNo}`
    const accepted = enqueueIntegratedPush(
      [{
        kind: 'direct-pay',
        batchNo: data?.batchNo || targetBatchNo,
        importPath: data?.importPath || '',
        regenerated: Boolean(data?.regenerated),
        importFileHash: data?.importFileHash || '',
        recordCount: Number(data?.recordCount || data?.records?.length || 0),
        records: data?.records || [],
        label: batchLabel,
      }],
      [`直接支付 ${Number(data?.recordCount || data?.records?.length || 0)} 条`],
      batchLabel
    )
    if (!accepted) return
    ElMessage.success(data?.regenerated ? '导入表已重建，正在打开一体化系统推送' : '导入表已准备，正在打开一体化系统推送')
    await loadBatches()
  } catch (error: any) {
    ElMessage.error('准备推送失败: ' + (error?.message || String(error || '未知错误')))
  } finally {
    preparingBatchPush.value = false
  }
}

async function revertBatch() {
  if (!batchNo.value) return
  // 已推送或待核实的批次在一体化「直接支付外部数据」里可能已经有记录，本地撤销不会去删它；
  // 不先在一体化核实删掉就重新报账，同一笔钱会在一体化里出现两次。
  const pushed = selectedBatch.value?.push_status === 'success' || selectedBatch.value?.push_status === 'unknown'
  const pushedWarning = pushed
    ? '【注意：该批次已推送到一体化系统，本地撤销不会删除一体化里的记录，请先到一体化「直接支付外部数据」删除这批记录，否则重新报账会重复。】'
    : ''
  try {
    const { value: confirmText } = await ElMessageBox.prompt(
      `确认要撤销批次 ${batchNo.value} 吗？此操作会把批次里的发票退回"待报销"、差旅登记退回"未报账"，两者都可以重新报账。${pushedWarning}请输入 ok 确认：`,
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
    if (res.data?.wasPushed) {
      ElMessage.warning({ message: `已撤销 ${res.data?.affected} 条报账记录。该批次已推送过，请到一体化删除对应记录后再重新报账。`, duration: 8000 })
    } else {
      ElMessage.success(`已撤销 ${res.data?.affected} 条报账记录`)
    }
    batchNo.value = ''
    await loadBatches()
    await loadData()
  } catch {
    // 用户取消
  }
}

onMounted(async () => {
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
/* 备注多为多行金额拆分，弹窗里按原样换行显示，别挤成一行。 */
.preview-notes {
  white-space: pre-wrap;
  word-break: break-word;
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
  font-size: 15pt;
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
  font-size: 10pt;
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
/* 备注列只在屏幕上看，不上纸。
   报账明细表是要打出来归档报送的固定表样，上面那几档列宽是按 A4 可用的 17cm
   一格格凑出来的，硬塞第五列会把它挤变形。而备注要解决的是「这笔当时是怎么回事」
   ——查账时在屏幕上看得到就够了。想连打印一起要，删掉下面的 @media print 即可。
   备注多为多行金额拆分（"2360\A 90.16"），必须保留换行。 */
.detail-print-table .note-col {
  width: 45mm;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
}
@media print {
  .detail-print-table .note-col {
    display: none;
  }
}
/* 纸张预览由实际字体和最终比例分页；同一份页面直接用于打印。 */
.reimburse-print-root:not(.voucher-print-root) {
  font-family: var(--report-font, SimSun, "宋体", serif);
}
.reimbursement-generated-pages { display: none; }
.reimburse-print-root.a4-frame .reimbursement-preview-source { display: none; }
.reimburse-print-root.a4-frame .reimbursement-generated-pages { display: block; }
.reimbursement-preview-error { padding: 10px 12px; color: #a12622; background: #fff2ee; font-size: 13px; }
.detail-print-table th, .detail-print-table td { padding: 1.3mm 1.8mm; line-height: 1.35; }
.print-table .money { font-variant-numeric: tabular-nums; }
.print-table tr { break-inside: avoid; page-break-inside: avoid; }
@media screen {
  .reimburse-print-root.a4-frame { padding: 16px; overflow-x: auto; background: #7f8288; border-radius: 4px; }
  .reimburse-print-root.a4-frame .print-preview-page {
    margin: 0 auto 24px !important; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35); background: #fff;
  }
  .print-preview-page[data-paper="small"] .print-report-area { border-bottom: 1px dashed #aaa; box-sizing: border-box; }
  .report-preview-page-label { position: absolute; left: 15mm; bottom: 5mm; font: 12px sans-serif; color: #777; }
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
  /* 只按实物坐标定位；实际字形由打印前边界检查保护，避免固定16px框削掉字体底部。 */
  overflow: visible;
  color: #000;
  font-family: var(--voucher-font, SimSun, "宋体", serif);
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
  .reimbursement-preview-source,
  .reimbursement-preview-error,
  .report-preview-page-label,
  .reimbursement-preview-measuring { display: none !important; }
  .reimbursement-generated-pages { display: block !important; }
  .print-preview-page {
    height: 297mm !important; margin: 0 !important; box-shadow: none;
    break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always;
  }
  .print-preview-page:last-child { break-after: auto; page-break-after: auto; }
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
