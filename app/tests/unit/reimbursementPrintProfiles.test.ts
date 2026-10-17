import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const messages = { error: vi.fn(), warning: vi.fn(), success: vi.fn() }
vi.mock('element-plus', () => ({ ElMessage: messages }))

const prefix = 'reimbursement.print.'
const values = new Map<string, string>()
let api: {
  settings: {
    getBatch: ReturnType<typeof vi.fn>
    set: ReturnType<typeof vi.fn>
  }
  print: { listPrinters: ReturnType<typeof vi.fn>; currentView: ReturnType<typeof vi.fn> }
}

beforeEach(() => {
  vi.resetModules()
  values.clear()
  Object.values(messages).forEach((message) => message.mockReset())
  api = {
    settings: {
      getBatch: vi.fn(async (keys: string[]) => ({
        success: true,
        data: Object.fromEntries(keys.map((key) => [key, values.get(key) ?? '']))
      })),
      set: vi.fn(async (key: string, value: string) => {
        values.set(key, value)
        return { success: true }
      })
    },
    print: {
      listPrinters: vi.fn(async () => ({ success: true, data: [
        { name: '针式打印机 A', isDefault: true }, { name: '激光打印机 B', isDefault: false }
      ] })),
      currentView: vi.fn(async () => ({ success: true }))
    }
  }
  vi.stubGlobal('window', { api })
})

afterEach(() => vi.unstubAllGlobals())

