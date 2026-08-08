import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

describe('报账业务暂时隐藏的查询页', () => {
  it('主界面和独立报账界面都不显示直接支付录入、入账通知书入口', () => {
    const workspace = source('src/renderer/src/components/ReimbursementWorkspace.vue')
    const reimbursementApp = source('src/renderer/src/reimbursement/App.vue')

    expect(workspace).not.toContain("key: 'directPayEntry'")
    expect(workspace).not.toContain("key: 'directPayNotice'")
    expect(reimbursementApp).not.toContain("key: 'integrationData'")
  })

  it('旧链接不再打开隐藏页', () => {
    const router = source('src/renderer/src/reimbursement/router/index.ts')
    expect(router).toContain("{ path: 'integration-data/entry', redirect: '/reimbursement/invoice' }")
    expect(router).toContain("{ path: 'integration-data/notice', redirect: '/reimbursement/invoice' }")
  })
})
