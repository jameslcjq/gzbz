const path=require('node:path')
function registerUnifiedEntry(app,{config,readPortalSession,rewriteCookiePath,clearCookie,signPortalSession,cookie}){
 const travel=new URL(config.travelLoginUrl).origin
 async function request(req,route,options={}){
  const response=await fetch(travel+route,{...options,headers:{cookie:req.headers.cookie||'',...options.headers},signal:AbortSignal.timeout(10000)})
  if(response.status===401)return null
  const payload=await response.json()
  if(!response.ok||!payload.success)throw Error(`协作接口 ${route} 返回 ${response.status}`)
  return payload.data
 }
 async function admin(req){const user=await request(req,'/api/auth/me');return Boolean(user&&!user.must_change_password&&['admin','superadmin'].includes(user.role)&&readPortalSession(req)?.username===user.username)}
 const safe=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(error=>{console.error('Unified entry:',error.message);res.status(502).type('text').send('统一入口暂时不可用，请稍后重试')})
 app.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');next()})
 app.get('/entry.js',(req,res)=>res.sendFile(path.join(__dirname,'entry.js')))
 app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'entry.html')))
 app.get('/entry-context',safe(async(req,res)=>{
  const user=await request(req,'/api/auth/me')
  if(!user)return res.status(401).json({error:'请先登录'})
  if(user.must_change_password)return res.json({user,schools:[],modules:[],mustChangePassword:true})
  const isAdmin=Boolean(['admin','superadmin'].includes(user.role)&&readPortalSession(req)?.username===user.username)
  if(['admin','superadmin'].includes(user.role)&&!isAdmin)return res.status(401).json({error:'请从统一入口重新登录管理员账号'})
  const [hr,invoice,travelSchools]=await Promise.all([request(req,'/api/hr/context'),request(req,'/api/invoices/context'),request(req,'/api/schools')])
  const schools=new Map()
  const add=(school,key,label,url,role)=>{
   if(!schools.has(school.id))schools.set(school.id,{id:school.id,name:school.school_name,code:school.school_code,modules:[]})
   schools.get(school.id).modules.push({key,label,url:url+'?school_id='+school.id,role})
  }
  for(const s of hr?.schools||[])add(s,'hr','人事与工资协作','/travel/hr.html',s.canManage?'学校管理员':s.role)
  for(const s of invoice?.schools||[])add(s,'invoice','发票登记','/travel/invoices.html',s.role)
  for(const s of travelSchools||[])if(s.eligible&&(isAdmin||['school_admin','approver','teacher'].includes(s.user_school_role)))add(s,'travel','差旅登记','/travel/',s.user_school_role||'系统管理员')
  const modules=isAdmin?[{key:'bureau',label:'教育局报表管理',url:'/admin-portal/sso/bureau'},{key:'admin',label:'系统与学校管理',url:'/admin-portal/manage'},{key:'collect',label:'经费年报管理',url:'/admin-portal/sso/collect'},{key:'license',label:'授权管理',url:'/admin-portal/license'}]:[]
  res.json({user,schools:[...schools.values()],modules,mustChangePassword:false})
 }))
 app.get('/entry-admin-check',safe(async(req,res)=>res.sendStatus(await admin(req)?204:401)))
 app.post('/login',safe(async(req,res,next)=>{
  const origin=req.headers.origin,host=req.headers['x-forwarded-host']||req.headers.host
  if(origin!==`https://${host}`&&!(process.env.ENTRY_TEST_ORIGIN&&origin===process.env.ENTRY_TEST_ORIGIN))return res.status(403).send('请从本站统一入口登录')
  const response=await fetch(config.travelLoginUrl,{method:'POST',headers:{'content-type':'application/json','x-forwarded-proto':'https','x-forwarded-for':req.headers['x-real-ip']||req.socket.remoteAddress},body:JSON.stringify({username:req.body.username,password:req.body.password}),signal:AbortSignal.timeout(10000)})
  if(response.status===401||response.status===429)return res.redirect('/?login=failed')
  if(!response.ok)throw Error('账号服务暂时不可用')
  const data=await response.json()
  if(!data.success||!data.data||!response.headers.get('set-cookie'))throw Error('账号服务未返回有效会话')
  const isAdmin=!data.data.must_change_password&&['admin','superadmin'].includes(data.data.role)
  res.setHeader('Set-Cookie',[isAdmin?cookie(config.sessionCookie,signPortalSession(data.data.username),{path:'/'}):clearCookie(config.sessionCookie,'/'),clearCookie('admin_token','/collect/'),clearCookie('stcw_license_admin_session','/api/license/admin'),clearCookie('travel_session','/travel/'),rewriteCookiePath(response.headers.get('set-cookie'),'/')])
  res.redirect('/')
 }))
 app.get('/logout',safe(async(req,res,next)=>{await request(req,'/api/auth/logout',{method:'POST'});next()}))
 // All legacy admin routes still require their native checks, plus the live shared session.
 app.use(safe(async(req,res,next)=>{
  if(['/login','/logout','/healthz'].includes(req.path))return next()
  if(!await admin(req))return res.redirect('/?next='+encodeURIComponent(req.path==='/sso/travel'?(req.query.target==='hr'?'/travel/hr.html':'/travel/'):req.originalUrl.startsWith('/sso/')?'/admin-portal'+req.originalUrl:'/admin-portal/manage'))
  next()
 }))
}
module.exports={registerUnifiedEntry}
