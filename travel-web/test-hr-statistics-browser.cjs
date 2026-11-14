const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'hr-statistics-browser-')))
app.disableHardwareAcceleration()
app.whenReady().then(async()=>{
 const base=process.env.HR_VISUAL_URL,cookie=process.env.HR_VISUAL_COOKIE
 assert.ok(base&&new URL(base).hostname==='127.0.0.1','only isolated test server')
 const win=new BrowserWindow({show:false,width:1200,height:900,webPreferences:{contextIsolation:true,nodeIntegration:false}})
 await win.webContents.session.cookies.set({url:base,name:'travel_session',value:cookie.slice(cookie.indexOf('=')+1),path:'/'})
 await win.loadURL(base+'/hr.html')
 for(let i=0;i<40;i++){
  if(await win.webContents.executeJavaScript("document.querySelector('#hr-statistics-body').textContent.includes('虚构学校')"))break
  await new Promise(r=>setTimeout(r,100))
 }
 await win.webContents.executeJavaScript("document.getElementById('hr-statistics').open=true")
 const text=await win.webContents.executeJavaScript("document.querySelector('#hr-statistics-body').textContent")
 assert.ok(text.includes('1 人'),text)
 assert.ok(text.includes('主表人员未填写人数'),text)
 assert.ok(text.includes('最高学历'),text)
 assert.equal(await win.webContents.executeJavaScript("document.querySelectorAll('#hr-statistics-body table tr').length"),8)
 const output=path.resolve(__dirname,'../app/.codex-dev/hr-statistics');fs.mkdirSync(output,{recursive:true})
 for(const size of ['desktop','mobile']){
  if(size==='mobile')win.setSize(420,900)
  await new Promise(r=>setTimeout(r,650));await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
  assert.equal(await win.webContents.executeJavaScript('document.documentElement.scrollWidth>innerWidth+2'),false)
  fs.writeFileSync(path.join(output,size+'.png'),(await win.webContents.capturePage()).toPNG())
 }
 console.log('PASS: authenticated statistics render, seven table counts, desktop/mobile layout')
 win.destroy();app.quit()
}).catch(e=>{console.error(e);app.exit(1)})
