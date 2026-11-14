const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net')
async function main(){
 const port=await new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))})}),root=fs.mkdtempSync(path.join(os.tmpdir(),'hr-analysis-http-')),base=`http://127.0.0.1:${port}`
 const child=spawn(process.execPath,[path.join(__dirname,'server.js')],{windowsHide:true,env:{...process.env,TRAVEL_WEB_HOST:'127.0.0.1',TRAVEL_WEB_PORT:String(port),TRAVEL_WEB_DB:path.join(root,'travel.sqlite'),TRAVEL_HR_DB:path.join(root,'hr.sqlite'),TRAVEL_WEB_ADMIN_PASSWORD:'fixture-admin-12345',TRAVEL_WEB_SESSION_SECRET:'fixture-analytics-session',TRAVEL_WEB_PUBLIC_BASE_URL:'',TRAVEL_AUTH_CENTER_URL:'',AUTH_CENTER_URL:'',TRAVEL_SYNC_TOKEN:''}})
 let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b)
 const request=async(route,body,cookie='',headers={})=>{const r=await fetch(base+route,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:base,'X-HR-Request':'1','Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
 const login=async(username,password)=>{const r=await request('/api/auth/login',{username,password});assert.equal(r.success,true,r.error);return r.cookie}
 try{
  for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(output);try{await request('/api/health');break}catch{await new Promise(r=>setTimeout(r,100))}}
  const admin=await login('admin','fixture-admin-12345')
  const school=(await request('/api/schools',{school_code:'999991',school_name:'虚构统计学校'},admin)).data,other=(await request('/api/schools',{school_code:'999992',school_name:'虚构第二学校'},admin)).data
  const route=(p,s=school)=>`/api/hr/${p}${p.includes('?')?'&':'?'}school_id=${s.id}`
  const id=(await request(route('accounts'),{username:'fixture-stat-hr',display_name:'虚构人事',password:'fixture-password-12345',role:'hr'},admin)).data.user_id
  const hr=await login('fixture-stat-hr','fixture-password-12345')
  const rows=[{姓名:'虚构网页甲',身份证号码:'FICTIONAL-ANALYTICS-A',性别:'女',人员状态:'在职',职级:'专技七级'},{姓名:'虚构网页乙',身份证号码:'FICTIONAL-ANALYTICS-B',性别:'男',人员状态:'在职',职级:'管理九级'}]
  const pkg={format:'gongzi.hr-worksheets',version:1,schoolCode:school.school_code,schoolName:school.school_name,rows:rows.map(values=>({table:'人事信息',uid:require('node:crypto').randomUUID(),base:null,values}))}
  const preview=await request(route('rows/import-preview'),pkg,admin);assert.equal(preview.success,true,preview.error)
  const applied=await request(route('rows/import-apply'),{id:preview.data.id},admin);assert.equal(applied.success,true,applied.error)
  assert.equal((await request(route('analysis/catalog'))).status,401)
  assert.equal((await request(route('analysis/catalog'),null,hr)).data.reports.length,17)
  assert.equal((await request(route('analysis/catalog',other),null,hr)).status,403)
  assert.equal((await request(route('analysis/report'),{reportId:'by-gender'},hr,{Origin:'https://invalid.test'})).status,403)
  const r=await request(route('analysis/report'),{reportId:'by-gender'},hr);assert.equal(r.data.dataCount,2)
  const detail=await request(route('analysis/drill'),{reportId:'by-gender',rowIndex:0,columnKey:'合计',sourceVersion:r.data.sourceVersion},hr);assert.equal(detail.data.totalRows,2)
  const configuration={name:'HTTP虚构方案',primaryWorksheetId:'local-hr-info',joins:[],rows:[],columns:[],values:[{worksheetId:'local-hr-info',fieldName:'姓名',agg:'count',alias:'人数'}],filters:[],showRowSubtotal:false,showRowGrandTotal:true,showColumnGrandTotal:true}
  const saved=await request(route('analysis/config-save'),{config:configuration},hr);assert.equal(saved.success,true,saved.error)
  assert.equal((await request(route('analysis/config?id='+saved.data.id),null,admin)).status,404,'管理员不读取别人的个人方案')
  const input=await fetch(base+'/hr-analytics.html');assert.equal(input.status,200);assert.match(input.headers.get('cache-control'),/no-store/)
  if(process.env.ANALYTICS_VISUAL==='1'){
   const env={...process.env,HR_VISUAL_URL:base,HR_VISUAL_COOKIE:hr,HR_ANALYSIS_SCHOOL:String(school.id)};delete env.ELECTRON_RUN_AS_NODE
   await new Promise((resolve,reject)=>{const browser=spawn(path.resolve(__dirname,'../app/node_modules/electron/dist/electron.exe'),[path.join(__dirname,'test-hr-analytics-browser.cjs')],{env,windowsHide:true,stdio:'inherit'});browser.on('error',reject);browser.on('exit',code=>code===0?resolve():reject(Error('Browser failed '+code)))})
  }
  const beforeRevocation=await login('fixture-stat-hr','fixture-password-12345')
  assert.equal((await request(route('analysis/catalog'),null,beforeRevocation)).status,200)
  assert.equal((await request(route('accounts'),{user_id:id,role:'none'},admin)).success,true)
  assert.equal((await request(route('analysis/report'),{reportId:'by-gender'},beforeRevocation)).status,403,'撤销岗位后原会话立即失去统计权限')
  assert.equal((await request(route('analysis/configs'),null,beforeRevocation)).status,403)
  console.log('PASS: actual HTTP auth/CSRF/roles/cross-school/revocation, reports/drill, private configs and uncached page')
 }finally{child.kill();await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve))}
}
main().catch(error=>{console.error(error);process.exitCode=1})
