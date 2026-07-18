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
const running = ref(false)
const result = ref<HistoryBudgetUpdateResult | null>(null)

const availableText = computed(() =>
  availablePeriods.value.length
    ? `人员明细导出中已有基本养老金的费款所属期：${availablePeriods.value.join('、')}`
    : '人员明细导出中暂无基本养老金记录；仍可更新，退休费将保留预算原值。'
)

watch(visible, async (open) => {
  if (!open) return
  result.value = null
  try {
    availablePeriods.value = await window.salaryApi.listHistoryBudgetPeriods()
  } catch {
    availablePeriods.value = []
  }
  const preferred = formatHistoryBudgetPeriod(defaultHistoryBudgetPeriod())
  selectedPeriod.value = availablePeriods.value.includes(preferred)
    ? preferred
    : availablePeriods.value[0] ?? preferred
})

async function runUpdate(): Promise<void> {
  const period = parseHistoryBudgetPeriod(selectedPeriod.value)
  if (!period) {
    ElMessage.warning('请选择有效的基准工资期间')
    return
  }
  running.value = true
  try {
    const workflowResult = await window.salaryApi.runWorkflow('budget-history.update', {
      historyBudget: { period }
    })
    result.value = workflowResult.historyBudgetUpdate ?? null
    if (workflowResult.ok) emit('completed')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '更新财政供养人员失败')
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
  <el-dialog v-model="visible" title="更新财政供养人员" width="640px" destroy-on-close>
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
      </el-form>
      <el-alert type="info" :closable="false" show-icon :title="availableText" class="hint" />
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="自动取“下载待识别”中包含所选月份的工资条；身份证或唯一姓名匹配且金额有差异的人员全部更新（姓名匹配的在核对情况里标注），随后按最近的预算原始导出表生成回传 Excel。整批更新可在操作历史里撤销。"
        class="hint"
      />
    </template>

    <template v-else>
      <el-descriptions :column="3" border>
        <el-descriptions-item label="基准期间">{{ result.period.year }}年{{ result.period.month }}月</el-descriptions-item>
        <el-descriptions-item label="历史工资">{{ result.historyRows }} 人</el-descriptions-item>
        <el-descriptions-item label="匹配">{{ result.matchedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="金额差异">{{ result.changedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="已更新">{{ result.updatedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="更新字段">{{ result.updatedFields }} 个</el-descriptions-item>
      </el-descriptions>
      <div class="source-files">工资条：{{ result.sourceFileNames.join('、') }}</div>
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
