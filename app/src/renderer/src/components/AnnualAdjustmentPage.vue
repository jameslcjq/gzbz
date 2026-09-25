<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type {
  AnnualAdjustmentFilePick,
  ImportWatcherStatus,
  PersonalTaxImportGenerateResult,
  SocialBaseApplyResult,
  SocialBaseDataSourceMode,
  SocialBaseManualChange,
  SocialBasePreview
} from '@shared/types'

/**
 * 社保个税页。
 *
 * - 个税导入文件：一键生成；计入收入的字段很少改，收在「调整计入收入的字段」里。
 * - 社保、公积金：3 步向导——准备材料 → 预览确认 → 完成。
 *   数据源跟随「系统设置 → 工资设置」里的本单位模式，页面上不再单独选：
 *   以前页面自带单选、每次默认工资表，用本地数据的单位每次都得记得切换。
 */
const props = defineProps<{
  importWatcher?: ImportWatcherStatus | null
  loading?: boolean
}>()

defineEmits<{
  refresh: []
  openFolder: []
}>()

const detectedFiles = computed(() => props.importWatcher?.annualAdjustment)

// ---------------------------------------------------------------------------
// 个税导入文件
// ---------------------------------------------------------------------------
const taxTemplateFile = ref<AnnualAdjustmentFilePick | null>(null)
const taxResult = ref<PersonalTaxImportGenerateResult | null>(null)
const taxLoading = ref(false)
const incomeFieldsOpen = ref<string[]>([])

const incomeFieldOptions = [
  '岗位工资',
  '薪级工资',
  '岗位津贴',
  '生活补贴',
  '绩效工资',
  '工作性津贴',
  '教（工）龄补贴',
  '特岗性津补贴',
  '交通费',
  '公车补贴',
  '住房补贴',
  '基础绩效奖',
  '其他一',
  '其他二',
  '其他三'
]

const selectedIncomeFields = ref<string[]>(['岗位工资', '薪级工资', '岗位津贴', '生活补贴', '教（工）龄补贴'])

const taxTemplateName = computed(
  () => taxTemplateFile.value?.fileName || detectedFiles.value?.taxTemplateWorkbookName || '内置：正常工资薪金所得.xls'
)

async function chooseTaxTemplate(): Promise<void> {
  const picked = await window.salaryApi.chooseAnnualAdjustmentFiles({ title: '选择个税模板', multi: false })
  if (picked?.length) taxTemplateFile.value = picked[0]
}

async function generateTaxImport(): Promise<void> {
  if (selectedIncomeFields.value.length === 0) {
    ElMessage.warning('请至少选一个计入本期收入的字段')
    incomeFieldsOpen.value = ['fields']
    return
  }
  taxLoading.value = true
  try {
    const next = await window.salaryApi.generatePersonalTaxImport({
      templateWorkbookPath: taxTemplateFile.value?.filePath ?? detectedFiles.value?.taxTemplateWorkbookPath,
      incomeFields: [...selectedIncomeFields.value]
    })
    taxResult.value = next
    ElMessage.success(`已生成个税导入文件：${next.rowCount} 人`)
    await openOutputFolder(next.filePath)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '生成个税导入文件失败')
  } finally {
    taxLoading.value = false
  }
}

// ---------------------------------------------------------------------------
// 社保、公积金向导
// ---------------------------------------------------------------------------
const step = ref(0)
const dataSourceMode = ref<SocialBaseDataSourceMode>('salary-workbook')
const salaryWorkbookFile = ref<AnnualAdjustmentFilePick | null>(null)
const housingAccountFile = ref<AnnualAdjustmentFilePick | null>(null)
const socialBaseTemplateFile = ref<AnnualAdjustmentFilePick | null>(null)
const skipHousing = ref(false)
const preview = ref<SocialBasePreview | null>(null)
const batchChoice = ref<Record<string, string>>({})
const writeDatabase = ref(true)
const applyResult = ref<SocialBaseApplyResult | null>(null)
const previewLoading = ref(false)
const applyLoading = ref(false)

