<template>
  <div
    class="settings-page"
    :class="{ 'embedded-settings-page': props.hideUnitCard || props.hideBackupCard }"
  >
    <el-card v-if="!props.hideUnitCard" shadow="never" style="margin-bottom: 16px">
      <template #header>
        <div class="card-header">
          <span>授权管理</span>
          <el-tag size="small" :type="licenseStore.valid ? 'success' : 'danger'">
            {{ licenseStatusText }}
          </el-tag>
        </div>
      </template>

      <el-alert
        v-if="!licenseStore.valid"
        :title="licenseInvalidHint"
        type="warning"
        :closable="false"
        show-icon
        class="mb12"
      />

      <el-descriptions :column="2" border class="mb16">
        <el-descriptions-item label="产品">{{ licenseStore.productName || '工资报账系统' }}</el-descriptions-item>
        <el-descriptions-item label="产品标识">payroll</el-descriptions-item>
        <el-descriptions-item label="授权来源">{{ licenseSourceLabel }}</el-descriptions-item>
        <el-descriptions-item label="授权单位">{{ licenseStore.customerName || '-' }}</el-descriptions-item>
        <el-descriptions-item label="到期日期">{{ formatDate(licenseStore.expiresAt) }}</el-descriptions-item>
        <el-descriptions-item label="电脑席位">{{ licenseSeatText }}</el-descriptions-item>
        <el-descriptions-item label="当前机器码" :span="2">
          <span class="mono-value">{{ licenseDeviceId || licenseStore.deviceId || '-' }}</span>
        </el-descriptions-item>
      </el-descriptions>

      <el-form :model="licenseForm" label-width="110px" style="max-width: 760px">
        <el-form-item label="授权码">
          <el-input v-model="licenseForm.licenseKey" placeholder="请输入授权中心发放的授权码" clearable />
        </el-form-item>
        <el-form-item label="授权服务器">
          <el-input v-model="licenseForm.serverUrl" placeholder="https://jyj.yunbg.vip/api/license" clearable>
            <template #append>
              <el-button :loading="savingLicenseServer" @click="saveLicenseServerUrl">保存</el-button>
            </template>
          </el-input>
        </el-form-item>
        <el-form-item>
          <div class="license-actions">
            <el-button type="primary" :loading="checkingLicense" @click="checkLicense">刷新授权状态</el-button>
            <el-button :loading="savingLicenseKey" @click="saveLicenseKeyOnly">保存授权码</el-button>
            <el-button :loading="exportingLicenseRequest" @click="exportLicenseRequest">导出机器码</el-button>
            <el-button :loading="importingOfflineLicense" @click="importOfflineLicense">导入离线授权</el-button>
            <el-button v-if="licenseStore.valid && redirectPath" type="success" @click="goRedirect">进入业务功能</el-button>
          </div>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card v-if="!props.hideUnitCard" shadow="never" style="margin-bottom: 16px">
      <template #header>
        <div class="card-header">
          <span>单位信息</span>
        </div>
      </template>
      <el-form :model="unitForm" label-width="100px" style="max-width: 760px">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="单位名称">
              <el-input v-model="unitForm.unit_name" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="单位代码">
              <el-input v-model="unitForm.unit_code" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="单位简称">
              <el-input v-model="unitForm.unit_short" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="发票导入目录">
              <el-input v-model="unitForm.watch_dir" disabled />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="经办人">
              <el-input v-model="unitForm.operator" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="审核人">
              <el-input v-model="unitForm.reviewer" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item>
          <el-button type="primary" :loading="savingUnit" @click="saveUnitInfo">保存单位信息</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card v-if="!props.hideBackupCard" shadow="never">
      <template #header>
        <div class="card-header">
          <span>数据备份</span>
          <el-tag size="small" type="info">全部</el-tag>
        </div>
      </template>

      <div class="backup-panel">
        <div class="backup-copy">
          <div class="backup-title">全部备份</div>
          <div class="backup-desc">
            生成一份可恢复的压缩包，包含数据库、发票归档、报账导出、推送日志、一体化采集和当前监控文件夹。
            恢复时会校验单位代码/名称，不同单位禁止恢复，并会先自动保存当前数据的保险备份。
          </div>
          <div v-if="lastBackup" class="backup-meta">
            最近备份：{{ lastBackup.fileName }}，{{ formatSize(lastBackup.sizeBytes) }}，{{ lastBackup.fileCount }} 个文件
          </div>
          <div v-if="lastRestore" class="backup-meta">
            最近恢复：{{ formatUnitIdentity(lastRestore.backupUnit) }}，{{ lastRestore.restoredFileCount }} 个文件；恢复前保险备份：{{ lastRestore.safetyBackupPath }}
          </div>
          <div v-if="lastBackup?.warnings?.length" class="backup-warning">
            有 {{ lastBackup.warnings.length }} 个文件未能加入备份，备份包内 manifest.json 已记录详情。
          </div>
        </div>
        <div class="backup-actions">
          <el-button type="primary" :loading="creatingBackup" @click="createGlobalBackup">创建全部备份</el-button>
          <el-button type="warning" :loading="restoringBackup" @click="restoreGlobalBackup">恢复全部备份</el-button>
          <el-button @click="openBackupDir">打开备份目录</el-button>
        </div>
      </div>

      <el-divider />

      <div class="database-backup-row">
        <div class="database-backup-copy">
          <div class="backup-title">自动备份数据库</div>
          <div class="backup-desc">开启后每天启动软件时自动备份一次数据库，保留最近 30 份。</div>
          <div v-if="lastDatabaseBackup" class="backup-meta">
            最近数据库备份：{{ lastDatabaseBackup.fileName }}，{{ formatSize(lastDatabaseBackup.sizeBytes) }}
          </div>
        </div>
        <div class="backup-actions">
          <el-switch
            v-model="autoDbBackupEnabled"
            :loading="savingAutoDbBackup"
            inline-prompt
            active-text="开"
            inactive-text="关"
            @change="saveAutoDatabaseBackupEnabled"
          />
          <el-button :loading="creatingDatabaseBackup" @click="createDatabaseBackup">立即备份数据库</el-button>
        </div>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useLicenseStore } from '@/stores/license'

