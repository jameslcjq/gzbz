export interface ParsedInvoiceFields {
  invoiceType?: string
  invoiceCode?: string
  invoiceNo?: string
  issueDate?: string
  checkCode?: string
  amountWithoutTax?: unknown
  taxAmount?: unknown
  totalAmount?: unknown
  totalAmountCn?: string
  sellerName?: string
  sellerTaxNo?: string
  sellerBankAccount?: string
  buyerName?: string
  buyerTaxNo?: string
  payee?: string
  drawer?: string
  remarks?: string
  items?: Array<Record<string, unknown>>
}

export interface InvoiceLike {
  [key: string]: any
  seller_name?: string
  payee_name?: string
  payee_bank?: string
  payee_account?: string
  total_amount?: number
  pay_amount?: number
  remark?: string
  summary?: string
  reimbursement_subject?: string
  notes?: string
}

export interface BankAccountMatch {
  payee_bank?: string
  payee_account?: string
}

export interface ParserMismatch {
  field: string
  values?: Array<{ source: string; value: unknown }>
}

export function splitBankAccount(combined?: string): { bank: string; account: string } {
  if (!combined) return { bank: '', account: '' }
  const stripBankLabel = (value: string) => value
    .replace(/^[\s,，;；]*(?:销方|销售方|收款方|收款人)?(?:开户银行|开户行|银行名称|开户网点)[:：]?\s*/u, '')
    .replace(/[\s,，;；]*$/u, '')
    .trim()
  const text = String(combined).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  const labeledMatch = text.match(/^(.*?)(?:银行账号|银行帐号|账号|帐号)[:：]?\s*([0-9][0-9\s-]*[0-9])\s*$/u)
  if (labeledMatch) {
    return {
      bank: stripBankLabel(labeledMatch[1]),
      account: labeledMatch[2].replace(/[\s-]+/g, ''),
    }
  }
  const match = text.match(/^(.+?)\s+(\d[\d\s]*\d)\s*$/)
  if (match) return { bank: stripBankLabel(match[1]), account: match[2].replace(/\s+/g, '') }
  return { bank: stripBankLabel(text), account: '' }
}

export function toInvoiceNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const n = Number(String(value).replace(/[¥￥,]/g, ''))
  return Number.isFinite(n) ? n : undefined
}

export function normalizeInvoiceType(type?: string): string | undefined {
  if (!type) return undefined
  if (type.includes('专用')) return '专用发票'
  if (type.includes('数电') || type.includes('全电') || type.includes('电子')) return '全电发票'
  return '普通发票'
}

export function cleanInvoiceObject<T extends Record<string, any>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  ) as Partial<T>
}

export function mapParserFieldsToInvoice(fields: ParsedInvoiceFields = {}, merged?: Record<string, any>): Record<string, any> {
  const sellerBankAccount = splitBankAccount(fields.sellerBankAccount)
  return cleanInvoiceObject({
    invoice_code: fields.invoiceCode,
    invoice_no: fields.invoiceNo,
    invoice_date: fields.issueDate,
    check_code: fields.checkCode,
    amount: toInvoiceNumber(fields.amountWithoutTax),
    tax_amount: toInvoiceNumber(fields.taxAmount),
    total_amount: toInvoiceNumber(fields.totalAmount),
    total_amount_cn: fields.totalAmountCn,
    seller_name: fields.sellerName,
    seller_tax_no: fields.sellerTaxNo,
    buyer_name: fields.buyerName,
    buyer_tax_no: fields.buyerTaxNo,
    invoice_type: normalizeInvoiceType(fields.invoiceType),
    payee_name: fields.payee,
    payee_bank: sellerBankAccount.bank,
    payee_account: sellerBankAccount.account,
    drawer: fields.drawer,
    remark: fields.remarks,
    verify_status: merged ? (merged.verify_status || 'auto') : undefined,
    verify_source: merged
      ? (typeof merged.verify_source === 'string' ? merged.verify_source : JSON.stringify(merged.verify_source || []))
      : undefined,
    confidence: merged && typeof merged.confidence === 'number' ? merged.confidence : undefined,
  })
}

export function extractProxyCompanyName(text?: string): string {
  if (!text) return ''
  const match = String(text).match(/代开企业名称[:：]\s*([^;；\s]+)/)
  return match?.[1]?.trim() || ''
}

function appendNote(target: InvoiceLike, note: string) {
  target.notes = target.notes ? `${note}\n${target.notes}` : note
}

