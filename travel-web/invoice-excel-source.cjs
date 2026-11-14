const XLSX=require('../app/node_modules/xlsx')
function write(school,items,fields){
 const book=XLSX.utils.book_new()
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['格式','gongzi.invoice-edit'],['版本',1],['学校编码',school.school_code],['学校名称',school.school_name],['说明','当前页发票编辑回导；锁定与版本由服务端再次核验。不能新增、删除或终审。']]),'文件说明')
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['记录标识','记录版本',...Object.values(fields)],...items.map(row=>[row.registration.id,row.version,...Object.keys(fields).map(key=>(row.finance||row.registration)[key]??null)])]),'发票编辑')
 return XLSX.write(book,{type:'array',bookType:'xlsx'})
}
function read(bytes,school,fields){
 if(bytes.byteLength>2*1024*1024)throw Error('发票Excel不能超过2MB')
 const book=XLSX.read(bytes,{type:'array',cellFormula:true,cellNF:true,sheetRows:102})
 if(!book.Sheets['文件说明']||!book.Sheets['发票编辑'])throw Error('请使用发票编辑导出文件')
 const info=Object.fromEntries(XLSX.utils.sheet_to_json(book.Sheets['文件说明'],{header:1}))
 if(info['格式']!=='gongzi.invoice-edit'||info['版本']!==1||info['学校编码']!==school.school_code||info['学校名称']!==school.school_name)throw Error('发票文件格式或学校不匹配')
 const sheet=book.Sheets['发票编辑'],range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']||'A1'),keys=Object.keys(fields),expected=['记录标识','记录版本',...Object.values(fields)]
 if(range.e.r>100||range.e.c>=expected.length)throw Error('每次最多100条，不能增加未知字段')
 const data=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null})
 if(JSON.stringify(data[0])!==JSON.stringify(expected))throw Error('发票表头已变化')
 return {schoolCode:school.school_code,rows:data.slice(1).map((row,index)=>({row,index})).filter(({row})=>row.some(v=>v!==null&&v!=='')).map(({row,index})=>{
   const values={}
   for(let c=0;c<expected.length;c++){
     const cell=sheet[XLSX.utils.encode_cell({r:index+1,c})]
     if(cell?.f||cell?.t==='e')throw Error(`第${index+2}行含公式或错误值，请先核实转值`)
     if(c>=2){let value=row[c]??null,key=keys[c-2]
       if(key==='issue_date'&&cell?.t==='n'&&XLSX.SSF.is_date(cell.z||'')){const d=XLSX.SSF.parse_date_code(cell.v,{date1904:Boolean(book.Workbook?.WBProps?.date1904)});if(!d)throw Error('开票日期无效');value=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`}
       if(['invoice_no','invoice_code','seller_tax_no','buyer_tax_no','payee_account'].includes(key)&&typeof value==='number')throw Error(`第${index+2}行号码必须为文本，不能截断精度`)
       values[key]=value
     }
   }
   return {id:row[0],baseVersion:row[1],requestId:crypto.randomUUID(),values}
 })}
}
module.exports={write,read}
