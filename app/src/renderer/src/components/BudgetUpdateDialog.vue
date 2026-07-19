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
const fiscalEffectivePeriod = ref('')
const running = ref(false)
const result = ref<HistoryBudgetUpdateResult | null>(null)
const amountDetails = computed(() => result.value?.details.filter((row) => row.status === 'changed') ?? [])
const additionDetails = computed(() => result.value?.details.filter((row) => row.status === 'history-only') ?? [])
const deletionDetails = computed(() => result.value?.details.filter((row) => row.status === 'budget-only') ?? [])
const reviewDetails = computed(() =>
  result.value?.details.filter((row) => row.status === 'worksheet-mismatch' || row.matchMode === 'name') ?? []
)

function fieldSummary(row: HistoryBudgetUpdateResult['details'][number]): string {
  if (!row.fields.length) return row.reason ?? ''
  return row.fields
    .map((field) => `${field.label}：${field.budgetValue} → ${field.historyValue}`)
    .join('；')
}

const availablePeriodSet = computed(() => new Set(availablePeriods.value))

function disableUnavailableMonth(date: Date): boolean {
  return !availablePeriodSet.value.has(
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  )
}

watch(visible, async (open) => {
  if (!open) return
  result.value = null
  try {
    availablePeriods.value = await window.salaryApi.listHistoryBudgetPeriods()
  } catch {
    availablePeriods.value = []
  }
  const defaultPeriod = formatHistoryBudgetPeriod(defaultHistoryBudgetPeriod())
  selectedPeriod.value = availablePeriodSet.value.has(defaultPeriod)
    ? defaultPeriod
    : availablePeriods.value[0] ?? ''
  recalculateHousingSubsidy.value = false
  fiscalEffectivePeriod.value = ''
})

async function runUpdate(): Promise<void> {
  const period = parseHistoryBudgetPeriod(selectedPeriod.value)
  if (!period) {
    ElMessage.warning('请选择有效的基准工资期间')
    return
  }
  if (!availablePeriodSet.value.has(selectedPeriod.value)) {
    ElMessage.warning('只能选择历史工资信息表中已有数据的月份')
    return
  }
  const parsedFiscalEffectivePeriod = fiscalEffectivePeriod.value
    ? parseHistoryBudgetPeriod(fiscalEffectivePeriod.value)
    : undefined
  if (fiscalEffectivePeriod.value && !parsedFiscalEffectivePeriod) {
    ElMessage.warning('请选择有效的财政生效年月')
    return
  }
  running.value = true
  try {
    const workflowResult = await window.salaryApi.runWorkflow('budget.update', {
      budgetUpdate: {
        period,
        recalculateHousingSubsidy: recalculateHousingSubsidy.value,
        fiscalEffectivePeriod: parsedFiscalEffectivePeriod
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
  <el-dialog v-model="visible" title="更新预算" width="960px" destroy-on-close>
    <template v-if="!result">
      <el-form label-width="104px">
        <el-form-item label="基准工资期间">
          <el-date-picker
            v-model="selectedPeriod"
            type="month"
            value-format="YYYY-MM"
            format="YYYY年MM月"
            :clearable="false"
            :disabled="!availablePeriods.length"
            :disabled-date="disableUnavailableMonth"
          />
        </el-form-item>
        <el-form-item label="房补处理">
          <el-checkbox v-model="recalculateHousingSubsidy">重新计算房补</el-checkbox>
        </el-form-item>
        <el-form-item label="财政生效年月">
          <el-date-picker
            v-model="fiscalEffectivePeriod"
            type="month"
            value-format="YYYY-MM"
            format="YYYY年MM月"
            clearable
            placeholder="不填写则保持原值"
          />
        </el-form-item>
      </el-form>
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
        <el-descriptions-item label="金额已更新">{{ result.updatedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="金额更新字段">{{ result.updatedFields }} 个</el-descriptions-item>
        <el-descriptions-item label="新增待补全">{{ result.insertedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="标记信息删除">{{ result.deletionMarkedRows }} 人</el-descriptions-item>
        <el-descriptions-item label="补全单位信息">
          {{ result.unitFilledRows }} 人 / {{ result.unitFilledFields }} 个字段
        </el-descriptions-item>
        <el-descriptions-item label="财政生效年月">
          <template v-if="result.fiscalEffectivePeriod">
            {{ result.fiscalEffectivePeriod.year }}年{{ result.fiscalEffectivePeriod.month }}月，更新{{ result.fiscalEffectiveRows }}人
          </template>
          <template v-else>保持原值</template>
        </el-descriptions-item>
        <el-descriptions-item label="待人工核对">{{ result.reviewRows }} 人</el-descriptions-item>
      </el-descriptions>
      <div class="source-files">数据源：{{ result.sourceNames.join('、') }}</div>
      <el-alert
        v-if="result.nameMatched.length"
        type="warning"
        :closable="false"
        show-icon
        :title="`以下人员因身份证未匹配而按唯一姓名兜底匹配，请核对身份证信息：${result.nameMatched.map((item) => `${item.budgetWorksheet} ${item.name}`).join('、')}`"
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
      <el-tabs class="details-tabs">
        <el-tab-pane :label="`金额差异（${amountDetails.length}）`">
          <el-table :data="amountDetails" max-height="280" border empty-text="没有金额差异">
            <el-table-column prop="budgetWorksheet" label="预算表" width="100" />
            <el-table-column prop="name" label="姓名" width="90" />
            <el-table-column prop="idCard" label="身份证号" width="175" />
            <el-table-column label="差异字段" min-width="300">
              <template #default="{ row }">{{ fieldSummary(row) }}</template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
        <el-tab-pane :label="`新增待补全（${additionDetails.length}）`">
          <el-table :data="additionDetails" max-height="280" border empty-text="没有新增人员">
            <el-table-column prop="budgetWorksheet" label="新增到" width="100" />
            <el-table-column prop="name" label="姓名" width="90" />
            <el-table-column prop="idCard" label="身份证号" width="175" />
            <el-table-column prop="salaryCategory" label="历史工资类别" width="120" />
            <el-table-column label="处理结果" min-width="220">
              <template #default>已新增基础信息，请补全人员资料</template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
        <el-tab-pane :label="`信息删除（${deletionDetails.length}）`">
          <el-table :data="deletionDetails" max-height="280" border empty-text="没有待删除人员">
            <el-table-column prop="budgetWorksheet" label="预算表" width="100" />
            <el-table-column prop="name" label="姓名" width="90" />
            <el-table-column prop="idCard" label="身份证号" width="175" />
            <el-table-column label="处理结果" min-width="220">
              <template #default>变动类型已设为“信息删除”，请核对</template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
        <el-tab-pane :label="`待核对（${reviewDetails.length}）`">
          <el-table :data="reviewDetails" max-height="280" border empty-text="没有待核对人员">
            <el-table-column prop="budgetWorksheet" label="历史目标表" width="110" />
            <el-table-column prop="name" label="姓名" width="90" />
            <el-table-column prop="idCard" label="身份证号" width="175" />
            <el-table-column label="原因" min-width="300">
              <template #default="{ row }">
                {{ row.reason || '身份证未匹配，按唯一姓名匹配，请核对身份证信息' }}
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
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
      <el-button v-if="!result" type="primary" :loading="running" :disabled="!availablePeriods.length" @click="runUpdate">
        开始更新
      </el-button>
      <el-button v-else @click="result = null">再次更新</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.hint { margin-top: 10px; }
.source-files { margin-top: 10px; color: var(--el-text-color-secondary); }
.details-tabs { margin-top: 14px; }
</style>
