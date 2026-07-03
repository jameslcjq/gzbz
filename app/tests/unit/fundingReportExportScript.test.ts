import { describe, expect, it, vi } from 'vitest'
import vm from 'node:vm'
import {
  buildFundingReportExportScript,
  buildFundingReportYearSwitchScript
} from '../../src/renderer/src/integration/fundingReportExportScript'

function textResponse(payload: unknown) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  return { text: async () => text }
}

const immediateTimer = (fn: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) => {
  fn(...args)
  return 0
}

function createLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    get length() {
      return store.size
    },
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null
  }
}

describe('funding report export script', () => {
  it('门户报表清单字段改名或嵌套时仍能匹配三张财务报表', async () => {
    let moduleRequest: Record<string, unknown> | null = null
    const fetch = vi.fn(async (url: string, init?: { body?: unknown }) => {
      if (url.includes('/new-framework-engin2/userAcctSets')) return textResponse({ data: [] })
      if (url.includes('/new-framework-engin2/userSession/user')) {
        return textResponse({ status_code: '0000', data: { userId: 'u1', acctSetId: 'a1', acctSetName: '本账套' } })
      }
      if (url.includes('/new-framework-engin2/v1/year/years')) {
        return textResponse({ data: [{ year: 2025, isdefault: 1 }] })
      }
      if (url.includes('/getReportListForQueryNoModelData')) {
        const body = String(init?.body ?? '')
        if (!body.includes('period=0')) return textResponse({ status_code: '0000', data: [] })
        return textResponse({
          status_code: '0000',
          data: {
            records: [
              {
                label: '财务报表',
                children: [
                  { moduleCode: 'R-101', moduleName: '资产负债表', moduleId: 'm101', reportId: 'r101' },
                  { reportCode: '102', reportName: '收入费用表', moduelId: 'm102', report_id: 'r102' },
                  { text: '经费支出明细表', moduel_id: 'm199', id: 'r199' }
                ]
              }
            ]
          }
        })
      }
      if (url.includes('/getModuleAndReportData')) {
        moduleRequest = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        return textResponse({
          status_code: '0000',
          data: [
            { module_name: '资产负债表', modelData: '{"sheets":{"Sheet1":{"data":{"dataTable":{}}}}}', report_data: '[]' },
            { module_name: '收入费用表', modelData: '{"sheets":{"Sheet1":{"data":{"dataTable":{}}}}}', report_data: '[]' },
            { module_name: '经费支出明细表', modelData: '{"sheets":{"Sheet1":{"data":{"dataTable":{}}}}}', report_data: '[]' }
          ]
        })
      }
      return textResponse({ status_code: '0000', data: null })
    })

    const script = buildFundingReportExportScript({ year: 2025 })
    const result = await vm.runInNewContext(script, {
      fetch,
      Date,
      JSON,
      Number,
      String,
      Array,
      setTimeout: immediateTimer,
      clearTimeout
    })

    expect(result.ok).toBe(true)
    expect(result.reports).toHaveLength(3)
    expect(moduleRequest?.moduel_id).toEqual(['m101', 'm102', 'm199'])
    expect(moduleRequest?.report_id).toEqual(['r101', 'r102', 'r199'])
  })

  it('年度切换未确认时不在 finally 里调用 changeYear 还原导致账套清零', async () => {
    const calledUrls: string[] = []
    const fetch = vi.fn(async (url: string) => {
      calledUrls.push(url)
      if (url.includes('/userAcctSets')) return textResponse({ status_code: '0000', data: [] })
      if (url.includes('/userSession/user')) {
        return textResponse({
          status_code: '0000',
          data: { userId: 'u1', userCode: 'u1', acctSetId: 'acct-1', acctSetName: '本账套', busiYear: 2026 }
        })
      }
      if (url.includes('/v1/year/years')) {
        return textResponse({ status_code: '0000', data: [{ year: 2026, isdefault: 1 }, { year: 2025, isdefault: 0 }] })
      }
      if (url.includes('/getReportListForQueryNoModelData')) return textResponse({ status_code: '0000', data: [] })
      return textResponse({ status_code: '0000', data: null })
    })

    const script = buildFundingReportExportScript({ year: 2025 })
    const result = await vm.runInNewContext(script, {
      fetch,
      Date,
      JSON,
      Number,
      String,
      Array,
      setTimeout: immediateTimer,
      clearTimeout
    })

    expect(result.ok).toBe(false)
    expect(calledUrls.some((url) => url.includes('/new-sso/changeYear/2026'))).toBe(false)
    expect(calledUrls.some((url) => url.includes('/sso/changeYear/2026'))).toBe(false)
  })

  it('年度已是目标年度时不触发门户刷新', async () => {
    const reload = vi.fn()
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/userSession/user')) {
        return textResponse({
          status_code: '0000',
          data: { userId: 'u1', acctSetId: 'acct-1', acctSetName: '本账套', busiYear: 2025 }
        })
      }
      if (url.includes('/v1/year/years')) {
        return textResponse({ status_code: '0000', data: [{ year: 2025, isdefault: 1 }] })
      }
      return textResponse({ status_code: '0000', data: null })
    })
    const location = { href: 'http://127.0.0.1/home', reload }
    const script = buildFundingReportYearSwitchScript({ year: 2025 })
    const result = await vm.runInNewContext(script, {
      fetch,
      Date,
      JSON,
      Number,
      String,
      Array,
      setTimeout: immediateTimer,
      console,
      localStorage: createLocalStorage(),
      location,
      document: { title: '门户' },
      window: { location }
    })

    expect(result.ok).toBe(true)
    expect(result.reloadRequired).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('年度不是目标年度时调用门户切年接口并刷新页面', async () => {
    const reload = vi.fn()
    const calledUrls: string[] = []
    const fetch = vi.fn(async (url: string) => {
      calledUrls.push(url)
      if (url.includes('/userSession/user')) {
        return textResponse({
          status_code: '0000',
          data: { userId: 'u1', acctSetId: 'acct-1', acctSetName: '本账套', busiYear: 2026 }
        })
      }
      if (url.includes('/v1/year/years')) {
        return textResponse({ status_code: '0000', data: [{ year: 2026, isdefault: 1 }, { year: 2025, isdefault: 0 }] })
      }
      if (url.includes('GAP_SetYear_Mark')) return textResponse({ status_code: '0000', data: 'ctjsoft' })
      return textResponse({ status_code: '0000', data: null })
    })
    const location = { href: 'http://127.0.0.1/home', reload }
    const script = buildFundingReportYearSwitchScript({ year: 2025 })
    const result = await vm.runInNewContext(script, {
      fetch,
      Date,
      JSON,
      Number,
      String,
      Array,
      setTimeout: immediateTimer,
      console,
      localStorage: createLocalStorage(),
      location,
      document: { title: '门户' },
      window: { location }
    })

    expect(result.ok).toBe(false)
    expect(result.reloadRequired).toBe(true)
    expect(calledUrls.some((url) => url.includes('/new-sso/changeYear/2025'))).toBe(true)
    expect(reload).toHaveBeenCalled()
  })
})
