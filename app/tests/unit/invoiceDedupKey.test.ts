import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 第 4 层软查重的 key：收款人 + 开票日期 + 金额。
 *
 * 这套东西在库里躺了很久却从没触发过——老 key 用的是票面三要素
 * （销方 + 开票日期 + 价税合计），而手工录入和工作簿导入的票这三项都没有值，
 * 生产库 142 张里 118 张从来没被查过重（dup_warning_id 全库 0 条）。
 *
 * 用例取自真实数据里的两组：
 *   id=2 / id=3    同一天、同一批次、幸福路小殷便利店、2400、都是办公费
 *   id=8 / id=14   同一天、同一批次、快购达、900、都是办公费
 *   id=80          快购达、900，但科目是物业管理费（另一天的另一笔业务）
 */

const state = vi.hoisted(() => ({ db: undefined as DatabaseSync | undefined }))
vi.mock('../../src/main/reimbursement/db/client', () => ({ getDb: () => state.db }))

import { findSoftDuplicate, listSoftDuplicates } from '../../src/main/reimbursement/services/invoiceDedup'

type Row = {
  payee: string
  date: string | null
  amount: number
  subject?: string
  status?: string
  batch?: string | null
}

function seed(rows: Row[]): void {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE invoice (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no TEXT, invoice_code TEXT, qr_raw TEXT, file_hash TEXT, file_path TEXT,
    seller_name TEXT, payee_name TEXT, invoice_date TEXT,
    total_amount REAL, pay_amount REAL,
    reimbursement_subject TEXT, status TEXT, batch_no TEXT, reimbursement_date TEXT
  )`)
  const insert = db.prepare(
    `INSERT INTO invoice (payee_name, invoice_date, pay_amount, reimbursement_subject, status, batch_no)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  for (const row of rows) {
    insert.run(row.payee, row.date, row.amount, row.subject ?? '办公费', row.status ?? '待报销', row.batch ?? null)
  }
  state.db = db
}

beforeEach(() => {
  state.db = undefined
})

