<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import AutoVoucherGenerateRulesPage from './AutoVoucherGenerateRulesPage.vue'
import ConsistencyAuditPage from './ConsistencyAuditPage.vue'
import MailAttachmentPage from './MailAttachmentPage.vue'
import {
  internalToolsEnabled,
  setInternalToolsEnabled,
  unlockInternalTools
} from '../internalToolsMode'
import type {
  BudgetProjectCodeResult,
  BudgetProjectCodeTargetUnit
} from '../integration/budgetProjectCodeScript'
import type {
  BackupSummary,
  MonthlyPayrollSettings,
  OperationHistoryBatch,
  RecycleBinBatch,
  UnitSettings,
  UnitSettingsLockState
} from '@shared/types'
import {
  createDefaultVoucherCheckRuleLibrary,
  normalizeVoucherCheckRuleLibrary,
  VOUCHER_CHECK_RULE_LIBRARY_VERSION,
  type VoucherBalanceAmountField,
  type VoucherBalanceEquationTarget,
  type VoucherCheckRequiredSubject,
  type VoucherCheckRule,
  type VoucherCheckRuleLibrary
} from '@shared/voucherCheckRules'
import type { AutoVoucherGenerateRuleLibrary } from '@shared/autoVoucherGenerateRules'
import {
  normalizeUnifiedRuleLibrary,
  UNIFIED_RULE_LIBRARY_VERSION,
  type UnifiedRuleLibrary
} from '@shared/ruleLibrary'
import {
  EXTERNAL_SITE_DEFS,
  defaultExternalSiteUrls,
  type ExternalSiteKey,
  type ExternalSiteUrls
} from '@shared/externalSites'

type AutoVoucherRulesEditor = {
  applyRuleLibrary: (library: AutoVoucherGenerateRuleLibrary) => void
  getRuleLibrary: () => AutoVoucherGenerateRuleLibrary
  loadRuleLibrary: () => Promise<void>
}

const showInternalTools = internalToolsEnabled
const AutomationDiagnosticsPage = defineAsyncComponent(() => import('./AutomationDiagnosticsPage.vue'))

const props = defineProps<{
  modelValue: boolean
  databasePath: string
  initialTab?: string
  resolveBudgetProjectCodes?: (unit?: BudgetProjectCodeTargetUnit) => Promise<BudgetProjectCodeResult>
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'changed'): void
  (event: 'openWorksheet', worksheetName: string): void
}>()

const fullBackups = ref<BackupSummary[]>([])
const fullBackupsLoading = ref(false)
const creatingFullBackup = ref(false)
const restoringFullBackup = ref(false)
const wiping = ref(false)
const operationHistoryBatches = ref<OperationHistoryBatch[]>([])
const operationHistoryLoading = ref(false)
const operationHistoryUndoingId = ref<number | null>(null)
const recycleBatches = ref<RecycleBinBatch[]>([])
const recycleLoading = ref(false)
const recycleRestoringId = ref<number | null>(null)
const recycleRevertingId = ref<number | null>(null)
const retireBatchKind = 'worksheet.retire-active-employee'
const activeTab = ref('unit')
// 「备份与恢复」页内的子切换：备份、操作历史、回收站三块共用一个页签，
// 各自都带一张大表，堆在一起要滚很久。数据在打开设置时已一次性全刷，切换不再请求。
const dataMaintenanceView = ref<'backup' | 'operations' | 'recycle'>('backup')
const appVersion = ref('dev')
const voucherRules = ref<VoucherCheckRule[]>([])
const voucherRuleLibraryVersion = ref(VOUCHER_CHECK_RULE_LIBRARY_VERSION)
const voucherRulesLoading = ref(false)
const voucherRulesSaving = ref(false)
const voucherRulesFileBusy = ref(false)
const autoVoucherRulesEditor = ref<AutoVoucherRulesEditor | null>(null)

const unitForm = reactive<UnitSettings>({
  unitFullName: '',
  unitImportCode: '',
  schoolLevel: '小学教育',
  functionCode: '2050202',
  retiredFunctionCode: '2210202',
  retiredFunctionName: '退休提租补贴',
  budgetActiveCode: '',
  budgetRetiredCode: '',
  socialPayeeName: '',
  socialPayeeBank: '',
  socialPayeeAccount: '',
  taxPayeeSameAsSocial: true,
  taxPayeeName: '',
  taxPayeeBank: '',
  taxPayeeAccount: '',
  housingPayeeName: '',
  housingPayeeBank: '',
  housingPayeeAccount: '',
  salaryExportSaltypes: [],
  hasTemporaryStaff: false,
  largeMedicalMonthlyRate: 5
})
const unitSaving = ref(false)
// 月结业务配置：权威来源与个税规则。存在 app_settings 的 monthly-payroll 键，
// 该键在同步白名单内，所以两台客户端保持一致。
const payrollSettings = reactive<MonthlyPayrollSettings>({
  taxField: '补扣工资',
  dataSourceMode: 'salary-workbook',
  remoteTownshipAllowance: 0
})
const salarySettingsSaving = ref(false)
const schoolLookupLoading = ref(false)
const budgetProjectResolving = ref(false)
const unitSettingsLock = ref<UnitSettingsLockState>({
  locked: false,
  rowCount: 0,
  tables: []
})

function normalizeSettingsTab(tab?: string): string {
  if (tab === 'automation' && !showInternalTools.value) return 'unit'
  return tab || 'unit'
}

const unitLockMessage = computed(() => {
  if (!unitSettingsLock.value.locked) return ''
  const tableNames = unitSettingsLock.value.tables.slice(0, 3).map((item) => item.name).join('、')
  const suffix = unitSettingsLock.value.tables.length > 3 ? '等' : ''
  return `系统已有业务数据（${tableNames}${suffix}，共 ${unitSettingsLock.value.rowCount} 行），单位基础信息已锁定；预算项目编码和五险/个税/公积金缴存账户仍可修改。`
})

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      activeTab.value = normalizeSettingsTab(props.initialTab)
      void refreshBackupLists()
      void refreshOperationHistory()
      void refreshRecycleBin()
      void loadUnitSettings()
      void loadPayrollSettings()
      void loadExternalSites()
      void loadVoucherRules()
      void loadAppVersion()
    }
  }
)

watch(
  () => props.initialTab,
  (tab) => {
    if (props.modelValue && tab) activeTab.value = normalizeSettingsTab(tab)
  }
)

async function loadAppVersion() {
  try {
    appVersion.value = await window.salaryApi.getAppVersion()
  } catch {
    appVersion.value = 'dev'
  }
}

async function loadUnitSettings() {
  const [settings, lockState] = await Promise.all([
    window.salaryApi.getUnitSettings(),
    window.salaryApi.getUnitSettingsLockState()
  ])
  unitSettingsLock.value = lockState
  Object.assign(unitForm, settings)
  syncTaxPayeeWithSocial()
}

type ExternalSiteCredForm = { code: string; username: string; password: string; hasPassword: boolean }

const externalSiteDefs = EXTERNAL_SITE_DEFS
const externalSiteForm = reactive<ExternalSiteUrls>(defaultExternalSiteUrls())
const externalSiteSaving = ref(false)

function emptyExternalSiteCreds(): Record<ExternalSiteKey, ExternalSiteCredForm> {
  return EXTERNAL_SITE_DEFS.reduce((acc, def) => {
    acc[def.key] = { code: '', username: '', password: '', hasPassword: false }
    return acc
  }, {} as Record<ExternalSiteKey, ExternalSiteCredForm>)
}

const externalSiteCreds = reactive<Record<ExternalSiteKey, ExternalSiteCredForm>>(
  emptyExternalSiteCreds()
)

async function loadExternalSites() {
  try {
    const [urls, creds] = await Promise.all([
      window.salaryApi.getExternalSiteUrls(),
      window.salaryApi.getExternalSiteCredentials()
    ])
    Object.assign(externalSiteForm, urls)
    for (const def of externalSiteDefs) {
      externalSiteCreds[def.key].code = creds[def.key]?.code ?? ''
      externalSiteCreds[def.key].username = creds[def.key]?.username ?? ''
      externalSiteCreds[def.key].password = ''
      externalSiteCreds[def.key].hasPassword = !!creds[def.key]?.hasPassword
    }
  } catch (error) {
    console.warn('读取外部站点配置失败', error)
  }
}

