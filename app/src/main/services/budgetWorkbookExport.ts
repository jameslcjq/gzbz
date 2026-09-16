import { mkdirSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { all, getDatabase } from '../db/connection'
import { getWorksheetLocalColumns, quoteIdentifier } from '../db/schema'
import { getDataOutputPath, getUniqueDataOutputPath } from '../config/paths'
import type {
  BudgetWorkbookExportFileResult,
  BudgetWorkbookExportResult,
  RuleResult
} from '../../shared/types'
import { fillTemplateViaExcel, psString, resolveBuiltinTemplatePath } from './annualAdjustmentHelpers'
import { getWorksheetByName, tableNameOf } from './worksheetTable'
import {
  buildReviewHighlights,
  findCrossBudgetDuplicates,
  outputChangeType,
  validateBudgetRows
} from '../../shared/budgetReviewHighlights'

type BudgetWorksheetName = BudgetWorkbookExportFileResult['worksheetName']
type Row = Record<string, unknown>

type BudgetTemplateConfig = {
  worksheetName: BudgetWorksheetName
  sheetName: string
  fileName: string
  expectedColumnCount: number
}

const budgetTemplateConfigs: BudgetTemplateConfig[] = [
  {
    worksheetName: '预算在职',
    sheetName: '事业在职在编人员信息情况表',
    fileName: '事业在职在编人员信息情况表.xls',
    expectedColumnCount: 95
  },
  {
    worksheetName: '预算退休',
    sheetName: '事业退休人员信息情况表',
    fileName: '事业退休人员信息情况表.xls',
    expectedColumnCount: 78
  },
  {
    worksheetName: '预算其他',
    sheetName: '其他人员表',
    fileName: '其他人员表.xls',
    expectedColumnCount: 60
  }
]

function timestamp(now = new Date()): string {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join('')
}


function normalizeCellValue(value: unknown, controlType: number, columnName: string): string | number {
  if (columnName === '变动类型*') return outputChangeType(value)
  if (value === null || value === undefined) return ''
  if ([6, 31].includes(controlType)) {
    const numberValue = Number(value)
    return Number.isFinite(numberValue) ? numberValue : ''
  }
  return String(value)
}

function buildWriteBudgetTemplateScript(input: {
  templateWorkbookPath: string
  outputPath: string
  sheetName: string
  dataPath: string
}): string {
  const templatePath = psString(input.templateWorkbookPath)
  const outputPath = psString(input.outputPath)
  const sheetName = psString(input.sheetName)
  const dataPath = psString(input.dataPath)
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$TemplatePath = ${templatePath}
$OutputPath = ${outputPath}
$SheetName = ${sheetName}
$DataPath = ${dataPath}

$xl = $null
$wb = $null
$ws = $null
try {
  if (-not (Test-Path (Split-Path -Parent $OutputPath))) {
    New-Item -ItemType Directory -Path (Split-Path -Parent $OutputPath) -Force | Out-Null
  }
  Copy-Item -LiteralPath $TemplatePath -Destination $OutputPath -Force
  $payload = Get-Content -LiteralPath $DataPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $rows = @($payload.rows)
  $columnCount = [int]$payload.columnCount

  $xl = New-Object -ComObject Excel.Application
  $xl.Visible = $false
  $xl.DisplayAlerts = $false
  $xl.ScreenUpdating = $false
  $wb = $xl.Workbooks.Open($OutputPath, 3, $false)
  $ws = $wb.Worksheets.Item($SheetName)

  $used = $ws.UsedRange
  $lastRow = [int]($used.Row + $used.Rows.Count - 1)
  $totalRow = 0
  for ($rowIndex = 1; $rowIndex -le $lastRow; $rowIndex++) {
    if (([string]$ws.Cells.Item($rowIndex, 1).Text).Trim() -eq '合计') {
      $totalRow = $rowIndex
      break
    }
  }
  if ($totalRow -le 0) { throw '模板中未找到“合计”行' }

  # 保持模板格式，只更新已取消的旧表头括注；另一处基础绩效奖不受影响。
  for ($headerRow = 1; $headerRow -lt $totalRow; $headerRow++) {
    for ($headerColumn = 1; $headerColumn -le $columnCount; $headerColumn++) {
      $headerCell = $ws.Cells.Item($headerRow, $headerColumn)
      if (([string]$headerCell.Text).Trim() -eq '基础绩效奖（教师奖励性补贴）') {
        $headerCell.Value2 = '基础绩效奖'
      }
    }
  }

  $count = [int]$rows.Count
  if ($count -gt 0) {
    $insertRange = $ws.Range(
      $ws.Cells.Item($totalRow, 1),
      $ws.Cells.Item($totalRow + $count - 1, $columnCount)
    )
    $insertRange.Insert(-4121) | Out-Null

    $target = $ws.Range(
      $ws.Cells.Item($totalRow, 1),
      $ws.Cells.Item($totalRow + $count - 1, $columnCount)
    )
    $formatSource = $ws.Range(
      $ws.Cells.Item($totalRow + $count, 1),
      $ws.Cells.Item($totalRow + $count, $columnCount)
    )
    $formatSource.Copy() | Out-Null
    $target.PasteSpecial(-4122) | Out-Null
    # 清剪贴板“蚂蚁线”仅为清理，纯内网 Excel 版本 XlCutCopyMode 枚举不接受 0/False 会抛异常，
    # best-effort 吞掉即可（无头 Excel 下这条本就不影响结果）。
    try { $xl.CutCopyMode = $false } catch {}
    $target.ClearContents() | Out-Null

    $textColumnSet = @{}
    foreach ($columnIndex in @($payload.textColumnIndexes)) {
      $textColumnSet[[int]$columnIndex] = $true
    }
    $data = New-Object 'object[,]' $count, $columnCount
    for ($rowIndex = 0; $rowIndex -lt $count; $rowIndex++) {
      $sourceRow = @($rows[$rowIndex])
      for ($columnIndex = 0; $columnIndex -lt $columnCount; $columnIndex++) {
        $value = $sourceRow[$columnIndex]
        if ($textColumnSet.ContainsKey($columnIndex) -and $null -ne $value -and ([string]$value).Length -gt 0) {
          # Excel 对整块 Value2 写入仍可能把身份证、单位代码等文本自动转成数字；
          # 前置单引号强制按文本入格，单引号本身不会显示。
          $value = "'" + [string]$value
        }
        $data[$rowIndex, $columnIndex] = $value
      }
    }
    foreach ($columnIndex in @($payload.textColumnIndexes)) {
      $excelColumn = [int]$columnIndex + 1
      $ws.Range(
        $ws.Cells.Item($totalRow, $excelColumn),
        $ws.Cells.Item($totalRow + $count - 1, $excelColumn)
      ).NumberFormat = '@'
    }
    $target.Value2 = $data

    # 人工核对标色（Interior.Color 用 BGR 十进制）：
    #   信息新增 整行浅黄 —— 新增人员的全部信息都需人工审核
    #   信息删除 整行浅灰 —— 本次将从预算中移除
    #   空的必填项 浅红   —— 必须补齐后才能报送
    $colorNew = 13431551
    $colorDelete = 14277081
    $colorMissing = 13551615
    foreach ($rowIndex in @($payload.newRowIndexes)) {
      $excelRow = $totalRow + [int]$rowIndex
      $ws.Range($ws.Cells.Item($excelRow, 1), $ws.Cells.Item($excelRow, $columnCount)).Interior.Color = $colorNew
    }
    foreach ($rowIndex in @($payload.deleteRowIndexes)) {
      $excelRow = $totalRow + [int]$rowIndex
      $ws.Range($ws.Cells.Item($excelRow, 1), $ws.Cells.Item($excelRow, $columnCount)).Interior.Color = $colorDelete
    }
    foreach ($cell in @($payload.missingRequiredCells)) {
      $excelRow = $totalRow + [int]$cell[0]
      $excelColumn = [int]$cell[1] + 1
      $ws.Cells.Item($excelRow, $excelColumn).Interior.Color = $colorMissing
    }
  }

  $wb.Save()
  $wb.Close($false)
  $xl.Quit()
  exit 0
} catch {
  try { if ($wb) { $wb.Close($false) } } catch {}
  try { if ($xl) { $xl.Quit() } } catch {}
  Write-Error $_.Exception.Message
  exit 1
} finally {
  if ($ws) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ws) | Out-Null }
  if ($wb) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) | Out-Null }
  if ($xl) { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl) | Out-Null }
  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()
}
`
}

export async function generateBudgetWorkbookFiles(): Promise<BudgetWorkbookExportResult> {
  if (process.platform !== 'win32') throw new Error('生成预算表格需要 Windows Excel')

  const database = await getDatabase()
  const prepared: Array<{
    config: BudgetTemplateConfig
    rows: Row[]
    columnNames: string[]
    controlTypes: number[]
    textColumnIndexes: number[]
    templatePath: string
  }> = []
  const validationErrors: string[] = []
  const preparedForDuplicateCheck: Array<{ worksheetName: BudgetWorksheetName; rows: Row[] }> = []

  for (const config of budgetTemplateConfigs) {
    const worksheet = getWorksheetByName(config.worksheetName)
    const columns = getWorksheetLocalColumns(worksheet)
    if (columns.length !== config.expectedColumnCount) {
      throw new Error(
        `${config.worksheetName}字段数为 ${columns.length}，与内置模板 ${config.expectedColumnCount} 列不一致，请先检查字段结构`
      )
    }
    const rows = await all<Row>(
      database,
      `SELECT * FROM ${tableNameOf(worksheet)}
       ORDER BY CAST(${quoteIdentifier('序号')} AS REAL), ${quoteIdentifier('id')}`
    )
    const columnNames = columns.map((column) => column.columnName)
    validationErrors.push(...validateBudgetRows(config.worksheetName, rows, columnNames))
    preparedForDuplicateCheck.push({ worksheetName: config.worksheetName, rows })

    const templatePath = resolveBuiltinTemplatePath(config.fileName)
    if (!templatePath) throw new Error(`未找到内置模板：${config.fileName}`)
    prepared.push({
      config,
      rows,
      columnNames,
      controlTypes: columns.map((column) => column.field.controlType),
      textColumnIndexes: columns
        .map((column, index) => ({
          index,
          name: column.columnName
        }))
        .filter(({ name }) =>
          /代码|号码|卡号|人员序号|财政生效年月/.test(name)
        )
        .map(({ index }) => index),
      templatePath
    })
  }

  validationErrors.push(...findCrossBudgetDuplicates(preparedForDuplicateCheck))

  if (validationErrors.length) {
    const examples = validationErrors.slice(0, 20).join('；')
    const more = validationErrors.length > 20 ? `；另有 ${validationErrors.length - 20} 项` : ''
    throw new Error(`预算三张表尚未满足导入条件，共 ${validationErrors.length} 项：${examples}${more}`)
  }

  const outputDir = getDataOutputPath()
  mkdirSync(outputDir, { recursive: true })
  const stamp = timestamp()
  const files: BudgetWorkbookExportFileResult[] = []

  for (const item of prepared) {
    // 数据输出平铺：文件名带「预算三张表」前缀 + 时间戳，同名自动加序号绝不覆盖。
    const ext = extname(item.config.fileName) || '.xlsx'
    const stem = basename(item.config.fileName, extname(item.config.fileName))
    const outputPath = getUniqueDataOutputPath(`预算三张表_${stem}_${stamp}${ext}`)
    const matrix = item.rows.map((row) =>
      item.columnNames.map((columnName, index) =>
        normalizeCellValue(row[columnName], item.controlTypes[index], columnName)
      )
    )
    await fillTemplateViaExcel(
      (dataPath) =>
        buildWriteBudgetTemplateScript({
          templateWorkbookPath: item.templatePath,
          outputPath,
          sheetName: item.config.sheetName,
          dataPath
        }),
      {
        columnCount: item.columnNames.length,
        textColumnIndexes: item.textColumnIndexes,
        rows: matrix,
        ...buildReviewHighlights(item.rows, item.columnNames)
      },
      `生成${item.config.fileName}失败`
    )
    files.push({
      worksheetName: item.config.worksheetName,
      fileName: basename(outputPath),
      filePath: outputPath,
      rowCount: item.rows.length
    })
  }

  return {
    outputDir,
    totalRows: files.reduce((sum, file) => sum + file.rowCount, 0),
    files
  }
}

export async function runBudgetWorkbookExportWorkflow(): Promise<RuleResult> {
  const result = await generateBudgetWorkbookFiles()
  return {
    ok: true,
    affectedRows: result.totalRows,
    messages: [
      `预算三张表已生成：${result.files.map((file) => `${file.worksheetName} ${file.rowCount} 人`).join('，')}`
    ],
    warnings: [],
    budgetExport: result
  }
}
