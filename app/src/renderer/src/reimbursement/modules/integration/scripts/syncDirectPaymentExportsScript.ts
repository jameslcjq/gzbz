/**
 * 复用一体化当前登录态，同步“直接支付录入”和“直接支付入账通知书登记（2205）-待登记”两张表。
 *
 * 录制里导出所有数据实际会先请求列表数据，再生成 Excel。
 * 这里复用同一批接口生成两份 SpreadsheetML .xls，交给宿主保存、解析、增量入库。
 */

const ENTRY_MENUID = 'de6bb48872684f6e9547c2acad1cfc0e'
const ENTRY_VIEW_CODE = 'zfm621144001'
const NOTICE_MENUID = 'de9660ff1c014ce99acc783482a128e3'
const NOTICE_VIEW_CODE = 'zfm621104001'

type SyncDirectPaymentExportsOptions = {
  unit?: {
    unitFullName?: string
    unitImportCode?: string
  }
}

export type SyncDirectPaymentExportsResult = {
  ok: boolean
  entryRows?: unknown[]
  noticeRows?: unknown[]
  entryFile?: { fileName: string; base64: string; size: number; rowCount: number }
  noticeFile?: { fileName: string; base64: string; size: number; rowCount: number }
  entryTotal?: number
  noticeTotal?: number
  entryRawCount?: number
  noticeRawCount?: number
  reason?: string
  trace?: string[]
  traceText?: string
}

