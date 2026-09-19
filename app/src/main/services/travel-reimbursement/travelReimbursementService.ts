// 报账业务 · 差旅登记集成服务（主进程）。
// 走「授权中心中转」：工资报账软件凭已有授权(license_key)向授权中心拉取本校差旅数据，
// 授权中心再转发差旅系统(travel-web)。客户端无需配置额外令牌。
import { getLicenseServerUrl, getSavedLicenseKey } from '../licenseService'
import type {
  TravelApplicationDeleteResult,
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
    | { success?: boolean; error?: string; message?: string; data?: T }
    | null
  if (!response.ok || !data?.success) {
    throw new Error(data?.error || data?.message || `授权中心返回错误：HTTP ${response.status}`)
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

/**
 * 删除一条登记错了的差旅。
 *
 * 主本在 travel-web，本地只是投影，所以「删除」只能发到服务端去：本地删了没有意义，
 * 下次刷新又回来。服务端做的是软删除（deleted_at），网页列表和集成拉取一起当它不存在，
 * 误删还能捞回来。
 *
 * 这是本客户端对差旅系统唯一的写操作 —— 下面那段「别再把 POST 加回来」说的是状态回写
 * （提交、审批、退回、标记已报销这四个在 b76e9d6 整体关掉了，发过去只会拿到 500）。
 * 删除走的是另一条路：集成接口的 DELETE，服务端还按 school_code 校验归属。两者不冲突。
 */
export async function deleteTravelApplication(id: number): Promise<TravelApplicationDeleteResult> {
  const applicationId = Number(id)
  if (!Number.isSafeInteger(applicationId) || applicationId <= 0) {
    throw new Error('差旅登记编号无效')
  }
  const licenseKey = requireLicenseKey()
  const params = new URLSearchParams()
  params.set('license_key', licenseKey)
  return callCenter<TravelApplicationDeleteResult>(
    `/travel/applications/${applicationId}?${params.toString()}`,
    { method: 'DELETE' }
  )
}

// 这里没有「标记已报销」。差旅系统是登记+打印模式，服务端的状态流转（setStatus /
// markIntegrationReimbursed）在 b76e9d6 就整体关掉了，回写过去只会拿到 500。
// 报账事实由本机的统一批次持有：reimbursement_source_item 的
// (source_type, source_id) 唯一索引挡重复报账，列表按本地批次显示「已报账」。
// 别再把 POST 加回来 —— 除非同时把 travel-web 的服务端实现也做回来。

export async function testTravelIntegration(): Promise<{ ok: boolean; count: number }> {
  const result = await listTravelApplications({})
  return { ok: true, count: result.applications.length }
}
