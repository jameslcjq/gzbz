import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { transformSync } from 'esbuild'
import { effectScope, nextTick, ref, watch } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/personnel-child-selection.json'

// 执行当前组件的真实 watcher，使用 Vue 的失效/卸载机制与延迟 IPC 边界。
const source = readFileSync(resolve('src/renderer/src/components/WorksheetView.vue'), 'utf8')
const start = source.indexOf('watch(selectedRecord,')
const end = source.indexOf('// 切换工作表时清空选中详情', start)
if (start < 0 || end < 0) throw new Error('未找到人事详情 watcher')
const code = transformSync(source.slice(start, end), { loader: 'ts', target: 'es2022' }).code
const stops: Array<() => void> = []
afterEach(() => { for (const stop of stops.splice(0)) stop() })

function harness() {
  const selectedRecord = ref<typeof fixture.first | null>(null)
  const childTables = ref<unknown[]>([])
  const childTablesLoading = ref(false)
  const requests: Array<{ id: string; resolve: (rows: unknown[]) => void; reject: (error: Error) => void }> = []
  const scope = effectScope()
  stops.push(() => scope.stop())
  scope.run(() => new Function('watch', 'selectedRecord', 'activeTab', 'defaultDetailTab', 'isPersonnelDetail', 'props', 'localColumnNames', 'childTables', 'childTablesLoading', 'window', code)(
    watch, selectedRecord, ref('basic'), () => 'basic', ref(true),
    { worksheet: { fields: [{ name: '身份证号码', fieldId: 'idCard' }] } },
    ref(new Map()), childTables, childTablesLoading,
    { salaryApi: { listPersonnelChildRecords: (id: string) => new Promise((resolve, reject) => requests.push({ id, resolve, reject })) } }
  ))
  const select = async (person: typeof fixture.first | null) => { selectedRecord.value = person; await nextTick() }
  return { select, requests, childTables, childTablesLoading, stop: () => scope.stop() }
}
const rows = (person: typeof fixture.first) => [{ worksheetName: '教职工学历', rows: [{ 姓名: person.name }] }]

describe('B42 R-GZ-20261028-01 人事子表响应归属', () => {
  it('甲先返回也不能显示在乙名下或提前结束乙的加载', async () => {
    const h = harness()
    await h.select(fixture.first); await h.select(fixture.second)
    expect(h.requests.map(r => r.id)).toEqual([fixture.first.idCard, fixture.second.idCard])
    h.requests[0].resolve(rows(fixture.first)); await nextTick()
    expect(h.childTables.value).toEqual([])
    expect(h.childTablesLoading.value).toBe(true)
    h.requests[1].resolve(rows(fixture.second)); await nextTick()
    expect(h.childTables.value).toEqual(rows(fixture.second))
    expect(h.childTablesLoading.value).toBe(false)
  })
  it('乙先返回时，晚到的甲不能覆盖乙', async () => {
    const h = harness()
    await h.select(fixture.first); await h.select(fixture.second)
    h.requests[1].resolve(rows(fixture.second)); await nextTick()
    h.requests[0].resolve(rows(fixture.first)); await nextTick()
    expect(h.childTables.value).toEqual(rows(fixture.second))
  })
  it('旧请求失败不清空新人员结果', async () => {
    const h = harness()
    await h.select(fixture.first); await h.select(fixture.second)
    h.requests[1].resolve(rows(fixture.second)); await nextTick()
    h.requests[0].reject(new Error('虚构旧请求失败')); await nextTick()
    expect(h.childTables.value).toEqual(rows(fixture.second))
  })
  it('关闭详情或切表清空选择后，旧请求不重新填入子表', async () => {
    const h = harness()
    await h.select(fixture.first); await h.select(null)
    h.requests[0].resolve(rows(fixture.first)); await nextTick()
    expect(h.childTables.value).toEqual([])
    expect(h.childTablesLoading.value).toBe(false)
  })
  it('组件卸载后不接受响应', async () => {
    const h = harness()
    await h.select(fixture.first); h.stop()
    h.requests[0].resolve(rows(fixture.first)); await nextTick()
    expect(h.childTables.value).toEqual([])
  })
  it('当前请求失败正常结束加载并清空子表', async () => {
    const h = harness()
    await h.select(fixture.first)
    h.requests[0].reject(new Error('虚构当前请求失败')); await nextTick()
    expect(h.childTables.value).toEqual([])
    expect(h.childTablesLoading.value).toBe(false)
  })
})