const props = defineProps<{
  hideUnitCard?: boolean
  hideBackupCard?: boolean
}>()

const route = useRoute()
const router = useRouter()
const licenseStore = useLicenseStore()

const redirectPath = computed(() => typeof route.query.redirect === 'string' ? route.query.redirect : '')

const licenseForm = reactive({
  licenseKey: '',
  serverUrl: '',
})
const licenseDeviceId = ref('')
const savingLicenseKey = ref(false)
const checkingLicense = ref(false)
const savingLicenseServer = ref(false)
const exportingLicenseRequest = ref(false)
const importingOfflineLicense = ref(false)
const creatingBackup = ref(false)
const creatingDatabaseBackup = ref(false)
const restoringBackup = ref(false)
const savingAutoDbBackup = ref(false)
const autoDbBackupEnabled = ref(true)
const lastBackup = ref<{
  filePath: string
  backupDir: string
  fileName: string
  fileCount: number
  sizeBytes: number
  warnings: string[]
} | null>(null)
const lastDatabaseBackup = ref<{
  filePath: string
  backupDir: string
  fileName: string
  sizeBytes: number
  auto: boolean
} | null>(null)
const lastRestore = ref<{
  filePath: string
  safetyBackupPath: string
  restoredFileCount: number
  currentUnit: { unitName: string; unitCode: string; unitShort: string }
  backupUnit: { unitName: string; unitCode: string; unitShort: string }
  backupCreatedAt?: string
} | null>(null)

const licenseSourceLabel = computed(() => {
  if (licenseStore.source === 'offline') return '离线授权文件'
  if (licenseStore.source === 'online') return '在线授权'
  if (licenseStore.cached) return '短期离线缓存'
  return '-'
})

