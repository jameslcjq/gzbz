import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('刷新与异步表单防旧数据覆盖', () => {
  it('工作表刷新后按 id 重新绑定当前行对象', () => {
    const body = source('src/renderer/src/components/WorksheetView.vue')
    expect(body).toContain('const currentById = new Map')
    expect(body).toContain('selectedRecord.value = currentById.get(recordKey(selectedRecord.value)) ?? null')
  })

  it('银行账号响应返回前核对编辑对象和收款人', () => {
    const body = source('src/renderer/src/reimbursement/modules/reimbursement/views/InvoiceList.vue')
    expect(body).toContain('editingId.value !== expectedEditingId')
    expect(body).toContain('normalizePayeeName(form.payee_name) !== normalizedName || form.payee_account')
  })

  it('发票保存开始即冻结目标记录 id', () => {
    const body = source('src/renderer/src/reimbursement/modules/reimbursement/views/InvoiceList.vue')
    expect(body).toContain('const saveEditingId = editingId.value')
    expect(body).toContain("window.api.crud.update('invoice', saveEditingId, data)")
    expect(body).toContain('const targetId = saveEditingId || insertedId')
  })
})
