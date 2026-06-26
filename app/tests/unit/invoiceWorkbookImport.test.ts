import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  detectInvoiceWorkbookSheet,
  extractInvoiceWorkbookRows,
  normalizeInvoiceWorkbookHeader,
} from '../../src/main/reimbursement/services/invoiceWorkbookImport'

function workbookWithSheet(sheetName: string, rows: unknown[][]): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName)
  return workbook
}

describe('invoice workbook import detection', () => {
  it('normalizes required headers with stars and notes', () => {
    expect(normalizeInvoiceWorkbookHeader('收款人姓名*')).toBe('收款人姓名')
    expect(normalizeInvoiceWorkbookHeader('账号(查找不到的请到银行账号表添加 )')).toBe('账号')
  })

  it('prefers the 发票登记 sheet and extracts valid rows', () => {
    const workbook = workbookWithSheet('发票登记', [
      ['序号', '收款人姓名*', '记账科目*', '支付金额*', '摘要*', '账号(查找不到的请到银行账号表添加 )', '发票内容备注'],
      [1, '张三', '办公费', 123.45, '购买办公用品', '6222000011112222', '纸笔'],
      [2, '', '', '', '', '', ''],
      [3, '李四', '办公费', '', '缺金额', '', ''],
    ])

    const detected = detectInvoiceWorkbookSheet(workbook)
    expect(detected?.sheetName).toBe('发票登记')

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.matched).toBe(true)
    expect(result.rows).toHaveLength(1)
    expect(result.skippedCount).toBe(1)
    expect(result.rows[0].data).toMatchObject({
      payee_name: '张三',
      reimbursement_subject: '办公费',
      pay_amount: 123.45,
      summary: '购买办公用品',
      payee_account: '6222000011112222',
      remark: '纸笔',
    })
  })

  it('detects a non-named sheet when the three required columns exist', () => {
    const workbook = workbookWithSheet('Sheet1', [
      ['收款人姓名', '支付金额', '记账科目'],
      ['王五', '1,000.50', '差旅费'],
    ])

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.matched).toBe(true)
    expect(result.sheetName).toBe('Sheet1')
    expect(result.rows[0].data.pay_amount).toBe(1000.5)
  })

  it('does not match sheets missing the bookkeeping subject header', () => {
    const workbook = workbookWithSheet('发票登记', [
      ['收款人姓名', '支付金额', '摘要'],
      ['王五', 100, '缺记账科目'],
    ])

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.matched).toBe(false)
  })
})
