import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  getSetting: vi.fn((key: string) => key === 'unit_name' ? '测试小学' : 'saved'),
  setSetting: vi.fn(),
}))
vi.mock('electron', () => ({ ipcMain: { handle: (key: string, handler: (...args: any[]) => any) => state.handlers.set(key, handler) } }))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({ getSetting: state.getSetting, setSetting: state.setSetting }))
vi.mock('../../src/main/reimbursement/services/autoVoucherGenerateRules', () => ({}))
import { setupSettingsIpc } from '../../src/main/reimbursement/ipc/settings'

describe('通用设置 IPC 的访问边界', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupSettingsIpc()
  })
  const invoke = (channel: string, ...args: unknown[]) => state.handlers.get(`settings:${channel}`)!({}, ...args)

  it('单位和现有打印设置仍可读取，打印设置可保存', async () => {
    expect(await invoke('get', 'unit_name')).toEqual({ success: true, data: '测试小学' })
    expect((await invoke('getBatch', ['unit_code', 'reimbursement.print.reportMargin'])).success).toBe(true)
    expect((await invoke('set', 'reimbursement.print.reportPrinterName', '打印机')).success).toBe(true)
    expect(state.setSetting).toHaveBeenCalledWith('reimbursement.print.reportPrinterName', '打印机')
  })
  it('R-PRINT-20261017-01 报账字体和版面配置只开放专用本机打印键', async () => {
    const value = JSON.stringify({ profiles: { fictional: { fontFamily: '虚构字体', scalePercent: 95.2 } } })
    expect((await invoke('set', 'reimbursement.print.layoutProfiles', value)).success).toBe(true)
    expect(state.setSetting).toHaveBeenCalledWith('reimbursement.print.layoutProfiles', value)
    expect((await invoke('get', 'reimbursement.print.layoutProfiles')).success).toBe(true)
    expect((await invoke('set', 'reimbursement.print.secretFontCommand', 'bad')).success).toBe(false)
  })
  it.each(['mobile.sync.desktopToken', 'mobile.sync.nodePath', 'mobile.sync.serverUrl', 'unit', 'unknown', '__proto__'])('拒绝读取和覆盖内部配置 %s', async (key) => {
    expect((await invoke('get', key)).success).toBe(false)
    expect((await invoke('set', key, 'malicious')).success).toBe(false)
    expect(state.getSetting).not.toHaveBeenCalled()
    expect(state.setSetting).not.toHaveBeenCalled()
  })
  it('批量读取先校验全部键，拒绝混入秘密及非法参数', async () => {
    for (const keys of [['unit_name', 'mobile.sync.desktopToken'], 'unit_name', null, [null], Array(100).fill('unit_name')]) {
      expect((await invoke('getBatch', keys)).success).toBe(false)
    }
    expect(state.getSetting).not.toHaveBeenCalled()
    expect((await invoke('set', 'unit_name', {})).success).toBe(false)
    expect(state.setSetting).not.toHaveBeenCalled()
  })
})
