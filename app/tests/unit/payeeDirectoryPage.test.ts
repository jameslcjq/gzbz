import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileScript,parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import * as Vue from 'vue'
import {afterEach,it,expect,vi} from 'vitest'
import { payeeFixture } from '../fixtures/payeeDirectory'
afterEach(()=>vi.unstubAllGlobals())
it('R-PAYEE-LIFE-11 本地真实页面操作携带理由、冲突版本和候选，不调用物理删除',async()=>{
 const update=vi.fn().mockResolvedValue({success:true}),search=vi.fn().mockResolvedValue({success:true,data:[]}),remove=vi.fn()
 vi.stubGlobal('window',{api:{crud:{search,update,delete:remove}}})
 const filename=resolve('src/renderer/src/reimbursement/modules/reimbursement/views/BankAccountList.vue')
 const {descriptor}=parse(readFileSync(filename,'utf8'),{filename})
 const script=compileScript(descriptor,{id:'payee-page'})
 const code=ts.transpileModule(script.content,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 const messages={success:vi.fn(),error:vi.fn(),warning:vi.fn()},module={exports:{} as {default:any}}
 const mounted:Array<()=>unknown>=[]
 new Function('require','module','exports',code)((id:string)=>{
  if(id==='vue')return {...Vue,onMounted:(fn:()=>unknown)=>mounted.push(fn)}
  if(id==='element-plus')return {ElMessage:messages,ElMessageBox:{prompt:async()=>({value:'虚构操作理由'})}}
  if(id==='@/components/ImportDialog.vue')return {default:{}}
  throw Error(id)
 },module,module.exports)
 const page=module.exports.default.setup({}, {expose:()=>{}})
 for(const callback of mounted)await callback()
 expect(search).toHaveBeenCalledWith('bankAccount',{manage:true})
 await page.changeState({id:1,...payeeFixture},'delete')
 expect(update).toHaveBeenLastCalledWith('bankAccount',1,{operation:'delete',reason:'虚构操作理由'})
 expect(remove).not.toHaveBeenCalled()
 page.showEdit({id:1,...payeeFixture,directory_conflict:1,directory_state:'disabled',directory_receipt:{conflictId:'fixture-conflict',current:{version:3,state:'disabled'},alternatives:[{source_uid:'other',version:2}]}})
 page.reason.value='核对双方资料';await page.handleSave()
 expect(update).toHaveBeenLastCalledWith('bankAccount',1,expect.objectContaining({operation:'resolve',conflictId:'fixture-conflict',baseVersion:3,alternatives:[{source_uid:'other',version:2}],reason:'核对双方资料'}))
 expect(messages.error).not.toHaveBeenCalled()
})
