import { previewInsuranceAssessment, exportInsuranceAssessment, applyInsuranceAssessment, listInsuranceFinalResults, changeInsuranceFinalResult } from '../../services/insuranceAssessment'
import type { AssessmentInput, AssessmentToken, InsuranceResultAction } from '../../../shared/insuranceAssessment'
import type { AnnualAdjustmentChooseFilesRequest, AnnualAdjustmentFilePick, PerformancePayrollGenerateResult, PerformancePayrollHistoryGenerateInput, PersonalTaxImportGenerateInput, PersonalTaxImportGenerateResult, SocialBaseApplyInput, SocialBaseApplyResult, SocialBasePreview, SocialBasePreviewInput } from '../../../shared/types'
import type { IpcMain } from 'electron'
import type { SalaryBriefApplyInput, SalaryBriefApplyResult, SalaryBriefPreview, SalaryBriefPreviewInput, SalaryBriefRevertResult } from '../../../shared/types'
import { applySalaryBrief, previewSalaryBrief, revertLastSalaryBrief } from '../../services/salaryBrief/salaryBriefAdjustment'
import type { TownshipCheckApplyResult, TownshipCheckPreview, TownshipCheckRevertResult } from '../../../shared/types'
import { applyTownshipCheck, previewTownshipCheck, revertLastTownshipCheck } from '../../services/township-allowance/townshipAllowanceCheck'
import type { RetireeHousingApplyResult, RetireeHousingPreview, RetireeHousingRevertResult } from '../../../shared/types'
import { applyRetireeHousing, previewRetireeHousing, revertLastRetireeHousing } from '../../services/housing-subsidy/newHousingSubsidy'
import { applySocialInsuranceBase, exportSocialInsuranceBase, chooseAnnualAdjustmentFiles, generatePersonalTaxImportWorkbook, previewSocialInsuranceBase } from '../../services/annualAdjustment'
import type { SocialBaseExportInput } from '../../../shared/types'
import { generatePerformancePayrollFromHistory } from '../../services/performancePayroll'
// 年度调整/社保基数/个税导入/绩效工资（从 appApi.ts 抽出）
export function registerAdjustmentIpc(ipcMain: Pick<IpcMain, 'handle'>): void {
  ipcMain.handle('insurance-assessment:preview', (_event, input: AssessmentInput) => previewInsuranceAssessment(input))
  ipcMain.handle('insurance-assessment:export', (_event, input: AssessmentToken) => exportInsuranceAssessment(input))
  ipcMain.handle('insurance-assessment:apply', (_event, input: AssessmentToken) => applyInsuranceAssessment(input))
  ipcMain.handle('insurance-assessment:results', () => listInsuranceFinalResults())
  ipcMain.handle('insurance-assessment:result-action', (_event, input: InsuranceResultAction) => changeInsuranceFinalResult(input))
  // 调资简表比对：预览 → 勾选写入（本地数据模式）或导出差异清单（工资表模式）→ 可撤销最近一次写入
  ipcMain.handle('salary-brief:preview', (_event, input: SalaryBriefPreviewInput): Promise<SalaryBriefPreview> =>
    previewSalaryBrief(assertBriefInput(input))
  )
  ipcMain.handle('salary-brief:apply', (_event, input: SalaryBriefApplyInput): Promise<SalaryBriefApplyResult> =>
    applySalaryBrief({ ...assertBriefInput(input), selectedKeys: Array.isArray(input?.selectedKeys) ? input.selectedKeys.map(String) : [] })
  )
  ipcMain.handle('salary-brief:revert-last', (): Promise<SalaryBriefRevertResult> => revertLastSalaryBrief())
  // 乡镇补贴核对：新标准 + 边远补贴 对比在职工资其他一
  ipcMain.handle('township-check:preview', (): Promise<TownshipCheckPreview> => previewTownshipCheck())
  ipcMain.handle('township-check:apply', (_event, input: { selectedKeys?: unknown }): Promise<TownshipCheckApplyResult> =>
    applyTownshipCheck({ selectedKeys: Array.isArray(input?.selectedKeys) ? input.selectedKeys.map(String) : [] })
  )
  ipcMain.handle('township-check:revert-last', (): Promise<TownshipCheckRevertResult> => revertLastTownshipCheck())
  // 退休房补调整：读人员明细导出 → 比对 → 勾选写入退休工资
  ipcMain.handle('retiree-housing:preview', (_event, input: { filePath?: unknown }): Promise<RetireeHousingPreview> =>
    previewRetireeHousing({ filePath: String(input?.filePath ?? '') })
  )
  ipcMain.handle('retiree-housing:apply', (_event, input: { filePath?: unknown; selectedKeys?: unknown }): Promise<RetireeHousingApplyResult> =>
    applyRetireeHousing({
      filePath: String(input?.filePath ?? ''),
      selectedKeys: Array.isArray(input?.selectedKeys) ? input.selectedKeys.map(String) : []
    })
  )
  ipcMain.handle('retiree-housing:revert-last', (): Promise<RetireeHousingRevertResult> => revertLastRetireeHousing())

  ipcMain.handle(
    'annual-adjustment:choose-files',
    (_event, request: AnnualAdjustmentChooseFilesRequest): Promise<AnnualAdjustmentFilePick[] | null> =>
      chooseAnnualAdjustmentFiles(request)
  )

  ipcMain.handle(
    'personal-tax:generate-import',
    (_event, input: PersonalTaxImportGenerateInput): Promise<PersonalTaxImportGenerateResult> =>
      generatePersonalTaxImportWorkbook(input)
  )

  ipcMain.handle(
    'social-base:preview',
    (_event, input: SocialBasePreviewInput): Promise<SocialBasePreview> =>
      previewSocialInsuranceBase(input)
  )

  ipcMain.handle(
    'social-base:export',
    (_event, input: SocialBaseExportInput): Promise<SocialBaseApplyResult> => exportSocialInsuranceBase(input)
  )

  ipcMain.handle(
    'social-base:apply',
    (_event, input: SocialBaseApplyInput): Promise<SocialBaseApplyResult> =>
      applySocialInsuranceBase(input)
  )

  ipcMain.handle(
    'performance-payroll:generate-from-history',
    (_event, input: PerformancePayrollHistoryGenerateInput): Promise<PerformancePayrollGenerateResult> =>
      generatePerformancePayrollFromHistory(input)
  )
}

function assertBriefInput(input: SalaryBriefPreviewInput): SalaryBriefPreviewInput {
  const filePath = String(input?.filePath ?? '')
  if (!/\.(xls|xlsx)$/i.test(filePath)) throw new Error('请选择调资简表 Excel 文件（.xls / .xlsx）')
  const assignments: Record<string, string> = {}
  for (const [code, idCard] of Object.entries(input?.assignments ?? {})) {
    if (typeof idCard === 'string' && idCard) assignments[String(code)] = idCard
  }
  return { filePath, assignments }
}
