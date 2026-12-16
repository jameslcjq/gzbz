<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Calendar, FolderOpened } from '@element-plus/icons-vue'
import ArchivePayrollSourceDialog from './ArchivePayrollSourceDialog.vue'
import type { ArchiveBatchPayrollSummary } from '@shared/archiveTypes'
import type {
  IntegratedHistorySalaryPeriod,
  PerformancePayrollGenerateResult
} from '@shared/types'

const running = ref(false)
const now = new Date()
const firstYear = ref(now.getFullYear() - 1)
const firstMonth = ref(12)
const secondYear = ref(now.getFullYear())
const secondMonth = ref(now.getMonth() + 1)
const briefPath = ref('')
const briefName = ref('')
const archiveSourceRef = ref<InstanceType<typeof ArchivePayrollSourceDialog> | null>(null)
const archiveBatches = ref<ArchiveBatchPayrollSummary[]>([])
const templatePath = ref('')
const templateName = ref('')
const result = ref<PerformancePayrollGenerateResult | null>(null)

const yearOptions = Array.from({ length: 8 }, (_, index) => new Date().getFullYear() - 5 + index)
const monthOptions = Array.from({ length: 12 }, (_, index) => index + 1)

function firstPeriod(): IntegratedHistorySalaryPeriod {
  return { year: firstYear.value, month: firstMonth.value }
}

function secondPeriod(): IntegratedHistorySalaryPeriod {
  return { year: secondYear.value, month: secondMonth.value }
}

function formatPeriod(period: IntegratedHistorySalaryPeriod): string {
  return `${period.year}年${period.month}月`
}

function validatePeriods(): { first: IntegratedHistorySalaryPeriod; second: IntegratedHistorySalaryPeriod } | null {
  const first = firstPeriod()
  const second = secondPeriod()
  if (first.year === second.year && first.month === second.month) {
    ElMessage.warning('请选择两个不同月份')
    return null
  }
  return { first, second }
}

async function pickBriefFile(): Promise<void> {
  const picked = await window.salaryApi.chooseAnnualAdjustmentFiles({
    title: '选择《工资相关数据简表》（可选，用于自动计算晋级分段月数）',
    multi: false
  })
  if (!picked?.length) return
  briefPath.value = picked[0].filePath
  briefName.value = picked[0].fileName
}

function clearBriefFile(): void {
  briefPath.value = ''
  briefName.value = ''
}

function openArchivePicker(): void {
  archiveSourceRef.value?.openArchivePicker(archiveBatches.value.map((b) => b.batchId))
}

function importPhotosForPerformance(): void {
  void archiveSourceRef.value?.runPhotoOcrImport('绩效工资')
}

function calibrateArchiveBatch(batchId: string): void {
  void archiveSourceRef.value?.openCalibrationForBatch(batchId)
}

function removeArchiveBatch(batchId: string): void {
  archiveBatches.value = archiveBatches.value.filter((b) => b.batchId !== batchId)
}

function onArchiveBatchesConfirmed(summaries: ArchiveBatchPayrollSummary[]): void {
  const map = new Map<string, ArchiveBatchPayrollSummary>(
    archiveBatches.value.map((item) => [item.batchId, item])
  )
  for (const sum of summaries) {
    map.set(sum.batchId, sum)
  }
  archiveBatches.value = Array.from(map.values())
}

async function pickTemplateFile(): Promise<void> {
  const picked = await window.salaryApi.chooseAnnualAdjustmentFiles({
    title: '选择官方《奖励性绩效工资计算过渡表》.xlsx 模板（可选）',
    multi: false
  })
  if (!picked?.length) return
  if (!/\.xlsx$/i.test(picked[0].filePath)) {
    ElMessage.warning('过渡表模板请使用 .xlsx 格式（若是旧版 .xls 请先另存为 .xlsx）')
    return
  }
  templatePath.value = picked[0].filePath
  templateName.value = picked[0].fileName
}

function clearTemplateFile(): void {
  templatePath.value = ''
  templateName.value = ''
}

