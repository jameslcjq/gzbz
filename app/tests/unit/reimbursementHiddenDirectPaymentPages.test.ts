import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 直接支付录入、入账通知书两个查询页「暂时隐藏」这条业务决定的回归。
 *
 * 原来要看两处：主界面左侧菜单，以及独立报账版的外壳 + 路由（旧链接得重定向回发票登记）。
 * 独立报账版外壳（reimbursement/main.ts、App.vue、router/、views/Login.vue 等 36 个文件）
 * 已确认不参与构建并整体删除，页面文件 IntegratedDirectPaymentDataPage.vue 也随之删掉——
 * 那一侧现在是"东西不存在"，比"入口藏起来"更彻底，改为断言文件确实不在了。
 */

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

describe('报账业务暂时隐藏的查询页', () => {
  it('主界面不显示直接支付录入、入账通知书入口', () => {
    const workspace = source('src/renderer/src/components/ReimbursementWorkspace.vue')

    expect(workspace).not.toContain("key: 'directPayEntry'")
    expect(workspace).not.toContain("key: 'directPayNotice'")
    expect(workspace).not.toContain("key: 'integrationData'")
  })

  it('独立报账版外壳与隐藏页文件已整体移除，不会再冒出第二个入口', () => {
    for (const path of [
      'src/renderer/src/reimbursement/App.vue',
      'src/renderer/src/reimbursement/main.ts',
      'src/renderer/src/reimbursement/router/index.ts',
      'src/renderer/src/reimbursement/modules/integration/views/IntegratedDirectPaymentDataPage.vue'
    ]) {
      expect(existsSync(resolve(process.cwd(), path)), `${path} 不应再存在`).toBe(false)
    }
  })

  it('渲染层只有一个入口：index.html 挂 src/renderer/src/main.ts', () => {
    const html = source('index.html')
    expect(html).toContain('/src/renderer/src/main.ts')
    expect(html).not.toContain('reimbursement/main.ts')
  })
})
