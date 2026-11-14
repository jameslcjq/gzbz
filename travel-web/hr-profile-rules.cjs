const {createHash}=require('node:crypto')
const definitions={
 basic:{label:'基本资料',department:'hr',fields:['姓名','身份证号码','证件类型','曾用名','财政单位编码','性别','出生日期','民族','籍贯','政治面貌','入党时间','联系电话','现住址','参加工作时间','进入教师行业时间','本县入编时间','核定工龄调整依据','单位名称','备注'],required:['姓名','身份证号码']},
 education:{label:'学历经历',department:'hr',fields:['学习形式','入学日期','毕业日期','学历','学位','毕业院校','专业','证书号','取得状态','核实状态'],required:['学习形式','学历','毕业院校','专业','取得状态','核实状态']},
 credential:{label:'教师资格',department:'hr',fields:['学段','学科','证书号码','取得日期','证书状态','核实状态'],required:['学段','学科','证书号码','证书状态','核实状态']},
 registration:{label:'资格注册',department:'hr',fields:['资格记录号','注册结论','办理日期','依据'],required:['资格记录号','注册结论']},
 employment:{label:'编制与在岗',department:'hr',fields:['人员性质','是否在编','编制单位','实际工作单位','人员状态','是否在岗','不在岗原因','现在何处','依据'],required:['编制单位','实际工作单位','人员状态','是否在岗']},
 title:{label:'职称资格',department:'hr',fields:['职称','学科','获得日期','评审单位','依据'],required:['职称','学科']},
 appointment:{label:'岗位聘任',department:'hr',fields:['职务类别','岗位职务','岗位等级','任命单位','批复文号','是否兼任','依据编号','依据'],required:['职务类别','岗位职务','是否兼任','依据']},
 teaching:{label:'任教安排',department:'academic',fields:['学期编号','任教学校','年级','班级','学科','周课时','安排类型','是否班主任','授课组','课时归属','核实状态'],required:['学期编号','任教学校','班级','学科','周课时','是否班主任','核实状态']},
 experience:{label:'工作履历',department:'hr',fields:['工作单位','职务岗位','经历类型','说明','核实状态'],required:['工作单位','职务岗位','核实状态']}
}
const degreeRanks={'博士研究生':7,'硕士研究生':6,'研究生':6,'本科':5,'大学本科':5,'专科':4,'大学专科':4,'中专':3,'高中':2,'初中':1}
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value}
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
function text(value,label,max=4000){if(typeof value!=='string'||!value.trim()||value.length>max)throw Error(label+'不能为空或过长');return value.trim()}
function date(value,nullable=false){if(nullable&&(value===null||value===''))return null;if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw Error('日期须为有效的年月日');return value}
function validateRecord(input){
 const def=Object.hasOwn(definitions,input.kind)?definitions[input.kind]:null;if(!def)throw Error('资料类型无效')
 const values=input.values;if(!values||typeof values!=='object'||Array.isArray(values))throw Error('资料字段无效')
 const attachments=input.attachments||[];if(!Array.isArray(attachments)||attachments.length>20||attachments.some(id=>typeof id!=='string'||id.length>160))throw Error('附件引用无效');
 const result={};for(const key of Object.keys(values)){if(!def.fields.includes(key))throw Error('该类资料不允许字段：'+key);const v=values[key];if(v!==null&&typeof v!=='string'&&typeof v!=='number')throw Error('字段值无效');if(typeof v==='number'&&!Number.isFinite(v))throw Error('数值无效');if(String(v??'').length>4000)throw Error('字段过长');result[key]=typeof v==='string'?v.trim():v}
 for(const key of ['身份证号码','证书号码','证书号'])if(result[key]!=null&&typeof result[key]!=='string')throw Error(key+'必须为文本');
 for(const key of def.required)if(result[key]===undefined||result[key]===null||result[key]==='')throw Error('请填写'+key)
 for(const [key,allowed] of Object.entries({'学习形式':['全日制','非全日制','待确认'],'取得状态':['已取得','在读','未取得'],'核实状态':['已核实','待核实'],'是否兼任':['是','否'],'是否在编':['是','否','待确认'],'是否在岗':['是','否','待确认'],'是否班主任':['是','否'],'课时归属':['计入','不计入'],'证书状态':['有效','撤销','待确认']}))if(result[key]!=null&&!allowed.includes(result[key]))throw Error(key+'选项无效')
 if(input.kind==='education'&&!degreeRanks[result.学历])throw Error('学历层级须核对后选择')
 if(input.kind==='teaching'){const n=Number(result.周课时);if(!Number.isFinite(n)||n<0||n>168)throw Error('周课时无效');result.周课时=n;if(result.授课组&&!result.课时归属)throw Error('合班授课须明确课时归属')}
 for(const key of ['出生日期','入党时间','参加工作时间','进入教师行业时间','本县入编时间','入学日期','毕业日期','取得日期','获得日期','办理日期'])if(result[key]&&!/^\d{4}(-\d{2})?(-\d{2})?$/.test(result[key]))throw Error(key+'须保留实际日期精度');
 for(const key of ['出生日期','入党时间','参加工作时间','进入教师行业时间','本县入编时间','入学日期','毕业日期','取得日期','获得日期','办理日期'])if(String(result[key]||'').length===10)date(result[key]);else if(String(result[key]||'').length===7&&(+result[key].slice(5)<1||+result[key].slice(5)>12))throw Error(key+'月份无效')
 const precision=input.datePrecision||'unknown';if(!['day','month','year','unknown'].includes(precision))throw Error('日期精度无效')
 const from=input.validFrom||null,to=input.validTo||null
 if(precision==='day'){date(from);date(to,true)}else {const pattern=precision==='month'?/^\d{4}-(0[1-9]|1[0-2])$/:precision==='year'?/^\d{4}$/:null;if(pattern){if(!pattern.test(from)||to&&!pattern.test(to))throw Error('期间与日期精度不一致')}else if(from||to)throw Error('未知日期不能填写精确期间')}
 if(from&&to&&from>=to)throw Error('结束日期须晚于开始日期（结束日不含）')
 if(['registration','teaching','employment','appointment'].includes(input.kind)&&input.status==='confirmed'&&precision!=='day')throw Error('确认期间型记录前须核实生效日期')
 if(!['draft','confirmed','voided'].includes(input.status))throw Error('记录状态无效')
 return {kind:input.kind,attachments,values:result,validFrom:from,validTo:to,datePrecision:precision,status:input.status,basis:text(input.basis,'依据/修改原因'),source:input.source||null}
}
function effective(record,asOf){if(record.status!=='confirmed')return false;if(record.datePrecision==='unknown')return false;if(record.datePrecision!=='day')return false;return record.validFrom<=asOf&&(!record.validTo||asOf<record.validTo)}
function summarize(records,asOf,termUid){
 date(asOf);const active=records.filter(r=>effective(r,asOf)),education=active.filter(r=>r.kind==='education'&&r.values.取得状态==='已取得'&&r.values.核实状态==='已核实'&&(!r.values.毕业日期||r.values.毕业日期<=asOf)).sort((a,b)=>(degreeRanks[b.values.学历]-degreeRanks[a.values.学历])||a.recordUid.localeCompare(b.recordUid))
 const teaching=active.filter(r=>r.kind==='teaching'&&r.values.核实状态==='已核实'&&(!termUid||r.values.学期编号===termUid))
 return {validCredentials:active.filter(r=>r.kind==='credential'&&r.values.证书状态==='有效'&&r.values.核实状态==='已核实').length,highestEducation:education[0]?.values.学历||null,highestFullTime:education.find(r=>r.values.学习形式==='全日制')?.values.学历||null,
 weeklyHours:teaching.reduce((sum,r)=>sum+(r.values.课时归属==='不计入'?0:r.values.周课时),0),homeroomClasses:[...new Set(teaching.filter(r=>r.values.是否班主任==='是').map(r=>r.values.班级))],
 pending:new Set(records.filter(r=>r.status!=='voided'&&(r.status==='draft'||r.datePrecision!=='day'||r.values.核实状态==='待核实')).map(r=>r.recordUid)).size}
}
module.exports={definitions,degreeRanks,canonical,hash,text,date,validateRecord,effective,summarize}