async function generateFromIntegrated(): Promise<void> {
  const periods = validatePeriods()
  if (!periods) return
  running.value = true
  result.value = null
  try {
    const next = await window.salaryApi.generatePerformancePayrollFromHistory({
      firstPeriod: periods.first,
      secondPeriod: periods.second,
      ...(briefPath.value ? { briefPath: briefPath.value } : {}),
      ...(archiveBatches.value.length
        ? { archiveBatchIds: archiveBatches.value.map((b) => b.batchId) }
        : {}),
      ...(templatePath.value ? { templatePath: templatePath.value } : {})
    })
    result.value = next
    ElMessage.success(`绩效工资已生成：${formatPeriod(periods.first)} → ${formatPeriod(periods.second)}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '绩效工资生成失败')
  } finally {
    running.value = false
  }
}

async function openResult(): Promise<void> {
  if (!result.value?.filePath) return
  const error = await window.salaryApi.openLocalPath(result.value.filePath)
  if (error) ElMessage.error(`无法打开：${error}`)
}
</script>

<template>
  <section class="performance-page">
    <header class="performance-header">
      <div>
        <h1>绩效工资</h1>
        <p class="performance-warning">
          只含工资类别为“事业”的 001 基本工资批次；基本工资取前月，岗位津贴与生活补贴取后月（或所选简表最新标准），全表采用原生 Excel 公式与合计行。
        </p>
      </div>
    </header>

    <section class="performance-panel">
      <div class="period-grid">
        <label>
          <span>前月工资（基本工资基数）</span>
          <div class="month-selects">
            <el-select v-model="firstYear">
              <el-option v-for="year in yearOptions" :key="year" :label="`${year}年`" :value="year" />
            </el-select>
            <el-select v-model="firstMonth">
              <el-option v-for="month in monthOptions" :key="month" :label="`${month}月`" :value="month" />
            </el-select>
          </div>
        </label>
        <label>
          <span>后月工资（最新津贴与人员核对）</span>
          <div class="month-selects">
            <el-select v-model="secondYear">
              <el-option v-for="year in yearOptions" :key="year" :label="`${year}年`" :value="year" />
            </el-select>
            <el-select v-model="secondMonth">
              <el-option v-for="month in monthOptions" :key="month" :label="`${month}月`" :value="month" />
            </el-select>
          </div>
        </label>
        <el-button
          type="primary"
          :icon="Calendar"
          :loading="running"
          @click="generateFromIntegrated"
        >
          生成绩效工资
        </el-button>
      </div>

      <div class="optional-files">
        <div class="optional-row">
          <div class="optional-info">
            <strong>可选：工资相关数据简表</strong>
            <span class="optional-file-name">{{ briefName || '未选择（未选时可从下方引入工资档案或照片，否则年中晋级留空月数供手填）' }}</span>
          </div>
          <div class="optional-actions">
            <el-button size="small" @click="pickBriefFile">{{ briefPath ? '更换简表' : '选择简表' }}</el-button>
            <el-button v-if="briefPath" size="small" link type="danger" @click="clearBriefFile">清除</el-button>
          </div>
        </div>

        <div class="optional-row">
          <div class="optional-info">
            <strong>可选：工资档案 / 审批表照片（无 Excel 时直接调用或识别）</strong>
            <span class="optional-file-name">
              {{ archiveBatches.length ? `已引入 ${archiveBatches.length} 个批次` : '未选择（自动按官方工资标准表校准，不一致时弹窗人工核对）' }}
            </span>
          </div>
          <div class="optional-actions">
            <el-button size="small" type="primary" plain @click="openArchivePicker">从工资档案引入</el-button>
            <el-button size="small" type="success" plain @click="importPhotosForPerformance">选照片自动识别</el-button>
          </div>
        </div>

        <div v-if="archiveBatches.length" class="archive-batch-chips">
          <div v-for="batch in archiveBatches" :key="batch.batchId" class="archive-batch-chip">
            <div class="chip-main">
              <strong>{{ batch.title }}</strong>
              <span class="chip-meta">{{ batch.archiveYear }}年 · {{ batch.entryCount }} 条</span>
              <el-tag
                size="small"
                :type="batch.issueCount === 0 ? 'success' : 'warning'"
                effect="plain"
              >
                {{ batch.issueCount === 0 ? '标准表校验通过' : `待校准 ${batch.issueCount} 条` }}
              </el-tag>
            </div>
            <div class="chip-actions">
              <el-button
                size="small"
                link
                :type="batch.issueCount > 0 ? 'warning' : 'primary'"
                @click="calibrateArchiveBatch(batch.batchId)"
              >
                {{ batch.issueCount > 0 ? '立即校准' : '查看/校准' }}
              </el-button>
              <el-button size="small" link type="danger" @click="removeArchiveBatch(batch.batchId)">移除</el-button>
            </div>
          </div>
        </div>

        <div class="optional-row">
          <div class="optional-info">
            <strong>可选：过渡表官方模板（.xlsx）</strong>
            <span class="optional-file-name">{{ templateName || '未选择（默认输出 13 列原生公式版 + 核对差异与提醒页）' }}</span>
          </div>
          <div class="optional-actions">
            <el-button size="small" @click="pickTemplateFile">{{ templatePath ? '更换模板' : '选择模板' }}</el-button>
            <el-button v-if="templatePath" size="small" link type="danger" @click="clearTemplateFile">清除</el-button>
          </div>
        </div>
      </div>

      <p class="note">
        缺月份时先到历史工资信息表同步；上传简表或引入工资档案/照片后自动按起薪年月拆分年中晋级分段月数并处理次年执行。
      </p>
    </section>

    <ArchivePayrollSourceDialog
      ref="archiveSourceRef"
      scene-label="绩效工资"
      :default-year="secondYear"
      @confirmed="onArchiveBatchesConfirmed"
    />

    <section v-if="result" class="result-panel">
      <div>
        <strong>
          已生成绩效工资表
          <el-tag v-if="result.usedTemplate" size="small" type="success" effect="plain" style="margin-left: 6px">已套用官方过渡表模板</el-tag>
          <el-tag v-if="result.usedBrief" size="small" type="primary" effect="plain" style="margin-left: 6px">已联动简表自动分段</el-tag>
        </strong>
        <p>
          输出 {{ result.rowCount }} 行（正常 {{ result.normalCount ?? (result.matchedCount - result.changedCount) }} 人，
          晋级分段 {{ result.changedCount }} 人，新进/调入 {{ result.firstMissingCount }} 人，
          退休/调出/缺失 {{ result.secondMissingCount }} 人），附「核对差异与提醒」{{ result.diffCount ?? 0 }} 条。
        </p>
        <p>
          前月符合条件 {{ result.firstEligibleCount }} 人、排除 {{ result.firstExcludedCount }} 人；
          后月符合条件 {{ result.secondEligibleCount }} 人、排除 {{ result.secondExcludedCount }} 人。
        </p>
        <p class="path">{{ result.filePath }}</p>
      </div>
      <el-button :icon="FolderOpened" @click="openResult">打开结果</el-button>
    </section>
  </section>
</template>

<style scoped>
.performance-page {
  flex: 1;
  min-width: 0;
  padding: 18px;
  background: var(--surface);
  overflow: auto;
}

.performance-header {
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

.performance-header h1 {
  margin: 0;
  color: var(--text);
  font-size: 20px;
  font-weight: 650;
}

.performance-header p {
  margin: 6px 0 0;
  color: var(--text-3);
  font-size: 13px;
}

.performance-warning {
  font-weight: 600;
}

.performance-panel,
.result-panel {
  margin-top: 16px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}

.period-grid {
  display: flex;
  align-items: end;
  gap: 10px;
  flex-wrap: wrap;
}

.period-grid label {
  display: grid;
  gap: 4px;
}

.period-grid label span,
.note {
  color: var(--text-3);
  font-size: 12px;
}

.month-selects {
  display: flex;
  gap: 8px;
}

.month-selects .el-select:first-child {
  width: 116px;
}

.month-selects .el-select:last-child {
  width: 88px;
}

.optional-files {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--border);
  display: grid;
  gap: 8px;
}

.optional-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.optional-info {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13px;
}

.optional-file-name {
  color: var(--text-3);
  font-size: 12px;
}

.optional-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.archive-batch-chips {
  display: grid;
  gap: 6px;
  padding: 6px 0 2px;
}

.archive-batch-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-soft, #f8fafc);
  flex-wrap: wrap;
}

.chip-main {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
}

.chip-meta {
  color: var(--text-3);
}

.chip-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.note {
  margin: 10px 0 0;
}

.result-panel {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  border-color: var(--success);
  background: var(--success-soft);
}

.result-panel strong {
  color: var(--text);
  font-size: 14px;
}

.result-panel p {
  margin: 6px 0 0;
  color: var(--text-2);
  font-size: 13px;
}

.result-panel .path {
  color: var(--text-3);
  word-break: break-all;
}
</style>
