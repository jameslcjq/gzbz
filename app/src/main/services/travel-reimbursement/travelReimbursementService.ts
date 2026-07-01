// 报账业务 · 差旅审批集成服务（主进程）。
// 走「授权中心中转」：工资报账软件凭已有授权(license_key)向授权中心拉取本校已审批差旅数据，
// 授权中心再携共享令牌内网转发差旅系统(travel-web)。客户端无需配置任何令牌。
import { getLicenseServerUrl, getSavedLicenseKey } from '../licenseService'
import type {
  TravelApplication,
  TravelApplicationListResult,
  TravelIntegrationStatus,
  TravelListQuery
} from '../../../shared/travelReimbursement'

function centerBase(): string {
  return getLicenseServerUrl().replace(/\/+$/, '')
}

export function getTravelIntegrationStatus(): TravelIntegrationStatus {
  return {
    centerUrl: centerBase(),
    licensed: Boolean(getSavedLicenseKey())
  }
}

function requireLicenseKey(): string {
  const key = getSavedLicenseKey()
  if (!key) {
    throw new Error('未检测到有效授权，请先在「授权」页激活工资报账授权后再使用差旅报账')
  }
  return key
}

async function callCenter<T>(
  path: string,
  init: { method?: string; body?: Record<string, unknown> } = {}
): Promise<T> {
  const licenseKey = requireLicenseKey()
  const url = `${centerBase()}${path}`
  let response: Response
  try {
    response = await fetch(url, {
      method: init.method || 'GET',
      headers: {
        'X-License-Key': licenseKey,
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {})
      },
      body: init.body ? JSON.stringify({ ...init.body, license_key: licenseKey }) : undefined
    })
  } catch (error) {
    throw new Error(`无法连接授权中心（${centerBase()}）：${(error as Error).message}`)
  }
  const data = (await response.json().catch(() => null)) as
    | { success?: boolean; error?: string; data?: T }
    | null
  if (!response.ok || !data?.success) {
    throw new Error(data?.error || `授权中心返回错误：HTTP ${response.status}`)
  }
  return data.data as T
}

export async function listTravelApplications(
  query: TravelListQuery = {}
): Promise<TravelApplicationListResult> {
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

export async function markTravelReimbursed(
  id: number,
  batchNo?: string
): Promise<TravelApplication> {
  if (!Number.isFinite(Number(id))) throw new Error('差旅申请编号无效')
  return callCenter<TravelApplication>(`/travel/applications/${Number(id)}/reimbursed`, {
    method: 'POST',
    body: { batch_no: batchNo || '' }
  })
}

// 连通性测试：拉取一次已审批列表，验证授权与中心中转是否可用。
export async function testTravelIntegration(): Promise<{ ok: boolean; count: number }> {
  const result = await listTravelApplications({ status: 'approved' })
  return { ok: true, count: result.applications.length }
}
