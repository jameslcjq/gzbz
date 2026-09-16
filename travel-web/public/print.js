// 差旅批量打印：版式对齐沭阳县教育系统纸质模板（出差登记单一页两联 / 差旅费报销单按人汇总）。
// 报销单规则：同一学校同一出差人的明细行合并，每张报销单最多 6 行，超出自动分单。
const params = new URLSearchParams(location.search)
const type = params.get('type') || 'approval'
const ids = (params.get('ids') || '').split(',').map((id) => Number(id)).filter(Boolean)
const root = document.getElementById('printApp')
const BASE_PATH = window.location.pathname.split('/').filter(Boolean)[0] === 'travel' ? '/travel' : ''

const MAX_BX_LINES = 6
const MAX_SP_ROUTES = 4

function appUrl(path) {
  return `${BASE_PATH}${path}`
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// 金额显示：0/空显示空白，整数不带小数位，非整数去尾零（对齐 Excel 模板显示效果）
function amt(value) {
  const n = Number(value || 0)
  if (!Number.isFinite(n) || n === 0) return ''
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

function num(value) {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n : 0
}

// 人民币大写：240 → 贰佰肆拾元整
function rmbUpper(value) {
  const cents = Math.round(num(value) * 100)
  if (cents <= 0) return '零元整'
  const D = '零壹贰叁肆伍陆柒捌玖'
  const U1 = ['', '拾', '佰', '仟']
  const U2 = ['', '万', '亿']
  let yuanPart = Math.floor(cents / 100)
  const jiao = Math.floor((cents % 100) / 10)
  const fen = cents % 10
  let text = ''
  let sec = 0
  let needZero = false
  while (yuanPart > 0) {
    const part = yuanPart % 10000
    if (part > 0) {
      let partText = ''
      let p = part
      let zero = false
      for (let i = 0; p > 0; i++) {
        const d = p % 10
        if (d === 0) {
          if (partText) zero = true
        } else {
          partText = D[d] + U1[i] + (zero ? '零' : '') + partText
          zero = false
        }
        p = Math.floor(p / 10)
      }
      text = partText + U2[sec] + (needZero ? '零' : '') + text
      needZero = part < 1000
    } else if (text) {
      needZero = true
    }
    yuanPart = Math.floor(yuanPart / 10000)
    sec += 1
  }
  let result = (text || '零') + '元'
  if (jiao === 0 && fen === 0) return result + '整'
  if (jiao > 0) result += D[jiao] + '角'
  else result += '零'
  if (fen > 0) result += D[fen] + '分'
  return result
}

function dateParts(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''))
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

function dateCn(value) {
  const p = dateParts(value)
  return p ? `${p.y}年${p.m}月${p.d}日` : ''
}

function todayCn() {
  const d = new Date()
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

async function api(path, options = {}) {
  const res = await fetch(appUrl(path), {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  })
  const data = await res.json().catch(() => ({ success: false, error: '服务响应异常' }))
  if (!res.ok || data.success === false) throw new Error(data.error || `请求失败：${res.status}`)
  return data.data
}

function typeLabel() {
  if (type === 'school-expense') return '学校报销单'
  if (type === 'school-audit') return '财务支出审核监督表'
  if (type === 'approval') return '出差登记单'
  if (type === 'reimbursement') return '差旅费报销单'
  return '登记单 + 报销单'
}

function renderToolbar(summary) {
  return `
    <div class="print-toolbar">
      <div>
        <strong>${typeLabel()}</strong>
        <span>申请 ${summary.appCount} 条</span>
      </div>
      <div class="toolbar-right">
        <button id="markPrintBtn" class="primary">记录打印并打开打印</button>
        <button onclick="window.close()">关闭</button>
      </div>
    </div>
  `
}

function settingsFor(app) {
  return (window.__settingsBySchool && window.__settingsBySchool[app.school_id]) || window.__settings || {}
}

function sortedLines(app) {
  return [...(app.lines || [])].sort((a, b) => String(a.travel_date).localeCompare(String(b.travel_date)))
}

// ===== 出差登记单（一页两联，版式对齐 2.pdf）=====

function approvalRouteRows(lines) {
  // 模板固定 4 行“至”；单行程放在第 2 行（与纸质模板一致），多行程从第 1 行起依次填。
  const rows = new Array(MAX_SP_ROUTES).fill(null)
  const list = lines.slice(0, MAX_SP_ROUTES)
  if (list.length === 1) rows[1] = list[0]
  else list.forEach((line, index) => { rows[index] = line })
  return rows
}

function approvalHalfHtml(app) {
  const settings = settingsFor(app)
  const lines = sortedLines(app)
  const first = lines[0] || {}
  const last = lines[lines.length - 1] || first
  const fp = dateParts(first.travel_date) || { m: '', d: '' }
  const lp = dateParts(last.travel_date) || fp
  const purposes = [...new Set(lines.map((l) => String(l.purpose || '').trim()).filter(Boolean))]
  const applyDate = dateCn(first.travel_date) || (app.submitted_at || app.created_at || '').slice(0, 10)
  const routes = approvalRouteRows(lines)
  const routeCell = (line) => line
    ? `${esc(line.start_place)} 至 ${esc(line.end_place)}`
    : '至'
  return `
    <div class="sp-half">
      <div class="sp-title">${esc((settings.approvalTitle || '出差登记单').replace(/审批/g, '登记'))}</div>
      <table class="sp-table">
        <colgroup>
          <col style="width:25.3mm"><col style="width:61mm"><col style="width:33.7mm"><col>
        </colgroup>
        <tr class="sp-r-head">
          <td class="sp-label">工作单位</td>
          <td>${esc(app.unit_name)}</td>
          <td class="sp-label">出差人</td>
          <td class="sp-center">${esc(app.applicant_name)}</td>
        </tr>
        <tr class="sp-r-route">
          <td class="sp-label" rowspan="4">出差地点</td>
          <td class="sp-center">${routeCell(routes[0])}</td>
          <td class="sp-label" rowspan="4">出差事由</td>
          <td class="sp-reason" rowspan="4">${esc(purposes.join('；'))}</td>
        </tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[1])}</td></tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[2])}</td></tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[3])}</td></tr>
        <tr class="sp-r-time">
          <td class="sp-label">出差时间</td>
          <td class="sp-center">自 ${esc(fp.m)} 月 ${esc(fp.d)} 日 至 ${esc(lp.m)}月${esc(lp.d)}日</td>
          <td class="sp-label">拟乘坐的<br>交通工具</td>
          <td class="sp-center">${esc(app.transport || settings.defaultTransport || '')}</td>
        </tr>
        <tr class="sp-r-approve">
          <td class="sp-label">登记备注</td>
          <td colspan="3">
            <span class="sp-agree">同意</span>
            <span class="sp-signer">登记人（签字）</span>
            <span class="sp-approve-date">${esc(applyDate)}</span>
          </td>
        </tr>
        <tr class="sp-r-remark">
          <td class="sp-label">备　　注</td>
          <td colspan="3">${esc(app.remark || '')}</td>
        </tr>
      </table>
      <div class="sp-sign">
        <span>申请人：${esc(app.applicant_name)}</span>
        <span>申请日期：${esc(applyDate)}</span>
      </div>
      <div class="sp-footnote">注：出差人员出差前需填写本单，办理差旅费报销手续时作为“差旅费报销单”附件。</div>
    </div>
  `
}

function approvalPagesHtml(applications) {
  const halves = applications.map((app) => approvalHalfHtml(app))
  const pages = []
  for (let i = 0; i < halves.length; i += 2) {
    pages.push(`<section class="print-page pg-a4">${halves[i]}${halves[i + 1] || ''}</section>`)
  }
  return pages
}

// ===== 差旅费报销单（同一人汇总，每张最多 6 行，版式对齐 1.pdf）=====

function buildReimbursementForms(applications) {
  const groups = new Map()
  for (const app of applications) {
    const key = `${app.school_id}|${app.applicant_name}`
    if (!groups.has(key)) groups.set(key, { app, entries: [] })
    const group = groups.get(key)
    for (const line of app.lines || []) group.entries.push({ app, line })
  }
  const forms = []
  for (const group of groups.values()) {
    group.entries.sort((a, b) => String(a.line.travel_date).localeCompare(String(b.line.travel_date)))
    for (let i = 0; i < group.entries.length; i += MAX_BX_LINES) {
      forms.push({ app: group.app, entries: group.entries.slice(i, i + MAX_BX_LINES) })
    }
  }
  return forms
}

function bxLineRow(entry) {
  if (!entry) {
    return `
      <tr class="bx-r-data">
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td colspan="2"></td>
        <td></td><td></td><td></td><td></td><td></td><td></td>
        <td colspan="2"></td><td colspan="2"></td><td></td><td></td>
      </tr>
    `
  }
  const line = entry.line
  const p = dateParts(line.travel_date) || { m: '', d: '' }
  // 每日补助（天数×标准）与市内交通费合并记入“市内交通费”列，对齐学校纸质模板口径
  const cityAmount = num(line.allowance_amount) + num(line.city_transport_fee)
  return `
    <tr class="bx-r-data">
      <td>${esc(p.m)}</td><td>${esc(p.d)}</td><td>${esc(line.start_place)}</td>
      <td>${esc(p.m)}</td><td>${esc(p.d)}</td><td>${esc(line.end_place)}</td>
      <td>1</td><td colspan="2">${amt(line.transport_fee)}</td>
      <td></td><td>${amt(line.hotel_fee)}</td>
      <td></td><td>${amt(line.meal_allowance)}</td>
      <td>${amt(line.days)}</td><td>${amt(cityAmount)}</td>
      <td colspan="2"></td><td colspan="2">${amt(line.insurance_fee)}</td>
      <td></td><td>${amt(line.ticket_fee)}</td>
    </tr>
  `
}

function bxFormHtml(form) {
  const settings = settingsFor(form.app)
  const entries = form.entries
  const lines = entries.map((e) => e.line)
  const sum = (fn) => lines.reduce((acc, line) => acc + fn(line), 0)
  const totalDays = sum((l) => num(l.days))
  const totalTransport = sum((l) => num(l.transport_fee))
  const totalHotel = sum((l) => num(l.hotel_fee))
  const totalMeal = sum((l) => num(l.meal_allowance))
  const totalCity = sum((l) => num(l.allowance_amount) + num(l.city_transport_fee))
  const totalInsurance = sum((l) => num(l.insurance_fee))
  const totalTicket = sum((l) => num(l.ticket_fee))
  const totalAmount = totalTransport + totalHotel + totalMeal + totalCity + totalInsurance + totalTicket
  const purposes = [...new Set(lines.map((l) => String(l.purpose || '').trim()).filter(Boolean))]
  const topReason = purposes.length === 1 ? purposes[0] : '开会培训送材料等'
  const topPlace = lines[0] ? lines[0].end_place : ''
  const rows = []
  for (let i = 0; i < MAX_BX_LINES; i++) rows.push(bxLineRow(entries[i]))
  return `
    <section class="print-page pg-a4 bx-page">
      <div class="bx-title">${esc(settings.reimbursementTitle || '差旅费报销单')}</div>
      <div class="bx-info">
        <span class="bx-info-name">出差人员姓名：${esc(form.app.applicant_name)}</span>
        <span class="bx-info-date">${todayCn()} 填报</span>
        <span class="bx-info-attach">附件　　　张</span>
      </div>
      <table class="bx-table">
        <colgroup>
          <col style="width:6.5mm"><col style="width:6.9mm"><col style="width:12.1mm">
          <col style="width:6.7mm"><col style="width:6.7mm"><col style="width:12.6mm">
          <col style="width:9.1mm"><col style="width:7.2mm"><col style="width:7.2mm">
          <col style="width:9.3mm"><col style="width:13.3mm"><col style="width:11.7mm">
          <col style="width:11.7mm"><col style="width:9.7mm"><col style="width:11.7mm">
          <col style="width:5.2mm"><col style="width:5.2mm"><col style="width:7.8mm">
          <col style="width:3.9mm"><col style="width:9.6mm"><col style="width:11.9mm">
          <col>
        </colgroup>
        <tr class="bx-r-top">
          <td colspan="2" class="bx-mini">出差地点</td>
          <td colspan="7">${esc(topPlace)}</td>
          <td colspan="2">出差事由</td>
          <td colspan="6">${esc(topReason)}</td>
          <td colspan="3">往返天数</td>
          <td></td>
          <td class="bx-note-head">说明</td>
        </tr>
        <tr class="bx-r-group">
          <td colspan="3">起</td>
          <td colspan="3">讫</td>
          <td colspan="3">城 市 间<br>交 通 费</td>
          <td colspan="2">住宿费</td>
          <td colspan="2">伙食补助费</td>
          <td colspan="2">市内交通费</td>
          <td colspan="4">交通保险费</td>
          <td colspan="2">订（退）票费</td>
          <td class="bx-note-cell" rowspan="10">请将交通费、住宿费、保险费、订退票费、出差登记单等凭证粘贴在此单背面。</td>
        </tr>
        <tr class="bx-r-sub">
          <td>月</td><td>日</td><td>地点</td>
          <td>月</td><td>日</td><td>地点</td>
          <td>人数</td><td colspan="2">金额</td>
          <td>天数</td><td>金额</td>
          <td>天数</td><td>金额</td>
          <td>天数</td><td>金额</td>
          <td colspan="2">次数</td><td colspan="2">金额</td>
          <td>次数</td><td>金额</td>
        </tr>
        ${rows.join('')}
        <tr class="bx-r-data">
          <td colspan="7" class="bx-subtotal-label">小　　　　计</td>
          <td colspan="2">${amt(totalTransport)}</td>
          <td></td><td>${amt(totalHotel)}</td>
          <td></td><td>${amt(totalMeal)}</td>
          <td>${amt(totalDays)}</td><td>${amt(totalCity)}</td>
          <td colspan="2"></td><td colspan="2">${amt(totalInsurance)}</td>
          <td></td><td>${amt(totalTicket)}</td>
        </tr>
        <tr class="bx-r-total">
          <td colspan="2">以　上<br>差旅费</td>
          <td colspan="3">合计（大写）</td>
          <td colspan="7" class="bx-upper">${esc(rmbUpper(totalAmount))}</td>
          <td>预借<br>旅费</td>
          <td colspan="2"></td>
          <td>元</td>
          <td colspan="3">收回<br>借款</td>
          <td></td>
          <td>元</td>
        </tr>
      </table>
      <div class="bx-footer">
        <span>批准人意见:</span>
        <span>报销经手人：${esc(form.app.applicant_name)}</span>
      </div>
    </section>
  `
}

function renderPages(applications) {
  if (type === 'school-expense' || type === 'school-audit') return TravelSchoolForms.renderSchoolForms(type, applications, window.__settingsBySchool || {})
  const pages = []
  if (type === 'approval' || type === 'both') {
    pages.push(...approvalPagesHtml(applications))
  }
  if (type === 'reimbursement' || type === 'both') {
    pages.push(...buildReimbursementForms(applications).map((form) => bxFormHtml(form)))
  }
  return `<div class="print-pages">${pages.join('')}</div>`
}

function summarize(applications) {
  return {
    appCount: applications.length,
    approvalCount: type === 'reimbursement' ? 0 : applications.length,
    reimbursementCount: type === 'approval' ? 0 : buildReimbursementForms(applications).length
  }
}

async function boot() {
  if (!ids.length) {
    root.innerHTML = '<div class="empty">没有选择要打印的差旅申请</div>'
    return
  }
  try {
    const data = await api(`/api/travel/print-data?ids=${ids.join(',')}`)
    window.__settings = data.settings || {}
    window.__settingsBySchool = data.settingsBySchool || {}
    const applications = data.applications || []
    root.innerHTML = renderToolbar(summarize(applications)) + renderPages(applications)
    document.getElementById('markPrintBtn').addEventListener('click', async () => {
      await api('/api/travel/print/mark', {
        method: 'POST',
        body: JSON.stringify({ ids, type })
      })
      window.print()
    })
  } catch (error) {
    root.innerHTML = `<div class="empty">${esc(error.message)}</div>`
  }
}

boot()
