<script setup lang="ts">
// 内网执行端操作台（cockpit）：接收 → 选任务 → 执行 → 导出 → 回传。
// 替代旧的"焊在工资门户工具栏上的 runner-bar"。月结已移到外网完整客户端；
// 导出工资表改为打回传包（不在本地入库）。详见 docs/runner-executor-redesign-2026-06.md §6。
//
// 设计：本组件只做"控制 + 状态"，不持有门户 webview。
//   - 推送（工资/保险/凭证/报账）走共享推送队列 enqueueIntegratedPush，由 IntegratedPortalPage 在其 webview 内执行；
//   - 导出工资表回传走 requestSalaryExportBack 信号，由 IntegratedPortalPage 在 webview 内执行后返回结果。
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Download, Refresh } from '@element-plus/icons-vue'
import type { MonthlyPayrollRun, MonthlyPayrollPushTarget } from '@shared/types'
import {
  assemblePushSteps,
  canPushAll,
  confirmPushTargets,
  enqueueIntegratedPush,
  historyPushLabel,
  pushTargetsForRow
} from '../integration/integratedPushController'
import { pushInProgress, requestSalaryExportBack, type DirectPayPushStep } from '../integration/insurancePushQueue'
import { importExchangePackageInteractive } from '../integration/exchangePackageImport'

type ReimbursementPushTask = {
  batch_no: string
  unit_code?: string
  unit_name?: string
  record_count: number
  push_status: string
  pushed_at?: string
  imported_at?: string
}

defineOptions({ name: 'RunnerCockpit' })

const salaryTasks = ref<MonthlyPayrollRun[]>([])
const currentSalaryTaskId = ref<number | null>(null)
const reimbursementTasks = ref<ReimbursementPushTask[]>([])
const currentReimbursementBatchNo = ref<string | null>(null)

const loadingTasks = ref(false)
const importingSalary = ref(false)
const importingReimbursement = ref(false)
const pushingSalary = ref(false)
const pushingReimbursement = ref(false)
const exporting = ref(false)

const currentSalaryTask = computed(
  () => salaryTasks.value.find((task) => task.id === currentSalaryTaskId.value) ?? null
)
const currentReimbursementTask = computed(
  () => reimbursementTasks.value.find((task) => task.batch_no === currentReimbursementBatchNo.value) ?? null
)
const busy = computed(() => pushInProgress.value || pushingSalary.value || pushingReimbursement.value)
const canPushAllNow = computed(() => !!currentSalaryTask.value && canPushAll(currentSalaryTask.value))
const hasSalaryFile = computed(
  () => !!(currentSalaryTask.value?.salaryImportPath || currentSalaryTask.value?.payrollBackpayPath)
)
const hasInsuranceFile = computed(() => !!currentSalaryTask.value?.insuranceImportPath)
const hasVoucherFile = computed(() => !!currentSalaryTask.value?.voucherImportPath)

async function loadTasks(): Promise<void> {
  loadingTasks.value = true
  try {
    const runs = await window.salaryApi.listMonthlyPayrollRuns()
    salaryTasks.value = runs.filter((run: MonthlyPayrollRun) => !run.isOutdated)
    if (
      currentSalaryTaskId.value === null ||
      !salaryTasks.value.some((task) => task.id === currentSalaryTaskId.value)
    ) {
      currentSalaryTaskId.value = salaryTasks.value[0]?.id ?? null
    }

    const rb = await window.api.reimbursement.listPushInboxTasks()
    reimbursementTasks.value = rb.success && rb.data ? rb.data : []
    if (
      currentReimbursementBatchNo.value === null ||
      !reimbursementTasks.value.some((task) => task.batch_no === currentReimbursementBatchNo.value)
    ) {
      currentReimbursementBatchNo.value = reimbursementTasks.value[0]?.batch_no ?? null
    }
  } catch (error) {
    ElMessage.error('加载任务失败：' + (error instanceof Error ? error.message : String(error)))
  } finally {
    loadingTasks.value = false
  }
}

