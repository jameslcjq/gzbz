<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Connection, FolderOpened, Refresh } from '@element-plus/icons-vue'
import type {
  SyncPairingActionResult,
  UnifiedSyncConflict,
  UnifiedSyncRunResult,
  UnifiedSyncStatus
} from '@shared/sync/runtime'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (event: 'update:modelValue', value: boolean): void }>()

const loading = ref(false)
const actionLoading = ref('')
const status = ref<UnifiedSyncStatus | null>(null)
const result = ref<UnifiedSyncRunResult | null>(null)
const conflicts = ref<UnifiedSyncConflict[]>([])
const pairingMessage = ref('')

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
})

const baselineLabel = computed(() => {
  const labels: Record<string, string> = {
    'not-paired': '未配对',
    'ready-to-export': '等待生成首次基线',
    'awaiting-baseline': '等待接收首次基线',
    exported: '首次基线已生成，等待对端接收',
    importing: '正在分块接收首次基线',
    complete: '首次基线已完成'
  }
  return labels[status.value?.baselineStatus || 'not-paired'] || '未知'
})

async function refreshStatus(): Promise<void> {
  loading.value = true
  try {
    const nextStatus = await window.salaryApi.getUnifiedSyncStatus()
    status.value = nextStatus
    conflicts.value = nextStatus.openConflicts
      ? await window.salaryApi.listUnifiedSyncConflicts()
      : []
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '读取同步状态失败')
  } finally {
    loading.value = false
  }
}

async function runPairingAction(
  key: string,
  action: () => Promise<SyncPairingActionResult>
): Promise<void> {
  actionLoading.value = key
  try {
    const response = await action()
    status.value = response.status
    pairingMessage.value = response.message
    if (!response.canceled) ElMessage.success(response.message)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '同步配对失败')
  } finally {
    actionLoading.value = ''
  }
}

async function chooseMedia(): Promise<void> {
  actionLoading.value = 'media'
  try {
    const nextStatus = await window.salaryApi.chooseUnifiedSyncMedia()
    status.value = nextStatus
    if (nextStatus.mediaPath) ElMessage.success(`摆渡目录：${nextStatus.mediaPath}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '选择摆渡目录失败')
  } finally {
    actionLoading.value = ''
  }
}

async function runSync(): Promise<void> {
  if (!status.value?.paired) {
    ElMessage.warning('请先完成两端配对')
    return
  }
  if (!status.value.mediaPath) {
    ElMessage.warning('请先选择摆渡盘目录')
    return
  }
  if (status.value.baselineStatus === 'awaiting-baseline') {
    try {
      await ElMessageBox.confirm(
        '本机将先自动备份数据库，再以创建配对一端的首次基线替换本机同步范围内的业务数据。旧内网数据应已另行核对和备份。是否继续？',
        '接收首次基线',
        {
          type: 'warning',
          confirmButtonText: '已备份，继续同步',
          cancelButtonText: '取消'
        }
      )
    } catch {
      return
    }
  } else if (status.value.baselineStatus === 'ready-to-export') {
    try {
      await ElMessageBox.confirm(
        '将以本机现有完整业务数据库生成首次同步基线。另一端接收后会以本机数据为准。是否继续？',
        '生成首次基线',
        {
          type: 'warning',
          confirmButtonText: '确认生成',
          cancelButtonText: '取消'
        }
      )
    } catch {
      return
    }
  }
  actionLoading.value = 'sync'
  try {
    const nextResult = await window.salaryApi.runUnifiedSync()
    result.value = nextResult
    status.value = nextResult.status
    conflicts.value = nextResult.status.openConflicts
      ? await window.salaryApi.listUnifiedSyncConflicts()
      : []
    const messageType = nextResult.failedPackages || nextResult.conflicts ? 'warning' : 'success'
    ElMessage[messageType](nextResult.message)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '同步数据失败')
    await refreshStatus()
  } finally {
    actionLoading.value = ''
  }
}

async function resolveConflict(
  conflict: UnifiedSyncConflict,
  decision: 'keep-local' | 'take-peer'
): Promise<void> {
  const action = decision === 'keep-local' ? '保留本机数据' : '采用对端数据'
  try {
    await ElMessageBox.confirm(
      `确认对“${conflict.tableName}”中的冲突记录${action}？处理结果将在下次同步时发给对端。`,
      '处理同步冲突',
      { type: 'warning', confirmButtonText: action, cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  actionLoading.value = `conflict-${conflict.id}`
  try {
    status.value = await window.salaryApi.resolveUnifiedSyncConflict(conflict.id, decision)
    conflicts.value = await window.salaryApi.listUnifiedSyncConflicts()
    ElMessage.success(`已${action}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '处理同步冲突失败')
  } finally {
    actionLoading.value = ''
  }
}

function createPairingOffer(): void {
  void runPairingAction('offer', () => window.salaryApi.createUnifiedSyncPairingOffer())
}

function importPairingFile(): void {
  void runPairingAction('import', () => window.salaryApi.importUnifiedSyncPairingFile())
}

function summarizeValues(values: Record<string, unknown>, emptyText: string): string {
  const items = Object.entries(values)
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '')
    .slice(0, 5)
    .map(([key, value]) => `${key}：${String(value)}`)
  return items.length ? items.join('；') : emptyText
}

watch(
  () => props.modelValue,
  (opened) => {
    if (opened) void refreshStatus()
  }
)
</script>

