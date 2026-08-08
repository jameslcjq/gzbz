import { describe, expect, it } from 'vitest'
import {
  buildPrintSalaryScript,
  buildSalaryPageSummaryScript,
  type SalaryScriptInput
} from '../../src/main/services/monthly-payroll/salaryPrintScripts'

/**
 * 工资表打印脚本的两条铁律。
 *
 * 一、**打印与页数统计的版式必须逐字一致**。统计出来的页数会写进报销凭证的附件数，
 *     两边版式差一点，报出去的页数就是错的。以前这两段是各抄一份的，2.5.14 加 130mm、
 *     2.5.17 改下边距反算，两次都要改两处——改漏一处不报错，只是页数悄悄错掉。
 *
 * 二、**工资表不套用「发票」纸型**。那个默认值是从独立报账版的凭证套打抄来的，
 *     导致任何定义过「发票」自定义纸型的打印机都把工资表打到发票纸上。
 */

const baseInput: SalaryScriptInput = {
  salaryWorkbookPath: 'D:/x/工资表.xlsx',
  printerName: 'JM153',
  salarySheetNames: ['公办在职', '遗补', '遗属补助']
}

/** 取出脚本里的版式设置段（PageSetup 到重复标题行为止）。 */
function pageSetupBlock(script: string): string {
  const start = script.indexOf('$pageSetup = $ws.PageSetup')
  const end = script.indexOf('PrintTitleRows', start)
  expect(start, '脚本里应当有 PageSetup 段').toBeGreaterThan(-1)
  expect(end, '脚本里应当设置重复标题行').toBeGreaterThan(start)
  return script.slice(start, script.indexOf('\n', end))
}

describe('工资表打印脚本', () => {
  const printScript = buildPrintSalaryScript({ ...baseInput, taxByIdCard: {} })
  const countScript = buildSalaryPageSummaryScript(baseInput)

  it('★打印与页数统计的版式段逐字一致，否则报出去的附件页数会和实际打印对不上', () => {
    expect(pageSetupBlock(countScript)).toBe(pageSetupBlock(printScript))
  })

  it('★不传纸张名时不查自定义纸型，用 A4', () => {
    for (const script of [printScript, countScript]) {
      expect(script).toContain("$PaperName = ''")
      expect(script).toContain('$PaperId = 9')
      expect(script).toContain('$PaperHeightMm = 297.0')
    }
  })

  // 脚本里保留了一句「别再把凭证套打的发票纸默认到工资表上」的注释——那是给下一个人的
  // 警告，应当留着。所以这里剥掉注释行再断言，卡的是**可执行代码**里不许出现发票纸。
  it('★可执行代码里不许再出现「发票」纸型', () => {
    const stripComments = (script: string): string =>
      script
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n')
    for (const script of [printScript, countScript]) {
      expect(stripComments(script)).not.toContain('发票')
      expect(stripComments(script)).not.toContain('InvoicePaperName')
    }
  })

  it('显式传纸张名时才按名字查打印机的自定义纸型', () => {
    const script = buildSalaryPageSummaryScript({ ...baseInput, paperName: '工资专用纸' })
    expect(script).toContain("$PaperName = '工资专用纸'")
    expect(script).toContain('$p.PaperName -match $PaperName')
  })

  it('两个脚本都保留 130mm 内容高度与逐页重复表头', () => {
    for (const script of [printScript, countScript]) {
      expect(script).toContain('$SalaryPageContentMm = 130.0')
      expect(script).toContain("$pageSetup.PrintTitleRows = '$1:$4'")
      // 下边距按实际纸高反算，且算出不为正就不设（矮纸上会算出负值）
      expect(script).toContain('$bottomMm = $PaperHeightMm - $topMm - $SalaryPageContentMm')
      expect(script).toContain('if ($bottomMm -gt 0)')
    }
  })

  it('打印脚本切打印机、统计脚本也切——统计用错打印机页数就是错的', () => {
    for (const script of [printScript, countScript]) {
      expect(script).toContain('Select-ExcelDefaultPrinter $PrinterName')
      expect(script).toContain('Restore-ExcelDefaultPrinter $DefaultPrinterToRestore')
    }
  })

  it('路径与打印机名做了 PowerShell 转义，单引号不会截断脚本', () => {
    const script = buildSalaryPageSummaryScript({
      ...baseInput,
      salaryWorkbookPath: "D:/o'brien/工资表.xlsx"
    })
    expect(script).toContain("$Path = 'D:/o''brien/工资表.xlsx'")
  })
})