describe('软查重 key = 收款人 + 开票日期 + 金额', () => {
  it('三项一致就命中——同一张票录两遍的典型样子', () => {
    seed([{ payee: '沭阳县幸福路小殷便利店', date: '2026-09-08', amount: 2400 }])
    const hit = findSoftDuplicate({
      payeeName: '沭阳县幸福路小殷便利店',
      invoiceDate: '2026-09-08',
      payAmount: 2400
    })
    expect(hit?.id).toBe(1)
  })

  it('**记账科目不参与判断**——同一张票两次选了不同科目，照样要提醒', () => {
    // 这是最该抓的情形：把科目放进 key 会让它变成漏报。
    seed([{ payee: '快购达集团有限公司', date: '2026-09-08', amount: 900, subject: '办公费' }])
    const hit = findSoftDuplicate({
      payeeName: '快购达集团有限公司',
      invoiceDate: '2026-09-08',
      payAmount: 900
    })
    expect(hit, '科目不同不该影响命中').toBeTruthy()
  })

  it('同收款人同金额但**开票日期不同** → 不提醒（日期是鉴别力来源）', () => {
    // 快购达 900 在真实库里有 3 张，其中一张是另一天的物业管理费。
    // 没有日期时 key 退化成 收款人+金额，这三张会互相报警；有日期就分得开。
    seed([{ payee: '快购达集团有限公司', date: '2026-09-08', amount: 900 }])
    const hit = findSoftDuplicate({
      payeeName: '快购达集团有限公司',
      invoiceDate: '2026-09-10',
      payAmount: 900
    })
    expect(hit).toBeNull()
  })

  it('每月同额的固定支出不会互相报警——误报不随库增长', () => {
    // 物业费 3000 元连报 12 个月，每张开票日期不同。
    seed(Array.from({ length: 12 }, (_, index) => ({
      payee: '某物业公司',
      date: `2026-${String(index + 1).padStart(2, '0')}-05`,
      amount: 3000
    })))
    const hit = findSoftDuplicate({
      payeeName: '某物业公司',
      invoiceDate: '2027-01-05',
      payAmount: 3000
    })
    expect(hit, '第 13 个月的物业费不该撞上前面 12 张').toBeNull()
  })

  it('三项缺一不查——日期为空时不给出任何结论', () => {
    seed([{ payee: '某供应商', date: null, amount: 500 }])
    expect(findSoftDuplicate({ payeeName: '某供应商', invoiceDate: null, payAmount: 500 })).toBeNull()
    expect(findSoftDuplicate({ payeeName: '某供应商', invoiceDate: '', payAmount: 500 })).toBeNull()
    expect(findSoftDuplicate({ payeeName: '', invoiceDate: '2026-09-08', payAmount: 500 })).toBeNull()
    expect(findSoftDuplicate({ payeeName: '某供应商', invoiceDate: '2026-09-08', payAmount: null })).toBeNull()
  })

  it('金额按分比较，吸收浮点误差', () => {
    seed([{ payee: '某供应商', date: '2026-09-08', amount: 232.65 }])
    expect(findSoftDuplicate({
      payeeName: '某供应商', invoiceDate: '2026-09-08', payAmount: 0.1 + 0.2 + 232.35
    }), '浮点累加出来的同一个金额要能命中').toBeTruthy()
    expect(findSoftDuplicate({
      payeeName: '某供应商', invoiceDate: '2026-09-08', payAmount: 232.66
    }), '差一分是两笔不同的钱').toBeNull()
  })

  it('已报销的票是比对基准，不能排除在外', () => {
    // 新录一张票撞上一张**已经付过钱**的票，是这套机制存在的首要理由。
    seed([{ payee: '某供应商', date: '2026-07-01', amount: 1500, status: '已报销', batch: '20260701001' }])
    const hit = findSoftDuplicate({ payeeName: '某供应商', invoiceDate: '2026-07-01', payAmount: 1500 })
    expect(hit?.status, '撞上的是已报销的票，界面要能说清楚').toBe('已报销')
    expect(hit?.batch_no).toBe('20260701001')
  })

  it('不设时间窗——抽屉里翻出两年前的票再录一次也要抓到', () => {
    seed([{ payee: '某供应商', date: '2024-03-15', amount: 800, status: '已报销' }])
    expect(findSoftDuplicate({ payeeName: '某供应商', invoiceDate: '2024-03-15', payAmount: 800 })).toBeTruthy()
  })

  it('excludeId 排除自己——编辑现有记录时不能拿自己当重复', () => {
    seed([{ payee: '某供应商', date: '2026-09-08', amount: 700 }])
    expect(findSoftDuplicate({
      payeeName: '某供应商', invoiceDate: '2026-09-08', payAmount: 700, excludeId: 1
    })).toBeNull()
  })

  it('一张新票撞上历史里多张时，listSoftDuplicates 要能查全', () => {
    // dup_warning_id 只存得下一个 id；展开详情时按 key 实时查全。
    seed([
      { payee: '快购达集团有限公司', date: '2026-09-08', amount: 900 },
      { payee: '快购达集团有限公司', date: '2026-09-08', amount: 900 },
      { payee: '快购达集团有限公司', date: '2026-09-10', amount: 900 }
    ])
    const all = listSoftDuplicates({
      payeeName: '快购达集团有限公司', invoiceDate: '2026-09-08', payAmount: 900
    })
    expect(all.map((row) => row.id), '只取同一天的那两张').toEqual([1, 2])
    expect(findSoftDuplicate({
      payeeName: '快购达集团有限公司', invoiceDate: '2026-09-08', payAmount: 900
    })?.id, '单值标记取最早一条').toBe(1)
  })
})

describe('listSoftDuplicates 供界面展开与录入实时提示', () => {
  it('带出对方的状态与批次——撞上已报销和撞上待报销不是一回事', () => {
    seed([
      { payee: '某供应商', date: '2026-07-01', amount: 1500, status: '已报销', batch: '20260701001' },
      { payee: '某供应商', date: '2026-07-01', amount: 1500, status: '待报销' }
    ])
    const all = listSoftDuplicates({ payeeName: '某供应商', invoiceDate: '2026-07-01', payAmount: 1500 })
    expect(all).toHaveLength(2)
    expect(all.map((row) => row.status)).toEqual(['已报销', '待报销'])
    expect(all[0].batch_no).toBe('20260701001')
    expect(all.some((row) => row.status === '已报销'), '界面据此标红').toBe(true)
  })

  it('三要素缺一返回空数组，不查也不猜', () => {
    seed([{ payee: '某供应商', date: '2026-07-01', amount: 1500 }])
    expect(listSoftDuplicates({ payeeName: '某供应商', invoiceDate: '', payAmount: 1500 })).toEqual([])
    expect(listSoftDuplicates({ payeeName: '', invoiceDate: '2026-07-01', payAmount: 1500 })).toEqual([])
    expect(listSoftDuplicates({ payeeName: '某供应商', invoiceDate: '2026-07-01', payAmount: null })).toEqual([])
  })

  it('录入当场查重要排除还没保存的自己：库里没有就没有提示', () => {
    seed([{ payee: '某供应商', date: '2026-07-01', amount: 1500 }])
    // 正在录的这一行还没入库，查的是历史库，命中的只能是别人
    const hits = listSoftDuplicates({ payeeName: '某供应商', invoiceDate: '2026-07-01', payAmount: 1500 })
    expect(hits.map((row) => row.id)).toEqual([1])
  })
})