export function buildSyncDirectPaymentExportsScript(options: SyncDirectPaymentExportsOptions = {}): string {
  const targetUnit = {
    unitFullName: options.unit?.unitFullName || '',
    unitImportCode: options.unit?.unitImportCode || '',
  }

  return `
;(async function syncDirectPaymentExports() {
  const TARGET_UNIT = ${JSON.stringify(targetUnit)}
  const TARGETS = ${JSON.stringify([
    {
      key: 'entry',
      label: '直接支付录入',
      menuId: ENTRY_MENUID,
      viewCode: ENTRY_VIEW_CODE,
      iframeId: 'zhangwu-sync-direct-payment-entry-iframe',
      pageUrl:
        `/pay-voucher-web/record/templateslist.html?menuid=${ENTRY_MENUID}&viewCode=${ENTRY_VIEW_CODE}&_sync=1`,
      apiUrl:
        `/pay-voucher-server/gfmis/bgtex/payvoucher/balance/loadQuota?menuid=${ENTRY_MENUID}`,
      body: {
        payQueries: [
          { qv: 0, qk: 'pay_available_amt', qc: '5' },
          { qk: 'pay_type_code', qv: '1,11', qc: 1 },
          { qk: 'is_gov_pur', qv: '2', qc: 1 }
        ],
        payPage: { isCount: true, pageNumber: 0, pageSize: 10000 },
        isPayParam: true
      },
      fileName: '直接支付录入-录入.xls',
      columns: [
        { header: '指标文号', keys: ['指标文号', 'bgt_doc_no', 'bgtDocNo', 'cor_bgt_doc_no', 'indicator_doc_no'] },
        { header: '经费来源', keys: ['经费来源', 'fund_source', 'fundSource', 'fund_source_name'] },
        { header: '生效时间', keys: ['生效时间', 'effective_time', 'effectiveTime', 'start_time', 'create_time'] },
        { header: '项目', keys: ['项目', '项目名称', 'project_name', 'pro_name', 'dep_pro_name', 'bgt_pro_name'] },
        { header: '指标下达数', keys: ['指标下达数', 'indicator_amount', 'bgt_amt', 'bgt_amount'] },
        { header: '指标冻结数', keys: ['指标冻结数', 'indicator_frozen_amount', 'frozen_amt', 'freeze_amt'] },
        { header: '专门资金标识', keys: ['专门资金标识', 'special_fund_flag', 'spe_type_code_name'] },
        { header: '计划批复数', keys: ['计划批复数', 'plan_approved_amount', 'plan_amt', 'pay_app_amt'] },
        { header: '计划在途调减数', keys: ['计划在途调减数', 'plan_pending_decrease_amount', 'intrans_dec_amt'] },
        { header: '已支付数', keys: ['已支付数', 'paid_amount', 'payed_amt', 'pay_amt'] },
        { header: '可支付余额', keys: ['可支付余额', 'pay_available_amt', 'payable_balance', 'pay_rmn_amt', 'available_amt'] },
        { header: '已支付百分比', keys: ['已支付百分比', 'paid_ratio', 'pay_percent'] },
        { header: '预算单位', keys: ['预算单位', 'agency_code_name', 'agencyCodeName', 'agency_name', 'budget_unit'] },
        { header: '资金性质', keys: ['资金性质', 'fund_type_code_name', 'fundTypeCodeName', 'fund_nature'] },
        { header: '支出功能分类科目', keys: ['支出功能分类科目', 'exp_func_code_name', 'expFuncCodeName', 'functional_subject'] },
        { header: '部门支出经济分类', keys: ['部门支出经济分类', 'dep_bgt_eco_code_name', 'depBgtEcoCodeName', 'dept_economic_subject'] },
        { header: '政府支出经济分类', keys: ['政府支出经济分类', 'gov_bgt_eco_code_name', 'govBgtEcoCodeName', 'gov_economic_subject'] },
        { header: '指标类型', keys: ['指标类型', 'indicator_type', 'bgt_type_name'] },
        { header: '项目类别', keys: ['项目类别', 'project_category', 'pro_cat_name'] },
        { header: '指标管理处室', keys: ['指标管理处室', 'indicator_admin_dept', 'bgt_mof_dep_name'] },
        { header: '业务主管处室', keys: ['业务主管处室', 'business_admin_dept', 'manage_mof_dep_name'] },
        { header: '直达资金标识', keys: ['直达资金标识', 'direct_fund_flag', 'is_dir_name', 'is_dir'] },
        { header: '是否采购', keys: ['是否采购', 'is_procurement', 'is_gov_pur_name', 'is_gov_pur'] },
        { header: '是否工资', keys: ['是否工资', 'is_salary', 'is_sal_name', 'is_sal'] },
        { header: '上级指标文号', keys: ['上级指标文号', 'parent_indicator_doc_no', 'sup_bgt_doc_no'] },
        { header: '三保标识', keys: ['三保标识', 'three_guarantees_flag', 'three_pro_name'] },
        { header: '指标说明', keys: ['指标说明', 'indicator_description', 'bgt_rem', 'remark'] }
      ],
      unitCodeKeys: ['agency_code', 'agencyCode', 'budget_unit_code', '预算单位编码'],
      unitNameKeys: ['agency_name', 'agencyName', 'budget_unit_name', '预算单位名称'],
      unitCombinedKeys: ['预算单位', 'agency_code_name', 'agencyCodeName', 'budget_unit'],
      hints: [
        'pay_available_amt',
        'bgt_doc_no',
        'dep_bgt_eco_code_name',
        'gov_bgt_eco_code_name',
        'exp_func_code_name',
        'agency_code',
        '指标文号',
        '可支付余额'
      ]
    },
    {
      key: 'notice',
      label: '直接支付入账通知书登记待登记',
      menuId: NOTICE_MENUID,
      viewCode: NOTICE_VIEW_CODE,
      iframeId: 'zhangwu-sync-direct-payment-notice-iframe',
      pageUrl:
        `/pay-voucher-web/record/templateslist.html?menuid=${NOTICE_MENUID}&viewCode=${NOTICE_VIEW_CODE}&_sync=1`,
      apiUrl:
        `/pay-voucher-server/gfmis/bgtex/payvoucher/vouchernote/loadPayVoucherNote?menuid=${NOTICE_MENUID}`,
      body: {
        payQueries: [
          { qk: 'q_is_confirm', qv: '0', qc: 1 },
          { qk: 'pay_type_code', qv: '11', qc: 1 },
          { qk: 'pay_type_code', qv: 11, qc: 1 }
        ],
        payPage: { isCount: true, pageNumber: 0, pageSize: 10000 },
        sort: 'last_ver,pay_note_id',
        order: 'desc,desc'
      },
      fileName: '直接支付入账通知书登记（2205）-待登记.xls',
      columns: [
        { header: '摘要', keys: ['摘要', 'summary', 'use_des'] },
        { header: '支付凭证号', keys: ['支付凭证号', 'pay_cert_no', 'payCertNo', 'pay_voucher_no'] },
        { header: '入账通知书编号', keys: ['入账通知书编号', 'pay_note_no', 'payNoteNo', 'notice_no'] },
        { header: '凭证日期', keys: ['凭证日期', 'pay_date', 'payDate', 'voucher_date'] },
        { header: '支付（退款）金额', keys: ['支付（退款）金额', '支付退款金额', 'pay_amt', 'payAmt', 'pay_refund_amount'] },
        { header: '预算单位编码', keys: ['预算单位编码', 'agency_code', 'agencyCode', 'budget_unit_code'] },
        { header: '预算单位名称', keys: ['预算单位名称', 'agency_name', 'agencyName', 'budget_unit_name'] },
        { header: '预算项目', keys: ['预算项目', 'pro_name', 'dep_pro_name', 'budget_project'] },
        { header: '资金性质', keys: ['资金性质', 'fund_type_code_name', 'fundTypeCodeName', 'fund_nature', 'fund_type_name'] },
        { header: '支出功能分类科目', keys: ['支出功能分类科目', 'exp_func_code_name', 'expFuncCodeName', 'functional_subject'] },
        { header: '政府支出经济分类', keys: ['政府支出经济分类', 'gov_bgt_eco_code_name', 'govBgtEcoCodeName', 'gov_economic_subject'] },
        { header: '部门支出经济分类', keys: ['部门支出经济分类', 'dep_bgt_eco_code_name', 'depBgtEcoCodeName', 'dept_economic_subject'] },
        { header: '收款人账号', keys: ['收款人账号', 'payee_acct_no', 'payeeAcctNo', 'payee_account'] },
        { header: '收款人开户行', keys: ['收款人开户行', 'payee_acct_bank_name', 'payeeAcctBankName', 'payee_bank'] },
        { header: '收款人名称', keys: ['收款人名称', 'payee_acct_name', 'payeeAcctName', 'payee_name'] },
        { header: '是否打印', keys: ['是否打印', 'is_print_name', 'isPrintName', 'is_printed', 'is_print'] },
        { header: '申请日期', keys: ['申请日期', 'create_time', 'createTime', 'apply_date'] },
        { header: '打印日期', keys: ['打印日期', 'print_time', 'printTime', 'print_date'] },
        { header: '打印次数', keys: ['打印次数', 'print_num', 'printNum', 'print_count'] },
        { header: '用途', keys: ['用途', 'use_des', 'purpose'] }
      ],
      unitCodeKeys: ['agency_code', 'agencyCode', 'budget_unit_code', '预算单位编码'],
      unitNameKeys: ['agency_name', 'agencyName', 'budget_unit_name', '预算单位名称'],
      unitCombinedKeys: ['预算单位', 'agency_code_name', 'agencyCodeName', 'budget_unit'],
      hints: [
        'pay_note_no',
        'pay_cert_no',
        'pay_amt',
        'pay_date',
        'payee_acct_no',
        'payee_acct_name',
        '入账通知书编号',
        '支付凭证号'
      ]
    }
  ])}

  var TRACE = []
  var TRACE_T0 = Date.now()

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  function note(text) {
    try { TRACE.push('+' + ((Date.now() - TRACE_T0) / 1000).toFixed(1) + 's ' + text) } catch (error) {}
    console.log('[zhangwu-direct-payment-sync]', text)
  }

  function ensureStatus() {
    var el = document.getElementById('zhangwu-direct-payment-sync-status')
    if (el) return el
    el = document.createElement('div')
    el.id = 'zhangwu-direct-payment-sync-status'
    el.style.cssText = [
      'position:fixed','top:100px','right:24px','min-width:320px','max-width:560px',
      'padding:14px 18px','background:rgba(33,33,33,0.92)','color:#fff',
      'border-radius:8px','font-size:13px','line-height:1.6',
      'box-shadow:0 6px 20px rgba(0,0,0,0.35)','z-index:2147483647','white-space:pre-wrap'
    ].join(';')
    document.body.appendChild(el)
    return el
  }

  function status(text, kind) {
    var el = ensureStatus()
    el.textContent = text
    if (kind === 'ok') el.style.background = 'rgba(38,128,80,0.95)'
    else if (kind === 'err') el.style.background = 'rgba(180,40,40,0.95)'
    else if (kind === 'warn') el.style.background = 'rgba(178,112,32,0.95)'
    else el.style.background = 'rgba(33,33,33,0.92)'
    note(text)
  }

  function clearStatusLater(ms) {
    setTimeout(function () {
      var el = document.getElementById('zhangwu-direct-payment-sync-status')
      if (el && el.parentNode) el.parentNode.removeChild(el)
    }, ms || 10000)
  }

  function isObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value)
  }

  function scoreRow(row, hints) {
    if (!isObject(row)) return 0
    var keys = Object.keys(row).join('|').toLowerCase()
    var score = 0
    for (var i = 0; i < hints.length; i++) {
      if (keys.indexOf(String(hints[i]).toLowerCase()) >= 0) score += 1
    }
    return score
  }

  function scoreArray(arr, hints) {
    if (!Array.isArray(arr) || !arr.length || !isObject(arr[0])) return 0
    var sampleCount = Math.min(arr.length, 5)
    var score = 0
    for (var i = 0; i < sampleCount; i++) score += scoreRow(arr[i], hints)
    return score
  }

  function pickRows(json, hints) {
    var candidates = []
    function pushCandidate(value) {
      if (Array.isArray(value)) candidates.push(value)
    }
    try { pushCandidate(json && json.rows) } catch (error) {}
    try { pushCandidate(json && json.list) } catch (error) {}
    try { pushCandidate(json && json.records) } catch (error) {}
    try { pushCandidate(json && json.data && json.data.rows) } catch (error) {}
    try { pushCandidate(json && json.data && json.data.list) } catch (error) {}
    try { pushCandidate(json && json.data && json.data.records) } catch (error) {}
    try { pushCandidate(json && json.result && json.result.rows) } catch (error) {}
    try { pushCandidate(json && json.result && json.result.data) } catch (error) {}
    try { pushCandidate(json && json.result) } catch (error) {}
    try { pushCandidate(json && json.data) } catch (error) {}

    var seen = []
    function walk(value, depth) {
      if (!value || depth > 5 || seen.indexOf(value) >= 0) return
      if (typeof value === 'object') seen.push(value)
      if (Array.isArray(value)) {
        candidates.push(value)
        for (var i = 0; i < Math.min(value.length, 20); i++) walk(value[i], depth + 1)
        return
      }
      if (isObject(value)) {
        Object.keys(value).forEach(function (key) { walk(value[key], depth + 1) })
      }
    }
    walk(json, 0)

    var best = []
    var bestScore = -1
    for (var i = 0; i < candidates.length; i++) {
      var arr = candidates[i]
      if (!Array.isArray(arr)) continue
      if (arr.length && !isObject(arr[0])) continue
      var score = scoreArray(arr, hints)
      if (score > bestScore || (score === bestScore && arr.length > best.length)) {
        best = arr
        bestScore = score
      }
    }
    return best || []
  }

  function pickTotal(json, rows) {
    var values = [
      json && json.total,
      json && json.totalRows,
      json && json.recordsTotal,
      json && json.data && json.data.total,
      json && json.data && json.data.totalRows,
      json && json.result && json.result.total,
      json && json.result && json.result.totalRows
    ]
    for (var i = 0; i < values.length; i++) {
      var n = Number(values[i])
      if (Number.isFinite(n)) return n
    }
    return Array.isArray(rows) ? rows.length : 0
  }

  function normalizeKey(key) {
    return String(key || '').replace(/\\s+/g, '').replace(/[()（）]/g, '').toLowerCase()
  }

  function read(row, keys) {
    row = row || {}
    var keyMap = {}
    Object.keys(row).forEach(function (key) { keyMap[normalizeKey(key)] = key })
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i]
      if (Object.prototype.hasOwnProperty.call(row, key)) {
        var direct = row[key]
        if (direct !== null && direct !== undefined && String(direct).trim() !== '') return direct
      }
      var actual = keyMap[normalizeKey(key)]
      if (actual) {
        var mapped = row[actual]
        if (mapped !== null && mapped !== undefined && String(mapped).trim() !== '') return mapped
      }
    }
    return ''
  }

  function normalizeUnitText(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/[\\s\\u3000]+/g, '')
      .trim()
  }

  function normalizeUnitCode(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/[^0-9A-Za-z]/g, '')
      .toUpperCase()
      .trim()
  }

  function targetUnitLabel() {
    var parts = []
    if (TARGET_UNIT.unitImportCode) parts.push(TARGET_UNIT.unitImportCode)
    if (TARGET_UNIT.unitFullName) parts.push(TARGET_UNIT.unitFullName)
    return parts.join(' ') || '未设置'
  }

  function rowUnitInfo(row, target) {
    var code = read(row, target.unitCodeKeys || [])
    var name = read(row, target.unitNameKeys || [])
    var combined = read(row, target.unitCombinedKeys || [])
    if ((!code || !name) && combined) {
      var text = String(combined || '').trim()
      var match = text.match(/^([0-9A-Za-z][0-9A-Za-z_.-]{1,})\\s+(.+)$/)
      if (match) {
        if (!code) code = match[1]
        if (!name) name = match[2]
      }
    }
    return {
      code: String(code || '').trim(),
      name: String(name || '').trim(),
      combined: String(combined || '').trim()
    }
  }

  function unitMatches(row, target) {
    var expectedCode = normalizeUnitCode(TARGET_UNIT.unitImportCode)
    var expectedName = normalizeUnitText(TARGET_UNIT.unitFullName)
    var info = rowUnitInfo(row, target)
    var rowCode = normalizeUnitCode(info.code)
    var combinedCode = normalizeUnitCode(info.combined)
    var rowName = normalizeUnitText(info.name || info.combined)

    if (expectedCode) {
      if (rowCode && (rowCode === expectedCode || rowCode.endsWith(expectedCode) || expectedCode.endsWith(rowCode))) return true
      if (combinedCode && combinedCode.indexOf(expectedCode) >= 0) return true
    }
    if (expectedName && rowName) {
      if (rowName.indexOf(expectedName) >= 0 || expectedName.indexOf(rowName) >= 0) return true
    }
    return false
  }

  function distinctUnitLabels(rows, target) {
    var seen = {}
    var labels = []
    for (var i = 0; i < rows.length; i++) {
      var info = rowUnitInfo(rows[i], target)
      var label = [info.code, info.name].filter(Boolean).join(' ') || info.combined
      label = String(label || '').trim()
      if (!label) continue
      var key = normalizeUnitText(label)
      if (!seen[key]) {
        seen[key] = true
        labels.push(label)
      }
    }
    return labels
  }

  function filterRowsByUnit(target, rows) {
    rows = Array.isArray(rows) ? rows : []
    if (!rows.length) return rows

    var expectedCode = normalizeUnitCode(TARGET_UNIT.unitImportCode)
    var expectedName = normalizeUnitText(TARGET_UNIT.unitFullName)
    var unitLabels = distinctUnitLabels(rows, target)

    if (!expectedCode && !expectedName) {
      if (unitLabels.length <= 1) {
        note(target.label + ' 未配置系统单位，返回数据只有一个单位，继续入库：' + (unitLabels[0] || '未识别单位字段'))
        return rows
      }
      throw new Error(
        target.label + ' 返回了 ' + unitLabels.length +
        ' 个单位，但系统设置未维护单位编码/名称，已停止入库。请先到系统设置维护单位。可用单位：' +
        unitLabels.slice(0, 8).join('、')
      )
    }

    var filtered = rows.filter(function (row) { return unitMatches(row, target) })
    if (!filtered.length) {
      throw new Error(
        '按系统设置单位 ' + targetUnitLabel() + ' 筛选 ' + target.label +
        ' 后为 0 条，已停止入库。门户返回单位：' + (unitLabels.slice(0, 8).join('、') || '未识别')
      )
    }

    note(
      target.label + ' 按系统设置单位筛选：' + rows.length + ' -> ' + filtered.length +
      '；系统单位：' + targetUnitLabel() +
      (unitLabels.length ? '；门户返回单位：' + unitLabels.slice(0, 8).join('、') : '')
    )
    return filtered
  }

  function xmlEscape(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char] || char
    })
  }

  function isPlainNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value)
    var text = String(value === null || value === undefined ? '' : value).replace(/,/g, '').trim()
    return /^-?\\d+(\\.\\d+)?$/.test(text)
  }

  function cellXml(value, isHeader) {
    var text = value === null || value === undefined ? '' : String(value)
    var type = !isHeader && isPlainNumber(value) ? 'Number' : 'String'
    var style = isHeader ? 'header' : (type === 'Number' ? 'sNumber' : 'sString')
    return '<Cell ss:StyleID="' + style + '"><Data ss:Type="' + type + '">' + xmlEscape(text) + '</Data></Cell>'
  }

  function rowsToExportObjects(rows, columns) {
    return rows.map(function (row) {
      var out = {}
      for (var i = 0; i < columns.length; i++) {
        out[columns[i].header] = read(row, columns[i].keys || [columns[i].header])
      }
      return out
    })
  }

  function textToBase64Utf8(text) {
    var bytes = new TextEncoder().encode(text)
    var binary = ''
    var chunk = 0x8000
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
    }
    return { base64: btoa(binary), size: bytes.length }
  }

  function buildWorkbookXml(columns, rows) {
    var colXml = columns.map(function (column) {
      var width = String(column.header || '').length > 8 ? 150 : 90
      return '<Column ss:Width="' + width + '"/>'
    }).join('')
    var headerXml = '<Row ss:Height="32">' + columns.map(function (column) {
      return cellXml(column.header, true)
    }).join('') + '</Row>'
    var bodyXml = rows.map(function (row) {
      return '<Row ss:Height="28">' + columns.map(function (column) {
        return cellXml(row[column.header], false)
      }).join('') + '</Row>'
    }).join('')
    return '<?xml version="1.0" encoding="UTF-8"?>' +
      '<?mso-application progid="Excel.Sheet"?>' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ' +
      'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
      'xmlns:x="urn:schemas-microsoft-com:office:excel" ' +
      'xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" ' +
      'xmlns:html="http://www.w3.org/TR/REC-html40">' +
      '<Styles>' +
      '<Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/></Style>' +
      '<Style ss:ID="header"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:Bold="1"/></Style>' +
      '<Style ss:ID="sNumber"><Alignment ss:Vertical="Center"/><NumberFormat ss:Format="#,##0.00"/></Style>' +
      '<Style ss:ID="sString"><Alignment ss:Vertical="Center"/></Style>' +
      '</Styles>' +
      '<Worksheet ss:Name="Sheet1"><Table ss:DefaultRowHeight="28">' +
      colXml + headerXml + bodyXml +
      '</Table></Worksheet></Workbook>'
  }

  function stamp() {
    var d = new Date()
    function pad(n) { return String(n).padStart(2, '0') }
    return '' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds())
  }

  function buildExportFile(target, rows) {
    var exportRows = rowsToExportObjects(rows, target.columns)
    var xml = buildWorkbookXml(target.columns, exportRows)
    var encoded = textToBase64Utf8(xml)
    var fileName = String(target.fileName || target.label + '.xls').replace(/\\.xls$/i, '') + '-' + stamp() + '.xls'
    return {
      fileName: fileName,
      base64: encoded.base64,
      size: encoded.size,
      rowCount: exportRows.length
    }
  }

  function isProbablyHtml(text) {
    return /^\\s*</.test(String(text || ''))
  }

  async function ensurePageContext(root, target) {
    try {
      var doc = root.document || document
      var iframe = doc.getElementById(target.iframeId)
      if (!iframe) {
        iframe = doc.createElement('iframe')
        iframe.id = target.iframeId
        iframe.style.cssText = 'position:fixed;left:-99999px;top:0;width:1200px;height:800px;border:0;z-index:-1;'
        doc.body.appendChild(iframe)
      }
      if (!String(iframe.src || '').includes(target.menuId)) {
        await new Promise(function (resolve) {
          var done = false
          function finish() {
            if (!done) {
              done = true
              resolve()
            }
          }
          try { iframe.addEventListener('load', finish, { once: true }) } catch (error) {}
          iframe.src = target.pageUrl + '&_=' + Date.now()
          setTimeout(finish, 20000)
        })
        await sleep(1200)
      }
      try {
        if (iframe.contentWindow && iframe.contentWindow.fetch) return iframe.contentWindow
      } catch (error) {}
    } catch (error) {}
    return root
  }

  function cloneBodyForPage(target, pageNumber) {
    var body = JSON.parse(JSON.stringify(target.body || {}))
    body.payPage = Object.assign({}, body.payPage || {}, {
      isCount: true,
      pageNumber: pageNumber,
      pageSize: (body.payPage && body.payPage.pageSize) || 10000
    })
    return body
  }

  async function fetchJson(win, target, body) {
    var fetchFn = win && win.fetch ? win.fetch.bind(win) : fetch
    var res = await fetchFn(target.apiUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'content-type': 'application/json;charset=UTF-8',
        'accept': 'application/json, text/plain, */*'
      },
      body: JSON.stringify(body || target.body)
    })
    var text = ''
    try { text = await res.text() } catch (error) {}
    if (!res.ok) throw new Error(target.label + ' HTTP ' + res.status + ': ' + text.slice(0, 200))
    if (isProbablyHtml(text)) {
      throw new Error(target.label + ' 返回了页面内容，不是数据。请确认一体化登录未失效，并且账号有该菜单权限。')
    }
    try {
      return text ? JSON.parse(text) : {}
    } catch (error) {
      throw new Error(target.label + ' 返回值不是合法 JSON：' + text.slice(0, 200))
    }
  }

  async function fetchAllRows(win, target) {
    var pageSize = Number(target.body && target.body.payPage && target.body.payPage.pageSize) || 10000
    var allRows = []
    var total = 0
    var pageNumber = 0
    while (pageNumber < 50) {
      var json = await fetchJson(win, target, cloneBodyForPage(target, pageNumber))
      var rows = pickRows(json, target.hints)
      if (pageNumber === 0) total = pickTotal(json, rows)
      Array.prototype.push.apply(allRows, rows)
      note(target.label + ' 第 ' + (pageNumber + 1) + ' 页：' + rows.length + ' 条，累计 ' + allRows.length + '/' + (total || '?'))
      if (!rows.length || rows.length < pageSize || (total && allRows.length >= total)) break
      pageNumber += 1
    }
    return { rows: allRows, total: total || allRows.length }
  }

  try {
    if (window.top && window !== window.top) {
      return { ok: false, skipped: true, reason: 'skip non-top frame' }
    }
    var root = window.top || window
    var output = { ok: true }
    for (var i = 0; i < TARGETS.length; i++) {
      var target = TARGETS[i]
      status('正在导出' + target.label + '...')
      var contextWin = await ensurePageContext(root, target)
      var fetched = await fetchAllRows(contextWin, target)
      var rawRows = fetched.rows
      var total = fetched.total
      var rows = filterRowsByUnit(target, rawRows)
      var file = buildExportFile(target, rows)
      output[target.key + 'Rows'] = rows
      output[target.key + 'Total'] = total
      output[target.key + 'RawCount'] = rawRows.length
      output[target.key + 'File'] = file
      status(target.label + '导出完成：' + rows.length + '/' + rawRows.length + ' 条，' + Math.round(file.size / 1024) + ' KB')
    }
    status('两张直接支付表导出完成，准备入库', 'ok')
    clearStatusLater(8000)
    output.trace = TRACE
    output.traceText = TRACE.join('\\n')
    return output
  } catch (error) {
    var msg = error && error.message ? error.message : String(error)
    status(msg, 'err')
    clearStatusLater(12000)
    return { ok: false, reason: msg, trace: TRACE, traceText: TRACE.join('\\n') }
  }
})()
`
}
