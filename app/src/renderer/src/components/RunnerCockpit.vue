<script setup lang="ts">
// 内网执行端"执行台"独立页：接收 → 选任务/批次 → 触发推送/导出 → 看状态台账。
// 是 runner 的一个独立模块页（不再压在一体化 webview 上方）。点推送/导出会自动切到
// "一体化系统"页在 webview 内执行并观察。详见 docs/runner-executor-redesign-2026-06.md §6。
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
  planPushAll,
  pushTargetText,
  warnSalaryStageOnlyIfNoInsurance
} from '../integration/integratedPushController'
import {
  pushInProgress,
  requestSalaryExportBack,
  requestSwitchToIntegration,
  runnerActiveQuotaSummary,
  runnerTasksReloadSignal,
  type DirectPayPushStep
} from '../integration/insurancePushQueue'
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

const loadingTasks = ref(false)
const importingSalary = ref(false)
const importingReimbursement = ref(false)
const pushingSalary = ref(false)
const pushingReimbursement = ref(false)
const exporting = ref(false)

const currentSalaryTask = computed(
  () => salaryTasks.value.find((task) => task.id === currentSalaryTaskId.value) ?? null
)
const busy = computed(() => pushInProgress.value || pushingSalary.value || pushingReimbursement.value)
const canPushAllNow = computed(() => !!currentSalaryTask.value && canPushAll(currentSalaryTask.value))
const hasSalaryFile = computed(
  () => !!(currentSalaryTask.value?.salaryImportPath || currentSalaryTask.value?.payrollBackpayPath)
)
const hasInsuranceFile = computed(() => !!currentSalaryTask.value?.insuranceImportPath)
const hasVoucherFile = computed(() => !!currentSalaryTask.value?.voucherImportPath)
const pendingReimbursementCount = computed(
  () => reimbursementTasks.value.filter((task) => task.push_status !== 'success').length
)

function pushStatusText(status?: string | null): string {
  if (status === 'success') return '已推送'
  if (status === 'failed') return '推送失败'
  if (status === 'needs-repush') return '需重推'
  return '待推送'
}

function pushStatusType(status?: string | null): 'success' | 'danger' | 'warning' | 'info' {
  if (status === 'success') return 'success'
  if (status === 'failed') return 'danger'
  if (status === 'needs-repush') return 'warning'
  return 'info'
}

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
  } catch (error) {
    ElMessage.error('加载任务失败：' + (error instanceof Error ? error.message : String(error)))
  } finally {
    loadingTasks.value = false
  }
}

// ── 第1步 接收 ──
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

// ── 第2/3步 工资任务：推送 / 导出回传 ──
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

async function pushAllSalary(): Promise<void> {
  const row = currentSalaryTask.value
  if (!row) {
    ElMessage.warning('请先选择工资任务')
    return
  }
  if (busy.value) {
    ElMessage.warning('正在推送中，请等待当前推送完成后再试')
    return
  }
  const label = historyPushLabel(row)
  // 无社保 = 工资阶段结果：允许送审工资，但界面/日志明确提示不能月结。
  warnSalaryStageOnlyIfNoInsurance(row, label)
  // 全部推送 = 把这条记录推到完成：已推送成功的目标和已完成的工资送审自动跳过
  //（分两次报时第二次只补推凭证/保险），重推某一项请用单项推送按钮。
  const plan = await planPushAll(row, label)
  if (!plan) return
  pushingSalary.value = true
  try {
    const { steps, stepHints } = await assemblePushSteps(row, plan.pending, label)
    for (const target of plan.skipped) stepHints.push(`${pushTargetText(target)}已推送-跳过`)
    if (!steps.length) stepHints.push('只送审工资')
    enqueueIntegratedPush(steps, stepHints, '全部推送', {
      mode: 'full-auto',
      label,
      runId: row.id,
      month: row.month,
      skipSendReview: plan.skipSendReview
    })
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    setTimeout(() => {
      pushingSalary.value = false
    }, 800)
  }
}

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
    requestSwitchToIntegration() // 切到一体化页，在 webview 内执行并观察
    const result = await requestSalaryExportBack({ year: row.year, month: row.month })
    if (result.ok) ElMessage.success(result.message)
    else ElMessage.error(result.message)
  } finally {
    exporting.value = false
  }
}

// ── 第3步 报账批次：逐批 / 全部推送 ──
async function buildDirectPayStep(batchNo: string): Promise<DirectPayPushStep | null> {
  const res = await window.api.reimbursement.getPushInboxRecords(batchNo)
  if (!res.success || !res.data) {
    ElMessage.error(`读取报账记录失败（${batchNo}）：` + (res.error || '未知错误'))
    return null
  }
  const records = res.data.records || []
  if (!records.length) return null
  return {
    kind: 'direct-pay',
    batchNo,
    importPath: '',
    regenerated: false,
    importFileHash: '',
    recordCount: records.length,
    records,
    label: `报账批次 ${batchNo}`
  }
}

async function pushReimbursementBatch(batchNo: string): Promise<void> {
  if (busy.value) {
    ElMessage.warning('正在推送中，请等待当前推送完成后再试')
    return
  }
  pushingReimbursement.value = true
  try {
    const step = await buildDirectPayStep(batchNo)
    if (!step) {
      ElMessage.warning('该报账批次没有可推送记录')
      return
    }
    enqueueIntegratedPush([step], [`报账 ${step.recordCount} 条`], '报账推送')
  } finally {
    setTimeout(() => {
      pushingReimbursement.value = false
    }, 800)
  }
}

