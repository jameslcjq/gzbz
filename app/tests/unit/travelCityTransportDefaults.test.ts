import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/travel-city-transport-defaults.json'

const policy = createRequire(import.meta.url)('../../../travel-web/public/travel-policy.js')

// Exercise the real form functions and generated inputs; only the browser boundary is simulated.
function functions(file: string, names: string[], bindings: Record<string, unknown>) {
  const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const declarations: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name && names.includes(node.name.text)) declarations.push(node.getText(ast))
    ts.forEachChild(node, visit)
  }
  visit(ast)
  expect(declarations).toHaveLength(names.length)
  return new Function(...Object.keys(bindings), `${declarations.join('\n')}; return { ${names.join(', ')} };`)(...Object.values(bindings))
}

type Input = { value: string; checked: boolean; dataset: Record<string, string>; addEventListener: () => void }
class Row {
  dataset: Record<string, string> = {}
  private inputs = new Map<string, Input>()
  private markup = ''
  private rule = { innerHTML: '' }
  constructor(html: string) { this.innerHTML = html }
  get innerHTML() { return this.markup }
  set innerHTML(html: string) {
    this.markup = html
    this.inputs.clear()
    for (const match of html.matchAll(/<input\b[^>]*>/g)) {
      const attrs = Object.fromEntries([...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]))
      if (attrs.name) this.inputs.set(attrs.name, {
        value: attrs.value || '', checked: /\bchecked\b/.test(match[0]),
        dataset: { touched: attrs['data-touched'] || '0' }, addEventListener() {}
      })
    }
  }
  input(name: string) {
    const input = this.inputs.get(name)
    if (!input) throw new Error(`Missing form input: ${name}`)
    return input
  }
  querySelector(selector: string) {
    if (selector === '.auto-rule-cell') return this.rule
    return this.inputs.get(/name="([^"]+)"/.exec(selector)?.[1] || '') || null
  }
}

let travelerCount = 1
const documentBoundary = { querySelector: () => ({ value: String(travelerCount) }) }
const publicForm = functions('../travel-web/public/public-form.js', [
  'esc', 'todayInputValue', 'n', 'yuan', 'readInput', 'readChecked', 'readTravelerCount', 'isManual',
  'syncAutoAmounts', 'calcRow', 'lineFromRow', 'overLimitMessages', 'publicLineHtml'
], { policy, document: documentBoundary, publicState: { lines: [{}] } })
const adminForm = functions('../travel-web/public/app.js', ['esc', 'lineRowHtml', 'numberInput', 'collectApplicationForm'], {
  state: { selectedSchoolId: 1, settings: {} },
  FormData: class { get(key: string) { return key === 'traveler_count' ? String(travelerCount) : '脱敏测试' } }
})
const adminAuto = functions('../travel-web/public/admin-travel-auto.js', [
  'money', 'esc', 'addDays', 'read', 'num', 'readTravelerCount', 'checked', 'hidden', 'rowResult',
  'isManual', 'syncLegacyFields', 'ruleText', 'recalcRow', 'upgradeRow'
], { policy, document: documentBoundary })

function publicRow() {
  return new Row(publicForm.publicLineHtml({
    start_date: fixture.base.startDate, end_date: fixture.base.endDate,
    start_place: fixture.base.startPlace, end_place: fixture.base.endPlace,
    purpose: '脱敏测试', hotel_fee: fixture.base.hotelActual
  }, 0))
}
function savedAdminRow(city: number) {
  const row = new Row(adminForm.lineRowHtml({
    travel_date: fixture.base.startDate, days: 5,
    start_place: fixture.base.startPlace, end_place: fixture.base.endPlace,
    purpose: '脱敏测试', hotel_fee: fixture.base.hotelActual, hotel_nights: 4,
    meal_allowance: 500, city_transport_fee: city
  }))
  adminAuto.upgradeRow(row, false)
  return row
}
function adminLine(row: Row) {
  return adminForm.collectApplicationForm({ querySelectorAll: () => [row] }).lines[0]
}

beforeEach(() => { travelerCount = 1 })

