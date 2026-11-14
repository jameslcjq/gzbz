const{app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
app.disableHardwareAcceleration();app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'entry-public-')))
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{contextIsolation:true,nodeIntegration:false}}),out=path.resolve(__dirname,'../../app/.codex-dev/unified-entry-live');fs.mkdirSync(out,{recursive:true})
 for(const route of ['/','/travel/hr.html','/travel/invoices.html','/collect/admin','/api/license/admin/center']){
  await win.loadURL('https://jyj.yunbg.vip'+route)
  let ok=false;for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript("location.pathname==='/'&&document.getElementById('login')&&!document.getElementById('login').hidden")){ok=true;break}await new Promise(r=>setTimeout(r,100))}assert.ok(ok,'anonymous route returns to central login '+route)
 }
 for(const size of ['desktop','mobile']){if(size==='mobile')win.setSize(420,900);await new Promise(r=>setTimeout(r,300));assert.equal(await win.webContents.executeJavaScript('document.documentElement.scrollWidth>innerWidth+2'),false);fs.writeFileSync(path.join(out,size+'.png'),(await win.webContents.capturePage()).toPNG())}
 console.log('PASS: live root and four legacy entries redirect to unified login, desktop/mobile fit; no credentials or business writes');win.destroy();app.quit()
}).catch(e=>{console.error(e);app.exit(1)})
