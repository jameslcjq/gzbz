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
const policy = window.TravelPolicy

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
  const today = todayInputValue()
  return {
    start_date: today,
    end_date: today,
    start_place: '',
    end_place: '',
    purpose: '',
    hotel_nights: '0',
    hotel_nights_touched: false,
    transport_fee: '',
    hotel_fee: '',
    insurance_fee: '',
    ticket_fee: '',
    unit_vehicle_provided: false,
    official_reception: false
  }
}

function readInput(root, name) {
  return root.querySelector(`[name="${name}"]`)?.value || ''
}

function readChecked(root, name) {
  return Boolean(root.querySelector(`[name="${name}"]`)?.checked)
}

function calcRow(row) {
  if (!policy) return null
  const startDate = readInput(row, 'start_date')
  const endDate = readInput(row, 'end_date')
  const nightsInput = row.querySelector('[name="hotel_nights"]')
  const nightsTouched = nightsInput?.dataset.touched === '1'
  const suggestedNights = policy.defaultHotelNights(startDate, endDate)
  if (nightsInput && !nightsTouched) nightsInput.value = String(suggestedNights)

  return policy.calculate({
    startDate,
    endDate,
    startPlace: readInput(row, 'start_place'),
    endPlace: readInput(row, 'end_place'),
    hotelNights: nightsInput ? nightsInput.value : suggestedNights,
    hotelActual: readInput(row, 'hotel_fee'),
    unitVehicleProvided: readChecked(row, 'unit_vehicle_provided'),
    officialReception: readChecked(row, 'official_reception')
  })
}

function lineFromRow(row) {
  const result = calcRow(row) || {
    days: 0,
    mealTotal: 0,
    cityTransportTotal: 0,
    hotelNights: 0,
    hotelDailyLimit: null,
    hotelLimit: null,
    hotelExcess: null,
    hotelOverLimit: false,
    scope: { code: 'UNKNOWN', label: '待判断' },
    policyVersion: ''
  }
  return {
    // 兼容现有后端和打印：仍以起始日期写入 travel_date；days 保存完整自然天数。
    travel_date: readInput(row, 'start_date'),
    start_date: readInput(row, 'start_date'),
    end_date: readInput(row, 'end_date'),
    start_place: readInput(row, 'start_place'),
    end_place: readInput(row, 'end_place'),
    purpose: readInput(row, 'purpose'),
    days: result.days,
    allowance_standard: 0,
    transport_fee: readInput(row, 'transport_fee'),
    hotel_fee: readInput(row, 'hotel_fee'),
    meal_allowance: result.mealTotal,
    city_transport_fee: result.cityTransportTotal,
    insurance_fee: readInput(row, 'insurance_fee'),
    ticket_fee: readInput(row, 'ticket_fee'),
    hotel_nights: result.hotelNights,
    hotel_daily_limit: result.hotelDailyLimit,
    hotel_limit_amount: result.hotelLimit,
    hotel_excess_amount: result.hotelExcess,
    travel_scope: result.scope.code,
    unit_vehicle_provided: readChecked(row, 'unit_vehicle_provided'),
    official_reception: readChecked(row, 'official_reception'),
    policy_version: result.policyVersion
  }
}

function currentLinesFromDom() {
  return [...document.querySelectorAll('.public-line')].map(lineFromRow)
}

function lineAmount(line) {
  return n(line.transport_fee) +
    n(line.hotel_fee) +
    n(line.meal_allowance) +
    n(line.city_transport_fee) +
    n(line.insurance_fee) +
    n(line.ticket_fee)
}

function updateRuleSummary(row) {
  const result = calcRow(row)
  const box = row.querySelector('.travel-rule-summary')
  if (!box || !result) return

  let hotelText = '住宿：未匹配到住宿限额，请财务人工审核'
  let hotelClass = ''
  if (result.hotelDailyLimit !== null) {
    hotelText = `住宿：${yuan(result.hotelDailyLimit)}元/晚 × ${result.hotelNights}晚 = 限额${yuan(result.hotelLimit)}元`
    if (result.hotelPeak) hotelText += '（旺季标准）'
    if (result.hotelActual > 0) {
      hotelText += result.hotelOverLimit
        ? `；实际${yuan(result.hotelActual)}元，超标${yuan(result.hotelExcess)}元`
        : `；实际${yuan(result.hotelActual)}元，未超标`
      hotelClass = result.hotelOverLimit ? ' rule-warning' : ' rule-ok'
    }
  }

  box.className = `travel-rule-summary${hotelClass}`
  box.innerHTML = `
    <strong>${esc(result.scope.label)}</strong>
    <span>出差 ${result.days} 天</span>
    <span>伙食：${yuan(result.mealDaily)}元/天，合计 ${yuan(result.mealTotal)}元</span>
    <span>市内交通：${yuan(result.cityTransportDaily)}元/天，合计 ${yuan(result.cityTransportTotal)}元</span>
    <span>${esc(hotelText)}</span>
  `
}