const licenseStatusText = computed(() => {
  if (licenseStore.checking || checkingLicense.value) return '检查中...'
  if (licenseStore.valid) return '已授权'
  if (licenseStore.reason === 'network_error') return '网络不可用'
  if (licenseStore.reason === 'expired') return '已过期'
  if (licenseStore.reason === 'seat_limit') return '席位已满'
  if (licenseStore.reason === 'device_disabled') return '当前电脑已停用'
  if (licenseStore.reason === 'disabled') return '授权已停用'
  if (licenseStore.reason === 'product_disabled') return '产品授权服务已停用'
  if (licenseStore.reason === 'offline_key_missing') return '缺少离线公钥'
  if (licenseStore.reason === 'offline_invalid') return '离线授权无效'
  if (licenseStore.reason === 'device_mismatch') return '机器码不匹配'
  if (licenseStore.reason === 'license_mismatch') return '离线授权异常'
  if (licenseStore.reason === 'clock_rollback') return '本机时间异常'
  if (licenseStore.reason === 'not_found') return '授权码无效'
  return '未授权'
})

const licenseInvalidHint = computed(() => {
  if (licenseStore.message) return licenseStore.message
  if (licenseStore.reason === 'seat_limit') return '该授权已达到电脑数量上限，请联系管理员在授权中心停用旧电脑或增加席位。'
  if (licenseStore.reason === 'device_disabled') return '当前电脑授权已被停用，请联系管理员。'
  if (licenseStore.reason === 'disabled') return '该授权已停用，请联系管理员。'
  if (licenseStore.reason === 'expired') return '授权已到期，请联系管理员续费。'
  if (licenseStore.reason === 'offline_key_missing') return '客户端缺少离线授权公钥，请先完成一次在线授权，或把授权中心公钥 license_public_key.pem 放到软件目录。'
  if (licenseStore.reason === 'offline_invalid') return '离线授权文件格式或签名无效，请重新从授权中心导出。'
  if (licenseStore.reason === 'device_mismatch') return '该离线授权文件绑定的是其它电脑，请导出本机机器码后重新生成授权文件。'
  if (licenseStore.reason === 'license_mismatch') return '离线授权文件异常，请从授权中心重新生成后导入。'
  if (licenseStore.reason === 'clock_rollback') return '检测到本机时间异常，请校准系统时间并联网校验后继续使用。'
  if (licenseStore.reason === 'network_error') return '无法连接授权中心，且本地没有可用的离线授权或短期缓存。'
  if (licenseStore.reason === 'not_found') return '未找到有效授权，请输入授权中心发放的授权码。'
  return '保存单位信息后会自动向授权中心开通一年试用授权，也可在此手动校验正式授权或导入离线授权。'
})

const licenseSeatText = computed(() => {
  if (!licenseStore.seats) return '-'
  return `${licenseStore.usedSeats || 0} / ${licenseStore.seats}`
})

const unitForm = reactive({
  unit_name: '',
  unit_code: '',
  unit_short: '',
  watch_dir: '',
  operator: '',
  reviewer: '',
})
const savingUnit = ref(false)

async function loadUnitInfo() {
  const res = await window.api.settings.getBatch(['unit_name', 'unit_code', 'unit_short', 'operator', 'reviewer'])
  if (res.success && res.data) {
    Object.assign(unitForm, res.data)
  }
  const watchRes = await window.api.invoice.getWatchDir()
  if (watchRes.success && watchRes.data) unitForm.watch_dir = watchRes.data
}

async function loadBackupSettings() {
  const res = await window.api.settings.get('auto_db_backup_enabled')
  if (res.success) autoDbBackupEnabled.value = res.data !== '0'
}

async function saveUnitInfo() {
  savingUnit.value = true
  try {
    for (const [key, value] of Object.entries(unitForm)) {
      if (key === 'watch_dir') continue
      await window.api.settings.set(key, value)
    }
    const trialClaimed = await claimTrialAfterUnitSave()
    ElMessage.success(trialClaimed ? '单位信息已保存，试用授权已自动开通' : '单位信息已保存')
  } catch (e: any) {
    ElMessage.error('保存失败：' + e.message)
  } finally {
    savingUnit.value = false
  }
}

async function claimTrialAfterUnitSave() {
  const unitName = String(unitForm.unit_name || '').trim()
  if (!unitName) return false

  const valid = await licenseStore.claimTrial(unitName, String(unitForm.unit_code || '').trim())
  if (licenseStore.licenseKey) licenseForm.licenseKey = licenseStore.licenseKey
  const deviceRes = await window.api.license.deviceInfo(licenseForm.licenseKey)
  if (deviceRes.success) licenseDeviceId.value = deviceRes.data?.device_id || ''
  return valid
}