async function saveExternalSites() {
  externalSiteSaving.value = true
  try {
    Object.assign(externalSiteForm, await window.salaryApi.setExternalSiteUrls({ ...externalSiteForm }))
    for (const def of externalSiteDefs) {
      const cred = externalSiteCreds[def.key]
      const meta = await window.salaryApi.setExternalSiteCredential({
        key: def.key,
        code: cred.code,
        username: cred.username,
        password: cred.password // 留空＝保持已存密码不变
      })
      cred.code = meta.code
      cred.username = meta.username
      cred.password = ''
      cred.hasPassword = meta.hasPassword
    }
    ElMessage.success('外部站点已保存，下次打开对应站点生效')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败')
  } finally {
    externalSiteSaving.value = false
  }
}

function resetExternalSites() {
  Object.assign(externalSiteForm, defaultExternalSiteUrls())
}

async function saveUnitSettings(successMessage?: string): Promise<boolean> {
  unitSaving.value = true
  try {
    const next = await window.salaryApi.setUnitSettings(buildUnitSettingsPayload())
    Object.assign(unitForm, next)
    const trial = unitSettingsLock.value.locked ? false : await claimTrialAfterUnitSave(next)
    ElMessage.success(
      successMessage ||
      (trial
        ? '单位设置已保存，试用授权已自动开通'
        : unitSettingsLock.value.locked
          ? '预算项目编码和缴存账户已保存'
          : '单位设置已保存')
    )
    emit('changed')
    return true
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败')
    return false
  } finally {
    unitSaving.value = false
  }
}

async function loadPayrollSettings(): Promise<void> {
  try {
    Object.assign(payrollSettings, await window.salaryApi.getMonthlyPayrollSettings())
  } catch {
    // 读不到就维持默认口径（工资表 + 补扣工资），不打断设置页其余部分。
  }
}

/**
 * 「工资设置」页一次保存两处：临时人员在单位设置里（unitForm），
 * 权威来源与个税规则在月结业务配置里。先存月结配置，成功后再存单位设置——
 * 后者会 emit('changed')，外面据此刷新工资报账页。
 */
async function saveSalarySettings(): Promise<void> {
  salarySettingsSaving.value = true
  try {
    const next = await window.salaryApi.setMonthlyPayrollSettings({
      taxField: payrollSettings.taxField,
      dataSourceMode: payrollSettings.dataSourceMode,
      remoteTownshipAllowance: Number(payrollSettings.remoteTownshipAllowance) || 0
    })
    Object.assign(payrollSettings, next)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '工资设置保存失败')
    salarySettingsSaving.value = false
    return
  }
  try {
    await saveUnitSettings('工资设置已保存')
  } finally {
    salarySettingsSaving.value = false
  }
}

async function claimTrialAfterUnitSave(settings: UnitSettings): Promise<boolean> {
  const unitName = settings.unitFullName.trim()
  if (!unitName) return false

  try {
    const response = await window.salaryApi.licenseClaimTrial(unitName, settings.unitImportCode)
    if (!response?.success) {
      ElMessage.warning(response?.error || '单位设置已保存，但自动领取试用授权失败')
      return false
    }

    const status = response.data
    if (status?.valid) return true
    ElMessage.warning(status?.message || '单位设置已保存，但自动领取试用授权失败')
  } catch (error) {
    ElMessage.warning(
      error instanceof Error ? `单位设置已保存，但自动授权失败：${error.message}` : '单位设置已保存，但自动授权失败'
    )
  }
  return false
}

function buildUnitSettingsPayload(): UnitSettings {
  return {
    unitFullName: unitForm.unitFullName,
    unitImportCode: unitForm.unitImportCode,
    schoolLevel: unitForm.schoolLevel,
    functionCode: unitForm.functionCode,
    retiredFunctionCode: unitForm.retiredFunctionCode,
    retiredFunctionName: unitForm.retiredFunctionName,
    budgetActiveCode: unitForm.budgetActiveCode,
    budgetRetiredCode: unitForm.budgetRetiredCode,
    socialPayeeName: unitForm.socialPayeeName,
    socialPayeeBank: unitForm.socialPayeeBank,
    socialPayeeAccount: unitForm.socialPayeeAccount,
    taxPayeeSameAsSocial: unitForm.taxPayeeSameAsSocial,
    taxPayeeName: unitForm.taxPayeeName,
    taxPayeeBank: unitForm.taxPayeeBank,
    taxPayeeAccount: unitForm.taxPayeeAccount,
    housingPayeeName: unitForm.housingPayeeName,
    housingPayeeBank: unitForm.housingPayeeBank,
    housingPayeeAccount: unitForm.housingPayeeAccount,
    hasTemporaryStaff: unitForm.hasTemporaryStaff,
    largeMedicalMonthlyRate: Number(unitForm.largeMedicalMonthlyRate ?? 0),
    salaryExportSaltypes: (unitForm.salaryExportSaltypes ?? []).map((s) => ({
      saltype_id: s.saltype_id,
      saltype_name: s.saltype_name,
      onlyFirstBatch: !!s.onlyFirstBatch
    }))
  }
}

async function applySchoolLookupByCode() {
  if (unitSettingsLock.value.locked) {
    ElMessage.warning('系统已有业务数据，不能重新填写单位信息')
    return
  }
  const code = unitForm.unitImportCode.trim()
  if (!code) return
  schoolLookupLoading.value = true
  try {
    const matched = await window.salaryApi.resolveSchoolUnitSettings(code)
    if (!matched) {
      ElMessage.warning('学校对照表中未找到该预算单位编码')
      return
    }
    Object.assign(unitForm, matched)
    ElMessage.success(`已填入 ${matched.unitFullName ?? ''} 的单位信息`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '匹配学校对照表失败')
  } finally {
    schoolLookupLoading.value = false
  }
}

async function autofillBudgetProjectCodes() {
  if (!props.resolveBudgetProjectCodes) {
    ElMessage.warning('一体化系统页面尚未加载')
    return
  }
  budgetProjectResolving.value = true
  try {
    const result = await props.resolveBudgetProjectCodes({
      unitImportCode: unitForm.unitImportCode.trim(),
      unitFullName: unitForm.unitFullName.trim()
    })
    if (!result.ok) {
      const names = result.availableNames?.length
        ? `；可用项目：${result.availableNames.slice(0, 12).join('、')}`
        : ''
      ElMessage.error(`${result.message}${names}`)
      return
    }
    unitForm.budgetActiveCode = result.activeCode
    unitForm.budgetRetiredCode = result.retiredCode
    await saveUnitSettings(
      `已填入并保存：${result.activeName} ${result.activeCode}；${result.retiredName} ${result.retiredCode}`
    )
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '自动填入预算项目编码失败')
  } finally {
    budgetProjectResolving.value = false
  }
}

async function refreshBackupLists() {
  fullBackupsLoading.value = true
  try {
    fullBackups.value = await window.salaryApi.listFullBackups()
  } finally {
    fullBackupsLoading.value = false
  }
}

async function refreshRecycleBin() {
  recycleLoading.value = true
  try {
    recycleBatches.value = await window.salaryApi.listRecycleBinBatches(200)
  } finally {
    recycleLoading.value = false
  }
}

async function refreshOperationHistory() {
  operationHistoryLoading.value = true
  try {
    operationHistoryBatches.value = await window.salaryApi.listUndoableOperationBatches(200)
  } finally {
    operationHistoryLoading.value = false
  }
}

async function undoHistoryBatch(row: OperationHistoryBatch) {
  try {
    await ElMessageBox.confirm(
      `将把批次 ${row.id} 更新的 ${row.recordCount} 行预算记录恢复到更新前。该操作整批执行，只恢复本批次实际变更的预算字段。`,
      '撤销预算更新',
      {
        type: 'warning',
        confirmButtonText: '整批撤销',
        cancelButtonText: '取消'
      }
    )
  } catch {
    return
  }

  operationHistoryUndoingId.value = row.id
  try {
    const result = await window.salaryApi.undoOperationBatch(row.id)
    ElMessage.success(`已恢复 ${result.restoredRows} 行，跳过 ${result.skippedRows} 行`)
    await refreshOperationHistory()
    emit('changed')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '撤销预算更新失败')
  } finally {
    operationHistoryUndoingId.value = null
  }
}

