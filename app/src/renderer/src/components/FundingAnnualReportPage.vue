<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Document, FolderOpened, Link, Refresh, VideoPlay } from '@element-plus/icons-vue'
import {
  FUNDING_BXLX_OPTIONS,
  FUNDING_REQUIRED_TYPES,
  createDefaultFundingEduInput,
  type FundingEduInput,
  type FundingGenerateLog,
  type FundingHistoryRow,
  type FundingReportSheet,
  type FundingSourceClassifyResult,
  type FundingSourceType
} from '@shared/fundingReport'

const EDU_INPUT_STORAGE_KEY = 'funding.eduInput'

const emit = defineEmits<{
  (e: 'open-funding-portal'): void
}>()

const props = defineProps<{
  exportFundingReportsFromPortal?: () => Promise<FundingSourceClassifyResult | null>
}>()

type FundingWebviewDownloadPayload = {
  ok: boolean
  state: string
  originalName: string
  savedPath: string
  url: string
  kind?: string
}

const classify = ref<FundingSourceClassifyResult | null>(null)
const picking = ref(false)
const generating = ref(false)
const portalExporting = ref(false)

const inputVisible = ref(false)
const eduInput = reactive<FundingEduInput>(createDefaultFundingEduInput())

const sideTab = ref<'sources' | 'history'>('sources')

const history = ref<FundingHistoryRow[]>([])
const years = ref<number[]>([])
const filterYear = ref<number | undefined>(undefined)
const activeHistoryId = ref<number | null>(null)

const previewTitle = ref('')
const previewSheets = ref<FundingReportSheet[]>([])
const logs = ref<FundingGenerateLog[]>([])
let stopEducationDownloadListener: (() => void) | null = null

// 人员/学生数字段（用于渲染输入表单，键名与 FundingEduInput 对齐；仅数值字段，排除 bxlx）。
type FundingNumberKey = Exclude<keyof FundingEduInput, 'bxlx'>
const numberFields: Array<{ key: FundingNumberKey; label: string }> = [
  { key: '教职工数', label: '年末在职教职工数' },
  { key: '专任教师', label: '年末专任教师数' },
  { key: '幼儿园学生数', label: '幼儿园学生数' },
  { key: '小学学生数', label: '小学学生数' },
  { key: '初中学生数', label: '初中学生数' },
  { key: '高中学生数', label: '高中学生数' },
  { key: '小学随班就读', label: '小学随班就读' },
  { key: '初中随班就读', label: '初中随班就读' },
  { key: '高中随班就读', label: '高中随班就读' },
  { key: '小学住宿生', label: '小学住宿生' },
  { key: '初中住宿生', label: '初中住宿生' },
  { key: '高中住宿生', label: '高中住宿生' }
]

const sourceStatus = computed(() =>
  FUNDING_REQUIRED_TYPES.map((type) => ({
    type,
    found: Boolean(classify.value?.files[type]),
    fileName: classify.value?.fileNames[type] ?? ''
  }))
)

const ready = computed(() => Boolean(classify.value?.ready))

onMounted(async () => {
  loadEduInput()
  // 成功/失败提示由一体化页签统一弹出（用户点下载时正停在那边），这里只负责把新文件扫进源表列表。
  stopEducationDownloadListener = window.salaryApi.onWebviewDownloadDone((payload: FundingWebviewDownloadPayload) => {
    if (payload.kind !== 'funding-previous-report') return
    if (payload.ok) {
      sideTab.value = 'sources'
      void loadFromPortal()
    }
  })
  await Promise.all([loadFromPortal(), refreshHistory()])
})

onBeforeUnmount(() => {
  if (stopEducationDownloadListener) stopEducationDownloadListener()
  stopEducationDownloadListener = null
})

// 扫描一体化导出目录里已有的经费年报源表并分类。
async function loadFromPortal(): Promise<void> {
  try {
    const result = await window.salaryApi.scanFundingSourceDir()
    if (result.present.length > 0) classify.value = result
  } catch {
    // 源目录为空或读取失败时静默，用户可改用「选择源文件」
  }
}