function updatePublicTotals() {
  const rows = [...document.querySelectorAll('.public-line')]
  rows.forEach(updateRuleSummary)
  const lines = rows.map(lineFromRow)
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
      <div class="muted" style="margin-top:8px">伙食补助、市内交通补助和住宿限额按系统规则自动判断；住宿费、城市间交通费等按实际填写。</div>
      <div class="modal-footer">
        <button class="primary" id="submitPublicForm" type="submit">提交登记</button>
      </div>
    </form>
  `)
}

function publicLineHtml(line, index) {
  const startDate = line.start_date || line.travel_date || todayInputValue()
  const endDate = line.end_date || startDate
  const hotelNights = line.hotel_nights ?? policy?.defaultHotelNights(startDate, endDate) ?? 0
  return `
    <section class="public-line" data-index="${index}">
      <div class="public-line-head">
        <strong>明细 ${index + 1}</strong>
        ${publicState.lines.length > 1 ? `<button class="danger" type="button" data-remove-line="${index}">删除</button>` : ''}
      </div>
      <div class="form-grid">
        <label>起始日期<input type="date" name="start_date" value="${esc(startDate)}" required></label>
        <label>结束日期<input type="date" name="end_date" value="${esc(endDate)}" required></label>
        <label>起点<input name="start_place" value="${esc(line.start_place || '')}" placeholder="如：沭阳县桑墟镇" required></label>
        <label>讫点<input name="end_place" value="${esc(line.end_place || '')}" placeholder="如：南京市鼓楼区" required></label>
        <label class="wide">事由<input name="purpose" value="${esc(line.purpose || '')}" required></label>
        <label>住宿晚数<input type="number" min="0" step="1" name="hotel_nights" value="${esc(hotelNights)}"></label>
        <label>城市间交通费<input type="number" min="0" step="0.01" name="transport_fee" value="${esc(line.transport_fee || '')}"></label>
        <label>住宿费<input type="number" min="0" step="0.01" name="hotel_fee" value="${esc(line.hotel_fee || '')}"></label>
        <label>保险费<input type="number" min="0" step="0.01" name="insurance_fee" value="${esc(line.insurance_fee || '')}"></label>
        <label>票务费<input type="number" min="0" step="0.01" name="ticket_fee" value="${esc(line.ticket_fee || '')}"></label>
        <label class="check-field"><input type="checkbox" name="unit_vehicle_provided" ${line.unit_vehicle_provided ? 'checked' : ''}> 单位派车</label>
        <label class="check-field"><input type="checkbox" name="official_reception" ${line.official_reception ? 'checked' : ''}> 有公务接待</label>
      </div>
      <div class="travel-rule-summary"></div>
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
  document.querySelectorAll('.public-line').forEach((row) => {
    const nights = row.querySelector('[name="hotel_nights"]')
    nights?.addEventListener('input', () => {
      nights.dataset.touched = '1'
      updatePublicTotals()
    })
    row.querySelectorAll('input').forEach((input) => {
      if (input === nights) return
      input.addEventListener('input', updatePublicTotals)
      input.addEventListener('change', updatePublicTotals)
    })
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
  const lines = currentLinesFromDom()
  if (lines.some((line) => !line.days || line.days < 1)) {
    toast('请检查起始日期和结束日期')
    return
  }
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
        lines
      })
    })
    render()
  } catch (error) {
    submitButton.disabled = false
    toast(error.message)
  }
}

async function initPublicForm() {
  if (!policy) {
    publicState.loading = false
    publicState.error = '差旅规则加载失败，请刷新页面重试'
    render()
    return
  }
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
