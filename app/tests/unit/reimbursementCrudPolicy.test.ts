import { describe, expect, it } from 'vitest'
import {
  assertCrudAllowed,
  normalizeRepoName
} from '../../src/main/reimbursement/security/crudPolicy'

describe('reimbursement CRUD resource policy', () => {
  it('允许报账核心手工维护资源读写', () => {
    expect(assertCrudAllowed('invoice', 'insert').operations).toContain('insert')
    expect(assertCrudAllowed('bankAccount', 'update').operations).toContain('update')
    expect(assertCrudAllowed('accountSubject', 'delete').operations).toContain('delete')
  })

  it('禁止通过通用 CRUD 写入一体化同步表和余额表', () => {
    expect(() => assertCrudAllowed('integratedDirectPaymentEntry', 'update')).toThrow('同步服务维护')
    expect(() => assertCrudAllowed('integratedDirectPaymentNotice', 'delete')).toThrow('同步服务维护')
    expect(() => assertCrudAllowed('balance', 'insert')).toThrow('业务服务计算')
  })

  it('拒绝未登记 repo，并归一仓库名空白', () => {
    expect(normalizeRepoName(' invoice ')).toBe('invoice')
    expect(() => assertCrudAllowed('payrollSalary', 'findAll')).toThrow('Repo not allowed')
  })
})