onMounted(async () => {
  try {
    const settings = await window.salaryApi.getMonthlyPayrollSettings()
    dataSourceMode.value = settings.dataSourceMode
  } catch {
    // 读不到就维持默认口径（工资表）
  }
})

// 导入目录里识别到的文件作为默认值；用户手动选过的优先。
const salaryWorkbookPath = computed(() => salaryWorkbookFile.value?.filePath ?? detectedFiles.value?.salaryWorkbookPath)
const salaryWorkbookName = computed(() => salaryWorkbookFile.value?.fileName ?? detectedFiles.value?.salaryWorkbookName)
const housingAccountPath = computed(() =>
  skipHousing.value ? undefined : housingAccountFile.value?.filePath ?? detectedFiles.value?.housingAccountWorkbookPath
)
const housingAccountName = computed(() => housingAccountFile.value?.fileName ?? detectedFiles.value?.housingAccountWorkbookName)
const socialBaseTemplateName = computed(
  () => socialBaseTemplateFile.value?.fileName || detectedFiles.value?.socialBaseTemplateWorkbookName || '内置：参保职工列表模板.xlsx'
)

const materialProblems = computed(() => {
  const problems: string[] = []
  if (dataSourceMode.value === 'salary-workbook' && !salaryWorkbookPath.value) {
    problems.push('工资表模式需要本月工资表：请选择工资表，或到「系统设置 → 工资设置」改用本地工资数据')
  }
  return problems
})

const pickTargets = {
  salary: { file: salaryWorkbookFile, title: '选择本月工资表' },
  housing: { file: housingAccountFile, title: '选择公积金个人信息（grxxlist）' },
  template: { file: socialBaseTemplateFile, title: '选择参保职工列表模板' }
} as const

async function pick(kind: keyof typeof pickTargets): Promise<void> {
  const target = pickTargets[kind]
  const picked = await window.salaryApi.chooseAnnualAdjustmentFiles({ title: target.title, multi: false })
  if (picked?.length) target.file.value = picked[0]
}

function buildSocialBaseInput() {
  return {
    dataSourceMode: dataSourceMode.value,
    salaryWorkbookPath: dataSourceMode.value === 'salary-workbook' ? salaryWorkbookPath.value : undefined,
    housingAccountWorkbookPath: housingAccountPath.value,
    socialBaseTemplatePath: socialBaseTemplateFile.value?.filePath ?? detectedFiles.value?.socialBaseTemplateWorkbookPath
  }
}

function manualKey(item: { idCard: string; fieldName: string }): string {
  return `${item.idCard}::${item.fieldName}`
}

// 未匹配项按人去重（后端按字段返回，一人可能多条）
const missingPeople = computed(() => {
  const map = new Map<string, { name: string; idCard: string }>()
  for (const item of preview.value?.missing ?? []) {
    if (!map.has(item.idCard)) map.set(item.idCard, { name: item.name, idCard: item.idCard })
  }
  return [...map.values()]
})

// 材料一变，之前的预览就作废，回到第 1 步。
watch([salaryWorkbookPath, housingAccountPath, socialBaseTemplateName, dataSourceMode], () => {
  if (step.value === 1) {
    preview.value = null
    step.value = 0
  }
})

async function goPreview(): Promise<void> {
  if (materialProblems.value.length) {
    ElMessage.warning(materialProblems.value[0])
    return
  }
  previewLoading.value = true
  try {
    const next = await window.salaryApi.previewSocialInsuranceBase(buildSocialBaseInput())
    preview.value = next
    const choice: Record<string, string> = {}
    for (const item of next.manualChanges) choice[manualKey(item)] = item.defaultBatchCode
    batchChoice.value = choice
    writeDatabase.value = true
    step.value = 1
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '预览社保基数失败')
  } finally {
    previewLoading.value = false
  }
}

