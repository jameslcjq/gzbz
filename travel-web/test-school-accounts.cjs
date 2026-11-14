const assert = require('node:assert/strict')
const http = require('node:http')
const net = require('node:net')
const { spawn } = require('node:child_process')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
let Database
try { Database = require('node:sqlite').DatabaseSync } catch { Database = require('better-sqlite3') }
async function main() {
  const root = mkdtempSync(path.join(tmpdir(), 'school-default-accounts-'))
  const dbPath = path.join(root, 'auth.sqlite'), hrPath = path.join(root, 'hr.sqlite')
  const port = await new Promise(resolve => { const s = net.createServer(); s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))}) })
  const base = `http://127.0.0.1:${port}`
  const authority = http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({success:true,schools:[
    {school_code:'019124',school_name:'沭阳塘沟高级中学',license_key:'fixture-only-high',expires_at:'2099-12-31',status:'active'},
    {school_code:'019052',school_name:'沭阳县扎下中心小学',license_key:'fixture-only-primary',expires_at:'2099-12-31',status:'active'}
  ]}))})
  await new Promise(resolve=>authority.listen(0,'127.0.0.1',resolve))
  let child,output=''
  const query = fn => { const db=new Database(dbPath);try{return fn(db)}finally{db.close()} }
  const hrQuery = fn => { const db=new Database(hrPath);try{return fn(db)}finally{db.close()} }
  const req = async(route,body,cookie='',headers={})=>{
    const r=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-HR-Request':'1',Origin:base,Cookie:cookie,...headers},body:body?JSON.stringify(body):undefined})
    return {status:r.status,...await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}
  }
  async function start() {
    child=spawn(process.execPath,[process.env.HR_TEST_SERVER||path.join(__dirname,'server.js')],{windowsHide:true,env:{...process.env,TRAVEL_WEB_HOST:'127.0.0.1',TRAVEL_WEB_PORT:String(port),TRAVEL_WEB_DB:dbPath,TRAVEL_HR_DB:hrPath,TRAVEL_WEB_ADMIN_PASSWORD:'fixture-system-only-12345',TRAVEL_WEB_SESSION_SECRET:'fixture-school-secret',TRAVEL_WEB_PUBLIC_BASE_URL:'',TRAVEL_AUTH_CENTER_URL:`http://127.0.0.1:${authority.address().port}`,TRAVEL_SYNC_TOKEN:'fixture-token'}})
    child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>output+=x)
    for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(output);try{await req('/api/health');return}catch{await new Promise(r=>setTimeout(r,100))}}
    throw Error('fixture server unavailable')
  }
  async function stop(){if(child&&child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve))}}
  const login=(username,password='admin123')=>req('/api/auth/login',{username,password})
  try {
    await start()
    const admin=(await login('admin','fixture-system-only-12345')).cookie
    const rootHash=query(db=>db.prepare("SELECT password_hash FROM users WHERE username='admin'").get().password_hash)
    assert.equal((await req('/api/auth/change-password',{current_password:'wrong-current-password',new_password:'fixture-unwanted-12345'},admin)).status,400,'统一改密仍须验证当前密码；成功改密及重启保持由 test-entry 覆盖')
    assert.equal(query(db=>db.prepare('SELECT COUNT(*) n FROM school_default_accounts').get().n),3,'现有default学校按对照表补齐019097')
    const created=await req('/api/schools',{school_code:'019052',school_name:'沭阳县扎下中心小学'},admin)
    assert.equal(created.success,true,created.error);const school=created.data
    query(db=>db.prepare("UPDATE schools SET auth_product_key='payroll',auth_status='active',auth_expires_at='2099-12-31' WHERE id=?").run(school.id))
    const names=query(db=>db.prepare('SELECT username FROM users WHERE username LIKE ? ORDER BY username').all('019052%').map(x=>x.username))
    assert.deepEqual(names,['019052admin','019052cw','019052rs'])
    for(const name of names){const r=await login(name);assert.equal(r.success,true);assert.equal(r.data.must_change_password,true)}
    const first=await login('019052admin'),second=await login('019052admin')
    assert.equal((await req('/api/hr/context',null,first.cookie)).data.user.must_change_password,true)
    assert.deepEqual((await req('/api/hr/context',null,first.cookie)).data.schools,[])
    for(const route of ['/api/schools',`/api/hr/accounts?school_id=${school.id}`,`/api/hr/submissions?school_id=${school.id}`])assert.equal((await req(route,null,first.cookie)).status,403)
    assert.equal((await req('/api/travel/applications',{school_id:school.id},first.cookie)).status,403)
    assert.equal((await req('/api/auth/change-password',{current_password:'admin123',new_password:'fixture-changed-12345'},first.cookie,{Origin:'https://untrusted.invalid'})).status,403)
    assert.equal((await req('/api/auth/change-password',{current_password:'wrong',new_password:'fixture-changed-12345'},first.cookie)).success,false)
    assert.equal((await req('/api/auth/change-password',{current_password:'admin123',new_password:'short'},first.cookie)).success,false)
    assert.equal((await req('/api/auth/change-password',{current_password:'admin123',new_password:'fixture-changed-12345'},first.cookie)).success,true)
    assert.equal((await req('/api/hr/context',null,first.cookie)).status,401)
    assert.equal((await req('/api/hr/context',null,second.cookie)).status,401,'改密撤销全部旧会话')
    assert.equal((await login('019052admin')).success,false)
    const schoolAdmin=await login('019052admin','fixture-changed-12345')
    assert.equal(schoolAdmin.data.must_change_password,false)
    const ctx=(await req('/api/hr/context',null,schoolAdmin.cookie)).data
    assert.deepEqual(ctx.schools.map(x=>x.id),[school.id]);assert.equal(ctx.schools[0].canManage,true)
    assert.equal((await req('/api/hr/accounts?school_id=1',null,schoolAdmin.cookie)).status,403)
    const hrInitial=await login('019052rs')
    await req('/api/auth/change-password',{current_password:'admin123',new_password:'fixture-hr-changed-12345'},hrInitial.cookie)
    const hr=(await login('019052rs','fixture-hr-changed-12345')).cookie
    const hrCtx=(await req('/api/hr/context',null,hr)).data
    assert.equal(hrCtx.schools[0].canSubmit,true);assert.equal(hrCtx.schools[0].canReview,false)
    const cwInitial=await login('019052cw')
    await req('/api/auth/change-password',{current_password:'admin123',new_password:'fixture-cw-changed-12345'},cwInitial.cookie)
    const cw=(await login('019052cw','fixture-cw-changed-12345')).cookie
    const cwCtx=(await req('/api/hr/context',null,cw)).data
    assert.equal(cwCtx.schools[0].canReview,true);assert.equal(cwCtx.schools[0].canSubmit,false)
    const hrId=query(db=>db.prepare("SELECT id FROM users WHERE username='019052rs'").get().id)
    await req(`/api/hr/accounts?school_id=${school.id}`,{user_id:hrId,role:'none'},schoolAdmin.cookie)
    assert.equal((await req(`/api/hr/submissions?school_id=${school.id}`,null,hr)).status,403)
    const before=query(db=>db.prepare('SELECT id,username,password_hash,must_change_password FROM users ORDER BY id').all())
    const sync=await req('/api/auth-center/sync',{},admin);assert.equal(sync.success,true,sync.error)
    assert.equal(query(db=>db.prepare("SELECT COUNT(*) n FROM users WHERE username LIKE '019124%'").get().n),3,'授权同步新增学校自动建号')
    for(const old of before)assert.deepEqual(query(db=>db.prepare('SELECT id,username,password_hash,must_change_password FROM users WHERE id=?').get(old.id)),old,'同步不重置原密码')
    await stop()
    query(db=>{for(const role of ['admin','cw','rs'])db.prepare('UPDATE users SET username=? WHERE username=?').run(`019052_${role}`,`019052${role}`)})
    await start()
    assert.equal(query(db=>db.prepare("SELECT COUNT(*) n FROM users WHERE username GLOB '019052_*'").get().n),0,'旧默认账号去下划线，不留重复账号')
    for(const old of before)assert.deepEqual(query(db=>db.prepare('SELECT id,username,password_hash,must_change_password FROM users WHERE id=?').get(old.id)),old,'重启不重置原密码')
    assert.equal(hrQuery(db=>db.prepare('SELECT role FROM hr_roles WHERE user_id=? AND school_id=?').get(hrId,school.id).role),'none','重启不恢复撤权')
    assert.equal((await req(`/api/hr/submissions?school_id=${school.id}`,null,hr)).status,403)
    assert.equal(query(db=>db.prepare("SELECT password_hash FROM users WHERE username='admin'").get().password_hash),rootHash)
    const adminAgain=(await login('admin','fixture-system-only-12345')).cookie
    query(db=>db.prepare("INSERT INTO users(username,display_name,password_hash,role,disabled,created_at) VALUES('888888cw','冲突账号','unchanged-hash','hr_collab',0,'fixture')").run())
    const conflict=(await req('/api/schools',{school_code:'888888',school_name:'虚构冲突学校'},adminAgain)).data
    assert.equal(query(db=>db.prepare('SELECT COUNT(*) n FROM school_default_accounts WHERE school_id=?').get(conflict.id).n),0,'冲突不留下半套账号')
    assert.equal(query(db=>db.prepare("SELECT COUNT(*) n FROM users WHERE username='888888admin'").get().n),0)
    assert.equal(query(db=>db.prepare("SELECT password_hash FROM users WHERE username='888888cw'").get().password_hash),'unchanged-hash')
    const unknown=(await req('/api/schools',{school_code:'unknown',school_name:'虚构未对照学校'},adminAgain)).data
    assert.equal(query(db=>db.prepare('SELECT COUNT(*) n FROM school_default_accounts WHERE school_id=?').get(unknown.id).n),0)
    await stop()
    const legacySchool=query(db=>Number(db.prepare("INSERT INTO schools(school_code,school_name,enabled,created_at) VALUES('777777','虚构既有账号学校',1,'fixture')").run().lastInsertRowid))
    const legacy=query(db=>{
      const ids=[]
      for(const [name,role,disabled] of [['legacy-manager','school_admin',1],['legacy-personnel','hr_collab',0],['legacy-finance','hr_collab',0]]){
        const id=Number(db.prepare('INSERT INTO users(username,display_name,password_hash,role,disabled,created_at) VALUES(?,?,?,?,?,?)').run(name,name,'preserve-old-hash',role,disabled,'fixture').lastInsertRowid);ids.push(id)
      }
      db.prepare("INSERT INTO user_schools(user_id,school_id,role,created_at) VALUES(?,?,'school_admin','fixture')").run(ids[0],legacySchool)
      return ids
    })
    hrQuery(db=>{for(const [index,role] of [[1,'hr'],[2,'finance']])db.prepare("INSERT INTO hr_roles(user_id,school_id,role,created_by,created_at) VALUES(?,?,?,'fixture','fixture')").run(legacy[index],legacySchool,role)})
    await start()
    assert.deepEqual(query(db=>db.prepare('SELECT user_id FROM school_default_accounts WHERE school_id=? ORDER BY user_id').all(legacySchool).map(x=>x.user_id)),legacy)
    for(const id of legacy){const row=query(db=>db.prepare('SELECT password_hash,must_change_password FROM users WHERE id=?').get(id));assert.equal(row.password_hash,'preserve-old-hash');assert.equal(row.must_change_password,0)}
    assert.equal(query(db=>db.prepare('SELECT disabled FROM users WHERE id=?').get(legacy[0]).disabled),1,'不重新启用旧账号')
    if(process.env.SCHOOL_VISUAL_SCRIPT){const env={...process.env,HR_VISUAL_URL:base};delete env.ELECTRON_RUN_AS_NODE;const requireApp=require('node:module').createRequire(path.join(__dirname,'../app/package.json'));const visual=spawn(requireApp('electron'),[process.env.SCHOOL_VISUAL_SCRIPT],{windowsHide:true,env,stdio:'inherit'});assert.equal(await new Promise(resolve=>visual.on('exit',resolve)),0)}
    console.log('PASS: fiscal account provisioning, first-login server gates, password change/session revocation, school/role isolation, auth sync, restart preservation, revoked role and collision rollback')
  } finally { await stop();await new Promise(resolve=>authority.close(resolve));rmSync(root,{recursive:true,force:true}) }
}
main().catch(error=>{console.error(error);process.exitCode=1})