async function createFullBackup() {
  creatingFullBackup.value = true
  try {
    const summary = await window.salaryApi.createFullBackup()
    if (!summary) return
    ElMessage.success(`全量备份已保存：${summary.fileName}，共 ${summary.includedFiles} 个文件`)
    await refreshBackupLists()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '全量备份失败')
  } finally {
    creatingFullBackup.value = false
  }
}

async function restoreFullBackup(backup?: BackupSummary) {
  restoringFullBackup.value = true
  try {
    const summary = await window.salaryApi.restoreFullBackup(backup?.fileName)
    if (!summary) return
    ElMessage.success(`已恢复全量备份：${summary.includedFiles} 个文件，正在重启`)
  } catch (error) {
    if (error instanceof Error && error.message === '用户取消恢复') return
    ElMessage.error(error instanceof Error ? error.message : '全量恢复失败')
  } finally {
    restoringFullBackup.value = false
  }
}

async function restoreRecycleBatch(row: RecycleBinBatch) {
  try {
    await ElMessageBox.confirm(
      `将尝试恢复批次 ${row.id} 中的 ${row.recordCount} 行删除快照；如原记录 ID 或唯一字段已经被占用，系统会跳过冲突行，不覆盖现有数据。`,
      '从回收站恢复',
      {
        type: 'warning',
        confirmButtonText: '恢复',
        cancelButtonText: '取消'
      }
    )
  } catch {
    return
  }

  recycleRestoringId.value = row.id
  try {
    const result = await window.salaryApi.restoreRecycleBinBatch(row.id)
    ElMessage.success(
      `已恢复 ${result.restoredRows} 行，冲突 ${result.conflictRows} 行，跳过 ${result.skippedRows} 行`
    )
    await refreshRecycleBin()
    emit('changed')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '恢复失败')
  } finally {
    recycleRestoringId.value = null
  }
}

async function revertRetirement(row: RecycleBinBatch) {
  let preview
  try {
    preview = await window.salaryApi.previewActiveRetirementRevert(row.id)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '撤销退休预检失败')
    return
  }
  if (!preview.canRevert) {
    ElMessage.warning(preview.message || '该退休操作无法撤销')
    return
  }

  const who = `${preview.name || '该人员'}（${preview.idCard || '无证件号'}）`
  const lines = [
    `将把 ${who} 从退休工资撤回到在职工资：`,
    `· 恢复在职工资 ${preview.activeRowsToRestore} 行`,
    `· 删除退休工资 ${preview.retiredRowsToDelete} 行` +
      (preview.retiredRowsMissing > 0 ? `（另有 ${preview.retiredRowsMissing} 行已不存在）` : ''),
    '· 各表人员状态将自动刷新回「在职」'
  ]
  if (preview.modifiedRetiredRows > 0) {
    lines.push(
      `⚠ 其中 ${preview.modifiedRetiredRows} 行退休记录转入后被手工修改过，撤销会一并删除这些改动，确定继续吗？`
    )
  }

  try {
    await ElMessageBox.confirm(lines.map(escapeHtml).join('<br>'), '撤销退休', {
      type: preview.modifiedRetiredRows > 0 ? 'error' : 'warning',
      dangerouslyUseHTMLString: true,
      confirmButtonText: '撤销退休',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }

  recycleRevertingId.value = row.id
  try {
    const result = await window.salaryApi.revertActiveRetirement(row.id)
    ElMessage.success(result.messages[0] || '已撤销退休')
    await refreshRecycleBin()
    emit('changed')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '撤销退休失败')
  } finally {
    recycleRevertingId.value = null
  }
}

async function wipeAll() {
  try {
    await ElMessageBox.confirm(
      '将清空工资业务表、报账发票/档案、银行账号、报账批次、一体化直接支付数据、手机扫码暂存、导入批次、工资报账记录和摆渡包记录；基础对照、单位设置、规则库和授权信息会保留。本次清空会写入永久操作留痕。建议先建一份备份。确定继续吗？',
      '一键清空所有数据',
      {
        type: 'error',
        confirmButtonText: '清空全部',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger'
      }
    )
  } catch {
    return
  }

  let confirmInput: string
  try {
    const result = await ElMessageBox.prompt(
      '请输入「确认清空」四个字以最终确认：',
      '最终确认',
      {
        confirmButtonText: '执行',
        cancelButtonText: '取消',
        inputPattern: /^确认清空$/,
        inputErrorMessage: '输入不正确，操作已取消'
      }
    )
    confirmInput = result.value
  } catch {
    return
  }

  if (confirmInput !== '确认清空') return

  wiping.value = true
  try {
    const summary = await window.salaryApi.wipeAllData()
    ElMessage.success(`已清空 ${summary.tables} 张业务表/记录表，共 ${summary.rows} 行，基础设置已保留`)
    unitSettingsLock.value = await window.salaryApi.getUnitSettingsLockState()
    emit('changed')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '清空失败')
  } finally {
    wiping.value = false
  }
}

async function toggleInternalTools(): Promise<void> {
  if (showInternalTools.value) {
    try {
      await ElMessageBox.confirm(
        '关闭后将隐藏采集助手、录制工具、外部浏览器和推送日志入口。',
        '关闭诊断模式',
        {
          type: 'warning',
          confirmButtonText: '关闭',
          cancelButtonText: '取消'
        }
      )
    } catch {
      return
    }
    setInternalToolsEnabled(false)
    if (activeTab.value === 'automation') activeTab.value = 'unit'
    ElMessage.success('诊断模式已关闭')
    return
  }

  try {
    const { value } = await ElMessageBox.prompt('请输入开发调试密码', '开启诊断模式', {
      inputType: 'password',
      inputPlaceholder: '密码',
      confirmButtonText: '开启',
      cancelButtonText: '取消'
    })
    if (unlockInternalTools(String(value || ''))) {
      ElMessage.success('诊断模式已开启')
    } else {
      ElMessage.error('密码不正确')
    }
  } catch {}
}

function openLookupWorksheet(name: string) {
  emit('openWorksheet', name)
}

function cloneRule<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function applyRuleLibrary(library: UnifiedRuleLibrary) {
  const normalized = normalizeUnifiedRuleLibrary(library)
  voucherRules.value = cloneRule(normalized.voucherCheckRules.rules)
  voucherRuleLibraryVersion.value = normalized.voucherCheckRules.libraryVersion || VOUCHER_CHECK_RULE_LIBRARY_VERSION
  autoVoucherRulesEditor.value?.applyRuleLibrary(normalized.autoVoucherGenerateRules)
}

async function loadVoucherRules() {
  voucherRulesLoading.value = true
  try {
    applyRuleLibrary(await window.salaryApi.getRuleLibrary())
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加载规则库失败')
    applyRuleLibrary(normalizeUnifiedRuleLibrary({
      libraryVersion: UNIFIED_RULE_LIBRARY_VERSION,
      voucherCheckRules: createDefaultVoucherCheckRuleLibrary(),
      autoVoucherGenerateRules: autoVoucherRulesEditor.value?.getRuleLibrary()
    }))
  } finally {
    voucherRulesLoading.value = false
  }
}

function syncTaxPayeeWithSocial(): void {
  if (!unitForm.taxPayeeSameAsSocial) return
  unitForm.taxPayeeName = unitForm.socialPayeeName
  unitForm.taxPayeeBank = unitForm.socialPayeeBank
  unitForm.taxPayeeAccount = unitForm.socialPayeeAccount
}

watch(
  () => [unitForm.socialPayeeName, unitForm.socialPayeeBank, unitForm.socialPayeeAccount],
  () => syncTaxPayeeWithSocial()
)