async function confirmApply(): Promise<void> {
  if (!preview.value) return
  applyLoading.value = true
  try {
    const batchSelections = preview.value.manualChanges.map((item) => ({
      idCard: item.idCard,
      fieldName: item.fieldName,
      batchCode: batchChoice.value[manualKey(item)] ?? item.defaultBatchCode
    }))
    applyResult.value = await window.salaryApi.applySocialInsuranceBase({
      ...buildSocialBaseInput(),
      batchSelections,
      writeDatabase: writeDatabase.value
    })
    step.value = 2
    ElMessage.success(`已生成：社保基数 ${applyResult.value.changedPeopleCount} 人变动`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '生成社保、公积金文件失败')
  } finally {
    applyLoading.value = false
  }
}

function restart(): void {
  step.value = 0
  preview.value = null
  applyResult.value = null
}

const outputFiles = computed(() => {
  const result = applyResult.value
  if (!result) return []
  return [
    { label: '社保基数', path: result.socialBasePath },
    { label: '公积金导入', path: result.housingDeclarationPath },
    { label: '五险一金变动明细', path: result.changeDetailPath },
    { label: '工资表（已回写）', path: result.salaryOutputPath },
    { label: '工资表原始备份', path: result.salaryBackupPath },
    { label: '未查到公积金账号的人', path: result.housingMissingLogPath }
  ].filter((item): item is { label: string; path: string } => Boolean(item.path))
})

async function openPath(path?: string): Promise<void> {
  if (!path) return
  await window.salaryApi.openLocalPath(path)
}

function parentDir(path?: string): string | undefined {
  if (!path) return undefined
  const next = path.replace(/[\\/][^\\/]*$/, '')
  return next && next !== path ? next : undefined
}

async function openOutputFolder(path?: string): Promise<void> {
  const folder = parentDir(path)
  if (!folder) return
  const error = await window.salaryApi.openLocalPath(folder)
  if (error) ElMessage.warning(`输出文件夹打开失败：${error}`)
}
</script>

