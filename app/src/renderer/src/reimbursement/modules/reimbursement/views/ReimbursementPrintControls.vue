<script setup lang="ts">
// 报账打印的偏移/页边距调节条。报账弹窗和已报销档案报表共用一份，永不分叉。
// 数值改动即存（reimbursementPrintSettings 是模块级单例），两处联动。
import {
  reimbursementPrintSettings,
  reimbursementShowA4Frame,
  resetReimbursementPrintLayout,
  saveReimbursementA4Frame,
  saveReimbursementPrintLayout,
  type ReimbursementPrintTab,
} from './reimbursementPrint'

defineProps<{ tab: ReimbursementPrintTab }>()
</script>

<template>
  <div class="reimburse-print-layout-controls">
    <template v-if="tab === 'voucher'">
      <label>
        <span>凭证横向偏移 mm</span>
        <el-input-number
          v-model="reimbursementPrintSettings.voucherOffsetX"
          size="small"
          :min="-30"
          :max="30"
          :step="0.5"
          :precision="1"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
      <label>
        <span>凭证纵向偏移 mm</span>
        <el-input-number
          v-model="reimbursementPrintSettings.voucherOffsetY"
          size="small"
          :min="-30"
          :max="30"
          :step="0.5"
          :precision="1"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
    </template>
    <template v-else>
      <label>
        <span>报表横向偏移 mm</span>
        <el-input-number
          v-model="reimbursementPrintSettings.reportOffsetX"
          size="small"
          :min="-30"
          :max="30"
          :step="0.5"
          :precision="1"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
      <label>
        <span>报表纵向偏移 mm</span>
        <el-input-number
          v-model="reimbursementPrintSettings.reportOffsetY"
          size="small"
          :min="-30"
          :max="30"
          :step="0.5"
          :precision="1"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
      <label>
        <span>上下边距 mm</span>
        <el-input-number
          v-model="reimbursementPrintSettings.reportMargin"
          size="small"
          :min="0"
          :max="40"
          :step="1"
          :precision="0"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
      <label>
        <span>左右边距 mm</span>
        <el-input-number
          v-model="reimbursementPrintSettings.reportSideMargin"
          size="small"
          :min="0"
          :max="40"
          :step="1"
          :precision="0"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
      <label>
        <span>报表缩放 %</span>
        <el-input-number
          v-model="reimbursementPrintSettings.reportScale"
          size="small"
          :min="80"
          :max="100"
          :step="1"
          :precision="0"
          controls-position="right"
          @change="saveReimbursementPrintLayout(tab)"
        />
      </label>
      <label title="按 A4 纸大小显示报账明细，纸外铺灰底、按页边距留白，只影响屏幕，不影响打印">
        <span>按A4显示</span>
        <el-switch v-model="reimbursementShowA4Frame" size="small" @change="saveReimbursementA4Frame" />
      </label>
    </template>
    <el-button size="small" text @click="resetReimbursementPrintLayout(tab)">重置</el-button>
  </div>
</template>

<style scoped>
.reimburse-print-layout-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.reimburse-print-layout-controls label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
.reimburse-print-layout-controls :deep(.el-input-number) {
  width: 96px;
}
</style>