async function pushAllPendingReimbursement(): Promise<void> {
  if (busy.value) {
    ElMessage.warning('正在推送中，请等待当前推送完成后再试')
    return
  }
  const pending = reimbursementTasks.value.filter((task) => task.push_status !== 'success')
  if (!pending.length) {
    ElMessage.warning('没有待推送的报账批次')
    return
  }
  pushingReimbursement.value = true
  try {
    const steps: DirectPayPushStep[] = []
    const hints: string[] = []
    for (const task of pending) {
      const step = await buildDirectPayStep(task.batch_no)
      if (step) {
        steps.push(step)
        hints.push(`${task.batch_no}:${step.recordCount}条`)
      }
    }
    if (!steps.length) {
      ElMessage.warning('待推批次都没有可推送记录')
      return
    }
    enqueueIntegratedPush(steps, hints, '报账推送(全部待推)')
  } finally {
    setTimeout(() => {
      pushingReimbursement.value = false
    }, 800)
  }
}

onMounted(loadTasks)
// 推送结束后刷新状态
watch(pushInProgress, (current, previous) => {
  if (previous && !current) void loadTasks()
})
// 选中工资任务变化时，把其"额度匹配本地汇总"共享给门户（门户注入额度匹配脚本时读取）。
watch(
  currentSalaryTask,
  (task) => {
    runnerActiveQuotaSummary.value = task?.quotaMatchLocalSummary ?? null
  },
  { immediate: true }
)
// 后台自动接收入库后，刷新任务/批次列表
watch(runnerTasksReloadSignal, () => {
  void loadTasks()
})
</script>

<template>
  <section class="runner-page">
    <header class="runner-head">
      <strong>内网执行台</strong>
      <span class="runner-sub">接收 → 选任务/批次 → 推送/导出（推送时自动切到"一体化系统"页执行）</span>
      <span class="runner-spacer" />
      <el-button size="small" :icon="Refresh" :loading="loadingTasks" @click="loadTasks">刷新</el-button>
    </header>

    <!-- 第1步 接收 -->
    <div class="runner-card">
      <div class="runner-card-title"><span class="step-no">1</span>接收交换包</div>
      <div class="runner-row">
        <el-tag type="success" effect="plain">自动接收已开启：发现摆渡盘新包会自动取回入库</el-tag>
        <span class="runner-gap" />
        <el-button size="small" :icon="Download" :loading="importingSalary" @click="importSalaryPackage"
          >手动导入工资包</el-button
        >
        <el-button
          size="small"
          :icon="Download"
          :loading="importingReimbursement"
          @click="importReimbursementPackage"
          >手动导入报账包</el-button
        >
      </div>
    </div>

    <!-- 第2步 工资任务 -->
    <div class="runner-card">
      <div class="runner-card-title"><span class="step-no">2</span>工资任务</div>
      <div class="runner-row">
        <el-select
          v-model="currentSalaryTaskId"
          size="small"
          class="runner-select"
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
        <template v-if="currentSalaryTask">
          <el-tag size="small" :type="pushStatusType(currentSalaryTask.salaryPushStatus)" effect="plain"
            >工资 {{ pushStatusText(currentSalaryTask.salaryPushStatus) }}</el-tag
          >
          <el-tag size="small" :type="pushStatusType(currentSalaryTask.insurancePushStatus)" effect="plain"
            >保险 {{ pushStatusText(currentSalaryTask.insurancePushStatus) }}</el-tag
          >
          <el-tag size="small" :type="pushStatusType(currentSalaryTask.voucherPushStatus)" effect="plain"
            >凭证 {{ pushStatusText(currentSalaryTask.voucherPushStatus) }}</el-tag
          >
        </template>
      </div>
      <div class="runner-row">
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
        <span class="runner-gap" />
        <el-button
          size="small"
          type="warning"
          :icon="Download"
          :loading="exporting"
          :disabled="!currentSalaryTask || busy"
          @click="exportSalaryBack"
          >导出工资表并回传外网</el-button
        >
      </div>
    </div>

    <!-- 第3步 报账批次 -->
    <div class="runner-card">
      <div class="runner-card-title">
        <span class="step-no">3</span>报账批次
        <span class="runner-sub">（一月多批，可逐批或一次推全部待推）</span>
      </div>
      <el-table :data="reimbursementTasks" size="small" empty-text="暂无报账批次，请先导入报账包" max-height="240">
        <el-table-column prop="batch_no" label="批次号" min-width="120" />
        <el-table-column prop="unit_name" label="单位" min-width="120" show-overflow-tooltip />
        <el-table-column prop="record_count" label="记录数" width="80" align="center" />
        <el-table-column label="状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="pushStatusType(row.push_status)" effect="plain">{{
              pushStatusText(row.push_status)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" align="center">
          <template #default="{ row }">
            <el-button
              size="small"
              type="primary"
              link
              :disabled="busy"
              @click="pushReimbursementBatch(row.batch_no)"
              >推送</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <div class="runner-row">
        <el-button
          size="small"
          type="primary"
          plain
          :loading="pushingReimbursement"
          :disabled="busy || pendingReimbursementCount === 0"
          @click="pushAllPendingReimbursement"
          >推送全部待推批次（{{ pendingReimbursementCount }}）</el-button
        >
      </div>
    </div>
  </section>
</template>

<style scoped>
.runner-page {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  padding: 12px 16px;
  overflow: auto;
  background: var(--surface, #f5f7fb);
}
.runner-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.runner-head strong {
  font-size: 15px;
}
.runner-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}
.runner-spacer {
  flex: 1;
}
.runner-card {
  background: var(--surface, #fff);
  border: 1px solid var(--border, #e4e7ed);
  border-radius: 8px;
  padding: 10px 12px;
}
.runner-card-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 8px;
}
.runner-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}
.runner-gap {
  width: 12px;
}
.runner-select {
  width: 240px;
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
</style>
