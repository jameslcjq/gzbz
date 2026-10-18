import { assertDevelopmentExternalAction } from '../../config/developmentIsolation'
// 报账业务 · 差旅登记集成服务（主进程）。
// 走「授权中心中转」：工资报账软件凭已有授权(license_key)向授权中心拉取本校差旅数据，
// 授权中心再转发差旅系统(travel-web)。客户端无需配置额外令牌。
import { getLicenseServerUrl, getSavedLicenseKey } from '../licenseService'
import type {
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
  assertDevelopmentExternalAction('差旅远程服务')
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

// 登记接收后由本地负责修改和作废，本服务只读取网页登记。

// 这里没有「标记已报销」。差旅系统是登记+打印模式，服务端的状态流转（setStatus /
// markIntegrationReimbursed）在 b76e9d6 就整体关掉了，回写过去只会拿到 500。
// 报账事实由本机的统一批次持有：reimbursement_source_item 的
// (source_type, source_id) 唯一索引挡重复报账，列表按本地批次显示「已报账」。
// 别再把 POST 加回来 —— 除非同时把 travel-web 的服务端实现也做回来。

export async function testTravelIntegration(): Promise<{ ok: boolean; count: number }> {
  const result = await listTravelApplications({})
  return { ok: true, count: result.applications.length }
}
