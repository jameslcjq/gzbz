<template>
  <div class="risk-page">
    <div class="risk-toolbar">
      <div>
        <h2>发票风险中心</h2>
        <p>集中查看重复、金额、验真、附件和收款账户异常</p>
      </div>
      <el-button type="primary" :loading="loading" @click="loadRisks">刷新</el-button>
    </div>

    <div class="risk-summary">
      <div v-for="item in summary" :key="item.key" class="risk-stat">
        <span>{{ item.label }}</span>
        <b>{{ item.count }}</b>
      </div>
    </div>

    <el-table :data="riskRows" border stripe size="small" height="calc(100vh - 260px)">
      <el-table-column prop="level" label="级别" width="80">
        <template #default="{ row }">
          <el-tag :type="row.level === '高' ? 'danger' : row.level === '中' ? 'warning' : 'info'" size="small">
            {{ row.level }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="risk" label="风险" min-width="150" show-overflow-tooltip />
      <el-table-column prop="seller_name" label="销方" min-width="180" show-overflow-tooltip />
      <el-table-column prop="invoice_no" label="发票号" min-width="120" show-overflow-tooltip />
      <el-table-column prop="invoice_date" label="日期" width="110" />
      <el-table-column prop="payee_name" label="收款人" min-width="150" show-overflow-tooltip />
      <el-table-column prop="amountLabel" label="金额" width="120" align="right" />
      <el-table-column prop="reason" label="说明" min-width="260" show-overflow-tooltip />
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { Invoice } from '../../../../shared/types/reimbursement'

type RiskRow = Invoice & {
  risk: string
  reason: string
  level: '高' | '中' | '低'
  amountLabel: string
}

const loading = ref(false)
const invoices = ref<Invoice[]>([])

const riskRows = computed<RiskRow[]>(() => {
  const rows: RiskRow[] = []
  for (const invoice of invoices.value) {
    const notes = String(invoice.notes || '')
    const amount = Number(invoice.pay_amount ?? invoice.total_amount ?? 0)
    const base = {
      ...invoice,
      amountLabel: Number.isFinite(amount) ? `¥${amount.toFixed(2)}` : '',
    }
    if (invoice.dup_warning_id) {
      rows.push({ ...base, risk: '疑似重复', reason: `与记录 #${invoice.dup_warning_id} 三要素相同`, level: '高' })
    }
    if (/金额需核对|金额冲突|PENDING_AMOUNT/.test(notes) || invoice.import_status === 'PENDING_AMOUNT') {
      rows.push({ ...base, risk: '金额待核对', reason: notes || '识别链路标记金额需要人工确认', level: '高' })
    }
    if (invoice.verify_status !== 'auto' && invoice.amount_source !== 'platform') {
      rows.push({ ...base, risk: '未完成验真', reason: invoice.verify_source || '未见平台或自动验真结果', level: '中' })
    }
    if (!invoice.file_path) {
      rows.push({ ...base, risk: '缺少原始附件', reason: '扫码记录已入库，但本地没有发票图片/PDF/OFD', level: '中' })
    }
    if (!invoice.payee_account || !invoice.payee_bank) {
      rows.push({ ...base, risk: '收款账户不完整', reason: '开户行或账号为空，报账前需要补齐', level: '中' })
    }
    if (amount > 5000 && invoice.import_status === 'NEED_PLATFORM_VERIFY') {
      rows.push({ ...base, risk: '大额待复核', reason: '大额且平台验证未闭环', level: '高' })
    }
  }
  return rows.sort((a, b) => levelWeight(b.level) - levelWeight(a.level))
})

const summary = computed(() => {
  const groups = [
    { key: 'high', label: '高风险', count: riskRows.value.filter((row) => row.level === '高').length },
    { key: 'mid', label: '中风险', count: riskRows.value.filter((row) => row.level === '中').length },
    { key: 'all', label: '全部风险', count: riskRows.value.length },
  ]
  return groups
})

function levelWeight(level: string) {
  if (level === '高') return 3
  if (level === '中') return 2
  return 1
}

async function loadRisks() {
  loading.value = true
  try {
    const res = await window.api.crud.findAll('invoice')
    if (!res.success) {
      ElMessage.error('读取发票失败: ' + res.error)
      return
    }
    invoices.value = res.data || []
  } finally {
    loading.value = false
  }
}

onMounted(loadRisks)
</script>

<style scoped>
.risk-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.risk-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.risk-toolbar h2 {
  margin: 0;
  font-size: 20px;
}

.risk-toolbar p {
  margin: 4px 0 0;
  color: #606266;
  font-size: 13px;
}

.risk-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(120px, 1fr));
  gap: 12px;
}

.risk-stat {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 48px;
  padding: 0 14px;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  background: #fff;
}

.risk-stat span {
  color: #606266;
  font-size: 13px;
}

.risk-stat b {
  color: #303133;
  font-size: 22px;
}
</style>
