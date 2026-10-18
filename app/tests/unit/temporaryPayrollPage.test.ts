import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import * as Vue from 'vue'
import type { Component, App as VueApp } from 'vue'
import type { ImportWatcherStatus } from '../../src/shared/types'
import type { GetTemporaryPayrollLedgerInput, SaveTemporaryPayrollLedgerInput } from '../../src/shared/temporaryPayrollLedger'
import type { TemporaryPayrollReportRequest } from '../../src/shared/temporaryPayrollReport'
import type { TemporaryPayrollImportPreview } from '../../src/shared/temporaryPayroll'
import * as presentation from '../../src/renderer/src/temporary-payroll/temporaryPayrollPresentation'
import * as syncRefresh from '../../src/renderer/src/syncDataRefresh'
import * as reportPrintSettings from '../../src/shared/reportPrintSettings'
import * as printSettingsHelpers from '../../src/renderer/src/printing/printSettings'
import { temporaryLedger, temporaryLedgerRow } from '../fixtures/temporaryPayrollLedger'

/**
 * 编译实际 SFC 并挂载到 Vue 的内存 renderer；Element Plus 只替换其 DOM 外壳。
 * 按真实模板事件操作页面，业务状态、金额计算、异步读取及保存函数均来自生产组件。
 * 不连接 Electron、真实数据库或打印机。
 */
type HostNode = {
  type: string
  text: string
  props: Record<string, unknown>
  children: HostNode[]
  parent: HostNode | null
  style: Record<string, unknown>
}
const node = (type: string, text = ''): HostNode => ({ type, text, props: {}, children: [], parent: null, style: {} })
const message = { error: vi.fn(), warning: vi.fn(), success: vi.fn() }
const messageBox = { confirm: vi.fn(), alert: vi.fn() }
let Page: Component
let mountedApp: VueApp | undefined
let root: HostNode
let page: { confirmLeave(): Promise<boolean>; hasUnsavedChanges: boolean }
let pageProps: { active: boolean; canEdit: boolean; canExport: boolean; refreshKey: number; importWatcher: ImportWatcherStatus | null }

let serverPeriod = '2026-10'

function apiDouble() {
  return {
    listTemporaryPayrollLedgerPeriods: vi.fn(async () => []),
    getTemporaryPayrollLedger: vi.fn(async (request: GetTemporaryPayrollLedgerInput) => temporaryLedger(
      request.period ?? serverPeriod, [temporaryLedgerRow()],
      request.version === 1 ? { importVersion: 1, isCurrent: false, readOnlyReason: '保留的旧版本，只读。' } : {}
    )),
    saveTemporaryPayrollLedger: vi.fn(async (request: SaveTemporaryPayrollLedgerInput) => temporaryLedger(
      request.period, request.rows.map((row) => temporaryLedgerRow(row)),
      { importVersion: request.expectedVersion + 1, funding: request.funding, remark: request.remark ?? '' }
    )),
    getTemporaryPayrollReportHtml: vi.fn(async (request: TemporaryPayrollReportRequest) => ({
      period: request.period, version: request.version, includeEmployer: request.includeEmployer ?? false,
      outputId: 0, historical: request.requireCurrent === false, warnings: [],
      html: '<html><body>虚构工资预览 ' + request.period + ' 单位栏=' + String(request.includeEmployer) + '</body></html>'
    })),
    exportTemporaryPayrollReportExcel: vi.fn(async (request: TemporaryPayrollReportRequest) => ({
      ...request, includeEmployer: request.includeEmployer ?? false, outputId: 1,
      historical: request.requireCurrent === false, warnings: [], filePath: '/tmp/synthetic-temporary-payroll.xlsx'
    })),
    exportTemporaryPayrollReportPdf: vi.fn(async (request: TemporaryPayrollReportRequest) => ({
      ...request, includeEmployer: request.includeEmployer ?? false, outputId: 2,
      historical: request.requireCurrent === false, warnings: [], filePath: '/tmp/synthetic-temporary-payroll.pdf'
    })),
    printTemporaryPayrollReport: vi.fn(async (request: TemporaryPayrollReportRequest) => ({
      ...request, includeEmployer: request.includeEmployer ?? false, outputId: 3,
      historical: request.requireCurrent === false, warnings: [], cancelled: false
    })),
    listPrinters: vi.fn(async () => []),
    getMonthlyPayrollPrintSettings: vi.fn(async () => ({
      reportPrinterName: '', reportOffsetX: 3, reportScale: 100, voucherPrinterName: '',
      voucherOffsetX: 10, voucherOffsetY: 10, temporaryPayrollPrinterName: '', temporaryPayrollPaper: 'a4' as const,
      printProfileVersion: 1 as const, reportProfiles: {}
    })),
    setMonthlyPayrollPrintSettings: vi.fn(async (patch) => ({
      ...(await api.getMonthlyPayrollPrintSettings()), ...patch
    })),
    openLocalPath: vi.fn(async () => ''),
    previewTemporaryPayrollImport: vi.fn(async (_file: string, period: string) => ({
      period, unitName: '虚构单位', preparedBy: '', existingVersion: 2, hasManualEdits: true,
      sourceContentHash: 'synthetic-bound-preview', personDifferences: [{
        name: '虚构被移除人员', idCard: 'TEST-REMOVED', kind: 'removed', changes: []
      }],
      existingPeopleCount: 2, rowCount: 1, peopleCount: 1, skippedBlankRows: 0,
      grossPay: 1000, deductionTotal: 100, netPay: 900, employerTotal: 200, personalTax: 10,
      addedPeople: [], removedPeople: ['虚构被移除人员'], rowsWithoutIdCard: 0, warnings: [], blockers: [], issues: []
    } satisfies TemporaryPayrollImportPreview)),
    commitTemporaryPayrollImport: vi.fn(async (_file: string, period: string, _options: unknown) => ({
      period, importVersion: 3, rowCount: 1, peopleCount: 1, replacedVersion: 2
    }))
  }
}
let api: ReturnType<typeof apiDouble>

