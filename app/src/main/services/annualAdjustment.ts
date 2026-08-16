import { app, dialog } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import * as XLSX from 'xlsx'
import { all, getDatabase, refreshAllPersonnelStatuses, run, runWithLastId } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { readUnitSettings } from './unitSettings'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import { getDataPath, getDataOutputPath, getUniqueDataOutputPath } from '../config/paths'
import { parseSalaryWorkbook } from './monthly-payroll/monthlyPayrollParsers'
import { writeSalaryImportWorkbook } from './monthly-payroll/salaryImportWorkbook'
import { readMonthlyPayrollSettings } from './monthly-payroll/monthlyPayrollSettings'
import {
  applyIntegratedComputedFieldsForUpdate,
  applyIntegratedComputedFieldsToRows
} from './monthly-payroll/integratedPayrollRules'
import { activeBackpayAdjustmentTotals } from './monthly-payroll/salaryBackpayAdjustments'
import type { PayrollPerson, SalarySummary } from './monthly-payroll/monthlyPayrollTypes'
import type {
  AnnualAdjustmentApplyInput,
  AnnualAdjustmentApplyResult,
  AnnualAdjustmentChooseFilesRequest,
  AnnualAdjustmentFilePick,
  AnnualAdjustmentPreview,
  AnnualAdjustmentPreviewInput,
  AnnualAdjustmentPreviewSummary,
  AnnualAdjustmentSourceRow,
  AnnualIntegratedChangePreview,
  PersonalTaxImportGenerateInput,
  PersonalTaxImportGenerateResult,
  SocialBaseApplyInput,
  SocialBaseApplyResult,
  SocialBaseBatchSelection,
  SocialBaseChangeRow,
  SocialBaseManualChange,
  SocialBasePreview,
  SocialBasePreviewInput,
  SocialInsuranceBaseExportInput,
  SocialInsuranceBaseExportResult,
  UnitSettings,
  WorksheetRecordValue
} from '../../shared/types'
import {
  ACTIVE_SEED_FIELD_SOURCES,
  AnnualHousingAccountRow,
  AnnualInsuranceFile,
  AnnualInsuranceKind,
  AnnualInsuranceSourceRow,
  AnnualNameIdCardMismatch,
  AnnualSalaryRow,
  AnnualSourcePerson,
  CHANGE_DETAIL_REMARK_OPTIONS,
  CHANGE_DETAIL_SALARY_BATCHES,
  CHANGE_DETAIL_SALARY_TYPES,
  ChangeDetailContext,
  HOUSING_FUND_FORMULA_FIELDS,
  HousingDeclarationWriteResult,
  INTEGRATED_FIELDS,
  IntegratedChange,
  IntegratedPlan,
  IntegratedUpdate,
  PersonalTaxRow,
  ReadSourcesResult,
  SALARY_FIXED_COLUMNS,
  SOCIAL_BASE_FORMULA_FIELDS,
  SOCIAL_BASE_INSURANCE_HEADERS,
  SocialBaseManualResolvable,
  SocialBasePlan,
  SocialBaseResolvedSource,
  SocialInsuranceBaseRow,
  TAX_HEADERS,
  annualSalaryWriteColumns,
  appendChangeDetailLookupSheets,
  appendSingleColumnSheet,
  applyIntegratedPlan,
  archiveConsumedImportFile,
  buildAnnualIntegratedPlan,
  buildAnnualSalaryRowsFromActiveWorksheet,
  buildChangeDetailContext,
  buildIntegratedActiveSeedRow,
  buildMissingIntegratedWarnings,
  buildPersonalTaxRows,
  buildPreviewSummary,
  buildSocialBaseChangeRows,
  buildSocialBaseIntegratedPlan,
  buildWriteHousingDeclarationTemplateScript,
  buildWritePersonalTaxTemplateScript,
  buildWriteSalaryScript,
  buildWriteSocialBaseTemplateScript,
  calculateHousingFundAmount,
  calculatePersonalInsuranceAmounts,
  calculateSocialInsuranceBase,
  calculateSocialInsuranceBaseRaw,
  canFillTemplateViaExcel,
  changedIdsFromPlan,
  clearSheetRange,
  decideIntegratedUpdate,
  existsForRead,
  fillTemplateViaExcel,
  findColumnNearby,
  findHeaderColumn,
  findHousingAccountHeader,
  findSalaryTotalRowIndex,
  findWorksheetHeader,
  getSheetLastColumn,
  getSheetLastRow,
  getSheetRange,
  inferInsuranceField,
  inferInsuranceKindFromRate,
  looksLikeIdCard,
  normalizeHeaderText,
  normalizeIdCard,
  normalizeInsuranceRate,
  num,
  peopleFromSalaryRows,
  prepareAnnualSources,
  psString,
  rangeSum,
  readAnnualInsuranceRowsFromWorkbook,
  readAnnualSalaryRowsByFixedColumns,
  readAnnualSalaryRowsByHeader,
  readAnnualSalaryRowsFromWorkbook,
  readAnnualSources,
  readHousingAccountRowsFromWorkbook,
  readWorkbookFromFile,
  resolveBuiltinTemplatePath,
  resolveDefaultActiveSalaryType,
  resolveSocialBaseManual,
  resolveSocialBaseSource,
  roundMoney,
  roundUpWholeMoney,
  roundWholeMoney,
  runPowerShellScript,
  safeFileStem,
  salaryPersonNumber,
  salaryRowFieldReader,
  seedIntegratedActiveFromSalarySummary,
  setCellAsText,
  setCellValue,
  setSheetAndRowValue,
  setSheetRef,
  sheetToRows,
  socialBaseRowsFromSalaryRows,
  syncIntegratedUnitNameForPeople,
  text,
  timestamp,
  updateSalaryDerivedCells,
  updateSalaryTotalRow,
  validateAnnualInput,
  validateUpdatedSalaryInsuranceTotals,
  writeAnnualValuesBackToSalaryWorkbook,
  writeAnnualValuesToSalaryWorkbook,
  writeChangeDetailWorkbook,
  writeHousingDeclarationWorkbook,
  writePersonalTaxWorkbook,
  writeRowValues,
  writeSocialInsuranceBaseWorkbook,
  writeWorkbook
} from './annualAdjustmentHelpers'