async function exportAndLoadFromPortal(): Promise<void> {
  if (portalExporting.value) return
  if (!props.exportFundingReportsFromPortal) {
    await loadFromPortal()
    return
  }
  portalExporting.value = true
  try {
    const result = await props.exportFundingReportsFromPortal()
    if (result) {
      classify.value = result
      sideTab.value = 'sources'
      return
    }
    await loadFromPortal()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '从一体化载入失败')
  } finally {
    portalExporting.value = false
  }
}

function loadEduInput(): void {
  try {
    const raw = localStorage.getItem(EDU_INPUT_STORAGE_KEY)
    if (!raw) return
    Object.assign(eduInput, { ...createDefaultFundingEduInput(), ...JSON.parse(raw) })
  } catch {
    // 忽略损坏的本地缓存
  }
}

function persistEduInput(): void {
  try {
    localStorage.setItem(EDU_INPUT_STORAGE_KEY, JSON.stringify(eduInput))
  } catch {
    // 忽略写入失败
  }
}

async function pickSources(): Promise<void> {
  if (picking.value) return
  picking.value = true
  try {
    const result = await window.salaryApi.pickFundingSources()
    // 用户取消（未选任何文件）时不覆盖已有选择
    if (result.present.length === 0 && !result.unitName) return
    classify.value = result
    if (result.missing.length > 0) {
      ElMessage.warning(`已识别 ${result.present.length} 个源文件，仍缺少：${result.missing.join('、')}`)
    } else {
      ElMessage.success(`源文件齐全：${result.unitName ?? '本单位'}`)
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '选择源文件失败')
  } finally {
    picking.value = false
  }
}

function openFundingEducationPortal(): void {
  emit('open-funding-portal')
}

function openInputDialog(): void {
  if (!ready.value) {
    ElMessage.warning('请先选择齐全的 5 张源文件')
    return
  }
  inputVisible.value = true
}

async function confirmGenerate(): Promise<void> {
  if (!classify.value?.ready) return
  persistEduInput()
  generating.value = true
  try {
    const filePaths = classify.value.files as Partial<Record<FundingSourceType, string>>
    const { result, logs: genLogs } = await window.salaryApi.generateFundingReport(
      filePaths,
      JSON.parse(JSON.stringify(eduInput))
    )
    logs.value = genLogs
    if (result.ok && result.preview) {
      previewTitle.value = `${result.preview.unitName}（${result.preview.year}）`
      previewSheets.value = result.preview.sheets
      activeHistoryId.value = null
      inputVisible.value = false
      ElMessage.success('生成完成')
      await refreshHistory()
    } else {
      ElMessage.error(result.message || '生成失败，请查看日志')
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '生成经费年报失败')
  } finally {
    generating.value = false
  }
}

async function refreshHistory(): Promise<void> {
  try {
    ;[history.value, years.value] = await Promise.all([
      window.salaryApi.listFundingReports(filterYear.value),
      window.salaryApi.listFundingReportYears()
    ])
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取历史记录失败')
  }
}

async function openHistory(row: FundingHistoryRow): Promise<void> {
  activeHistoryId.value = row.id
  try {
    const detail = await window.salaryApi.getFundingReportDetail(row.id)
    if (!detail) {
      ElMessage.warning('未找到该记录的明细数据')
      return
    }
    previewTitle.value = `${detail.row.unitName}（${detail.row.year}）`
    previewSheets.value = detail.sheets
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取报表明细失败')
  }
}

async function openHistoryFile(row: FundingHistoryRow): Promise<void> {
  const message = await window.salaryApi.openFundingReportFile(row.id)
  if (message) ElMessage.warning(message)
}

// 项目规则：不弹确认对话框（已全程授权）。删除直接执行，用 toast 反馈。
async function removeHistory(row: FundingHistoryRow): Promise<void> {
  await window.salaryApi.deleteFundingReport(row.id)
  if (activeHistoryId.value === row.id) {
    previewSheets.value = []
    previewTitle.value = ''
    activeHistoryId.value = null
  }
  await refreshHistory()
  ElMessage.success(`已删除「${row.unitName}（${row.year}）」`)
}

