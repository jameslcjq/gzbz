import { describe, expect, it } from 'vitest'
import { buildVoucherCheckScript } from '../../src/renderer/src/reimbursement/modules/integration/scripts/voucherCheckScript'

describe('voucher check fixed asset ledger verification', () => {
  const script = buildVoucherCheckScript()

  it('账务检查含年累计固定资产入账核验', () => {
    expect(script).toContain('固定资产入账核验')
    expect(script).toContain('checkFixedAssetLedger')
    expect(script).toContain('fixedAssetSummary')
    expect(script).toContain('SCRIPT_VERSION = \'20260716-fixed-asset-ledger-verify-v14\'')
  })

  it('模糊支付匹配跟踪已退役，退票提醒保留', () => {
    expect(script).not.toContain('办公设备购置固定资产跟踪')
    expect(script).not.toContain('办公设备购置支付跟踪')
    expect(script).not.toContain('noticeMatchesAsset')
    expect(script).not.toContain('paymentNoticesForAsset')
    expect(script).toContain('付款失败/退票处理')
  })

  it('核验只查缺口：凭证借方累计不小于资产发票累计即通过', () => {
    const gapIndex = script.indexOf('const gap = assetTotal - voucherTotal')
    const passIndex = script.indexOf('if (gap <= 0.01)')
    expect(gapIndex).toBeGreaterThan(0)
    expect(passIndex).toBeGreaterThan(gapIndex)
  })
})