const renderer = Vue.createRenderer<HostNode, HostNode>({
  createElement: (tag) => node(tag),
  createText: (value) => node('#text', value),
  createComment: (value) => node('#comment', value),
  setText: (target, value) => { target.text = value },
  setElementText: (target, value) => { target.text = value; target.children = [] },
  patchProp: (target, key, _previous, next) => { target.props[key] = next },
  parentNode: (target) => target.parent,
  nextSibling: (target) => target.parent?.children[target.parent.children.indexOf(target) + 1] ?? null,
  insert: (child, parent, anchor = null) => {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
    const index = anchor ? parent.children.indexOf(anchor) : -1
    if (index < 0) parent.children.push(child)
    else parent.children.splice(index, 0, child)
    child.parent = parent
  },
  remove: (target) => {
    if (target.parent) target.parent.children.splice(target.parent.children.indexOf(target), 1)
    target.parent = null
  }
})

function shell(name: string): Component {
  return Vue.defineComponent({
    name, inheritAttrs: false, props: ['modelValue'],
    setup(props, { attrs, slots }) {
      return () => Vue.h(name, { ...attrs, modelValue: props.modelValue }, [
        ...(slots.default?.({}) ?? []), ...(slots.footer?.({}) ?? [])
      ])
    }
  })
}

const DialogShell = Vue.defineComponent({
  inheritAttrs: false, props: ['modelValue'],
  setup(props, { attrs, slots }) {
    return () => Vue.h('el-dialog', { ...attrs, modelValue: props.modelValue },
      props.modelValue ? [...(slots.default?.({}) ?? []), ...(slots.footer?.({}) ?? [])] : []
    )
  }
})
const TableShell = Vue.defineComponent({
  inheritAttrs: false,
  setup(_props, { attrs, slots }) {
    Vue.provide('test-table-rows', () => attrs.data as Record<string, unknown>[])
    return () => Vue.h('el-table', { ...attrs }, slots.default?.({}))
  }
})
const ColumnShell = Vue.defineComponent({
  inheritAttrs: false, props: ['label', 'prop', 'type'],
  setup(props, { attrs, slots }) {
    const getRows = Vue.inject<() => Record<string, unknown>[]>('test-table-rows', () => [])
    return () => {
      const grouping = ['工资收入', '个人代扣', '单位承担（不扣个人实发）'].includes(props.label)
      const body = grouping ? slots.default?.({}) : getRows().flatMap((row) =>
        slots.default ? slots.default({ row }) : [String(row[props.prop] ?? '')]
      )
      return Vue.h('el-table-column', { ...attrs, label: props.label, prop: props.prop }, body)
    }
  }
})

