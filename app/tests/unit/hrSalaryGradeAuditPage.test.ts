import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import * as Vue from 'vue'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { compareHrSalaryGrades, type HrSalaryGradeAuditResult } from '../../src/shared/hrSalaryGradeAudit'
import * as Evidence from '../../src/shared/hrSalaryGradeEvidence'
import { gradeFixture } from '../fixtures/hrSalaryGradeAudit'

type HostNode = { type: string; text: string; props: Record<string, unknown>; children: HostNode[]; parent: HostNode | null }
const node = (type: string, text = ''): HostNode => ({ type, text, props: {}, children: [], parent: null })
const renderer = Vue.createRenderer<HostNode, HostNode>({
  createElement: tag => node(tag), createText: value => node('#text', value), createComment: value => node('#comment', value),
  setText: (target, value) => { target.text = value }, setElementText: (target, value) => { target.text = value; target.children = [] },
  patchProp: (target, key, _old, value) => { target.props[key] = value }, parentNode: target => target.parent,
  nextSibling: target => target.parent?.children[target.parent.children.indexOf(target) + 1] ?? null,
  insert: (child, parent, anchor = null) => {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
    const index = anchor ? parent.children.indexOf(anchor) : -1
    if (index < 0) parent.children.push(child); else parent.children.splice(index, 0, child)
    child.parent = parent
  },
  remove: target => { if (target.parent) target.parent.children.splice(target.parent.children.indexOf(target), 1); target.parent = null }
})
let Page: Vue.Component
let app: Vue.App
let root: HostNode
const listEvidence = vi.fn()
const queue = vi.fn()
const preview = vi.fn<() => Promise<HrSalaryGradeAuditResult>>()
const nodes = (target: HostNode = root): HostNode[] => [target, ...target.children.flatMap(child => nodes(child))]
const text = () => nodes().map(target => target.text).join(' ')
const button = () => nodes().find(target => target.type === 'el-button')!
async function settle() { for (let i = 0; i < 8; i++) { await Promise.resolve(); await Vue.nextTick() } }

