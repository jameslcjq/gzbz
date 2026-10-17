<script setup lang="ts">
import { computed } from 'vue'
import { REPORT_PRINT_SCALE_MIN, REPORT_PRINT_SCALE_MAX } from '@shared/reportPrintSettings'
import SystemPrintFontSelect from '../../../../components/SystemPrintFontSelect.vue'
import {
  reimbursementReportLayouts, reimbursementVoucherLayout, reimbursementShowA4Frame,
  reimbursementPrintReady, reimbursementPrinting, reimbursementPrintError,
  changeReimbursementReportPaper, loadReimbursementPrintOptions,
  resetReimbursementPrintLayout, saveReimbursementA4Frame, saveReimbursementPrintLayout,
  type ReimbursementPrintTab,
} from './reimbursementPrint'

const props = defineProps<{ tab: ReimbursementPrintTab }>()
const reportTab = computed(() => props.tab === 'import' ? 'import' : 'detail')
const reportLayout = computed(() => reimbursementReportLayouts[reportTab.value])
const disabled = computed(() => !reimbursementPrintReady.value || reimbursementPrinting.value)
</script>

<template>
  <div class="reimburse-print-layout-controls">
    <template v-if="tab === 'voucher'">
      <span class="reimburse-paper-label">凭证纸 230×132 mm · 100%</span>
      <SystemPrintFontSelect v-model="reimbursementVoucherLayout.fontFamily" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      <label>
        <span>横向偏移 mm</span>
        <el-input-number v-model="reimbursementVoucherLayout.offsetXmm" size="small" :min="-30" :max="30" :step="0.5" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
      <label>
        <span>纵向偏移 mm</span>
        <el-input-number v-model="reimbursementVoucherLayout.offsetYmm" size="small" :min="-30" :max="30" :step="0.5" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
    </template>
    <template v-else>
      <label>
        <span>纸张</span>
        <el-select v-model="reportLayout.paper" size="small" class="reimburse-paper-select" :disabled="disabled" @change="changeReimbursementReportPaper(reportTab)">
          <el-option label="A4（整张）" value="a4" />
          <el-option label="A4（顶部 210×130 mm 裁剪）" value="small" />
        </el-select>
      </label>
      <SystemPrintFontSelect v-model="reportLayout.fontFamily" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      <label>
        <span>最终缩放 %</span>
        <el-input-number v-model="reportLayout.scalePercent" size="small" :min="REPORT_PRINT_SCALE_MIN" :max="REPORT_PRINT_SCALE_MAX" :step="0.1" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
      <label>
        <span>横向偏移 mm</span>
        <el-input-number v-model="reportLayout.offsetXmm" size="small" :min="-30" :max="30" :step="0.5" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
      <label>
        <span>纵向偏移 mm</span>
        <el-input-number v-model="reportLayout.offsetYmm" size="small" :min="-30" :max="30" :step="0.5" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
      <label>
        <span>上下边距 mm</span>
        <el-input-number v-model="reportLayout.marginTopBottomMm" size="small" :min="0" :max="40" :step="1" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
      <label>
        <span>左右边距 mm</span>
        <el-input-number v-model="reportLayout.marginSideMm" size="small" :min="0" :max="40" :step="1" :precision="1" controls-position="right" :disabled="disabled" @change="saveReimbursementPrintLayout(tab)" />
      </label>
      <label>
        <span>纸张预览</span>
        <el-switch v-model="reimbursementShowA4Frame" size="small" :disabled="disabled" @change="saveReimbursementA4Frame" />
      </label>
    </template>
    <el-button size="small" text :disabled="disabled" @click="resetReimbursementPrintLayout(tab)">恢复本项推荐值</el-button>
    <div v-if="reimbursementPrintError" class="reimburse-setting-error" role="alert">
      {{ reimbursementPrintError }}
      <el-button size="small" link :disabled="reimbursementPrinting" @click="loadReimbursementPrintOptions(true)">重新读取设置</el-button>
    </div>
  </div>
</template>

<style scoped>
.reimburse-print-layout-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.reimburse-print-layout-controls label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--el-text-color-regular); white-space: nowrap; }
.reimburse-print-layout-controls :deep(.el-input-number) { width: 104px; }
.reimburse-paper-select { width: 226px; }
.reimburse-paper-label { font-size: 12px; color: var(--el-text-color-regular); }
.reimburse-setting-error { flex-basis: 100%; color: var(--el-color-danger); font-size: 12px; }
</style>
