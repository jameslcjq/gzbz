<template>
  <div class="integrated-data-page">
    <div class="toolbar">
      <el-input
        v-model="keyword"
        :placeholder="config.searchPlaceholder"
        clearable
        size="small"
        class="keyword-input"
        @keyup.enter="fetchData"
        @clear="fetchData"
      />
      <el-segmented
        v-model="syncStatus"
        size="small"
        :options="statusOptions"
        @change="fetchData"
      />
      <el-button size="small" :loading="loading" @click="fetchData">刷新</el-button>
      <span class="toolbar-spacer" />
      <span class="table-summary">
        当前 {{ activeCount }} 条
        <template v-if="staleCount">，历史 {{ staleCount }} 条</template>
      </span>
    </div>

    <el-table
      v-loading="loading"
      :data="tableData"
      border
      size="small"
      :height="tableHeight"
      highlight-current-row
      empty-text="暂无一体化数据，请先到一体化系统点击“导出直接支付”"
    >
      <el-table-column type="index" label="#" width="54" align="center" fixed="left" />
      <el-table-column label="状态" width="74" align="center" fixed="left">
        <template #default="{ row }">
          <el-tag size="small" :type="row.sync_status === 'active' ? 'success' : 'info'" effect="plain">
            {{ row.sync_status === 'active' ? '当前' : '历史' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        v-for="column in config.columns"
        :key="column.prop"
        :prop="column.prop"
        :label="column.label"
        :width="column.width"
        :min-width="column.minWidth"
        :align="column.align"
        show-overflow-tooltip
      >
        <template v-if="column.format === 'amount'" #default="{ row }">
          {{ formatAmount(row[column.prop]) }}
        </template>
      </el-table-column>
      <el-table-column prop="last_synced_at" label="入库时间" width="170" show-overflow-tooltip />
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'

type DataKind = 'entry' | 'notice'
type ColumnConfig = {
  prop: string
  label: string
  width?: number
  minWidth?: number
  align?: 'left' | 'center' | 'right'
  format?: 'amount'
}

const props = defineProps<{
  kind: DataKind
}>()

const configs: Record<DataKind, {
  repoName: 'integratedDirectPaymentEntry' | 'integratedDirectPaymentNotice'
  searchPlaceholder: string
  columns: ColumnConfig[]
}> = {
  entry: {
    repoName: 'integratedDirectPaymentEntry',
    searchPlaceholder: '搜索指标文号、项目、单位、科目',
    columns: [
      { prop: 'indicator_doc_no', label: '指标文号', width: 180 },
      { prop: 'project_name', label: '项目', minWidth: 180 },
      { prop: 'payable_balance', label: '可支付余额', width: 120, align: 'right', format: 'amount' },
      { prop: 'budget_unit_name', label: '预算单位', width: 180 },
      { prop: 'fund_nature', label: '资金性质', width: 180 },
      { prop: 'functional_subject', label: '支出功能分类科目', width: 220 },
      { prop: 'dept_economic_subject', label: '部门支出经济分类', width: 220 },
      { prop: 'gov_economic_subject', label: '政府支出经济分类', width: 220 },
      { prop: 'paid_amount', label: '已支付数', width: 120, align: 'right', format: 'amount' },
      { prop: 'indicator_amount', label: '指标下达数', width: 120, align: 'right', format: 'amount' },
      { prop: 'indicator_description', label: '指标说明', minWidth: 180 },
    ],
  },
  notice: {
    repoName: 'integratedDirectPaymentNotice',
    searchPlaceholder: '搜索通知书、凭证号、收款人、项目',
    columns: [
      { prop: 'notice_no', label: '入账通知书编号', width: 180 },
      { prop: 'payment_voucher_no', label: '支付凭证号', width: 160 },
      { prop: 'voucher_date', label: '凭证日期', width: 110 },
      { prop: 'pay_refund_amount', label: '支付（退款）金额', width: 140, align: 'right', format: 'amount' },
      { prop: 'payee_name', label: '收款人名称', width: 180 },
      { prop: 'payee_bank', label: '收款人开户行', width: 220 },
      { prop: 'payee_account', label: '收款人账号', width: 180 },
      { prop: 'budget_unit_name', label: '预算单位', width: 180 },
      { prop: 'budget_project', label: '预算项目', minWidth: 180 },
      { prop: 'fund_nature', label: '资金性质', width: 180 },
      { prop: 'dept_economic_subject', label: '部门支出经济分类', width: 220 },
      { prop: 'purpose', label: '用途', minWidth: 180 },
      { prop: 'print_count', label: '打印次数', width: 90, align: 'center' },
    ],
  },
}

const statusOptions = [
  { label: '当前', value: 'active' },
  { label: '历史', value: 'stale' },
  { label: '全部', value: '' },
]

const keyword = ref('')
const syncStatus = ref<'active' | 'stale' | ''>('active')
const tableData = ref<any[]>([])
const loading = ref(false)
const tableHeight = 'calc(100vh - 150px)'
const config = computed(() => configs[props.kind])
const activeCount = computed(() => tableData.value.filter((row) => row.sync_status === 'active').length)
const staleCount = computed(() => tableData.value.filter((row) => row.sync_status === 'stale').length)

function formatAmount(value: unknown) {
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  return num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

async function fetchData() {
  loading.value = true
  try {
    const res = await window.api.crud.search(config.value.repoName, {
      keyword: keyword.value.trim(),
      syncStatus: syncStatus.value,
    })
    if (!res.success) {
      ElMessage.error('读取一体化数据失败：' + res.error)
      return
    }
    tableData.value = Array.isArray(res.data) ? res.data : []
  } finally {
    loading.value = false
  }
}

watch(() => props.kind, () => {
  keyword.value = ''
  syncStatus.value = 'active'
  void fetchData()
})

onMounted(fetchData)
</script>

<style scoped>
.integrated-data-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.keyword-input {
  width: 280px;
}

.toolbar-spacer {
  flex: 1;
}

.table-summary {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