beforeAll(() => {
  const filename = resolve('src/renderer/src/components/HrSalaryGradeAuditPage.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  const script = compileScript(descriptor, { id: 'grade-audit-test', inlineTemplate: true })
  const compiled = ts.transpileModule(script.content, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const module = { exports: {} as { default: Vue.Component } }
  new Function('require', 'module', 'exports', compiled)((id: string) => { if (id === 'vue') return Vue; if (id === '@shared/hrSalaryGradeEvidence') return Evidence; throw new Error(id) }, module, module.exports)
  Page = module.exports.default
})
beforeEach(() => {
  const f = gradeFixture()
  preview.mockReset().mockResolvedValue({ period: { year: 2026, month: 11 }, generatedAt: '2026-11-13', rows: compareHrSalaryGrades([f.hr], [f.salary], [f.lookup]) })
  queue.mockReset().mockResolvedValue({tasks:[]})
  const events=new EventTarget()
  vi.stubGlobal('window', { addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events),salaryApi: { hrGradeAuditCollaboration:queue,previewHrSalaryGradeAudit: preview, listHrSalaryGradeEvidence: listEvidence } })
  root = node('root'); app = renderer.createApp(Page)
  for (const name of ['el-button', 'el-input']) app.component(name, Vue.defineComponent({ inheritAttrs: false, setup: (_, { attrs, slots }) => () => Vue.h(name, attrs, slots.default?.()) }))
  app.mount(root)
})
afterEach(() => { app.unmount(); vi.unstubAllGlobals() })

it('DEPT-GRADE-20261113 实际页面按按钮读取并完整展示原记录、候选及限制，初始状态仅显示读取入口', async () => {
  expect(preview).not.toHaveBeenCalled()
  await (button().props.onClick as () => Promise<void>)(); await settle()
  for (const expected of ['虚构甲', '专技七级', '2935', '专技八级', '原值不同', '缺少独立岗位生效日期', '未登记', '2026-11-01', '2026-11-02']) expect(text()).toContain(expected)
  expect(nodes(nodes().find(target=>target.props.class==='grade-controls')!).filter(target => target.type === 'el-button')).toHaveLength(3)
  expect(nodes(nodes().find(target=>target.props['aria-label']==='自动核对与回执')!).filter(target=>target.type==='el-button')).toHaveLength(3)
  expect(text()).toContain('导出网页差异核对文件')
  expect(preview).toHaveBeenCalledOnce()
})
it('读取中防止重复请求，失败清除旧结果并显示原因', async () => {
  await (button().props.onClick as () => Promise<void>)(); await settle()
  let reject!: (reason: Error) => void
  preview.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
  const click = button().props.onClick as () => Promise<void>
  const pending = click(); await settle(); await click()
  expect(preview).toHaveBeenCalledTimes(2)
  expect(text()).not.toContain('虚构甲'); expect(button().props.disabled).toBe(true)
  reject(new Error('三张工资表存在多个月份')); await pending; await settle()
  expect(text()).toContain('三张工资表存在多个月份'); expect(text()).not.toContain('原值不同（需核对）')
})
it('按实际输入筛选，无匹配时显示空结果', async () => {
  await (button().props.onClick as () => Promise<void>)(); await settle()
  const input = nodes().find(target => target.type === 'el-input')!
  ;(input.props['onUpdate:modelValue'] as (value: string) => void)('不存在')
  await settle(); expect(text()).toContain('没有符合条件的记录')
  ;(input.props['onUpdate:modelValue'] as (value: string) => void)('test-a')
  await settle(); expect(text()).toContain('虚构甲')
})

it('查看角色读取依据无维护表单，读取失败清除旧依据', async () => {
  listEvidence.mockResolvedValueOnce({ appointments: [], standards: [], people: [], canManage: false, hasSyncConflicts: false })
  const load = nodes().filter(target => target.type === 'el-button')[1].props.onClick as () => Promise<void>
  await load(); await settle()
  expect(text()).toContain('标准版本记录（0）')
  expect(nodes().filter(target => target.type === 'form')).toHaveLength(0)
  listEvidence.mockRejectedValueOnce(new Error('测试读取失败'))
  await load(); await settle()
  expect(text()).toContain('测试读取失败')
  expect(text()).not.toContain('标准版本记录（0）')
})
it('自动任务页展示真实接口状态，下载与回执分别调用，不把已接收显示成已解决',async()=>{
 await settle();expect(queue).toHaveBeenCalledWith('list',undefined)
 const controls=nodes(nodes().find(t=>t.props['aria-label']==='自动核对与回执')!).filter(t=>t.type==='el-button')
 queue.mockResolvedValueOnce({tasks:[{requestId:'fixture',identity:'TEST-A',period:'2026-11',state:'exported',createdAt:'2026-11-14',error:''}],files:['fixture-output.json']})
 await (controls[1].props.onClick as ()=>Promise<void>)();await settle()
 expect(queue).toHaveBeenLastCalledWith('export',undefined);expect(text()).toContain('待网页回执');expect(text()).toContain('fixture-output.json')
 const input=nodes().find(t=>t.type==='input'&&t.props.accept==='.json')!
 queue.mockResolvedValueOnce({tasks:[],accepted:1,repeated:0})
 const receipt={format:'fixture-receipt'},target={files:[{size:20,text:async()=>JSON.stringify(receipt)}],value:'chosen.json'}
 await (input.props.onChange as (e:unknown)=>Promise<void>)({target});await settle()
 expect(target.value).toBe('');expect(queue).toHaveBeenLastCalledWith('receipt',receipt)
 expect(text()).toContain('不代表差异已解决')
 queue.mockRejectedValueOnce(Error('回执学校与本机不符'))
 await (input.props.onChange as (e:unknown)=>Promise<void>)({target});await settle()
 expect(text()).toContain('回执学校与本机不符')
})