function formatDate(value?: string) {
  return value || '-'
}

function formatSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function formatUnitIdentity(unit: { unitName?: string; unitCode?: string }) {
  const name = unit.unitName || '未记录单位名称'
  const code = unit.unitCode ? `，代码 ${unit.unitCode}` : ''
  return `${name}${code}`
}

async function loadLicenseInfo() {
  const [keyRes, serverRes, deviceRes] = await Promise.all([
    window.api.license.getKey(),
    window.api.license.getServerUrl(),
    window.api.license.deviceInfo(),
  ])
  if (keyRes.success) licenseForm.licenseKey = keyRes.data || ''
  if (serverRes.success) licenseForm.serverUrl = serverRes.data || ''
  if (deviceRes.success) licenseDeviceId.value = deviceRes.data?.device_id || ''
  await licenseStore.loadCachedStatus()
}

async function saveLicenseServerUrl() {
  savingLicenseServer.value = true
  try {
    const res = await window.api.license.setServerUrl(licenseForm.serverUrl)
    if (!res.success) {
      ElMessage.error('保存授权服务器失败：' + res.error)
      return
    }
    licenseForm.serverUrl = res.data || licenseForm.serverUrl
    ElMessage.success('授权服务器已保存')
  } finally {
    savingLicenseServer.value = false
  }
}

async function saveLicenseKeyOnly() {
  const licenseKey = licenseForm.licenseKey.trim()
  if (!licenseKey) {
    ElMessage.warning('请输入授权码')
    return
  }

  savingLicenseKey.value = true
  try {
    const res = await window.api.license.saveKey(licenseKey)
    if (!res.success) {
      ElMessage.error('保存授权码失败：' + res.error)
      return
    }
    ElMessage.success('授权码已保存')
  } finally {
    savingLicenseKey.value = false
  }
}

async function checkLicense() {
  checkingLicense.value = true
  try {
    const inputKey = licenseForm.licenseKey.trim()
    await licenseStore.checkLicense(inputKey || undefined)
    if (licenseStore.licenseKey) licenseForm.licenseKey = licenseStore.licenseKey
    const deviceRes = await window.api.license.deviceInfo(licenseForm.licenseKey)
    if (deviceRes.success) licenseDeviceId.value = deviceRes.data?.device_id || ''
    if (licenseStore.valid) ElMessage.success('授权有效')
    else ElMessage.warning(licenseStatusText.value)
  } finally {
    checkingLicense.value = false
  }
}

async function exportLicenseRequest() {
  exportingLicenseRequest.value = true
  try {
    const res = await window.api.license.exportMachineRequest(licenseForm.licenseKey.trim() || undefined)
    if (!res.success) {
      ElMessage.error('导出机器码失败：' + res.error)
      return
    }
    if (!res.data?.canceled) ElMessage.success('机器码申请文件已导出')
  } finally {
    exportingLicenseRequest.value = false
  }
}

async function importOfflineLicense() {
  importingOfflineLicense.value = true
  try {
    const res = await window.api.license.importOffline()
    if (!res.success) {
      ElMessage.error('导入离线授权失败：' + res.error)
      return
    }
    if (res.data?.canceled) return

    if (res.data?.status) {
      licenseStore.applyStatus(res.data.status)
      if (res.data.status.license_key) licenseForm.licenseKey = res.data.status.license_key
    } else {
      await licenseStore.loadCachedStatus()
    }

    if (licenseStore.valid) ElMessage.success('离线授权导入成功')
    else ElMessage.error(licenseStore.message || licenseStatusText.value || '离线授权导入失败')
  } finally {
    importingOfflineLicense.value = false
  }
}

function goRedirect() {
  router.push(redirectPath.value || '/reimbursement/invoice')
}

async function createGlobalBackup() {
  creatingBackup.value = true
  try {
    const res = await window.api.settings.createGlobalBackup()
    if (!res.success) {
      ElMessage.error('全部备份失败：' + res.error)
      return
    }
    lastBackup.value = res.data || null
    const warningText = res.data?.warnings?.length ? `，${res.data.warnings.length} 个文件未能加入` : ''
    ElMessage.success(`全部备份完成：${res.data?.fileName || ''}${warningText}`)
  } finally {
    creatingBackup.value = false
  }
}

