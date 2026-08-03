import { describe, expect, it } from 'vitest'
import { buildAutoVoucherEntryScript as buildSharedAutoVoucherEntryScript } from '../../src/renderer/src/integration/autoVoucherEntryScript'
import { buildAutoVoucherGenerateScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/autoVoucherGenerateScript'
import { buildAutoVoucherEntryScript as buildReimbursementAutoVoucherEntryScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/autoVoucherEntryScript'
import { buildVoucherMergeScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/voucherMergeScript'

describe('automation script reuse', () => {
  it('报账自动录入脚本复用公共入口，避免复制分叉', () => {
    const options = {
      autoStart: true,
      autoStartTargetOnly: true,
      showPageButton: false,
      requireRows: true,
      maxWaitTime: 12000
    }

    expect(buildReimbursementAutoVoucherEntryScript(options)).toBe(
      buildSharedAutoVoucherEntryScript(options)
    )
  })

  it('自动生成凭证先排除支付退款及匹配的直接支付原单，再生成分组', () => {
    const script = buildAutoVoucherGenerateScript()
    const filterIndex = script.indexOf('filterRefundPaymentRows(gridInfo.rows)')
    const groupingIndex = script.indexOf('buildGroups(filteredRows.included)')

    expect(script).toContain('支付退款')
    expect(filterIndex).toBeGreaterThan(0)
    expect(groupingIndex).toBeGreaterThan(filterIndex)
  })

  it('凭证合并重复注入先命中版本短路，再解析 PDFLib 运行时', () => {
    const script = buildVoucherMergeScript({ autoStart: false })
    const versionGuardIndex = script.indexOf(
      'window.__salaryVoucherMerge && window.__salaryVoucherMerge.version === SCRIPT_VERSION'
    )
    const pdfLibIndex = script.indexOf('!function(t,e){"object"==typeof exports')

    expect(() => new Function(script)).not.toThrow()
    expect(versionGuardIndex).toBeGreaterThan(0)
    expect(pdfLibIndex).toBeGreaterThan(versionGuardIndex)
  })
})
