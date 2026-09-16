import { getLicenseState } from '../licenseService'
import type {
  TravelApplication,
  TravelApplicationListResult,
  TravelIntegrationStatus,
  TravelListQuery
} from '../../../shared/travelReimbursement'

function requireLicenseKey(): string {
  const state = getLicenseState()
  const licenseKey = String(state?.license?.licenseKey || '').trim()
  if (!licenseKey) throw new Error('未检测到有效授权，请先激活工资报账授权')
  return licenseKey
}

function requireCenterUrl(): string {
  const state = getLicenseState()
  const centerUrl = String(state?.centerUrl || '').trim().replace(/\/+$/, '')
  if (!centerUrl) throw new Error('授权中心地址不可用')
  return centerUrl
}

async function callCenter<T>(path: string, init?: { method?: string; body?: any }): Promise<T> {
  const url = `${requireCenterUrl()}/api/client${path}`
  const response = await fetch(url, {
    method: init?.method || 'GET',
    headers: {
      'content-type': 'application/json'
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body)
  })
  const payload = await response.json().catch(() => null) as any
  if (!response.ok || !payload?.success) {
    throw new Error(String(payload?.message || payload?.error || `请求失败(${response.status})`))
  }
  return payload.data as T
}

export function getTravelIntegrationStatus(): TravelIntegrationStatus {
  const state = getLicenseState()
  return {
    centerUrl: String(state?.centerUrl || ''),
    licensed: Boolean(String(state?.license?.licenseKey || '').trim())
  }
}

export async function testTravelIntegration(): Promise<{ ok: boolean; count: number }> {
  const result = await listTravelApplications({})
  return { ok: true, count: result.applications.length }
}

export async function listTravelApplications(query: TravelListQuery = {}): Promise<TravelApplicationListResult> {
  const licenseKey = requireLicenseKey()
  const params = new URLSearchParams()
  params.set('license_key', licenseKey)
  if (query.status) params.set('status', query.status)
  if (query.month) params.set('month', query.month)
  if (query.keyword) params.set('keyword', query.keyword)
  const result = await callCenter<TravelApplicationListResult>(
    `/travel/applications?${params.toString()}`
  )
  return {
    applications: Array.isArray(result?.applications) ? result.applications : [],
    settingsBySchool: result?.settingsBySchool || {}
  }
}

export async function markTravelReimbursed(id: number, batchNo?: string): Promise<TravelApplication> {
  if (!Number.isFinite(Number(id))) throw new Error('差旅登记编号无效')
  const licenseKey = requireLicenseKey()
  return callCenter<TravelApplication>(`/travel/applications/${Number(id)}/reimbursed`, {
    method: 'POST',
    body: { license_key: licenseKey, batch_no: batchNo || '' }
  })
}
