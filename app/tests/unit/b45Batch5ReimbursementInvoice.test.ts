import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined }))

vi.mock('electron', () => ({
  app: {
    getName: () => 'gongzibaozhang',
    getPath: () => os.tmpdir(),
    isPackaged: false,
  },
}))
vi.mock('../../src/main/reimbursement/db/client', () => ({
  getDb: () => state.db,
  runInTransaction: (fn: () => unknown) => fn(),
}))
vi.mock('../../src/main/security/externalFileGuard', () => ({
  assertExternalArchiveForRead: async () => {},
}))

import { normalizeBlanksForInsert } from '../../src/main/reimbursement/services/invoiceDedup'
import { extractFieldsFromText } from '../../src/main/reimbursement/services/invoiceParser/patterns'
import { parseOfdInvoice } from '../../src/main/reimbursement/services/invoiceParser/ofdParser'
import { extractInvoiceWorkbookRows } from '../../src/main/reimbursement/services/invoiceWorkbookImport'
import { lookupCachedInvoiceResult } from '../../src/main/reimbursement/services/invoiceProcessingCore'
import { normalizeVoucherCheckRuleLibrary } from '../../src/shared/voucherCheckRules'

const require = createRequire(import.meta.url)
const { parseInvoiceQrText } = require('../../reimbursement/miniprogram/miniprogram/utils/invoiceQr.js')

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('B45 Batch 5 — 发票识别、去重、报账工作簿、规则库与扫码解析回归', () => {
  it('R-GZ-20261128-12: normalizeBlanksForInsert 统一将数电票空/缺失 invoice_code 归一为空串以命中复合唯一索引', () => {
    const fromUndefined = normalizeBlanksForInsert({
      invoice_no: '26322000000012345678',
      invoice_code: undefined,
      qr_raw: '   ',
      file_hash: '',
    })
    const fromNull = normalizeBlanksForInsert({
      invoice_no: '26322000000012345678',
      invoice_code: null,
    })
    const fromBlank = normalizeBlanksForInsert({
      invoice_no: '26322000000012345678',
      invoice_code: '   ',
    })
    expect(fromUndefined.invoice_code).toBe('')
    expect(fromNull.invoice_code).toBe('')
    expect(fromBlank.invoice_code).toBe('')
    expect(fromUndefined.qr_raw).toBeNull()
    expect(fromUndefined.file_hash).toBeNull()
  })

  it('R-GZ-20261128-13: 数电发票千分位金额与含“〇”中文大写金额均完整解析不截断', () => {
    const sampleText = [
      '电子发票（普通发票）',
      '发票号码：',
      '开票日期：',
      '购买方信息 名称： 统一社会信用代码/纳税人识别号：',
      '销售方信息 名称： 统一社会信用代码/纳税人识别号：',
      '价税合计（大写） （小写）',
      '26322000000099887766',
      '2026年09月15日',
      '虚构测试第一小学 123213220000000000',
      '虚构设备供应有限公司 91321322MA0000000X',
      '¥10,973.45 ¥1,372.22',
      '壹万贰仟叁佰肆拾伍圆陆角柒分 ¥12,345.67',
    ].join('\n')

    const extracted = extractFieldsFromText(sampleText, 'pdf')
    expect(extracted.invoiceNo).toBe('26322000000099887766')
    expect(Number(extracted.totalAmount)).toBe(12345.67)

    const zeroUpperSample = [
      '电子发票（普通发票）',
      '发票号码：26322000000011223344',
      '开票日期：2026年09月16日',
      '价税合计（大写）壹仟〇伍圆整 （小写）¥1,005.00',
    ].join('\n')
    const extractedZero = extractFieldsFromText(zeroUpperSample, 'pdf')
    expect(Number(extractedZero.totalAmount)).toBe(1005)
  })

  it('R-GZ-20261128-15: OFD 结构化 XML 在 Buyer 节点先于 Seller 节点出现时按祖先路径精准区分购销双方', async () => {
    const dir = makeTempDir('b45-ofd-')
    const ofdPath = path.join(dir, 'sample.ofd')
    const zip = new JSZip()
    zip.file('OFD.xml', `<?xml version="1.0" encoding="UTF-8"?>
      <ofd:OFD xmlns:ofd="http://www.ofdspec.org/2016">
        <ofd:DocBody>
          <ofd:DocInfo>
            <ofd:CustomDatas>
              <ofd:CustomData Name="发票号码">26322000000055667788</ofd:CustomData>
              <ofd:CustomData Name="开票日期">2026-09-18</ofd:CustomData>
              <ofd:CustomData Name="合计税额">13.00</ofd:CustomData>
              <ofd:CustomData Name="价税合计">113.00</ofd:CustomData>
            </ofd:CustomDatas>
          </ofd:DocInfo>
        </ofd:DocBody>
      </ofd:OFD>`)
    zip.file('Doc_0/Attachs/original_invoice.xml', `<?xml version="1.0" encoding="UTF-8"?>
      <eInvoice>
        <Buyer>
          <Name>虚构买方实验学校</Name>
          <TaxID>123213220000000001</TaxID>
        </Buyer>
        <Seller>
          <Name>虚构卖方图文经营部</Name>
          <TaxID>91321322MA00000099</TaxID>
        </Seller>
      </eInvoice>`)
    const buffer = await zip.generateAsync({ type: 'nodebuffer' })
    fs.writeFileSync(ofdPath, buffer)

    const parsed = await parseOfdInvoice(ofdPath)
    expect(parsed.fields.invoiceNo).toBe('26322000000055667788')
    expect(parsed.fields.buyerName).toBe('虚构买方实验学校')
    expect(parsed.fields.sellerName).toBe('虚构卖方图文经营部')
    expect(Number(parsed.fields.totalAmount)).toBe(113)
  })

  it('R-GZ-20261128-38: 发票工作簿 16:00 后日期时间格不跨日偏移且保留小数角分，识别前置 file_hash 硬查重', async () => {
    const dir = makeTempDir('b45-wb-')
    const wbPath = path.join(dir, '发票登记表.xlsx')
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('发票登记')
    ws.addRow(['开票时间', '收款人姓名', '记账科目', '支付金额', '摘要'])
    const row = ws.addRow([new Date(Date.UTC(2026, 8, 15, 18, 45, 0)), '虚构文具店', '办公费', 128.56, '购办公用品'])
    row.getCell(1).numFmt = 'yyyy-mm-dd hh:mm:ss'
    row.getCell(4).numFmt = '#,##0'
    const row2 = ws.addRow(['2026-09-16 21:30:00', '虚构印刷厂', '印刷费', 88.4, '印试卷'])
    row2.getCell(4).numFmt = '0'
    await wb.xlsx.writeFile(wbPath)

    const xlsxBook = XLSX.readFile(wbPath, { cellDates: true })
    const extracted = extractInvoiceWorkbookRows(xlsxBook)
    expect(extracted.matched).toBe(true)
    expect(extracted.rows).toHaveLength(2)
    expect(extracted.rows[0].data.invoice_date).toBe('2026-09-15')
    expect(extracted.rows[0].data.pay_amount).toBe(128.56)
    expect(extracted.rows[1].data.invoice_date).toBe('2026-09-16')
    expect(extracted.rows[1].data.pay_amount).toBe(88.4)

    const pdfPath = path.join(dir, 'dup.pdf')
    const pdfBytes = Buffer.from('dummy-pdf-bytes')
    fs.writeFileSync(pdfPath, pdfBytes)
    const expectedHash = createHash('sha256').update(pdfBytes).digest('hex')
    const db = new DatabaseSync(':memory:')
    state.db = db
    try {
      db.exec(`
        CREATE TABLE invoice (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_no TEXT,
          invoice_code TEXT,
          qr_raw TEXT,
          file_hash TEXT,
          file_path TEXT,
          seller_name TEXT,
          total_amount REAL,
          status TEXT
        );
        CREATE TABLE pending_files (
          path TEXT PRIMARY KEY,
          name TEXT,
          ext TEXT,
          size INTEGER,
          parse_type TEXT,
          parse_reason TEXT,
          parse_detail TEXT,
          parsed_data TEXT,
          mismatch_fields TEXT,
          file_hash TEXT,
          updated_at TEXT
        );
      `)
      db.prepare(`
        INSERT INTO invoice (id, invoice_no, invoice_code, file_hash, seller_name, total_amount, status)
        VALUES (77, '26322000000077777777', '', ?, '虚构文具店', 100, '待报销')
      `).run(expectedHash)
      db.prepare(`
        INSERT INTO pending_files (path, name, ext, size, parse_type, parsed_data, file_hash)
        VALUES (?, 'dup.pdf', '.pdf', 15, 'structured', ?, ?)
      `).run(
        pdfPath,
        JSON.stringify({ invoice_no: '26322000000077777777', import_status: 'PLATFORM_VERIFIED' }),
        expectedHash
      )

      const dupRes = await lookupCachedInvoiceResult(pdfPath)
      expect(dupRes?.status).toBe('duplicate')
      expect(dupRes?.duplicateOf?.id).toBe(77)
      expect(dupRes?.duplicateOf?.layer).toBe('file_hash')
    } finally {
      state.db = undefined
      db.close()
    }
  })

  it('R-GZ-20261128-39: 凭证核对规则库显式保存空数组 rules: [] 时保留为空，不再复活 7 条默认规则', () => {
    const emptySaved = normalizeVoucherCheckRuleLibrary({
      schemaVersion: 3,
      libraryVersion: '2026.07',
      rules: [],
    })
    expect(emptySaved.rules).toEqual([])

    const missingRules = normalizeVoucherCheckRuleLibrary({})
    expect(missingRules.rules.length).toBeGreaterThanOrEqual(7)
  })

  it('R-GZ-20261128-40: 小程序二维码解析拦截普通带参网址，不生成无票号全电空壳', () => {
    expect(parseInvoiceQrText('https://example.com?x=1&from=qrcode')).toEqual({})
    expect(parseInvoiceQrText('https://shop.example.com/item?code=ABC&number=12')).toEqual({})

    const validDigital = parseInvoiceQrText(
      'https://dppt.jiangsu.chinatax.gov.cn:8443/v?fphm=26322000000012345678&kprq=20260915&jshj=256.80'
    )
    expect(validDigital.invoice_type).toBe('全电发票')
    expect(validDigital.invoice_no).toBe('26322000000012345678')
    expect(validDigital.issue_date).toBe('2026-09-15')
    expect(validDigital.total_amount).toBe('256.80')
  })
})
