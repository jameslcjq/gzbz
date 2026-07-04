import type { AnnualAdjustmentApplyInput, AnnualAdjustmentApplyResult, AnnualAdjustmentChooseFilesRequest, AnnualAdjustmentFilePick, AnnualAdjustmentPreview, AnnualAdjustmentPreviewInput, PerformancePayrollGenerateInput, PerformancePayrollGenerateResult, PerformancePayrollHistoryGenerateInput, PerformancePayrollLocalGenerateInput, PersonalTaxImportGenerateInput, PersonalTaxImportGenerateResult, SocialBaseApplyInput, SocialBaseApplyResult, SocialBasePreview, SocialBasePreviewInput, SocialInsuranceBaseExportInput, SocialInsuranceBaseExportResult } from '../../../shared/types'
import type { IpcMain } from 'electron'
import { applyAnnualAdjustment, applySocialInsuranceBase, chooseAnnualAdjustmentFiles, exportSocialInsuranceBaseWorkbook, generatePersonalTaxImportWorkbook, previewAnnualAdjustment, previewSocialInsuranceBase } from '../../services/annualAdjustment'
import { generatePerformancePayroll, generatePerformancePayrollFromHistory, generatePerformancePayrollFromLocal } from '../../services/performancePayroll'

// 年度调整/社保基数/个税导入/绩效工资（从 appApi.ts 抽出）
export function registerAdjustmentIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle(
    'annual-adjustment:choose-files',
    (_event, request: AnnualAdjustmentChooseFilesRequest): Promise<AnnualAdjustmentFilePick[] | null> =>
      chooseAnnualAdjustmentFiles(request)
  )

  ipcMain.handle(
    'annual-adjustment:preview',
    (_event, input: AnnualAdjustmentPreviewInput): Promise<AnnualAdjustmentPreview> =>
      previewAnnualAdjustment(input)
  )

  ipcMain.handle(
    'annual-adjustment:apply',
    (_event, input: AnnualAdjustmentApplyInput): Promise<AnnualAdjustmentApplyResult> =>
      applyAnnualAdjustment(input)
  )

  ipcMain.handle(
    'personal-tax:generate-import',
    (_event, input: PersonalTaxImportGenerateInput): Promise<PersonalTaxImportGenerateResult> =>
      generatePersonalTaxImportWorkbook(input)
  )

  ipcMain.handle(
    'social-insurance:export-base',
    (_event, input: SocialInsuranceBaseExportInput): Promise<SocialInsuranceBaseExportResult> =>
      exportSocialInsuranceBaseWorkbook(input)
  )

  ipcMain.handle(
    'social-base:preview',
    (_event, input: SocialBasePreviewInput): Promise<SocialBasePreview> =>
      previewSocialInsuranceBase(input)
  )

  ipcMain.handle(
    'social-base:apply',
    (_event, input: SocialBaseApplyInput): Promise<SocialBaseApplyResult> =>
      applySocialInsuranceBase(input)
  )

  ipcMain.handle(
    'performance-payroll:generate',
    (_event, input: PerformancePayrollGenerateInput): PerformancePayrollGenerateResult =>
      generatePerformancePayroll(input)
  )

  ipcMain.handle(
    'performance-payroll:generate-from-history',
    (_event, input: PerformancePayrollHistoryGenerateInput): Promise<PerformancePayrollGenerateResult> =>
      generatePerformancePayrollFromHistory(input)
  )

  ipcMain.handle(
    'performance-payroll:generate-from-local',
    (_event, input: PerformancePayrollLocalGenerateInput): Promise<PerformancePayrollGenerateResult> =>
      generatePerformancePayrollFromLocal(input)
  )
}
