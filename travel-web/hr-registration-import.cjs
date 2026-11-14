const XLSX = require('../app/node_modules/xlsx')
const { createHash } = require('node:crypto')

const normalize = value => String(value ?? '').replace(/\s/g, '')
const headers = [
  [2,0,'序号'],[2,1,'单位全称'],[2,2,'姓名'],[2,3,'性别'],[2,4,'身份证号码'],
  [2,5,'民族'],[2,6,'籍贯'],[2,7,'政治面貌'],[2,8,'入党时间'],[2,9,'人员性质'],
  [3,10,'全日制学历及专业'],[3,11,'最高学历及专业'],[2,12,'本县入编时间'],
  [4,13,'职称'],[4,14,'学科'],[4,15,'获得时间'],[4,16,'学段'],[4,17,'学科'],
  [4,18,'证书号码'],[4,19,'定期注册有效期起止时间'],[4,20,'岗位职务'],
  [4,21,'任命单位'],[4,22,'批复文号'],[4,23,'在现单位任现职时间'],[2,24,'是否在岗'],
  [3,25,'岗位'],[3,26,'任教班级、学科、节数'],[3,27,'总周课时数'],[3,28,'是否任班主任'],
  [4,29,'原因'],[4,30,'起始时间'],[4,31,'现在何处'],[2,32,'现住址'],[2,33,'联系电话'],[2,35,'备注']
]
const basicColumns = {1:'单位名称',2:'姓名',3:'性别',4:'身份证号码',5:'民族',6:'籍贯',7:'政治面貌',8:'入党时间',9:'人员性质',12:'本县入编时间',24:'是否在岗',25:'岗位',29:'不在岗原因',30:'不在岗起始时间',31:'不在岗现在何处',32:'现住址',33:'联系电话',35:'备注'}
const groups = {education:[10,11],title:[13,14,15],credential:[16,17,18,19],appointment:[20,21,22,23],teaching:[26,27,28],experience:[34]}

// This parser never guesses a timetable or manufactures dates from narrative cells.
function readRegistration(bytes, options) {
  if (!options || !['initialize','update'].includes(options.mode)) throw Error('请选择初始化或更新')
  if (!/^\d{6}$/.test(options.schoolCode) || !options.schoolName?.trim()) throw Error('必须选择目标学校')
  const date = options.asOf
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) throw Error('请确认资料所属日期')
  if (!bytes || bytes.byteLength > 5*1024*1024) throw Error('Excel文件不能超过5MB')
  const book = XLSX.read(bytes,{type:'array',cellDates:false,cellNF:true,sheetRows:20002})
  if(book.Sheets['文件说明'])throw Error('报送或交换工作簿不能作为原始登记表初始化，请使用对应回导流程')
  const matches = book.SheetNames.filter(name => headers.every(([r,c,label]) => normalize(book.Sheets[name][XLSX.utils.encode_cell({r,c})]?.v) === label)
    && normalize(book.Sheets[name].AI3?.v).startsWith('工作履历'))
  if (matches.length !== 1) throw Error('未找到唯一的在编教职工登记表，请核对表头')
  const sheetName = matches[0], sheet = book.Sheets[sheetName]
  const range = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref'])
  if (range.e.r > 20000 || range.e.c > 35) throw Error('登记表行列超出允许范围')
  const rows = [], errors = [], notes = [], seen = new Set()
  for (let r = 6; r <= range.e.r; r++) {
    const values = Array.from({length:36},(_,c) => sheet[XLSX.utils.encode_cell({r,c})]?.v ?? '')
    // Footer notes have no employee identity/name/unit cells.
    if (![1,2,4].some(c => String(values[c]).trim())) continue
    if (![0,1,2].some(c => String(values[c]).trim()) && !/^\d{17}[\dXx]$/.test(String(values[4]).trim())) {
      notes.push({line:r+1,reason:'无序号、单位和姓名的尾部说明，不作为人员导入'})
      continue
    }
    const lineErrors = []
    for (let c = 0; c < 36; c++) {
      const cell = sheet[XLSX.utils.encode_cell({r,c})]
      if (cell?.f || cell?.t === 'e') lineErrors.push('公式或错误单元格须先核实为值')
      if (cell?.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
        const parsed = XLSX.SSF.parse_date_code(cell.v,{date1904:Boolean(book.Workbook?.WBProps?.date1904)})
        if (!parsed) lineErrors.push('日期无效')
        else values[c] = `${String(parsed.y).padStart(4,'0')}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`
      }
    }
    const identity = String(values[4]).trim().toUpperCase()
    if (typeof values[4] !== 'string' || !/^\d{17}[\dX]$/.test(identity)) lineErrors.push('身份证号码须为18位文本；不能从数值恢复精度')
    if (!String(values[2]).trim()) lineErrors.push('姓名为空')
    if (normalize(values[1]) !== normalize(options.schoolName)) lineErrors.push('单位全称与目标学校不一致')
    if (seen.has(identity)) lineErrors.push('同一文件证件号码重复，须人工核对')
    seen.add(identity)
    if (lineErrors.length) { errors.push({line:r+1,reasons:[...new Set(lineErrors)]}); continue }
    const basic = {}
    for (const [column,field] of Object.entries(basicColumns)) {
      const value = String(values[Number(column)]).trim()
      if (value) basic[field] = value
    }
    basic['身份证号码'] = identity
    const details = Object.entries(groups).flatMap(([kind,columns]) => {
      const source = columns.map(c => ({cell:XLSX.utils.encode_cell({r,c}),text:String(values[c]).trim()})).filter(v => v.text)
      return source.length ? [{kind,source,status:'needs-review'}] : []
    })
    rows.push({identity,name:basic['姓名'],line:r+1,basic,details})
  }
  if (!rows.length && !errors.length) throw Error('登记表没有人员记录')
  return {format:'gongzi.hr-registration',version:1,mode:options.mode,schoolCode:options.schoolCode,schoolName:options.schoolName,
    asOf:date,sheetName,sourceTitle:String(sheet.A1?.v || ''),sha256:createHash('sha256').update(Buffer.from(bytes)).digest('hex'),rows,errors,notes}
}

function previewRegistration(parsed, existing) {
  const byIdentity = new Map()
  for (const record of existing) {
    if (byIdentity.has(record.identity)) throw Error('现有档案存在重复身份，须先核对')
    byIdentity.set(record.identity,record)
  }
  if (parsed.mode === 'initialize' && existing.length) throw Error('学校已有档案，请使用更新预览')
  return parsed.rows.map(row => {
    const prior = byIdentity.get(row.identity)
    const changes = Object.entries(row.basic).filter(([field,value]) => value !== prior?.basic[field])
      .map(([field,value]) => ({field,before:prior?.basic[field] ?? null,after:value,conflict:Boolean(prior?.basic[field])}))
    return {...row,personUid:prior?.personUid ?? null,baseRevision:prior?.revision ?? 0,
      action:!prior?'insert':changes.length?'review':'unchanged',detailReviewRequired:row.details.length>0,changes}
  })
}

module.exports = {readRegistration,previewRegistration,headers}
