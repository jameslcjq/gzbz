import { describe, expect, it, vi } from 'vitest'

// 金额闸回归（审查 F1）：自动入库必须有正金额，缺金额一律转人工，绝不自动入库。
// classifyInvoice 依赖收款人账号库(getDb)与阈值设置(getSetting)，这里 mock 掉：
//   收款人名为 '匹配单位' → 命中账号库(exact)；其余 → 未匹配(none)。
vi.mock('../../src/main/reimbursement/db/client', () => ({
  getDb: () => ({
    prepare: () => ({
      get: (name: string) =>
        name === '匹配单位'
          ? { id: 1, payee_name: '匹配单位', payee_bank: '工行', payee_account: '6222' }
          : undefined,
      all: () => []
    })
  })
}))
vi.mock('../../src/main/reimbursement/services/settingsService', () => ({
  getSetting: () => ''
}))

import { classifyInvoice } from '../../src/main/reimbursement/services/invoiceClassifier'

// 自动入库白名单（与 invoiceProcessingCore.AUTO_SAVE_IMPORT_STATUSES 保持一致）
const AUTO_SAVE = ['AUTO_LOCAL_VERIFIED', 'PENDING_PAYEE']

describe('发票分类金额闸（F1）', () => {
  it('收款人匹配 + 有金额 → 自动入库 AUTO_LOCAL_VERIFIED', () => {
    const r = classifyInvoice({
      qrSuccess: true, qrAmount: 100, payeeName: '匹配单位', invoiceNo: 'X1', totalAmount: 100, isDuplicate: false
    })
    expect(r.importStatus).toBe('AUTO_LOCAL_VERIFIED')
    expect(AUTO_SAVE).toContain(r.importStatus)
  })

  it('收款人匹配 + 缺金额 → 不自动入库（PENDING_AMOUNT，待补金额）', () => {
    const r = classifyInvoice({
      qrSuccess: false, payeeName: '匹配单位', invoiceNo: 'X2', totalAmount: 0, isDuplicate: false
    })
    expect(r.importStatus).toBe('PENDING_AMOUNT')
    expect(AUTO_SAVE).not.toContain(r.importStatus)
  })

  it('收款人未匹配 + 有金额 → PENDING_PAYEE（待确认收款人，可入库）', () => {
    const r = classifyInvoice({
      qrSuccess: true, qrAmount: 200, payeeName: '陌生单位', invoiceNo: 'X3', totalAmount: 200, isDuplicate: false
    })
    expect(r.importStatus).toBe('PENDING_PAYEE')
  })

  it('收款人未匹配 + 缺金额 → 不自动入库（MANUAL_REVIEW）—— F1 核心修复', () => {
    const r = classifyInvoice({
      qrSuccess: false, payeeName: '陌生单位', invoiceNo: 'X4', totalAmount: 0, isDuplicate: false
    })
    expect(r.importStatus).toBe('MANUAL_REVIEW')
    expect(AUTO_SAVE).not.toContain(r.importStatus)
  })

  it('金额只来自结构化(totalAmount)、无QR → 仍可入库但标注待复核', () => {
    const r = classifyInvoice({
      qrSuccess: false, payeeName: '匹配单位', invoiceNo: 'X5', totalAmount: 500, isDuplicate: false
    })
    expect(r.importStatus).toBe('AUTO_LOCAL_VERIFIED')
    expect(r.notes.join('')).toContain('复核')
  })
})
