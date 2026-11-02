import { expect, it } from 'vitest'
import fixture from '../fixtures/travel-template-layout.json'
import { emptyTravelTemplates, parseTravelTemplates, moveTemplateField } from '../../src/renderer/src/reimbursement/modules/reimbursement/views/travelTemplateLayout'

it('TRAVEL-TEMPLATE-20261102: 四张模板独立、旧设置没有模板时保持默认', () => {
  const defaults = parseTravelTemplates(undefined)
  expect(Object.keys(defaults.forms)).toHaveLength(4)
  defaults.forms.approval.fields.a = {x:1,y:1,fontPt:null,widthMm:null,align:'original'}
  expect(defaults.forms.reimbursement.fields).toEqual({})
  expect(emptyTravelTemplates().forms.approval.fields).toEqual({})
})
it('TRAVEL-TEMPLATE-20261102: 保存重读保留位置，不改变其他模板', () => {
  const parsed = parseTravelTemplates(JSON.parse(JSON.stringify(fixture)))
  expect(parsed).toEqual(fixture)
  const changed = moveTemplateField(parsed.forms.approval.fields['table:1/tbody:1/tr:1/td:2'], 2.5, 10)
  expect(changed).toMatchObject({x:5.5,y:8,fontPt:11,widthMm:40})
  expect(parsed.forms.approval.fields['table:1/tbody:1/tr:1/td:2'].x).toBe(3)
})
it.each([NaN, Infinity, 51, '10mm'])( 'TRAVEL-TEMPLATE-20261102: 拒绝无效位移 %s，不生成任意CSS', x => {
  const value = structuredClone(fixture)
  Object.assign(value.forms.approval.fields['table:1/tbody:1/tr:1/td:2'], {x})
  expect(() => parseTravelTemplates(value)).toThrow()
})
it('TRAVEL-TEMPLATE-20261102: 不接收脚本底图、任意选择器或未知版本', () => {
  expect(() => parseTravelTemplates({...fixture,version:2})).toThrow()
  expect(() => parseTravelTemplates({...fixture,forms:{...fixture.forms,approval:{fields:{},background:'javascript:alert(1)'}}})).toThrow()
  expect(() => parseTravelTemplates({...fixture,forms:{...fixture.forms,approval:{fields:{'body *':{x:0,y:0}}}}})).toThrow()
})
