const XLSX=require('../app/node_modules/xlsx')
const metaName='文件说明'
function write(snapshot,tables,purpose){
 if(!['report','query','edit'].includes(purpose))throw Error('导出用途无效')
 const book=XLSX.utils.book_new(),labels={report:'业务报送',query:'查询核对',edit:'编辑回导'}
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
 ['格式','gongzi.hr-excel'],['版本',1],['用途',purpose],['学校编码',snapshot.schoolCode],['学校名称',snapshot.schoolName],['导出时间',snapshot.generatedAt],
 ['说明',labels[purpose]+'；来源为网页人事七表，不代表实时工资。编辑回导保留记录标识和版本；删除行不会删除系统记录；身份更正另行核实。'+(snapshot.restrictedFields?.length?'当前岗位工资卡仅显示末四位；回导保留遮蔽值，不用于付款。':'')]]),metaName)
 for(const t of tables){
  const extra=purpose==='edit'?['记录标识','记录版本']:purpose==='query'?['记录标识','记录版本','更新时间','更新账号']:[]
  const data=[ [...extra,...t.fields] ]
  for(const r of snapshot.rows.filter(r=>r.table===t.name))data.push([...(purpose==='edit'?[r.uid,r.revision]:purpose==='query'?[r.uid,r.revision,r.updatedAt,r.updatedBy]:[]),...t.fields.map(f=>r.values[f]??null)])
  const sheet=XLSX.utils.aoa_to_sheet(data);sheet['!cols']=[...extra,...t.fields].map(()=>({wch:22}));XLSX.utils.book_append_sheet(book,sheet,t.name)
 }
 return XLSX.write(book,{type:'array',bookType:'xlsx'})
}
function read(bytes,tables,legacySchool){
 if(bytes.byteLength>5*1024*1024)throw Error('Excel文件不能超过5MB')
 const book=XLSX.read(bytes,{type:'array',cellDates:false,cellNF:true,cellFormula:true,sheetRows:20002})
 const legacy=!book.Sheets[metaName]
 if(legacy&&!legacySchool)throw Error('缺少文件说明；如为旧七表模板，请明确选择旧模板匹配预览')
 const info=legacy?{'学校编码':legacySchool.schoolCode,'学校名称':legacySchool.schoolName}:Object.fromEntries(XLSX.utils.sheet_to_json(book.Sheets[metaName],{header:1,raw:true}).filter(r=>r.length>=2))
 if(!legacy&&(info['格式']!=='gongzi.hr-excel'||info['版本']!==1||info['用途']!=='edit'))throw Error('仅编辑回导文件可以回导，报送或查询文件不能直接导入')
 const rows=[],errors=[]
 for(const name of book.SheetNames){
  if(name===metaName)continue
  const t=tables.find(t=>t.name===name);if(!t)throw Error('未知工作表：'+name)
  const sheet=book.Sheets[name],range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']||'A1')
  if(range.e.r>20000||range.e.c>t.fields.length+1)throw Error('工作表行列超出允许范围：'+name)
  const data=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null}),expected=legacy?t.fields:['记录标识','记录版本',...t.fields],start=legacy?0:2
  if(JSON.stringify(data[0])!==JSON.stringify(expected))throw Error('表头不匹配：'+name)
  for(let i=1;i<data.length;i++){
   if(data[i].every(v=>v===null||v===''))continue
   const values={};let invalid=false
   for(let col=0;col<expected.length;col++){
    const cell=sheet[XLSX.utils.encode_cell({r:i,c:col})]
    if(cell?.f||cell?.t==='e'){errors.push(`${name}第${i+1}行：公式或错误单元格请先转为核实后的值`);invalid=true}
    if(col>=start){let value=data[i][col]??null;if(cell?.t==='n'&&cell.z&&XLSX.SSF.is_date(cell.z)){const date=XLSX.SSF.parse_date_code(cell.v,{date1904:Boolean(book.Workbook?.WBProps?.date1904)});if(!date){errors.push(`${name}第${i+1}行：日期无效`);invalid=true}else value=`${String(date.y).padStart(4,'0')}-${String(date.m).padStart(2,'0')}-${String(date.d).padStart(2,'0')}`} 
     if((expected[col]===t.identity||expected[col].includes('卡号'))&&typeof value==='number'){errors.push(`${name}第${i+1}行：证件号码和卡号必须为文本，防止精度或前导零丢失`);invalid=true}
     values[expected[col]]=value}
   }
   if(!invalid)rows.push({table:name,uid:legacy?null:data[i][0]||null,revision:legacy?0:data[i][1]??0,values,line:i+1})
  }
 }
 if(rows.length>20000)throw Error('Excel最多20000条')
 return {format:'gongzi.hr-excel',version:1,purpose:legacy?'legacy':'edit',schoolCode:String(info['学校编码']),schoolName:info['学校名称'],rows,errors}
}
function writeCoordination(snapshot){
 const book=XLSX.utils.book_new(),people=new Map(snapshot.people.map(p=>[p.person_uid,p]))
 const differences=[['差异编号','人员编号','姓名','证件号码','所属月份','核对项目','人事值','工资值','人事来源版本','工资来源版本','生效期间','标准依据','来源生成时间','网页接收时间','差异版本','差异说明','处理状态']]
 const events=[['事件编号','差异编号','人员编号','姓名','所属月份','核对项目','办理事项','协调结论','责任部门','落实月份','有效截止日','说明及依据','操作账号','记录时间']]
 for(const r of snapshot.records){
  const p=people.get(r.person_uid)
  if(!p)throw Error('差异记录缺少关联人员，请重新读取后导出')
  differences.push([r.id,r.person_uid,p.current_name,p.current_identity,r.period,r.item_key,r.source.hrValue,r.source.salaryValue,r.source.hrVersion,r.source.salaryVersion,r.source.effectivePeriod,r.source.standardBasis,r.source_generated_at,r.received_at,r.revision,r.result.description,r.state])
  for(const e of r.history)events.push([e.id,r.id,r.person_uid,p.current_name,r.period,r.item_key,({note:'补充说明',decision:'协调决定',implemented:'部门落实',review:'管理员复核'})[e.kind],({correct:'按部门修正',reasonable:'合理差异'})[e.decision]||e.decision,({hr:'人事',finance:'财务',both:'人事及财务'})[e.responsible_department]||e.responsible_department,e.execution_period,e.valid_until,e.reason,e.actor_name,e.created_at])
 }
 for(const [name,rows] of [[metaName,[['格式','gongzi.hr-coordination-report'],['版本',1],['用途','query'],['学校编码',snapshot.schoolCode],['学校名称',snapshot.schoolName],['导出时间',snapshot.generatedAt],['差异记录数',snapshot.records.length],['协调事件数',events.length-1],['说明','本校全部差异及协调留痕；包含历史快照。人员姓名和证件号码为导出时关联值，双方业务原值见差异核对。仅供查询，不是实时工资或编辑回导文件。']]],['差异核对',differences],['协调留痕',events]]){
  const sheet=XLSX.utils.aoa_to_sheet(rows);sheet['!cols']=rows[0].map(()=>({wch:24}));XLSX.utils.book_append_sheet(book,sheet,name)
 }
 return XLSX.write(book,{type:'array',bookType:'xlsx'})
}
module.exports={write,read,writeCoordination}