<template>
  <section class="annual-page">
    <section class="annual-panel">
      <div class="panel-title-row">
        <h2>个税导入文件</h2>
        <el-button type="primary" :loading="taxLoading" @click="generateTaxImport">生成个税导入</el-button>
      </div>
      <div class="file-row">
        <strong>个税模板</strong>
        <span>{{ taxTemplateName }}</span>
        <el-button size="small" @click="chooseTaxTemplate">换模板</el-button>
      </div>
      <el-collapse v-model="incomeFieldsOpen" class="annual-collapse">
        <el-collapse-item name="fields" :title="`调整计入收入的字段（当前 ${selectedIncomeFields.length} 项）`">
          <div class="income-fields">
            <el-checkbox-group v-model="selectedIncomeFields">
              <el-checkbox v-for="field in incomeFieldOptions" :key="field" :label="field" :value="field" />
            </el-checkbox-group>
            <div class="tax-map">
              <span>固定映射：</span>
              <span>基本养老保险费=养老保险缴费</span>
              <span>基本医疗保险费=医疗保险</span>
              <span>失业保险费=失业保险</span>
              <span>住房公积金=公积金</span>
              <span>企业(职业)年金=职业年金缴费</span>
            </div>
          </div>
        </el-collapse-item>
      </el-collapse>
      <div v-if="taxResult" class="output-list">
        <button @click="openPath(taxResult.filePath)">个税导入：{{ taxResult.filePath }}</button>
        <small>
          {{ taxResult.rowCount }} 人，本期收入合计 {{ taxResult.incomeTotal }}，五险一金合计
          {{ taxResult.pensionTotal + taxResult.medicalTotal + taxResult.unemploymentTotal + taxResult.housingTotal + taxResult.annuityTotal }}
        </small>
      </div>
    </section>

    <section class="annual-panel annual-wide">
      <div class="panel-title-row">
        <h2>社保、公积金年度基数</h2>
      </div>
      <el-steps :active="step" finish-status="success" simple class="wizard-steps">
        <el-step title="准备材料" />
        <el-step title="预览确认" />
        <el-step title="完成" />
      </el-steps>

      <!-- 第 1 步：准备材料 -->
      <div v-if="step === 0" class="wizard-body">
        <div class="file-row">
          <strong>数据源</strong>
          <span>{{ dataSourceMode === 'integrated' ? '本地工资数据（在职工资）' : '工资表 Excel' }}</span>
          <small class="source-hint">跟随「系统设置 → 工资设置」</small>
        </div>
        <div v-if="dataSourceMode === 'salary-workbook'" class="file-row">
          <strong>本月工资表</strong>
          <span :class="{ 'missing-file': !salaryWorkbookName }">{{ salaryWorkbookName || '未找到，请选择' }}</span>
          <el-button size="small" @click="pick('salary')">选择</el-button>
        </div>
        <div class="file-row">
          <strong>公积金个人信息</strong>
          <span v-if="skipHousing">本次不生成公积金导入表</span>
          <span v-else :class="{ 'missing-file': !housingAccountName }">
            {{ housingAccountName || '未找到（公积金系统导出的 grxxlist），没有就只生成社保基数' }}
          </span>
          <div class="row-actions">
            <el-button size="small" :disabled="skipHousing" @click="pick('housing')">选择</el-button>
            <el-checkbox v-model="skipHousing" size="small">不做公积金</el-checkbox>
          </div>
        </div>
        <div class="file-row">
          <strong>参保模板</strong>
          <span>{{ socialBaseTemplateName }}</span>
          <el-button size="small" @click="pick('template')">换模板</el-button>
        </div>
        <small v-for="problem in materialProblems" :key="problem" class="warning-line">{{ problem }}</small>

        <el-collapse class="annual-collapse">
          <el-collapse-item title="计算口径" name="formula">
            <div class="tax-map">
              <span>五险基数：</span>
              <span>岗位工资 + 薪级工资 + 教（工）龄补贴 + 岗位津贴 + 生活补贴 + (岗位津贴 + 生活补贴) × 3 / 7，进一取整</span>
            </div>
            <div class="tax-map">
              <span>公积金：</span>
              <span>(五险基数各项 + 住房补贴 + 交通费 + (岗位工资 + 薪级工资) / 12) × 12%，四舍五入取整</span>
            </div>
            <div class="tax-map">
              <span>导出固定列：</span>
              <span>120 机关事业单位养老保险</span>
              <span>180 职业年金</span>
              <span>210 失业保险</span>
              <span>310 职工基本医疗保险</span>
              <span>330 大额医疗费用补助</span>
              <span>410 工伤保险</span>
              <span>510 生育保险</span>
            </div>
          </el-collapse-item>
        </el-collapse>

        <div class="wizard-footer">
          <el-button type="primary" :loading="previewLoading" @click="goPreview">下一步：预览</el-button>
        </div>
      </div>

      <!-- 第 2 步：预览确认 -->
      <div v-else-if="step === 1 && preview" class="wizard-body preview-body">
        <div class="preview-summary">
          参保 {{ preview.personCount }} 人 ｜ 五险一金变动 {{ preview.changedPeopleCount }} 人 ｜ 基数合计 {{ preview.baseTotal }}
          ｜ 公积金合计 {{ preview.housingAmountTotal }}
        </div>
        <div v-if="!preview.housingAccountAvailable" class="preview-section">
          <strong class="warning-line">没有公积金个人信息，本次只生成社保基数，不生成公积金导入表。</strong>
        </div>
        <div class="preview-section">
          <strong>自动写入 {{ preview.autoChanges.length }} 项</strong>
          <small>单批次或清零的可以直接写，不用选。</small>
        </div>
        <div v-if="preview.manualChanges.length" class="preview-section">
          <strong>有多个批次、要选写到哪个批次（{{ preview.manualChanges.length }} 项，默认 001）</strong>
          <el-table :data="preview.manualChanges" size="small" max-height="260">
            <el-table-column prop="name" label="姓名" width="90" />
            <el-table-column prop="fieldName" label="字段" width="120" />
            <el-table-column prop="sourceValue" label="新值" width="90" />
            <el-table-column label="目标批次">
              <template #default="{ row }">
                <el-select v-model="batchChoice[manualKey(row)]" size="small" style="width: 100%">
                  <el-option
                    v-for="opt in (row as SocialBaseManualChange).batchOptions"
                    :key="opt.batchCode"
                    :label="`${opt.batchCode}（现 ${opt.currentValue}）`"
                    :value="opt.batchCode"
                  />
                </el-select>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div v-if="missingPeople.length" class="preview-section">
          <strong class="warning-line">在职工资里没有、不会写回的人（{{ missingPeople.length }}）</strong>
          <div class="missing-list">
            <span v-for="person in missingPeople" :key="person.idCard">{{ person.name }}（{{ person.idCard }}）</span>
          </div>
        </div>
        <div class="preview-section">
          <el-checkbox v-model="writeDatabase">把新的五险一金写回在职工资（按批次）</el-checkbox>
          <small v-if="preview.canWriteSalaryWorkbook">同时回写工资表花名册。</small>
          <small v-else>本次没有工资表花名册，只写回在职工资并生成导入表和变动明细。</small>
        </div>
        <small v-for="warning in preview.warnings" :key="warning" class="warning-line">{{ warning }}</small>
        <div class="wizard-footer">
          <el-button @click="step = 0">上一步</el-button>
          <el-button type="primary" :loading="applyLoading" @click="confirmApply">生成文件</el-button>
        </div>
      </div>

      <!-- 第 3 步：完成 -->
      <div v-else-if="step === 2 && applyResult" class="wizard-body">
        <div class="preview-summary">
          五险一金变动 {{ applyResult.changedPeopleCount }} 人，基数合计 {{ applyResult.baseTotal }}
          <template v-if="applyResult.housingAmountTotal">，公积金月缴存额合计 {{ applyResult.housingAmountTotal }}</template>
          <template v-if="applyResult.salaryApplied">；工资表已回写 {{ applyResult.salaryApplied }} 人</template>
          <template v-if="applyResult.integratedApplied">；在职工资已回写 {{ applyResult.integratedApplied }} 项</template>
        </div>
        <div class="output-list">
          <button v-for="file in outputFiles" :key="file.path" @click="openPath(file.path)">{{ file.label }}：{{ file.path }}</button>
        </div>
        <small v-for="warning in applyResult.warnings" :key="warning" class="warning-line">{{ warning }}</small>
        <div class="wizard-footer">
          <el-button @click="openOutputFolder(outputFiles[0]?.path)">打开输出目录</el-button>
          <el-button type="primary" @click="restart">重新开始</el-button>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.annual-page {
  padding: 20px;
  color: #1f2937;
}

