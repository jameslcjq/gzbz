const {hrTables}=require('./hr-worksheet-rules.cjs')

function summarizeHrWorksheets(rows) {
  const identity=row=>String(row.values[hrTables.find(t=>t.name===row.table).identity]).trim().toUpperCase()
  const primary=new Map(), roster=new Map()
  for(const row of rows){
    if(row.table==='人事信息')primary.set(identity(row),row.values)
    if(row.table==='在编教职工基本信息')roster.set(identity(row),row.values)
  }
  const ids=new Set([...primary.keys(),...roster.keys()])
  let primaryOverlap=0,primaryConflicts=0
  const groups=Object.fromEntries(['性别','最高学历','职称','是否在岗'].map(field=>[field,new Map()]))
  const text=value=>String(value??'').trim()
  for(const id of ids){
    const a=primary.get(id),b=roster.get(id)
    if(a&&b){
      primaryOverlap++
      if(['姓名','性别','职称'].some(field=>text(a[field])&&text(b[field])&&text(a[field])!==text(b[field])))primaryConflicts++
    }
    for(const field of Object.keys(groups)){
      const value=field==='是否在岗'?b?.[field]:field==='最高学历'?a?.[field]:text(a?.[field])||b?.[field]
      const label=text(value)||'未填写'
      groups[field].set(label,(groups[field].get(label)||0)+1)
    }
  }
  return {
    people:ids.size,primaryOverlap,primaryConflicts,
    tables:hrTables.map(table=>{
      const entries=rows.filter(row=>row.table===table.name),people=new Set(entries.map(identity))
      return {name:table.name,records:entries.length,people:people.size,missingPeople:[...ids].filter(id=>!people.has(id)).length}
    }),
    distributions:Object.fromEntries(Object.entries(groups).map(([field,counts])=>[field,[...counts].map(([label,count])=>({label,count})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'zh-CN'))])),
  }
}
module.exports={summarizeHrWorksheets}
