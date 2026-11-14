const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),http=require('node:http'),crypto=require('node:crypto')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'unified-entry-')),children=[]
const port=()=>new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})})
async function main(){
 const tp=await port(),pp=await port(),lp=await port(),travel=`http://127.0.0.1:${tp}`,portal=`http://127.0.0.1:${pp}`,password='fixture-admin-password-123'
 let licenseDown=false,licenseCalls=0;const license=http.createServer(async(req,res)=>{licenseCalls++;const parts=[];for await(const b of req)parts.push(b);const body=JSON.parse(Buffer.concat(parts));if(licenseDown||body.password!=='fixture-service-password'){res.statusCode=503;return res.end('{}')}res.setHeader('set-cookie','fixture_license=1; Path=/');res.end('{}')});await new Promise(r=>license.listen(lp,'127.0.0.1',r))
 const common={...process.env,NODE_PATH:process.env.NODE_PATH||path.resolve(__dirname,'../../travel-web/node_modules'),PORTAL_ENV_FILE:path.join(root,'absent'),TRAVEL_WEB_HOST:'127.0.0.1',TRAVEL_WEB_PORT:String(tp),TRAVEL_WEB_DB:path.join(root,'travel.sqlite'),TRAVEL_HR_DB:path.join(root,'hr.sqlite'),TRAVEL_WEB_ADMIN_PASSWORD:password,TRAVEL_WEB_SESSION_SECRET:'fixture-session',TRAVEL_WEB_PUBLIC_BASE_URL:'',TRAVEL_AUTH_CENTER_URL:'',AUTH_CENTER_URL:'',TRAVEL_SYNC_TOKEN:''}
 const start=(file,env)=>{const c=spawn(process.execPath,[file],{env,windowsHide:true});children.push(c);let output='';c.stdout.on('data',b=>output+=b);c.stderr.on('data',b=>output+=b);c.output=()=>output;return c}
 let t=start(process.env.ENTRY_TRAVEL_SERVER||path.resolve(__dirname,'../../travel-web/server.js'),common)
 const hash='pbkdf2_sha256$160000$fixture$'+crypto.pbkdf2Sync(password,'fixture',160000,32,'sha256').toString('base64url')
 const p=start(process.env.ENTRY_PORTAL_SERVER||path.join(__dirname,'server.js'),{...common,PORTAL_PORT:String(pp),PORTAL_HOST:'127.0.0.1',PORTAL_SESSION_SECRET:'fixture-portal',SUPER_ADMIN_PASSWORD_HASH:hash,SUPER_ADMIN_PASSWORD:'obsolete-must-not-be-used',LICENSE_SERVICE_PASSWORD:'fixture-service-password',SUPER_ADMIN_USERNAME:'admin',BUREAU_JWT_SECRET:'fixture-jwt',COLLECT_ADMIN_TOKEN:'fixture-collect',TRAVEL_LOGIN_URL:travel+'/api/auth/login',LICENSE_LOGIN_URL:`http://127.0.0.1:${lp}/login`,ENTRY_TEST_ORIGIN:portal})
 const ready=async(base,route,c)=>{for(let i=0;i<100;i++){if(c.exitCode!==null)throw Error(c.output());try{if((await fetch(base+route)).ok)return}catch{}await new Promise(r=>setTimeout(r,100))}throw Error(c.output())}
 const api=async(route,body,cookie='')=>{const r=await fetch(travel+route,{method:body?'POST':'GET',headers:{cookie,origin:travel,'content-type':'application/json','x-hr-request':'1'},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 const login=async(username,pw)=>{const r=await fetch(portal+'/login',{method:'POST',redirect:'manual',headers:{origin:portal,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username,password:pw})});return {status:r.status,cookie:r.headers.getSetCookie().filter(c=>!c.includes('Max-Age=0')).map(c=>c.split(';')[0]).join('; ')}}
 try{
  await ready(travel,'/api/health',t);await ready(portal,'/healthz',p)
  let admin=(await api('/api/auth/login',{username:'admin',password})).cookie
  const school=(await api('/api/schools',{school_code:'999991',school_name:'虚构入口学校'},admin)).data
  const schoolB=(await api('/api/schools',{school_code:'999992',school_name:'虚构另一学校'},admin)).data
  const account=(username,role,s=school)=>api('/api/hr/accounts?school_id='+s.id,{username,display_name:'虚构用户',password:'fixture-password-12345',role},admin)
  const hr=await account('fixture-hr','hr');assert.equal(hr.success,true)
  await account('fixture-finance','finance');await account('fixture-joint','hr_finance')
  await account('fixture-other','hr',schoolB)
  const DB=Number(process.versions.node.split('.')[0])>=22?require('node:sqlite').DatabaseSync:require('better-sqlite3'),fixtureDb=new DB(path.join(root,'travel.sqlite'))
  fixtureDb.prepare("UPDATE users SET must_change_password=1 WHERE username='fixture-other'").run();fixtureDb.close()
  const get=(route,cookie)=>fetch(portal+route,{headers:{cookie},redirect:'manual'})
  if(process.env.ENTRY_VISUAL){
   const vp=await port(),proxy=http.createServer(async(req,res)=>{try{
    if(req.url.startsWith('/shared-ui/')){res.setHeader('content-type','text/css');return res.end(fs.readFileSync(path.resolve(__dirname,'../theme/unified.css')))}
    const target=req.url.startsWith('/travel/')?travel:portal,route=req.url.startsWith('/travel/')?req.url.slice(7):req.url.startsWith('/admin-portal/')?req.url.slice(13):req.url
    const parts=[];for await(const b of req)parts.push(b);const headers={...req.headers,host:new URL(target).host};if(headers.origin)headers.origin=target;delete headers['content-length']
    const upstream=await fetch(target+route,{method:req.method,headers,body:parts.length?Buffer.concat(parts):undefined,redirect:'manual'});res.statusCode=upstream.status
    for(const name of ['content-type','location'])if(upstream.headers.has(name))res.setHeader(name,upstream.headers.get(name))
    const cookies=upstream.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies)
    const bytes=Buffer.from(await upstream.arrayBuffer());res.end(upstream.headers.get('content-type')?.includes('text/html')&&target===travel?bytes.toString().replace('</head>','<script src="/admin-portal/entry.js" defer></script></head>'):bytes)
   }catch(e){res.statusCode=500;res.end(e.message)}});await new Promise(r=>proxy.listen(vp,'127.0.0.1',r))
   try{await new Promise((resolve,reject)=>{const env={...process.env,ENTRY_BROWSER_BASE:`http://127.0.0.1:${vp}`};delete env.ELECTRON_RUN_AS_NODE;const browser=spawn(path.resolve(__dirname,'../../app/node_modules/electron/dist/electron.exe'),[path.join(__dirname,'test-browser.cjs')],{env,windowsHide:true,stdio:'inherit'});browser.on('exit',code=>code===0?resolve():reject(Error('Browser failed '+code)))})}finally{proxy.closeAllConnections();await new Promise(r=>proxy.close(r))}
  }
  assert.equal((await get('/entry-context','')).status,401)
  assert.equal((await login('fixture-hr','wrong')).status,302)
  const signed=await login('fixture-hr','fixture-password-12345');assert.equal(signed.status,302)
  let context=await(await get('/entry-context',signed.cookie)).json()
  assert.deepEqual(context.schools.map(s=>s.id),[school.id]);assert.deepEqual(context.schools[0].modules.map(m=>m.key),['hr']);assert.deepEqual(context.modules,[])
  assert.equal((await get('/entry-admin-check',signed.cookie)).status,401)
  const first=await login('fixture-other','fixture-password-12345');assert.equal((await(await get('/entry-context',first.cookie)).json()).mustChangePassword,true)
  const changed=await api('/api/auth/change-password',{current_password:'fixture-password-12345',new_password:'fixture-new-password-67890'},first.cookie);assert.equal(changed.success,true)
  assert.equal((await get('/entry-context',first.cookie)).status,401)
  const relogin=await login('fixture-other','fixture-new-password-67890');assert.equal((await(await get('/entry-context',relogin.cookie)).json()).mustChangePassword,false)
  assert.equal((await get('/sso/bureau',signed.cookie)).status,302)
  assert.equal((await api('/api/hr/tables?school_id='+schoolB.id,null,signed.cookie)).status,403)
  for(const name of ['fixture-finance','fixture-joint']){const session=await login(name,'fixture-password-12345'),c=await(await get('/entry-context',session.cookie)).json();assert.deepEqual(c.schools[0].modules.map(m=>m.key),['hr','invoice'])}
  const superSession=await login('admin',password);assert.equal(superSession.status,302)
  assert.equal((await get('/entry-admin-check',superSession.cookie)).status,204)
  assert.equal((await(await get('/entry-context',superSession.cookie)).json()).modules.length,4)
  await get('/logout',superSession.cookie);assert.equal((await get('/entry-admin-check',superSession.cookie)).status,401)
  // R-AUTH-20261114: one password authority; compatibility service never sees user password.
  const beforeCalls=licenseCalls
  const active=await login('admin',password),second=await login('admin',password)
  assert.equal((await get('/entry-admin-check',active.cookie)).status,204)
  assert.equal(licenseCalls,beforeCalls)
  assert.equal((await get('/license',active.cookie)).status,302)
  licenseDown=true
  assert.equal((await get('/license',active.cookie)).status,502)
  const duringFailure=await login('admin',password)
  assert.equal((await get('/entry-admin-check',duringFailure.cookie)).status,204)
  licenseDown=false
  const newPassword='fixture-central-admin-98765'
  const badChange=await api('/api/auth/change-password',{current_password:'wrong',new_password:newPassword},active.cookie)
  assert.equal(badChange.success,false)
  assert.equal((await get('/entry-admin-check',active.cookie)).status,204)
  const changedAdmin=await api('/api/auth/change-password',{current_password:password,new_password:newPassword},active.cookie)
  assert.equal(changedAdmin.success,true)
  for(const session of [active,second,duringFailure]){
   assert.equal((await get('/entry-admin-check',session.cookie)).status,401)
   assert.equal((await get('/entry-context',session.cookie)).status,401)
   assert.equal((await get('/license',session.cookie)).status,302)
  }
  assert.equal((await login('admin',password)).cookie,'')
  await new Promise(resolve=>{t.once('exit',resolve);t.kill()})
  t=start(process.env.ENTRY_TRAVEL_SERVER||path.resolve(__dirname,'../../travel-web/server.js'),common)
  await ready(travel,'/api/health',t)
  const afterRestart=await login('admin',newPassword)
  assert.equal((await get('/entry-admin-check',afterRestart.cookie)).status,204)
  assert.equal((await login('admin',password)).cookie,'')
  assert.equal((await get('/license',afterRestart.cookie)).status,302)
  admin=(await api('/api/auth/login',{username:'admin',password:newPassword})).cookie
  const disableDb=new DB(path.join(root,'travel.sqlite'))
  disableDb.prepare("UPDATE users SET disabled=1 WHERE username='admin'").run()
  assert.equal((await get('/entry-admin-check',afterRestart.cookie)).status,401)
  assert.equal((await get('/sso/bureau',afterRestart.cookie)).status,302)
  assert.equal((await login('admin',newPassword)).cookie,'')
  disableDb.prepare("UPDATE users SET disabled=0 WHERE username='admin'").run();disableDb.close()
  const schoolAdmin=await login('999991admin','admin123')
  assert.equal((await(await get('/entry-context',schoolAdmin.cookie)).json()).mustChangePassword,true)
  assert.equal((await api('/api/auth/change-password',{current_password:'admin123',new_password:'fixture-school-password-123'},schoolAdmin.cookie)).success,true)
  const schoolAdminNew=await login('999991admin','fixture-school-password-123')
  const schoolContext=await(await get('/entry-context',schoolAdminNew.cookie)).json()
  assert.deepEqual(schoolContext.modules,[]);assert.deepEqual(schoolContext.schools.map(s=>s.id),[school.id])
  assert.equal((await get('/entry-admin-check',schoolAdminNew.cookie)).status,401)
  // R-ADMIN-FOUR-20261114: school roles cannot reach any global management entry or write schools.
  for(const session of [schoolAdminNew,signed,await login('fixture-finance','fixture-password-12345'),await login('fixture-joint','fixture-password-12345')]){
   assert.deepEqual((await(await get('/entry-context',session.cookie)).json()).modules,[])
   assert.equal((await get('/entry-admin-check',session.cookie)).status,401)
   const calls=licenseCalls
   for(const route of ['/sso/bureau','/manage','/sso/collect','/license']){
    const response=await get(route,session.cookie)
    assert.equal(response.status,302,route)
    assert.ok(response.headers.get('location').startsWith('/?next='),route)
   }
   assert.equal(licenseCalls,calls,'学校账号不得换取授权管理服务凭据')
   assert.equal((await api('/api/schools',{school_code:'999993',school_name:'不应被创建的虚构学校'},session.cookie)).status,403)
  }
  const stillAdmin=await login('admin',newPassword)
  assert.equal((await get('/entry-admin-check',stillAdmin.cookie)).status,204)
  assert.deepEqual((await(await get('/entry-context',stillAdmin.cookie)).json()).modules.map(module=>module.key),['bureau','admin','collect','license'])
  console.log('PASS: four management entries restricted to system superadmin; school admin/HR/finance/joint denied; direct school write denied')
  console.log('PASS: central admin password, restart persistence, revoked sessions, disabled account, independent license credential/outage, school admin isolation')
  const revoke=await api('/api/hr/accounts?school_id='+school.id,{user_id:hr.data.user_id,role:'none'},admin);assert.equal(revoke.success,true)
  context=await(await get('/entry-context',signed.cookie)).json();assert.equal(context.schools.length,0)
  await get('/logout',signed.cookie);assert.equal((await get('/entry-context',signed.cookie)).status,401)
  const badOrigin=await fetch(portal+'/login',{method:'POST',headers:{origin:'https://untrusted.invalid','content-type':'application/x-www-form-urlencoded'},body:'username=admin&password=x'});assert.equal(badOrigin.status,403)
  console.log('PASS: real unified school/admin login, role modules, school isolation, revocation, legacy admin gate, server-side logout and origin checks')
 }finally{for(const c of children)c.kill();await new Promise(r=>license.close(r))}
}
main().catch(e=>{console.error(e);for(const c of children){console.error(c.output());c.kill()}process.exitCode=1})
