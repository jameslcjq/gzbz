<template>
  <div v-for="item in items" :key="item.id" class="pending-item pending-mobile-item">
    <el-icon><Document /></el-icon>
    <div class="pending-mobile-main">
      <div class="pending-mobile-title">
        <span>{{ item.seller_name || '未返回销方' }}</span>
        <el-tag v-if="item.buyer_mismatch" size="small" type="danger">购方不一致</el-tag>
        <el-tag v-if="item.verify_status === 'verified'" size="small" type="success">已查验</el-tag>
        <el-tag v-else size="small" type="warning">{{ item.verify_message || item.verify_status || '待核验' }}</el-tag>
      </div>
      <div class="pending-mobile-meta">
        <span>票号：{{ item.invoice_no || '-' }}</span>
        <span>日期：{{ item.issue_date || '-' }}</span>
        <span>价税合计：{{ item.total_amount || '-' }}</span>
        <span>不含税：{{ item.amount_without_tax || '-' }}</span>
        <span>购方：{{ item.buyer_name || '-' }}</span>
        <span>附件：{{ item.attachment_count || 0 }} 张</span>
        <span class="pending-mobile-payee-hint">
          收款：{{ item.payeeType === 'advance' ? (item.advancePayeeName || item.reimburser_name || '待填垫付人') : (item.proxy_payee_name || item.seller_name || '直接支付') }}
        </span>
      </div>
      <div v-if="item.buyer_mismatch" class="pending-mobile-warning">
        {{ item.buyer_mismatch_message || '发票购方单位与当前绑定单位不一致，已同步但不会自动入库。' }}
      </div>
      <div v-else-if="needsManualTotalAmount(item)" class="pending-mobile-warning">
        {{ Number(item.total_amount) < 0 ? '红字负数发票已拦截，请核对后忽略或人工补填正数价税合计。' : '未返回有效含税总额（仅含不含税金额或金额为 0），已留在待核实列表，请核对票面补填含税总额后再写入。' }}
      </div>
    </div>
    <div v-if="!item.buyer_mismatch" class="pending-mobile-payee">
      <el-input
        v-if="needsManualTotalAmount(item)"
        v-model="item.confirmedTotalAmount"
        size="small"
        placeholder="补填含税总额(元)"
        class="pending-mobile-input"
      />
      <el-radio-group v-model="item.payeeType" size="small" class="pending-mobile-payee-type" @change="$emit('payee-change', item)">
        <el-radio-button value="vendor">直接支付</el-radio-button>
        <el-radio-button value="advance">垫付</el-radio-button>
      </el-radio-group>
      <el-input
        v-if="item.payeeType === 'advance'"
        v-model="item.advancePayeeName"
        size="small"
        placeholder="垫付人/代付款"
        class="pending-mobile-input"
        @change="$emit('payee-change', item)"
        @blur="$emit('payee-change', item)"
      />
      <el-input
        v-else
        :model-value="item.proxy_payee_name || item.seller_name || ''"
        size="small"
        disabled
        placeholder="销方收款"
        class="pending-mobile-input"
      />
      <el-input v-model="item.payeeBank" size="small" placeholder="开户行" class="pending-mobile-input pending-mobile-bank" />
      <el-input v-model="item.payeeAccount" size="small" placeholder="账号" class="pending-mobile-input pending-mobile-account" />
    </div>
    <div class="pending-mobile-actions">
      <el-button
        size="small"
        type="primary"
        :disabled="item.buyer_mismatch"
        :loading="importingId === item.id"
        @click="$emit('import', item)"
      >
        {{ item.buyer_mismatch ? '不自动入库' : '写入发票登记' }}
      </el-button>
      <el-button size="small" type="success" link :loading="uploadingId === item.id" @click="$emit('upload-attachment', item)">
        {{ item.attachment_count ? '重传图片' : '补传图片' }}
      </el-button>
      <el-popconfirm title="忽略这条扫码记录？" @confirm="$emit('ignore', item)">
        <template #reference>
          <el-button size="small" type="danger" link>忽略</el-button>
        </template>
      </el-popconfirm>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Document } from '@element-plus/icons-vue'

defineProps<{
  items: any[]
  importingId: string
  uploadingId: string
}>()

defineEmits<{
  (event: 'import', item: any): void
  (event: 'ignore', item: any): void
  (event: 'payee-change', item: any): void
  (event: 'upload-attachment', item: any): void
}>()

function needsManualTotalAmount(item: any): boolean {
  if (item?.total_amount === undefined || item?.total_amount === null || String(item.total_amount).trim() === '') {
    return true
  }
  const parsed = Number(String(item.total_amount).replace(/[,\s]/g, ''))
  return !Number.isFinite(parsed) || parsed <= 0
}
</script>

<style scoped>
.pending-mobile-item {
  align-items: flex-start;
}

.pending-mobile-main {
  min-width: 0;
  flex: 1 1 280px;
}

.pending-mobile-title,
.pending-mobile-meta,
.pending-mobile-payee,
.pending-mobile-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pending-mobile-title {
  font-weight: 600;
  color: #303133;
}

.pending-mobile-title > span:first-child {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pending-mobile-meta {
  margin-top: 4px;
  color: #606266;
  font-size: 12px;
}

.pending-mobile-payee {
  flex: 0 1 560px;
}

.pending-mobile-payee-hint {
  color: #337ecc;
}

.pending-mobile-warning {
  margin-top: 4px;
  color: #c45656;
  font-size: 12px;
}

.pending-mobile-payee-type {
  flex: 0 0 auto;
}

.pending-mobile-input {
  width: 132px;
}

.pending-mobile-bank {
  width: 140px;
}

.pending-mobile-account {
  width: 150px;
}

.pending-mobile-actions {
  justify-content: flex-end;
  flex: 0 0 180px;
}
</style>
