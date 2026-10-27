import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { travelDateParts } from '../../src/shared/travelSchoolForms'
import {
  lastPlaceSegment, printedAmount as amt, printedValue as v,
  printedValueFit as vFit, toFiniteNumber as numVal
} from '../../src/shared/travelFormPrimitives'

const policy = createRequire(import.meta.url)('../../../travel-web/public/travel-policy.js')
const source = (file: string) => readFileSync(resolve(file), 'utf8')

// Run the existing form/print functions with a small browser boundary. Business
// calculations and generated input/print markup always come from the real source.
function functions(text: string, names: string[], bindings: Record<string, unknown>, variables: string[] = []) {
  const ast = ts.createSourceFile('travel-form.ts', text, ts.ScriptTarget.Latest, true)
  const declarations: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name && names.includes(node.name.text)) declarations.push(node.getText(ast))
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && variables.includes(node.name.text)) {
      declarations.push(`const ${node.getText(ast)};`)
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  expect(declarations).toHaveLength(names.length + variables.length)
  const js = ts.transpileModule(declarations.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(bindings), `${js}; return { ${names.join(', ')} };`)(...Object.values(bindings))
}

type Input = { value: string; checked: boolean; dataset: Record<string, string>; addEventListener: (event: string, fn: () => void) => void; dispatch: (event: string) => void }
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
      if (!attrs.name) continue
      const listeners = new Map<string, () => void>()
      this.inputs.set(attrs.name, {
        value: attrs.value || '', checked: /\bchecked\b/.test(match[0]),
        dataset: attrs['data-touched'] ? { touched: attrs['data-touched'] } : {},
        addEventListener: (event, fn) => listeners.set(event, fn), dispatch: event => listeners.get(event)?.()
      })
    }
  }
  querySelector(selector: string): any {
    if (selector === '.auto-rule-cell') return this.rule
    return this.inputs.get(/name="([^"]+)"/.exec(selector)?.[1] || '') || null
  }
}

const documentBoundary = { querySelector: () => ({ value: '1' }) }
const publicForm = functions(source('../travel-web/public/public-form.js'), [
  'n', 'yuan', 'readInput', 'readChecked', 'readTravelerCount', 'isManual', 'syncAutoAmounts', 'calcRow', 'lineFromRow'
], { policy, document: documentBoundary })
const adminForm = functions(source('../travel-web/public/app.js'), ['esc', 'lineRowHtml', 'numberInput', 'collectApplicationForm'], {
  state: { selectedSchoolId: 1, settings: {} },
  FormData: class { get(key: string) { return key === 'traveler_count' ? '1' : '测试填写' } }
})
const adminAuto = functions(source('../travel-web/public/admin-travel-auto.js'), [
  'money', 'esc', 'addDays', 'read', 'num', 'readTravelerCount', 'checked', 'hidden', 'rowResult',
  'isManual', 'syncLegacyFields', 'ruleText', 'recalcRow', 'upgradeRow'
], { policy, document: documentBoundary })
const component = source('src/renderer/src/reimbursement/modules/reimbursement/views/TravelReimbursementDocuments.vue')
const printer = functions(component.slice(component.indexOf('>') + 1, component.indexOf('</script>')), [
  'travelerCountOf', 'datePartsOf', 'lodgingNights', 'bxLineRow'
], { lastPlaceSegment, amt, v, vFit, numVal, travelDateParts }, ['SP_FIT'])

const baseLine = { travel_date: '2026-01-01', days: 3, start_place: '沭阳县', end_place: '南京市', purpose: '测试培训', hotel_fee: 120 }
function printedNights(line: object): string {
  const html = printer.bxLineRow({ app: { traveler_count: 1 }, line })
  const cell = /<td class="bx-c-hotel-days">([\s\S]*?)<\/td>/.exec(html)
  expect(cell).not.toBeNull()
  return cell![1].replace(/<[^>]*>/g, '')
}

describe('R-GZ-20261017-09 hotel nights form and print fidelity', () => {
  it.each([0, 1, 2])('public manual %s nights reach the submitted payload', nights => {
    const fields = { start_date: '2026-01-01', end_date: '2026-01-03', start_place: '沭阳县', end_place: '南京市',
      hotel_nights: nights, hotel_fee: 120, meal_allowance: 0, city_transport_fee: 0 }
    const row = new Row(Object.entries(fields).map(([name, value]) => `<input name="${name}" value="${value}" data-touched="1">`).join(''))
    const line = publicForm.lineFromRow(row)
    expect(line.hotel_nights).toBe(nights)
    expect(line.days).toBe(3)
    expect(Number(line.hotel_fee)).toBe(120)
  })

  it.each([0, 1, 2])('admin reopen and save preserve %s stored nights', nights => {
    const row = new Row(adminForm.lineRowHtml({ ...baseLine, hotel_nights: nights }))
    adminAuto.upgradeRow(row, false)
    const payload = adminForm.collectApplicationForm({ querySelectorAll: () => [row] })
    expect(Number(payload.lines[0].hotel_nights)).toBe(nights)
    expect(payload.lines[0].hotel_fee).toBe(120)
    // Zero retains the existing overprint convention of an empty cell, rather than two nights.
    expect(printedNights({ ...baseLine, hotel_nights: Number(payload.lines[0].hotel_nights) })).toBe(nights ? String(nights) : '')
  })

  it('admin input changes are submitted and the explicit refill still restores the date default', () => {
    const row = new Row(adminForm.lineRowHtml(baseLine))
    adminAuto.upgradeRow(row, false)
    const input = row.querySelector('[name="hotel_nights"]') as Input
    input.value = '1'; input.dispatch('input')
    adminAuto.recalcRow(row)
    expect(Number(adminForm.collectApplicationForm({ querySelectorAll: () => [row] }).lines[0].hotel_nights)).toBe(1)
    adminAuto.recalcRow(row, true)
    expect(input.value).toBe('2')
  })

  it.each([undefined, null, ''])('old missing value %s prints the default while explicit zero stays zero', missing => {
    expect(printedNights({ ...baseLine, hotel_nights: missing })).toBe('2')
    expect(printedNights({ ...baseLine, hotel_nights: 0 })).toBe('')
    expect(printedNights({ ...baseLine, hotel_nights: 1 })).toBe('1')
    expect(printedNights({ ...baseLine, hotel_nights: 2 })).toBe('2')
  })
})
