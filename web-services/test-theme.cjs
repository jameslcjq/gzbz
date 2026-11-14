// Read-only browser preview: injects candidate CSS into isolated windows, never submits forms.
const {app,BrowserWindow}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const live=process.argv.includes('--live')
const output=path.resolve(__dirname,`../app/.codex-dev/theme-${live?'live':'preview'}`)
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'vps-theme-preview-'))
app.disableHardwareAcceleration()
app.setPath('userData',profile)
app.on('window-all-closed',()=>{})
const routes=[
 ['portal','https://jyj.yunbg.vip/admin-portal/'],['bureau','https://jyj.yunbg.vip/'],
 ['travel','https://jyj.yunbg.vip/travel/'],['hr','https://jyj.yunbg.vip/travel/hr.html'],
 ['collect','https://jyj.yunbg.vip/collect/admin'],['license','https://jyj.yunbg.vip/api/license/admin/center'],
 ['invoices','https://jyj.yunbg.vip/travel/invoices.html'],['family-original','https://img.yunbg.vip/'],['downloads','https://jyj.yunbg.vip/downloads/']
]
app.whenReady().then(async()=>{
 fs.mkdirSync(output,{recursive:true})
 const css=fs.readFileSync(path.join(__dirname,'theme/unified.css'),'utf8'),results=[]
 for(const [name,url] of routes){
  const win=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{contextIsolation:true,nodeIntegration:false}})
  try{
   await win.loadURL(url)
   await new Promise(r=>setTimeout(r,500))
   if(!live&&name!=='family-original')await win.webContents.insertCSS(css)
   await new Promise(r=>setTimeout(r,500))
   const inspect=()=>win.webContents.executeJavaScript(`({title:document.title,url:location.href,overflow:document.documentElement.scrollWidth>innerWidth+2,viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,card:Array.from(document.querySelectorAll('.el-card')).map(e=>({classes:e.className,parent:e.parentElement.className,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right})),background:getComputedStyle(document.body).backgroundColor,font:getComputedStyle(document.body).fontFamily,buttons:document.querySelectorAll('button').length,theme:getComputedStyle(document.documentElement).getPropertyValue('--ui-brand').trim()})`)
   if(['hr','invoices'].includes(name)){
    const header=await win.webContents.executeJavaScript("getComputedStyle(document.querySelector('body > header')).backgroundColor")
    if(header!=='rgb(47, 84, 235)')throw Error('Header does not match desktop palette: '+header)
   }
   const desktop=await inspect();fs.writeFileSync(path.join(output,name+'-desktop.png'),(await win.webContents.capturePage()).toPNG())
   win.setSize(420,900);await new Promise(r=>setTimeout(r,700));await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');const mobile=await inspect();fs.writeFileSync(path.join(output,name+'-mobile.png'),(await win.webContents.capturePage()).toPNG())
   results.push({name,desktop,mobile})
  }catch(error){results.push({name,error:error.message})}finally{win.destroy()}
 }
 fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results))
 const failed=results.some(r=>{const expected=r.name==='family-original'?'':'#2f54eb';return r.error||r.desktop.theme!==expected||r.mobile.theme!==expected||r.desktop.overflow||r.mobile.overflow})
 app.exit(failed?1:0)
}).catch(error=>{console.error(error);app.exit(1)})
