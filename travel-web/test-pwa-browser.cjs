const { app, BrowserWindow } = require('electron'), assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'school-pwa-browser-'))
app.setPath('userData', path.join(root, 'profile')); app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})
let phase = 'starting'
setTimeout(() => { console.error('PWA test timeout at', phase); app.exit(1) }, 45000).unref()
app.whenReady().then(async () => {
  const base = process.env.HR_VISUAL_URL, cookie = process.env.HR_VISUAL_COOKIE
  assert.equal(new URL(base).hostname, '127.0.0.1')
  const windows = []; let offline = false
  const proxy = http.createServer((req, res) => {
    if (!req.url.startsWith('/travel/')) { res.setHeader('Content-Type', 'text/html'); res.end('<html><body>Other application</body></html>'); return }
    if (offline) { req.socket.destroy(); return }
    const upstream = http.request(base + req.url.slice('/travel'.length), { method: req.method, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers); reply.pipe(res)
    })
    upstream.on('error', () => { res.destroy() }); req.pipe(upstream)
  })
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${proxy.address().port}`, prefix = origin + '/travel/'
  const create = () => { const win = new BrowserWindow({ show: false, width: 1100, height: 850, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } }); windows.push(win); return win }
  const evaluate = (win, script) => win.webContents.executeJavaScript(script)
  async function waitFor(win, condition) {
    for (let i = 0; i < 100; i++) {
      if (!win.webContents.isLoading() && await evaluate(win, condition)) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error('页面未就绪: ' + condition)
  }
  async function api(route, body) {
    const response = await fetch(base + route, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie, Origin: base, 'X-HR-Request': '1', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const result = await response.json(); assert.equal(result.success, true, result.error); return result.data
  }
  try {
    const school = await api('/api/schools', { school_code: '999987', school_name: '虚构PWA学校' })
    await api('/api/hr/rows?school_id=' + school.id, { table: '人事信息', values: { 姓名: '虚构PWA甲', 身份证号码: 'FICTIONAL-PWA-001', 工资卡卡号: '999999999999991234' } })
    for (const entry of ['/hr.html', '/invoices.html', '/index.html']) {
      const response = await fetch(base + entry)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const html = await response.text(); assert.ok(html.includes('href="pwa.webmanifest"')); assert.ok(html.includes('src="pwa.js"'))
    }
    const rawManifest = await fetch(base + '/pwa.webmanifest')
    assert.ok(rawManifest.headers.get('content-type').includes('application/manifest+json'))
    const manifest = await rawManifest.json()
    assert.equal(new URL(manifest.scope, base + '/pwa.webmanifest').href, base + '/')
    assert.equal(new URL(manifest.start_url, prefix + 'pwa.webmanifest').href, prefix + 'hr.html')
    const main = create(), second = create(), outside = create()
    phase = 'root scope'
    const rootPage = create()
    await rootPage.loadURL(base + '/hr.html')
    phase = 'root worker ready'
    await evaluate(rootPage, `Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('root worker未就绪')),10000))]).then(r=>r.scope)`)
    await waitFor(rootPage, 'Boolean(navigator.serviceWorker.controller)')
    assert.equal(await evaluate(rootPage, 'navigator.serviceWorker.controller.scriptURL'), base + '/pwa-sw.js')
    rootPage.destroy()
    phase = 'cookie and debugger setup'
    await main.webContents.session.cookies.set({ url: origin, name: 'travel_session', value: cookie.slice(cookie.indexOf('=') + 1), path: '/' })
    await main.loadURL('about:blank')
    await main.webContents.debugger.attach('1.3')
    await main.webContents.debugger.sendCommand('Page.enable')
    // 阻止弹出操作系统安装交互；安装条件用CDP真实检查，按钮分支在下方替换浏览器事件边界。
    await main.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: "window.addEventListener('beforeinstallprompt',event=>{if(event.isTrusted){event.preventDefault();event.stopImmediatePropagation()}},true)" })
    phase = 'prefixed scope'
    await main.loadURL(prefix + 'hr.html')
    await evaluate(main, `Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('worker未就绪')),10000))]).then(r=>r.scope)`)
    await waitFor(main, 'Boolean(navigator.serviceWorker.controller)')
    assert.equal(await evaluate(main, 'navigator.serviceWorker.controller.scriptURL'), prefix + 'pwa-sw.js')
    await waitFor(main, `document.querySelector('#school option[value="${school.id}"]')!==null`)
    await evaluate(main, `document.getElementById('school').value='${school.id}';document.getElementById('school').dispatchEvent(new Event('change'))`)
    await waitFor(main, "document.getElementById('hr-grid').textContent.includes('虚构PWA甲')")
    const data = await evaluate(main, `fetch('api/hr/rows?school_id=${school.id}&table='+encodeURIComponent('人事信息')).then(r=>r.json())`)
    assert.equal(data.data.rows[0].values.工资卡卡号, '999999999999991234')
    assert.deepEqual(await evaluate(main, 'caches.keys()'), [])
    const parsed = await main.webContents.debugger.sendCommand('Page.getAppManifest')
    assert.deepEqual(parsed.errors, []); assert.equal(parsed.url, prefix + 'pwa.webmanifest')
    phase = 'installability'
    const installation = await main.webContents.debugger.sendCommand('Page.getInstallabilityErrors')
    assert.deepEqual(installation.installabilityErrors, [], JSON.stringify(installation))
    for (const icon of manifest.icons) {
      const size = Number(icon.sizes.split('x')[0])
      const actual = await evaluate(main, `new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve([image.naturalWidth,image.naturalHeight]);image.onerror=reject;image.src=${JSON.stringify(prefix + icon.src)}})`)
      assert.deepEqual(actual, [size, size])
    }
    phase = 'install button'
    await waitFor(main, "!document.querySelector('#pwa-install-panel button').disabled")
    await evaluate(main, "document.querySelector('#pwa-install-panel button').click()")
    await waitFor(main, "document.getElementById('pwa-install-panel').textContent.includes('浏览器菜单')")
    main.setSize(390, 844)
    assert.equal(await evaluate(main, 'document.getElementById("pwa-install-panel").getBoundingClientRect().right<=innerWidth'), true)
    assert.equal(await evaluate(main, 'document.documentElement.scrollWidth<=innerWidth'), true)
    const output = path.resolve(__dirname, '../app/.codex-dev/pwa'); fs.mkdirSync(output, { recursive: true })
    fs.writeFileSync(path.join(output, 'mobile.png'), (await main.webContents.capturePage()).toPNG())
    for (const [outcome, text] of [['dismissed', '已取消安装'], ['accepted', '已接受安装']]) {
      await evaluate(main, `(()=>{const event=new Event('beforeinstallprompt',{cancelable:true});event.prompt=async()=>{window.fixturePromptCalls=(window.fixturePromptCalls||0)+1};event.userChoice=Promise.resolve({outcome:${JSON.stringify(outcome)}});window.dispatchEvent(event);document.querySelector('#pwa-install-panel button').click()})()`)
      await waitFor(main, `document.getElementById('pwa-install-panel').textContent.includes(${JSON.stringify(text)})`)
    }
    assert.equal(await evaluate(main, 'window.fixturePromptCalls'), 2)
    await evaluate(main, "window.dispatchEvent(new Event('appinstalled'))")
    assert.equal(await evaluate(main, "document.getElementById('pwa-install-panel').style.display"), 'none')
    phase = 'offline'
    await second.loadURL(prefix + 'hr.html')
    await waitFor(second, 'Boolean(navigator.serviceWorker.controller)')
    await outside.loadURL(origin + '/outside.html')
    assert.equal(await evaluate(outside, 'navigator.serviceWorker.controller===null'), true)
    await evaluate(outside, "localStorage.setItem('other-app-fixture','keep')")
    // 请求失败必须报错，worker不能拿旧成功数据代替；导航仅返回无业务数据的提示。
    offline = true
    assert.equal(await evaluate(main, "fetch('api/hr/context').then(()=>false,()=>true)"), true)
    await main.loadURL(prefix + 'hr.html')
    assert.ok((await evaluate(main, 'document.body.textContent')).includes('需要联网'))
    assert.equal(await evaluate(main, "document.body.textContent.includes('虚构PWA甲')"), false)
    assert.deepEqual(await evaluate(main, 'caches.keys()'), [])
    offline = false
    phase = 'logout'
    await main.loadURL(prefix + 'hr.html')
    await waitFor(main, "document.getElementById('logout')&&!document.getElementById('logout').hidden")
    await evaluate(second, "const marker=document.createElement('p');marker.id='old-session-marker';marker.textContent='旧账号内容';document.body.append(marker)")
    await evaluate(main, "document.getElementById('logout').click()")
    for (const win of [main, second]) {
      await waitFor(win, "document.getElementById('login')&&!document.getElementById('login').hidden&&!document.getElementById('old-session-marker')")
      assert.deepEqual(await evaluate(win, 'caches.keys()'), [])
      assert.equal(await evaluate(win, "document.body.textContent.includes('虚构PWA甲')"), false)
    }
    assert.equal(await evaluate(outside, "localStorage.getItem('other-app-fixture')"), 'keep')
    assert.ok((await evaluate(outside, 'document.body.textContent')).includes('Other application'))
    const denied = await evaluate(main, "fetch('api/hr/context').then(r=>r.status)")
    assert.equal(denied, 401)
    phase = 'portal logout'
    const adminAgain = await evaluate(main, `fetch('api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'fixture-admin-only-12345'})}).then(r=>r.json())`)
    assert.equal(adminAgain.success, true)
    await second.loadURL(prefix + 'index.html')
    await waitFor(second, "Boolean(document.getElementById('logoutBtn'))")
    await evaluate(second, "document.getElementById('logoutBtn').click()")
    await waitFor(second, "location.pathname==='/admin-portal/logout'")
    assert.ok((await evaluate(second, 'document.body.textContent')).includes('Other application'))
    await second.loadURL(prefix + 'hr.html')
    phase = 'password change'
    const login = await evaluate(main, `fetch('api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'999987rs',password:'admin123'})}).then(r=>r.json())`)
    assert.equal(login.success, true); assert.equal(login.data.must_change_password, true)
    await main.loadURL(prefix + 'hr.html')
    await waitFor(main, "document.getElementById('password-section')&&!document.getElementById('password-section').hidden")
    // 改密失败不结束会话，也不清除当前页面；成功后所有本应用窗口清屏。
    const failed = await evaluate(main, `fetch('api/auth/change-password',{method:'POST',headers:{'Content-Type':'application/json','X-HR-Request':'1'},body:JSON.stringify({current_password:'wrong',new_password:'fixture-new-password-98765'})}).then(r=>r.json())`)
    assert.equal(failed.success, false)
    assert.equal(await evaluate(main, "document.getElementById('password-section').hidden"), false)
    await evaluate(second, "const changedMarker=document.createElement('p');changedMarker.id='old-session-marker';changedMarker.textContent='改密前内容';document.body.append(changedMarker)")
    await evaluate(main, `document.querySelector('#password-form [name=current_password]').value='admin123';document.querySelector('#password-form [name=new_password]').value='fixture-new-password-98765';document.querySelector('#password-form [name=confirm_password]').value='fixture-new-password-98765';document.getElementById('password-form').requestSubmit()`)
    for (const win of [main, second]) await waitFor(win, "document.getElementById('login')&&!document.getElementById('login').hidden&&!document.getElementById('old-session-marker')&&document.getElementById('password-section').hidden")
    assert.equal(await evaluate(main, "fetch('api/hr/context').then(r=>r.status)"), 401)
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), fixtureRoot: root, manifestErrors: parsed.errors, installabilityErrors: installation.installabilityErrors, scopes: ['/', '/travel/'], noBusinessCache: true, offlineReadDenied: true, logoutClearsOtherWindows: true, portalLogoutPreserved: true, passwordChangeClearsOtherWindows: true, failedPasswordChangePreservesSession: true, outsideApplicationPreserved: true, installButtonBranches: 'fallback, dismissed, accepted, appinstalled (browser event boundary only)' }, null, 2))
    console.log('PASS: real Chromium manifest/installability/icons, scoped worker, no-cache authenticated reads, offline refusal, logout across windows and other-app preservation', root)
  } finally {
    for (const win of windows) if (!win.isDestroyed()) win.destroy()
    await new Promise(resolve => { proxy.close(resolve); proxy.closeAllConnections() })
  }
  app.quit()
}).catch(error => { console.error(error); app.exit(1) })