.annual-panel {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #fff;
  padding: 16px;
}

.annual-panel h2 {
  margin: 0;
  font-size: 16px;
}

.panel-title-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.annual-wide {
  margin-top: 16px;
}

.file-row {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr) auto;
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

.file-row .missing-file {
  color: #b45309;
}

.row-actions {
  display: flex;
  gap: 10px;
  align-items: center;
}

.annual-collapse {
  margin-top: 12px;
}

.income-fields {
  display: grid;
  gap: 10px;
}

.income-fields :deep(.el-checkbox-group) {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 6px 12px;
}

.tax-map {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-top: 8px;
  color: #64748b;
  font-size: 13px;
}

.output-list {
  display: grid;
  gap: 8px;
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

.warning-line {
  color: #b45309;
}

.source-hint {
  color: #94a3b8;
  font-size: 12px;
}

.wizard-steps {
  margin-bottom: 12px;
}

.wizard-body {
  display: grid;
  gap: 10px;
}

.wizard-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 6px;
}

.preview-body {
  gap: 14px;
}

.preview-summary {
  background: #f1f5f9;
  border-radius: 6px;
  padding: 10px 12px;
  color: #334155;
  font-size: 13px;
  line-height: 1.6;
}

.preview-section {
  display: grid;
  gap: 6px;
}

.preview-section small {
  color: #64748b;
}

.missing-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  max-height: 160px;
  overflow: auto;
  padding: 8px 10px;
  border: 1px solid #fde68a;
  border-radius: 6px;
  background: #fffbeb;
  font-size: 12px;
  color: #92400e;
}
</style>