// 第1步：接收交换包
async function importSalaryPackage(): Promise<void> {
  importingSalary.value = true
  try {
    if (await importExchangePackageInteractive()) await loadTasks()
  } finally {
    importingSalary.value = false
  }
}

async function importReimbursementPackage(): Promise<void> {
  importingReimbursement.value = true
  try {
    const picked = await window.api.reimbursement.choosePushExchangePackage()
    if (!picked.success) {
      ElMessage.error('选择报账包失败：' + (picked.error || '未知错误'))
      return
    }
    if (!picked.data) return
    const imported = await window.api.reimbursement.importPushExchangePackage(picked.data.filePath)
    if (imported.success && imported.data) {
      ElMessage.success(`已导入报账批次 ${imported.data.batchNo}（${imported.data.recordCount} 条）`)
      await loadTasks()
    } else {
      ElMessage.error('导入报账包失败：' + (imported.error || '未知错误'))
    }
  } finally {
    importingReimbursement.value = false
  }
}

// 第3步：执行一体化推送
async function pushSalary(targets: MonthlyPayrollPushTarget[]): Promise<void> {
  const row = currentSalaryTask.value
  if (!row) {
    ElMessage.warning('请先选择工资任务')
    return
  }
  if (!targets.length) {
    ElMessage.warning('该任务没有可推送的文件')
    return
  }
  if (busy.value) {
    ElMessage.warning('正在推送中，请等待当前推送完成后再试')
    return
  }
  if (!(await confirmPushTargets(row, targets))) return
  pushingSalary.value = true
  try {
    const label = historyPushLabel(row)
    const { steps, stepHints } = await assemblePushSteps(row, targets, label)
    enqueueIntegratedPush(
      steps,
      stepHints,
      targets.length > 1 ? '全部推送' : '推送',
      targets.length > 1 ? { mode: 'full-auto', label, runId: row.id, month: row.month } : undefined
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    setTimeout(() => {
      pushingSalary.value = false
    }, 800)
  }
}

function pushAllSalary(): void {
  const row = currentSalaryTask.value
  if (row) void pushSalary(pushTargetsForRow(row))
}

async function pushReimbursement(): Promise<void> {
  const batchNo = currentReimbursementBatchNo.value
  if (!batchNo) {
    ElMessage.warning('请先选择报账任务')
    return
  }
  if (busy.value) {
    ElMessage.warning('正在推送中，请等待当前推送完成后再试')
    return
  }
  pushingReimbursement.value = true
  try {
    const res = await window.api.reimbursement.getPushInboxRecords(batchNo)
    if (!res.success || !res.data) {
      ElMessage.error('读取报账记录失败：' + (res.error || '未知错误'))
      return
    }
    const records = res.data.records || []
    if (!records.length) {
      ElMessage.warning('该报账任务没有可推送记录')
      return
    }
    const step: DirectPayPushStep = {
      kind: 'direct-pay',
      batchNo,
      importPath: '',
      regenerated: false,
      importFileHash: '',
      recordCount: records.length,
      records,
      label: `报账批次 ${batchNo}`
    }
    enqueueIntegratedPush([step], [`报账 ${records.length} 条`], '报账推送')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    setTimeout(() => {
      pushingReimbursement.value = false
    }, 800)
  }
}

// 第4/5步：导出工资表并回传外网
async function exportSalaryBack(): Promise<void> {
  const row = currentSalaryTask.value
  if (!row) {
    ElMessage.warning('请先选择工资任务（用于确定回传的年月）')
    return
  }
  if (busy.value) {
    ElMessage.warning('正在推送中，请等待当前推送完成后再试')
    return
  }
  exporting.value = true
  try {
    const result = await requestSalaryExportBack({ year: row.year, month: row.month })
    if (result.ok) ElMessage.success(result.message)
    else ElMessage.error(result.message)
  } finally {
    exporting.value = false
  }
}

function reimbursementStatusText(status: string): string {
  if (status === 'success') return '已推送'
  if (status === 'failed') return '推送失败'
  return '待推送'
}

onMounted(loadTasks)
// 推送结束后刷新任务状态
watch(pushInProgress, (current, previous) => {
  if (previous && !current) void loadTasks()
})
</script>

<template>
  <section class="runner-cockpit">
    <div class="cockpit-step">
      <span class="step-no">1</span>
      <span class="step-title">接收</span>
      <el-button
        size="small"
        type="success"
        :icon="Download"
        :loading="importingSalary"
        @click="importSalaryPackage"
        >导入工资包</el-button
      >
      <el-button
        size="small"
        type="success"
        plain
        :icon="Download"
        :loading="importingReimbursement"
        @click="importReimbursementPackage"
        >导入报账包</el-button
      >
      <el-button size="small" :icon="Refresh" :loading="loadingTasks" @click="loadTasks">刷新</el-button>
    </div>

    <div class="cockpit-step">
      <span class="step-no">2</span>
      <span class="step-title">工资任务</span>
      <el-select
        v-model="currentSalaryTaskId"
        size="small"
        class="cockpit-select"
        placeholder="选择已导入的工资任务"
        no-data-text="暂无工资任务，请先导入工资包"
      >
        <el-option
          v-for="task in salaryTasks"
          :key="task.id"
          :value="task.id"
          :label="historyPushLabel(task)"
        />
      </el-select>
    </div>

    <div class="cockpit-step">
      <span class="step-no">3</span>
      <span class="step-title">执行工资</span>
      <el-button
        size="small"
        type="primary"
        :loading="pushingSalary"
        :disabled="busy || !canPushAllNow"
        @click="pushAllSalary"
        >全部推送</el-button
      >
      <el-button size="small" :disabled="busy || !hasSalaryFile" @click="pushSalary(['salary'])">工资</el-button>
      <el-button size="small" :disabled="busy || !hasInsuranceFile" @click="pushSalary(['insurance'])"
        >保险</el-button
      >
      <el-button size="small" :disabled="busy || !hasVoucherFile" @click="pushSalary(['voucher'])"
        >凭证</el-button
      >
    </div>

    <div class="cockpit-step">
      <span class="step-no">3</span>
      <span class="step-title">报账任务</span>
      <el-select
        v-model="currentReimbursementBatchNo"
        size="small"
        class="cockpit-select"
        placeholder="选择已导入的报账批次"
        no-data-text="暂无报账任务，请先导入报账包"
      >
        <el-option
          v-for="task in reimbursementTasks"
          :key="task.batch_no"
          :value="task.batch_no"
          :label="`${task.batch_no}（${task.record_count} 条·${reimbursementStatusText(task.push_status)}）`"
        />
      </el-select>
      <el-button
        size="small"
        type="primary"
        plain
        :loading="pushingReimbursement"
        :disabled="!currentReimbursementTask || busy"
        @click="pushReimbursement"
        >推送报账</el-button
      >
    </div>

    <div class="cockpit-step">
      <span class="step-no">4</span>
      <span class="step-title">导出回传</span>
      <el-button
        size="small"
        type="warning"
        :icon="Download"
        :loading="exporting"
        :disabled="!currentSalaryTask || busy"
        @click="exportSalaryBack"
        >导出工资表并回传外网</el-button
      >
      <span class="cockpit-hint">月结在外网完整客户端完成</span>
    </div>
  </section>
</template>

<style scoped>
.runner-cockpit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 8px 12px;
  background: var(--surface, #fff);
  border-bottom: 1px solid var(--border, #e4e7ed);
}
.cockpit-step {
  display: flex;
  align-items: center;
  gap: 6px;
}
.step-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--el-color-primary, #409eff);
  color: #fff;
  font-size: 12px;
  line-height: 1;
}
.step-title {
  font-weight: 600;
  font-size: 13px;
  margin-right: 2px;
}
.cockpit-select {
  width: 220px;
}
.cockpit-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}
</style>
