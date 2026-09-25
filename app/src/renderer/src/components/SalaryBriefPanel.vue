<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { SalaryBriefApplyResult, SalaryBriefChangeView, SalaryBriefPreview } from '@shared/types'

/**
 * 调资简表比对。
 *
 * 流程：选简表 → 比对 → 对不上的人手工指定 → 勾选要采用的差异 → 写入。
 * 本地数据模式写「在职工资」，生成月度报表时会自动出在职变动文件；工资表模式只导出差异清单。
 * 清零、降低两类差异默认不勾选，逐条确认（见习人员、薪级倒挂这类原因没弄清前不能照单写入）。
 */
const props = defineProps<{
  detectedPath?: string
  detectedName?: string
}>()

const pickedPath = ref('')
const pickedName = ref('')
const assignments = ref<Record<string, string>>({})
const preview = ref<SalaryBriefPreview | null>(null)
const selectedKeys = ref<string[]>([])
const previewLoading = ref(false)
const applyLoading = ref(false)
const revertLoading = ref(false)
const result = ref<SalaryBriefApplyResult | null>(null)

const filePath = computed(() => pickedPath.value || props.detectedPath || '')
const fileName = computed(() => pickedName.value || props.detectedName || '')

const flagText: Record<SalaryBriefChangeView['flag'], string> = {
  normal: '',
  decrease: '简表低于本地',
  zeroing: '简表为 0'
}

watch(filePath, () => {
  preview.value = null
  assignments.value = {}
  result.value = null
})

async function chooseFile(): Promise<void> {
  const picked = await window.salaryApi.chooseAnnualAdjustmentFiles({ title: '选择调资简表', multi: false })
  if (!picked?.length) return
  pickedPath.value = picked[0].filePath
  pickedName.value = picked[0].fileName
}

async function runPreview(): Promise<void> {
  if (!filePath.value) {
    ElMessage.warning('请先选择调资简表，或把简表放进导入目录')
    return
  }
  previewLoading.value = true
  try {
    const next = await window.salaryApi.previewSalaryBrief({ filePath: filePath.value, assignments: { ...assignments.value } })
    preview.value = next
    // 普通差异默认勾选；清零、降低默认不勾，逐条确认。
    selectedKeys.value = next.changes.filter((change) => change.flag === 'normal').map((change) => change.key)
    result.value = null
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    previewLoading.value = false
  }
}

async function assign(personCode: string, idCard: string): Promise<void> {
  assignments.value = { ...assignments.value, [personCode]: idCard }
  await runPreview()
}

async function apply(): Promise<void> {
  if (!preview.value) return
  applyLoading.value = true
  try {
    result.value = await window.salaryApi.applySalaryBrief({
      filePath: filePath.value,
      assignments: { ...assignments.value },
      selectedKeys: [...selectedKeys.value]
    })
    ElMessage.success(result.value.messages[0] ?? '已完成')
    await runPreview()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    applyLoading.value = false
  }
}

async function revertLast(): Promise<void> {
  revertLoading.value = true
  try {
    const reverted = await window.salaryApi.revertLastSalaryBrief()
    ElMessage.success(reverted.message)
    if (preview.value) await runPreview()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    revertLoading.value = false
  }
}

async function openPath(path?: string): Promise<void> {
  if (path) await window.salaryApi.openLocalPath(path)
}

function rowClass({ row }: { row: SalaryBriefChangeView }): string {
  return row.flag === 'normal' ? '' : 'brief-flag-row'
}

const applyLabel = computed(() =>
  preview.value?.mode === 'integrated' ? `写入在职工资（${selectedKeys.value.length} 项）` : `导出差异清单（${selectedKeys.value.length || preview.value?.changes.length || 0} 项）`
)
</script>