describe('R-PRINT-20261017-02 报账打印按本机打印机、表型和纸张保存', () => {
  it('保留老针式机的实物偏移，换打印机不带走另一台的偏移', async () => {
    values.set(prefix + 'voucherPrinterName', '针式打印机 A')
    values.set(prefix + 'voucherOffsetX', '8.5')
    values.set(prefix + 'voucherOffsetY', '-3.5')
    const print = await import('../../src/renderer/src/reimbursement/modules/reimbursement/views/reimbursementPrint')
    await print.loadReimbursementPrintOptions()
    expect(print.reimbursementVoucherPrintStyle.value['--voucher-offset-x']).toBe('8.5mm')
    print.reimbursementPrintSettings.voucherPrinterName = '激光打印机 B'
    await print.saveReimbursementPrinter('voucher')
    expect(print.reimbursementVoucherPrintStyle.value['--voucher-offset-x']).toBe('0mm')
    print.reimbursementPrintSettings.voucherPrinterName = '针式打印机 A'
    await print.saveReimbursementPrinter('voucher')
    expect(print.reimbursementVoucherPrintStyle.value['--voucher-offset-x']).toBe('8.5mm')
    expect(print.reimbursementVoucherPrintStyle.value['--voucher-offset-y']).toBe('-3.5mm')
  })

  it('预览使用最终小数比例，保持旧缩放设置的精度', async () => {
    values.set(prefix + 'reportScale', '92.5')
    const print = await import('../../src/renderer/src/reimbursement/modules/reimbursement/views/reimbursementPrint')
    await print.loadReimbursementPrintOptions()
    expect(print.reimbursementReportPrintStyle.value['--report-scale']).toBe('0.925')
  })

  it('明细、导入用和不同纸型互不覆盖，重新加载不重复缩放', async () => {
    values.set(prefix + 'reportScale', '92.5')
    const print = await import('../../src/renderer/src/reimbursement/modules/reimbursement/views/reimbursementPrint')
    await print.loadReimbursementPrintOptions()
    Object.assign(print.reimbursementReportLayouts.detail, {
      scalePercent: 105.5, fontFamily: '测试中文字体', offsetXmm: 2.5, marginSideMm: 18.5
    })
    await print.saveReimbursementPrintLayout('detail')
    Object.assign(print.reimbursementReportLayouts.import, { scalePercent: 75.3, offsetYmm: 1.5 })
    await print.saveReimbursementPrintLayout('import')
    print.reimbursementReportLayouts.detail.paper = 'small'
    await print.changeReimbursementReportPaper('detail')
    expect(print.reimbursementReportLayouts.detail.scalePercent).toBe(100)
    Object.assign(print.reimbursementReportLayouts.detail, { scalePercent: 88.8, offsetYmm: 0.5 })
    await print.saveReimbursementPrintLayout('detail')
    print.reimbursementReportLayouts.detail.paper = 'a4'
    await print.changeReimbursementReportPaper('detail')
    expect(print.reimbursementReportLayouts.detail).toMatchObject({
      scalePercent: 105.5, fontFamily: '测试中文字体', offsetXmm: 2.5, marginSideMm: 18.5
    })
    expect(print.reimbursementReportLayouts.import).toMatchObject({ scalePercent: 75.3, offsetYmm: 1.5 })
    await print.loadReimbursementPrintOptions(true)
    expect(print.reimbursementReportPrintStyle.value['--report-scale']).toBe('1.055')
    expect(print.reimbursementImportPrintStyle.value['--report-scale']).toBe('0.753')
    expect(values.get(prefix + 'reportScale')).toBe('92.5')
    print.reimbursementReportLayouts.detail.paper = 'small'
    await print.changeReimbursementReportPaper('detail')
    expect(print.reimbursementReportLayouts.detail).toMatchObject({ scalePercent: 88.8, offsetYmm: 0.5 })
  })

  it('恢复只重置当前打印机、表型与纸型，其他布局仍保留', async () => {
    const print = await import('../../src/renderer/src/reimbursement/modules/reimbursement/views/reimbursementPrint')
    await print.loadReimbursementPrintOptions()
    print.reimbursementReportLayouts.detail.scalePercent = 111.1
    await print.saveReimbursementPrintLayout('detail')
    print.reimbursementPrintSettings.reportPrinterName = '激光打印机 B'
    await print.saveReimbursementPrinter('report')
    expect(print.reimbursementReportLayouts.detail.scalePercent).toBe(100)
    print.reimbursementReportLayouts.detail.scalePercent = 120.2
    await print.saveReimbursementPrintLayout('detail')
    print.reimbursementReportLayouts.import.scalePercent = 66.6
    await print.saveReimbursementPrintLayout('import')
    await print.resetReimbursementPrintLayout('detail')
    expect(print.reimbursementReportLayouts.detail.scalePercent).toBe(100)
    expect(print.reimbursementReportLayouts.import.scalePercent).toBe(66.6)
    print.reimbursementPrintSettings.reportPrinterName = '针式打印机 A'
    await print.saveReimbursementPrinter('report')
    expect(print.reimbursementReportLayouts.detail.scalePercent).toBe(111.1)
  })

  it('连续修改串行保存各自快照，针式凭证仍固定实物倍率', async () => {
    const print = await import('../../src/renderer/src/reimbursement/modules/reimbursement/views/reimbursementPrint')
    await print.loadReimbursementPrintOptions()
    let release!: () => void
    api.settings.set.mockImplementationOnce(async (key: string, value: string) => {
      await new Promise<void>((resolve) => { release = resolve })
      values.set(key, value)
      return { success: true }
    })
    print.reimbursementReportLayouts.detail.scalePercent = 103.4
    const first = print.saveReimbursementPrintLayout('detail')
    await Promise.resolve()
    print.reimbursementReportLayouts.import.scalePercent = 64.2
    const second = print.saveReimbursementPrintLayout('import')
    release()
    await Promise.all([first, second])
    Object.assign(print.reimbursementVoucherLayout, { fontFamily: '测试针式字体', fontScale: 1.5, offsetXmm: 3.5 })
    await print.saveReimbursementPrintLayout('voucher')
    await print.loadReimbursementPrintOptions(true)
    expect(print.reimbursementReportLayouts.detail.scalePercent).toBe(103.4)
    expect(print.reimbursementReportLayouts.import.scalePercent).toBe(64.2)
    expect(print.reimbursementVoucherLayout).toMatchObject({ fontFamily: '测试针式字体', fontScale: 1, offsetXmm: 3.5 })
  })

  it('损坏的新配置明确报错，不拿默认值覆盖后继续打印', async () => {
    values.set(prefix + 'layoutProfiles', '{invalid')
    const print = await import('../../src/renderer/src/reimbursement/modules/reimbursement/views/reimbursementPrint')
    await print.loadReimbursementPrintOptions()
    expect(print.reimbursementPrintReady.value).toBe(false)
    expect(print.reimbursementPrintError.value).not.toBe('')
    await print.saveReimbursementPrintLayout('detail')
    expect(api.settings.set).not.toHaveBeenCalled()
    await print.printReimbursementTab('detail')
    expect(api.print.currentView).not.toHaveBeenCalled()
    expect(messages.error).toHaveBeenCalled()
  })
})
