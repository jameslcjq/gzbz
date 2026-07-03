import { describe, expect, it, vi } from 'vitest'
import vm from 'node:vm'
import {
  buildFundingEducationReportButtonScript,
  buildFundingEducationReportDownloadScript
} from '../../src/renderer/src/integration/fundingEducationReportDownloadScript'

type FakeElement = {
  tagName: string
  value: string
  innerText: string
  textContent: string
  dataset: Record<string, string>
  getAttribute: (name: string) => string | null
  closest: () => null
  dispatchEvent: () => boolean
  focus: () => void
  click: () => void
}

function makeInput(attrs: Record<string, string>, value: string): FakeElement {
  return {
    tagName: 'INPUT',
    value,
    innerText: '',
    textContent: '',
    dataset: {},
    getAttribute: (name: string) => attrs[name] ?? null,
    closest: () => null,
    dispatchEvent: () => true,
    focus: () => {},
    click: () => {}
  }
}

function makeSandbox(options: {
  inputs?: FakeElement[]
  html?: string
  fetch: (url: string, init?: { body?: unknown }) => Promise<unknown>
}) {
  const immediateTimer = (fn: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) => {
    fn(...args)
    return 0
  }
  const location = {
    href: 'https://jyjjxx.moe.edu.cn/j2Controller_2025/goTbbPageTree?mkbh=0101',
    hostname: 'jyjjxx.moe.edu.cn',
    origin: 'https://jyjjxx.moe.edu.cn',
    pathname: '/j2Controller_2025/goTbbPageTree',
    search: ''
  }
  const document = {
    body: { innerText: '', textContent: '' },
    documentElement: { innerHTML: options.html ?? '' },
    querySelectorAll: (selector: string) => (selector.includes('input') ? options.inputs ?? [] : []),
    getElementById: () => null,
    addEventListener: () => {}
  }
  return {
    window: { location, setTimeout: immediateTimer },
    document,
    fetch: options.fetch,
    URL,
    URLSearchParams,
    btoa: (value: string) => Buffer.from(value, 'binary').toString('base64')
  }
}

function textResponse(payload: unknown) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  return {
    ok: true,
    status: 200,
    headers: { get: () => '' },
    text: async () => text,
    arrayBuffer: async () => new ArrayBuffer(0)
  }
}

describe('funding education report download script', () => {
  it('页面只有 JS 拼接源码时不会把 "+dwdm+" 当成单位代码去调导出接口', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/index/goqhnf')) return textResponse('true')
      return {
        ok: true,
        status: 200,
        headers: { get: () => '' },
        text: async () => '',
        arrayBuffer: async () => new ArrayBuffer(0)
      }
    })

    // 模拟基表页面里常见的 URL 拼接脚本：老的 readFromHtml 正则会抓出 "+dwdm+"。
    const html =
      "<script>var url='/expExcel_2025/doExpJb?dwdm='+dwdm+'&DQDM='+dqdm;" +
      'ajax({url:url,\n listeners:{load:function(){}}});</script>'

    const script = buildFundingEducationReportDownloadScript({ targetYear: 2024 })
    const result = await vm.runInNewContext(script, makeSandbox({ html, fetch }))

    expect(result.ok).toBe(false)
    const exportCalls = fetch.mock.calls.filter(([url]) => String(url).includes('/doExpJb'))
    expect(exportCalls).toHaveLength(0)
    expect(String(result.errors)).toContain('录制接口缺少有效的 DWDM')
  })

  it('页面字段齐全时按目标年度调用 expExcel 导出并回传 Excel', async () => {
    let exportUrl = ''
    let exportBody = ''
    const excelBytes = new Uint8Array(2048)
    excelBytes[0] = 0x50
    excelBytes[1] = 0x4b
    const fetch = vi.fn(async (url: string, init?: { body?: unknown }) => {
      if (url.includes('/index/goqhnf')) return textResponse('true')
      if (url.includes('/doExpJb')) {
        exportUrl = url
        exportBody = String(init?.body ?? '')
        return textResponse({ success: true, url: '/exportTmp/abc.xlsx' })
      }
      if (url.includes('/file/excelFileDownload')) {
        return {
          ok: true,
          status: 200,
          headers: {
            get: (name: string) =>
              name.toLowerCase() === 'content-type'
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : null
          },
          text: async () => '',
          arrayBuffer: async () => excelBytes.buffer
        }
      }
      return textResponse('')
    })

    const inputs = [
      makeInput({ name: 'DWDM' }, '3132000257S'),
      makeInput({ name: 'dqdm' }, '321322110'),
      makeInput({ name: 'DWMC' }, '沭阳县扎下初级中学')
    ]

    const script = buildFundingEducationReportDownloadScript({ targetYear: 2024 })
    const result = await vm.runInNewContext(script, makeSandbox({ inputs, fetch }))

    expect(result.ok).toBe(true)
    expect(result.method).toBe('api-expExcel')
    expect(exportUrl).toContain('/expExcel_2024/doExpJb')
    const params = new URLSearchParams(exportBody)
    expect(params.get('dwdm')).toBe('3132000257S')
    expect(params.get('DQDM')).toBe('321322110')
    expect(result.filename).toBe('2024_321322110_3132000257S_沭阳县扎下初级中学.xlsx')
    expect(result.bytes).toBe(2048)
  })
})