<template>
  <section class="annual-panel annual-wide">
    <div class="panel-title-row">
      <h2>调资简表比对</h2>
      <div class="brief-actions">
        <el-button @click="chooseFile">选择简表</el-button>
        <el-button type="primary" :loading="previewLoading" @click="runPreview">比对</el-button>
        <el-button :loading="revertLoading" @click="revertLast">撤销上次写入</el-button>
      </div>
    </div>
    <div class="file-row">
      <strong>调资简表</strong>
      <span>{{ fileName || '未选择（放进导入目录会自动识别）' }}</span>
    </div>
    <p class="brief-hint">
      按人员编号对人，人事信息里还没有编号的按姓名对，对上后把编号记进人事信息。只比岗位工资、薪级工资、岗位津贴、生活补贴 4 项（001 工资批次）。
      本地数据模式写入在职工资，生成月度报表时自动出变动文件；工资表模式只导出差异清单，照清单改工资表。
    </p>

    <div v-if="preview" class="preview-body">
      <div class="preview-summary">
        <span>{{ preview.title || preview.fileName }}</span>
        <span>简表 {{ preview.briefCount }} 人，对上 {{ preview.matchedCount }} 人（其中按姓名 {{ preview.matchedByName }} 人）</span>
        <span>将记下人员编号 {{ preview.codesToSave }} 人</span>
        <el-tag :type="preview.mode === 'integrated' ? 'success' : 'warning'" effect="plain">
          {{ preview.mode === 'integrated' ? '本地数据模式：写入在职工资' : '工资表模式：只导出差异清单' }}
        </el-tag>
      </div>

      <div v-if="preview.unmatched.length" class="preview-section">
        <strong class="warning-line">对不上的人（{{ preview.unmatched.length }}）：请指定对应的在职人员，指定后会重新比对</strong>
        <el-table :data="preview.unmatched" size="small" border max-height="260">
          <el-table-column prop="personCode" label="人员编号" width="120" />
          <el-table-column prop="name" label="简表姓名" width="100" />
          <el-table-column prop="rank" label="工资职级" width="100" />
          <el-table-column prop="reason" label="原因" min-width="220" show-overflow-tooltip />
          <el-table-column label="指定为" width="220">
            <template #default="{ row }">
              <el-select
                size="small"
                filterable
                placeholder="选择在职人员"
                :model-value="assignments[row.personCode]"
                @update:model-value="(value: string) => assign(row.personCode, value)"
              >
                <el-option
                  v-for="candidate in row.candidates"
                  :key="'c' + candidate.idCard"
                  :label="`${candidate.name}（建议）`"
                  :value="candidate.idCard"
                />
                <el-option
                  v-for="person in preview.localOnly"
                  :key="person.idCard"
                  :label="person.name"
                  :value="person.idCard"
                />
              </el-select>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="preview-section">
        <div class="panel-title-row">
          <strong>差异（{{ preview.changes.length }} 项，已勾选 {{ selectedKeys.length }}）</strong>
          <el-button type="primary" :loading="applyLoading" :disabled="!preview.changes.length && !preview.codesToSave" @click="apply">
            {{ applyLabel }}
          </el-button>
        </div>
        <el-checkbox-group v-model="selectedKeys">
          <el-table :data="preview.changes" size="small" border max-height="420" :row-class-name="rowClass">
            <el-table-column width="46" align="center">
              <template #default="{ row }">
                <el-checkbox :value="row.key" />
              </template>
            </el-table-column>
            <el-table-column prop="personCode" label="人员编号" width="120" />
            <el-table-column prop="name" label="姓名" width="90" />
            <el-table-column prop="field" label="项目" width="100" />
            <el-table-column prop="localValue" label="本地现值" width="100" align="right" />
            <el-table-column prop="briefValue" label="简表值" width="100" align="right" />
            <el-table-column label="说明" min-width="120">
              <template #default="{ row }">
                <el-tag v-if="row.flag !== 'normal'" type="danger" size="small" effect="plain">{{ flagText[row.flag as SalaryBriefChangeView['flag']] }}，请确认</el-tag>
              </template>
            </el-table-column>
          </el-table>
        </el-checkbox-group>
      </div>

      <div v-if="preview.localOnly.length" class="preview-section">
        <strong>在职工资里有、简表里没有（{{ preview.localOnly.length }}）：</strong>
        <span class="brief-names">{{ preview.localOnly.map((person) => person.name).join('、') }}</span>
      </div>
      <small v-for="warning in preview.warnings" :key="warning" class="warning-line">{{ warning }}</small>
    </div>

    <div v-if="result" class="output-list">
      <small v-for="message in result.messages" :key="message">{{ message }}</small>
      <button v-if="result.exportPath" @click="openPath(result.exportPath)">差异清单：{{ result.exportPath }}</button>
    </div>
  </section>
</template>

<style scoped>
.annual-panel {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #fff;
  padding: 16px;
}

.annual-wide {
  margin-top: 16px;
}

.panel-title-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.panel-title-row h2 {
  margin: 0;
  font-size: 16px;
}

.brief-actions {
  display: flex;
  gap: 8px;
}

.file-row {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid #edf2f7;
}

.file-row span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #475569;
}

.brief-hint {
  margin: 10px 0 0;
  color: #64748b;
  font-size: 13px;
  line-height: 1.6;
}

.preview-body {
  display: grid;
  gap: 14px;
  margin-top: 14px;
}

.preview-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  color: #334155;
}

.preview-section {
  display: grid;
  gap: 8px;
}

.warning-line {
  color: #b45309;
}

.brief-names {
  color: #475569;
  font-size: 13px;
}

.output-list {
  display: grid;
  gap: 6px;
  margin-top: 12px;
}

.output-list button {
  border: 0;
  background: transparent;
  color: #2563eb;
  text-align: left;
  cursor: pointer;
  padding: 0;
}

:deep(.brief-flag-row) {
  background: #fff7ed;
}
</style>
