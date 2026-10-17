import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { computed, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function saved(version: number) {
  return { period: '2026-10', importVersion: version, totals: { rowCount: 2, peopleCount: 2 }, lastReconciliation: null }
}
function screen() {
  const salaryApi = {
    getUnitSettings: vi.fn().mockResolvedValue({ hasTemporaryStaff: true }),
    getTemporaryPayrollLedger: vi.fn().mockResolvedValue(saved(1)),
    reconcileTemporaryPayroll: vi.fn()
  }
  // 执行真实组件内完整的临时导入/读取/核对逻辑，提供可控的异步 IPC 响应。
  // 不复制这些函数的实现，否则测不到组件里请求代数或赋值条件被删掉的回归。
  const source = readFileSync(new URL('../../src/renderer/src/components/MonthlyPayrollPage.vue', import.meta.url), 'utf8')
  const begin = source.indexOf('const detected = computed(')
  const end = source.indexOf('/** 核对表的展开行', begin)
  expect(begin).toBeGreaterThan(0); expect(end).toBeGreaterThan(begin)
  const { code } = transformSync(source.slice(begin, end), { loader: 'ts', target: 'es2022' })
  const period = ref('2026-10')
  const errors = vi.fn()
  const state = new Function('ref', 'computed', 'window', 'props', 'selectedPeriodText', 'ElMessage', 'cleanRemoteErrorMessage',
    code + '\nreturn {loadTemporaryStaffOption,refreshTemporaryPayrollState,runTemporaryReconcile,hasTemporaryStaff,temporaryImported,temporaryReconcile,temporaryReconciling};'
  )(ref, computed, { salaryApi }, { importWatcher: { monthlyPayroll: { socialSecurityWorkbookName: '虚构社保.xlsx' } } },
    period, { error: errors }, (error: Error) => error.message)
  return { salaryApi, state, period, errors }
}

describe('工资报账读取同一临时月度版本', () => {
  it('已保存新版返回后，迟到的旧版核对响应不能再覆盖页面', async () => {
    const { salaryApi, state } = screen()
    await state.loadTemporaryStaffOption()
    const old = deferred<unknown>()
    salaryApi.reconcileTemporaryPayroll.mockReturnValue(old.promise)
    const running = state.runTemporaryReconcile()
    salaryApi.getTemporaryPayrollLedger.mockResolvedValue(saved(2))
    await state.refreshTemporaryPayrollState()
    old.resolve({ period: '2026-10', importVersion: 1, passed: true })
    await running
    expect(state.temporaryImported.value.importVersion).toBe(2)
    expect(state.temporaryReconcile.value).toBeNull()
    expect(state.temporaryReconciling.value).toBe(false)
  })

  it('较早发出的启用设置迟到，不得覆盖最近的关闭状态', async () => {
    const { salaryApi, state } = screen()
    const old = deferred<unknown>()
    salaryApi.getUnitSettings.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ hasTemporaryStaff: false })
    const first = state.loadTemporaryStaffOption()
    await state.loadTemporaryStaffOption()
    old.resolve({ hasTemporaryStaff: true })
    await first
    expect(state.hasTemporaryStaff.value).toBe(false)
    expect(state.temporaryImported.value).toBeNull()
    expect(salaryApi.getTemporaryPayrollLedger).not.toHaveBeenCalled()
  })

  it('月份切换后旧月份读取返回不得填入当前月份状态', async () => {
    const { salaryApi, state, period } = screen()
    await state.loadTemporaryStaffOption()
    const old = deferred<unknown>()
    salaryApi.getTemporaryPayrollLedger.mockReturnValueOnce(old.promise)
    const first = state.refreshTemporaryPayrollState()
    period.value = '2026-11'
    salaryApi.getTemporaryPayrollLedger.mockResolvedValue({ ...saved(4), period: '2026-11' })
    await state.refreshTemporaryPayrollState()
    old.resolve(saved(2)); await first
    expect(state.temporaryImported.value).toMatchObject({ period: '2026-11', importVersion: 4 })
  })
})