beforeAll(() => {
  const filename = resolve(process.cwd(), 'src/renderer/src/components/TemporaryPayrollPage.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  const script = compileScript(descriptor, { id: 'temporary-payroll-mounted-test', inlineTemplate: true })
  const compiled = ts.transpileModule(script.content, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText
  const exports: Record<string, unknown> = {}
  const requireForPage = (name: string): unknown => {
    if (name === 'vue') return Vue
    if (name === 'element-plus') return { ElMessage: message, ElMessageBox: messageBox }
    if (name === '@element-plus/icons-vue') return {}
    if (name === '../syncDataRefresh') return syncRefresh
    if (name === '@shared/reportPrintSettings') return reportPrintSettings
    if (name === '../printing/printSettings') return printSettingsHelpers
    if (name === './SystemPrintFontSelect.vue') return { default: shell('system-print-font-select') }
    if (name === '../temporary-payroll/temporaryPayrollPresentation') return presentation
    throw new Error('Unexpected runtime dependency in actual page: ' + name)
  }
  new Function('require', 'exports', compiled)(requireForPage, exports)
  Page = exports.default as Component
})

beforeEach(() => {
  serverPeriod = '2026-10'
  api = apiDouble()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-17T10:00:00Z'))
  for (const mock of Object.values(message)) mock.mockReset()
  messageBox.confirm.mockReset().mockResolvedValue('confirm')
  messageBox.alert.mockReset().mockResolvedValue('confirm')
  vi.stubGlobal('window', { salaryApi: api, addEventListener: vi.fn(), removeEventListener: vi.fn() })
})

afterEach(() => {
  mountedApp?.unmount()
  mountedApp = undefined
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) { await Promise.resolve(); await Vue.nextTick() }
}

async function mountPage(overrides: Partial<typeof pageProps> = {}): Promise<void> {
  pageProps = Vue.reactive({ active: true, canEdit: true, canExport: true, refreshKey: 0, importWatcher: null, ...overrides })
  const child = Vue.ref<typeof page>()
  const wrapper = Vue.defineComponent({ setup: () => () => Vue.h(Page, { ...pageProps, ref: child }) })
  root = node('root')
  mountedApp = renderer.createApp(wrapper)
  for (const name of [
    'el-tag', 'el-date-picker', 'el-select', 'el-option', 'el-alert', 'el-input', 'el-button', 'el-checkbox',
    'el-collapse', 'el-collapse-item', 'el-form', 'el-form-item', 'el-input-number', 'el-empty'
  ]) mountedApp.component(name, shell(name))
  mountedApp.component('el-dialog', DialogShell)
  mountedApp.component('el-table', TableShell)
  mountedApp.component('el-table-column', ColumnShell)
  mountedApp.directive('loading', {})
  mountedApp.mount(root)
  await settle()
  page = child.value!
}

function nodes(target: HostNode = root): HostNode[] {
  return [target, ...target.children.flatMap((child) => nodes(child))]
}
function byTestId(id: string): HostNode {
  const result = nodes().find((candidate) => candidate.props['data-testid'] === id)
  if (!result) throw new Error('Missing actual rendered control ' + id)
  return result
}
function textOf(target: HostNode = root): string {
  return [target.text, ...target.children.map(textOf)].join(' ')
}
function invoke(id: string, event: string, value?: unknown): unknown {
  const handler = byTestId(id).props[event]
  if (typeof handler !== 'function') throw new Error('Missing rendered handler ' + id + ' / ' + event)
  return handler(value)
}
async function action(id: string, event = 'onClick', value?: unknown): Promise<void> {
  await invoke(id, event, value)
  await settle()
}
async function editBasicSalary(amount: number): Promise<void> {
  await action('ledger-edit-1')
  await action('amount-earnings-basicSalary', 'onUpdate:modelValue', amount)
  await action('editor-apply')
}

describe('临时工资页面实际挂载交互', () => {
  it('R-GZ-20261017-WF: 使用正式工资期间而不是电脑自然月，并移除手工月份/版本控件', async () => {
    serverPeriod = '2026-08'
    await mountPage()
    expect(api.getTemporaryPayrollLedger).toHaveBeenCalledWith({})
    expect(textOf(byTestId('ledger-current-period'))).toContain('2026-08')
    for (const id of ['ledger-month', 'ledger-saved-month', 'ledger-version']) {
      expect(nodes().some(entry => entry.props['data-testid'] === id)).toBe(false)
    }
    expect(textOf(byTestId('ledger-save'))).toContain('保存当前工资')
    expect(textOf()).not.toContain('尚未保存')
    await editBasicSalary(1200)
    await action('ledger-save')
    await action('ledger-confirm-save')
    expect(api.saveTemporaryPayrollLedger.mock.calls[0][0].period).toBe('2026-08')
  })

  it('R-GZ-20261017-WF: 无法确定正式工资月份时显示错误，不使用自然月创建空台账', async () => {
    api.getTemporaryPayrollLedger.mockRejectedValueOnce(new Error('三张工资表里没有数据，无法判断当前月份。'))
    await mountPage()
    expect(nodes().some(entry => String(entry.props.title).includes('无法判断当前月份'))).toBe(true)
    expect(byTestId('ledger-save').props.disabled).toBe(true)
    expect(api.saveTemporaryPayrollLedger).not.toHaveBeenCalled()
  })

  it('读取当前月、分组展示单位七项，完整全月合计不减单位承担', async () => {
    await mountPage()
    expect(api.getTemporaryPayrollLedger).toHaveBeenCalledWith({})
    expect(textOf(byTestId('ledger-current-period'))).toContain('2026-10')
    const headers = nodes().filter((candidate) => candidate.type === 'el-table-column').map((candidate) => candidate.props.label)
    for (const label of ['工资收入', '个人代扣', '实发工资', '养老单位', '基本医疗单位', '大额医疗单位', '失业单位', '工伤单位', '生育单位', '公积金单位', '单位承担合计']) expect(headers).toContain(label)
    const totals = textOf(byTestId('ledger-month-totals'))
    expect(totals).toContain('全月合计')
    expect(totals).toContain('900.00')
    expect(totals).toContain('200.00')
  })

  it('编辑完整档案后预览再保存，保留已存资金、覆盖未知和银行前导零', async () => {
    // R-GZ-20261018-TEMP-UI: removed funding controls must not erase previously saved values.
    const saved = temporaryLedger()
    saved.funding.salary.fundNature = '虚构资金'
    api.getTemporaryPayrollLedger.mockResolvedValue(saved)
    await mountPage()
    await editBasicSalary(1200)
    await action('ledger-save')
    expect(textOf(byTestId('ledger-save-preview'))).toContain('基本工资')
    expect(textOf(byTestId('ledger-save-preview'))).toContain('1,200.00')
    await action('ledger-confirm-save')
    expect(api.saveTemporaryPayrollLedger).toHaveBeenCalledTimes(1)
    const request = api.saveTemporaryPayrollLedger.mock.calls[0][0]
    expect(request).toMatchObject({
      period: '2026-10', expectedVersion: 2,
      funding: { salary: { fundNature: '虚构资金', budgetProject: '', paymentChannel: '' } }
    })
    expect(request.rows[0]).toMatchObject({
      earnings: { basicSalary: 1200 }, bankAccount: '0000123456', bankName: '虚构测试银行',
      jobTitle: '服务岗位', businessType: '临时工资', taxIncomeCategory: '工资薪金',
      coverage: { unemployment: null, injury: false }, bases: { unemployment: null, injury: 0 }
    })
    expect(page.hasUnsavedChanges).toBe(false)
  })

  it('清空金额保存null，明确填写0另行保存', async () => {
    await mountPage()
    await action('ledger-edit-1')
    await action('amount-employerInsurance-medical-large', 'onUpdate:modelValue', undefined)
    await action('amount-otherDeductions-otherDeduction', 'onUpdate:modelValue', 0)
    await action('editor-apply')
    expect(textOf(byTestId('ledger-month-totals'))).toContain('已填小计')
    await action('ledger-save')
    await action('ledger-confirm-save')
    const row = api.saveTemporaryPayrollLedger.mock.calls[0][0].rows[0]
    expect(row.employerInsurance['medical-large']).toBeNull()
    expect(row.otherDeductions.otherDeduction).toBe(0)
  })

  it('保存并发失败保留编辑与确认窗口，取消离开不会丢失草稿', async () => {
    api.saveTemporaryPayrollLedger.mockRejectedValueOnce(new Error('本月已经更新，请重新核对。'))
    await mountPage()
    await editBasicSalary(1300)
    await action('ledger-save')
    await action('ledger-confirm-save')
    expect(page.hasUnsavedChanges).toBe(true)
    expect(byTestId('ledger-save-preview').props.modelValue).toBe(true)
    expect(nodes().some((entry) => String(entry.props.title).includes('编辑已保留'))).toBe(true)
    expect(textOf(byTestId('ledger-month-totals'))).toContain('1,300.00')
    messageBox.confirm.mockRejectedValueOnce('cancel')
    expect(await page.confirmLeave()).toBe(false)
    expect(page.hasUnsavedChanges).toBe(true)
    expect(textOf(byTestId('ledger-month-totals'))).toContain('1,300.00')
  })

  it('R-GZ-20261017-WF: 重新读取先确认未保存内容，取消保留，确认后跟随服务端当前月份', async () => {
    await mountPage()
    await editBasicSalary(1500)
    messageBox.confirm.mockRejectedValueOnce('cancel')
    serverPeriod = '2026-11'
    await action('ledger-refresh')
    expect(textOf(byTestId('ledger-current-period'))).toContain('2026-10')
    expect(api.getTemporaryPayrollLedger).toHaveBeenCalledTimes(1)
    serverPeriod = '2026-11'
    await action('ledger-refresh')
    expect(api.getTemporaryPayrollLedger).toHaveBeenLastCalledWith({})
    expect(textOf(byTestId('ledger-current-period'))).toContain('2026-11')
    expect(page.hasUnsavedChanges).toBe(false)
  })

  it('R-GZ-20261017-WF: 快速刷新当前工资，较早请求迟到不能覆盖新月', async () => {
    await mountPage()
    let resolveNovember!: (value: ReturnType<typeof temporaryLedger>) => void
    api.getTemporaryPayrollLedger.mockImplementation((request) => serverPeriod === '2026-11'
      ? new Promise((resolveValue) => { resolveNovember = resolveValue })
      : Promise.resolve(temporaryLedger(request.period ?? serverPeriod, [temporaryLedgerRow({ name: '十二月虚构人员' })])))
    serverPeriod = '2026-11'
    const pending = invoke('ledger-refresh', 'onClick')
    await settle()
    serverPeriod = '2026-12'
    await action('ledger-refresh')
    resolveNovember(temporaryLedger('2026-11', [temporaryLedgerRow({ name: '十一月迟到人员' })]))
    await pending
    await settle()
    expect(textOf(byTestId('ledger-current-period'))).toContain('2026-12')
    expect((byTestId('ledger-table').props.data as { name: string }[]).map((row) => row.name)).toEqual(['十二月虚构人员'])
  })

  it('搜索只改展示与筛选合计，不改全月或输出范围', async () => {
    api.getTemporaryPayrollLedger.mockImplementation(async (request) => temporaryLedger(request.period ?? serverPeriod, [
      temporaryLedgerRow(), temporaryLedgerRow({ rowIndex: 2, name: '虚构人员乙', idCard: 'TEST-2', department: '另一部门' })
    ]))
    await mountPage()
    await action('ledger-search', 'onUpdate:modelValue', '部门甲')
    expect((byTestId('ledger-table').props.data as unknown[])).toHaveLength(1)
    expect(textOf(byTestId('ledger-filtered-totals'))).toContain('900.00')
    expect(textOf(byTestId('ledger-month-totals'))).toContain('1,800.00')
    await action('ledger-preview')
    expect(api.getTemporaryPayrollReportHtml.mock.calls[0][0]).not.toHaveProperty('keyword')
    expect(textOf(byTestId('ledger-output-dialog'))).toContain('搜索不会缩减全月输出')
  })

  it('服务端只读快照仍保留查看与输出保护，不冒充当前版本', async () => {
    api.getTemporaryPayrollLedger.mockResolvedValueOnce(temporaryLedger(serverPeriod, [temporaryLedgerRow()], {
      importVersion: 1, isCurrent: false, readOnlyReason: '保留的旧版本，只读。'
    }))
    await mountPage()
    expect(byTestId('ledger-add').props.disabled).toBe(true)
    expect(byTestId('ledger-save').props.disabled).toBe(true)
    expect(byTestId('ledger-import').props.disabled).toBe(true)
    await action('ledger-edit-1')
    expect(byTestId('ledger-editor-form').props.disabled).toBe(true)
    expect(byTestId('person-bankAccount').props.modelValue).toBe('0000123456')
    expect(byTestId('coverage-unemployment').props.modelValue).toBe('unknown')
    expect(byTestId('base-injury').props.modelValue).toBe(0)
    await invoke('ledger-editor', 'onUpdate:modelValue', false)
    await settle()
    await action('ledger-preview')
    expect(api.getTemporaryPayrollReportHtml).toHaveBeenLastCalledWith({
      period: '2026-10', version: 1, includeEmployer: false, requireCurrent: false,
      paper: 'a4', layout: { scalePercent: 100, fontFamily: '', offsetXmm: 0, offsetYmm: 0 }
    })
  })

  it('HTML默认隐藏单位，开关后预览/Excel/PDF/纸质同参数，iframe禁脚本', async () => {
    await mountPage()
    await action('ledger-preview')
    expect(api.getTemporaryPayrollReportHtml).toHaveBeenLastCalledWith({
      period: '2026-10', version: 2, includeEmployer: false, requireCurrent: true,
      paper: 'a4', layout: { scalePercent: 100, fontFamily: '', offsetXmm: 0, offsetYmm: 0 }
    })
    expect(byTestId('ledger-print-frame').props.sandbox).toBe('')
    await action('output-include-employer', 'onUpdate:modelValue', true)
    expect(byTestId('ledger-print-frame').props.srcdoc).toContain('单位栏=true')
    await action('ledger-export-excel')
    await action('ledger-export-pdf')
    await action('ledger-print')
    for (const method of [api.getTemporaryPayrollReportHtml, api.exportTemporaryPayrollReportExcel, api.exportTemporaryPayrollReportPdf, api.printTemporaryPayrollReport]) {
      expect(method).toHaveBeenLastCalledWith({ period: '2026-10', version: 2, includeEmployer: true, requireCurrent: true,
        paper: 'a4', layout: { scalePercent: 100, fontFamily: '', offsetXmm: 0, offsetYmm: 0 } })
    }
  })

  it('R-PRINT-20261017-01：临时工资最终小数比例和字体进入预览、PDF和打印，资金数据不改', async () => {
    await mountPage()
    await action('ledger-preview')
    await action('temporary-print-scale', 'onChange', 92.5)
    await action('temporary-print-font', 'onChange', '虚构已安装中文字体')
    await action('ledger-export-pdf')
    await action('ledger-print')
    for (const method of [api.getTemporaryPayrollReportHtml, api.exportTemporaryPayrollReportPdf, api.printTemporaryPayrollReport]) {
      expect(method).toHaveBeenLastCalledWith({
        period: '2026-10', version: 2, includeEmployer: false, requireCurrent: true, paper: 'a4',
        layout: { scalePercent: 92.5, fontFamily: '虚构已安装中文字体', offsetXmm: 0, offsetYmm: 0 }
      })
    }
    expect(api.saveTemporaryPayrollLedger).not.toHaveBeenCalled()
    expect(api.setMonthlyPayrollPrintSettings.mock.calls.at(-1)?.[0]).not.toHaveProperty('salaryPaper')
    expect(page.hasUnsavedChanges).toBe(false)
  })

  it('R-PRINT-20261017-01：新月重新打开预览，设置读取期间不展示旧样张也不允许打印导出', async () => {
    await mountPage()
    await action('ledger-preview')
    expect(byTestId('ledger-print-frame').props.srcdoc).toContain('2026-10')
    await action('ledger-output-dialog', 'onUpdate:modelValue', false)
    serverPeriod = '2026-11'
    await action('ledger-refresh')
    const savedSettings = await api.getMonthlyPayrollPrintSettings()
    let releaseSettings!: (value: typeof savedSettings) => void
    api.getMonthlyPayrollPrintSettings.mockImplementationOnce(() => new Promise((resolveValue) => {
      releaseSettings = resolveValue
    }))
    const opening = invoke('ledger-preview', 'onClick')
    await settle()
    try {
      expect(byTestId('ledger-output-dialog').props.modelValue).toBe(true)
      expect(nodes().some((entry) => entry.props['data-testid'] === 'ledger-print-frame')).toBe(false)
      for (const id of ['temporary-print-paper', 'temporary-print-scale', 'temporary-print-font', 'output-include-employer']) {
        expect(byTestId(id).props.disabled).toBe(true)
      }
      for (const id of ['ledger-export-excel', 'ledger-export-pdf', 'ledger-print']) {
        expect(byTestId(id).props.disabled).toBe(true)
        // 直接触发真实事件函数也必须被状态守卫拦住，不能只依靠控件的 disabled 属性。
        await action(id)
      }
      expect(api.exportTemporaryPayrollReportExcel).not.toHaveBeenCalled()
      expect(api.exportTemporaryPayrollReportPdf).not.toHaveBeenCalled()
      expect(api.printTemporaryPayrollReport).not.toHaveBeenCalled()
      expect(api.getTemporaryPayrollReportHtml).toHaveBeenCalledTimes(1)
    } finally {
      releaseSettings(savedSettings)
      await opening
      await settle()
    }
    expect(byTestId('ledger-print-frame').props.srcdoc).toContain('2026-11')
    expect(byTestId('ledger-print-frame').props.srcdoc).not.toContain('2026-10')
    expect(byTestId('ledger-print').props.disabled).toBe(false)
    await action('ledger-export-pdf')
    await action('ledger-print')
    expect(api.exportTemporaryPayrollReportPdf).toHaveBeenLastCalledWith(expect.objectContaining({ period: '2026-11', version: 2 }))
    expect(api.printTemporaryPayrollReport).toHaveBeenLastCalledWith(expect.objectContaining({ period: '2026-11', version: 2 }))
  })

  it('R-PRINT-20261017-01：关闭后迟到的打印设置不能覆盖新月已打开的预览和排版', async () => {
    await mountPage()
    const savedSettings = await api.getMonthlyPayrollPrintSettings()
    let releasePrevious!: (value: typeof savedSettings) => void
    api.getMonthlyPayrollPrintSettings.mockImplementationOnce(() => new Promise((resolveValue) => {
      releasePrevious = resolveValue
    }))
    const previousOpening = invoke('ledger-preview', 'onClick')
    await settle()
    await action('ledger-output-dialog', 'onUpdate:modelValue', false)
    serverPeriod = '2026-11'
    await action('ledger-refresh')
    const currentProfile = { scalePercent: 92.5, fontFamily: '虚构当前中文字体', offsetXmm: 2, offsetYmm: 1 }
    api.getMonthlyPayrollPrintSettings.mockResolvedValueOnce({
      ...savedSettings,
      reportProfiles: { [reportPrintSettings.reportPrintProfileKey('', 'temporary-payroll', 'a4')]: currentProfile }
    })
    await action('ledger-preview')
    try {
      expect(api.getTemporaryPayrollReportHtml).toHaveBeenCalledTimes(1)
      expect(byTestId('ledger-print-frame').props.srcdoc).toContain('2026-11')
      expect(byTestId('temporary-print-scale').props.modelValue).toBe(92.5)
      expect(byTestId('temporary-print-font').props.modelValue).toBe('虚构当前中文字体')
    } finally {
      releasePrevious({ ...savedSettings, temporaryPayrollPrinterName: '虚构旧打印机' })
      await previousOpening
      await settle()
    }
    expect(api.getTemporaryPayrollReportHtml).toHaveBeenCalledTimes(1)
    expect(byTestId('temporary-print-scale').props.modelValue).toBe(92.5)
    expect(byTestId('temporary-print-font').props.modelValue).toBe('虚构当前中文字体')
    expect(byTestId('ledger-print-frame').props.srcdoc).toContain('2026-11')
    await action('ledger-print')
    expect(api.printTemporaryPayrollReport).toHaveBeenLastCalledWith(expect.objectContaining({
      period: '2026-11', layout: currentProfile
    }))
    expect(api.printTemporaryPayrollReport.mock.calls.at(-1)?.[0]).not.toHaveProperty('printerName')
  })

  it('只读账号可预览，编辑/导出/打印均禁用且执行函数不越权', async () => {
    await mountPage({ canEdit: false, canExport: false })
    for (const id of ['ledger-add', 'ledger-save', 'ledger-import']) expect(byTestId(id).props.disabled).toBe(true)
    await action('ledger-add')
    expect(byTestId('ledger-editor').props.modelValue).toBe(false)
    await action('ledger-preview')
    expect(api.getTemporaryPayrollReportHtml).toHaveBeenCalledOnce()
    for (const id of ['ledger-export-excel', 'ledger-export-pdf', 'ledger-print']) {
      expect(byTestId(id).props.disabled).toBe(true)
      await action(id)
    }
    expect(api.exportTemporaryPayrollReportExcel).not.toHaveBeenCalled()
    expect(api.exportTemporaryPayrollReportPdf).not.toHaveBeenCalled()
    expect(api.printTemporaryPayrollReport).not.toHaveBeenCalled()
    expect(textOf(byTestId('ledger-output-dialog'))).toContain('需要工资导出权限')
  })

  it('未保存修改不生成报表，同步通知也不覆盖编辑', async () => {
    await mountPage()
    await editBasicSalary(1600)
    expect(byTestId('ledger-preview').props.disabled).toBe(true)
    await action('ledger-preview')
    expect(api.getTemporaryPayrollReportHtml).not.toHaveBeenCalled()
    syncRefresh.notifySyncDataChanged()
    await settle()
    expect(api.getTemporaryPayrollLedger).toHaveBeenCalledTimes(1)
    expect(textOf(byTestId('ledger-month-totals'))).toContain('1,600.00')
    expect(page.hasUnsavedChanges).toBe(true)
  })

  it('页面被开关隐藏时弹窗一起隐藏但人员草稿保留，重新开启仍可继续', async () => {
    await mountPage()
    await action('ledger-edit-1')
    await action('person-name', 'onUpdate:modelValue', '未保存的虚构姓名')
    pageProps.active = false
    await settle()
    expect(byTestId('ledger-editor').props.modelValue).toBe(false)
    expect(page.hasUnsavedChanges).toBe(true)
    pageProps.active = true
    await settle()
    expect(byTestId('ledger-editor').props.modelValue).toBe(true)
    expect(byTestId('person-name').props.modelValue).toBe('未保存的虚构姓名')
    expect(api.getTemporaryPayrollLedger).toHaveBeenCalledTimes(1)
  })

  it('人工月重导必须确认完整移除名单，提交预览绑定的版本及内容', async () => {
    await mountPage({ importWatcher: {
      folderPath: '/tmp/synthetic-input', templateFolderPath: '/tmp/synthetic-templates', running: true, logs: [],
      monthlyPayroll: { mode: 'missing-source', temporaryPayrollWorkbookName: '虚构临时工资.xlsx' }
    } })
    await action('ledger-import')
    const confirmation = messageBox.confirm.mock.calls[0][0]
    expect(confirmation.children).toContain('本月已有人工修改')
    expect(confirmation.children).toContain('被移除人员：虚构被移除人员')
    expect(api.commitTemporaryPayrollImport).toHaveBeenCalledWith('虚构临时工资.xlsx', '2026-10', {
      expectedVersion: 2, sourceContentHash: 'synthetic-bound-preview', confirmReplaceManualEdits: true
    })
  })

  it('空月可新增人员，删掉旧行再新增不会复用保留版本的行号', async () => {
    await mountPage()
    await action('ledger-delete-1')
    await action('ledger-add')
    await action('person-name', 'onUpdate:modelValue', '新虚构人员')
    await action('editor-apply')
    const rows = byTestId('ledger-table').props.data as { rowIndex: number; name: string }[]
    expect(rows).toEqual([expect.objectContaining({ rowIndex: 2, name: '新虚构人员' })])
    await action('ledger-save')
    expect(textOf(byTestId('ledger-save-preview'))).toContain('移除：虚构人员甲')
    expect(textOf(byTestId('ledger-save-preview'))).toContain('新增：新虚构人员')
  })

  it('未保存的空月以expectedVersion 0首次保存，输出须等保存完成', async () => {
    api.getTemporaryPayrollLedger.mockImplementation(async (request) => temporaryLedger(request.period ?? serverPeriod, [], {
      importVersion: 0, hasManualEdits: false, versions: [], sourceFileName: '', sourceContentHash: ''
    }))
    await mountPage()
    expect(byTestId('ledger-save').props.disabled).toBe(false)
    expect(byTestId('ledger-preview').props.disabled).toBe(true)
    await action('ledger-add')
    await action('person-name', 'onUpdate:modelValue', '首月虚构人员')
    await action('editor-apply')
    await action('ledger-save')
    await action('ledger-confirm-save')
    expect(api.saveTemporaryPayrollLedger.mock.calls[0][0]).toMatchObject({
      period: '2026-10', expectedVersion: 0, rows: [expect.objectContaining({ name: '首月虚构人员' })]
    })
    expect(api.saveTemporaryPayrollLedger.mock.calls[0][0].rows[0].employerInsurance['medical-large']).toBeNull()
  })

  it('屏幕折叠单位列只影响列展示，全月金额与输出选项保持', async () => {
    await mountPage()
    await action('ledger-show-employer', 'onUpdate:modelValue', false)
    expect(nodes().some((candidate) => candidate.props.label === '工伤单位')).toBe(false)
    expect(textOf(byTestId('ledger-month-totals'))).toContain('200.00')
    expect(page.hasUnsavedChanges).toBe(false)
    await action('ledger-preview')
    expect(api.getTemporaryPayrollReportHtml).toHaveBeenCalledWith({
      period: '2026-10', version: 2, includeEmployer: false, requireCurrent: true,
      paper: 'a4', layout: { scalePercent: 100, fontFamily: '', offsetXmm: 0, offsetYmm: 0 }
    })
  })

  it('取消人工月整月替换后不提交，现有工资保持', async () => {
    await mountPage({ importWatcher: {
      folderPath: '/tmp/synthetic-input', templateFolderPath: '/tmp/synthetic-templates', running: true, logs: [],
      monthlyPayroll: { mode: 'missing-source', temporaryPayrollWorkbookName: '虚构临时工资.xlsx' }
    } })
    messageBox.confirm.mockRejectedValueOnce('cancel')
    await action('ledger-import')
    expect(api.commitTemporaryPayrollImport).not.toHaveBeenCalled()
    expect(textOf(byTestId('ledger-month-totals'))).toContain('1,000.00')
    expect(message.error).not.toHaveBeenCalled()
  })
})

describe('临时工资入口与原工作表同步刷新', () => {
  it('其他工资页面发生同步后，返回同一工作表仍重新读取；单位开关独立刷新', async () => {
    const filename = resolve(process.cwd(), 'src/renderer/src/App.vue')
    const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
    const source = ts.createSourceFile(filename + '.ts', descriptor.scriptSetup!.content, ts.ScriptTarget.ES2022, true)
    const calls = source.statements.filter((statement) => ts.isExpressionStatement(statement)
      && ts.isCallExpression(statement.expression) && ts.isIdentifier(statement.expression.expression)
      && statement.expression.expression.text === 'watchSyncDataRefresh')
    expect(calls.length).toBeGreaterThan(0)
    const compiled = ts.transpileModule(calls.map((statement) => statement.getText(source)).join('\n'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
    }).outputText
    const showWorksheetGroup = Vue.ref(false)
    const selectedWorksheetId = Vue.ref('same-active-worksheet')
    const loadTemporaryStaffOption = vi.fn(async () => {})
    const loadSummary = vi.fn(async () => {})
    const loadRecords = vi.fn(async () => {})
    const scope = Vue.effectScope()
    try {
      scope.run(() => new Function(
        'watchSyncDataRefresh', 'showWorksheetGroup', 'selectedWorksheetId', 'isLicenseValid', 'isLoggedIn',
        'loadTemporaryStaffOption', 'loadSummary', 'loadRecords', 'ElMessage', compiled
      )(
        syncRefresh.watchSyncDataRefresh, showWorksheetGroup, selectedWorksheetId, Vue.ref(true), Vue.ref(true),
        loadTemporaryStaffOption, loadSummary, loadRecords, message
      ))
      syncRefresh.notifySyncDataChanged()
      await settle()
      expect(loadTemporaryStaffOption).toHaveBeenCalledTimes(1)
      expect(loadSummary).not.toHaveBeenCalled()
      expect(loadRecords).not.toHaveBeenCalled()

      showWorksheetGroup.value = true
      await settle()
      expect(selectedWorksheetId.value).toBe('same-active-worksheet')
      expect(loadSummary).toHaveBeenCalledTimes(1)
      expect(loadRecords).toHaveBeenCalledTimes(1)
      expect(loadTemporaryStaffOption).toHaveBeenCalledTimes(1)
    } finally {
      scope.stop()
    }
  })
})
