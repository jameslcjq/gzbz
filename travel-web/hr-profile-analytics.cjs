const {summarize}=require('./hr-profile-rules.cjs')
function profileAnalyticsRows(service,a,asOf){
 if(!service.roles(a).some(r=>['hr','finance'].includes(r)))throw Error('统计分析须具有人事或财务岗位权限')
 return service.listing(a).flatMap(p=>{
  const all=service.atDate(a.schoolId,p.person_uid,asOf),current=all.filter(r=>require('./hr-profile-rules.cjs').effective(r,asOf)),basic=current.find(r=>r.kind==='basic');if(!basic)return []
  const employment=current.find(r=>r.kind==='employment'),appointments=current.filter(r=>r.kind==='appointment'),titles=current.filter(r=>r.kind==='title').sort((a,b)=>(b.values.获得日期||b.validFrom).localeCompare(a.values.获得日期||a.validFrom))
  const values={...basic.values,最高学历:summarize(all,asOf).highestEducation,人员状态:employment?.values.人员状态||null,职称:titles[0]?.values.职称||null,职级:appointments.length===1?appointments[0].values.岗位等级||null:null}
  const main={table_name:'人事信息',uid:p.person_uid,values_json:JSON.stringify(values),revision:all.reduce((n,r)=>n+r.revision,0)}
  const education=current.filter(r=>r.kind==='education'&&r.values.取得状态==='已取得'&&r.values.核实状态==='已核实').map(r=>({table_name:'教职工学历',uid:r.recordUid,revision:r.revision,values_json:JSON.stringify({教职工身份证号:values.身份证号码,姓名:values.姓名,学历类别:r.values.学习形式,毕业时间:r.values.毕业日期,学历:r.values.学历,毕业院校:r.values.毕业院校,专业:r.values.专业})}))
  return [main,...education]
 })
}
module.exports={profileAnalyticsRows}
