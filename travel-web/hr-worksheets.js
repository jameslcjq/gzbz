const { randomUUID } = require('node:crypto')
const { summarizeHrWorksheets } = require('./hr-statistics')
const { hrTables, hrDefinition, hrValues, hrEqual, parseHrExchange, financeFields, derivedFields } = require('./hr-worksheet-rules.cjs')

function createHrWorksheets({ db, event, transaction, fail, schoolAccounts }) {
  db.exec(`CREATE TABLE IF NOT EXISTS hr_worksheet_rows (
    school_id INTEGER NOT NULL,table_name TEXT NOT NULL,uid TEXT NOT NULL,base_json TEXT,values_json TEXT NOT NULL,
    revision INTEGER NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(school_id,table_name,uid));
    CREATE TABLE IF NOT EXISTS hr_worksheet_imports (id TEXT PRIMARY KEY,school_id INTEGER NOT NULL,actor_id INTEGER NOT NULL,
    package_json TEXT NOT NULL,expected_json TEXT NOT NULL,created_at TEXT NOT NULL,applied_at TEXT);
  `)
  const rows = school => db.prepare('SELECT * FROM hr_worksheet_rows WHERE school_id=? ORDER BY table_name,uid').all(school)
  const payload = row => ({ table: row.table_name, uid: row.uid, base: row.base_json ? JSON.parse(row.base_json) : null, values: JSON.parse(row.values_json), revision: row.revision })
  const permitted = (a, field) => !derivedFields.includes(field) && (a.canManage || (financeFields.includes(field) ? ['finance','hr_finance'].includes(a.role) : ['hr','hr_finance'].includes(a.role)))
  const bankField='工资卡卡号'
  const canReadBank=a=>a.canManage||['finance','hr_finance'].includes(a.role)
  const masked=value=>value===null||value===undefined||value===''?value:'****'+String(value).trim().slice(-4)
  function visibleValues(a,values){
    if(!values||canReadBank(a)||!Object.hasOwn(values,bankField))return values
    return {...values,[bankField]:masked(values[bankField])}
  }
  const visibleRow=(a,row)=>({...row,base:visibleValues(a,row.base),values:visibleValues(a,row.values)})
  function rejectMaskedBank(values){
    if(typeof values[bankField]==='string'&&values[bankField].startsWith('****'))fail('工资卡是遮蔽值，不能写入；请按当前权限重新导出或由财务填写完整卡号')
  }
  function restoreProtectedValue(a,values,before){
    if(canReadBank(a)){rejectMaskedBank(values);return}
    if(!Object.hasOwn(values,bankField))return
    const previous=before?.[bankField]??null
    if(values[bankField]!==masked(previous))fail('人事岗位不能修改工资卡卡号，请保留遮蔽值并由财务维护',403)
    values[bankField]=previous
  }
  function validate(school, entries) {
    const primary = new Map(), seen = new Set()
    for (const r of entries) {
      const t = hrDefinition(r.table), id = String(r.values[t.identity]).trim().toUpperCase(), name = String(r.values['姓名']).trim()
      if (r.values['单位名称'] && r.values['单位名称'] !== school.school_name) fail('单位名称不符')
      if (t.single) {
        const key = `${t.name}:${id}`
        if (seen.has(key)) fail(`${t.name}存在重复身份证号码`)
        seen.add(key)
        if (primary.has(id) && primary.get(id) !== name) fail('两张主表姓名不一致')
        primary.set(id, name)
      }
    }
    for (const r of entries) if (!hrDefinition(r.table).single && primary.get(String(r.values[hrDefinition(r.table).identity]).trim().toUpperCase()) !== String(r.values['姓名']).trim()) fail('子表人员必须关联本校主表中姓名一致的人员')
  }
  function checkFields(a, old, values) {
    for (const key of Object.keys(values)) if (values[key] !== (old?.[key] ?? null) && !permitted(a, key)) fail(`当前岗位不能修改：${key}`, 403)
  }
  function plan(a, pkg, enforceFields = false) {
    const code = schoolAccounts.fiscalCode(a.school)
    if (pkg.schoolCode !== code || pkg.schoolName !== a.school.school_name) fail('导入学校与当前学校不符', 403)
    const existing = rows(a.school.id).map(payload), map = new Map(existing.map(r => [`${r.table}:${r.uid}`, r]))
    let inserted = 0, updated = 0, unchanged = 0
    const expected = []
    for (const r of pkg.rows) {
      rejectMaskedBank(r.values)
      const key = `${r.table}:${r.uid}`, old = map.get(key)
      expected.push([key, old?.revision ?? 0])
      if (old && hrEqual(old.values, r.values)) { unchanged++; continue }
      if (old && !hrEqual(old.values, r.base)) fail('网页已有其他修改，请先核对，不能覆盖')
      if (enforceFields || !a.canManage) checkFields(a, old?.values, r.values)
      if (old) updated++; else inserted++
      map.set(key, { ...r, revision: (old?.revision ?? 0) + 1 })
    }
    validate(a.school, [...map.values()])
    return { inserted, updated, unchanged, expected }
  }
  function save(user, school, row, old) {
    db.prepare(`INSERT INTO hr_worksheet_rows VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(school_id,table_name,uid) DO UPDATE SET
      values_json=excluded.values_json,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=excluded.updated_at`).run(school.id,row.table,row.uid,old ? old.base_json : row.base ? JSON.stringify(row.base) : null,JSON.stringify(row.values),(old?.revision ?? 0)+1,user.username,new Date().toISOString())
    event(user,school.id,null,'worksheet-save',{table:row.table,uid:row.uid,before:old ? JSON.parse(old.values_json) : null,after:row.values})
  }
  function handle(path, method, body, url, user, a) {
    const school = a.school
    if (path === '/api/hr/rows/statistics' && method === 'GET') return {...summarizeHrWorksheets(rows(school.id).map(payload)),schoolName:school.school_name,generatedAt:new Date().toISOString()}
    if (path === '/api/hr/tables' && method === 'GET') return hrTables.map(t => ({...t, editable: t.fields.filter(f => permitted(a,f)), count: rows(school.id).filter(r=>r.table_name===t.name).length}))
    if (path === '/api/hr/rows' && method === 'GET') {
      const table = hrDefinition(url.searchParams.get('table')), q = (url.searchParams.get('q') || '').trim(), person = url.searchParams.get('person') || ''
      const offset = Number(url.searchParams.get('offset') || 0)
      if (!Number.isSafeInteger(offset) || offset < 0) fail('分页无效')
      const filtered = rows(school.id).filter(r=>r.table_name===table.name).map(payload).map(r=>visibleRow(a,r)).filter(r=>(!q || Object.values(r.values).some(v=>String(v ?? '').includes(q))) && (!person || String(r.values[table.identity]) === person))
      return {total:filtered.length,rows:filtered.slice(offset,offset+100)}
    }
    if (path === '/api/hr/rows' && method === 'POST') return transaction(()=>{
      const table = hrDefinition(body.table), values = hrValues(table.name,body.values)
      if (!a.canManage && !['hr','hr_finance'].includes(a.role) && !body.uid) fail('仅人事或管理员可以新增人员记录',403)
      const uid = body.uid || `web:${randomUUID()}`
      const old = db.prepare('SELECT * FROM hr_worksheet_rows WHERE school_id=? AND table_name=? AND uid=?').get(school.id,table.name,uid)
      if (body.uid && !old) fail('记录不存在',404)
      if (old && body.revision !== old.revision) fail('记录已修改，请刷新重新核对',409)
      const before = old ? JSON.parse(old.values_json) : null
      restoreProtectedValue(a,values,before)
      if (before && (before[table.identity] !== values[table.identity] || before['姓名'] !== values['姓名'])) fail('人员身份不能直接变更，请单独核实')
      checkFields(a,before,values)
      const row = {table:table.name,uid,base:old?.base_json ? JSON.parse(old.base_json) : null,values}
      validate(school,[...rows(school.id).filter(r=>r.table_name!==table.name || r.uid!==uid).map(payload),row])
      save(user,school,row,old)
      return {uid}
    })
    if (path === '/api/hr/rows/excel-export' && method === 'GET') return {schoolCode:schoolAccounts.fiscalCode(school),schoolName:school.school_name,generatedAt:new Date().toISOString(),restrictedFields:canReadBank(a)?[]:[bankField],rows:rows(school.id).map(r=>({...visibleRow(a,payload(r)),updatedAt:r.updated_at,updatedBy:r.updated_by}))}
    if (path === '/api/hr/rows/excel-preview' && method === 'POST') {
      if(body?.format!=='gongzi.hr-excel'||body.version!==1||!['edit','legacy'].includes(body.purpose)||!Array.isArray(body.rows)||body.rows.length>20000)fail('Excel回导格式无效')
      if(body.schoolCode!==schoolAccounts.fiscalCode(school)||body.schoolName!==school.school_name)fail('导入学校与当前学校不符',403)
      if(Array.isArray(body.errors)&&body.errors.length)fail('Excel存在错误行，请先修正')
      const errors=[],entries=[],seen=new Set(),legacyRows=body.purpose==='legacy'?rows(school.id):[]
      for(const [index,r] of body.rows.entries()){
        try{
          const t=hrDefinition(r.table),values=hrValues(t.name,r.values)
          let old
          if(body.purpose==='legacy'){
            if(r.uid||r.revision!==0)throw Error('旧模板不能声明记录标识或版本')
            const candidates=legacyRows.filter(row=>row.table_name===t.name&&String(JSON.parse(row.values_json)[t.identity]).trim().toUpperCase()===String(values[t.identity]).trim().toUpperCase())
            if(t.single){if(candidates.length>1)throw Error('人员匹配不唯一');old=candidates[0]}
            else if(candidates.length){const exact=candidates.filter(row=>hrEqual(JSON.parse(row.values_json),values));if(exact.length!==1)throw Error('旧子表无法唯一判断修改或新增，请使用编辑回导文件');old=exact[0]}
          }else if(r.uid){
            if(typeof r.uid!=='string'||!Number.isSafeInteger(r.revision))throw Error('记录标识或版本无效')
            old=db.prepare('SELECT * FROM hr_worksheet_rows WHERE school_id=? AND table_name=? AND uid=?').get(school.id,t.name,r.uid)
            if(!old||old.revision!==r.revision)throw Error('记录不存在或版本已变化，请重新导出')
          }else if(r.revision!==0)throw Error('新增记录版本须为空或0')
          if(!old&&!a.canManage&&!['hr','hr_finance'].includes(a.role))throw Error('仅人事或管理员可新增记录')
          const resolvedUid=old?.uid||r.uid,key=t.name+':'+(resolvedUid||JSON.stringify(values))
          if(seen.has(key))throw Error('重复记录标识')
          seen.add(key)
          const before=old?JSON.parse(old.values_json):null
          restoreProtectedValue(a,values,before)
          if(before&&(before[t.identity]!==values[t.identity]||before['姓名']!==values['姓名']))throw Error('人员身份不能通过回导变更')
          checkFields(a,before,values)
          entries.push({table:t.name,uid:resolvedUid||`web:${randomUUID()}`,base:before,values})
        }catch(error){errors.push({row:Number.isSafeInteger(r?.line)?r.line:index+1,table:r?.table||'',message:error.message})}
      }
      if(errors.length)return {errors,rows:[],inserted:0,updated:0,unchanged:0}
      const pkg=parseHrExchange({format:'gongzi.hr-worksheets',version:1,schoolCode:body.schoolCode,schoolName:body.schoolName,rows:entries})
      const result=plan(a,pkg,true),id=randomUUID()
      db.prepare('INSERT INTO hr_worksheet_imports VALUES(?,?,?,?,?,?,NULL)').run(id,school.id,user.id,JSON.stringify({kind:'excel',exchange:pkg}),JSON.stringify(result.expected),new Date().toISOString())
      return {id,...result,rows:pkg.rows.map(r=>visibleRow(a,r)),errors:[]}
    }
    if (path === '/api/hr/rows/export' && method === 'GET') {
      if(!a.canManage)fail('完整七表交换文件仅学校管理员可导出；查询请使用按岗位处理的Excel或CSV',403)
      const exported=rows(school.id).map(payload).map(({revision,...r})=>r)
      const hasEvents=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hr_person_events'").get()
      const identityCorrections=hasEvents?db.prepare("SELECT * FROM hr_person_events WHERE school_id=? AND kind='identity' ORDER BY rowid").all(school.id).map(e=>{const before=JSON.parse(e.before_json),after=JSON.parse(e.after_json);return {id:e.id,personUid:e.person_uid,beforeIdentity:before.current_identity,beforeName:before.current_name,identity:after.identity,name:after.name,basis:e.basis,actor:e.actor_name,effectiveDate:e.effective_date,affected:after.affected.map(r=>({table:r.table,uid:r.uid}))}}):[]
      return parseHrExchange({format:'gongzi.hr-worksheets',version:identityCorrections.length?2:1,schoolCode:schoolAccounts.fiscalCode(school),schoolName:school.school_name,rows:exported,...(identityCorrections.length?{identityCorrections}:{})})
    }
    if (path === '/api/hr/rows/import-preview' && method === 'POST') {
      if (!a.canManage) fail('初始资料导入须学校管理员办理',403)
      if(body?.version!==1)fail('网页接收仅允许桌面原值快照；身份更正请走管理员更正入口')
      const pkg = parseHrExchange(body), result = plan(a,pkg), id = randomUUID()
      db.prepare('INSERT INTO hr_worksheet_imports VALUES(?,?,?,?,?,?,NULL)').run(id,school.id,user.id,JSON.stringify(pkg),JSON.stringify(result.expected),new Date().toISOString())
      return {id,...result,rows:pkg.rows}
    }
    if (path === '/api/hr/rows/import-apply' && method === 'POST') return transaction(()=>{
      const stage = db.prepare('SELECT * FROM hr_worksheet_imports WHERE id=? AND school_id=? AND actor_id=?').get(body.id,school.id,user.id)
      if (!stage || stage.applied_at) fail('预览不存在或已经导入，请重新预览')
      const stored=JSON.parse(stage.package_json),excel=stored.kind==='excel'
      if(!excel&&!a.canManage)fail('仅学校管理员可确认导入',403)
      const pkg = parseHrExchange(excel?stored.exchange:stored), result = plan(a,pkg,excel)
      if (JSON.stringify(result.expected) !== stage.expected_json) fail('预览后数据已变化，请重新预览',409)
      for (const row of pkg.rows) {
        const old = db.prepare('SELECT * FROM hr_worksheet_rows WHERE school_id=? AND table_name=? AND uid=?').get(school.id,row.table,row.uid)
        if (!old || !hrEqual(JSON.parse(old.values_json),row.values)) save(user,school,row,old)
        if (!excel && hrEqual(row.base,row.values)) {
          db.prepare('UPDATE hr_worksheet_rows SET base_json=?,revision=revision+1 WHERE school_id=? AND table_name=? AND uid=?').run(JSON.stringify(row.values),school.id,row.table,row.uid)
          event(user,school.id,null,'worksheet-baseline',{table:row.table,uid:row.uid})
        }
      }
      db.prepare('UPDATE hr_worksheet_imports SET applied_at=? WHERE id=?').run(new Date().toISOString(),stage.id)
      return result
    })
    if (path === '/api/hr/rows/history' && method === 'GET') return db.prepare("SELECT actor_name,created_at,detail_json FROM hr_events WHERE school_id=? AND action='worksheet-save' ORDER BY id DESC LIMIT 100").all(school.id).map(r=>{const detail=JSON.parse(r.detail_json);return {actor_name:r.actor_name,created_at:r.created_at,detail:{...detail,before:visibleValues(a,detail.before),after:visibleValues(a,detail.after)}}})
    fail('人事表接口不存在',404)
  }
  return {handle}
}
module.exports = {createHrWorksheets}