function formatValue(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

const logClass = (type: FundingGenerateLog['type']): string => `log-${type}`
</script>

<template>
  <div class="funding-page">
    <aside class="funding-sidebar">
      <div class="funding-side-tabs">
        <button :class="{ active: sideTab === 'sources' }" @click="sideTab = 'sources'">源文件</button>
        <button :class="{ active: sideTab === 'history' }" @click="sideTab = 'history'">历史记录</button>
      </div>

      <div v-if="sideTab === 'sources'" class="funding-side-body">
        <div class="funding-unit">
          <span class="label">单位</span>
          <strong>{{ classify?.unitName || '尚未选择源文件' }}</strong>
        </div>
        <div class="funding-source-list">
          <div
            v-for="item in sourceStatus"
            :key="item.type"
            class="funding-source-item"
            :class="{ found: item.found }"
          >
            <span class="dot" :class="item.found ? 'ok' : 'miss'" />
            <div class="src-meta">
              <strong>{{ item.type }}</strong>
              <span v-if="item.found" class="src-file">{{ item.fileName }}</span>
              <span v-else class="src-missing">未选择</span>
            </div>
          </div>
        </div>
        <p class="funding-tip">
          源文件可分次选择（当年财务表 + 上年经费年报）。齐全后点「生成」填报人员/学生数。
        </p>
      </div>

      <div v-else class="funding-side-body">
        <div class="funding-history-filter">
          <el-select v-model="filterYear" placeholder="全部年份" clearable size="small" @change="refreshHistory">
            <el-option v-for="y in years" :key="y" :label="`${y} 年`" :value="y" />
          </el-select>
        </div>
        <div class="funding-history-list">
          <el-empty v-if="history.length === 0" description="暂无历史记录" />
          <div
            v-for="row in history"
            :key="row.id"
            class="funding-history-item"
            :class="{ active: activeHistoryId === row.id }"
            @click="openHistory(row)"
          >
            <div class="hist-main">
              <strong>{{ row.unitName }}</strong>
              <span class="hist-year">{{ row.year }} 年</span>
            </div>
            <div class="hist-sub">
              <span>{{ row.generatedAt }}</span>
              <span v-if="row.schoolType" class="hist-type">{{ row.schoolType }}</span>
            </div>
            <div class="hist-actions">
              <el-button link size="small" @click.stop="openHistoryFile(row)">打开文件</el-button>
              <el-button link size="small" type="danger" @click.stop="removeHistory(row)">删除</el-button>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <main class="funding-main">
      <div class="funding-toolbar">
        <div class="funding-toolbar-title">
          <h2>经费年报</h2>
          <p>公办学校：选择 5 张源表 → 填报人员/学生数 → 生成 6 张标准表，输出到固定业务目录并留存历史。</p>
        </div>
        <div class="funding-toolbar-actions">
          <el-button :icon="Refresh" :loading="portalExporting" @click="exportAndLoadFromPortal">从一体化载入</el-button>
          <el-button :icon="Link" @click="openFundingEducationPortal">经费年报</el-button>
          <el-button :icon="FolderOpened" :loading="picking" @click="pickSources">选择源文件</el-button>
          <el-button type="primary" :icon="VideoPlay" :disabled="!ready" @click="openInputDialog">生成</el-button>
        </div>
      </div>

      <div class="funding-content">
        <section class="funding-preview">
          <div class="preview-head">
            <el-icon><Document /></el-icon>
            <span>{{ previewTitle || '报表预览' }}</span>
          </div>
          <el-empty v-if="previewSheets.length === 0" description="生成或选择历史记录后在此预览 6 张表" />
          <div v-else class="preview-sheets">
            <div v-for="sheet in previewSheets" :key="sheet.name" class="preview-sheet">
              <h3>{{ sheet.name }}</h3>
              <el-table :data="sheet.rows" size="small" border stripe :max-height="320">
                <el-table-column prop="label" label="项目" min-width="180" />
                <el-table-column prop="addr" label="单元格" width="90" />
                <el-table-column label="数值" width="140" align="right">
                  <template #default="{ row }">{{ formatValue(row.value) }}</template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </section>

        <section class="funding-log">
          <div class="log-head">生成日志</div>
          <div class="log-body">
            <p v-if="logs.length === 0" class="log-empty">暂无日志</p>
            <p v-for="(entry, index) in logs" :key="index" :class="logClass(entry.type)">{{ entry.message }}</p>
          </div>
        </section>
      </div>
    </main>

    <!-- 生成时手工填报人员/学生数（用户要求弹对话框输入，非系统设置） -->
    <el-dialog v-model="inputVisible" title="填报人员/学生数" width="640px" :close-on-click-modal="false">
      <el-form label-width="130px" class="funding-form">
        <el-form-item label="办学类型">
          <el-select v-model="eduInput.bxlx" style="width: 220px">
            <el-option
              v-for="opt in FUNDING_BXLX_OPTIONS"
              :key="opt.code"
              :label="`${opt.code} ${opt.label}`"
              :value="opt.code"
            />
          </el-select>
        </el-form-item>
        <div class="funding-form-grid">
          <el-form-item v-for="f in numberFields" :key="f.key" :label="f.label">
            <el-input-number v-model="eduInput[f.key]" :min="0" :step="1" controls-position="right" />
          </el-form-item>
          <el-form-item label="取暖费单价(元/生)">
            <el-input-number v-model="eduInput.heatingFeePerStudent" :min="0" :step="1" controls-position="right" />
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="inputVisible = false">取消</el-button>
        <el-button type="primary" :loading="generating" @click="confirmGenerate">确认生成</el-button>
      </template>
    </el-dialog>

  </div>
</template>

<style scoped>
.funding-page {
  display: flex;
  height: 100%;
  min-height: 0;
  background: #f5f7fb;
}

.funding-sidebar {
  width: 300px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-right: 1px solid #e6e8eb;
}

.funding-side-tabs {
  display: flex;
  border-bottom: 1px solid #e6e8eb;
}

.funding-side-tabs button {
  flex: 1;
  padding: 12px 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  color: #606266;
}

.funding-side-tabs button.active {
  color: #409eff;
  box-shadow: inset 0 -2px 0 #409eff;
  font-weight: 600;
}

.funding-side-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 12px;
  gap: 10px;
}

