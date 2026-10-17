import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
import { parse, compileStyle } from '@vue/compiler-sfc'

// R-PRINT-20261017-02 / R-PRINT-20261017-03：
// 只挂载真实 SFC 的打印模板，字体/设置/分页/打印调度均来自生产代码。
// 隔离 userData，不加载应用主入口、不打开业务数据库或真实打印机。
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const output = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), 'gzbz-reimbursement-print-'))
mkdirSync(output, { recursive: true })
const scope = 'data-v-reimbursement-print-check'
const views = join(appRoot, 'src/renderer/src/reimbursement/modules/reimbursement/views')
function template(name, tab) {
  const source = readFileSync(join(views, name), 'utf8')
  const { descriptor } = parse(source)
  const start = descriptor.template.content.indexOf('<div ', descriptor.template.content.indexOf(`data-print-tab="${tab}"`) - 80)
  const anchor = descriptor.template.content.indexOf(`data-print-tab="${tab}"`)
  const actualStart = descriptor.template.content.lastIndexOf('<div ', anchor)
  const end = descriptor.template.content.indexOf('</section>', actualStart)
  const divEnd = descriptor.template.content.indexOf('</div>', end) + 6
  if (start < 0 || actualStart < 0 || end < 0) throw new Error('Missing actual print template: ' + name + '/' + tab)
  const styles = descriptor.styles.map((style) => {
    const result = compileStyle({ source: style.content, filename: name, id: scope, scoped: style.scoped })
    if (result.errors.length) throw new Error(String(result.errors))
    return result.code
  }).join('\n')
  return { fragment: descriptor.template.content.slice(actualStart, divEnd), styles }
}
const fragments = {
  invoice: template('InvoiceList.vue', 'detail'), archived: template('ArchivedInvoiceList.vue', 'detail'),
  imported: template('InvoiceList.vue', 'import'), voucher: template('InvoiceList.vue', 'voucher'),
}
function travelCss(source) {
  return parse(source).descriptor.styles.map((style) => {
    const result = compileStyle({ source: style.content, filename: 'TravelReimbursementDocuments.vue', id: scope, scoped: style.scoped })
    if (result.errors.length) throw new Error(String(result.errors))
    return result.code
  }).join('\n')
}
const travelCurrent = readFileSync(join(views, 'TravelReimbursementDocuments.vue'), 'utf8')
const baseline = spawnSync('git', ['show', '25a5f87:app/src/renderer/src/reimbursement/modules/reimbursement/views/TravelReimbursementDocuments.vue'], { cwd: appRoot, encoding: 'utf8' })
if (baseline.status !== 0) throw new Error('Cannot read fixed baseline for travel font regression')
writeFileSync(join(output, 'inputs.json'), JSON.stringify({ fragments, travel: { baseline: travelCss(baseline.stdout), current: travelCss(travelCurrent) }, scope }))
const renderer = `
import { createApp, nextTick } from 'vue/dist/vue.esm-bundler.js';
import * as print from ${JSON.stringify(join(views, 'reimbursementPrint.ts'))};
import { formatAmount, formatImportCell, reimbursementVoucherTemplateItems, voucherTemplateItemStyle, voucherTemplateItemText } from ${JSON.stringify(join(views, 'invoiceListHelpers.ts'))};
let app;
window.mountPrintCase = async (input) => {
  app?.unmount();
  document.body.innerHTML = '<div id="fixture"></div>';
  document.head.querySelectorAll('style[data-fixture]').forEach(node => node.remove());
  const style = document.createElement('style'); style.dataset.fixture = '1';
  style.textContent = 'html,body{margin:0;padding:0}body{font-family:serif;background:#eee}' + input.styles;
  document.head.appendChild(style);
  const values = new Map();
  window.__printRequest = null; window.__printComplete = false;
  window.api = { settings: {
    getBatch: async keys => ({ success:true, data:Object.fromEntries(keys.map(key => [key,values.get(key)||''])) }),
    set: async (key,value) => { values.set(key,value); return {success:true}; }
  }, print: {
    listPrinters: async () => ({success:true,data:[{name:'SYNTHETIC-PRINTER',isDefault:true}]}),
    currentView: async request => { window.__printRequest=request; await new Promise(resolve => {window.__finishPrint=resolve}); return {success:true}; }
  }};
  window.salaryApi={listSystemPrintFonts:async()=>[{family:'Noto Sans CJK SC',displayName:'Noto Sans CJK SC'},{family:'Noto Serif CJK SC',displayName:'Noto Serif CJK SC'}]};
  await print.loadReimbursementPrintOptions(true);
  if(input.tab==='voucher') { Object.assign(print.reimbursementVoucherLayout,input.layout); await print.saveReimbursementPrintLayout('voucher'); }
  else {
    Object.assign(print.reimbursementReportLayouts[input.tab],input.layout);
    if(input.layout.paper!=='a4') await print.changeReimbursementReportPaper(input.tab);
    Object.assign(print.reimbursementReportLayouts[input.tab],input.layout);
    await print.saveReimbursementPrintLayout(input.tab);
  }
  print.reimbursementShowA4Frame.value=true;
  app=createApp({__scopeId:input.scope,template:input.fragment,setup(){return {
    reimbursePackage:input.data,batchReportData:input.data,reimbursePrintMonth:'10',batchReportPrintMonth:'10',
    reimbursementShowA4Frame:print.reimbursementShowA4Frame,reimbursementReportPrintStyle:print.reimbursementReportPrintStyle,
    reimbursementImportPrintStyle:print.reimbursementImportPrintStyle,reimbursementVoucherPrintStyle:print.reimbursementVoucherPrintStyle,
    formatAmount,formatImportCell,reimbursementVoucherTemplateItems,voucherTemplateItemStyle,
    voucherTemplateBackgroundUrl:'',formatVoucherTemplateItem:item=>voucherTemplateItemText(item,'2026-10-17',input.data.voucherData||{})
  }}});
  app.directive('reimbursement-print-preview',print.vReimbursementPrintPreview);
  app.mount('#fixture'); await nextTick(); await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  return window.printGeometry();
};
window.printGeometry=()=>{
 const root=document.querySelector('.reimburse-print-root');
 const pages=[...root.querySelectorAll('.print-preview-page')];
 const source=root.querySelector('.reimbursement-preview-source');
 return {
  pageCount:pages.length,error:root.querySelector('.reimbursement-preview-error:not([hidden])')?.textContent||'',
  sourceColumns:source?.querySelectorAll('thead th').length||0,
  pages:pages.map(page=>{ const area=page.querySelector('.print-report-area').getBoundingClientRect(); const content=page.querySelector('.print-report-content');const rect=content.getBoundingClientRect();return {
   text:content.innerText,rows:content.querySelectorAll('tbody tr').length,columns:content.querySelectorAll('thead th').length,
   zoom:getComputedStyle(content).zoom,font:getComputedStyle(content).fontFamily,
   x:rect.left-area.left,y:rect.top-area.top,width:rect.width,height:rect.height,
   headerText:content.querySelector('h2')?.textContent,hasTotal:!!content.querySelector('.report-total-row')
  }}),
  voucher:root.querySelector('.voucher-template-sheet')?{width:root.querySelector('.voucher-template-sheet').getBoundingClientRect().width,font:getComputedStyle(root.querySelector('.voucher-template-field')).fontFamily,
    fields:[...root.querySelectorAll('.voucher-template-field')].filter(field=>field.textContent.trim()).map(field=>({text:field.textContent.trim(),width:field.clientWidth,scrollWidth:field.scrollWidth,height:field.clientHeight,scrollHeight:field.scrollHeight}))}:null
 };
};
window.beginPrint=()=>{const root=document.querySelector('.reimburse-print-root');window.__printPromise=print.printReimbursementTab(root.dataset.printTab,root).then(()=>{window.__printComplete=true});return true};
window.endPrint=async()=>{window.__finishPrint?.();await window.__printPromise;return true};
window.showTravel=async(input)=>{
 app?.unmount(); app=undefined;
 document.body.innerHTML='<div class="travel-print-root" style="display:block;--tv-page-w:230mm;--tv-page-h:140mm"><section class="print-page"><span class="tv-v">FIRST_TRAVEL</span></section><section class="print-page"><span class="tv-v">SECOND_TRAVEL</span></section></div>';
 document.head.querySelectorAll('style[data-fixture]').forEach(node=>node.remove());
 const style=document.createElement('style');style.dataset.fixture='1';style.textContent='html,body{margin:0;padding:0;font-family:serif}'+input.styles+'@media print{@page{size:230mm 140mm;margin:0}}';document.head.appendChild(style);
 document.querySelectorAll('body *').forEach(node=>node.setAttribute(input.scope,''));
 await document.fonts.ready;
 return [...document.querySelectorAll('.print-page')].map(page=>({font:getComputedStyle(page).fontFamily,nowrap:getComputedStyle(page).whiteSpace,breakAfter:getComputedStyle(page).breakAfter}));
};
`
await build({ stdin: { contents: renderer, resolveDir: appRoot, sourcefile: 'synthetic-print-renderer.ts' },
  bundle: true, format: 'iife', platform: 'browser', outfile: join(output, 'renderer.js'),
  alias: { '@shared': join(appRoot, 'src/shared') }, define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' } })
writeFileSync(join(output, 'fixture.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><script src="renderer.js"></script></body></html>')
const main = `
const { app,BrowserWindow }=require('electron');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {PDFDocument}=require(${JSON.stringify(require.resolve('pdf-lib'))});
app.setPath('userData',path.join(__dirname,'isolated-user-data'));
app.whenReady().then(async()=>{
 const inputs=JSON.parse(fs.readFileSync(path.join(__dirname,'inputs.json'),'utf8'));
 const window=new BrowserWindow({show:false,width:1060,height:1240,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,spellcheck:false}});
 await window.loadFile(path.join(__dirname,'fixture.html'));window.webContents.debugger.attach('1.3');
 const call=(name,arg)=>window.webContents.executeJavaScript(name+'('+JSON.stringify(arg)+')');
 const baseLayout={paper:'a4',scalePercent:105.5,fontFamily:'Noto Sans CJK SC',offsetXmm:0,offsetYmm:0,marginTopBottomMm:12,marginSideMm:20};
 const data={unitName:'虚构样例学校',detailRows:Array.from({length:45},(_,index)=>({id:index+1,seq:index+1,payeeName:index===7?'虚构单位名称较长用于测试自动换行与跨页完整保留收款人信息':'虚构收款人'+String(index+1).padStart(3,'0'),reimbursementSubject:'办公费',amount:index===44?987654321.98:1234.56,notes:'NOTE_SHOULD_NOT_PRINT'})),totalAmount:987708642.62,importHeaders:['序号','收款人','银行','账号','金额'],importRows:[{'序号':1,'收款人':'虚构收款人','银行':'虚构银行','账号':'00123456789','金额':987654321.98}],voucherData:{'报账单位':'虚构样例学校','报销金额':'12345.67','科目':'办公费'}};
 const cases=[
  {id:'invoice-a4',which:'invoice',tab:'detail',layout:baseLayout},
  {id:'archived-small',which:'archived',tab:'detail',layout:{...baseLayout,paper:'small',scalePercent:92.5,fontFamily:'Noto Serif CJK SC'}},
  {id:'import-half',which:'imported',tab:'import',layout:{...baseLayout,scalePercent:50}},
  {id:'import-too-wide',which:'imported',tab:'import',layout:{...baseLayout,scalePercent:150},expectError:true},
  {id:'voucher-fixed',which:'voucher',tab:'voucher',layout:{fontFamily:'Noto Serif CJK SC',fontScale:1,offsetXmm:0,offsetYmm:0}}
 ];
 const results=[];
 for(const one of cases){
  await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'screen'});
  const screen=await call('window.mountPrintCase',{...inputs.fragments[one.which],scope:inputs.scope,tab:one.tab,layout:one.layout,data});
  if(one.expectError){assert(screen.error,'overflow must be visible');assert.equal(screen.pageCount,0);await call('window.beginPrint');await new Promise(resolve=>setTimeout(resolve,80));assert.equal(await window.webContents.executeJavaScript('window.__printRequest'),null);results.push({id:one.id,screen});continue;}
  assert.equal(screen.error,'');if(one.tab!=='voucher'){assert(screen.pageCount>0);if(one.tab==='detail'){assert.equal(screen.pages.reduce((sum,page)=>sum+page.rows,0),46);assert.equal(screen.pages.filter(page=>page.hasTotal).length,1);assert(screen.pages.at(-1).rows>=2);assert(screen.pages.every(page=>page.columns===4));assert(screen.pages.every(page=>page.headerText.includes('虚构样例学校')));assert(screen.pages.map(page=>page.text).join('').includes('987654321.98'));}}
  if(one.id==='archived-small')assert.equal(screen.sourceColumns,5);
  fs.writeFileSync(path.join(__dirname,one.id+'.png'),(await window.webContents.capturePage()).toPNG());
  await call('window.beginPrint');
  await new Promise(resolve=>setTimeout(resolve,120));
  if(!await window.webContents.executeJavaScript('Boolean(window.__printRequest)')) console.error(one.id,await window.webContents.executeJavaScript('JSON.stringify({complete:window.__printComplete,messages:[...document.querySelectorAll(".el-message")].map(node=>node.textContent),geometry:window.printGeometry()})'));
  await window.webContents.executeJavaScript('new Promise((resolve,reject)=>{let count=0;const timer=setInterval(()=>{if(window.__printRequest){clearInterval(timer);resolve(true)}else if(++count>100){clearInterval(timer);reject(new Error("print was not submitted"))}},20)})');
  const request=await window.webContents.executeJavaScript('window.__printRequest');assert.equal(request.scaleFactor,100);
  assert.deepEqual(request.pageSize,one.tab==='voucher'?{width:230000,height:132000}:{width:210000,height:297000});
  await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'print'});
  const printed=await call('window.printGeometry');assert.equal(printed.pageCount,screen.pageCount);
  for(let index=0;index<screen.pages.length;index++){for(const dimension of ['x','y','width','height'])assert(Math.abs(screen.pages[index][dimension]-printed.pages[index][dimension])<1.1,'preview and paper differ '+dimension);assert.equal(printed.pages[index].zoom,String(one.layout.scalePercent/100));}
  const pdf=await window.webContents.printToPDF({preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});fs.writeFileSync(path.join(__dirname,one.id+'.pdf'),pdf);
  const parsed=await PDFDocument.load(pdf);assert.equal(parsed.getPageCount(),one.tab==='voucher'?1:screen.pageCount,'PDF pages must match visible preview');
  await call('window.endPrint');results.push({id:one.id,request,screen,printed,pdfPages:parsed.getPageCount()});
 }
 const travel={};
 for(const revision of ['baseline','current']){await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'screen'});travel[revision]=await call('window.showTravel',{styles:inputs.travel[revision],scope:inputs.scope});}
 assert.notEqual(travel.baseline[0].font,travel.baseline[1].font,'baseline must reproduce final-page-only font');assert.equal(travel.current[0].font,travel.current[1].font);assert(travel.current.every(page=>page.nowrap==='nowrap'));assert.equal(travel.current[1].breakAfter,'auto');
 const travelPdf=await window.webContents.printToPDF({preferCSSPageSize:true,printBackground:true});fs.writeFileSync(path.join(__dirname,'travel-two-pages.pdf'),travelPdf);assert.equal((await PDFDocument.load(travelPdf)).getPageCount(),2);
 fs.writeFileSync(path.join(__dirname,'results.json'),JSON.stringify({results,travel},null,2));window.destroy();console.log('PASS: real Vue templates, printer profiles, decimal scale, A4/cut pages, no money clipping, travel batch font');app.quit();
}).catch(error=>{console.error(error);app.exit(1)});
`
writeFileSync(join(output, 'harness.cjs'), main)
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const args = process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []
const result = spawnSync(require('electron'), [...args, join(output, 'harness.cjs')], { cwd: appRoot, env, encoding: 'utf8', timeout: 90_000 })
writeFileSync(join(output, 'run.log'), result.stdout + result.stderr)
console.log(result.stdout)
if (result.status !== 0) { console.error(result.stderr); throw result.error || new Error('Isolated print check failed: ' + result.status) }
console.log('Output: ' + output)
