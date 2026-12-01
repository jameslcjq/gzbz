function compact(obj) {
  const out = {}
  Object.keys(obj).forEach((key) => {
    const value = obj[key]
    if (value !== undefined && value !== null && value !== '') out[key] = value
  })
  return out
}

function decodeValue(value) {
  try {
    return decodeURIComponent(String(value || '').replace(/\+/g, ' '))
  } catch (error) {
    return String(value || '')
  }
}

function parseQuery(text) {
  const queryIndex = text.indexOf('?')
  if (queryIndex < 0) return {}
  const hashIndex = text.indexOf('#', queryIndex)
  const query = text.slice(queryIndex + 1, hashIndex >= 0 ? hashIndex : undefined)
  const params = {}
  query.split('&').forEach((pair) => {
    if (!pair) return
    const eq = pair.indexOf('=')
    const key = eq >= 0 ? pair.slice(0, eq) : pair
    const value = eq >= 0 ? pair.slice(eq + 1) : ''
    params[decodeValue(key)] = decodeValue(value)
  })
  return params
}

function pick(params, keys) {
  for (let i = 0; i < keys.length; i += 1) {
    const value = params[keys[i]]
    if (value) return value
  }
  return ''
}

function normalizeDate(value) {
  if (!value) return ''
  const text = String(value).trim()
  const compactDate = text.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compactDate) return `${compactDate[1]}-${compactDate[2]}-${compactDate[3]}`
  const dashed = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
  if (dashed) return `${dashed[1]}-${dashed[2].padStart(2, '0')}-${dashed[3].padStart(2, '0')}`
  return ''
}

function normalizeAmount(value) {
  if (!value) return ''
  const match = String(value).replace(/[￥¥,\s]/g, '').match(/-?\d+(?:\.\d{1,2})?/)
  if (!match) return ''
  return Number(match[0]).toFixed(2)
}

function guessLegacyInvoiceType(typeCode) {
  if (!typeCode) return ''
  const special = { '01': '专用发票', '08': '专用发票', '03': '机动车销售发票' }
  if (special[typeCode]) return special[typeCode]
  if (['04', '10', '11', '14'].indexOf(typeCode) >= 0) return typeCode === '04' ? '普通发票' : '全电发票'
  if (/^\d{2}$/.test(typeCode)) return '增值税发票'
  return ''
}

function parseDigitalInvoiceUrl(text) {
  if (!/^https?:\/\//i.test(text)) return {}
  const params = parseQuery(text)
  if (!Object.keys(params).length) return {}
  const explicitInvoiceNo = String(pick(params, ['fphm', 'invoiceNo', 'fp_hm']) || '').trim()
  const genericNumber = String(pick(params, ['number']) || '').trim()
  const rawInvoiceCode = String(pick(params, ['fpdm', 'invoiceCode', 'fp_dm']) || '').trim()
  const invoiceNo = /^\d{8,20}$/.test(explicitInvoiceNo)
    ? explicitInvoiceNo
    : (/^\d{20}$/.test(genericNumber) || (/^\d{8}$/.test(genericNumber) && /^\d{10,12}$/.test(rawInvoiceCode))
      ? genericNumber
      : '')
  if (!invoiceNo) return {}
  const invoiceCode = /^\d{10,12}$/.test(rawInvoiceCode) ? rawInvoiceCode : ''
  return compact({
    invoice_type: invoiceCode && invoiceNo.length < 20 ? '普通发票' : '全电发票',
    invoice_no: invoiceNo,
    invoice_code: invoiceCode,
    issue_date: normalizeDate(pick(params, ['kprq', 'issueDate', 'rq', 'date'])),
    total_amount: normalizeAmount(pick(params, ['jshj', 'hjje', 'totalAmount', 'je', 'amount'])),
    check_code: pick(params, ['jym', 'checkCode', 'check_code']),
    seller_name: pick(params, ['xfmc', 'sellerName', 'seller']),
    seller_tax_no: pick(params, ['xfsh', 'sellerTaxNo', 'sellerTax']),
    buyer_name: pick(params, ['gfmc', 'buyerName', 'buyer']),
    buyer_tax_no: pick(params, ['gfsh', 'buyerTaxNo', 'buyerTax'])
  })
}

function parseLegacyInvoiceQr(text) {
  const parts = String(text).split(',').map((part) => part.trim())
  if (parts.length < 6) return {}
  if (!/^\d{2}$/.test(parts[0] || '') || !/^\d{8,20}$/.test(parts[3] || '')) return {}
  return compact({
    invoice_type: guessLegacyInvoiceType(parts[1]),
    invoice_code: parts[2],
    invoice_no: parts[3],
    amount_without_tax: normalizeAmount(parts[4]),
    issue_date: normalizeDate(parts[5]),
    check_code: parts[6] ? parts[6].slice(-6) : ''
  })
}

function parseInvoiceQrText(raw) {
  const text = String(raw || '').trim()
  if (!text) return {}
  const urlFields = parseDigitalInvoiceUrl(text)
  if (Object.keys(urlFields).length) return urlFields
  return parseLegacyInvoiceQr(text)
}

module.exports = {
  parseInvoiceQrText
}
