<template>
  <div class="list-container">
    <div class="header-actions">
      <h2>支付凭证列表</h2>
      <div class="actions">
        <el-button type="primary" @click="fetchData">刷新</el-button>
        <!-- The user's M1 run migration button -->
        <el-button @click="runMig">重新运行迁移</el-button>
      </div>
    </div>
    
    <el-table :data="tableData" border style="width: 100%" height="calc(100vh - 150px)">
      <el-table-column prop="year_month" label="年月" width="100" />
      <el-table-column prop="budget_unit_short" label="单位简称" width="150" />
      <el-table-column prop="voucher_no" label="凭证编号" width="150" />
      <el-table-column prop="pay_amount" label="支付金额" width="120" />
      <el-table-column prop="payee_name" label="收款人" width="150" />
      <el-table-column prop="func_subject" label="功能科目" width="180" show-overflow-tooltip />
      <el-table-column prop="fund_nature" label="资金性质" width="150" />
      <el-table-column prop="settle_date" label="清算日期" width="120" />
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'

const tableData = ref([])

const fetchData = async () => {
  const res = await window.api.crud.findAll('paymentVoucher')
  if (res.success) {
    tableData.value = (res as any).data
  } else {
    ElMessage.error('加载失败: ' + res.error)
  }
}

const runMig = async () => {
  const res = await window.api.db.runMigrations()
  if (res.success) {
    ElMessage.success('迁移成功')
    fetchData()
  } else {
    ElMessage.error('迁移失败: ' + res.error)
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
</style>