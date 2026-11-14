import {it,expect} from 'vitest'
import {registrationFixture} from '../fixtures/invoiceRegistration'
import {validateRegistration,registrationDuplicateKey,shouldReplaceInvoiceSubjectSummary,defaultInvoiceSubjectSummary} from '../../src/shared/invoiceRegistration'
it('R-INVOICE-REG-20261114: 支付金额独立、日期规范、账号文本和必填校验',()=>{
 const input={...registrationFixture(),issue_date:'20261101',total_amount:100}
 expect(validateRegistration(input)).toMatchObject({pay_amount:70,total_amount:100,issue_date:'2026-11-01',payee_account:'001234'})
 for(const bad of [{pay_amount:0},{pay_amount:-1},{pay_amount:1.001},{payee_account:123},{issue_date:'20260230'},{summary:''},{account_subject:''},{payee_name:''}])expect(()=>validateRegistration({...input,...bad})).toThrow()
 expect(()=>validateRegistration({...input,payee_type:'advance',reimburser_name:'另一虚构人员'})).toThrow('一致')
})
it('R-INVOICE-REG-20261114: 科目默认摘要跟随，手工摘要保留，查重不依赖科目',()=>{
 expect(shouldReplaceInvoiceSubjectSummary('','', '办公费')).toBe(true)
 expect(shouldReplaceInvoiceSubjectSummary('购办公用品','办公费','维修费','购办公用品')).toBe(true)
 expect(shouldReplaceInvoiceSubjectSummary('支付办公费','办公费','维修费')).toBe(true)
 expect(shouldReplaceInvoiceSubjectSummary('人工填写具体事项','办公费','维修费','购办公用品')).toBe(false)
 expect(defaultInvoiceSubjectSummary('维修费')).toBe('支付维修费')
 expect(registrationDuplicateKey(registrationFixture())).toBe(registrationDuplicateKey({...registrationFixture(),account_subject:'维修费'}))
})
