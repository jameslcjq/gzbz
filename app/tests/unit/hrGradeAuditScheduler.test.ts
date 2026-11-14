import {readFileSync} from 'node:fs'
import {expect,it} from 'vitest'
// 用户确认取消本地人事业务核对：原定时器的成功调用预期被此退出约束取代。
it('本地退出人事后不再定时读取人事，工资与双机同步入口保留',()=>{
 const source=readFileSync(new URL('../../src/renderer/src/App.vue',import.meta.url),'utf8')
 expect(source).not.toContain('collectChangedGradeSources')
 expect(source).not.toContain("hrGradeAuditCollaboration('collect')")
 expect(source).toContain('onAutoSyncResult')
 const settings=readFileSync(new URL('../../src/renderer/src/components/SettingsDialog.vue',import.meta.url),'utf8')
 expect(settings).not.toContain('<HrSalaryGradeAuditPage')
 expect(settings).not.toContain('<ConsistencyAuditPage')
 expect(settings).toContain('工资网页发布')
})
