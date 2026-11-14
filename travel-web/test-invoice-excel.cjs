const assert=require('node:assert/strict'),X=require('../app/node_modules/xlsx'),excel=require('./invoice-excel-source.cjs')
const school={school_code:'019052',school_name:'虚构学校'},fields={invoice_no:'发票号码',issue_date:'开票日期',total_amount:'价税合计',remark:'备注'},items=[{registration:{id:'fixture',invoice_no:'00123456789012345678',total_amount:100,remark:'=literal'},version:2,finance:{invoice_no:'00123456789012345678',total_amount:90,remark:'=literal'}}]
const bytes=excel.write(school,items,fields),data=excel.read(bytes,school,fields)
assert.equal(data.rows[0].values.invoice_no,'00123456789012345678');assert.equal(data.rows[0].values.total_amount,90);assert.equal(data.rows[0].values.remark,'=literal');assert.equal(data.rows[0].baseVersion,2)
assert.throws(()=>excel.read(bytes,{...school,school_code:'019124'},fields),/学校/)
const book=X.read(bytes,{type:'array'});book.Sheets['发票编辑'].C2={t:'n',v:123456789012345678};assert.throws(()=>excel.read(X.write(book,{type:'array',bookType:'xlsx'}),school,fields),/文本/)
book.Sheets['发票编辑'].C2={t:'s',v:'00123456789012345678'};book.Sheets['发票编辑'].E2={t:'n',v:90,f:'100-10'};assert.throws(()=>excel.read(X.write(book,{type:'array',bookType:'xlsx'}),school,fields),/公式/)
console.log('PASS: invoice workbook original/result distinction, IDs/versions, school, text precision and formula rejection')
const extended={...fields,pay_amount:'支付金额',payee_account:'银行账号',summary:'摘要'},registered=[{registration:{id:'registration',invoice_no:'',total_amount:100,pay_amount:70,payee_account:'001234',summary:'手工摘要'},version:1}]
const registrationBytes=excel.write(school,registered,extended),registrationData=excel.read(registrationBytes,school,extended)
assert.equal(registrationData.rows[0].values.pay_amount,70);assert.equal(registrationData.rows[0].values.total_amount,100);assert.equal(registrationData.rows[0].values.payee_account,'001234');assert.equal(registrationData.rows[0].values.summary,'手工摘要')
const numericBank=X.read(registrationBytes,{type:'array'}),bankCol=2+Object.keys(extended).indexOf('payee_account');numericBank.Sheets['发票编辑'][X.utils.encode_cell({r:1,c:bankCol})]={t:'n',v:1234};assert.throws(()=>excel.read(X.write(numericBank,{type:'array',bookType:'xlsx'}),school,extended),/文本/)
console.log('PASS: independent payment, bank leading zero, manual summary and numeric-account rejection')
