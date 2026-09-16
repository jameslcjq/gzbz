import { build } from 'esbuild'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import electronPath from 'electron'

const temp = await mkdtemp(resolve('.travel-preview-'))
const output = resolve('../outputs/travel-forms')
await mkdir(output, { recursive: true })
try {
  const modulePath = join(temp, 'forms.mjs')
  await build({ entryPoints: ['src/shared/travelSchoolForms.ts'], outfile: modulePath, bundle: true, platform: 'node', format: 'esm' })
  const { renderSchoolForms } = await import(pathToFileURL(modulePath).href)
  const sample = { school_id: 1, school_name: '沭阳塘沟高级中学', department: '教务处', applicant_name: '测试教师', created_at: '2026-09-16', total_amount: 367,
    lines: [{ travel_date: '2026-09-16', start_place: '学校', end_place: '县城', purpose: '参加培训', days: 1, transport_fee: 100, hotel_fee: 200, meal_allowance: 20, city_transport_fee: 10, allowance_amount: 30, insurance_fee: 5, ticket_fee: 2 }] }
  for (const type of ['school-expense', 'school-audit']) await writeFile(join(output, `${type}.html`), `<!doctype html><meta charset="utf-8">${renderSchoolForms(type, [sample], { 1: { reimbursementSubject: '差旅费' } })}`)
  const runner = join(temp, 'preview.cjs')
  const webSource = (await readFile('../travel-web/public/app.js', 'utf8')).replace(/init\(\)\s*$/, 'return init()')
  const uiCheck = `document.body.innerHTML='<div id="app"></div>';
    window.fetch=async(url)=>({ok:true,json:async()=>({success:true,data:
      url.includes('/auth/me')?{id:1,role:'admin',username:'admin'}:
      url==='/api/schools'?[{id:1,school_name:'测试学校',school_code:'001',eligible:true}]:
      url.includes('/settings/travel')?{unitName:'测试学校'}:
      url.includes('/auth-center/status')?{configured:false}:
      url.includes('/travel/applications')?[{id:1,application_no:'TEST-001',applicant_name:'测试教师',unit_name:'测试学校',status:'registered',lines:[],total_amount:100,total_days:1}]:null
    })});
    await new Function(${JSON.stringify(webSource)})();
    if(!document.body.textContent.includes('TEST-001'))throw Error('登记列表未显示');
    for(const type of ['school-expense','school-audit'])if(!document.querySelector('[data-print="'+type+'"]'))throw Error('缺少打印入口');
    for(const action of ['submit','approve','reject','reimbursed'])if(document.querySelector('[data-action="'+action+'"]'))throw Error('审批操作未移除');
    document.querySelector('[data-view="settings"]').click();
    if(!document.querySelector('#settingsForm'))throw Error('点击差旅设置未打开设置页');
    if(document.querySelector('input[name="unitName"]').value!=='测试学校')throw Error('学校设置未回填');
    if(!document.querySelector('.qr-image'))throw Error('单位二维码未显示');
    if(!document.querySelector('[data-copy-qr]'))throw Error('缺少单位填报链接');
    document.querySelector('[data-view="travel"]').click();
    if(!document.body.textContent.includes('TEST-001'))throw Error('设置页无法返回登记列表');
    window.fetch=async()=>({ok:true,json:async()=>({success:true,data:null})});
    document.body.innerHTML='<div id="app"></div>';
    await new Function(${JSON.stringify(webSource)})();
    if(document.querySelector('input[name="password"]'))throw Error('仍存在独立登录表单');
    if(!document.querySelector('a[href="/admin-portal/sso/travel"]'))throw Error('缺少统一入口');`
  await writeFile(runner, `const {app,BrowserWindow}=require('electron');const fs=require('node:fs');const path=require('node:path');
    app.setPath('userData',${JSON.stringify(join(temp, 'profile'))});app.disableHardwareAcceleration();app.on('window-all-closed',()=>{});
    app.whenReady().then(async()=>{try{for(const type of ['school-expense','school-audit']){
      const w=new BrowserWindow({show:false,width:1180,height:850,webPreferences:{sandbox:true}});
      await w.loadFile(path.join(${JSON.stringify(output)},type+'.html'));
      const pdf=await w.webContents.printToPDF({printBackground:true,preferCSSPageSize:true});
      fs.writeFileSync(path.join(${JSON.stringify(output)},type+'.pdf'),pdf);w.destroy();
    }
    const ui=new BrowserWindow({show:false,webPreferences:{sandbox:true}});
    await ui.loadFile(path.join(${JSON.stringify(output)},'school-expense.html'));
    await ui.webContents.executeJavaScript(${JSON.stringify(`(async()=>{${uiCheck}})()`)});ui.destroy();
    console.log('两张学校样表 PDF 预览已生成；网页真实浏览器界面检查通过');app.quit()}catch(e){console.error(e);app.exit(1)}})`)
  const result = spawnSync(electronPath, [runner], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  if (result.status) throw Error(`Preview exited ${result.status}`)
} finally { await rm(temp, { recursive: true, force: true }) }
