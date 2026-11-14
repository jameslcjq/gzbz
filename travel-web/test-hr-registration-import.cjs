const assert = require('node:assert/strict')
const XLSX = require('../app/node_modules/xlsx')
const {readRegistration,previewRegistration,headers} = require('./hr-registration-import.cjs')
const options = {mode:'initialize',schoolCode:'019052',schoolName:'虚构学校',asOf:'2026-09-04'}
function fixture(change = () => {}) {
  const sheet = {A1:{t:'s',v:'2025年在编教职工基本信息登记表'},AI3:{t:'s',v:'工作履历（全部）'},'!ref':'A1:AJ8'}
  for (const [r,c,value] of headers) sheet[XLSX.utils.encode_cell({r,c})] = {t:'s',v:value}
  for (let c=0;c<36;c++) sheet[XLSX.utils.encode_cell({r:5,c})] = {t:'n',v:c+1}
  for (const [cell,value] of Object.entries({B7:'虚构学校',C7:'测试甲',E7:'001234567890123456',AH7:'00123456789',K7:'199706\n本科\n虚构大学\n数学',L7:'199706\n本科\n虚构大学\n数学',AA7:'310政治5\n311政治5',AI7:'2000年起某校'})) sheet[cell]={t:'s',v:value}
  change(sheet)
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'名称不用于识别')
  return XLSX.write(book,{type:'buffer',bookType:'xlsx'})
}
const parsed=readRegistration(fixture(),options)
assert.equal(parsed.rows.length,1);assert.equal(parsed.rows[0].line,7);assert.equal(parsed.errors.length,0)
assert.equal(parsed.rows[0].basic['联系电话'],'00123456789')
assert.equal(parsed.rows[0].details.find(d=>d.kind==='education').source.length,2)
assert.equal(parsed.rows[0].details.find(d=>d.kind==='teaching').status,'needs-review')
assert.equal(parsed.asOf,'2026-09-04');assert.match(parsed.sourceTitle,/2025/)
assert.throws(()=>readRegistration(fixture(),{...options,asOf:'2026-02-30'}),/所属日期/)
assert.throws(()=>readRegistration(fixture(),{...options,mode:'overwrite'}),/初始化或更新/)
assert.throws(()=>readRegistration(fixture(s=>s.E3.v='随机表头'),options),/表头/)
assert.equal(readRegistration(fixture(s=>s.E7={t:'n',v:123456789012345678}),options).errors.length,1)
assert.equal(readRegistration(fixture(s=>s.AH7.f='1+1'),options).errors.length,1)
assert.equal(readRegistration(fixture(s=>s.B7.v='其他学校'),options).errors.length,1)
assert.equal(readRegistration(fixture(s=>{s.B8=s.B7;s.C8=s.C7;s.E8=s.E7}),options).errors.length,1)
const initial=previewRegistration(parsed,[]);assert.equal(initial[0].action,'insert')
const prior={identity:parsed.rows[0].identity,personUid:'stable-person',revision:3,basic:{...parsed.rows[0].basic,'现住址':'保留原地址'}}
assert.throws(()=>previewRegistration(parsed,[prior]),/更新预览/)
const update={...parsed,mode:'update'}
assert.equal(previewRegistration(update,[prior])[0].action,'unchanged')
prior.basic['联系电话']='原电话'
const result=previewRegistration(update,[prior])[0]
assert.equal(result.baseRevision,3);assert.equal(result.personUid,'stable-person')
assert.deepEqual(result.changes,[{field:'联系电话',before:'原电话',after:'00123456789',conflict:true}])
assert.equal(prior.basic['现住址'],'保留原地址')
assert.throws(()=>previewRegistration(update,[prior,prior]),/重复身份/)
console.log('PASS registration parser and initialization/update previews; synthetic XLSX only')
module.exports={fixture,options}
