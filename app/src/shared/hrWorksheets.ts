import metadata from '../../../docs/data/worksheets-retained.json'
import {parseHrProfileProjection,type HrProfileProjection} from './hrProfileExchange'

export const hrTableNames = ['人事信息', '在编教职工基本信息', '教职工学历', '教职工教师资格', '教职工任教信息', '教职工工作履历', '职级简历'] as const
export const financeFields = ['人员编号', '薪级', '工资卡开户银行', '工资卡卡号', '工资职级', '工资类型']
export const derivedFields = ['序号', '工龄', '人员状态']
export const hrTables = hrTableNames.map(name => {
  const sheet = metadata.find(s => s.name === name)
  if (!sheet) throw Error(`缺少人事字段定义：${name}`)
  return { name, fields: sheet.fields.map(f => f.name), identity: name.startsWith('教职工') ? '教职工身份证号' : '身份证号码', single: name === '人事信息' || name === '在编教职工基本信息' }
})
export type HrValues = Record<string, string | number | null>
export type HrExchangeRow = { table: string; uid: string; base: HrValues | null; values: HrValues }
export type HrIdentityCorrection = { id:string; personUid:string; beforeIdentity:string; beforeName:string; identity:string; name:string; basis:string; actor:string; effectiveDate:string; affected:Array<{table:string;uid:string}> }
export type HrExchange = { format: 'gongzi.hr-worksheets'; version: 1 | 2 | 3; schoolCode: string; schoolName: string; rows: HrExchangeRow[]; identityCorrections?:HrIdentityCorrection[];profile?:HrProfileProjection }
export function hrObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('人事数据格式无效')
  return value as Record<string, unknown>
}
export function hrDefinition(name: string) {
  const table = hrTables.find(t => t.name === name)
  if (!table) throw Error('不支持的人事表')
  return table
}
export function hrValues(tableName: string, input: unknown): HrValues {
  const table = hrDefinition(tableName), obj = hrObject(input), result: HrValues = {}
  for (const key of Object.keys(obj)) if (!table.fields.includes(key)) throw Error(`未知字段：${key}`)
  for (const key of table.fields) {
    const value = obj[key] ?? null
    if (value !== null && typeof value !== 'string' && typeof value !== 'number') throw Error(`字段格式无效：${key}`)
    if ((typeof value === 'string' && value.length > 4000) || (typeof value === 'number' && !Number.isFinite(value))) throw Error(`字段值无效：${key}`)
    const definition = metadata.find(s => s.name === tableName)?.fields.find(f => f.name === key)
    if (definition && [6,31].includes(definition.controlType) && value !== null && value !== '') {
      const number = Number(value)
      if (!Number.isFinite(number)) throw Error(`请输入有效数字：${key}`)
      result[key] = number
    } else result[key] = value === '' ? null : value
  }
  if (!String(result[table.identity] || '').trim() || !String(result['姓名'] || '').trim()) throw Error('姓名和身份证号码必填')
  return result
}
export function hrEqual(a: HrValues | null, b: HrValues | null): boolean {
  if (a === null || b === null) return a === b
  return JSON.stringify(Object.keys(a).sort().map(k => [k, a[k]])) === JSON.stringify(Object.keys(b).sort().map(k => [k, b[k]]))
}
export function parseHrExchange(input: unknown): HrExchange {
  const p = hrObject(input)
  if (p.format !== 'gongzi.hr-worksheets' || ![1,2,3].includes(Number(p.version)) || typeof p.version!=='number' || typeof p.schoolCode !== 'string' || !/^\d{6}$/.test(p.schoolCode) || typeof p.schoolName !== 'string' || !p.schoolName.trim()) throw Error('人事交换文件或学校编码无效')
  if (!Array.isArray(p.rows) || p.rows.length > 20000) throw Error('人事交换最多20000条')
  const corrections:HrIdentityCorrection[]=[]
  if(p.version===2||(p.version===3&&p.identityCorrections!==undefined)){
    if(!Array.isArray(p.identityCorrections)||!p.identityCorrections.length||p.identityCorrections.length>20000)throw Error('身份更正事件缺失或过多')
    const eventIds=new Set<string>()
    for(const raw of p.identityCorrections){
      const e=hrObject(raw),text=(key:string,max=2000)=>{const v=e[key];if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('身份更正事件字段无效：'+key);return v.trim()}
      const id=text('id',100);if(eventIds.has(id))throw Error('重复身份更正事件');eventIds.add(id)
      if(!Array.isArray(e.affected)||!e.affected.length||e.affected.length>20000)throw Error('身份更正缺少受影响记录')
      const affected=e.affected.map(raw=>{const r=hrObject(raw);if(typeof r.table!=='string'||typeof r.uid!=='string'||!r.uid)throw Error('身份关联记录无效');hrDefinition(r.table);return {table:r.table,uid:r.uid}})
      const effectiveDate=text('effectiveDate',10)
      if(!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)||!Number.isFinite(Date.parse(effectiveDate))||new Date(effectiveDate).toISOString().slice(0,10)!==effectiveDate||effectiveDate>new Date().toISOString().slice(0,10))throw Error('身份更正生效日期无效或尚未生效')
      corrections.push({id,personUid:text('personUid',100),beforeIdentity:text('beforeIdentity',80),beforeName:text('beforeName',100),identity:text('identity',80),name:text('name',100),basis:text('basis'),actor:text('actor',100),effectiveDate,affected})
    }
  }else if(p.identityCorrections!==undefined)throw Error('旧交换格式不能携带身份更正')
  const keys = new Set<string>()
  const rows = p.rows.map(item => {
    const r = hrObject(item)
    if (typeof r.table !== 'string' || typeof r.uid !== 'string' || !/^[a-zA-Z0-9:_-]{1,160}$/.test(r.uid)) throw Error('记录标识无效')
    const key = `${r.table}:${r.uid}`
    if (keys.has(key)) throw Error('文件含重复记录标识')
    keys.add(key)
    const values = hrValues(r.table, r.values), base = r.base === null ? null : hrValues(r.table, r.base)
    const id = hrDefinition(r.table).identity
    if (base && (base[id] !== values[id] || base['姓名'] !== values['姓名'])) {
      let identity=String(base[id]).trim().toUpperCase(),name=String(base['姓名']).trim()
      for(const e of corrections)if(e.affected.some(a=>a.table===r.table&&a.uid===r.uid)&&e.beforeIdentity.trim().toUpperCase()===identity&&e.beforeName.trim()===name){identity=e.identity.trim().toUpperCase();name=e.name.trim()}
      if(identity!==String(values[id]).trim().toUpperCase()||name!==String(values['姓名']).trim())throw Error('交换文件不能直接变更人员身份，须完整更正事件和人工核实')
    }
    if (values['单位名称'] && values['单位名称'] !== p.schoolName) throw Error('记录单位与文件学校不一致')
    return { table: r.table, uid: r.uid, base, values }
  })
  for(const e of corrections)for(const a of e.affected)if(!keys.has(`${a.table}:${a.uid}`))throw Error('身份更正关联记录不完整')
  let profile:HrProfileProjection|undefined
  if(p.version===3){
    if(rows.some(r=>r.table!=='人事信息'))throw Error('统一档案仅传递工资办理所需人事投影')
    for(const row of rows)for(const field of [...financeFields,...derivedFields])if((row.values[field]??null)!==(row.base?.[field]??null))throw Error('统一档案不得改写财务或派生字段')
    profile=parseHrProfileProjection(p.profile,rows.map(r=>r.uid))
  }else if(p.profile!==undefined)throw Error('旧版本不能携带统一档案来源')
  return { format: 'gongzi.hr-worksheets', version: p.version===3?3:p.version===2?2:1, schoolCode: p.schoolCode, schoolName: p.schoolName, rows,...(corrections.length?{identityCorrections:corrections}:{}),...(profile?{profile}:{}) }
}