<template>
  <el-dialog v-model="visible" title="同步数据" width="min(1080px, 94vw)" :close-on-click-modal="false">
    <div v-loading="loading" class="sync-dialog">
      <el-alert
        v-if="!status?.paired"
        type="info"
        :closable="false"
        show-icon
        title="首次使用需完成一次离线配对"
        description="在数据完整的一端生成配对文件；另一端导入后会在同目录生成配对回应文件，再将回应文件带回原端导入。"
      />

      <div class="status-grid">
        <div class="status-card">
          <span>配对状态</span>
          <strong>{{ status?.paired ? '已配对' : '未配对' }}</strong>
        </div>
        <div class="status-card">
          <span>首次基线</span>
          <strong>{{ baselineLabel }}</strong>
        </div>
        <div class="status-card">
          <span>待对端确认</span>
          <strong>{{ status?.pendingChanges ?? 0 }} 条</strong>
        </div>
        <div class="status-card" :class="{ warning: (status?.openConflicts ?? 0) > 0 }">
          <span>未处理冲突</span>
          <strong>{{ status?.openConflicts ?? 0 }} 条</strong>
        </div>
      </div>

      <div v-if="!status?.paired" class="pairing-actions">
        <el-button
          type="primary"
          :icon="Connection"
          :loading="actionLoading === 'offer'"
          @click="createPairingOffer"
        >
          1. 在数据完整端生成配对文件
        </el-button>
        <el-button
          :icon="FolderOpened"
          :loading="actionLoading === 'import'"
          @click="importPairingFile"
        >
          2. 导入配对文件或回应文件
        </el-button>
      </div>

      <el-alert
        v-if="pairingMessage"
        class="section-alert"
        type="success"
        :closable="false"
        :title="pairingMessage"
      />

      <template v-if="status?.paired">
        <section class="sync-section">
          <div>
            <strong>摆渡目录</strong>
            <p>{{ status.mediaPath || '尚未选择；两台电脑可使用不同盘符，但应指向同一个摆渡盘文件夹。' }}</p>
          </div>
          <el-button
            :icon="FolderOpened"
            :loading="actionLoading === 'media'"
            @click="chooseMedia"
          >
            选择摆渡盘
          </el-button>
        </section>

        <el-alert
          v-if="result"
          class="section-alert"
          :type="result.failedPackages || result.conflicts ? 'warning' : 'success'"
          :closable="false"
          :title="result.message"
        >
          <template #default>
            <div v-if="result.warnings.length">
              <div v-for="warning in result.warnings" :key="warning">{{ warning }}</div>
            </div>
          </template>
        </el-alert>

        <section v-if="conflicts.length" class="conflict-section">
          <h3>同步冲突</h3>
          <el-table :data="conflicts" border size="small" max-height="300">
            <el-table-column prop="tableName" label="数据表" width="130" />
            <el-table-column prop="createdAt" label="发现时间" width="180" />
            <el-table-column label="本机记录" min-width="230" show-overflow-tooltip>
              <template #default="{ row }">
                {{ summarizeValues(row.localValues, '本机无此记录') }}
              </template>
            </el-table-column>
            <el-table-column label="对端记录" min-width="230" show-overflow-tooltip>
              <template #default="{ row }">
                {{ row.incomingOperation === 'delete'
                  ? '对端已删除此记录'
                  : summarizeValues(row.incomingValues, '对端记录无可显示字段') }}
              </template>
            </el-table-column>
            <el-table-column label="处理" width="190" fixed="right">
              <template #default="{ row }">
                <el-button
                  link
                  type="primary"
                  :loading="actionLoading === `conflict-${row.id}`"
                  @click="resolveConflict(row, 'keep-local')"
                >
                  保留本机
                </el-button>
                <el-button
                  link
                  type="danger"
                  :loading="actionLoading === `conflict-${row.id}`"
                  @click="resolveConflict(row, 'take-peer')"
                >
                  采用对端
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </section>

        <p v-if="status.lastSyncAt" class="last-sync">
          上次同步：{{ status.lastSyncAt }}　{{ status.lastSyncMessage }}
        </p>
      </template>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button
        v-if="status?.paired"
        type="primary"
        :icon="Refresh"
        :disabled="!status.mediaPath"
        :loading="actionLoading === 'sync'"
        @click="runSync"
      >
        同步数据
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sync-dialog { min-height: 260px; }
.status-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 14px 0; }
.status-card { padding: 12px; border: 1px solid var(--el-border-color); border-radius: 8px; background: var(--el-fill-color-lighter); }
.status-card span { display: block; color: var(--el-text-color-secondary); font-size: 12px; }
.status-card strong { display: block; margin-top: 6px; color: var(--el-text-color-primary); font-size: 15px; }
.status-card.warning strong { color: var(--el-color-warning); }
.pairing-actions { display: flex; gap: 10px; margin-top: 14px; }
.section-alert { margin-top: 14px; }
.sync-section { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 14px; border: 1px solid var(--el-border-color); border-radius: 8px; }
.sync-section p { margin: 5px 0 0; color: var(--el-text-color-secondary); font-size: 13px; word-break: break-all; }
.conflict-section { margin-top: 16px; }
.conflict-section h3 { margin: 0 0 8px; font-size: 15px; }
.last-sync { margin: 14px 0 0; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
