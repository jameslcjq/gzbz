const assert=require('node:assert/strict')
const {summarizeHrWorksheets}=require('./hr-statistics')
const row=(table,values)=>({table,values})
const result=summarizeHrWorksheets([
 row('人事信息',{身份证号码:'fixture-a',姓名:'虚构甲',性别:'女',最高学历:'本科',职称:'高级'}),
 row('在编教职工基本信息',{身份证号码:'FIXTURE-A',姓名:'虚构甲',性别:'男',职称:'高级',是否在岗:'是'}),
 row('在编教职工基本信息',{身份证号码:'fixture-b',姓名:'虚构乙',性别:'男',职称:'中级'}),
 row('教职工学历',{教职工身份证号:'fixture-a',姓名:'虚构甲',学历:'本科'}),
 row('教职工学历',{教职工身份证号:'fixture-a',姓名:'虚构甲',学历:'研究生'}),
])
assert.equal(result.people,2,'两主表交集不能重复计数')
assert.equal(result.primaryOverlap,1)
assert.equal(result.primaryConflicts,1,'两主表同字段不一致单列，不隐藏')
assert.deepEqual(result.distributions.最高学历,[{label:'本科',count:1},{label:'未填写',count:1}],'不把多条学历履历猜成当前最高学历')
assert.equal(result.tables.find(t=>t.name==='教职工学历').records,2)
assert.equal(result.tables.find(t=>t.name==='教职工学历').people,1)
assert.equal(result.tables.find(t=>t.name==='教职工学历').missingPeople,1)
assert.equal(JSON.stringify(result).includes('fixture-'),false,'统计接口不返回证件号')
assert.equal(summarizeHrWorksheets([]).people,0)
assert.equal(summarizeHrWorksheets([]).tables.length,7)
console.log('PASS: unique people, primary conflicts, explicit education source, child coverage, empty school, no identity disclosure')
