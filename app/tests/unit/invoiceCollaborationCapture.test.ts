import {describe,it,expect} from 'vitest'
import {resolveCollaborationCapture} from '../../src/main/reimbursement/services/invoiceCollaborationCapture'
describe('网页财务结果接收',()=>{
 const original={id:'fixture',version:2,total_amount:100,remark:'原件'}
 const packet={...original,workflow:{protocol:1,captureVersion:2,stage:'finance_processing',finance:{total_amount:90,remark:'财务核对'}}}
 it('使用财务结果且不改原件',()=>{const result=resolveCollaborationCapture(packet);expect(result.total_amount).toBe(90);expect(packet.total_amount).toBe(100);expect(result.workflow).toEqual(packet.workflow)})
 it('兼容旧服务器及仅追加附件尚无财务字段',()=>{expect(resolveCollaborationCapture(original)).toBe(original);expect(resolveCollaborationCapture({...packet,workflow:{...packet.workflow,finance:null}}).total_amount).toBe(100)})
 it('拒绝版本错配、未知阶段、未知字段及非法金额',()=>{
  for(const workflow of [{...packet.workflow,captureVersion:1},{...packet.workflow,stage:'unknown'},{...packet.workflow,finance:{status:'已报账'}},{...packet.workflow,finance:{total_amount:1.234}},{...packet.workflow,stage:'finalized',finance:null}])expect(()=>resolveCollaborationCapture({...packet,workflow})).toThrow()
 })
 it('明确清空字段不能退回原值',()=>expect(resolveCollaborationCapture({...packet,workflow:{...packet.workflow,finance:{remark:null}}}).remark).toBeNull())
})