function buildVoucherRuleLibrary(): VoucherCheckRuleLibrary {
  return normalizeVoucherCheckRuleLibrary({
    schemaVersion: 3,
    libraryVersion: voucherRuleLibraryVersion.value || VOUCHER_CHECK_RULE_LIBRARY_VERSION,
    rules: voucherRules.value,
    updatedAt: new Date().toISOString()
  })
}

async function buildRuleLibrary(): Promise<UnifiedRuleLibrary> {
  const current = await window.salaryApi.getRuleLibrary()
  return normalizeUnifiedRuleLibrary({
    ...current,
    libraryVersion: current.libraryVersion || UNIFIED_RULE_LIBRARY_VERSION,
    voucherCheckRules: buildVoucherRuleLibrary(),
    autoVoucherGenerateRules: autoVoucherRulesEditor.value?.getRuleLibrary() || current.autoVoucherGenerateRules,
    updatedAt: new Date().toISOString()
  })
}

async function saveVoucherRules() {
  voucherRulesSaving.value = true
  try {
    applyRuleLibrary(await window.salaryApi.setRuleLibrary(await buildRuleLibrary()))
    ElMessage.success('规则库已保存')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存规则库失败')
  } finally {
    voucherRulesSaving.value = false
  }
}

async function exportVoucherRules() {
  voucherRulesFileBusy.value = true
  try {
    applyRuleLibrary(await window.salaryApi.setRuleLibrary(await buildRuleLibrary()))
    const result = await window.salaryApi.exportRuleLibrary()
    if (!result.ok) {
      if (!result.canceled) ElMessage.error(result.reason)
      return
    }
    applyRuleLibrary(result.library)
    ElMessage.success(`规则库已导出：${result.filePath}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '导出规则库失败')
  } finally {
    voucherRulesFileBusy.value = false
  }
}

async function importVoucherRules() {
  voucherRulesFileBusy.value = true
  try {
    const result = await window.salaryApi.importRuleLibrary()
    if (!result.ok) {
      if (!result.canceled) ElMessage.error(result.reason)
      return
    }
    applyRuleLibrary(result.library)
    ElMessage.success(`规则库已导入：${result.filePath}`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '导入规则库失败')
  } finally {
    voucherRulesFileBusy.value = false
  }
}

async function resetVoucherRules() {
  try {
    await ElMessageBox.confirm('将恢复系统内置默认规则，并覆盖当前本地规则库。确定继续吗？', '恢复默认规则', {
      type: 'warning',
      confirmButtonText: '恢复默认',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  voucherRulesSaving.value = true
  try {
    applyRuleLibrary(await window.salaryApi.resetRuleLibrary())
    ElMessage.success('已恢复默认规则库')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '恢复默认规则失败')
  } finally {
    voucherRulesSaving.value = false
  }
}

function newRuleId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`
}

function addVoucherRule(type: VoucherCheckRule['type']) {
  if (type === 'keyword-eco') {
    voucherRules.value.push({
      id: newRuleId('R-ECO'),
      type,
      name: '关键词经济分类',
      enabled: true,
      level: 'warn',
      keywords: [],
      expectedEcoCode: '',
      expectedEcoName: '',
      suggestion: ''
    })
  } else if (type === 'keyword-subject-set') {
    voucherRules.value.push({
      id: newRuleId('R-SUBJECT'),
      type,
      name: '关键词科目组合',
      enabled: true,
      level: 'warn',
      keywords: [],
      requiredSubjects: [],
      expectedBudgetExpenseSubjectCode: '',
      expectedBudgetRevenueSubjectCode: '',
      suggestion: ''
    })
  } else if (type === 'fixed-asset-capital') {
    voucherRules.value.push({
      id: newRuleId('R-FIXED'),
      type,
      name: '固定资产资本性支出',
      enabled: true,
      level: 'warn',
      fixedAssetPrefixes: ['160101', '160102', '160103', '160104', '160105', '160106'],
      budgetExpensePrefixes: ['720'],
      allowedEcoCodes: ['31001', '31002', '31003', '31005', '31006', '31007', '31008', '31009', '31010', '31011', '31012', '31013', '31019', '31021', '31022', '31099'],
      suggestion: '应修改为310类资本性支出。'
    })
  } else {
    voucherRules.value.push({
      id: newRuleId('R-BALANCE'),
      type,
      name: '余额表科目勾稽',
      enabled: true,
      level: 'error',
      sourceCode: '',
      sourceName: '',
      sourceFields: ['credit'],
      targetSubjects: [],
      suggestion: ''
    })
  }
}

function duplicateVoucherRule(index: number) {
  const source = voucherRules.value[index]
  if (!source) return
  const copy = cloneRule(source)
  copy.id = newRuleId('R-COPY')
  copy.name = `${copy.name} 副本`
  voucherRules.value.splice(index + 1, 0, copy)
}

function removeVoucherRule(index: number) {
  voucherRules.value.splice(index, 1)
}

function moveVoucherRule(index: number, offset: number) {
  const target = index + offset
  if (target < 0 || target >= voucherRules.value.length) return
  const [item] = voucherRules.value.splice(index, 1)
  voucherRules.value.splice(target, 0, item)
}

function ruleTypeText(type: VoucherCheckRule['type']): string {
  if (type === 'keyword-eco') return '关键词经济分类'
  if (type === 'keyword-subject-set') return '关键词科目组合'
  if (type === 'balance-equation') return '余额表勾稽'
  return '固定资产310类'
}

function splitRuleTokens(value: string): string[] {
  return Array.from(new Set(String(value || '').split(/[,\n，、;；]/).map((item) => item.trim()).filter(Boolean)))
}

function joinRuleTokens(value?: string[]): string {
  return (value || []).join('，')
}

function getRuleKeywords(rule: VoucherCheckRule): string {
  return 'keywords' in rule ? joinRuleTokens(rule.keywords) : ''
}

function setRuleKeywords(rule: VoucherCheckRule, value: string) {
  if ('keywords' in rule) rule.keywords = splitRuleTokens(value)
}

function getFixedPrefixes(rule: VoucherCheckRule): string {
  return rule.type === 'fixed-asset-capital' ? joinRuleTokens(rule.fixedAssetPrefixes) : ''
}

function setFixedPrefixes(rule: VoucherCheckRule, value: string) {
  if (rule.type === 'fixed-asset-capital') rule.fixedAssetPrefixes = splitRuleTokens(value)
}

function getBudgetPrefixes(rule: VoucherCheckRule): string {
  return rule.type === 'fixed-asset-capital' ? joinRuleTokens(rule.budgetExpensePrefixes) : ''
}

function setBudgetPrefixes(rule: VoucherCheckRule, value: string) {
  if (rule.type === 'fixed-asset-capital') rule.budgetExpensePrefixes = splitRuleTokens(value)
}

function getAllowedEcoCodes(rule: VoucherCheckRule): string {
  return rule.type === 'fixed-asset-capital' ? joinRuleTokens(rule.allowedEcoCodes) : ''
}

function setAllowedEcoCodes(rule: VoucherCheckRule, value: string) {
  if (rule.type === 'fixed-asset-capital') rule.allowedEcoCodes = splitRuleTokens(value)
}

function directionText(direction?: VoucherCheckRequiredSubject['direction']): string {
  if (direction === 'debit') return '借'
  if (direction === 'credit') return '贷'
  return '任意'
}

function balanceFieldText(field?: VoucherBalanceAmountField): string {
  if (field === 'credit') return '本期贷方'
  if (field === 'sumDebit') return '累计借方'
  if (field === 'sumCredit') return '累计贷方'
  return '本期借方'
}

function parseBalanceField(value: string): VoucherBalanceAmountField {
  const text = String(value || '').replace(/\s+/g, '')
  if (/累计贷方|贷方累计|sumCredit/i.test(text)) return 'sumCredit'
  if (/累计借方|借方累计|sumDebit/i.test(text)) return 'sumDebit'
  if (/贷方|credit/i.test(text)) return 'credit'
  return 'debit'
}

function getBalanceSourceFields(rule: VoucherCheckRule): string {
  return rule.type === 'balance-equation'
    ? (rule.sourceFields || []).map(balanceFieldText).join('，')
    : ''
}

function setBalanceSourceFields(rule: VoucherCheckRule, value: string) {
  if (rule.type !== 'balance-equation') return
  const fields = splitRuleTokens(value).map(parseBalanceField)
  rule.sourceFields = Array.from(new Set(fields.length ? fields : ['debit']))
}

function balanceTargetLines(rule: VoucherCheckRule): string {
  if (rule.type !== 'balance-equation') return ''
  return rule.targetSubjects
    .map((item) => [item.code, item.name || '', balanceFieldText(item.field)].filter(Boolean).join(' '))
    .join('\n')
}

function setBalanceTargetLines(rule: VoucherCheckRule, value: string) {
  if (rule.type !== 'balance-equation') return
  const targets: Array<VoucherBalanceEquationTarget | null> = String(value || '').split(/\n+/).map((line) => {
    const text = line.trim()
    if (!text) return null
    const codeMatch = text.match(/[0-9A-Za-z]+/)
    const code = codeMatch ? codeMatch[0].toUpperCase() : ''
    if (!code) return null
    const field = parseBalanceField(text)
    const name = text
      .replace(codeMatch ? codeMatch[0] : '', '')
      .replace(/本期借方发生|本期贷方发生|借方累计发生|贷方累计发生|累计借方|累计贷方|本期借方|本期贷方|借方|贷方|debit|credit|sumDebit|sumCredit/ig, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return { code, name, field }
  })
  rule.targetSubjects = targets.filter((item): item is VoucherBalanceEquationTarget => !!item)
}

function subjectLines(rule: VoucherCheckRule): string {
  if (rule.type !== 'keyword-subject-set') return ''
  return rule.requiredSubjects
    .map((item) => [item.code, item.name || '', directionText(item.direction)].filter(Boolean).join(' '))
    .join('\n')
}

function setSubjectLines(rule: VoucherCheckRule, value: string) {
  if (rule.type !== 'keyword-subject-set') return
  const subjects: Array<VoucherCheckRequiredSubject | null> = String(value || '').split(/\n+/).map((line) => {
    const text = line.trim()
    if (!text) return null
    const direction: VoucherCheckRequiredSubject['direction'] =
      /(^|\s)(贷|credit)(\s|$)/i.test(text)
        ? 'credit'
        : /(^|\s)(借|debit)(\s|$)/i.test(text)
          ? 'debit'
          : 'any'
    const codeMatch = text.match(/[0-9A-Za-z]+/)
    const code = codeMatch ? codeMatch[0].toUpperCase() : ''
    if (!code) return null
    const name = text
      .replace(codeMatch ? codeMatch[0] : '', '')
      .replace(/(^|\s)(借|贷|debit|credit|任意|any)(\s|$)/ig, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return { code, name, direction }
  })
  rule.requiredSubjects = subjects.filter((item): item is VoucherCheckRequiredSubject => !!item)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function recycleKindText(kind: string): string {
  if (kind === 'system.wipe-all') return '一键清空'
  if (kind === 'worksheet.clear') return '清空工作表'
  if (kind === 'worksheet.delete-records') return '批量删除'
  if (kind === 'worksheet.delete-record') return '删除记录'
  if (kind === 'monthly-payroll.delete-run') return '删除工资报账'
  if (kind === 'monthly-payroll.detail-replace') return '替换月度明细'
  if (kind === 'budget-xls.update') return '预算导入更新'
  if (kind === retireBatchKind) return '人员转退休'
  return kind
}

function close() {
  emit('update:modelValue', false)
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

</script>

<template>
  <el-dialog
    :model-value="modelValue"
    title="系统设置"
    width="1180px"
    :close-on-click-modal="false"
    @update:model-value="close"
  >
    <el-tabs v-model="activeTab" class="settings-tabs">
      <el-tab-pane label="单位信息" name="unit">
        <div class="settings-section">
          <h4>单位信息</h4>
          <p v-if="unitSettingsLock.locked" class="unit-lock-tip">{{ unitLockMessage }}</p>
          <p v-else>影响月度工资报账生成的单位名称、会计科目编码等。修改后下次生成报表立即生效。</p>
          <el-form :model="unitForm" label-width="140px" label-position="right" size="small">
            <el-row :gutter="12">
              <el-col :span="12">
                <el-form-item label="预算单位编码">
                  <el-input
                    v-model="unitForm.unitImportCode"
                    :disabled="unitSettingsLock.locked"
                    @change="applySchoolLookupByCode"
                  >
                    <template #append>
                      <el-button
                        :loading="schoolLookupLoading"
                        :disabled="unitSettingsLock.locked"
                        @click="applySchoolLookupByCode"
                      >匹配</el-button>
                    </template>
                  </el-input>
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="单位全称">
                  <el-input
                    v-model="unitForm.unitFullName"
                    :disabled="unitSettingsLock.locked"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="支出功能分类编码">
                  <el-input
                    v-model="unitForm.functionCode"
                    placeholder="如：2050202"
                    :disabled="unitSettingsLock.locked"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="支出功能分类名称">
                  <el-input
                    v-model="unitForm.schoolLevel"
                    placeholder="如：小学教育 / 初中教育"
                    :disabled="unitSettingsLock.locked"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="在职预算项目编码">
                  <el-input v-model="unitForm.budgetActiveCode" placeholder="对应模板中 工资!D25">
                    <template #append>
                      <el-button
                        :loading="budgetProjectResolving"
                        :disabled="unitSaving"
                        @click="autofillBudgetProjectCodes"
                      >自动填入</el-button>
                    </template>
                  </el-input>
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="退休预算项目编码">
                  <el-input v-model="unitForm.budgetRetiredCode" placeholder="对应模板中 工资!D26">
                    <template #append>
                      <el-button
                        :loading="budgetProjectResolving"
                        :disabled="unitSaving"
                        @click="autofillBudgetProjectCodes"
                      >自动填入</el-button>
                    </template>
                  </el-input>
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="退休功能分类编码">
                  <el-input
                    v-model="unitForm.retiredFunctionCode"
                    placeholder="如：2210202"
                    :disabled="unitSettingsLock.locked"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="退休功能分类名称">
                  <el-input
                    v-model="unitForm.retiredFunctionName"
                    placeholder="如：退休提租补贴"
                    :disabled="unitSettingsLock.locked"
                  />
                </el-form-item>
              </el-col>
            </el-row>
            <el-divider content-position="left">五险缴存账户</el-divider>
            <el-row :gutter="12">
              <el-col :span="24">
                <el-form-item label="账户名称">
                  <el-input
                    v-model="unitForm.socialPayeeName"
                    placeholder="如：沭阳县会计核算中心代扣代缴专户"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="开户行">
                  <el-input v-model="unitForm.socialPayeeBank" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="账号">
                  <el-input v-model="unitForm.socialPayeeAccount" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-divider content-position="left">个税账户</el-divider>
            <el-form-item>
              <el-checkbox
                v-model="unitForm.taxPayeeSameAsSocial"
                @change="syncTaxPayeeWithSocial"
              >与五险缴存账户一致</el-checkbox>
            </el-form-item>
            <el-row v-if="!unitForm.taxPayeeSameAsSocial" :gutter="12">
              <el-col :span="24">
                <el-form-item label="账户名称">
                  <el-input v-model="unitForm.taxPayeeName" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="开户行">
                  <el-input v-model="unitForm.taxPayeeBank" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="账号">
                  <el-input v-model="unitForm.taxPayeeAccount" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-divider content-position="left">公积金缴存账户</el-divider>
            <el-row :gutter="12">
              <el-col :span="24">
                <el-form-item label="账户名称">
                  <el-input v-model="unitForm.housingPayeeName" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="开户行">
                  <el-input v-model="unitForm.housingPayeeBank" />
                </el-form-item>
              </el-col>
              <el-col :span="12">
                <el-form-item label="账号">
                  <el-input v-model="unitForm.housingPayeeAccount" />
                </el-form-item>
              </el-col>
            </el-row>

            <div>
              <el-button
                type="primary"
                :loading="unitSaving"
                @click="saveUnitSettings()"
              >保存单位信息</el-button>
            </div>
          </el-form>
        </div>
      </el-tab-pane>

      <el-tab-pane label="工资设置" name="salary">
        <div class="settings-section">
          <h4>工资设置</h4>
          <p>按单位口径设定，设一次即可，两台客户端保持一致。</p>
        </div>

        <div class="settings-section">
          <el-form label-width="150px" label-position="left">
            <el-divider content-position="left">临时人员</el-divider>
            <el-form-item>
              <el-checkbox v-model="unitForm.hasTemporaryStaff">本单位有临时人员</el-checkbox>
              <div class="unit-option-hint">
                勾选后，工资月结的源文件区会多出「临时人员工资表」，并按两类人员分别核对社保、个税与公积金。
                不勾选时整条链路不出现。这一项在系统已有业务数据后仍可修改。
              </div>
            </el-form-item>
            <el-form-item v-if="unitForm.hasTemporaryStaff" label="大额医疗每人每月">
              <el-input v-model="unitForm.largeMedicalMonthlyRate" style="width: 160px">
                <template #append>元</template>
              </el-input>
              <div class="unit-option-hint">
                职工大额医疗互助按人头收，个人与单位各一份。临时人员工资表里没有这两列时，
                按这个标准乘参保人数算出来。每次核对都会拿社保申报文件反算一遍，标准变了会当场提示。
              </div>
            </el-form-item>

            <el-divider content-position="left">权威来源</el-divider>
            <el-form-item label="工资数据取自">
              <el-radio-group v-model="payrollSettings.dataSourceMode">
                <el-radio-button label="salary-workbook">工资表 Excel</el-radio-button>
                <el-radio-button label="integrated">本地工资数据</el-radio-button>
              </el-radio-group>
              <div class="unit-option-hint">
                选「工资表 Excel」时按监控目录里的工资表校准；选「本地工资数据」时直接按本地的
                在职工资、退休工资、其他工资三张表生成。这是单位长期口径，不会自动切换。
              </div>
            </el-form-item>

            <el-divider content-position="left">乡镇补贴</el-divider>
            <el-form-item label="边远乡镇补贴标准">
              <el-input-number v-model="payrollSettings.remoteTownshipAllowance" :min="0" :precision="2" :controls="false" />
              <span style="margin-left: 6px">元/人/月</span>
              <div class="unit-option-hint">
                所有人相同；本单位没有这项就填 0。乡镇补贴核对时，应发的「其他一」= 乡镇补贴新标准 + 这个标准。
              </div>
            </el-form-item>

            <el-divider content-position="left">个税规则</el-divider>
            <el-form-item label="个税写入字段">
              <el-radio-group v-model="payrollSettings.taxField">
                <el-radio-button label="补扣工资">补扣工资</el-radio-button>
                <el-radio-button label="当月个人所得税">当月个人所得税</el-radio-button>
              </el-radio-group>
              <div class="unit-option-hint">
                个税文件按身份证匹配在职工资后，写入当前启用字段；另一个个税字段写入时清零。
              </div>
            </el-form-item>

            <div>
              <el-button
                type="primary"
                :loading="salarySettingsSaving || unitSaving"
                @click="saveSalarySettings"
              >保存工资设置</el-button>
            </div>
          </el-form>
        </div>
      </el-tab-pane>

      <el-tab-pane label="外部站点" name="external-sites">
        <div class="settings-section">
          <h4>外部站点</h4>
          <p>
            工资流程会用到的人社 / 公积金站点。网址可按本地实际情况自定义；在“一体化系统”页工具条点对应按钮打开，
            各站独立登录、互不串。站点内手动导出的 Excel 会被拦截到「数据导入\下载待识别」。
          </p>
          <p class="unit-lock-tip">
            编码 / 账号 / 密码在本机加密保存（不参与两端同步、换机需重新录入），打开站点时自动填入登录框——只填不点，
            验证码 / 短信 / 滑块及“登录”按钮请自行操作。人社单位登录需先切到「单位登录 → 账号密码」页签再自动填入。
          </p>
          <el-form label-width="72px" label-position="right" size="small">
            <div
              v-for="site in externalSiteDefs"
              :key="site.key"
              class="external-site-block"
            >
              <el-divider content-position="left">{{ site.name }}</el-divider>
              <el-form-item label="网址">
                <el-input v-model="externalSiteForm[site.key]" :placeholder="site.defaultUrl" />
              </el-form-item>
              <el-form-item v-if="site.hasCode" label="编码">
                <el-input
                  v-model="externalSiteCreds[site.key].code"
                  placeholder="统一社会信用代码 / 单位编号 / 机构编号"
                />
              </el-form-item>
              <el-row :gutter="12">
                <el-col :span="12">
                  <el-form-item label="账号">
                    <el-input v-model="externalSiteCreds[site.key].username" />
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="密码">
                    <el-input
                      v-model="externalSiteCreds[site.key].password"
                      type="password"
                      show-password
                      :placeholder="externalSiteCreds[site.key].hasPassword ? '已保存，留空则不修改' : ''"
                    />
                  </el-form-item>
                </el-col>
              </el-row>
            </div>
            <div>
              <el-button type="primary" :loading="externalSiteSaving" @click="saveExternalSites()"
                >保存</el-button
              >
              <el-button @click="resetExternalSites()">网址恢复默认</el-button>
            </div>
          </el-form>
        </div>
      </el-tab-pane>

      <el-tab-pane label="一致性审计" name="audit">
        <div class="settings-audit-pane">
          <ConsistencyAuditPage />
        </div>
      </el-tab-pane>

      <el-tab-pane label="规则库" name="voucher-rules">
        <div class="settings-section voucher-rule-toolbar">
          <div>
            <div class="voucher-rule-heading">
              <h4>规则库</h4>
              <el-tag size="small" effect="plain">v{{ voucherRuleLibraryVersion }}</el-tag>
            </div>
            <p>规则保存在本机，可导入导出 JSON 文件。保存后重新进入或刷新一体化凭证页面，相关检查和自动生成会按新规则执行。</p>
          </div>
          <div class="voucher-rule-actions">
            <el-button size="small" @click="addVoucherRule('keyword-eco')">新增经济分类规则</el-button>
            <el-button size="small" @click="addVoucherRule('keyword-subject-set')">新增科目组合规则</el-button>
            <el-button size="small" @click="addVoucherRule('fixed-asset-capital')">新增固定资产规则</el-button>
            <el-button size="small" @click="addVoucherRule('balance-equation')">新增余额表勾稽规则</el-button>
            <el-button size="small" :loading="voucherRulesFileBusy" @click="importVoucherRules">导入</el-button>
            <el-button size="small" :loading="voucherRulesFileBusy" @click="exportVoucherRules">导出</el-button>
            <el-button size="small" type="warning" plain :loading="voucherRulesSaving" @click="resetVoucherRules">恢复默认</el-button>
            <el-button size="small" type="primary" :loading="voucherRulesSaving" @click="saveVoucherRules">保存规则库</el-button>
          </div>
        </div>

        <div v-loading="voucherRulesLoading" class="voucher-rule-list">
          <div v-if="!voucherRules.length" class="voucher-rule-empty">
            暂无规则，请新增或恢复默认规则。
          </div>
          <div
            v-for="(rule, index) in voucherRules"
            :key="rule.id"
            class="voucher-rule-item"
          >
            <div class="voucher-rule-head">
              <div class="voucher-rule-title">
                <el-switch v-model="rule.enabled" size="small" />
                <el-tag size="small" effect="plain">{{ ruleTypeText(rule.type) }}</el-tag>
                <el-input v-model="rule.name" size="small" placeholder="规则名称" />
                <el-select v-model="rule.level" size="small" style="width: 96px">
                  <el-option label="提醒" value="warn" />
                  <el-option label="严重" value="error" />
                </el-select>
              </div>
              <div class="voucher-rule-row-actions">
                <el-button size="small" text :disabled="index === 0" @click="moveVoucherRule(index, -1)">上移</el-button>
                <el-button size="small" text :disabled="index === voucherRules.length - 1" @click="moveVoucherRule(index, 1)">下移</el-button>
                <el-button size="small" text @click="duplicateVoucherRule(index)">复制</el-button>
                <el-button size="small" text type="danger" @click="removeVoucherRule(index)">删除</el-button>
              </div>
            </div>

            <el-row :gutter="12">
              <el-col v-if="'keywords' in rule" :span="24">
                <el-form-item label="摘要关键词" label-width="110px" class="voucher-rule-form-item">
                  <el-input
                    :model-value="getRuleKeywords(rule)"
                    size="small"
                    placeholder="多个关键词用逗号或换行分隔"
                    @update:model-value="setRuleKeywords(rule, String($event))"
                  />
                </el-form-item>
              </el-col>

              <template v-if="rule.type === 'keyword-eco'">
                <el-col :span="8">
                  <el-form-item label="应为经济分类" label-width="110px" class="voucher-rule-form-item">
                    <el-input v-model="rule.expectedEcoCode" size="small" placeholder="如：30107" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="分类名称" label-width="90px" class="voucher-rule-form-item">
                    <el-input v-model="rule.expectedEcoName" size="small" placeholder="如：绩效工资" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="建议文字" label-width="80px" class="voucher-rule-form-item">
                    <el-input v-model="rule.suggestion" size="small" placeholder="如：应修改为30107 绩效工资。" />
                  </el-form-item>
                </el-col>
              </template>

              <template v-else-if="rule.type === 'keyword-subject-set'">
                <el-col :span="24">
                  <el-form-item label="应包含科目" label-width="110px" class="voucher-rule-form-item">
                    <el-input
                      :model-value="subjectLines(rule)"
                      type="textarea"
                      :rows="4"
                      placeholder="每行一个：编码 名称 借/贷，如：7201010103 事业支出-基本支出-人员经费-其他资金支出 借"
                      @update:model-value="setSubjectLines(rule, String($event))"
                    />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="预算支出科目" label-width="110px" class="voucher-rule-form-item">
                    <el-input v-model="rule.expectedBudgetExpenseSubjectCode" size="small" placeholder="如：7201010103" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="预算收入科目" label-width="110px" class="voucher-rule-form-item">
                    <el-input v-model="rule.expectedBudgetRevenueSubjectCode" size="small" placeholder="如：66090502" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="建议文字" label-width="80px" class="voucher-rule-form-item">
                    <el-input v-model="rule.suggestion" size="small" placeholder="如：应按图片中的四条分录科目调整。" />
                  </el-form-item>
                </el-col>
              </template>

              <template v-else-if="rule.type === 'balance-equation'">
                <el-col :span="8">
                  <el-form-item label="源科目编码" label-width="110px" class="voucher-rule-form-item">
                    <el-input v-model="rule.sourceCode" size="small" placeholder="如：400101" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="源科目名称" label-width="110px" class="voucher-rule-form-item">
                    <el-input v-model="rule.sourceName" size="small" placeholder="如：一般公共预算财政拨款" />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="源校验字段" label-width="110px" class="voucher-rule-form-item">
                    <el-input
                      :model-value="getBalanceSourceFields(rule)"
                      size="small"
                      placeholder="如：本期借方，本期贷方"
                      @update:model-value="setBalanceSourceFields(rule, String($event))"
                    />
                  </el-form-item>
                </el-col>
                <el-col :span="24">
                  <el-form-item label="目标科目" label-width="110px" class="voucher-rule-form-item">
                    <el-input
                      :model-value="balanceTargetLines(rule)"
                      type="textarea"
                      :rows="3"
                      placeholder="每行一个：编码 名称 字段，如：7201010101 财政拨款支出 本期借方"
                      @update:model-value="setBalanceTargetLines(rule, String($event))"
                    />
                  </el-form-item>
                </el-col>
                <el-col :span="24">
                  <el-form-item label="建议文字" label-width="110px" class="voucher-rule-form-item">
                    <el-input v-model="rule.suggestion" size="small" placeholder="如：请核对余额表科目发生额是否一致。" />
                  </el-form-item>
                </el-col>
              </template>

              <template v-else-if="rule.type === 'fixed-asset-capital'">
                <el-col :span="12">
                  <el-form-item label="固定资产科目前缀" label-width="130px" class="voucher-rule-form-item">
                    <el-input
                      :model-value="getFixedPrefixes(rule)"
                      size="small"
                      placeholder="如：160101，160102"
                      @update:model-value="setFixedPrefixes(rule, String($event))"
                    />
                  </el-form-item>
                </el-col>
                <el-col :span="12">
                  <el-form-item label="预算支出科目前缀" label-width="130px" class="voucher-rule-form-item">
                    <el-input
                      :model-value="getBudgetPrefixes(rule)"
                      size="small"
                      placeholder="如：720"
                      @update:model-value="setBudgetPrefixes(rule, String($event))"
                    />
                  </el-form-item>
                </el-col>
                <el-col :span="16">
                  <el-form-item label="允许经济分类" label-width="130px" class="voucher-rule-form-item">
                    <el-input
                      :model-value="getAllowedEcoCodes(rule)"
                      size="small"
                      placeholder="如：31001，31002，31003"
                      @update:model-value="setAllowedEcoCodes(rule, String($event))"
                    />
                  </el-form-item>
                </el-col>
                <el-col :span="8">
                  <el-form-item label="建议文字" label-width="80px" class="voucher-rule-form-item">
                    <el-input v-model="rule.suggestion" size="small" placeholder="应修改为310类资本性支出。" />
                  </el-form-item>
                </el-col>
              </template>
            </el-row>
          </div>
        </div>

        <el-divider />
        <AutoVoucherGenerateRulesPage ref="autoVoucherRulesEditor" />
      </el-tab-pane>

      <el-tab-pane label="备份与恢复" name="database">
        <div class="settings-section">
          <h4>备份与恢复</h4>
          <p>数据库备份、可撤销的操作批次、删除前的数据快照，都在这一页。</p>
          <el-radio-group v-model="dataMaintenanceView" size="small">
            <el-radio-button label="backup">备份</el-radio-button>
            <el-radio-button label="operations">操作历史</el-radio-button>
            <el-radio-button label="recycle">回收站</el-radio-button>
          </el-radio-group>
        </div>

        <div v-show="dataMaintenanceView === 'backup'">
        <div class="settings-section">
          <h4>全量备份</h4>
          <p>包含：业务数据库、发票图片/附件、工资数据、数据导入、交换包；采用无压缩打包。保留：本机授权、备份库、登录缓存。</p>
          <div class="backup-actions">
            <el-button type="primary" :loading="creatingFullBackup" @click="createFullBackup">全量备份所有数据</el-button>
            <el-button
              type="warning"
              plain
              :loading="restoringFullBackup"
              @click="restoreFullBackup()"
            >选择全量备份恢复</el-button>
            <el-button @click="refreshBackupLists">刷新备份列表</el-button>
          </div>
        </div>

        <el-table
          :data="fullBackups"
          v-loading="fullBackupsLoading"
          border
          size="small"
          height="220"
          empty-text="暂无保存在默认备份目录的全量备份"
        >
          <el-table-column prop="fileName" label="全量备份文件" min-width="260" show-overflow-tooltip />
          <el-table-column label="大小" width="100" align="right">
            <template #default="{ row }">{{ formatSize(row.sizeBytes) }}</template>
          </el-table-column>
          <el-table-column prop="createdAt" label="时间" min-width="200" />
          <el-table-column label="操作" width="120" fixed="right">
            <template #default="{ row }">
              <el-button size="small" text type="warning" @click="restoreFullBackup(row)">恢复</el-button>
            </template>
          </el-table-column>
        </el-table>
        </div>

        <div v-show="dataMaintenanceView === 'operations'">
        <div class="settings-section">
          <h4>可撤销操作</h4>
          <p>这里列出尚未撤销的预算历史工资核对批次。撤销时按更新前快照整批恢复预算三表，已撤销批次不再重复显示。</p>
          <div>
            <el-button @click="refreshOperationHistory">刷新操作历史</el-button>
          </div>
        </div>

        <el-table
          :data="operationHistoryBatches"
          v-loading="operationHistoryLoading"
          border
          size="small"
          height="420"
          empty-text="暂无可撤销的预算更新"
        >
          <el-table-column prop="id" label="批次" width="78" />
          <el-table-column prop="createdAt" label="时间" min-width="170" />
          <el-table-column label="基准月份" min-width="120">
            <template #default="{ row }">{{ row.targetName || '-' }}</template>
          </el-table-column>
          <el-table-column label="说明" min-width="260" show-overflow-tooltip>
            <template #default="{ row }">{{ row.reason || '-' }}</template>
          </el-table-column>
          <el-table-column prop="recordCount" label="更新行数" width="100" align="right" />
          <el-table-column label="操作" width="110" fixed="right">
            <template #default="{ row }">
              <el-button
                size="small"
                text
                type="warning"
                :loading="operationHistoryUndoingId === row.id"
                @click="undoHistoryBatch(row)"
              >整批撤销</el-button>
            </template>
          </el-table-column>
        </el-table>
        </div>

        <div v-show="dataMaintenanceView === 'recycle'">
        <div class="settings-section">
          <h4>回收站</h4>
          <p>删除、清空、替换前的数据快照会永久留痕；恢复时只补回不存在的原记录，不覆盖当前数据。</p>
          <p>「人员转退休」批次请用「撤销退休」整批撤回：会补回在职工资、删除对应退休工资行，并把各表人员状态刷新回在职。</p>
          <div>
            <el-button @click="refreshRecycleBin">刷新回收站</el-button>
          </div>
        </div>

        <el-table :data="recycleBatches" v-loading="recycleLoading" border size="small" height="420">
          <el-table-column prop="id" label="批次" width="78" />
          <el-table-column prop="createdAt" label="时间" min-width="170" />
          <el-table-column label="类型" width="130">
            <template #default="{ row }">{{ recycleKindText(row.kind) }}</template>
          </el-table-column>
          <el-table-column label="对象" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">{{ row.targetName || row.targetType || '-' }}</template>
          </el-table-column>
          <el-table-column label="说明" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">{{ row.reason || '-' }}</template>
          </el-table-column>
          <el-table-column prop="recordCount" label="快照行数" width="100" align="right" />
          <el-table-column label="操作" width="110" fixed="right">
            <template #default="{ row }">
              <el-button
                v-if="row.kind === retireBatchKind"
                size="small"
                text
                type="warning"
                :loading="recycleRevertingId === row.id"
                @click="revertRetirement(row)"
              >撤销退休</el-button>
              <el-button
                v-else
                size="small"
                text
                type="primary"
                :loading="recycleRestoringId === row.id"
                @click="restoreRecycleBatch(row)"
              >恢复</el-button>
            </template>
          </el-table-column>
        </el-table>
        </div>
      </el-tab-pane>

      <el-tab-pane label="基础对照表" name="lookups">
        <div class="settings-section">
          <h4>基础对照表</h4>
          <p>岗位、薪级、乡镇工作年限、学校对照属于基础数据，一键清空时会自动保留。</p>
          <div class="lookup-actions">
            <el-button @click="openLookupWorksheet('岗位工资对照')">岗位工资对照</el-button>
            <el-button @click="openLookupWorksheet('薪级工资对照')">薪级工资对照</el-button>
            <el-button @click="openLookupWorksheet('乡镇工作年限对照')">乡镇工作年限对照</el-button>
            <el-button @click="openLookupWorksheet('学校对照表')">学校对照表</el-button>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="邮件附件" name="mail">
        <MailAttachmentPage />
      </el-tab-pane>

      <el-tab-pane v-if="showInternalTools" label="采集助手" name="automation">
        <component :is="AutomationDiagnosticsPage" />
      </el-tab-pane>

      <el-tab-pane label="关于" name="about">
        <div class="about-panel">
          <div class="about-brand">
            <div class="about-mark">资</div>
            <div>
              <h2>工资报账</h2>
              <p>工资报账与数据管理工作台</p>
            </div>
          </div>
          <div class="about-meta">
            <div>
              <span>版权人</span>
              <strong>老九</strong>
            </div>
            <div>
              <span>版权声明</span>
              <strong>© 2026 老九 版权所有</strong>
            </div>
            <div>
              <span>使用授权</span>
              <strong>仅限授权单位内部工资业务使用</strong>
            </div>
            <div>
              <span>当前版本</span>
              <strong>v{{ appVersion }}</strong>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="危险操作" name="danger">
        <div class="settings-section danger-section">
          <h4>危险操作</h4>
          <p>清空后不可恢复，先建一份备份再操作。基础对照、单位设置、规则库和授权信息会保留。</p>
          <div>
            <el-button type="danger" :loading="wiping" @click="wipeAll">一键清空所有数据</el-button>
          </div>
        </div>
        <div class="settings-section diagnostic-section">
          <h4>诊断模式</h4>
          <p>
            {{
              showInternalTools
                ? '已开启：显示采集助手、录制工具、外部浏览器和推送日志入口。'
                : '默认隐藏内部调试入口，需要到现场采集或排查时输入密码开启。'
            }}
          </p>
          <div>
            <el-button :type="showInternalTools ? 'warning' : 'primary'" @click="toggleInternalTools">
              {{ showInternalTools ? '关闭诊断模式' : '开启诊断模式' }}
            </el-button>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <el-button type="primary" @click="close">关闭</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.settings-tabs {
  min-height: 560px;
}

.settings-section {
  display: grid;
  gap: 10px;
}

.settings-section h4 {
  margin: 0;
  color: var(--text);
  font-size: 15px;
}

.settings-section p {
  margin: 0;
  color: var(--text-3);
  font-size: 13px;
  line-height: 1.6;
}

.settings-section .unit-lock-tip {
  color: var(--danger);
}

.settings-section .unit-option-hint {
  color: var(--text-muted, #6b7280);
  font-size: 12px;
  line-height: 1.6;
  margin-top: 4px;
}

.lookup-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.backup-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.danger-section {
  padding: 14px;
  border: 1px solid var(--danger);
  border-radius: var(--radius);
  background: var(--danger-soft);
}

.diagnostic-section {
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #d7e7ff;
  border-radius: var(--radius);
  background: #f7fbff;
}

.settings-audit-pane {
  height: 560px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.settings-audit-pane :deep(.audit-page) {
  min-height: 560px;
  padding: 14px;
}

.settings-audit-pane :deep(.audit-header h2) {
  font-size: 18px;
}

.voucher-rule-toolbar {
  margin-bottom: 12px;
}

.voucher-rule-heading {
  display: flex;
  gap: 8px;
  align-items: center;
}

.voucher-rule-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.voucher-rule-list {
  display: grid;
  gap: 10px;
  max-height: 500px;
  overflow: auto;
  padding-right: 4px;
}

.voucher-rule-empty {
  padding: 18px;
  border: 1px dashed var(--border);
  border-radius: var(--radius);
  color: var(--text-3);
  text-align: center;
}

.voucher-rule-item {
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: #fff;
}

.voucher-rule-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
}

.voucher-rule-title {
  display: grid;
  grid-template-columns: auto auto minmax(180px, 1fr) 96px;
  gap: 8px;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.voucher-rule-row-actions {
  display: flex;
  gap: 4px;
  white-space: nowrap;
}

.voucher-rule-form-item {
  margin-bottom: 8px;
}

.about-panel {
  display: grid;
  gap: 22px;
}

.about-brand {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--border);
}

.about-mark {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 6px;
  background: var(--primary);
  color: #fff;
  font-size: 22px;
  font-weight: 800;
}

.about-brand h2 {
  margin: 0 0 6px;
  color: var(--text);
  font-size: 22px;
}

.about-brand p {
  margin: 0;
  color: var(--text-3);
  font-size: 13px;
}

.about-meta {
  display: grid;
  gap: 12px;
  max-width: 620px;
}

.about-meta > div {
  display: grid;
  grid-template-columns: 110px 1fr;
  gap: 16px;
  align-items: center;
  min-height: 38px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}

.about-meta span {
  color: var(--text-3);
  font-size: 13px;
}

.about-meta strong {
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
}
</style>