.funding-unit {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  background: #f4f6fa;
  border-radius: 6px;
  font-size: 13px;
}

.funding-unit .label {
  color: #909399;
  font-size: 12px;
}

.funding-source-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.funding-source-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid #ebeef5;
  border-radius: 6px;
}

.funding-source-item.found {
  border-color: #d3e9c8;
  background: #f6fbf2;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-top: 6px;
  flex-shrink: 0;
}

.dot.ok {
  background: #67c23a;
}

.dot.miss {
  background: #dcdfe6;
}

.src-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.src-meta strong {
  font-size: 13px;
  color: #303133;
}

.src-file {
  font-size: 11px;
  color: #67c23a;
  word-break: break-all;
}

.src-missing {
  font-size: 11px;
  color: #c0c4cc;
}

.funding-tip {
  font-size: 12px;
  color: #909399;
  margin: 4px 0 0;
  line-height: 1.5;
}

.funding-history-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.funding-history-item {
  padding: 8px 10px;
  border: 1px solid #ebeef5;
  border-radius: 6px;
  cursor: pointer;
}

.funding-history-item.active {
  border-color: #409eff;
  background: #ecf5ff;
}

.hist-main {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.hist-main strong {
  font-size: 13px;
}

.hist-year {
  font-size: 12px;
  color: #909399;
}

.hist-sub {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #a0a4ab;
  margin-top: 2px;
}

.hist-actions {
  margin-top: 4px;
  display: flex;
  gap: 8px;
}

.funding-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 16px;
  gap: 12px;
}

.funding-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}

.funding-toolbar-title h2 {
  margin: 0;
  font-size: 18px;
}

.funding-toolbar-title p {
  margin: 4px 0 0;
  font-size: 12px;
  color: #909399;
}

.funding-toolbar-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.funding-content {
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
}

.funding-preview {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: #fff;
  border: 1px solid #e6e8eb;
  border-radius: 8px;
  padding: 12px;
}

.preview-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  margin-bottom: 10px;
}

.preview-sheets {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.preview-sheet h3 {
  margin: 0 0 6px;
  font-size: 14px;
  color: #303133;
}

.funding-log {
  width: 320px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #1e1e1e;
  border-radius: 8px;
  overflow: hidden;
}

.log-head {
  padding: 8px 12px;
  color: #ddd;
  font-size: 13px;
  background: #2a2a2a;
}

.log-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 12px;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.6;
}

.log-empty {
  color: #888;
}

.log-body p {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
}

.log-log {
  color: #d4d4d4;
}

.log-success {
  color: #6ac46a;
}

.log-warn {
  color: #e6c07b;
}

.log-error {
  color: #f16a6a;
}

.funding-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}

</style>