async function restoreGlobalBackup() {
  try {
    await ElMessageBox.confirm(
      '恢复会覆盖当前数据库和业务文件。系统会先自动创建当前数据的全部备份；如果备份包不是同一单位，恢复会被拒绝。确认继续？',
      '恢复全部备份',
      {
        type: 'warning',
        confirmButtonText: '选择备份并恢复',
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }

  restoringBackup.value = true
  try {
    const res = await window.api.settings.restoreGlobalBackup()
    if (!res.success) {
      ElMessage.error('恢复失败：' + res.error)
      return
    }
    const data = res.data
    if (!data || data.canceled) return

    lastRestore.value = data
    ElMessage.success('全部备份已恢复，即将刷新页面')
    window.setTimeout(() => window.location.reload(), 800)
  } finally {
    restoringBackup.value = false
  }
}

async function saveAutoDatabaseBackupEnabled(value: string | number | boolean) {
  savingAutoDbBackup.value = true
  try {
    const enabled = Boolean(value)
    const res = await window.api.settings.set('auto_db_backup_enabled', enabled ? '1' : '0')
    if (!res.success) {
      autoDbBackupEnabled.value = !enabled
      ElMessage.error('保存自动备份设置失败：' + res.error)
      return
    }
    ElMessage.success(enabled ? '已开启自动备份数据库' : '已关闭自动备份数据库')
  } finally {
    savingAutoDbBackup.value = false
  }
}

async function createDatabaseBackup() {
  creatingDatabaseBackup.value = true
  try {
    const res = await window.api.settings.createDatabaseBackup()
    if (!res.success) {
      ElMessage.error('数据库备份失败：' + res.error)
      return
    }
    lastDatabaseBackup.value = res.data || null
    ElMessage.success(`数据库备份完成：${res.data?.fileName || ''}`)
  } finally {
    creatingDatabaseBackup.value = false
  }
}

async function openBackupDir() {
  const res = await window.api.settings.openBackupDir()
  if (!res.success) ElMessage.error('打开备份目录失败：' + res.error)
}

onMounted(async () => {
  if (!props.hideUnitCard) {
    await loadLicenseInfo()
    void loadUnitInfo()
  }
  if (!props.hideBackupCard) void loadBackupSettings()
})
</script>

<style scoped>
.settings-page {
  max-width: 920px;
  width: 100%;
  display: grid;
  gap: 12px;
}
.settings-page.embedded-settings-page {
  max-width: none;
}
.settings-page :deep(.el-card) {
  border-color: var(--border);
  border-radius: var(--radius);
  box-shadow: none;
}
.settings-page :deep(.el-card__header) {
  padding: 11px 14px;
  background: var(--surface-2);
  border-bottom-color: var(--border);
}
.settings-page :deep(.el-card__body) {
  padding: 14px;
}
.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
}
.mb12 {
  margin-bottom: 12px;
}
.mb16 {
  margin-bottom: 16px;
}
.license-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.license-actions .el-button,
.backup-actions .el-button {
  margin-left: 0;
}
.mono-value {
  font-family: var(--mono);
  font-size: 12px;
  word-break: break-all;
}
.hint {
  color: var(--text-3);
  font-size: 12px;
  margin-top: 4px;
}
.inline-hint {
  margin-left: 10px;
  color: var(--text-3);
  font-size: 12px;
}
.notes {
  color: var(--text-2);
  line-height: 1.8;
  font-size: 13px;
}
.notes p {
  margin: 4px 0;
}
.backup-panel {
  display: flex;
  justify-content: space-between;
  gap: 18px;
  align-items: flex-start;
}
.database-backup-row {
  display: flex;
  justify-content: space-between;
  gap: 18px;
  align-items: flex-start;
}
.database-backup-copy {
  min-width: 0;
  flex: 1;
}
.backup-copy {
  min-width: 0;
  flex: 1;
}
.backup-title {
  font-weight: 600;
  color: var(--text);
  margin-bottom: 6px;
}
.backup-desc,
.backup-meta {
  color: var(--text-3);
  font-size: 13px;
  line-height: 1.7;
}
.backup-warning {
  color: var(--warn);
  font-size: 13px;
  margin-top: 4px;
}
.backup-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
</style>
