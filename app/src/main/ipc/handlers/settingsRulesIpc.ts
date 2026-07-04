import type { IpcMain } from 'electron'
import type { MonthlyPayrollSettings, UnitSettings } from '../../../shared/types'
import type { UnifiedRuleLibrary, UnifiedRuleLibraryFileResult } from '../../../shared/ruleLibrary'
import type { VoucherCheckRuleFileResult, VoucherCheckRuleLibrary } from '../../../shared/voucherCheckRules'
import { exportUnifiedRuleLibrary, importUnifiedRuleLibrary, readUnifiedRuleLibrary, resetUnifiedRuleLibrary, writeUnifiedRuleLibrary } from '../../services/ruleLibrary'
import { exportVoucherCheckRuleLibrary, importVoucherCheckRuleLibrary, readVoucherCheckRuleLibrary, resetVoucherCheckRuleLibrary, writeVoucherCheckRuleLibrary } from '../../services/voucherCheckRules'
import { getDatabase } from '../../db/connection'
import { getUnitSettingsLockState, readUnitSettings, writeUnitSettings } from '../../services/unitSettings'
import { readMonthlyPayrollSettings, writeMonthlyPayrollSettings } from '../../services/monthly-payroll/monthlyPayrollSettings'
import { resolveSchoolUnitSettings } from '../../services/schoolLookup'

// 单位设置/凭证核对规则/统一规则库/月结设置（从 appApi.ts 抽出）
export function registerSettingsRulesIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('unit-settings:get', (): Promise<UnitSettings> => readUnitSettings())

  ipcMain.handle('unit-settings:lock-state', () => getUnitSettingsLockState())

  ipcMain.handle(
    'unit-settings:resolve-school',
    async (_event, budgetUnitCode: string): Promise<Partial<UnitSettings> | null> => {
      const database = await getDatabase()
      const lockState = await getUnitSettingsLockState()
      if (lockState.locked) throw new Error('系统已有业务数据，不能重新填写单位信息')
      return resolveSchoolUnitSettings(database, budgetUnitCode)
    }
  )

  ipcMain.handle(
    'unit-settings:set',
    (_event, settings: UnitSettings): Promise<UnitSettings> => writeUnitSettings(settings)
  )

  ipcMain.handle(
    'voucher-check-rules:get',
    (): Promise<VoucherCheckRuleLibrary> => readVoucherCheckRuleLibrary()
  )

  ipcMain.handle(
    'voucher-check-rules:set',
    (_event, library: VoucherCheckRuleLibrary): Promise<VoucherCheckRuleLibrary> =>
      writeVoucherCheckRuleLibrary(library)
  )

  ipcMain.handle(
    'voucher-check-rules:reset',
    (): Promise<VoucherCheckRuleLibrary> => resetVoucherCheckRuleLibrary()
  )

  ipcMain.handle(
    'voucher-check-rules:export',
    (): Promise<VoucherCheckRuleFileResult> => exportVoucherCheckRuleLibrary()
  )

  ipcMain.handle(
    'voucher-check-rules:import',
    (): Promise<VoucherCheckRuleFileResult> => importVoucherCheckRuleLibrary()
  )

  ipcMain.handle(
    'rule-library:get',
    (): Promise<UnifiedRuleLibrary> => readUnifiedRuleLibrary()
  )

  ipcMain.handle(
    'rule-library:set',
    (_event, library: UnifiedRuleLibrary): Promise<UnifiedRuleLibrary> =>
      writeUnifiedRuleLibrary(library)
  )

  ipcMain.handle(
    'rule-library:reset',
    (): Promise<UnifiedRuleLibrary> => resetUnifiedRuleLibrary()
  )

  ipcMain.handle(
    'rule-library:export',
    (): Promise<UnifiedRuleLibraryFileResult> => exportUnifiedRuleLibrary()
  )

  ipcMain.handle(
    'rule-library:import',
    (): Promise<UnifiedRuleLibraryFileResult> => importUnifiedRuleLibrary()
  )

  ipcMain.handle(
    'monthly-payroll:settings:get',
    (): Promise<MonthlyPayrollSettings> => readMonthlyPayrollSettings()
  )

  ipcMain.handle(
    'monthly-payroll:settings:set',
    (_event, settings: MonthlyPayrollSettings): Promise<MonthlyPayrollSettings> =>
      writeMonthlyPayrollSettings(settings)
  )
}