describe('R-GZ-20261028-01 city transport defaults to outward and return days', () => {
  it.each(fixture.cases)('$name', test => {
    const result = policy.calculate({ ...fixture.base, ...test.input })
    expect(result.cityTransportTotal).toBe(test.city)
    expect(result.days).toBe(test.days)
    expect(result.mealTotal).toBe(test.meal)
    expect(result.hotelNights).toBe(test.nights)
    expect(result.hotelActual).toBe(fixture.base.hotelActual)
  })

  it('public submitted amount uses two days while the actual trip and lodging retain five days/four nights', () => {
    const row = publicRow()
    const line = publicForm.lineFromRow(row)
    expect(row.input('city_transport_fee').value).toBe('160.00')
    expect(line).toMatchObject({
      travel_date: fixture.base.startDate, end_date: fixture.base.endDate, days: 5,
      city_transport_fee: 160, city_manual: false, meal_allowance: 500, hotel_nights: 4, allowance_standard: 0
    })
  })

  it('admin new row follows date/place edits, including same-day return, without shortening the saved trip', () => {
    const row = new Row(adminForm.lineRowHtml({ travel_date: fixture.base.startDate, days: 1 }))
    adminAuto.upgradeRow(row, false)
    row.input('start_place').value = fixture.base.startPlace
    row.input('end_place').value = fixture.base.endPlace
    row.input('end_date').value = fixture.base.endDate
    adminAuto.recalcRow(row)
    expect(adminLine(row)).toMatchObject({ days: 5, city_transport_fee: 160, meal_allowance: 500, hotel_nights: '4', allowance_standard: 0 })
    row.input('end_date').value = fixture.base.startDate
    adminAuto.recalcRow(row)
    expect(adminLine(row)).toMatchObject({ days: 1, city_transport_fee: 80, meal_allowance: 100, hotel_nights: '0' })
  })

  it.each(fixture.manualAmounts)('public manual %s survives recalculation, rendering and submission', city => {
    const row = publicRow()
    publicForm.calcRow(row)
    row.input('city_transport_fee').value = String(city)
    row.input('city_transport_fee').dataset.touched = '1'
    row.input('end_date').value = fixture.base.startDate
    travelerCount = 2
    const payload = publicForm.lineFromRow(row)
    const reopened = new Row(publicForm.publicLineHtml(payload, 0))
    expect(publicForm.lineFromRow(reopened)).toMatchObject({ days: 1, city_transport_fee: city, city_manual: true })
  })

  it.each(fixture.manualAmounts)('admin reopen retains saved %s, including former full-trip defaults', city => {
    const row = savedAdminRow(city)
    expect(adminLine(row)).toMatchObject({ days: 5, city_transport_fee: city })
    row.input('city_transport_fee').dataset.touched = '1'
    row.input('end_date').value = fixture.base.startDate
    travelerCount = 2
    adminAuto.recalcRow(row)
    expect(adminLine(row)).toMatchObject({ days: 1, city_transport_fee: city })
  })

  it('clearing the manual flag for explicit refill restores the round-trip default', () => {
    const publicInputRow = publicRow()
    publicInputRow.input('city_transport_fee').value = '400'
    publicInputRow.input('city_transport_fee').dataset.touched = '1'
    expect(publicForm.lineFromRow(publicInputRow).city_transport_fee).toBe(400)
    publicInputRow.input('city_transport_fee').dataset.touched = '0'
    expect(publicForm.lineFromRow(publicInputRow).city_transport_fee).toBe(160)
    const adminInputRow = savedAdminRow(400)
    adminInputRow.input('city_transport_fee').dataset.touched = '0'
    adminAuto.recalcRow(adminInputRow)
    expect(adminLine(adminInputRow).city_transport_fee).toBe(160)
  })

  it.each(fixture.warningCases)('manual $amount / $travelerCount people / vehicle $unitVehicleProvided keeps full-trip warning=$warning', test => {
    travelerCount = test.travelerCount
    const row = publicRow()
    row.input('city_transport_fee').value = String(test.amount)
    row.input('city_transport_fee').dataset.touched = '1'
    row.input('unit_vehicle_provided').checked = test.unitVehicleProvided
    const result = publicForm.calcRow(row)
    expect(publicForm.overLimitMessages(row, result).some((message: string) => message.includes('市内交通费超标'))).toBe(test.warning)
    expect(adminAuto.ruleText(row, result).html.includes('市内交通费超标')).toBe(test.warning)
    expect(publicForm.lineFromRow(row).city_transport_fee).toBe(test.amount)
  })
})
