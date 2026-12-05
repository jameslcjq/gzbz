import type { Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

export interface MobileAccount {
  id: string
  username: string
  display_name?: string
  account_status?: string
  binding_status?: string
  capture_count?: number
}

export function isMobileAccountActive(row: MobileAccount) {
  return row.account_status === 'active' && row.binding_status === 'active'
}

export function isMobileAuthError(msg: unknown): boolean {
  const text = String(msg || '')
  return /未配对|登录已失效|Invalid desktop token/i.test(text)
}

export function useMobileInvoices(deps: {
  mobileAuthStatus: {
    paired: boolean
    expired: boolean
    loginName: string
    displayName: string
    schoolCode: string
    schoolName: string
    expiresAt: number
  }
  mobileAuthPendingAction: Ref<'' | 'accounts' | 'pull' | 'recover'>
  mobileAuthForm: { loginName: string; password: string }
  mobileAuthDialogVisible: Ref<boolean>
  mobileAuthSubmitting: Ref<boolean>
  mobileAccountForm: { id: string; username: string; displayName: string; password: string }
  mobileAccountLoading: Ref<boolean>
  mobileAccountDialogVisible: Ref<boolean>
  mobileAccountSaving: Ref<boolean>
  mobileAccounts: Ref<MobileAccount[]>
  mobilePendingItems: Ref<any[]>
  mobileSyncLoading: Ref<boolean>
  mobileRecoverLoading: Ref<boolean>
  mobileImportingId: Ref<string>
  mobileUploadingId: Ref<string>
  enrichMobileItems: (items: any[]) => any[]
  fetchData: () => Promise<void>
  loadBankAccountMap: () => Promise<void>
}) {
  function resetMobileAccountForm() {
    deps.mobileAccountForm.id = ''
    deps.mobileAccountForm.username = ''
    deps.mobileAccountForm.displayName = ''
    deps.mobileAccountForm.password = ''
  }

  async function loadMobileAuthStatus() {
    try {
      const res = await window.api.mobileSync.getAuthStatus()
      if (res.success && res.data) {
        deps.mobileAuthStatus.paired = Boolean(res.data.paired)
        deps.mobileAuthStatus.expired = Boolean(res.data.expired)
        deps.mobileAuthStatus.loginName = res.data.loginName || ''
        deps.mobileAuthStatus.displayName = res.data.displayName || ''
        deps.mobileAuthStatus.schoolCode = res.data.schoolCode || ''
        deps.mobileAuthStatus.schoolName = res.data.schoolName || ''
        deps.mobileAuthStatus.expiresAt = Number(res.data.expiresAt || 0)
      }
    } catch {
      // 忽略状态读取异常
    }
  }

  function openMobileAuthDialog(pendingAction: '' | 'accounts' | 'pull' | 'recover' = '') {
    deps.mobileAuthPendingAction.value = pendingAction
    deps.mobileAuthForm.loginName = deps.mobileAuthStatus.loginName || ''
    deps.mobileAuthForm.password = ''
    deps.mobileAuthDialogVisible.value = true
  }

  async function loadMobileAccounts() {
    deps.mobileAccountLoading.value = true
    try {
      const res = await window.api.mobileSync.listAccounts()
      if (!res.success) {
        ElMessage.error('读取扫码账号失败: ' + res.error)
        if (isMobileAuthError(res.error)) {
          await loadMobileAuthStatus()
          openMobileAuthDialog('accounts')
        }
        return
      }
      deps.mobileAccounts.value = (res.data || []) as MobileAccount[]
    } finally {
      deps.mobileAccountLoading.value = false
    }
  }

  async function syncMobileInvoices(silent = false) {
    deps.mobileSyncLoading.value = true
    try {
      const res = await window.api.mobileSync.pull()
      if (!res.success) {
        if (!silent) {
          ElMessage.error('手机发票同步失败: ' + res.error)
          if (isMobileAuthError(res.error)) {
            await loadMobileAuthStatus()
            openMobileAuthDialog('pull')
          }
        }
        return
      }
      deps.mobilePendingItems.value = deps.enrichMobileItems(res.data?.items || [])
      if ((res.data?.imported || 0) > 0) await deps.fetchData()
      if (!silent) {
        const parts = [
          `拉取 ${res.data?.pulled || 0} 条`,
          `入库 ${res.data?.imported || 0} 条`
        ]
        if (res.data?.mismatched) parts.push(`购方不一致 ${res.data.mismatched} 条`)
        if (res.data?.failed) parts.push(`失败 ${res.data.failed} 条`)
        if (res.data?.ackWarnings) parts.push(`云端回写异常 ${res.data.ackWarnings} 条`)
        ElMessage[res.data?.failed ? 'warning' : 'success'](`扫码发票同步完成，${parts.join('，')}`)
      }
    } finally {
      deps.mobileSyncLoading.value = false
    }
  }

  async function recoverMobileInvoices() {
    deps.mobileRecoverLoading.value = true
    try {
      const res = await window.api.mobileSync.recover()
      if (!res.success) {
        ElMessage.error('云端恢复失败: ' + res.error)
        if (isMobileAuthError(res.error)) {
          await loadMobileAuthStatus()
          openMobileAuthDialog('recover')
        }
        return
      }
      const data = res.data!
      const created = data.imported - data.reusedExisting
      deps.mobilePendingItems.value = deps.enrichMobileItems(data.items || [])
      if (created > 0) await deps.fetchData()
      const parts = [`云端历史记录 ${data.pulled} 条`, `新入库 ${created} 张`]
      if (data.reusedExisting > 0) parts.push(`本地已有跳过 ${data.reusedExisting} 张`)
      if (data.failed > 0) parts.push(`失败 ${data.failed} 张`)
      if (data.ackWarnings > 0) parts.push(`云端回写异常 ${data.ackWarnings} 条`)
      ElMessage[data.failed > 0 ? 'warning' : 'success'](`云端恢复完成，${parts.join('，')}`)
    } catch (error: any) {
      ElMessage.error('云端恢复失败: ' + (error?.message || String(error)))
    } finally {
      deps.mobileRecoverLoading.value = false
    }
  }

  async function submitMobileAuthLogin() {
    const loginName = deps.mobileAuthForm.loginName.trim()
    const password = deps.mobileAuthForm.password
    if (!loginName || !password) {
      ElMessage.warning('请输入服务中台财务账号和密码')
      return
    }
    deps.mobileAuthSubmitting.value = true
    try {
      const res = await window.api.mobileSync.login({ loginName, password })
      if (!res.success) {
        ElMessage.error('配对登录失败: ' + res.error)
        return
      }
      if (res.data) {
        deps.mobileAuthStatus.paired = Boolean(res.data.paired)
        deps.mobileAuthStatus.expired = Boolean(res.data.expired)
        deps.mobileAuthStatus.loginName = res.data.loginName || ''
        deps.mobileAuthStatus.displayName = res.data.displayName || ''
        deps.mobileAuthStatus.schoolCode = res.data.schoolCode || ''
        deps.mobileAuthStatus.schoolName = res.data.schoolName || ''
        deps.mobileAuthStatus.expiresAt = Number(res.data.expiresAt || 0)
      }
      deps.mobileAuthDialogVisible.value = false
      deps.mobileAuthForm.password = ''
      ElMessage.success(`已配对财务账号：${deps.mobileAuthStatus.displayName || deps.mobileAuthStatus.loginName}`)
      const nextAction = deps.mobileAuthPendingAction.value
      deps.mobileAuthPendingAction.value = ''
      if (nextAction === 'accounts') await loadMobileAccounts()
      else if (nextAction === 'pull') await syncMobileInvoices(false)
      else if (nextAction === 'recover') await recoverMobileInvoices()
    } finally {
      deps.mobileAuthSubmitting.value = false
    }
  }

  async function logoutMobileAuth() {
    try {
      await ElMessageBox.confirm('确定退出当前服务中台财务账号配对吗？', '退出配对', {
        type: 'warning',
        confirmButtonText: '退出',
        cancelButtonText: '取消'
      })
      await window.api.mobileSync.logout()
      deps.mobileAuthStatus.paired = false
      deps.mobileAuthStatus.expired = false
      deps.mobileAuthStatus.loginName = ''
      deps.mobileAuthStatus.displayName = ''
      deps.mobileAuthStatus.schoolCode = ''
      deps.mobileAuthStatus.schoolName = ''
      deps.mobileAuthStatus.expiresAt = 0
      deps.mobileAuthDialogVisible.value = false
      ElMessage.success('已退出财务账号配对')
    } catch (error: any) {
      if (error !== 'cancel' && error !== 'close') ElMessage.error(error?.message || String(error))
    }
  }

  async function openMobileAccountDialog() {
    deps.mobileAccountDialogVisible.value = true
    resetMobileAccountForm()
    await loadMobileAuthStatus()
    await loadMobileAccounts()
  }

  function editMobileAccount(row: MobileAccount) {
    deps.mobileAccountForm.id = row.id
    deps.mobileAccountForm.username = row.username || ''
    deps.mobileAccountForm.displayName = row.display_name || ''
    deps.mobileAccountForm.password = ''
  }

  async function saveMobileAccount() {
    const username = deps.mobileAccountForm.username.trim()
    if (!username) {
      ElMessage.warning('请输入手机号')
      return
    }
    if (deps.mobileAccountForm.password && deps.mobileAccountForm.password.length < 6) {
      ElMessage.warning('密码至少 6 位')
      return
    }
    deps.mobileAccountSaving.value = true
    try {
      const res = await window.api.mobileSync.saveAccount({
        id: deps.mobileAccountForm.id || undefined,
        username,
        displayName: deps.mobileAccountForm.displayName.trim(),
        password: deps.mobileAccountForm.password
      })
      if (!res.success) {
        ElMessage.error('保存扫码账号失败: ' + res.error)
        return
      }
      deps.mobileAccounts.value = (res.data || []) as MobileAccount[]
      resetMobileAccountForm()
      ElMessage.success('扫码账号已保存')
    } finally {
      deps.mobileAccountSaving.value = false
    }
  }

  async function resetMobileAccountPassword(row: MobileAccount) {
    try {
      const result = await ElMessageBox.prompt('新密码', '重置密码', {
        inputType: 'password',
        inputValidator: (value) => String(value || '').length >= 6,
        inputErrorMessage: '密码至少 6 位',
        confirmButtonText: '重置',
        cancelButtonText: '取消'
      })
      const res = await window.api.mobileSync.resetAccountPassword({
        accountId: row.id,
        password: String(result.value || '')
      })
      if (!res.success) {
        ElMessage.error('重置密码失败: ' + res.error)
        return
      }
      deps.mobileAccounts.value = (res.data || []) as MobileAccount[]
      ElMessage.success('密码已重置')
    } catch (error: any) {
      if (error !== 'cancel' && error !== 'close') ElMessage.error(error?.message || String(error))
    }
  }

  async function disableMobileAccount(row: MobileAccount) {
    try {
      await ElMessageBox.confirm(`确定解绑 ${row.username} 与本单位吗？`, '解绑扫码账号', {
        type: 'warning',
        confirmButtonText: '解绑',
        cancelButtonText: '取消'
      })
      const res = await window.api.mobileSync.disableAccount(row.id)
      if (!res.success) {
        ElMessage.error('解绑失败: ' + res.error)
        return
      }
      deps.mobileAccounts.value = (res.data || []) as MobileAccount[]
      if (deps.mobileAccountForm.id === row.id) resetMobileAccountForm()
      ElMessage.success('已解绑')
    } catch (error: any) {
      if (error !== 'cancel' && error !== 'close') ElMessage.error(error?.message || String(error))
    }
  }

  async function loadMobilePending() {
    const res = await window.api.mobileSync.listPending()
    if (res.success) {
      deps.mobilePendingItems.value = deps.enrichMobileItems(res.data || [])
    }
  }

  async function importMobileItem(item: any) {
    deps.mobileImportingId.value = item.id
    try {
      const payeeType = item.payeeType === 'advance' ? 'advance' : 'vendor'
      const advancePayeeName = payeeType === 'advance' ? String(item.advancePayeeName || '').trim() : ''
      if (payeeType === 'advance' && !advancePayeeName) {
        ElMessage.warning('个人垫付需要填写垫付人，或切换为直接支付')
        return
      }
      const res = await window.api.mobileSync.importCapture({
        captureId: item.id,
        payeeType,
        advancePayeeName,
        payeeBank: item.payeeBank,
        payeeAccount: item.payeeAccount,
        confirmedTotalAmount: item.confirmedTotalAmount
      })
      if (!res.success) {
        ElMessage.error('写入失败: ' + res.error)
        return
      }
      deps.mobilePendingItems.value = deps.enrichMobileItems(res.data?.items || [])
      await deps.fetchData()
      if (res.data?.ackError) {
        ElMessage.warning(`已写入发票登记 #${res.data.invoiceId}，但云端回写失败：${res.data.ackError}`)
      } else {
        ElMessage.success(`已写入发票登记 #${res.data?.invoiceId}`)
      }
      await deps.loadBankAccountMap()
    } finally {
      deps.mobileImportingId.value = ''
    }
  }

  async function ignoreMobileItem(item: any) {
    const res = await window.api.mobileSync.ignoreCapture(item.id)
    if (!res.success) {
      ElMessage.error('忽略失败: ' + res.error)
      return
    }
    deps.mobilePendingItems.value = deps.enrichMobileItems(res.data?.items || [])
  }

  async function uploadMobileAttachment(item: any) {
    deps.mobileUploadingId.value = item.id
    try {
      const res = await window.api.mobileSync.uploadAttachment(item.id)
      if (!res.success) {
        ElMessage.error('补传失败: ' + res.error)
        return
      }
      if (!res.data?.canceled) {
        deps.mobilePendingItems.value = deps.enrichMobileItems(res.data?.items || [])
        ElMessage.success('附件已上传，入库时会一并归档')
      }
    } finally {
      deps.mobileUploadingId.value = ''
    }
  }

  return {
    resetMobileAccountForm,
    loadMobileAuthStatus,
    openMobileAuthDialog,
    submitMobileAuthLogin,
    logoutMobileAuth,
    loadMobileAccounts,
    openMobileAccountDialog,
    editMobileAccount,
    saveMobileAccount,
    resetMobileAccountPassword,
    disableMobileAccount,
    loadMobilePending,
    syncMobileInvoices,
    recoverMobileInvoices,
    importMobileItem,
    ignoreMobileItem,
    uploadMobileAttachment
  }
}
