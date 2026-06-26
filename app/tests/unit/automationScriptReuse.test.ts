import { describe, expect, it } from 'vitest'
import { buildAutoVoucherEntryScript as buildSharedAutoVoucherEntryScript } from '../../src/renderer/src/integration/autoVoucherEntryScript'
import { buildAutoVoucherGenerateScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/autoVoucherGenerateScript'
import { buildAutoVoucherEntryScript as buildReimbursementAutoVoucherEntryScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/autoVoucherEntryScript'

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
})
