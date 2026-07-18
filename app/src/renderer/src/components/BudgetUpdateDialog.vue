<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { HistoryBudgetUpdateResult } from '@shared/historyBudgetComparison'
import {
  defaultHistoryBudgetPeriod,
  formatHistoryBudgetPeriod,
  parseHistoryBudgetPeriod
} from '@shared/historyBudgetComparison'

const visible = defineModel<boolean>({ required: true })
const emit = defineEmits<{ (event: 'completed'): void }>()

const availablePeriods = ref<string[]>([])
const selectedPeriod = ref(formatHistoryBudgetPeriod(defaultHistoryBudgetPeriod()))
const recalculateHousingSubsidy = ref(false)
const running = ref(false)
const result = ref<HistoryBudgetUpdateResult | null>(null)

const availableText = computed(() =>
  availablePeriods.value.length
    ? `历史工资信息表中可用月份：${availablePeriods.value.join('、')}`
    : '历史工资信息表中暂无可用月份，请先到“工资报账 → 历史工资信息表”同步。'
)

watch(visible, async (open) => {
  if (!open) return
  result.value = null
  try {
    availablePeriods.value = await window.salaryApi.listHistoryBudgetPeriods()
  } catch {
    availablePeriods.value = []
  }
  selectedPeriod.value = formatHistoryBudgetPeriod(defaultHistoryBudgetPeriod())
  recalculateHousingSubsidy.value = false
})

async function runUpdate(): Promise<void> {
  const period = parseHistoryBudgetPeriod(selectedPeriod.value)
  if (!period) {
    ElMessage.warning('请选择有效的基准工资期间')
    return
  }
  running.value = true
  try {
    const workflowResult = await window.salaryApi.runWorkflow('budget.update', {
      budgetUpdate: {
        period,
        recalculateHousingSubsidy: recalculateHousingSubsidy.value
      }
    })
    result.value = workflowResult.budgetUpdate ?? null
    if (workflowResult.ok) emit('completed')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '更新预算失败')
  } finally {
    running.value = false
  }
}

async function openReturnWorkbook(): Promise<void> {
  const filePath = result.value?.returnWorkbook?.filePath
  if (!filePath) return
  const error = await window.salaryApi.openLocalPath(filePath)
  if (error) ElMessage.error(`打开回传表失败：${error}`)
}
</script>

<template>
  <el-dialog v-model="visible" title="更新预算" width="640px" destroy-on-close>
    <template v-if="!result">
      <el-form label-width="104px">
        <el-form-item label="基准工资期间">
          <el-date-picker
            v-model="selectedPeriod"
            type="month"
            value-format="YYYY-MM"
            format="YYYY年MM月"
            :clearable="false"
          />
        </el-form-item>
        <el-form-item label="房补处理">
          <el-checkbox v-model="recalculateHousingSubsidy">重新计算房补</el-checkbox>
        </el-form-item>
      </el-form>
      <el-alert type="info" :closable="false" show-icon :title="availableText" class="hint" />
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="读取所选月份的本地历史工资信息，按身份证或唯一姓名核对已有预算三表；金额有差异的人员全部更新，随后按最近的预算原始导出表生成回传 Excel。不会自动新增或删除人员，整批更新可在操作历史里撤销。未勾选“重新计算房补”时，预算现有房补保持不变。"
        class="hint"
      />
      <el-alert
        v-if="recalculateHousingSubsidy"
        type="warning"
        :closable="false"
        show-icon
        title="本次将重新计算退休房补：按（人员明细导出的待遇标准＋所选历史月份退休工资住房补贴）×20%，见分进元，并更新预算退休的提租补贴、上年提租补贴月发放额和改革性补贴。"
        class="hint"
      />
    </template>

    <template v-else>
      <el-descriptions :column="3" border>
        <el-descriptions-item label="基准期间">{{ result.period.year }}年{{ result.period.month }}月</el-descriptions-item>
        <el-descriptions-item label="房补处理">{{ result.recalculateHousingSubsidy ? '重新计算' : '保留原值' }}</el-descriptions-item>
        <el-descriptions-item label="历史工资">{{ result.historyRows }} 人</el-descriptions-item>
        <el-descriptions-item label="匹配">{{ result.matchedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="金额差异">{{ result.changedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="已更新">{{ result.updatedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="更新字段">{{ result.updatedFields }} 个</el-descriptions-item>
      </el-descriptions>
      <div class="source-files">数据源：{{ result.sourceNames.join('、') }}</div>
      <el-alert
        v-if="result.nameMatched.length"
        type="warning"
        :closable="false"
        show-icon
        :title="`以下人员按姓名兜底匹配并已更新（核对情况已标注，请复核）：${result.nameMatched.map((item) => `${item.budgetWorksheet} ${item.name}`).join('、')}`"
        class="hint"
      />
      <el-alert
        v-for="warning in result.warnings"
        :key="warning"
        type="warning"
        :closable="false"
        show-icon
        :title="warning"
        class="hint"
      />
      <el-alert
        v-if="result.returnWorkbookError"
        type="error"
        :closable="false"
        show-icon
        :title="`回传表未生成：${result.returnWorkbookError}`"
        class="hint"
      />
      <el-result
        v-if="result.returnWorkbook"
        icon="success"
        title="预算回传表已生成"
        :sub-title="result.returnWorkbook.filePath"
      >
        <template #extra>
          <el-button type="primary" @click="openReturnWorkbook">打开回传表</el-button>
        </template>
      </el-result>
    </template>

    <template #footer>
      <el-button @click="visible = false">{{ result ? '关闭' : '取消' }}</el-button>
      <el-button v-if="!result" type="primary" :loading="running" @click="runUpdate">开始更新</el-button>
      <el-button v-else @click="result = null">再次更新</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.hint { margin-top: 10px; }
.source-files { margin-top: 10px; color: var(--el-text-color-secondary); }
</style>
