const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'hr-profile-browser-')))
app.whenReady().then(async()=>{const base=process.env.HR_PROFILE_URL;assert.equal(new URL(base).hostname,'127.0.0.1');const win=new BrowserWindow({show:false,width:1280,height:960,webPreferences:{contextIsolation:true,nodeIntegration:false}}),errors=[];win.webContents.on('console-message',(_e,level,message)=>{if(level===3)errors.push(message)})
 const js=s=>win.webContents.executeJavaScript(s),wait=async s=>{for(let n=0;n<100;n++){if(await js(s))return;await new Promise(r=>setTimeout(r,80))}throw Error('页面未就绪：'+await js('document.body.innerText'))}
 const setCookie=async cookie=>win.webContents.session.cookies.set({url:base,name:cookie.split('=')[0],value:cookie.split('=').slice(1).join('='),path:'/'})
 await setCookie(process.env.HR_PROFILE_COOKIE);await win.loadURL(base+'/hr-profile.html');await wait("document.querySelector('#person').options.length===1&&!document.querySelector('#reload').disabled")
 assert.equal(await js("getComputedStyle(document.querySelector('body>header h1')).color"),'rgb(31, 41, 55)')
 assert.match(await js("document.querySelector('#records').innerText"),/教师更正的虚构电话/)
 await js("document.querySelector('#identity-search').value='001234567890123456';document.querySelector('#identity-search-button').click()");await wait("!document.querySelector('#identity-search-button').disabled&&document.querySelector('#message').textContent==='已完成'");
 assert.match(await js("document.querySelector('#records').innerText"),/教师更正的虚构电话/);
 assert.ok(await js("[...document.querySelectorAll('#task-fields input:checked')].every(i=>i.dataset.kind==='teaching')"));
 assert.equal(await js("document.querySelectorAll('#tabs > button').length"),4);
 assert.equal(await js("document.querySelector('#more-actions').open"),false);
 await js("document.querySelector('#more-actions summary').click()");
 assert.equal(await js("document.querySelector('#more-actions').open"),true);
 assert.equal(await js("document.querySelector('#more-actions [data-tab=requests-panel]').textContent"),'申请与审核');

 await js("document.querySelector('#new-record').click()");await wait("document.querySelector('#editor').open");await js("document.querySelector('#editor-close').click()")
 await js("document.querySelector('[data-tab=report-panel]').click();document.querySelector('#report-preview').click()")
 await wait("!document.querySelector('#report-freeze').hidden&&!document.querySelector('#report-preview').disabled")
 assert.match(await js("document.querySelector('#report').innerText"),/人员 1 人/)
 await wait("document.querySelector('#message').textContent==='已完成'");await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const out=path.resolve(__dirname,'../.codex-dev/profile-completion');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'desktop.png'),(await win.webContents.capturePage()).toPNG())
 await js("document.querySelector('[data-tab=import-panel]').click()");await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 assert.equal(await js("getComputedStyle(document.querySelector('#import-form')).display"),'grid');
 fs.writeFileSync(path.join(out,'import-desktop.png'),(await win.webContents.capturePage()).toPNG());
 await win.setSize(390,844);await js("document.querySelector('[data-tab=person-panel]').click()")
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');assert.ok(await js('document.documentElement.scrollWidth<=window.innerWidth+2'),'移动布局不应整页横向溢出')
 fs.writeFileSync(path.join(out,'mobile.png'),(await win.webContents.capturePage()).toPNG())
 await setCookie(process.env.HR_PROFILE_TEACHER_COOKIE);await win.loadURL(base+'/hr-profile.html');await wait("document.querySelector('#person').options.length===1&&!document.querySelector('#reload').disabled")
 assert.equal(await js("document.querySelector('[data-tab=import-panel]').hidden"),true)
 await js("document.querySelector('[data-tab=todos-panel]').click()");await wait("document.querySelector('#todos-list').textContent.includes('待办导航测试')&&!document.querySelector('#todos-refresh').disabled");await js("document.querySelector('#todos-list button').click()");await wait("!document.querySelector('#requests-panel').hidden&&document.querySelector('#requests-panel').textContent.includes('待办导航测试')&&!document.querySelector('#reload').disabled");await js("document.querySelector('[data-tab=person-panel]').click()")
 await js("document.querySelector('#payroll-read').click()");await wait("document.querySelector('#payroll-results').textContent.includes('2345')");assert.ok(await js("document.querySelector('#legacy-hr-exchange').hidden"));

 await js("[...document.querySelectorAll('#records button')].find(b=>b.textContent==='查看详情').click()");await wait("document.querySelector('#record-viewer').open");
 assert.equal(await js("document.querySelectorAll('#viewer-content input').length"),0);
 await js("document.querySelector('#viewer-edit').click()");await wait("document.querySelector('#editor').open")
 assert.equal(await js("document.querySelector('#record-save').hidden"),true)
 assert.equal(await js("document.querySelector('#record-request').hidden"),false)
 fs.writeFileSync(path.join(out,'editor-mobile.png'),(await win.webContents.capturePage()).toPNG());
 await win.setSize(1280,960);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');fs.writeFileSync(path.join(out,'editor-desktop.png'),(await win.webContents.capturePage()).toPNG());
 await setCookie(process.env.HR_PROFILE_COOKIE);await win.loadURL(base+'/hr.html');await wait("document.querySelector('#hr-profile-link').textContent==='基本档案（1）'&&!document.querySelector('#refresh').disabled");
 assert.equal(await js("document.querySelector('#hr-tables').hidden"),true);
 await js("document.querySelector('#hr-profile-link').click()");await wait("location.pathname.endsWith('/hr-profile.html')&&document.querySelector('#person').options.length===1&&!document.querySelector('#reload').disabled");
 await win.loadURL(base+'/hr.html');await wait("document.querySelector('#hr-profile-link').textContent==='基本档案（1）'&&!document.querySelector('#refresh').disabled");
 await js("document.querySelector('#school').selectedIndex=1;document.querySelector('#school').dispatchEvent(new Event('change'))");await wait("document.querySelector('#hr-profile-link').textContent==='基本档案（0）'&&!document.querySelector('#refresh').disabled");
 assert.equal(await js("[...document.querySelectorAll('#hr-tabs button')].some(b=>/^(人事信息|在编教职工基本信息)（/.test(b.textContent))"),false);
 assert.equal(await js("document.querySelectorAll('#hr-tabs a').length"),1);
 assert.deepEqual(errors,[]);win.destroy();console.log('PASS real Chromium desktop/mobile, records, reports, editor and teacher visibility');app.quit()
}).catch(e=>{console.error(e);app.exit(1)})
