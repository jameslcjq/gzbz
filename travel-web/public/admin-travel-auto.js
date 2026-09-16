;(function () {
  const policy = window.TravelPolicy
  if (!policy) return

  function money(value) {
    const n = Number(value || 0)
    return Number.isFinite(n) ? n.toFixed(2) : '0.00'
  }

  function esc(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;')
  }

  function addDays(dateText, days) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateText || ''))
    if (!m) return dateText || ''
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    d.setUTCDate(d.getUTCDate() + Math.max(0, Number(days || 0)))
    return d.toISOString().slice(0, 10)
  }

  function read(row, name) {
    return row.querySelector(`[name="${name}"]`)?.value || ''
  }

  function num(row, name) {
    const n = Number(read(row, name) || 0)
    return Number.isFinite(n) ? n : 0
  }

  function checked(row, name) {
    return Boolean(row.querySelector(`[name="${name}"]`)?.checked)
  }

  function hidden(name, value) {
    return `<input type="hidden" name="${name}" value="${esc(value)}">`
  }

  function rowResult(row, refreshHotelNights = false) {
    const startDate = read(row, 'start_date') || read(row, 'travel_date')
    const endDate = read(row, 'end_date') || startDate
    const nightsInput = row.querySelector('[name="hotel_nights"]')
    const suggestedNights = policy.defaultHotelNights(startDate, endDate)
    if (nightsInput && (refreshHotelNights || nightsInput.dataset.touched !== '1')) {
      nightsInput.value = String(suggestedNights)
    }
    return policy.calculate({
      startDate,
      endDate,
      startPlace: read(row, 'start_place'),
      endPlace: read(row, 'end_place'),
      hotelNights: nightsInput ? nightsInput.value : suggestedNights,
      hotelActual: read(row, 'hotel_fee'),
      unitVehicleProvided: checked(row, 'unit_vehicle_provided'),
      officialReception: checked(row, 'official_reception')
    })
  }

  function syncLegacyFields(row, result) {
    const set = (name, value) => {
      const input = row.querySelector(`[name="${name}"]`)
      if (input) input.value = value == null ? '' : String(value)
    }
    set('travel_date', read(row, 'start_date'))
    set('days', result.days)
    set('allowance_standard', 0)
    set('meal_allowance', result.mealTotal)
    set('city_transport_fee', result.cityTransportTotal)
  }

  function ruleText(result) {
    let hotel = '住宿限额：未匹配，请人工审核'
    let cls = ''
    if (result.hotelDailyLimit !== null) {
      hotel = `住宿 ${money(result.hotelDailyLimit)}元/晚 × ${result.hotelNights}晚 = 限额${money(result.hotelLimit)}元`
      if (result.hotelPeak) hotel += '（旺季）'
      if (result.hotelActual > 0) {
        if (result.hotelOverLimit) {
          hotel += `；实际${money(result.hotelActual)}元，超标${money(result.hotelExcess)}元`
          cls = 'auto-rule-warn'
        } else {
          hotel += `；实际${money(result.hotelActual)}元，未超标`
          cls = 'auto-rule-ok'
        }
      }
    }
    return {
      cls,
      html: `<div class="auto-rule ${cls}"><strong>${esc(result.scope.label)}</strong><br>` +
        `出差${result.days}天；伙食${money(result.mealDaily)}元/天，共${money(result.mealTotal)}元；` +
        `市内交通${money(result.cityTransportDaily)}元/天，共${money(result.cityTransportTotal)}元<br>${esc(hotel)}</div>`
    }
  }

  function recalcRow(row, refreshHotelNights = false) {
    if (!row.dataset.autoPolicyRow) return
    const result = rowResult(row, refreshHotelNights)
    syncLegacyFields(row, result)
    const box = row.querySelector('.auto-rule-cell')
    if (box) box.innerHTML = ruleText(result).html
    return result
  }

  function upgradeRow(row, readOnly) {
    if (row.dataset.autoPolicyRow) return

    const travelDate = read(row, 'travel_date') || new Date().toISOString().slice(0, 10)
    const legacyDays = Math.max(1, num(row, 'days') || 1)
    const startDate = travelDate
    const endDate = addDays(startDate, legacyDays - 1)
    const startPlace = read(row, 'start_place')
    const endPlace = read(row, 'end_place')
    const purpose = read(row, 'purpose')
    const transportFee = num(row, 'transport_fee')
    const hotelFee = num(row, 'hotel_fee')
    const insuranceFee = num(row, 'insurance_fee')
    const ticketFee = num(row, 'ticket_fee')
    const savedMeal = num(row, 'meal_allowance')
    const savedCity = num(row, 'city_transport_fee')
    const disabled = readOnly ? 'disabled' : ''

    const basic = policy.calculate({
      startDate,
      endDate,
      startPlace,
      endPlace,
      hotelNights: Math.max(0, legacyDays - 1),
      hotelActual: hotelFee,
      unitVehicleProvided: false,
      officialReception: false
    })
    const inferReception = basic.mealTotal > 0 && savedMeal === 0
    const inferVehicle = basic.cityTransportTotal > 0 && savedCity === 0

    row.dataset.autoPolicyRow = '1'
    row.innerHTML = `
      <td>
        <input name="start_date" type="date" value="${esc(startDate)}" ${disabled}>
        ${hidden('travel_date', travelDate)}
        ${hidden('days', legacyDays)}
        ${hidden('allowance_standard', 0)}
        ${hidden('meal_allowance', savedMeal)}
        ${hidden('city_transport_fee', savedCity)}
      </td>
      <td><input name="end_date" type="date" value="${esc(endDate)}" ${disabled}></td>
      <td><input name="start_place" value="${esc(startPlace)}" placeholder="如：沭阳县桑墟镇" required ${disabled}></td>
      <td><input name="end_place" value="${esc(endPlace)}" placeholder="如：南京市鼓楼区" required ${disabled}></td>
      <td><input class="purpose-input" name="purpose" value="${esc(purpose)}" required ${disabled}></td>
      <td><input name="hotel_nights" type="number" min="0" step="1" value="${Math.max(0, legacyDays - 1)}" ${disabled}></td>
      <td><input name="transport_fee" type="number" min="0" step="0.01" value="${esc(transportFee || '')}" ${disabled}></td>
      <td><input name="hotel_fee" type="number" min="0" step="0.01" value="${esc(hotelFee || '')}" ${disabled}></td>
      <td><input name="insurance_fee" type="number" min="0" step="0.01" value="${esc(insuranceFee || '')}" ${disabled}></td>
      <td><input name="ticket_fee" type="number" min="0" step="0.01" value="${esc(ticketFee || '')}" ${disabled}></td>
      <td class="auto-check"><label><input name="unit_vehicle_provided" type="checkbox" ${inferVehicle ? 'checked' : ''} ${disabled}>单位派车</label></td>
      <td class="auto-check"><label><input name="official_reception" type="checkbox" ${inferReception ? 'checked' : ''} ${disabled}>公务接待</label></td>
      <td class="auto-rule-cell"></td>
      <td>${readOnly ? '' : '<button type="button" class="danger" data-remove-line>删除</button>'}</td>
    `

    const nights = row.querySelector('[name="hotel_nights"]')
    nights?.addEventListener('input', () => { nights.dataset.touched = '1' })
    recalcRow(row)
  }

  function updateSummary(modal) {
    const rows = [...modal.querySelectorAll('#lineRows tr')].filter((row) => row.dataset.autoPolicyRow)
    const results = rows.map((row) => recalcRow(row)).filter(Boolean)
    const totalDays = results.reduce((sum, r) => sum + Number(r.days || 0), 0)
    const total = rows.reduce((sum, row) => sum +
      num(row, 'transport_fee') +
      num(row, 'hotel_fee') +
      num(row, 'meal_allowance') +
      num(row, 'city_transport_fee') +
      num(row, 'insurance_fee') +
      num(row, 'ticket_fee'), 0)
    const summary = modal.querySelector('#formSummary')
    if (summary) summary.innerHTML = `
      <span>明细：<strong>${rows.length}</strong> 条</span>
      <span>合计天数：<strong>${money(totalDays)}</strong></span>
      <span>合计金额：<strong>${money(total)}</strong> 元</span>
    `
  }

  function upgradeModal(modal) {
    if (!modal || modal.dataset.autoPolicyModal === '1') return
    const form = modal.querySelector('#applicationForm')
    const tbody = modal.querySelector('#lineRows')
    const table = modal.querySelector('.lines-table')
    if (!form || !tbody || !table) return

    modal.dataset.autoPolicyModal = '1'
    const readOnly = !form.querySelector('button[type="submit"]')

    const head = table.querySelector('thead tr')
    if (head) head.innerHTML = `
      <th>起始日期</th><th>结束日期</th><th>起点</th><th>讫点</th><th>事由</th>
      <th>住宿晚数</th><th>城市间交通</th><th>住宿</th><th>保险</th><th>订退票</th>
      <th>派车</th><th>接待</th><th>系统自动判断</th><th>操作</th>
    `

    tbody.querySelectorAll('tr').forEach((row) => upgradeRow(row, readOnly))

    const rowObserver = new MutationObserver(() => {
      tbody.querySelectorAll('tr').forEach((row) => upgradeRow(row, readOnly))
      updateSummary(modal)
    })
    rowObserver.observe(tbody, { childList: true })

    table.addEventListener('input', (event) => {
      const row = event.target.closest('tr')
      if (!row?.dataset.autoPolicyRow) return
      const refreshNights = event.target.name === 'start_date' || event.target.name === 'end_date'
      if (refreshNights) {
        const nights = row.querySelector('[name="hotel_nights"]')
        if (nights) nights.dataset.touched = '0'
      }
      recalcRow(row, refreshNights)
      updateSummary(modal)
    })
    table.addEventListener('change', (event) => {
      const row = event.target.closest('tr')
      if (!row?.dataset.autoPolicyRow) return
      recalcRow(row)
      updateSummary(modal)
    })
    table.addEventListener('click', (event) => {
      const button = event.target.closest('[data-remove-line]')
      if (!button) return
      event.preventDefault()
      event.stopPropagation()
      const rows = tbody.querySelectorAll('tr')
      if (rows.length <= 1) {
        if (typeof window.toast === 'function') window.toast('至少保留一条明细')
        return
      }
      button.closest('tr')?.remove()
      updateSummary(modal)
    }, true)

    const note = document.createElement('div')
    note.className = 'muted auto-policy-note'
    note.textContent = '伙食补助、市内交通补助和住宿限额由系统根据起止日期、起止地点自动判断；住宿费和城市间交通费按实际填写。'
    table.parentElement?.insertAdjacentElement('afterend', note)
    updateSummary(modal)
  }

  const style = document.createElement('style')
  style.textContent = `
    .lines-table .auto-check { min-width: 78px; white-space: nowrap; }
    .lines-table .auto-check label { display:flex; gap:4px; align-items:center; }
    .lines-table .auto-rule-cell { min-width: 260px; white-space: normal; line-height:1.55; }
    .auto-rule { font-size:12px; color:var(--muted, #64748b); }
    .auto-rule strong { color:inherit; }
    .auto-rule-ok { color:#16794b; }
    .auto-rule-warn { color:#b42318; font-weight:600; }
    .auto-policy-note { margin-top:10px; }
  `
  document.head.appendChild(style)

  const observer = new MutationObserver(() => {
    document.querySelectorAll('.modal-backdrop').forEach(upgradeModal)
  })
  observer.observe(document.body, { childList: true, subtree: true })
  document.querySelectorAll('.modal-backdrop').forEach(upgradeModal)
})()
