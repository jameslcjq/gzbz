import { dialog } from 'electron'
import { mkdirSync } from 'node:fs'
import { basename } from 'node:path'
import { readUnitSettings } from './unitSettings'
import { getCachedImportFolder } from './excelImportWatcher'

import { getDataOutputPath, getUniqueDataOutputPath } from '../config/paths'
import { parseSalaryWorkbook } from './monthly-payroll/monthlyPayrollParsers'
import type {
  AnnualAdjustmentChooseFilesRequest,
  AnnualAdjustmentFilePick,
  PersonalTaxImportGenerateInput,
  PersonalTaxImportGenerateResult,
  SocialBaseApplyInput,
  SocialBaseApplyResult,
  SocialBasePreview,
  SocialBasePreviewInput
} from '../../shared/types'
import {
  PersonalTaxRow,
  applyIntegratedPlan,
  archiveConsumedImportFile,
  buildChangeDetailContext,
  buildPersonalTaxRows,
  buildSocialBaseChangeRows,
  buildSocialBaseIntegratedPlan,
  changedIdsFromPlan,
  num,
  resolveBuiltinTemplatePath,
  resolveSocialBaseManual,
  resolveSocialBaseSource,
  roundMoney,
  roundWholeMoney,
  seedIntegratedActiveFromSalarySummary,
  socialBaseRowsFromSalaryRows,
  timestamp,
  validateUpdatedSalaryInsuranceTotals,
  writeAnnualValuesBackToSalaryWorkbook,
  writeChangeDetailWorkbook,
  writeHousingDeclarationWorkbook,
  writePersonalTaxWorkbook,
  writeSocialInsuranceBaseWorkbook
} from './annualAdjustmentHelpers'
export async function chooseAnnualAdjustmentFiles(
  request: AnnualAdjustmentChooseFilesRequest
): Promise<AnnualAdjustmentFilePick[] | null> {
  // 默认打开当前导入目录：简表、人员明细导出这类下载文件通常就放在那里。
  let defaultPath: string | undefined
  try {
    defaultPath = getCachedImportFolder() || undefined
  } catch {
    defaultPath = undefined
  }
  const result = await dialog.showOpenDialog({
    title: request.title || '选择 Excel 文件',
    defaultPath,
    properties: request.multi ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [{ name: 'Excel 文件', extensions: ['xls', 'xlsx'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths.map((filePath) => ({ filePath, fileName: basename(filePath) }))
}




export async function generatePersonalTaxImportWorkbook(
  input: PersonalTaxImportGenerateInput
): Promise<PersonalTaxImportGenerateResult> {
  if (input.incomeFields.length === 0) throw new Error('请至少选择一个计入本期收入的工资字段')
  const rows = await buildPersonalTaxRows(input.incomeFields)
  if (rows.length === 0) throw new Error('在职工资没有可导出的人员')

  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const taxUnitStem = ((await readUnitSettings()).unitFullName || '').replace(/[\\/:*?"<>|\s]/g, '')
  const filePath = getUniqueDataOutputPath(
    taxUnitStem ? `${taxUnitStem}个税导入_${timestamp()}.xls` : `个税导入_${timestamp()}.xls`
  )
  await writePersonalTaxWorkbook(
    filePath,
    input.templateWorkbookPath ?? resolveBuiltinTemplatePath('正常工资薪金所得.xls'),
    rows
  )

  const sum = (field: keyof PersonalTaxRow): number =>
    roundMoney(rows.reduce((total, row) => total + num(row[field]), 0))

  return {
    ok: true,
    filePath,
    rowCount: rows.length,
    incomeTotal: sum('income'),
    pensionTotal: sum('pension'),
    medicalTotal: sum('medical'),
    unemploymentTotal: sum('unemployment'),
    housingTotal: sum('housing'),
    annuityTotal: sum('annuity')
  }
}



export async function previewSocialInsuranceBase(input: SocialBasePreviewInput): Promise<SocialBasePreview> {
  const source = await resolveSocialBaseSource(input)
  const baseRows = socialBaseRowsFromSalaryRows(source.salaryRows)
  if (baseRows.length === 0) throw new Error('没有可导出的人员（数据源中缺少可计算社保基数的工资字段）')
  const plan = await buildSocialBaseIntegratedPlan(source.people)
  const { changed } = changedIdsFromPlan(plan)
  const housingAmountTotal = roundMoney(
    source.salaryRows.reduce((total, row) => total + roundWholeMoney(row.housing), 0)
  )
  const warnings = [...source.warnings]
  if (plan.existingRowCount === 0) {
    warnings.push('在职工资当前为空，确认后将按数据源人员直接写入在职工资。')
  }
  return {
    dataSourceMode: input.dataSourceMode,
    unitName: source.unitName,
    personCount: baseRows.length,
    changedPeopleCount: changed.size,
    baseTotal: roundMoney(baseRows.reduce((total, row) => total + row.base, 0)),
    housingAmountTotal,
    autoChanges: plan.autoChanges.map(({ updates: _updates, ...rest }) => rest).slice(0, 500),
    manualChanges: plan.manual
      .map(({ batchRows: _batchRows, ...rest }) => rest),
    missing: plan.missing.slice(0, 5000),
    canWriteSalaryWorkbook: source.canWriteSalaryWorkbook,
    housingAccountAvailable: Boolean(input.housingAccountWorkbookPath),
    warnings
  }
}


export async function applySocialInsuranceBase(input: SocialBaseApplyInput): Promise<SocialBaseApplyResult> {
  const source = await resolveSocialBaseSource(input)
  const baseRows = socialBaseRowsFromSalaryRows(source.salaryRows)
  if (baseRows.length === 0) throw new Error('没有可导出的人员（数据源中缺少可计算社保基数的工资字段）')
  const unitSettings = await readUnitSettings()

  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const stamp = timestamp()
  const warnings = [...source.warnings]

  // 算一次计划：既用于 DB 回写，也用于变动明细的"变动人员"判定
  const plan = await buildSocialBaseIntegratedPlan(source.people)
  const { changed: changedIds, manual: manualIds } = changedIdsFromPlan(plan)
  // R-GZ-20261014-21：所有待选项必须有明确选择，在任何工资文件写回之前检查。
  const changes = input.writeDatabase
    ? [...plan.autoChanges, ...resolveSocialBaseManual(plan.manual, input.batchSelections)]
    : []

  // 1) 回写花名册（可叠加，仅工资表数据源）+ 复核闸门（五险一金合计一致）
  let salaryOutputPath: string | undefined
  let salaryBackupPath: string | undefined
  let salaryApplied: number | undefined
  if (source.canWriteSalaryWorkbook && input.salaryWorkbookPath) {
    const writeBack = await writeAnnualValuesBackToSalaryWorkbook({
      salaryWorkbookPath: input.salaryWorkbookPath,
      outputDir,
      stamp,
      people: source.people
    })
    salaryOutputPath = writeBack.salaryOutputPath
    salaryBackupPath = writeBack.salaryBackupPath
    salaryApplied = writeBack.salaryApplied
    validateUpdatedSalaryInsuranceTotals(source.people, await parseSalaryWorkbook(writeBack.salaryOutputPath))
  }

  // 2) 回写数据库在职工资（可叠加，按批次；applyIntegratedPlan 内部按公式重算应发/扣款/实发）
  let integratedApplied = 0
  if (input.writeDatabase) {
    if (plan.existingRowCount === 0) {
      if (salaryOutputPath) {
        integratedApplied = await seedIntegratedActiveFromSalarySummary(
          await parseSalaryWorkbook(salaryOutputPath),
          source.people
        )
      } else {
        warnings.push('在职工资为空且无工资表可作为种子数据，已跳过数据库回写。')
      }
    } else {
      await applyIntegratedPlan({ changes, manual: [], missing: [], existingRowCount: plan.existingRowCount })
      integratedApplied = changes.length
    }
  } else if (plan.manual.length > 0 || plan.autoChanges.length > 0) {
    warnings.push('本次未勾选回写数据库，五险一金未写入在职工资（仅生成导入表/变动明细）。')
  }

  // 3) 导入表：社保基数、公积金（个税由其独立按钮生成，不在此流程）
  const unitStem = (source.unitName || '').replace(/[\\/:*?"<>|\s]/g, '')
  const socialBasePath = getUniqueDataOutputPath(
    unitStem ? `${unitStem}社保基数调整_${stamp}.xlsx` : `社保基数调整_${stamp}.xlsx`
  )
  await writeSocialInsuranceBaseWorkbook(
    socialBasePath,
    input.socialBaseTemplatePath ?? resolveBuiltinTemplatePath('参保职工列表模板.xlsx'),
    baseRows
  )

  let housingDeclarationPath: string | undefined
  let housingMissingLogPath: string | undefined
  let housingAmountTotal: number | undefined
  if (input.housingAccountWorkbookPath) {
    const housingOutput = await writeHousingDeclarationWorkbook({
      outputDir,
      stamp,
      unitName: source.unitName,
      templateWorkbookPath: input.housingTemplatePath ?? resolveBuiltinTemplatePath('grjcjsList.xls'),
      salaryRows: source.salaryRows,
      housingByIdCard: source.housingByIdCard
    })
    housingDeclarationPath = housingOutput.workbookPath
    housingMissingLogPath = housingOutput.missingLogPath
    housingAmountTotal = housingOutput.amountTotal
    const archived = archiveConsumedImportFile(input.housingAccountWorkbookPath)
    if (archived) warnings.push(`grxxlist.xls 已归档到已导入目录：${archived}`)
  }

  // 4) 变动明细表（只列五险一金有变动的人，数值为变动后新值）
  let changeDetailPath: string | undefined
  const changeRows = buildSocialBaseChangeRows(source.people, changedIds, manualIds)
  if (changeRows.length > 0) {
    changeDetailPath = getUniqueDataOutputPath(`社保个税_五险一金变动明细_${stamp}.xlsx`)
    writeChangeDetailWorkbook(changeDetailPath, buildChangeDetailContext(unitSettings, source.unitName), changeRows)
  }

  const messages = [`社保基数 ${baseRows.length} 人，五险一金变动 ${changedIds.size} 人`]
  if (salaryApplied) messages.push(`工资表回写 ${salaryApplied} 人`)
  if (integratedApplied) messages.push(`在职工资回写 ${integratedApplied} 项`)

  return {
    ok: true,
    message: `已生成：${messages.join('，')}`,
    socialBasePath,
    housingDeclarationPath,
    housingMissingLogPath,
    changeDetailPath,
    changedPeopleCount: changedIds.size,
    salaryOutputPath,
    salaryBackupPath,
    salaryApplied,
    integratedApplied,
    baseTotal: roundMoney(baseRows.reduce((total, row) => total + row.base, 0)),
    housingAmountTotal,
    warnings
  }
}
