import { describe, expect, it, vi } from 'vitest'
import { changeInvoiceEntrySubject, invoiceEntryPayload, saveInvoiceEntries, validateInvoiceEntries, type InvoiceEntryRow } from '../../src/shared/invoiceBatchEntry'

// 基准行必须是合法的：开票日期、记账科目、支付金额自 2026-09-22 起都必填
// （收款人是整批共用字段，在录入组件里校验，不在这里）。
const row = (patch: Partial<InvoiceEntryRow> = {}): InvoiceEntryRow => ({
  pay_amount: 12.35, reimbursement_subject: '办公费', summary: '采购纸张', invoice_no: '',
  invoice_date: '20260915', notes: '', ...patch
})

describe('发票批量录入', () => {
  const subjects = [
    { id: 1, name: '办公费', default_summary: '采购办公用品', dept_eco_class: '30201' },
    { id: 2, name: '维修费', dept_eco_class: '30213' }
  ]
  it('每行独立选择科目并生成摘要，保存各自的科目和经济分类', () => {
    const first = row({ summary: '' })
    const second = row({ summary: '' })
    changeInvoiceEntrySubject(first, '办公费', subjects)
    changeInvoiceEntrySubject(second, '维修费', subjects)
    const common = { payee_name: '供应单位', payee_bank: '', payee_account: '' }
    expect(invoiceEntryPayload(common, first)).toMatchObject({ reimbursement_subject: '办公费', summary: '采购办公用品', dept_eco_class: '30201' })
    expect(invoiceEntryPayload(common, second)).toMatchObject({ reimbursement_subject: '维修费', summary: '支付维修费', dept_eco_class: '30213' })
    changeInvoiceEntrySubject(first, '维修费', subjects)
    expect(first.summary).toBe('支付维修费')
    changeInvoiceEntrySubject(first, '', subjects)
    expect(first.summary).toBe('')
    expect(first.dept_eco_class).toBe('')
  })
  it('切换科目保留人工修改的摘要，不改变其他行', () => {
    const first = row({ summary: '' })
    // second 显式留空科目：这样「第一行怎么改都不动它」这层意思不依赖基准行的默认值。
    const second = row({ summary: '第二张独立摘要', reimbursement_subject: '' })
    changeInvoiceEntrySubject(first, '办公费', subjects)
    first.summary = '采购打印纸'
    changeInvoiceEntrySubject(first, '维修费', subjects)
    expect(first.summary).toBe('采购打印纸')
    expect(second.reimbursement_subject).toBe('')
    expect(second.summary).toBe('第二张独立摘要')
  })
  it('要求金额、非空摘要和开票日期', () => {
    expect(validateInvoiceEntries([row(), row({ pay_amount: 8 }), row({ pay_amount: 12 })])).toEqual(['', '', ''])
    expect(validateInvoiceEntries([row({ pay_amount: undefined }), row({ pay_amount: NaN }), row({ summary: '  ' })]))
      .toEqual(['请填写金额', '请填写金额', '请填写摘要'])
  })

  it('零和负数都拦下：冲销在账务系统做，不在发票登记里录负数', () => {
    // 2026-09-22 确认的业务口径。以前这里放行零与负数，理由是「负数＝红字发票」，
    // 但红冲不走这个系统，留着只会让错录的负数混进报账批次。
    const errors = validateInvoiceEntries([row({ pay_amount: 0 }), row({ pay_amount: -20 })])
    expect(errors[0]).toContain('金额必须大于零')
    expect(errors[1]).toContain('金额必须大于零')
    expect(errors[0]).toContain('账务系统')
  })

  it('记账科目必填', () => {
    expect(validateInvoiceEntries([row({ reimbursement_subject: '' })])).toEqual(['请选择记账科目'])
    expect(validateInvoiceEntries([row({ reimbursement_subject: '  ' })])).toEqual(['请选择记账科目'])
  })

  it('开票日期必填，8 位数字即可；认不出来要说清楚', () => {
    expect(validateInvoiceEntries([row({ invoice_date: '' })])[0]).toContain('请填写开票日期')
    expect(validateInvoiceEntries([row({ invoice_date: '2026-09-15' })])).toEqual([''])
    expect(validateInvoiceEntries([row({ invoice_date: '20260230' })])[0]).toContain('不是一个真实存在的日期')
  })

  it('没有「日期不清」这条逃生口了：留空一律拦下', () => {
    // 2026-09-22 取消。留空的票不参与第 4 层软查重，而它恰恰最该被查重保护。
    expect(validateInvoiceEntries([row({ invoice_date: '' })])[0]).toContain('请填写开票日期')
    const data = invoiceEntryPayload(
      { payee_name: '某单位', payee_bank: '', payee_account: '' },
      row({ invoice_date: '20260915' })
    )
    expect(data.invoice_date).toBe('2026-09-15')
  })

  it('**批内行间查重**：同日期 + 同金额直接拦下，且不看记账科目', () => {
    // 真实库里那两组重复（幸福路小殷便利店 2400、快购达 900）都是同一天同一批次录进去的。
    // 科目不参与判断：同一张票计办公费还是维修费都成立，看科目会让这种重复漏过去。
    expect(validateInvoiceEntries([
      row({ pay_amount: 2400, reimbursement_subject: '办公费' }),
      row({ pay_amount: 2400, reimbursement_subject: '维修费' })
    ])).toEqual(['', '与第 1 行的开票日期和金额都相同，疑似同一张票录了两遍'])
    // 日期不同就不是重复
    expect(validateInvoiceEntries([
      row({ pay_amount: 2400 }),
      row({ pay_amount: 2400, invoice_date: '20260916' })
    ])).toEqual(['', ''])
    // 日期留空的行先被必填拦下，根本走不到批内比对
    expect(validateInvoiceEntries([
      row({ pay_amount: 2400, invoice_date: '' }),
      row({ pay_amount: 2400, invoice_date: '' })
    ]).every((error) => error.includes('请填写开票日期'))).toBe(true)
  })
  it('票号可空，填写后检查同批重复', () => {
    expect(validateInvoiceEntries([row({ invoice_no: '123' }), row({ invoice_no: ' 123 ' })]))
      .toEqual(['', '发票号码与第 1 行重复'])
  })
  it('生成独立发票，只传业务字段，空代码遵守现有票号唯一索引', () => {
    const data = invoiceEntryPayload({ payee_name: ' 某单位 ', payee_bank: '', payee_account: '' }, row({ savedId: 9, error: '失败' }))
    expect(data).toMatchObject({ payee_name: '某单位', seller_name: '某单位', pay_amount: 12.35, summary: '采购纸张', invoice_code: '', invoice_no: '', status: '待报销', invoice_date: '2026-09-15' })
    expect(data).not.toHaveProperty('savedId')
    expect(data).not.toHaveProperty('sync_uid')
    expect(data).not.toHaveProperty('error')
  })
  it('部分失败后保留内容，重试仅提交失败行', async () => {
    const rows = [row(), row({ summary: '采购墨盒' }), row({ summary: '维修' })]
    const insert = vi.fn().mockResolvedValueOnce({ success: true, data: 11 })
      .mockResolvedValueOnce({ success: false, error: '发票号码已存在' })
      .mockRejectedValueOnce(new Error('保存失败'))
    expect(await saveInvoiceEntries(rows, insert)).toBe(1)
    expect(rows[0].savedId).toBe(11)
    expect(rows[1].summary).toBe('采购墨盒')
    expect(rows[2].error).toBe('保存失败')
    const retry = vi.fn().mockResolvedValueOnce({ success: true, data: 12 }).mockResolvedValueOnce({ success: true, data: 13 })
    expect(await saveInvoiceEntries(rows, retry)).toBe(2)
    expect(retry).toHaveBeenCalledTimes(2)
    expect(rows.map(r => r.savedId)).toEqual([11, 12, 13])
    expect(rows.map(r => r.error)).toEqual(['', '', ''])
  })
})