export function applyParsedInvoiceDefaults(
  target: InvoiceLike,
  parsedFields: ParsedInvoiceFields = {},
  bankMatches: BankAccountMatch[] = [],
): InvoiceLike {
  if (target.seller_name && !target.payee_name) target.payee_name = target.seller_name
  const proxyPayee = extractProxyCompanyName(parsedFields.remarks || target.remark)
  if (proxyPayee) target.payee_name = proxyPayee
  if (target.total_amount != null && target.pay_amount == null) target.pay_amount = target.total_amount

  if (target.payee_name) {
    if (bankMatches.length === 1) {
      const dbBank = bankMatches[0].payee_bank || ''
      const dbAccount = bankMatches[0].payee_account || ''
      const invoiceBank = target.payee_bank?.trim() || ''
      const invoiceAccount = target.payee_account?.trim() || ''
      const bankMismatch = Boolean(invoiceBank && dbBank && invoiceBank !== dbBank.trim())
      const accountMismatch = Boolean(invoiceAccount && dbAccount && invoiceAccount !== dbAccount.trim())

      if (bankMismatch || accountMismatch) {
        const parts: string[] = []
        if (bankMismatch) parts.push(`开户行不一致：发票"${invoiceBank}" vs 历史"${dbBank}"`)
        if (accountMismatch) parts.push(`账号不一致：发票"${invoiceAccount}" vs 历史"${dbAccount}"`)
        appendNote(target, `[银行账号需核对] ${parts.join('；')}`)
      } else if (!invoiceBank && !invoiceAccount) {
        target.payee_bank = dbBank
        target.payee_account = dbAccount
      }
    } else if (bankMatches.length === 0 && target.payee_bank && target.payee_account) {
      appendNote(target, `[银行账号新记录] 收款人"${target.payee_name}"在银行账号表中无记录，请核对账号后保存（保存时自动添加到银行账号表）`)
    } else if (bankMatches.length === 0 && !target.payee_bank && !target.payee_account) {
      appendNote(target, `[银行账号缺失] 收款人"${target.payee_name}"无银行账号信息`)
    }
  }

  const items = Array.isArray(parsedFields.items) ? parsedFields.items : []
  if (items.length && !target.remark) {
    target.remark = items
      .map((item) => [item.name, item.spec, item.unit, item.quantity, item.unitPrice, item.amount]
        .filter((value) => value != null && value !== '').join(' '))
      .filter(Boolean)
      .join('\n')
  }

  const haystack = [
    target.seller_name,
    target.remark,
    target.summary,
    parsedFields.remarks,
    ...items.map((item) => item?.name || ''),
  ].filter(Boolean).join('\n')

  if (/工程|维修/.test(haystack)) {
    if (!target.reimbursement_subject) target.reimbursement_subject = '维修（护）费'
    if (!target.summary) target.summary = '支付维修（护）费'
  }

  return target
}

export function mapParserFieldName(field: string): string {
  const map: Record<string, string> = {
    invoiceType: 'invoice_type',
    invoiceCode: 'invoice_code',
    invoiceNo: 'invoice_no',
    issueDate: 'invoice_date',
    checkCode: 'check_code',
    amountWithoutTax: 'amount',
    taxAmount: 'tax_amount',
    totalAmount: 'total_amount',
    totalAmountCn: 'total_amount_cn',
    sellerName: 'seller_name',
    sellerTaxNo: 'seller_tax_no',
    buyerName: 'buyer_name',
    buyerTaxNo: 'buyer_tax_no',
    payee: 'payee_name',
    drawer: 'drawer',
    remarks: 'remark',
  }
  return map[field] || field
}

export function invoiceFieldLabel(field: string): string {
  const labels: Record<string, string> = {
    invoice_type: '发票类型',
    invoice_code: '发票代码',
    invoice_no: '发票号码',
    invoice_date: '开票日期',
    check_code: '校验码',
    amount: '不含税额',
    tax_amount: '税额',
    total_amount: '价税合计',
    total_amount_cn: '价税合计大写',
    seller_name: '销方名称',
    seller_tax_no: '销方税号',
    buyer_name: '购方名称',
    buyer_tax_no: '购方税号',
    payee_name: '收款人',
    drawer: '开票人',
    remark: '备注',
  }
  return labels[field] || field
}

export function buildInvoiceMismatchRows(mismatch: ParserMismatch[]) {
  return mismatch
    .map((item) => {
      const field = mapParserFieldName(item.field)
      const values = Array.isArray(item.values)
        ? item.values.map((value) => `${value.source}: ${value.value}`).join('；')
        : ''
      return { field, label: invoiceFieldLabel(field), values }
    })
    .filter((item) => item.field)
}
