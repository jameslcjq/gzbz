import {readFileSync} from 'node:fs'
import ts from 'typescript'
import {ref,computed} from 'vue'
import {expect,it,vi} from 'vitest'

it('实际页面核对与确认调用正确接口，失败不清掉预览，不自动发送',async()=>{
  const source=readFileSync('src/renderer/src/reimbursement/modules/reimbursement/views/InvoiceList.vue','utf8')
  const script=source.slice(source.indexOf('const collaborationVisible ='),source.indexOf('async function syncMobileInvoices('))
  const compiled=ts.transpileModule(script,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  const collaboration=vi.fn(),error=vi.fn(),success=vi.fn()
  const page=new Function('ref','computed','window','ElMessage',compiled+';return {openCollaborationRequests,previewCollaborationRequest,confirmCollaborationRetry,collaborationPreview,collaborationComparison,collaborationVisible,collaborationBusy}')(ref,computed,{api:{mobileSync:{collaboration}}},{error,success})
  collaboration.mockResolvedValueOnce({success:true,data:[{id:'request'}]})
  await page.openCollaborationRequests();expect(collaboration).toHaveBeenLastCalledWith({action:'list'});expect(page.collaborationVisible.value).toBe(true)
  const preview={id:'request',fingerprint:'fixture-fingerprint',operation:'finance-save',values:{remark:'本地修改'},cloud:{version:3,finance:{remark:'云端当前'},registration:{}}}
  collaboration.mockResolvedValueOnce({success:true,data:preview});await page.previewCollaborationRequest('request')
  expect(page.collaborationComparison.value).toEqual([{label:'备注',current:'云端当前',incoming:'本地修改'}])
  collaboration.mockResolvedValueOnce({success:false,error:'云端已变化'})
  await page.confirmCollaborationRetry();expect(error).toHaveBeenCalledWith('云端已变化');expect(page.collaborationPreview.value.id).toBe('request');expect(page.collaborationBusy.value).toBe(false)
  collaboration.mockResolvedValueOnce({success:true,data:{requestId:'new'}}).mockResolvedValueOnce({success:true,data:[{id:'new'}]})
  await page.confirmCollaborationRetry()
  expect(collaboration.mock.calls.at(-2)![0]).toEqual({action:'rebase',id:'request',fingerprint:'fixture-fingerprint'})
  expect(page.collaborationPreview.value).toBe(null);expect(success).toHaveBeenCalledOnce()
  expect(collaboration.mock.calls.every(([input])=>['list','preview','rebase'].includes(input.action))).toBe(true)
  expect(source).toContain('@click="confirmCollaborationRetry"')
})
