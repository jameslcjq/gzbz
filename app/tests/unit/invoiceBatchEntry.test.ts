import { describe, expect, it, vi } from 'vitest'
import { changeInvoiceEntrySubject, invoiceEntryPayload, saveInvoiceEntries, validateInvoiceEntries, type InvoiceEntryRow } from '../../src/shared/invoiceBatchEntry'

const row = (patch: Partial<InvoiceEntryRow> = {}): InvoiceEntryRow => ({
  pay_amount: 12.35, reimbursement_subject: '', summary: '采购纸张', invoice_no: '', invoice_date: '', notes: '', ...patch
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
    const second = row({ summary: '第二张独立摘要' })
    changeInvoiceEntrySubject(first, '办公费', subjects)
    first.summary = '采购打印纸'
    changeInvoiceEntrySubject(first, '维修费', subjects)
    expect(first.summary).toBe('采购打印纸')
    expect(second.reimbursement_subject).toBe('')
    expect(second.summary).toBe('第二张独立摘要')
  })
  it('只要求金额和非空摘要，允许其他信息均为空以及零金额、负数金额', () => {
    expect(validateInvoiceEntries([row(), row({ pay_amount: 0 }), row({ pay_amount: -20 })])).toEqual(['', '', ''])
    expect(validateInvoiceEntries([row({ pay_amount: undefined }), row({ pay_amount: NaN }), row({ summary: '  ' })]))
      .toEqual(['请填写金额', '请填写金额', '请填写摘要'])
  })
  it('票号可空，填写后检查同批重复', () => {
    expect(validateInvoiceEntries([row({ invoice_no: '123' }), row({ invoice_no: ' 123 ' })]))
      .toEqual(['', '发票号码与第 1 行重复'])
  })
  it('生成独立发票，只传业务字段，空代码遵守现有票号唯一索引', () => {
    const data = invoiceEntryPayload({ payee_name: ' 某单位 ', payee_bank: '', payee_account: '' }, row({ savedId: 9, error: '失败' }))
    expect(data).toMatchObject({ payee_name: '某单位', seller_name: '某单位', pay_amount: 12.35, summary: '采购纸张', invoice_code: '', invoice_no: '', status: '待报销' })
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
