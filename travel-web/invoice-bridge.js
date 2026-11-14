const {createHmac}=require('node:crypto')
function createInvoiceBridge(context){
 const {authDb,hrDb,schoolAccounts,getUser,getSchool,schoolRole,isSuperAdmin,isSchoolEligible,readJson,sendJson,publicOrigin,secret,serverUrl,hashPassword}=context
 const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})}
 function access(user,school){
  if(!school||!school.enabled||!isSchoolEligible(school))return null
  if(isSuperAdmin(user)||schoolRole(user,school.id)==='school_admin')return 'admin'
  const explicit=hrDb.prepare('SELECT role FROM hr_roles WHERE user_id=? AND school_id=?').get(user.id,school.id)
  const role=explicit?explicit.role:schoolAccounts.roleFor(user.id,school.id)
  return ['finance','hr_finance'].includes(role)?'finance':schoolRole(user,school.id)==='invoice_registrar'?'registrar':null
 }
 function accountList(schoolId){
  return authDb.prepare("SELECT u.id,u.username,u.display_name,u.disabled,u.must_change_password,m.role FROM user_schools m JOIN users u ON u.id=m.user_id WHERE m.school_id=? AND m.role IN ('invoice_registrar','invoice_registrar_disabled') ORDER BY u.username").all(schoolId)
 }
 function saveAccount(schoolId,body){
  if(!body||!['create','assign','enable','disable'].includes(body.action))fail('账号操作无效')
  authDb.exec('BEGIN IMMEDIATE')
  try{
   let id
   if(body.action==='create'){
    const username=typeof body.username==='string'?body.username.trim():'',name=typeof body.display_name==='string'?body.display_name.trim():''
    if(!/^[A-Za-z0-9_.@-]{3,64}$/.test(username)||!name||name.length>100)fail('请填写有效账号和姓名')
    if(authDb.prepare('SELECT 1 FROM users WHERE username=?').get(username))fail('账号已存在，请为本校已有账号授权',409)
    id=Number(authDb.prepare("INSERT INTO users(username,display_name,password_hash,role,disabled,must_change_password) VALUES(?,?,?,'invoice_registrar',0,1)").run(username,name,hashPassword('admin123')).lastInsertRowid)
    authDb.prepare("INSERT INTO user_schools(user_id,school_id,role) VALUES(?,?,'invoice_registrar')").run(id,schoolId)
   }else{
    id=Number(body.user_id)
    if(!Number.isSafeInteger(id)||id<=0)fail('账号编号无效')
    const user=authDb.prepare('SELECT * FROM users WHERE id=?').get(id)
    if(!user||isSuperAdmin(user)||schoolAccounts.roleFor(id,schoolId)==='admin')fail('不可管理该账号',403)
    const membership=authDb.prepare('SELECT role FROM user_schools WHERE user_id=? AND school_id=?').get(id,schoolId)
    if(membership&&!['invoice_registrar','invoice_registrar_disabled'].includes(membership.role))fail('该账号已有其他学校岗位，不能覆盖',409)
    if(body.action==='assign'){
     const hr=hrDb.prepare("SELECT 1 FROM hr_roles WHERE user_id=? AND school_id=? AND role!='none'").get(id,schoolId)
     if(!membership&&!hr&&!schoolAccounts.roleFor(id,schoolId))fail('账号不属于当前学校',403)
     authDb.prepare("INSERT INTO user_schools(user_id,school_id,role) VALUES(?,?,'invoice_registrar') ON CONFLICT(user_id,school_id) DO UPDATE SET role=excluded.role").run(id,schoolId)
    }else{
     if(!membership)fail('该学校没有此登记员',403)
     authDb.prepare('UPDATE user_schools SET role=? WHERE user_id=? AND school_id=?').run(body.action==='enable'?'invoice_registrar':'invoice_registrar_disabled',id,schoolId)
    }
   }
   authDb.exec('COMMIT');return {user_id:id}
  }catch(error){authDb.exec('ROLLBACK');throw error}
 }
 async function handle(req,res,url){
  if(!url.pathname.startsWith('/api/invoices/'))return false
  res.setHeader('Cache-Control','no-store')
  try{
   const user=getUser(req)
   if(!user||authDb.prepare('SELECT disabled FROM users WHERE id=?').get(user.id)?.disabled!==0)fail('请先登录学校账号',401)
   if(user.must_change_password)fail('首次登录须先修改初始密码',403)
   if(url.pathname==='/api/invoices/context'&&req.method==='GET'){
    const schools=authDb.prepare('SELECT * FROM schools WHERE enabled=1 ORDER BY school_code').all().map(s=>({...s,invoiceRole:access(user,s)})).filter(s=>s.invoiceRole).map(s=>({id:s.id,school_name:s.school_name,school_code:schoolAccounts.fiscalCode(s),role:s.invoiceRole}))
    sendJson(res,200,{success:true,data:{user:{username:user.username,display_name:user.display_name},schools,configured:Boolean(secret&&serverUrl)}});return true
   }
   if(!secret||secret.length<32||!serverUrl)fail('发票协作服务尚未配置',503)
   const schoolId=Number(url.searchParams.get('school_id'))
   if(!Number.isSafeInteger(schoolId)||schoolId<=0)fail('学校编号无效')
   const school=getSchool(schoolId),role=access(user,school)
   if(!role)fail('无该学校发票访问权限',403)
   const suffix=url.pathname.slice('/api/invoices'.length)
   if(suffix==='/accounts'){
    if(role!=='admin')fail('仅学校管理员可管理登记员',403)
    if(req.method==='GET'){sendJson(res,200,{success:true,data:{items:accountList(schoolId),candidates:[...new Set([...hrDb.prepare("SELECT user_id FROM hr_roles WHERE school_id=? AND role!='none'").all(schoolId).map(row=>row.user_id),...schoolAccounts.list(schoolId).map(row=>row.user_id)])].map(id=>authDb.prepare('SELECT id,username,display_name,disabled FROM users WHERE id=?').get(id)).filter(row=>row&&!row.disabled&&!isSuperAdmin(row)&&schoolAccounts.roleFor(row.id,schoolId)!=='admin'&&!authDb.prepare('SELECT 1 FROM user_schools WHERE user_id=? AND school_id=?').get(row.id,schoolId))}});return true}
    if(req.method!=='POST')fail('请求方法无效',405)
    if(req.headers.origin!==(publicOrigin||`http://${req.headers.host}`)||req.headers['x-invoice-request']!=='1'||!String(req.headers['content-type']).startsWith('application/json'))fail('请求来源无效',403)
    const length=Number(req.headers['content-length']);if(!Number.isSafeInteger(length)||length<=0||length>65536)fail('请求过大或缺少长度',413)
    sendJson(res,200,{success:true,data:saveAccount(schoolId,await readJson(req))});return true
   }
   const catalog=['/subjects','/payees','/duplicates','/payee-management','/payee-history'].includes(suffix)
   if(!catalog&&!/^\/records(?:\/[a-zA-Z0-9_-]{1,120}(?:\/(?:history|conflicts|workflow|attachments(?:\/[a-zA-Z0-9_-]{1,120})?))?)?$/.test(suffix))fail('接口不存在',404)
   const upload=suffix.endsWith('/attachments')&&req.method==='POST'
   const download=/\/attachments\/[a-zA-Z0-9_-]+$/.test(suffix)
   const writing=(suffix==='/payee-management'&&req.method==='POST')||/^\/records\/excel-(preview|apply)$/.test(suffix)||suffix.endsWith('/workflow')||(suffix==='/records'&&req.method==='POST')||upload
   if(req.method!==(writing?'POST':'GET'))fail('请求方法无效',405)
   let body
   if(writing){
    if(req.headers.origin!==(publicOrigin||`http://${req.headers.host}`)||req.headers['x-invoice-request']!=='1'||!String(req.headers['content-type']).startsWith(upload?'multipart/form-data;':'application/json'))fail('请求来源无效',403)
    const length=Number(req.headers['content-length']);if(!Number.isSafeInteger(length)||length<=0||length>(upload?8*1024*1024:65536))fail('请求过大或缺少长度',413)
    if(!upload)body=await readJson(req)
   }
   const payload=Buffer.from(JSON.stringify({kind:'invoice-web',sub:`web:${user.id}`,role,schoolCode:schoolAccounts.fiscalCode(school),exp:Math.floor(Date.now()/1000)+30})).toString('base64url')
   const token=payload+'.'+createHmac('sha256',secret).update(payload).digest('base64url')
   const target=new URL('/api/fpgl/web'+suffix.replace(/^\/records/,'/invoices'),serverUrl)
   for(const key of ['q','offset'])if(url.searchParams.has(key))target.searchParams.set(key,url.searchParams.get(key))
   const response=await fetch(target,{method:req.method,headers:{Authorization:`Bearer ${token}`,...(upload?{'Content-Type':req.headers['content-type']}:body?{'Content-Type':'application/json'}:{})},...(upload?{body:req,duplex:'half'}:body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000),redirect:'error'})
   if(download&&response.ok){
    const bytes=Buffer.from(await response.arrayBuffer())
    res.writeHead(200,{'Content-Type':response.headers.get('content-type'),'Content-Disposition':response.headers.get('content-disposition'),'Content-Length':bytes.length,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});res.end(bytes);return true
   }
   const data=await response.json()
   sendJson(res,response.status,response.ok?{success:true,data}:{success:false,error:data.error||'发票服务请求失败'})
  }catch(error){sendJson(res,error.status||502,{success:false,error:error.status?error.message:'发票服务暂时无法连接，请稍后重试'})}
  return true
 }
 return {handle}
}
module.exports={createInvoiceBridge}
