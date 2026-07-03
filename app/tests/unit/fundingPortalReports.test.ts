import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import * as XLSX from 'xlsx'
import { writePortalReportWorkbook } from '../../src/main/services/funding-annual-report/fundingPortalReports'
import {
  classifyFundingFiles,
  isOwnFundingUnit
} from '../../src/main/services/funding-annual-report/fundingReportSources'

describe('funding portal report workbook writer', () => {
  it('uses Node fs to save generated xlsx files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'funding-portal-report-'))
    try {
      const target = join(dir, '沭阳县扎下初级中学资产负债表.xlsx')

      writePortalReportWorkbook(
        {
          moduleName: '资产负债表',
          sheetName: '第1页',
          aoa: [
            ['资产负债表'],
            ['编制单位：沭阳县扎下初级中学'],
            ['资产', 123]
          ]
        },
        target
      )

      expect(existsSync(target)).toBe(true)
      const wb = XLSX.read(readFileSync(target), { type: 'buffer' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      expect(ws.A1.v).toBe('资产负债表')
      expect(ws.B3.v).toBe(123)

      const classified = classifyFundingFiles([target])
      expect(classified.present).toContain('资产负债表')
      expect(classified.fileNames.资产负债表).toBe('沭阳县扎下初级中学资产负债表.xlsx')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('recognizes education funding annual base workbook sheets as previous report', () => {
    const dir = mkdtempSync(join(tmpdir(), 'funding-previous-report-'))
    try {
      const target = join(dir, '基表信息.xlsx')
      const wb = XLSX.utils.book_new()
      for (const name of ['人员情况表', '收入表', '支出表', '费用表', '资产价值量情况表', '资产实物量情况表']) {
        const ws = XLSX.utils.aoa_to_sheet([
          [],
          [],
          [],
          [null, '沭阳县扎下初级中学']
        ])
        XLSX.utils.book_append_sheet(wb, ws, name)
      }
      XLSX.writeFile(wb, target)

      const classified = classifyFundingFiles([target])
      expect(classified.present).toContain('上年经费年报')
      expect(classified.fileNames.上年经费年报).toBe('基表信息.xlsx')
      expect(classified.unitName).toBe('沭阳县扎下初级中学')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('funding own-unit check', () => {
  it('全称一致或缺县名前缀都算本单位', () => {
    expect(isOwnFundingUnit('沭阳县扎下初级中学', '沭阳县扎下初级中学')).toBe(true)
    expect(isOwnFundingUnit('沭阳县扎下初级中学', '扎下初级中学')).toBe(true)
    expect(isOwnFundingUnit('沭阳县扎下初级中学', ' 沭阳县扎下初级中学 ')).toBe(true)
  })

  it('其他学校的数据一律不算本单位', () => {
    expect(isOwnFundingUnit('沭阳县扎下初级中学', '沭阳县桑墟初级中学')).toBe(false)
    expect(isOwnFundingUnit('沭阳县扎下中心小学', '沭阳县扎下初级中学')).toBe(false)
  })

  it('系统单位未配置或数据单位缺失时放行（无法判定）', () => {
    expect(isOwnFundingUnit('', '沭阳县桑墟初级中学')).toBe(true)
    expect(isOwnFundingUnit('沭阳县扎下初级中学', '')).toBe(true)
    expect(isOwnFundingUnit('沭阳县扎下初级中学', null)).toBe(true)
  })
})
