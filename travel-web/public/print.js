const params = new URLSearchParams(location.search)
const type = params.get('type') || 'approval'
const ids = (params.get('ids') || '').split(',').map((id) => Number(id)).filter(Boolean)
const root = document.getElementById('printApp')
const BASE_PATH = window.location.pathname.split('/').filter(Boolean)[0] === 'travel' ? '/travel' : ''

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

function yuan(value) {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n.toFixed(2) : '0.00'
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
  if (type === 'approval') return '出差审批单'
  if (type === 'reimbursement') return '差旅费报销单'
  return '审批单 + 报销单'
}

function renderToolbar(summary) {
  return `
    <div class="print-toolbar">
      <div>
        <strong>${typeLabel()}</strong>
        <span>申请 ${summary.appCount} 条，审批单 ${summary.approvalCount} 张，报销单 ${summary.reimbursementCount} 张</span>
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

function renderApprovalPage(app, line, index) {
  const settings = settingsFor(app)
  return `
    <section class="print-page">
      <div class="print-title">${esc(settings.approvalTitle || '出差审批单')}</div>
      <div class="print-meta">
        <div class="print-cell label">工作单位</div>
        <div class="print-cell span3">${esc(app.unit_name)}</div>
        <div class="print-cell label">出差人</div>
        <div class="print-cell">${esc(app.applicant_name)}</div>
        <div class="print-cell label">申请编号</div>
        <div class="print-cell">${esc(app.application_no)}-${index + 1}</div>
        <div class="print-cell label">出差地点</div>
        <div class="print-cell span3">${esc(line.start_place)} 至 ${esc(line.end_place)}</div>
        <div class="print-cell label">出差事由</div>
        <div class="print-cell span3">${esc(line.purpose)}</div>
        <div class="print-cell label">出差时间</div>
        <div class="print-cell">${esc(line.travel_date)}</div>
        <div class="print-cell label">天数</div>
        <div class="print-cell">${yuan(line.days)}</div>
        <div class="print-cell label">交通工具</div>
        <div class="print-cell">${esc(app.transport || settings.defaultTransport || '')}</div>
        <div class="print-cell label">金额</div>
        <div class="print-cell">${yuan(line.line_amount)} 元</div>
        <div class="print-cell label">审批意见</div>
        <div class="print-cell span3">同意</div>
        <div class="print-cell label">审批领导签字</div>
        <div class="print-cell">${esc(settings.approverName || '')}</div>
        <div class="print-cell label">申请人</div>
        <div class="print-cell">${esc(app.applicant_name)}</div>
        <div class="print-cell label">申请日期</div>
        <div class="print-cell">${esc(app.submitted_at || app.created_at || '').slice(0, 10)}</div>
        <div class="print-cell label">备注</div>
        <div class="print-cell span3">${esc(app.remark || '')}</div>
      </div>
      <div class="print-note">${esc(settings.noteText || '')}</div>
    </section>
  `
}

function renderReimbursementPage(app) {
  const settings = settingsFor(app)
  return `
    <section class="print-page a4">
      <div class="print-title">${esc(settings.reimbursementTitle || '差旅费报销单')}</div>
      <div class="print-meta">
        <div class="print-cell label">出差人员姓名</div>
        <div class="print-cell">${esc(app.applicant_name)}</div>
        <div class="print-cell label">填报日期</div>
        <div class="print-cell">${esc(new Date().toISOString().slice(0, 10))}</div>
        <div class="print-cell label">工作单位</div>
        <div class="print-cell span3">${esc(app.unit_name)}</div>
        <div class="print-cell label">申请编号</div>
        <div class="print-cell">${esc(app.application_no)}</div>
        <div class="print-cell label">附件</div>
        <div class="print-cell">${app.attachments?.length || 0} 张</div>
      </div>
      <table class="print-table">
        <thead>
          <tr>
            <th>月日</th>
            <th>起点</th>
            <th>讫点</th>
            <th>事由</th>
            <th>天数</th>
            <th>补助</th>
            <th>交通</th>
            <th>住宿</th>
            <th>市内交通</th>
            <th>其他</th>
            <th>金额</th>
          </tr>
        </thead>
        <tbody>
          ${app.lines.map((line) => reimbursementLineHtml(line)).join('')}
          <tr>
            <td colspan="4">小计</td>
            <td class="amount">${yuan(app.total_days)}</td>
            <td colspan="5"></td>
            <td class="amount">${yuan(app.total_amount)}</td>
          </tr>
        </tbody>
      </table>
      <div class="print-footer">
        <div>批准人意见：</div>
        <div>报销经手人：${esc(settings.handlerName || '')}</div>
      </div>
      <div class="print-note">合计：${yuan(app.total_amount)} 元；记账科目：${esc(settings.reimbursementSubject || '差旅费')}</div>
    </section>
  `
}

function reimbursementLineHtml(line) {
  const other = Number(line.meal_allowance || 0) + Number(line.insurance_fee || 0) + Number(line.ticket_fee || 0)
  return `
    <tr>
      <td>${esc((line.travel_date || '').slice(5))}</td>
      <td>${esc(line.start_place)}</td>
      <td>${esc(line.end_place)}</td>
      <td>${esc(line.purpose)}</td>
      <td class="amount">${yuan(line.days)}</td>
      <td class="amount">${yuan(line.allowance_amount)}</td>
      <td class="amount">${yuan(line.transport_fee)}</td>
      <td class="amount">${yuan(line.hotel_fee)}</td>
      <td class="amount">${yuan(line.city_transport_fee)}</td>
      <td class="amount">${yuan(other)}</td>
      <td class="amount">${yuan(line.line_amount)}</td>
    </tr>
  `
}

function renderPages(applications) {
  const pages = []
  for (const app of applications) {
    if (type === 'approval' || type === 'both') {
      app.lines.forEach((line, index) => pages.push(renderApprovalPage(app, line, index)))
    }
    if (type === 'reimbursement' || type === 'both') {
      pages.push(renderReimbursementPage(app))
    }
  }
  return `<div class="print-pages">${pages.join('')}</div>`
}

function summarize(applications) {
  return {
    appCount: applications.length,
    approvalCount: type === 'reimbursement' ? 0 : applications.reduce((sum, app) => sum + app.lines.length, 0),
    reimbursementCount: type === 'approval' ? 0 : applications.length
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
