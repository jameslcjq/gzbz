import { hrTables, hrValues, type HrExchange } from '../../src/shared/hrWorksheets'
export function hrExchangeFixture():HrExchange {
  return {format:'gongzi.hr-worksheets',version:1,schoolCode:'999991',schoolName:'虚构学校',rows:hrTables.map((t,i)=>({table:t.name,uid:`web:fixture-${i}`,base:null,values:hrValues(t.name,{[t.identity]:'FICTIONAL-A',姓名:'虚构甲'})}))}
}
export function hrProfileFixture():HrExchange {
 const pkg=hrExchangeFixture();pkg.version=3;pkg.rows=pkg.rows.slice(0,1)
 pkg.profile={exchangeUid:'fixture-profile-1',asOf:'2026-11-14',sourceHash:'a'.repeat(64),capabilities:['canonical-person-v1','receipt-v1'],people:[{personUid:'fixture-stable-person',rowUid:pkg.rows[0].uid,sourceFingerprint:'b'.repeat(64),revision:1}]}
 return pkg
}
