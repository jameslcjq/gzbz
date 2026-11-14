const assert=require('node:assert/strict'),XLSX=require('../app/node_modules/xlsx')
const excel=require('./hr-excel-source.cjs'),{hrTables,hrValues}=require('./hr-worksheet-rules.cjs')
const snapshot={schoolCode:'019052',schoolName:'虚构学校',generatedAt:'2026-11-13T00:00:00Z',rows:[{table:'人事信息',uid:'fixture:1',revision:3,updatedAt:'2026-11-13',updatedBy:'fixture',values:hrValues('人事信息',{姓名:'测试甲',身份证号码:'001234567890123456',工资卡卡号:'00012345678901234567',备注:'=SUM(A1:A2)'})}]}
const bytes=excel.write(snapshot,hrTables,'edit'),parsed=excel.read(bytes,hrTables)
assert.equal(parsed.schoolCode,'019052');assert.equal(parsed.rows[0].values['工资卡卡号'],'00012345678901234567');assert.equal(parsed.rows[0].values['备注'],'=SUM(A1:A2)');assert.equal(parsed.rows[0].revision,3);assert.equal(parsed.errors.length,0)
for(const purpose of ['report','query'])assert.throws(()=>excel.read(excel.write(snapshot,hrTables,purpose),hrTables),/仅编辑回导/)
const workbook=XLSX.read(bytes,{type:'array'}),sheet=workbook.Sheets['人事信息'];sheet.C2={t:'n',v:1,f:'1+1'}
assert.ok(excel.read(XLSX.write(workbook,{type:'array',bookType:'xlsx'}),hrTables).errors.some(e=>e.includes('公式')))
const invalidIdentity=XLSX.read(bytes,{type:'array'}),identityColumn=2+hrTables[0].fields.indexOf(hrTables[0].identity)
invalidIdentity.Sheets['人事信息'][XLSX.utils.encode_cell({r:1,c:identityColumn})]={t:'n',v:123456789012345678}
assert.ok(excel.read(XLSX.write(invalidIdentity,{type:'array',bookType:'xlsx'}),hrTables).errors.some(e=>e.includes('必须为文本')))
const dateBook=XLSX.read(bytes,{type:'array'}),dateColumn=hrTables[0].fields.indexOf('出生日期')
assert.ok(dateColumn>=0);dateBook.Sheets['人事信息'][XLSX.utils.encode_cell({r:1,c:dateColumn+2})]={t:'d',v:new Date('2000-01-02T00:00:00Z'),z:'yyyy-mm-dd'}
assert.equal(excel.read(XLSX.write(dateBook,{type:'array',bookType:'xlsx'}),hrTables).rows[0].values['出生日期'],'2000-01-02')
assert.throws(()=>excel.read(new Uint8Array(5*1024*1024+1),hrTables),/5MB/)
const legacyBook=XLSX.utils.book_new(),definition=hrTables[0]
XLSX.utils.book_append_sheet(legacyBook,XLSX.utils.aoa_to_sheet([definition.fields,definition.fields.map(f=>snapshot.rows[0].values[f])]),definition.name)
const legacyBytes=XLSX.write(legacyBook,{type:'array',bookType:'xlsx'})
assert.throws(()=>excel.read(legacyBytes,hrTables),/明确选择/)
const legacy=excel.read(legacyBytes,hrTables,{schoolCode:'019052',schoolName:'虚构学校'})
assert.equal(legacy.purpose,'legacy');assert.equal(legacy.rows[0].uid,null);assert.equal(legacy.rows[0].values['身份证号码'],'001234567890123456')
assert.throws(()=>excel.read(excel.write(snapshot,hrTables,'report'),hrTables,{schoolCode:'019052',schoolName:'虚构学校'}),/仅编辑回导/,'旧模板选项不能绕过报送文件用途')
console.log('PASS: actual XLSX roundtrip, school leading zero, long identity/bank text, literal formula-like text, purpose separation, formula rejection')
