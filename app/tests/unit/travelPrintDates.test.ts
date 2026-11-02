import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import * as vue from 'vue'
import { describe, expect, it, vi } from 'vitest'
import * as schoolForms from '../../src/shared/travelSchoolForms'
import * as primitives from '../../src/shared/travelFormPrimitives'
import * as templateLayout from '../../src/renderer/src/reimbursement/modules/reimbursement/views/travelTemplateLayout'
import fixture from '../fixtures/travel-print-dates.json'

// 执行整个真实组件脚本及 buildPages；只隔离挂载时的设置 IPC 和打印设备。
// 验证最终打印 HTML，避免只测日期 helper、遗漏实际打印入口再次接错字段。
function printer() {
  const source = readFileSync(resolve('src/renderer/src/reimbursement/modules/reimbursement/views/TravelReimbursementDocuments.vue'), 'utf8')
  const script = /<script setup lang="ts">([\s\S]*?)<\/script>/.exec(source)![1]
  const modules: Record<string, unknown> = {
    vue: { ...vue, onMounted: vi.fn() },
    'element-plus': { ElMessage: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } },
    '@shared/travelSchoolForms': schoolForms,
    '@shared/travelFormPrimitives': primitives,
    './travelTemplateLayout': templateLayout
  }
  const js = ts.transpileModule(script, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  return new Function('require', 'exports', 'defineProps', 'defineExpose', `${js}; return { buildPages };`)(
    (name: string) => {
      if (!(name in modules)) throw new Error(`测试未隔离的依赖：${name}`)
      return modules[name]
    },
    {},
    () => ({ rows: [], schoolSettings: {} }),
    vi.fn()
  ) as { buildPages(type: string, applications: object[]): string }
}

function application(sample: typeof fixture.cases[number]) {
  return { ...fixture.application, lines: sample.lines.map(line => ({ ...fixture.line, ...line })) }
}

function values(html: string): number[] {
  return [...html.matchAll(/<span class="tv-v"[^>]*>([^<]*)<\/span>/g)].map(match => Number(match[1]))
}

function reimbursementDates(html: string): number[][] {
  return [...html.matchAll(/<tr class="bx-r-data bx-line-shift">([\s\S]*?)<\/tr>/g)]
    .map(match => [...match[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cell[1]))
    .filter(cells => cells[0].includes('tv-v'))
    .map(cells => [0, 1, 3, 4].map(index => values(cells[index])[0]))
}

describe('R-GZ-20261015-18：补齐审批登记单与差旅费报销单的结束日期', () => {
  it.each(fixture.cases)('审批登记单：$label', sample => {
    const html = printer().buildPages('approval', [application(sample)])
    const timeRows = [...html.matchAll(/<tr class="sp-r-time">([\s\S]*?)<\/tr>/g)]
    expect(timeRows).toHaveLength(1)
    expect(values(timeRows[0][1])).toEqual(sample.approval)
  })

  it.each(fixture.cases)('差旅费报销单：$label', sample => {
    const html = printer().buildPages('reimbursement', [application(sample)])
    expect(reimbursementDates(html)).toEqual(sample.reimbursement)
  })

  it('全部打印保持各入口的日期一致，不改变输入行程、金额及住宿晚数', () => {
    const sample = fixture.cases[1]
    const app = application(sample)
    const before = structuredClone(app)
    const html = printer().buildPages('all', [app])
    const time = /<tr class="sp-r-time">([\s\S]*?)<\/tr>/.exec(html)!
    expect(values(time[1])).toEqual(sample.approval)
    expect(reimbursementDates(html)).toEqual(sample.reimbursement)
    const schoolRow = /<tr class="sf-trip">([\s\S]*?)<\/tr>/.exec(html)![1]
    const schoolDates = ['sf-c-start-date', 'sf-c-start-day', 'sf-c-end-date', 'sf-c-end-day']
      .map(name => values(new RegExp(`<td class="${name}">([\\s\\S]*?)<\\/td>`).exec(schoolRow)![1])[0])
    expect(schoolDates).toEqual(sample.reimbursement[0])
    expect(app).toEqual(before)
  })
})
