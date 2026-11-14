const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net')
const {fixture,options}=require('./test-hr-registration-import.cjs')
async function main(){
 const port=await new Promise(resolve=>{const server=net.createServer();server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port))})}),root=fs.mkdtempSync(path.join(os.tmpdir(),'hr-profile-http-')),base=`http://127.0.0.1:${port}`
 const child=spawn(process.execPath,[path.join(process.env.HR_PROFILE_TEST_RUNTIME||__dirname,'server.js')],{windowsHide:true,env:{...process.env,TRAVEL_PROFILE_ISOLATED:'1',TRAVEL_WEB_HOST:'127.0.0.1',TRAVEL_WEB_PORT:String(port),TRAVEL_WEB_DB:path.join(root,'travel.sqlite'),TRAVEL_HR_DB:path.join(root,'hr.sqlite'),TRAVEL_WEB_ADMIN_PASSWORD:'fixture-admin-12345',TRAVEL_WEB_SESSION_SECRET:'fixture-profile-session',TRAVEL_WEB_PUBLIC_BASE_URL:'',TRAVEL_AUTH_CENTER_URL:'',AUTH_CENTER_URL:'',TRAVEL_SYNC_TOKEN:''}})
 let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b)
 const request=async(route,body,cookie='',headers={})=>{const r=await fetch(base+route,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:base,'X-HR-Request':'1','Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 const login=async(username,password)=>{const r=await request('/api/auth/login',{username,password});assert.equal(r.success,true,r.error);return r.cookie}
 const ok=r=>{assert.equal(r.success,true,r.error);return r.data}
 try{
  let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(output);try{await request('/api/health');ready=true;break}catch{await new Promise(r=>setTimeout(r,100))}}assert.ok(ready,output)
  const admin=await login('admin','fixture-admin-12345'),school=ok(await request('/api/schools',{school_code:options.schoolCode,school_name:options.schoolName},admin)),other=ok(await request('/api/schools',{school_code:'999992',school_name:'虚构其他学校'},admin))
  const route=(action,s=school)=>`/api/hr/profile/${action}${action.includes('?')?'&':'?'}school_id=${s.id}`
  assert.equal((await request(route('context'))).status,401)
  assert.equal((await request(route('import-preview'),{base64:fixture().toString('base64'),options},admin)).success,false,'管理员没有默认人事写权')
  ok(await request(route('account'),{userId:1,role:'hr',active:true},admin))
  const preview=ok(await request(route('import-preview'),{base64:fixture().toString('base64'),options},admin));assert.equal(preview.errors.length,0)
  ok(await request(route('import-apply'),{batchUid:preview.batchUid,decisions:{}},admin))
  const context=ok(await request(route('context'),null,admin)),personUid=context.people[0].person_uid
  assert.equal(ok(await request('/api/hr/analysis/report?school_id='+school.id,{reportId:'by-gender'},admin)).sourceRows,1,'统计切换后读取统一档案，不读空的旧七表')
  const create=async(role,suffix)=>{const username=options.schoolCode+suffix,r=ok(await request(route('account'),{username,displayName:'虚构'+role,role,personUid,active:true},admin));let cookie=await login(username,r.initialPassword);assert.equal((await request(route('context'),null,cookie)).status,403);ok(await request('/api/auth/change-password',{current_password:r.initialPassword,new_password:'fixture-new-password-12345'},cookie));cookie=await login(username,'fixture-new-password-12345');return {cookie,userId:r.userId}}
  const teacher=await create('teacher','teacher01'),academic=await create('academic','jw'),finance=await create('finance','cwtest')
  assert.equal((await request(route('context',other),null,teacher.cookie)).status,403)
  assert.equal((await request('/api/hr/rows?school_id='+school.id,null,teacher.cookie)).status,403)
  assert.equal((await request(route('draft'),{personUid,baseRevision:0,items:[],reason:'x'},teacher.cookie,{Origin:'https://invalid.test'})).status,403)
  const person=ok(await request(route('person?person_uid='+personUid+'&as_of=2026-11-14'),null,teacher.cookie)),record=person.records.find(r=>r.kind==='basic')
  assert.ok(record)
  assert.equal(ok(await request(route('person?person_uid='+personUid+'&as_of=2026-11-14'),null,academic.cookie)).identity,undefined)
  const proposed={...record,baseRevision:record.revision,values:{...record.values,联系电话:'教师更正的虚构电话'}}
  assert.equal((await request(route('save'),proposed,teacher.cookie)).success,false)
  const draft=ok(await request(route('draft'),{baseRevision:0,personUid,items:[proposed],reason:'虚构更正电话'},teacher.cookie));ok(await request(route('submit'),draft,teacher.cookie))
  const item=ok(await request(route('requests'),null,admin))[0].items[0]
  assert.equal((await request(route('review'),{itemUid:item.itemUid,revision:1,action:'approve',note:'教务越权'},academic.cookie)).success,false)
  ok(await request(route('review'),{itemUid:item.itemUid,revision:1,action:'approve',note:'已核实'},admin))
  const task={title:'虚构集中核对',asOf:'2026-11-14',deadline:'2099-12-31',people:[personUid],fields:{basic:['姓名','联系电话']}}
  const tp=ok(await request(route('task-preview'),task,admin));ok(await request(route('publish'),{...task,fingerprint:tp.fingerprint},admin))
  const form=ok(await request(route('forms'),null,teacher.cookie))[0];ok(await request(route('respond'),{formUid:form.formUid,hash:form.hash,kind:'confirm'},teacher.cookie))
  const baseline={format:'gongzi.hr-worksheets',version:1,schoolCode:options.schoolCode,schoolName:options.schoolName,rows:[]}
  for(let i=0;i<30;i++)baseline.rows.push({table:'人事信息',uid:'fixture-unrelated-'+i,base:null,values:{姓名:'虚构未关联'+i,身份证号码:'FICTIONAL-UNRELATED-'+i,备注:'测'.repeat(3000)}})
  assert.ok(Buffer.byteLength(JSON.stringify(baseline))>65536,'真实学校基线可以超过原小表单限制')
  const exchange=ok(await request(route('exchange'),{baseline,asOf:'2026-11-14'},finance.cookie));assert.equal(exchange.version,3);assert.equal(exchange.rows.length,1)
  assert.equal((await request(route('exchange'),{baseline,asOf:'2026-11-14'},teacher.cookie)).success,false)
  const publication={format:'gongzi.payroll-publication',version:1,schoolCode:options.schoolCode,schoolName:options.schoolName,period:'2026-10',source:'sealed-history',generatedAt:'2026-11-01T00:00:00Z',rows:[{identity:person.identity,name:person.name,category:'在职工资',batch:'001',values:{岗位工资:1234,实发工资:2345}}]}
  assert.equal((await request(route('payroll-preview'),{package:publication},teacher.cookie)).success,false)
  const publicationPreview=ok(await request(route('payroll-preview'),{package:publication},finance.cookie));ok(await request(route('payroll-publish'),{package:publication,baseHash:publicationPreview.baseHash},finance.cookie));assert.equal(ok(await request(route('payroll?person_uid='+personUid),null,teacher.cookie))[0].rows[0].values.实发工资,2345)
  assert.equal((await request(route('payroll?person_uid='+personUid),null,academic.cookie)).success,false)
  const page=await fetch(base+'/hr-profile.html');assert.equal(page.status,200);assert.equal(page.headers.get('cache-control'),'no-store');assert.match(await page.text(),/教师核对/)
  const nextBasic=ok(await request(route('person?person_uid='+personUid+'&as_of=2026-11-14'),null,teacher.cookie)).records.find(r=>r.kind==='basic');ok(await request(route('draft'),{baseRevision:0,personUid,items:[{...nextBasic,baseRevision:nextBasic.revision,values:{...nextBasic.values,联系电话:'待办导航测试'}}],reason:'待办导航测试'},teacher.cookie))
  if(process.argv.includes('--browser')){
   const electron=require('../app/node_modules/electron'),env={...process.env,HR_PROFILE_URL:base,HR_PROFILE_COOKIE:admin,HR_PROFILE_TEACHER_COOKIE:teacher.cookie};delete env.ELECTRON_RUN_AS_NODE
   const browser=spawn(electron,[path.join(__dirname,'test-hr-profile-browser.cjs')],{windowsHide:true,env});let log='';browser.stdout.on('data',b=>log+=b);browser.stderr.on('data',b=>log+=b);const code=await new Promise(resolve=>browser.on('exit',resolve));assert.equal(code,0,log);console.log(log)
  }
  assert.equal(ok(await request(route('context'),null,admin)).cutover,true);assert.equal(ok(await request(route('context'),null,admin)).basicCount,1);assert.equal(ok(await request(route('context',other),null,admin)).basicCount,0)
  assert.equal((await request('/api/hr/rows?school_id='+school.id,{table:'人事信息',values:{姓名:'虚构',身份证号码:'FICTION'}},admin)).status,409)
  ok(await request(route('account'),{userId:teacher.userId,role:'teacher',personUid,active:false},admin))
  assert.equal((await request(route('context'),null,teacher.cookie)).status,403)
  console.log('PASS actual HTTP unified login, forced password change, roles, school/person isolation, CSRF, requests, forms, projection, old-source cutover and revocation')
 }finally{child.kill();await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve))}
}
main().catch(e=>{console.error(e);process.exitCode=1})
