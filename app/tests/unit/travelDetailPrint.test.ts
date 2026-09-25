import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

// 执行组件的打印调度代码，隔离真实打印机；验证查看单据不会误打列表勾选的其他人。
function harness(rows: Array<{ id: number }> = []) {
  const source = readFileSync(resolve('src/renderer/src/reimbursement/modules/reimbursement/views/TravelReimbursementDocuments.vue'), 'utf8')
  const script = source.slice(source.indexOf('async function doPrint('), source.indexOf('onMounted(async () =>'))
  const printOneForm = vi.fn().mockResolvedValue(true)
  const loadTravelPrinterOptions = vi.fn().mockResolvedValue(undefined)
  const messages = { warning: vi.fn(), error: vi.fn(), success: vi.fn() }
  const bindings = {
    props: { rows }, printOneForm, loadTravelPrinterOptions,
    loadPrintLayouts: vi.fn().mockResolvedValue(undefined),
    travelPrinterName: { value: 'test-printer' }, travelPrinters: { value: [] },
    activeForms: { value: ['approval', 'reimbursement'] },
    FORM_LABELS: { approval: '登记单', reimbursement: '报销单' },
    ElMessage: messages, defineExpose: vi.fn()
  }
  const js = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const api = new Function(...Object.keys(bindings), `${js}; return { doPrint, printApplication }`)(...Object.values(bindings))
  return { ...bindings, api, messages }
}

describe('核对填报后的单张打印', () => {
  it('只打印正在查看的登记，保留工具栏原有勾选', async () => {
    const h = harness([{ id: 1 }, { id: 2 }])
    await h.api.printApplication({ id: 3 })
    expect(h.printOneForm).toHaveBeenCalledExactlyOnceWith('reimbursement', [{ id: 3 }])
    expect(h.props.rows).toEqual([{ id: 1 }, { id: 2 }])
  })

  it('未勾选时工具栏不能打印，查看窗口仍能打印当前登记', async () => {
    const h = harness()
    await h.api.doPrint('reimbursement')
    expect(h.printOneForm).not.toHaveBeenCalled()
    expect(h.messages.warning).toHaveBeenCalled()
    await h.api.printApplication({ id: 3 })
    expect(h.printOneForm).toHaveBeenCalledExactlyOnceWith('reimbursement', [{ id: 3 }])
  })

  it('打印准备失败可重试，并提示失败而非成功', async () => {
    const h = harness()
    h.loadTravelPrinterOptions.mockRejectedValueOnce(new Error('离线'))
    await h.api.printApplication({ id: 3 })
    expect(h.messages.error).toHaveBeenCalledWith('准备打印失败：离线')
    expect(h.messages.success).not.toHaveBeenCalled()
    await h.api.printApplication({ id: 3 })
    expect(h.printOneForm).toHaveBeenCalledOnce()
  })

  it('打印进行中不允许另一入口覆盖打印内容', async () => {
    const h = harness([{ id: 1 }])
    let release!: () => void
    h.loadTravelPrinterOptions.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve }))
    const first = h.api.printApplication({ id: 3 })
    await h.api.doPrint('reimbursement')
    release()
    await first
    expect(h.printOneForm).toHaveBeenCalledExactlyOnceWith('reimbursement', [{ id: 3 }])
  })
})
