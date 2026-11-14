export type HrProfileProjection = {
  exchangeUid: string
  asOf: string
  sourceHash: string
  capabilities: string[]
  people: Array<{personUid:string;rowUid:string;sourceFingerprint:string;revision:number}>
}
export function parseHrProfileProjection(value:unknown,rowUids:string[]):HrProfileProjection {
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('统一档案来源缺失')
  const p=value as Record<string,unknown>
  const string=(v:unknown,max=160):string=>{if(typeof v!=='string'||!v||v.length>max)throw Error('档案标识无效');return v}
  const exchangeUid=string(p.exchangeUid),asOf=string(p.asOf,10),sourceHash=string(p.sourceHash,64)
  if(!/^[a-zA-Z0-9:_-]+$/.test(exchangeUid)||!/^\d{4}-\d{2}-\d{2}$/.test(asOf)||!Number.isFinite(Date.parse(asOf))||new Date(asOf).toISOString().slice(0,10)!==asOf||!/^[0-9a-f]{64}$/.test(sourceHash))throw Error('档案来源日期或指纹无效')
  const capabilities=p.capabilities
  if(!Array.isArray(capabilities)||capabilities.length!==2||!['canonical-person-v1','receipt-v1'].every(v=>capabilities.includes(v)))throw Error('统一档案交换能力不兼容')
  if(!Array.isArray(p.people)||p.people.length!==rowUids.length)throw Error('稳定人员关联不完整')
  const ids=new Set<string>(),rows=new Set<string>()
  const people=p.people.map(raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('人员关联无效')
    const r=raw as Record<string,unknown>,personUid=string(r.personUid),rowUid=string(r.rowUid),sourceFingerprint=string(r.sourceFingerprint,64)
    if(ids.has(personUid)||rows.has(rowUid)||!rowUids.includes(rowUid)||!/^[0-9a-f]{64}$/.test(sourceFingerprint)||!Number.isSafeInteger(r.revision)||Number(r.revision)<1)throw Error('人员关联重复或版本无效')
    ids.add(personUid);rows.add(rowUid);return {personUid,rowUid,sourceFingerprint,revision:Number(r.revision)}
  })
  return {exchangeUid,asOf,sourceHash,capabilities:['canonical-person-v1','receipt-v1'],people}
}
