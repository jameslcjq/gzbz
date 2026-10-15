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
      ['序号', '收款人姓名*', '记账科目*', '支付金额*', '开票日期*', '摘要*', '账号(查找不到的请到银行账号表添加 )', '发票内容备注'],
      [1, '张三', '办公费', 123.45, '20260915', '购买办公用品', '6222000011112222', '纸笔'],
      [2, '', '', '', '', '', '', ''],
      [3, '李四', '办公费', '', '20260915', '缺金额', '', ''],
      [4, '王五', '办公费', 88, '', '缺开票日期', '', ''],
    ])

    const detected = detectInvoiceWorkbookSheet(workbook)
    expect(detected?.sheetName).toBe('发票登记')

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.matched).toBe(true)
    expect(result.rows).toHaveLength(1)
    expect(result.skippedCount, '缺金额 1 行 + 缺开票日期 1 行').toBe(2)
    expect(result.missingDateCount, '缺日期的要单独报，别混进"格式不对"里说不清').toBe(1)
    expect(result.dateIssues[0].rowNumber).toBe(5)
    expect(result.rows[0].data).toMatchObject({
      payee_name: '张三',
      reimbursement_subject: '办公费',
      pay_amount: 123.45,
      invoice_date: '2026-09-15',
      summary: '购买办公用品',
      payee_account: '6222000011112222',
      remark: '纸笔',
    })
  })

  // 开票日期是第 4 层软查重的鉴别力来源（收款人 + 开票日期 + 金额，见 invoiceDedup.ts）。
  // 批量导入是最容易一次性灌进几十张无保护发票的入口，所以缺这一列整表拒收，
  // 而不是放行后留一堆查不了重的票。
  it('缺「开票日期」列 → 整表拒收，并说清楚该怎么改', () => {
    const workbook = workbookWithSheet('发票登记', [
      ['序号', '收款人姓名*', '记账科目*', '支付金额*', '摘要*'],
      [1, '张三', '办公费', 123.45, '购买办公用品'],
    ])

    // 仍然要能被**识别**成发票登记表——否则文件会被路由去别的模块，
    // 用户看到的是"未找到工作表"这种完全不相干的报错。
    expect(isInvoiceWorkbook(workbook), '识别照旧，只是不给导').toBe(true)

    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.matched).toBe(false)
    expect(result.reason).toContain('开票日期')
    expect(result.rows).toHaveLength(0)
  })

  it('开票日期认 Excel 日期单元格，不止 8 位数字', () => {
    const workbook = workbookWithSheet('发票登记', [
      ['收款人姓名', '记账科目', '支付金额', '开票日期'],
      ['张三', '办公费', 100, new Date(2026, 8, 15)],
      ['李四', '办公费', 200, '2026/9/16'],
    ])
    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.rows.map((row) => row.data.invoice_date)).toEqual(['2026-09-15', '2026-09-16'])
  })

  it('零金额、负金额和括号负数均不进入导入计划', () => {
    const workbook = workbookWithSheet('发票登记', [
      ['收款人姓名', '记账科目', '支付金额', '开票日期'],
      ['正数', '办公费', 100, '20260915'],
      ['零', '办公费', 0, '20260915'],
      ['负数', '办公费', -100, '20260915'],
      ['括号负数', '办公费', '(100)', '20260915'],
    ])
    const result = extractInvoiceWorkbookRows(workbook)
    expect(result.rows.map((row) => row.data.payee_name)).toEqual(['正数'])
    expect(result.skippedCount).toBe(3)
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
        ['序号', '收款人姓名*', '记账科目*', '支付金额*', '开票日期*', '摘要*', '账号(查找不到的请到银行账号表添加 )', '发票内容备注'],
        [1, '丁连生', '电费', 8466.05, '20260901', '支付电费', '6230667431005529910', ''],
        [2, '丁连生', '电费', 6926.19, '20260902', '支付电费', '6230667431005529910', ''],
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
      ['收款人姓名', '支付金额', '记账科目', '开票日期'],
      ['王五', '1,000.50', '差旅费', '20260915'],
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
