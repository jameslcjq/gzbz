import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  detectInvoiceWorkbookSheet,
  extractInvoiceWorkbookRows,
  isInvoiceWorkbook,
  normalizeInvoiceWorkbookHeader,
  shouldRouteToInvoiceWorkbook,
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

  it('treats reimbursement templates as invoice workbooks and only imports 发票登记', () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['项目', '报账单位', '报销金额', '未报销金额', '实际付款金额', '支付令'],
        ['报账', '沭阳县扎下初级中学', 16214.24, '#NAME?', 16214.24, 16214.24],
      ]),
      '报销凭证'
    )
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['序号', '收款人姓名*', '记账科目*', '支付金额*', '摘要*', '账号(查找不到的请到银行账号表添加 )', '发票内容备注'],
        [1, '丁连生', '电费', 8466.05, '支付电费', '6230667431005529910', ''],
        [2, '丁连生', '电费', 6926.19, '支付电费', '6230667431005529910', ''],
      ]),
      '发票登记'
    )

    expect(isInvoiceWorkbook(workbook)).toBe(true)

    const detected = detectInvoiceWorkbookSheet(workbook)
    expect(detected?.sheetName).toBe('发票登记')

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.rows.map((row) => row.data.pay_amount)).toEqual([8466.05, 6926.19])
  })

  it('does not fall through to other sheets when 发票登记 exists but is malformed', () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['收款人姓名', '支付金额']]), '发票登记')
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['收款人姓名', '支付金额', '记账科目'],
        ['王五', 100, '办公费'],
      ]),
      '其它表'
    )

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.matched).toBe(false)
    expect(result.reason).toContain('找到“发票登记”表')
    expect(isInvoiceWorkbook(workbook)).toBe(false)
    expect(shouldRouteToInvoiceWorkbook(workbook)).toBe(true)
  })

  it('does not route a workbook only because an unrelated sheet is named 发票登记', () => {
    const workbook = workbookWithSheet('发票登记', [
      ['单位编码', '单位名称', '工资类别名称'],
      ['019100', '沭阳县扎下初级中学', '事业单位在职人员'],
    ])

    expect(isInvoiceWorkbook(workbook)).toBe(false)
    expect(shouldRouteToInvoiceWorkbook(workbook)).toBe(false)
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
