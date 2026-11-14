const { app, BrowserWindow, net, session } = require('electron')
const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const assert = require('node:assert/strict')
app.disableHardwareAcceleration()
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'internal-theme-')))
app.on('window-all-closed', () => {})
const output = path.resolve(__dirname, '../app/.codex-dev/internal-theme')
const fixturePages = require('./render-internal-fixtures.cjs')(path.resolve(output, '../internal-theme-source'))
const {hrTables}=require('../travel-web/hr-worksheet-rules.cjs')
const hrSchool={id:1,school_code:'999991',school_name:'虚构验收学校',role:'admin',canManage:true,canSubmit:true,canReview:true}
const user={id:1,username:'fixture-admin',display_name:'虚构管理员',role:'admin',must_change_password:false}
const travelData={
 '/travel/api/auth/me':user,
 '/travel/api/schools':[hrSchool],
 '/travel/api/settings/travel':{unitName:hrSchool.school_name},
 '/travel/api/auth-center/status':{configured:false},
 '/travel/api/travel/applications':[{id:1,application_no:'TEST-001',status:'registered',applicant_name:'虚构出差人',unit_name:hrSchool.school_name,start_date:'2026-11-13',end_date:'2026-11-13',total_days:1,total_amount:123.45,line_count:1,attachment_count:0}],
 '/travel/api/hr/context':{user,schools:[hrSchool]},
 '/travel/api/hr/tables':hrTables.map(t=>({...t,editable:t.fields,count:1})),
 '/travel/api/hr/submissions':[], '/travel/api/hr/accounts':[{...user,user_id:1}],
}
const school = { school_code: '999991', school_name: '虚构验收学校', contact_name: '测试人员', contact_phone: '', status: 'active' }
const fixtures = {
  '/api/schools': [school],
  '/api/schools/trash': [],
  '/api/backups/status': {enabled:false,running:false,backup_dir:'/fixture/backups',interval_hours:24,retention_count:7,file_count:0,files:[]},
  '/api/collect/form-schools/list': [],
  '/api/dashboard/status-matrix': { selectedMonth:'2026-11', stats:[], summary:{month:'2026-11',totalSchools:1,reportedSchools:1,submittedSchools:1,closedSchools:0,unreportedSchools:0,reportingRate:100,closeRate:0}, months: ['2026-11'], rows: [{ ...school, selected_status:{status:'submitted',label:'已上报',submitted_at:'2026-11-13'}, status_history: [{month:'2026-11',status:'submitted',label:'已上报'}], status: [{ month: '2026-11', status: 'submitted', label: '已上报' }] }] },
  '/api/dashboard/big-screen': {},
  '/api/reports/999991/2026-11': { ...school, month: '2026-11', period_status: 'submitted', expense_detail: [{ 项目: '虚构测试支出', 金额: 123.45 }], income_expense: [], meal_fee: [], balance_sheet: [] },
}
app.whenReady().then(async () => {
  fs.mkdirSync(output, { recursive: true })
  const blocked = [], results = [], errors = []
  // No business request reaches production, including reads; only static resources are forwarded.
  await session.defaultSession.protocol.handle('https', request => {
    const url = new URL(request.url)
    if(url.hostname==='jyj.yunbg.vip'&&url.pathname==='/shared-ui/unified.css'&&!process.argv.includes('--live'))return new Response(fs.readFileSync(path.join(__dirname,'theme/unified.css')),{headers:{'content-type':'text/css'}})
    if (url.hostname !== 'jyj.yunbg.vip' || request.method !== 'GET') {
      blocked.push(request.method + ' ' + url.pathname)
      return new Response('blocked', { status: 403 })
    }
    if(url.pathname.startsWith('/travel/api/')) {
      if(url.pathname==='/travel/api/schools/1/qr.svg')return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="white"/><text x="15" y="90" fill="black">Fixture QR preview</text></svg>',{headers:{'content-type':'image/svg+xml'}})
      let data=travelData[url.pathname]
      if(url.pathname==='/travel/api/hr/rows'){
        const table=hrTables.find(t=>t.name===url.searchParams.get('table'))
        assert.ok(table,'known HR table')
        data={total:1,rows:[{table:table.name,uid:'fixture-person',revision:1,values:{[table.identity]:'FICTIONAL-IDENTITY',姓名:'虚构人员',单位名称:hrSchool.school_name}}]}
      }
      if(data===undefined){blocked.push(url.pathname);return new Response('{}',{status:404})}
      return new Response(JSON.stringify({success:true,data}),{headers:{'content-type':'application/json'}})
    }
    if(url.pathname.startsWith('/travel/')){
      const name=url.pathname.slice('/travel/'.length)||'index.html'
      assert.ok(!name.includes('/'),'flat public fixture resource')
      const file=path.resolve(output,'../internal-theme-source/travel',name)
      const mime=name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'
      return new Response(fs.readFileSync(file),{headers:{'content-type':mime+'; charset=utf-8'}})
    }
    if (url.pathname.startsWith('/api/')) {
      if (!(url.pathname in fixtures)) { blocked.push(url.pathname); console.error('Unmapped fixture:',url.pathname); return new Response('{}', { status: 404 }) }
      return new Response(JSON.stringify(fixtures[url.pathname]), { headers: { 'content-type': 'application/json' } })
    }
    if (url.pathname in fixturePages) return new Response(fixturePages[url.pathname], {headers:{'content-type':'text/html; charset=utf-8'}})
    return net.fetch(request, { bypassCustomProtocolHandlers: true })
  })
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { nodeIntegration: false, contextIsolation: true } })
  win.webContents.on('console-message', (_event, level, message) => { if (level === 3) { errors.push(message); console.error(message) } })
  await win.loadURL('https://jyj.yunbg.vip/login')
  await win.webContents.executeJavaScript("localStorage.setItem('bureau_token','isolated-fixture-not-a-real-token')")
  const css = process.argv.includes('--live') ? await (await net.fetch('https://jyj.yunbg.vip/shared-ui/unified.css?v=20261114-5')).text() : fs.readFileSync(path.join(__dirname, 'theme/unified.css'), 'utf8')
  const settle = () => new Promise(resolve => setTimeout(resolve, 650))
  for (const [name, route] of [['status','/status'],['schools','/schools'],['settings','/settings'],['report','/reports/999991/2026-11'],['screen','/screen'],['collect','/collect']]) {
    console.log('Checking',name); win.setSize(1280, 900)
    if(name==='collect') await win.webContents.executeJavaScript("Array.from(document.querySelectorAll('.el-menu-item')).find(e=>e.textContent.includes('表单采集')).click()"); else await win.loadURL('https://jyj.yunbg.vip' + route)
    await win.webContents.insertCSS(css)
    await settle()
    if(route==='/travel/hr.html'){
      const colors=await win.webContents.executeJavaScript("({header:getComputedStyle(document.querySelector('body > header')).backgroundColor,active:getComputedStyle(document.querySelector('#hr-tabs button:not(.secondary)')).backgroundColor,secondary:getComputedStyle(document.querySelector('#hr-tabs button.secondary')).color})")
      assert.deepEqual(colors,{header:'rgb(47, 84, 235)',active:'rgb(47, 84, 235)',secondary:'rgb(47, 84, 235)'})
    }
    for (const size of ['desktop','mobile']) {
      if (size === 'mobile') { win.setSize(420, 900); await settle() }
      const state = await win.webContents.executeJavaScript(`({route:location.pathname,overflow:document.documentElement.scrollWidth>innerWidth+2,aside:getComputedStyle(document.querySelector('.layout-aside')).backgroundColor,theme:getComputedStyle(document.documentElement).getPropertyValue('--ui-brand').trim(),text:document.body.innerText})`)
      assert.equal(state.route, route)
      assert.equal(state.theme, '#2f54eb')
      assert.equal(state.aside, 'rgb(255, 255, 255)')
      assert.equal(state.overflow, false, name + ' ' + size + ' overflow')
      assert.ok(!/加载失败|加载报表失败/.test(state.text), state.text)
      if (name === 'schools' || name === 'report') assert.ok(state.text.includes('虚构验收学校'))
      await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
      fs.writeFileSync(path.join(output, `${name}-${size}.png`), (await win.webContents.capturePage()).toPNG())
      results.push({ name, size, route, overflow: state.overflow })
    }
    if (name === 'schools') {
      await win.webContents.executeJavaScript("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('新增学校')).click()")
      await settle()
      const dialog = await win.webContents.executeJavaScript("(()=>{const r=document.querySelector('.el-dialog').getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth}})()")
      assert.ok(dialog.left >= 0 && dialog.right <= dialog.width, 'school dialog fits mobile')
      fs.writeFileSync(path.join(output, 'school-dialog-mobile.png'), (await win.webContents.capturePage()).toPNG())
    }
  }
  for (const route of [...Object.keys(fixturePages),'/travel/','/travel/hr.html']) {
    const name=route.split('/').pop()||'travel'
    win.setSize(1280,900)
    await win.loadURL('https://jyj.yunbg.vip'+route)
    await win.webContents.insertCSS(css)
    await settle()
    if(route==='/travel/hr.html'){
      const colors=await win.webContents.executeJavaScript("({header:getComputedStyle(document.querySelector('body > header')).backgroundColor,active:getComputedStyle(document.querySelector('#hr-tabs button:not(.secondary)')).backgroundColor,secondary:getComputedStyle(document.querySelector('#hr-tabs button.secondary')).color})")
      assert.deepEqual(colors,{header:'rgb(47, 84, 235)',active:'rgb(47, 84, 235)',secondary:'rgb(47, 84, 235)'})
    }
    for (const size of ['desktop','mobile']) {
      if(size==='mobile'){win.setSize(420,900);await settle()}
      const state=await win.webContents.executeJavaScript(`({overflow:document.documentElement.scrollWidth>innerWidth+2,text:document.body.innerText,theme:getComputedStyle(document.documentElement).getPropertyValue('--ui-brand').trim()})`)
      assert.equal(state.overflow,false,name+' '+size+' overflow')
      assert.equal(state.theme,'#2f54eb')
      assert.ok(state.text.includes('虚构'))
      await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
      fs.writeFileSync(path.join(output,`${name}-${size}.png`),(await win.webContents.capturePage()).toPNG())
      results.push({name,size,route,overflow:state.overflow})
    }
    if(route==='/travel/'){
      await win.webContents.executeJavaScript("document.getElementById('newApplicationBtn').click()")
      await settle()
      assert.equal(await win.webContents.executeJavaScript("Boolean(document.getElementById('applicationForm'))"),true)
      assert.equal(await win.webContents.executeJavaScript("document.documentElement.scrollWidth>innerWidth+2"),false)
      await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
      fs.writeFileSync(path.join(output,'travel-form-mobile.png'),(await win.webContents.capturePage()).toPNG())
      await win.webContents.executeJavaScript("document.querySelector('[data-close]').click();document.querySelector('[data-view=settings]').click()")
      await settle()
      assert.equal(await win.webContents.executeJavaScript("Boolean(document.getElementById('settingsForm'))"),true)
      fs.writeFileSync(path.join(output,'travel-settings-mobile.png'),(await win.webContents.capturePage()).toPNG())
    }
  }
  assert.equal(await win.webContents.executeJavaScript("document.querySelectorAll('#hr-tabs button').length"),7)
  for(const table of hrTables){
    await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('#hr-tabs button')).find(e=>e.textContent.startsWith(${JSON.stringify(table.name)})).click()`)
    await settle()
    const text=await win.webContents.executeJavaScript("document.querySelector('#hr-title').textContent")
    assert.ok(text.includes(table.name))
  }
  await win.webContents.executeJavaScript("document.querySelector('#hr-grid button').click()")
  await settle()
  assert.equal(await win.webContents.executeJavaScript("document.querySelector('#hr-editor').hidden"),false)
  fs.writeFileSync(path.join(output,'hr-editor-mobile.png'),(await win.webContents.capturePage()).toPNG())
  assert.deepEqual(blocked, [])
  assert.deepEqual(errors, [])
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, blocked, errors, fixtureOnly: true }, null, 2))
  console.log(JSON.stringify({ passed: results.length, dialog: 'passed', productionBusinessRequests: 0 }))
  win.destroy(); app.quit()
}).catch(error => { console.error(error); app.exit(1) })
