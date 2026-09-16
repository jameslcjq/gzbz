const publicState = {
  loading: true,
  error: '',
  school: null,
  settings: {},
  lines: [],
  submitted: null,
  toastTimer: null
}

const publicApp = document.getElementById('publicApp')
const publicParams = new URLSearchParams(window.location.search)
const publicSlug = publicParams.get('s') || publicParams.get('school') || ''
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

function todayInputValue() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function n(value) {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

function yuan(value) {
  return n(value).toFixed(2)
}

function toast(message) {
  clearTimeout(publicState.toastTimer)
  let node = document.querySelector('.toast')
  if (!node) {
    node = document.createElement('div')
    node.className = 'toast'
    document.body.appendChild(node)
  }
  node.textContent = message
  publicState.toastTimer = setTimeout(() => node.remove(), 3200)
}

async function api(path, options = {}) {
  const res = await fetch(appUrl(path), {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  })
  const data = await res.json().catch(() => ({ success: false, error: '服务响应异常' }))
  if (!res.ok || data.success === false) throw new Error(data.error || `请求失败：${res.status}`)
  return data.data
}

function defaultLine() {
  return {
    travel_date: todayInputValue(),
    start_place: '',
    end_place: '',
    purpose: '',
    days: '1',
    allowance_standard: publicState.settings.defaultAllowanceStandard || '40',
    transport_fee: '',
    hotel_fee: '',
    meal_allowance: '',
    city_transport_fee: '',
    insurance_fee: '',
    ticket_fee: ''
  }
}

function lineAmount(line) {
  const allowance = n(line.days || 0) * n(line.allowance_standard || 0)
  return allowance +
    n(line.transport_fee) +
    n(line.hotel_fee) +
    n(line.meal_allowance) +
    n(line.city_transport_fee) +
    n(line.insurance_fee) +
    n(line.ticket_fee)
}

function readInput(root, name) {
  return root.querySelector(`[name="${name}"]`)?.value || ''
}

function currentLinesFromDom() {
  return [...document.querySelectorAll('.public-line')].map((row) => ({
    travel_date: readInput(row, 'travel_date'),
    start_place: readInput(row, 'start_place'),
    end_place: readInput(row, 'end_place'),
    purpose: readInput(row, 'purpose'),
    days: readInput(row, 'days'),
    allowance_standard: readInput(row, 'allowance_standard'),
    transport_fee: readInput(row, 'transport_fee'),
    hotel_fee: readInput(row, 'hotel_fee'),
    meal_allowance: readInput(row, 'meal_allowance'),
    city_transport_fee: readInput(row, 'city_transport_fee'),
    insurance_fee: readInput(row, 'insurance_fee'),
    ticket_fee: readInput(row, 'ticket_fee')
  }))
}

function updatePublicTotals() {
  const lines = currentLinesFromDom()
  const totalDays = lines.reduce((sum, line) => sum + n(line.days), 0)
  const totalAmount = lines.reduce((sum, line) => sum + lineAmount(line), 0)
  const daysNode = document.querySelector('.public-total-days')
  const amountNode = document.querySelector('.public-total-amount')
  if (daysNode) daysNode.textContent = yuan(totalDays)
  if (amountNode) amountNode.textContent = yuan(totalAmount)
}

function render() {
  if (publicState.loading) {
    publicApp.innerHTML = publicShell('<div class="panel modal-body empty">正在打开填报页</div>')
    return
  }
  if (publicState.error) {
    publicApp.innerHTML = publicShell(`<div class="panel modal-body empty">${esc(publicState.error)}</div>`)
    return
  }
  if (publicState.submitted) {
    publicApp.innerHTML = successHtml()
    bindSuccess()
    return
  }
  publicApp.innerHTML = formHtml()
  bindForm()
  updatePublicTotals()
}

function publicShell(content) {
  return `
    <main class="public-shell">
      <header class="public-header">
        <div>
          <div class="public-title">差旅登记扫码填报</div>
          <div class="public-school">${esc(publicState.school?.school_name || '')}</div>
        </div>
      </header>
      ${content}
    </main>
  `
}

function formHtml() {
  return publicShell(`
    <form id="publicTravelForm" class="panel modal-body">
      <div class="section-title">登记信息</div>
      <div class="form-grid">
        <label class="wide">工作单位<input value="${esc(publicState.school.school_name)}" disabled></label>
        <label>出差人<input name="applicant_name" required autocomplete="name"></label>
        <label>部门<input name="department"></label>
        <label>交通工具<input name="transport" value="${esc(publicState.settings.defaultTransport || '')}"></label>
        <label class="full">备注<textarea name="remark"></textarea></label>
      </div>
      <div class="section-title">
        <span>出差明细</span>
        <button type="button" id="addPublicLine">新增明细</button>
      </div>
      <div class="public-lines">
        ${publicState.lines.map((line, index) => publicLineHtml(line, index)).join('')}
      </div>
      <div class="summary-strip">
        <span>合计天数：<strong class="public-total-days">0.00</strong></span>
        <span>预计金额：<strong class="public-total-amount">0.00</strong></span>
      </div>
      <div class="modal-footer">
        <button class="primary" id="submitPublicForm" type="submit">提交登记</button>
      </div>
    </form>
  `)
}

function publicLineHtml(line, index) {
  return `
    <section class="public-line" data-index="${index}">
      <div class="public-line-head">
        <strong>明细 ${index + 1}</strong>
        ${publicState.lines.length > 1 ? `<button class="danger" type="button" data-remove-line="${index}">删除</button>` : ''}
      </div>
      <div class="form-grid">
        <label>出差日期<input type="date" name="travel_date" value="${esc(line.travel_date)}" required></label>
        <label>起点<input name="start_place" value="${esc(line.start_place)}" required></label>
        <label>讫点<input name="end_place" value="${esc(line.end_place)}" required></label>
        <label class="wide">事由<input name="purpose" value="${esc(line.purpose)}" required></label>
        <label>天数<input type="number" min="0.5" step="0.5" name="days" value="${esc(line.days)}" required></label>
        <label>补助标准<input type="number" min="0" step="0.01" name="allowance_standard" value="${esc(line.allowance_standard)}"></label>
        <label>交通费<input type="number" min="0" step="0.01" name="transport_fee" value="${esc(line.transport_fee)}"></label>
        <label>住宿费<input type="number" min="0" step="0.01" name="hotel_fee" value="${esc(line.hotel_fee)}"></label>
        <label>伙食补助<input type="number" min="0" step="0.01" name="meal_allowance" value="${esc(line.meal_allowance)}"></label>
        <label>市内交通<input type="number" min="0" step="0.01" name="city_transport_fee" value="${esc(line.city_transport_fee)}"></label>
        <label>保险费<input type="number" min="0" step="0.01" name="insurance_fee" value="${esc(line.insurance_fee)}"></label>
        <label>票务费<input type="number" min="0" step="0.01" name="ticket_fee" value="${esc(line.ticket_fee)}"></label>
      </div>
    </section>
  `
}

function successHtml() {
  const app = publicState.submitted
  return publicShell(`
    <div class="panel modal-body public-result">
      <div class="section-title">已登记</div>
      <div class="public-result-no">${esc(app.application_no)}</div>
      <div class="muted">${esc(publicState.school.school_name)} · ${esc(app.applicant_name)} · ${yuan(app.total_amount)} 元</div>
      <div class="modal-footer">
        <button type="button" id="newPublicForm">继续填报</button>
      </div>
    </div>
  `)
}

function bindForm() {
  document.getElementById('publicTravelForm').addEventListener('submit', submitPublicForm)
  document.getElementById('addPublicLine').addEventListener('click', () => {
    publicState.lines = currentLinesFromDom()
    publicState.lines.push(defaultLine())
    render()
  })
  document.querySelectorAll('[data-remove-line]').forEach((button) => {
    button.addEventListener('click', () => {
      const removeIndex = Number(button.dataset.removeLine)
      publicState.lines = currentLinesFromDom().filter((_, index) => index !== removeIndex)
      if (!publicState.lines.length) publicState.lines = [defaultLine()]
      render()
    })
  })
  document.querySelectorAll('.public-line input').forEach((input) => {
    input.addEventListener('input', updatePublicTotals)
  })
}

function bindSuccess() {
  document.getElementById('newPublicForm').addEventListener('click', () => {
    publicState.submitted = null
    publicState.lines = [defaultLine()]
    render()
  })
}

async function submitPublicForm(event) {
  event.preventDefault()
  const form = new FormData(event.currentTarget)
  const submitButton = document.getElementById('submitPublicForm')
  submitButton.disabled = true
  try {
    publicState.submitted = await api('/api/public/applications', {
      method: 'POST',
      body: JSON.stringify({
        school_slug: publicSlug,
        unit_name: publicState.school.school_name,
        applicant_name: form.get('applicant_name'),
        department: form.get('department'),
        transport: form.get('transport'),
        remark: form.get('remark'),
        lines: currentLinesFromDom()
      })
    })
    render()
  } catch (error) {
    submitButton.disabled = false
    toast(error.message)
  }
}

async function initPublicForm() {
  if (!publicSlug) {
    publicState.loading = false
    publicState.error = '二维码地址缺少学校信息'
    render()
    return
  }
  try {
    const data = await api(`/api/public/schools/${encodeURIComponent(publicSlug)}`)
    publicState.school = data.school
    publicState.settings = data.settings || {}
    publicState.lines = [defaultLine()]
  } catch (error) {
    publicState.error = error.message
  } finally {
    publicState.loading = false
    render()
  }
}

initPublicForm()
