const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { mkdtempSync, rmSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const net = require('node:net')
const crypto = require('node:crypto')
const { parseWebEvidencePackage } = require('./hr-evidence-rules.cjs')
async function main() {
  const port = await new Promise(resolve => { const s = net.createServer(); s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))}) })
  const root=mkdtempSync(path.join(tmpdir(),'hr-collaboration-')),base=`http://127.0.0.1:${port}`
  const child=spawn(process.execPath,[process.env.HR_TEST_SERVER || path.join(__dirname,'server.js')],{windowsHide:true,env:{...process.env,TRAVEL_WEB_HOST:'127.0.0.1',TRAVEL_WEB_PORT:String(port),TRAVEL_WEB_DB:path.join(root,'travel.sqlite'),TRAVEL_HR_DB:path.join(root,'hr.sqlite'),TRAVEL_WEB_ADMIN_PASSWORD:'fixture-admin-only-12345',TRAVEL_WEB_SESSION_SECRET:'fixture-session-only',TRAVEL_AUTH_CENTER_URL:'',AUTH_CENTER_URL:'',TRAVEL_WEB_PUBLIC_BASE_URL:'',TRAVEL_SYNC_TOKEN:''}})
  let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b)
  async function request(route,body,cookie='',extra={}) {
    const r=await fetch(base+route,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:base,'X-HR-Request':'1','Content-Type':'application/json',...extra},body:body?JSON.stringify(body):undefined})
    return {status:r.status,...await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}
  }
  async function login(username,password) {const r=await request('/api/auth/login',{username,password});assert.equal(r.success,true,r.error);return r.cookie}
  try {
    for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error(output);try{await request('/api/health');break}catch{await new Promise(r=>setTimeout(r,100))}}
    assert.equal((await request('/api/hr/context')).status,401)
    const admin=await login('admin','fixture-admin-only-12345')
    const createSchool=async code=>(await request('/api/schools',{school_code:code,school_name:`虚构学校${code}`},admin)).data
    const a=await createSchool('TEST-A'),b=await createSchool('TEST-B')
    const scoped=(route,school=a)=>`/api/hr/${route}${route.includes('?')?'&':'?'}school_id=${school.id}`
    const account=async(username,role,school=a)=>{const r=await request(scoped('accounts',school),{username,display_name:`虚构${username}`,password:'fixture-password-12345',role},admin);assert.equal(r.success,true,r.error);return r.data.user_id}
    const hrId=await account('fixture-hr','hr');await account('fixture-finance','finance');await account('fixture-other','hr',b)
    const hr=await login('fixture-hr','fixture-password-12345'),finance=await login('fixture-finance','fixture-password-12345'),other=await login('fixture-other','fixture-password-12345')
    assert.equal((await request(scoped('tables'),null,hr)).data.length,7)
    const person={table:'人事信息',values:{姓名:'虚构网页甲',身份证号码:'FICTIONAL-WEB-A'}}
    assert.equal((await request(scoped('rows'),person,hr,{Origin:'https://untrusted.invalid'})).status,403)
    assert.equal((await request(scoped('rows'),person,finance)).status,403)
    assert.equal((await request(scoped('rows'),person,hr)).success,true)
    assert.equal((await request(scoped('rows?table='+encodeURIComponent('人事信息')),null,hr)).data.total,1)
    assert.equal((await request(scoped('rows/statistics'),null,hr)).data.people,1)
    assert.equal((await request(scoped('people/link'),{identity:'FICTIONAL-WEB-A'},finance)).status,403)
    const linkedPerson=await request(scoped('people/link'),{identity:'FICTIONAL-WEB-A'},hr)
    assert.equal(linkedPerson.success,true,linkedPerson.error)
    assert.equal((await request(scoped('people'),null,other)).status,403)
    assert.equal((await request(scoped('people/change'),{person_uid:linkedPerson.data.person_uid,revision:1,kind:'status',status:'退休',effective_date:'2026-01-01',basis:'虚构测试文件'},hr,{Origin:'https://untrusted.invalid'})).status,403)
    const diffInput={person_uid:linkedPerson.data.person_uid,period:'2026-11',item_key:'岗位',source_generated_at:'2026-01-01T00:00:00Z',source:{hrValue:'七级',salaryValue:'八级',hrVersion:'1',salaryVersion:'202611',effectivePeriod:'202611',standardBasis:'虚构依据'},description:'虚构差异'}
    const diff=await request(scoped('differences'),diffInput,finance);assert.equal(diff.success,true,diff.error)
    const decision={difference_id:diff.data.id,base_fingerprint:diff.data.fingerprint,expected_events:0,kind:'decision',decision:'correct',responsible_department:'both',execution_period:'2026-11',reason:'虚构决定'}
    assert.equal((await request(scoped('coordination'),decision,hr)).status,403)
    assert.equal((await request(scoped('coordination'),decision,admin)).data.state,'待部门落实')
    assert.equal((await request(scoped('coordination'),decision,admin)).status,409)

    assert.equal((await request(scoped('rows/statistics',b),null,admin)).data.people,0)
    assert.equal((await request(scoped('rows/statistics'),null,other)).status,403,'统计也须限制学校')
    assert.equal((await request(scoped('rows?table='+encodeURIComponent('人事信息')),null,other)).status,403)
    const ctx=await request('/api/hr/context',null,hr)
    assert.deepEqual(ctx.data.schools.map(s=>s.school_code),['TEST-A'])
    assert.equal(ctx.data.schools[0].canReview,false)
    assert.equal(JSON.stringify(ctx).includes('auth_license_key'),false)
    assert.equal((await request('/api/schools',null,hr)).data.length,0,'协作账号不获得差旅单位权限')
    const data={identity_snapshot:'FICTIONAL-A',name_snapshot:'虚构甲',post_category:'professional',post_level:7,effective_date:'2026-09-15',salary_from_period:'202610',salary_to_period:'',basis_document:'虚构文件',confirmed_by:'虚构业务确认人',confirmed_at:'2026-09-20',change_reason:'',status:'confirmed'}
    const submission={id:crypto.randomUUID(),kind:'appointment',data}
    assert.equal((await request(scoped('submissions'),submission,hr,{Origin:'https://untrusted.invalid'})).status,403)
    assert.equal((await request(scoped('submissions'),submission,hr,{'X-HR-Request':''})).status,403)
    assert.equal((await request(scoped('submissions',b),submission,hr)).status,403)
    assert.equal((await request(scoped('submissions'),submission,finance)).status,403)
    const saved=await request(scoped('submissions'),submission,hr);assert.equal(saved.success,true,saved.error)
    assert.equal((await request(scoped('submissions'),submission,hr)).data.id,submission.id,'重复提交幂等')
    assert.equal((await request(scoped('submissions'),{...submission,data:{...data,post_level:8}},hr)).status,409)
    assert.equal((await request(scoped('submissions'),null,other)).status,403)
    assert.equal((await request(scoped(`export?id=${submission.id}`),null,finance)).success,false)
    assert.equal((await request(scoped('review'),{id:submission.id,revision:1,action:'approve',note:'虚构核对'},hr)).status,403)
    const approved=await request(scoped('review'),{id:submission.id,revision:1,action:'approve',note:'虚构核对'},finance);assert.equal(approved.success,true,approved.error)
    assert.equal((await request(scoped('review'),{id:submission.id,revision:1,action:'return',note:'旧页面'},finance)).status,409)
    const exported=await request(scoped(`export?id=${submission.id}`),null,finance)
    const parsed=parseWebEvidencePackage(exported.data);assert.equal(parsed.schoolCode,'TEST-A');assert.equal(parsed.reviewedBy,'fixture-finance');assert.equal(parsed.data.identity_snapshot,'FICTIONAL-A')
    assert.equal((await request(scoped(`export?id=${submission.id}`,b),null,admin)).success,false)
    const own={...submission,id:crypto.randomUUID()};await request(scoped('submissions'),own,admin)
    assert.equal((await request(scoped('review'),{id:own.id,revision:1,action:'approve',note:'自己审核'},admin)).success,false)
    const returned={...submission,id:crypto.randomUUID()};await request(scoped('submissions'),returned,hr)
    assert.equal((await request(scoped('review'),{id:returned.id,revision:1,action:'return',note:'请补充'},finance)).data.status,'returned')
    assert.equal((await request(scoped(`export?id=${returned.id}`),null,finance)).success,false)
    const standard={version_code:'TEST-2026',version_name:'虚构标准',salary_category_code:'TEST-C',salary_category_name:'虚构类别',applicable_scope:'TEST-A',post_category:'professional',valid_from_period:'202601',valid_to_period:'',rates:[{level:7,amount_cents:335600}],basis_document:'虚构标准文号',confirmed_by:'虚构确认人',confirmed_at:'2026-01-01',status:'confirmed',change_reason:''}
    const std={id:crypto.randomUUID(),kind:'standard',data:standard}
    assert.equal((await request(scoped('submissions'),{...std,data:{...standard,applicable_scope:'TEST-B'}},hr)).success,false)
    assert.equal((await request(scoped('submissions'),std,hr)).success,true)
    await request(scoped('review'),{id:std.id,revision:1,action:'approve',note:'虚构标准核对'},finance)
    assert.equal(parseWebEvidencePackage((await request(scoped(`export?id=${std.id}`),null,finance)).data).data.rates[0].amount_cents,335600)
    assert.equal((await request(scoped('accounts'),{user_id:hrId,role:'hr_finance'},admin)).success,true)
    const jointContext=(await request('/api/hr/context',null,hr)).data.schools[0];assert.equal(jointContext.canSubmit,true);assert.equal(jointContext.canReview,true);assert.equal(jointContext.canReadBank,true)
    const jointOwn={...submission,id:crypto.randomUUID()};assert.equal((await request(scoped('submissions'),jointOwn,hr)).success,true)
    assert.equal((await request(scoped('review'),{id:jointOwn.id,revision:1,action:'approve',note:'兼岗也不能自审'},hr)).success,false)
    assert.equal((await request(scoped('review'),{id:jointOwn.id,revision:1,action:'approve',note:'其他财务账号核对'},finance)).success,true)
    assert.equal((await request(scoped('submissions',b),null,hr)).status,403,'兼岗仍限本校')
    assert.equal((await request(scoped('accounts'),{user_id:hrId,role:'none'},admin)).success,true)
    assert.equal((await request(scoped('submissions'),null,hr)).status,403,'撤销岗位立即生效')
    assert.equal((await request(scoped('accounts'),{user_id:hrId,role:'hr'},admin)).success,true)
    assert.equal((await request(scoped('submissions'),null,hr)).success,true)
    if (process.env.HR_VISUAL_SCRIPT) {
      const env={...process.env,HR_VISUAL_URL:base,HR_VISUAL_COOKIE:admin};delete env.ELECTRON_RUN_AS_NODE
      const {createRequire}=require('node:module'), requireApp=createRequire(path.join(__dirname,'../app/package.json'))
      const visual=spawn(requireApp('electron'),[process.env.HR_VISUAL_SCRIPT],{env,windowsHide:true,stdio:'inherit'})
      const code=await new Promise(resolve=>visual.on('exit',resolve));assert.equal(code,0,'真实浏览器页面验证')
    }
    console.log('PASS: real HTTP login, units, roles, CSRF, idempotency, review, immutable export, shared desktop parser, revocation and travel isolation')
  } finally {
    child.kill();await new Promise(resolve=>{if(child.exitCode!==null)resolve();else child.once('exit',resolve)});rmSync(root,{recursive:true,force:true})
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