type FakeStyledElement = {
  id: string
  type: string
  textContent: string
  title: string
  disabled: boolean
  style: { cssText: string; display: string; opacity: string }
  dataset: Record<string, string>
  parentElement: FakeStyledElement | null
  children: FakeStyledElement[]
  appendChild: (child: FakeStyledElement) => void
  querySelector: () => null
  addEventListener: () => void
  remove: () => void
  click: () => void
}

function makeStyledElement(): FakeStyledElement {
  // 真实 DOM 里给 style.cssText 赋值会同步 style.display，按钮脚本依赖这一点，stub 也要模拟。
  let cssText = ''
  const style = {
    display: '',
    opacity: '',
    get cssText() {
      return cssText
    },
    set cssText(value: string) {
      cssText = value
      const match = /(?:^|;)\s*display\s*:\s*([^;]+)/.exec(value)
      if (match) this.display = match[1].trim()
    }
  }
  const el: FakeStyledElement = {
    id: '',
    type: '',
    textContent: '',
    title: '',
    disabled: false,
    style,
    dataset: {},
    parentElement: null,
    children: [],
    appendChild: (child) => {
      child.parentElement = el
      el.children.push(child)
    },
    querySelector: () => null,
    addEventListener: () => {},
    remove: () => {},
    click: () => {}
  }
  return el
}

function makeButtonSandbox(options: { hasPasswordInput: boolean }) {
  const immediateTimer = (fn: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) => {
    fn(...args)
    return 0
  }
  const created: FakeStyledElement[] = []
  const body = makeStyledElement()
  const window: Record<string, unknown> = {
    location: {
      href: 'https://jyjjxx.moe.edu.cn/index/login_toIndex',
      hostname: 'jyjjxx.moe.edu.cn',
      origin: 'https://jyjjxx.moe.edu.cn',
      pathname: '/index/login_toIndex',
      search: ''
    },
    frames: { length: 0 },
    setTimeout: immediateTimer,
    setInterval: () => 0,
    addEventListener: () => {}
  }
  window.top = window
  const document = {
    body: { ...body, innerText: '', textContent: '' },
    documentElement: { innerHTML: '' },
    createElement: () => {
      const el = makeStyledElement()
      created.push(el)
      return el
    },
    getElementById: () => null,
    querySelector: () => (options.hasPasswordInput ? makeStyledElement() : null),
    querySelectorAll: () => [],
    addEventListener: () => {}
  }
  return {
    sandbox: {
      window,
      document,
      MutationObserver: class {
        observe(): void {}
      },
      console: { info: () => {}, warn: () => {}, error: () => {} }
    },
    created
  }
}

describe('funding education report button script', () => {
  it('登录后的非基表页面也常驻显示按钮，并提示先进入基表页', () => {
    const { sandbox, created } = makeButtonSandbox({ hasPasswordInput: false })
    const script = buildFundingEducationReportButtonScript({ targetYear: 2024 })
    const result = vm.runInNewContext(script, sandbox)

    expect(result.ok).toBe(true)
    expect(result.injected).toBe(true)
    const root = created.find((el) => el.id === 'gzbz-funding-education-download-root')
    expect(root?.style.display).toBe('flex')
    const status = created.find((el) => el.dataset.gzbzFundingStatus === '1')
    expect(status?.textContent).toContain('基表录入与查询')
  })

  it('登录页（有密码框）不显示按钮', () => {
    const { sandbox, created } = makeButtonSandbox({ hasPasswordInput: true })
    const script = buildFundingEducationReportButtonScript({ targetYear: 2024 })
    const result = vm.runInNewContext(script, sandbox)

    expect(result.ok).toBe(true)
    expect(result.injected).toBe(false)
    const root = created.find((el) => el.id === 'gzbz-funding-education-download-root')
    expect(root?.style.display).toBe('none')
  })
})
