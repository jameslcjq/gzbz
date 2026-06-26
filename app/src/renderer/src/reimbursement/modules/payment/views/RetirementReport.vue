<template>
  <div class="report-container">
    <div class="header-actions">
      <h2>退休提租补贴对比报表</h2>
      <div class="actions">
        <el-date-picker
          v-model="dateRange"
          type="monthrange"
          range-separator="至"
          start-placeholder="开始月份"
          end-placeholder="结束月份"
          value-format="YYYYMM"
        />
        <el-button type="primary" @click="fetchData">查询</el-button>
        <el-button type="success" @click="exportExcel">导出 Excel</el-button>
        <el-button type="info" @click="printReport">打印</el-button>
      </div>
    </div>

    <div class="tables-wrapper">
      <div class="table-box">
        <h3>支付凭证侧</h3>
        <el-table :data="paymentData" border show-summary>
          <el-table-column prop="year_month" label="年月" />
          <el-table-column prop="fund_nature" label="资金性质" />
          <el-table-column prop="total" label="支付金额">
            <template #default="{ row }">{{ formatMoney(row.total) }}</template>
          </el-table-column>
        </el-table>
      </div>

      <div class="table-box">
        <h3>账务明细侧</h3>
        <el-table :data="voucherData" border show-summary>
          <el-table-column prop="year_month" label="年月" />
          <el-table-column prop="fund_nature" label="资金性质" />
          <el-table-column prop="total" label="记账金额">
            <template #default="{ row }">{{ formatMoney(row.total) }}</template>
          </el-table-column>
        </el-table>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import dayjs from 'dayjs'

const dateRange = ref([
  dayjs().startOf('year').format('YYYYMM'),
  dayjs().format('YYYYMM')
])

const paymentData = ref([])
const voucherData = ref([])

const formatMoney = (val: number) => {
  return val ? Number(val).toLocaleString('zh-CN', { minimumFractionDigits: 2 }) : '0.00'
}

const fetchData = async () => {
  if (!dateRange.value || dateRange.value.length < 2) return
  const [start, end] = dateRange.value
  const res = await window.api.report.getRetirement(start, end)
  if (res.success) {
    paymentData.value = (res as any).data.paymentList
    voucherData.value = (res as any).data.voucherList
  } else {
    ElMessage.error('查询失败: ' + res.error)
  }
}

const exportExcel = async () => {
  if (!dateRange.value || dateRange.value.length < 2) return
  const [start, end] = dateRange.value
  // simple combination for export
  const exportData = paymentData.value.map((p: any, i) => {
    const v: any = voucherData.value[i] || {}
    return {
      year_month: p.year_month,
      fund_nature: p.fund_nature,
      payment_total: p.total,
      voucher_total: v.total || 0
    }
  })
  
  const res = await window.api.export.report({
    reportType: '总对比',
    data: exportData,
    startDate: start,
    endDate: end
  })
  if (res.success) {
    ElMessage.success('导出成功: ' + (res as any).filePath)
    window.api.export.openFile((res as any).filePath)
  } else {
    ElMessage.error('导出失败: ' + res.error)
  }
}

const printReport = async () => {
  const res = await window.api.print.execute()
  if (res.success) {
    ElMessage.success('已发送打印指令')
  } else {
    ElMessage.error('打印失败: ' + res.error)
  }
}

onMounted(() => {
  fetchData()
})
</script>

<style scoped>
.header-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}
.actions {
  display: flex;
  gap: 10px;
}
.tables-wrapper {
  display: flex;
  gap: 20px;
}
.table-box {
  flex: 1;
}
</style>