// Isolated Chromium acceptance test. No production main process or database is loaded.
import { build } from 'esbuild'
import { parse, compileScript, compileStyle } from '@vue/compiler-sfc'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import electron from 'electron'

const folder = mkdtempSync(join(tmpdir(), 'travel-template-test-'))
const view = resolve('src/renderer/src/reimbursement/modules/reimbursement/views')
await build({
  stdin: { contents: `
    import {createApp,nextTick} from 'vue';
    import ElementPlus from 'element-plus';
    import 'element-plus/dist/index.css';
    import Parent from ${JSON.stringify(join(view,'TravelReimbursementDocuments.vue'))};
    import {TRAVEL_TEMPLATE_TYPES,emptyTravelTemplates,parseTravelTemplates,collectTemplateFields,applyTravelTemplate,MM_PX} from ${JSON.stringify(join(view,'travelTemplateLayout.ts'))};
    let stored = new Map(), failSave=false, printed=0;
    window.api={settings:{get:async key=>({success:true,data:stored.get(key)}),set:async(key,value)=>{if(failSave)return {success:false,error:'fixture failure'};stored.set(key,value);return {success:true}}},print:{listPrinters:async()=>({success:true,data:[{name:'fixture',isDefault:true}]}),currentView:async()=>{printed++;return {success:true}}}};
    createApp(Parent,{rows:[],schoolSettings:{}}).use(ElementPlus).mount('#app');
    const check=(value,message)=>{if(!value)throw Error(message)};
    const tick=async()=>{await nextTick();await new Promise(r=>setTimeout(r,50))};
    window.run=async()=>{
      await tick(); const p=window.parentTest; await p.openTemplateEditor(); await new Promise(r=>setTimeout(r,450)); await tick();
      const e=window.editorTest;
      const report=[];
      for(const type of TRAVEL_TEMPLATE_TYPES){
        e.active.value=type; await tick(); e.renderPreview(); await tick();
        check(!e.error.value,e.error.value); check(e.fields.value.length>0,type+' fields absent');
        const root=document.querySelector('.template-paper').shadowRoot.querySelector('.travel-print-root');
        const group=collectTemplateFields(root)[0], original=group.values[0].getBoundingClientRect();
        const height=group.page.getBoundingClientRect().height;
        e.select(group.key); e.setField({x:3,y:10}); await tick();
        const moved=root.querySelector('[data-template-output]').getBoundingClientRect();
        check(Math.abs(moved.y-original.y-10*MM_PX)<2,type+' vertical offset');
        check(Math.abs(moved.x-original.x-3*MM_PX)<2,type+' horizontal offset');
        check(group.page.getBoundingClientRect().height===height,type+' pagination changed');
        e.zoom.value=125;await tick();
        const target=root.querySelector('[data-template-output]');
        target.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true,button:0,pointerId:7,clientX:100,clientY:100}));
        window.dispatchEvent(new PointerEvent('pointermove',{pointerId:7,clientX:100+5*MM_PX*1.25,clientY:100}));
        window.dispatchEvent(new PointerEvent('pointerup',{pointerId:7}));await tick();
        check(e.draft.value.forms[type].fields[group.key].x===8,type+' scaled drag');
        e.zoom.value=100;await tick();report.push(type+': drag, 10mm, fixed page passed');
        if(type==='school-expense'){
          const rows=root.querySelectorAll('.sf-trip');const second=rows[1].querySelector('.tv-v');const before=second.getBoundingClientRect();
          applyTravelTemplate(root,{fields:{},rowGapMm:2});const secondGroup=collectTemplateFields(root).find(g=>g.values.includes(second));
          const output=Array.from(root.querySelectorAll('[data-template-output]')).find(v=>v.dataset.templateOutput===secondGroup.key);
          check(Math.abs(output.getBoundingClientRect().y-before.y-2*MM_PX)<2,'detail row spacing');
          check(rows.length===4,'school detail count changed');
          applyTravelTemplate(root,{fields:{}});check(!root.querySelector('[data-template-output]'),'restore default left overlays');
        }
      }
      failSave=true;await e.save();check(e.dirty.value,'failed save discarded draft');check(stored.size===0,'failed save wrote settings');
      failSave=false;await e.save();check(!e.dirty.value,'save did not clear dirty');
      const saved=parseTravelTemplates(JSON.parse(stored.get('reimbursement.print.travel.layout')).fieldTemplates);
      check(TRAVEL_TEMPLATE_TYPES.every(t=>Object.keys(saved.forms[t].fields).length===1),'save lost one form');
      await e.close();await tick();await p.openTemplateEditor();await tick();
      check(JSON.stringify(e.draft.value)===JSON.stringify(saved),'reopen did not restore');
      const conflicting=structuredClone(saved); conflicting.forms.approval.rowGapMm=1;
      const key='reimbursement.print.travel.layout';stored.set(key,JSON.stringify({fieldTemplates:conflicting}));
      let rejected=false;try{await p.saveFieldTemplates(saved)}catch{rejected=true}check(rejected,'stale editor overwrite');
      stored.set(key,JSON.stringify({fieldTemplates:saved}));
      for(const type of TRAVEL_TEMPLATE_TYPES){await p.printOneForm(type, [p.sample()],saved,true)}
      check(printed===4,'sample print did not use four existing print paths');
      e.active.value='school-expense';await tick();e.renderPreview();await tick();
      report.push('failed save retained draft; four-form save/reopen; stale conflict; four mock print calls; row spacing/default restore passed');
      return report;
    };
  `, resolveDir:process.cwd(), loader:'ts'},
  outfile:join(folder,'renderer.js'),bundle:true,platform:'browser',format:'iife',
  define:{__VUE_OPTIONS_API__:'true',__VUE_PROD_DEVTOOLS__:'false',__VUE_PROD_HYDRATION_MISMATCH_DETAILS__:'false'},
  alias:{'@shared':resolve('src/shared')},
  plugins:[{name:'vue-test',setup(b){b.onLoad({filter:/\.vue$/},args=>{
    let source=readFileSync(args.path,'utf8');
    if(args.path.endsWith('TravelReimbursementDocuments.vue')) source=source.replace('</script>','window.parentTest={openTemplateEditor,saveFieldTemplates,printOneForm,sample:travelTemplateSample};\n</script>');
    if(args.path.endsWith('TravelTemplateEditor.vue')) source=source.replace('</script>','window.editorTest={active,draft,dirty,error,fields,zoom,select,setField,save,close,renderPreview};\n</script>');
    const {descriptor}=parse(source,{filename:args.path});
    const id=args.path.endsWith('TravelTemplateEditor.vue')?'test-editor':'test-parent';
    const script=compileScript(descriptor,{id,inlineTemplate:true,templateOptions:{compilerOptions:{scopeId:'data-v-'+id}}});
    const css=descriptor.styles.map(s=>compileStyle({source:s.content,filename:args.path,id:'data-v-'+id,scoped:s.scoped}).code).join('\n');
    return {contents:script.content.replace('export default','const TestComponent =')+`;TestComponent.__scopeId='data-v-${id}';export default TestComponent;const style=document.createElement('style');style.textContent=${JSON.stringify(css)};document.head.append(style);`,loader:'ts',resolveDir:view};
  })}}]
});
writeFileSync(join(folder,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"></head><body><div id="app"></div><script src="renderer.js"></script></body></html>');
// Resolve Electron's built-in module in its own runtime, not from the temporary directory.
writeFileSync(join(folder,'main.cjs'),`
const {app,BrowserWindow}=require('electron');const fs=require('fs');
app.setPath('userData',${JSON.stringify(join(folder,'profile'))});
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1500,height:1000,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:true}});win.webContents.on('console-message',(_e,_l,message)=>console.log(message));try{
await win.loadFile(${JSON.stringify(join(folder,'index.html'))});const result=await win.webContents.executeJavaScript('window.run()');console.log(JSON.stringify(result));await new Promise(r=>setTimeout(r,500));fs.writeFileSync(${JSON.stringify(join(folder,'preview.png'))},(await win.webContents.capturePage()).toPNG());app.exit(0);
}catch(e){console.error(e);app.exit(1)}});setTimeout(()=>app.exit(2),45000);
`);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const result=spawnSync(electron,[join(folder,'main.cjs')],{env,windowsHide:true,encoding:'utf8',timeout:60000});
console.log('Test artifacts:',folder);console.log(result.stdout);console.error(result.stderr);
if(result.error)throw result.error;process.exitCode=result.status??1;