export async function chooseAnnualAdjustmentFiles(
  request: AnnualAdjustmentChooseFilesRequest
): Promise<AnnualAdjustmentFilePick[] | null> {
  const result = await dialog.showOpenDialog({
    title: request.title || '选择 Excel 文件',
    properties: request.multi ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [{ name: 'Excel 文件', extensions: ['xls', 'xlsx'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths.map((filePath) => ({ filePath, fileName: basename(filePath) }))
}


export async function previewAnnualAdjustment(
  input: AnnualAdjustmentPreviewInput
): Promise<AnnualAdjustmentPreview> {
  validateAnnualInput(input)
  const sources = await readAnnualSources(input)
  const prepared = prepareAnnualSources(sources)
  const integratedPlan = await buildAnnualIntegratedPlan(prepared.people)
  return {
    unitName: sources.unitName,
    summary: buildPreviewSummary(sources, prepared, integratedPlan),
    sourceRows: prepared.sourceRows.slice(0, 200),
    integratedChanges: integratedPlan.changes.slice(0, 100),
    manualIntegratedChanges: integratedPlan.manual.slice(0, 100)
  }
}


export async function applyAnnualAdjustment(
  input: AnnualAdjustmentApplyInput
): Promise<AnnualAdjustmentApplyResult> {
  validateAnnualInput(input)
  const sources = await readAnnualSources(input)
  const prepared = prepareAnnualSources(sources, {
    confirmNameIdCardMismatch: Boolean(input.confirmNameIdCardMismatch)
  })
  if (prepared.nameIdCardMismatches.length > 0 && !input.confirmNameIdCardMismatch) {
    throw new Error(
      `发现 ${prepared.nameIdCardMismatches.length} 条同名但身份证不同的五险一金明细，需要人工确认后再继续。`
    )
  }
  const integratedPlan = await buildAnnualIntegratedPlan(prepared.people)
  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const stamp = timestamp()

  const salaryBackupPath = getUniqueDataOutputPath(
    `社保个税_${safeFileStem(input.salaryWorkbookPath)}_原始备份_${stamp}${extname(input.salaryWorkbookPath) || '.xlsx'}`
  )
  copyFileSync(input.salaryWorkbookPath, salaryBackupPath)
  const salaryOutputPath = input.salaryWorkbookPath
  const salaryApplied = await writeAnnualValuesToSalaryWorkbook({
    salaryWorkbookPath: salaryBackupPath,
    outputPath: salaryOutputPath,
    people: prepared.people
  })

  let salaryImportSource: SalarySummary | undefined
  const readUpdatedSalary = async (): Promise<SalarySummary> => {
    salaryImportSource ??= await parseSalaryWorkbook(salaryOutputPath)
    return salaryImportSource
  }
  validateUpdatedSalaryInsuranceTotals(prepared.people, await readUpdatedSalary())

  let integratedApplied = 0
  let integratedInserted = 0
  let integratedUnitNameUpdated = 0
  if (input.confirmIntegratedWriteBack) {
    if (integratedPlan.existingRowCount === 0) {
      integratedInserted = await seedIntegratedActiveFromSalarySummary(await readUpdatedSalary(), prepared.people)
    } else {
      await applyIntegratedPlan(integratedPlan)
      integratedApplied = integratedPlan.changes.length
      integratedUnitNameUpdated = await syncIntegratedUnitNameForPeople(prepared.people)
    }
  }

  let salaryImportPath: string | undefined
  const salaryImportWarnings: string[] = []
  try {
    const salaryImportSource = await readUpdatedSalary()
    const candidatePath = getUniqueDataOutputPath(`社保个税_工资导入_五险一金_${stamp}.xls`)
    await writeSalaryImportWorkbook(candidatePath, salaryImportSource)
    salaryImportPath = candidatePath
  } catch (error) {
    salaryImportWarnings.push(
      `工资导入文件生成失败：${error instanceof Error ? error.message : String(error)}`
    )
  }

  let housingDeclarationPath: string | undefined
  let housingMissingLogPath: string | undefined
  if (input.housingAccountWorkbookPath) {
    const housingOutput = await writeHousingDeclarationWorkbook({
      outputDir,
      stamp,
      unitName: sources.unitName,
      templateWorkbookPath: resolveBuiltinTemplatePath('grjcjsList.xls'),
      salaryRows: sources.salaryRows,
      housingByIdCard: prepared.housingByIdCard
    })
    housingDeclarationPath = housingOutput.workbookPath
    housingMissingLogPath = housingOutput.missingLogPath
  }

  const integratedMessages: string[] = []
  if (integratedInserted) {
    integratedMessages.push(`在职工资新增 ${integratedInserted} 人`)
  } else {
    if (integratedApplied) integratedMessages.push(`在职工资回写 ${integratedApplied} 项`)
    if (integratedUnitNameUpdated) integratedMessages.push(`单位名称修正 ${integratedUnitNameUpdated} 行`)
  }
  const integratedMessage = integratedMessages.length ? `，${integratedMessages.join('，')}` : ''

  return {
    ok: true,
    message: `已更新五险一金工资表，工资表写回 ${salaryApplied} 人${integratedMessage}`,
    salaryOutputPath,
    salaryBackupPath,
    salaryImportPath,
    housingDeclarationPath,
    housingMissingLogPath,
    salaryApplied,
    integratedApplied,
    integratedInserted,
    integratedManualCount: integratedPlan.manual.length,
    warnings: [
      ...prepared.warnings,
      ...salaryImportWarnings,
      ...(integratedInserted ? [] : buildMissingIntegratedWarnings(integratedPlan.missing)),
      ...(integratedPlan.manual.length
        ? [`在职工资有 ${integratedPlan.manual.length} 项需要人工判断，未自动回写`]
        : [])
    ]
  }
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


export async function exportSocialInsuranceBaseWorkbook(
  input: SocialInsuranceBaseExportInput
): Promise<SocialInsuranceBaseExportResult> {
  if (input.baseFields.length === 0) throw new Error('请至少选择一个计入社保基数的工资字段')

  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const stamp = timestamp()

  let salaryRows: AnnualSalaryRow[]
  let housingByIdCard = new Map<string, AnnualHousingAccountRow>()
  let unitName = ''
  let salaryOutputPath: string | undefined
  let salaryBackupPath: string | undefined
  let salaryApplied: number | undefined
  const warnings: string[] = []

  if (input.salaryWorkbookPath) {
    const sources = await readAnnualSources({
      salaryWorkbookPath: input.salaryWorkbookPath,
      housingAccountWorkbookPath: input.housingAccountWorkbookPath,
      insuranceDetailWorkbookPaths: input.insuranceDetailWorkbookPaths ?? []
    })
    const prepared = prepareAnnualSources(sources)
    salaryRows = sources.salaryRows
    housingByIdCard = prepared.housingByIdCard
    unitName = sources.unitName
    warnings.push(...prepared.warnings)
    if (prepared.nameIdCardMismatches.length > 0) {
      warnings.push(
        `有 ${prepared.nameIdCardMismatches.length} 条五险明细同名但身份证不同，已跳过这些明细的工资表回写。`
      )
    }

    const writeBack = await writeAnnualValuesBackToSalaryWorkbook({
      salaryWorkbookPath: input.salaryWorkbookPath,
      outputDir,
      stamp,
      people: prepared.people
    })
    salaryOutputPath = writeBack.salaryOutputPath
    salaryBackupPath = writeBack.salaryBackupPath
    salaryApplied = writeBack.salaryApplied
    validateUpdatedSalaryInsuranceTotals(prepared.people, await parseSalaryWorkbook(writeBack.salaryOutputPath))
  } else {
    warnings.push(
      '未检测到工资表，本次仅用本地「在职工资」数据生成社保基数/公积金导入，未回写五险一金到工资表。请确认导入文件夹中有工资表后刷新重试。'
    )
    salaryRows = await buildAnnualSalaryRowsFromActiveWorksheet()
    if (input.housingAccountWorkbookPath) {
      housingByIdCard = await readHousingAccountRowsFromWorkbook(input.housingAccountWorkbookPath)
    }
    const settings = await readUnitSettings()
    unitName = settings.unitFullName || ''
  }

  const rows = socialBaseRowsFromSalaryRows(salaryRows)
  if (rows.length === 0) throw new Error('在职工资没有可导出的人员')

  const filePath = getUniqueDataOutputPath(`社保个税_参保职工列表_社保基数_${stamp}.xlsx`)
  await writeSocialInsuranceBaseWorkbook(
    filePath,
    input.templateWorkbookPath ?? resolveBuiltinTemplatePath('参保职工列表模板.xlsx'),
    rows
  )

  let housingDeclarationPath: string | undefined
  let housingMissingLogPath: string | undefined
  let housingRowCount: number | undefined
  let housingAmountTotal: number | undefined
  if (input.housingAccountWorkbookPath) {
    const housingOutput = await writeHousingDeclarationWorkbook({
      outputDir,
      stamp,
      unitName,
      templateWorkbookPath: resolveBuiltinTemplatePath('grjcjsList.xls'),
      salaryRows,
      housingByIdCard
    })
    housingDeclarationPath = housingOutput.workbookPath
    housingMissingLogPath = housingOutput.missingLogPath
    housingRowCount = housingOutput.rowCount
    housingAmountTotal = housingOutput.amountTotal
    // 公积金导入已生成，grxxlist.xls 归档到已导入目录，避免再次被识别。
    const archived = archiveConsumedImportFile(input.housingAccountWorkbookPath)
    if (archived) warnings.push(`grxxlist.xls 已归档到已导入目录：${archived}`)
  } else {
    // 公积金个人账号只能来自 grxxlist；缺此文件则无法生成可导入公积金系统的表，明确提示而非静默跳过。
    warnings.push(
      '未检测到公积金账号文件（文件名 grxxlist 开头），本次只生成了社保基数，未生成公积金导入表。请把公积金个人信息列表放进导入文件夹后重试。'
    )
  }

  return {
    ok: true,
    filePath,
    housingDeclarationPath,
    housingMissingLogPath,
    salaryOutputPath,
    salaryBackupPath,
    salaryApplied,
    rowCount: rows.length,
    baseTotal: roundMoney(rows.reduce((total, row) => total + row.base, 0)),
    housingRowCount,
    housingAmountTotal,
    warnings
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
      .map(({ batchRows: _batchRows, ...rest }) => rest)
      .slice(0, 500),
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
      const changes = [...plan.autoChanges, ...resolveSocialBaseManual(plan.manual, input.batchSelections)]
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
