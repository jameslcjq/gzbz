import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyInvoiceNotes,
  invoiceIdsNeedingNotes,
  isInvoiceSourcedRow,
  stripInvoiceNotes
} from '../../src/main/reimbursement/services/batchReportNotes'

/**
 * 批次报表「备注」列的回归。
 *
 * 背景：登记时填的备注写的是 invoice.notes，而已报发票页那一列绑的是 remark
 * （OCR 出的发票内容），于是报账之后登记的备注哪都看不到。备注也从没进过分期快照
 * 和 report_json 缓存，所以老批次只能按发票 ID 读时回补。实测当时库里 151 张已报销
 * 发票中有 18 张带备注，内容是合并开票的金额拆分和「走专项」这类查账要用的东西。
 */

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

describe('批次报表按发票 ID 回补备注', () => {
  it('发票行没有 sourceType，差旅行有——只有发票行参与回读', () => {
    expect(isInvoiceSourcedRow({ id: 83 })).toBe(true)
    expect(isInvoiceSourcedRow({ id: 83, sourceType: 'invoice' })).toBe(true)
    expect(isInvoiceSourcedRow({ id: 2, sourceType: 'travel' })).toBe(false)
  })

  it('只收集发票行的有效 ID，去重', () => {
    const ids = invoiceIdsNeedingNotes([
      { id: 83 },
      { id: 83 },
      { id: 2, sourceType: 'travel' },
      { id: 0 },
      { id: undefined },
      { id: 'x' }
    ])
    expect(ids).toEqual([83])
  })

  it('老批次的缓存明细能补上备注，多行原样保留', () => {
    const rows: any[] = [
      { id: 83, payeeName: '沭阳县沭城华海电气经营部', amount: 1300 },
      { id: 79, payeeName: '北京京东朝弘贸易有限公司', amount: 4541.6 }
    ]
    applyInvoiceNotes(rows, new Map([
      [83, '一共两张  暂付1300'],
      [79, '3512\n399.2\n528\n102.4']
    ]))
    expect(rows[0].notes).toBe('一共两张  暂付1300')
    expect(rows[1].notes).toBe('3512\n399.2\n528\n102.4')
  })

  it('差旅行的 id 是 travel-web 的登记 ID，绝不能拿去当发票 ID 命中别人的备注', () => {
    // 实例里真实存在过这种撞车条件：travel 的 source_id=2，而 invoice 里也有 id=2。
    const rows: any[] = [{ id: 2, sourceType: 'travel', payeeName: '差旅报销' }]
    applyInvoiceNotes(rows, new Map([[2, '这是发票 2 的备注，不属于这条差旅']]))
    expect(rows[0].notes).toBe('')
  })

  it('查不到备注的行显式置空，覆盖缓存里可能残留的旧值', () => {
    const rows: any[] = [{ id: 7, notes: '缓存里的过期备注' }]
    applyInvoiceNotes(rows, new Map())
    expect(rows[0].notes).toBe('')
  })

  it('落库的 report_json 不带 notes，其余字段原样保留', () => {
    const data = {
      batchNo: '20260910001',
      totalAmount: 1300,
      detailRows: [{ id: 83, payeeName: '华海电气', amount: 1300, notes: '一共两张  暂付1300' }],
      importRows: [{ '*金额': 1300 }]
    }
    const stripped = stripInvoiceNotes(data) as any
    expect(stripped.detailRows[0]).not.toHaveProperty('notes')
    expect(stripped.detailRows[0].payeeName).toBe('华海电气')
    expect(stripped.importRows).toEqual(data.importRows)
    // 原对象不动：调用方拿着的还是补过备注的那份，照常显示。
    expect(data.detailRows[0].notes).toBe('一共两张  暂付1300')
  })
})

describe('备注列的接线', () => {
  it('报表读取路径补备注，落库路径剥备注', () => {
    const ipc = source('src/main/reimbursement/ipc/reimbursement.ts')
    expect(ipc).toContain('attachInvoiceNotes(getDb(), data?.detailRows)')
    expect(ipc).toContain('JSON.stringify(stripInvoiceNotes(files.reportData))')
    // 非发票来源的标记要一路带到明细行，否则回补时认不出差旅行。
    expect(ipc).toContain('...(row.sourceType ? { sourceType: row.sourceType } : {})')
    expect(ipc).toContain('sourceType: detail.sourceType')
  })

  it('已报发票页把 remark 正名为「发票内容」，「备注」留给 notes', () => {
    const view = source('src/renderer/src/reimbursement/modules/reimbursement/views/ArchivedInvoiceList.vue')
    expect(view).toContain('prop="remark" label="发票内容"')
    expect(view).toContain('prop="notes" label="备注"')
    expect(view).not.toContain('prop="remark" label="备注"')
  })

  it('批次报表明细表有备注列，且打印时不上纸', () => {
    const view = source('src/renderer/src/reimbursement/modules/reimbursement/views/ArchivedInvoiceList.vue')
    expect(view).toContain('<td class="note-col">{{ row.notes }}</td>')
    expect(view).toMatch(/@media print \{\s*\.detail-print-table \.note-col \{\s*display: none;/)
  })

  it('导入表的列头不受影响——那是财政局的固定格式', () => {
    const pkg = source('src/main/reimbursement/services/reimbursementPackage.ts')
    expect(pkg).not.toContain("'备注'")
  })
})
