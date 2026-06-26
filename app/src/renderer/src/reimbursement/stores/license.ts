import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { LicenseStatus } from '~/types/ipc'

const DEFAULT_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000

export const useLicenseStore = defineStore('license', () => {
  const valid = ref(false)
  const source = ref<'online' | 'offline' | 'cache' | ''>('')
  const licenseKey = ref('')
  const productName = ref('')
  const customerName = ref('')
  const plan = ref('')
  const expiresAt = ref('')
  const seats = ref(0)
  const usedSeats = ref(0)
  const reason = ref('')
  const message = ref('')
  const cached = ref(false)
  const deviceId = ref('')
  const checking = ref(false)
  const initialized = ref(false)
  const lastCheckedAt = ref('')

  function applyStatus(status?: LicenseStatus) {
    const next = status || { valid: false, reason: 'not_found' }
    valid.value = !!next.valid
    source.value = next.source || ''
    licenseKey.value = next.license_key || ''
    productName.value = next.product_name || ''
    customerName.value = next.customer_name || ''
    plan.value = next.plan || ''
    expiresAt.value = next.expires_at || ''
    seats.value = next.seats || 0
    usedSeats.value = next.used_seats || 0
    reason.value = next.reason || ''
    message.value = next.message || ''
    cached.value = !!next.cached
    deviceId.value = next.device_id || ''
    initialized.value = true
    lastCheckedAt.value = next.checkedAt || new Date().toISOString()
  }

  async function loadCachedStatus() {
    try {
      const res = await window.api.license.status()
      if (res.success) {
        applyStatus(res.data)
      } else {
        applyStatus({ valid: false, reason: 'not_found', message: res.error })
      }
    } catch (error: any) {
      applyStatus({ valid: false, reason: 'network_error', message: error?.message })
    }
  }

  async function checkLicense(inputLicenseKey?: string) {
    checking.value = true
    try {
      const res = await window.api.license.check(inputLicenseKey)
      if (res.success) {
        applyStatus(res.data)
      } else {
        applyStatus({ valid: false, reason: 'network_error', message: res.error })
      }
    } catch (error: any) {
      applyStatus({ valid: false, reason: 'network_error', message: error?.message })
    } finally {
      checking.value = false
    }
  }

  async function claimTrial(customerName: string, customerCode?: string) {
    const normalizedName = String(customerName || '').trim()
    if (!normalizedName) return false

    checking.value = true
    try {
      const res = await window.api.license.claimTrial(normalizedName, customerCode)
      if (res.success) {
        applyStatus(res.data)
        return !!res.data?.valid
      }
      applyStatus({ valid: false, reason: 'network_error', message: res.error })
      return false
    } catch (error: any) {
      applyStatus({ valid: false, reason: 'network_error', message: error?.message })
      return false
    } finally {
      checking.value = false
    }
  }

  async function refreshIfNeeded(maxAgeMs = DEFAULT_REFRESH_INTERVAL_MS) {
    if (!initialized.value) {
      await loadCachedStatus()
    }

    const last = lastCheckedAt.value ? new Date(lastCheckedAt.value).getTime() : 0
    const stale = !last || Number.isNaN(last) || Date.now() - last >= maxAgeMs
    if (!valid.value || cached.value || stale) {
      await checkLicense()
    }
  }

  async function syncStatus(options: { force?: boolean; maxAgeMs?: number } = {}) {
    await loadCachedStatus()
    if (options.force) {
      await checkLicense()
      return
    }
    await refreshIfNeeded(options.maxAgeMs)
  }

  return {
    valid,
    source,
    licenseKey,
    productName,
    customerName,
    plan,
    expiresAt,
    seats,
    usedSeats,
    reason,
    message,
    cached,
    deviceId,
    checking,
    initialized,
    lastCheckedAt,
    applyStatus,
    loadCachedStatus,
    checkLicense,
    claimTrial,
    refreshIfNeeded,
    syncStatus,
  }
})
