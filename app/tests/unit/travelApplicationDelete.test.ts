import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// 差旅登记的主本在 travel-web，本地只是投影，所以删除只能发到服务端去。
// 这里盯的是删除前那道本地门禁：
//   已经进了有效报账批次的登记不许删 —— 删了上游，批次里就留下一条没有来源的明细，
//   而报账表可能已经生成、已经报上去了。
// 顺序同样重要：必须先查本地、再发远端。反过来的话，远端删掉了本地才发现拦不住，
// 那条登记既捞不回来、又还挂在批次里。

const state = {
  activeBatch: null as string | null,
  deleteCalls: [] as number[],
  sourceQueries: [] as Array<{ type: string; id: number }>,
  order: [] as string[]
}

// 被测模块顺带把报账打包那一串拉了进来，它在模块加载期就要摸 app.getPath / setPath /
// getName 一堆 electron API。这里不逐个补：凡是没显式给的都返回一个无害的空函数，
// 免得每加一个调用就来改一次测试。
const electronApp = new Proxy(
  {
    isPackaged: false,
    getPath: () => '/travel-delete-test',
    getAppPath: () => '/travel-delete-test',
    getName: () => 'gongzi-test',
    getVersion: () => '0.0.0-test'
  } as Record<string, unknown>,
  {
    get: (target, prop: string) => (prop in target ? target[prop] : () => undefined)
  }
)
vi.mock('electron', () => ({ app: electronApp, ipcMain: { handle: () => undefined } }))

vi.mock('../../src/main/reimbursement/db/client', () => ({
  getDb: () => ({ __marker: 'db' })
}))

vi.mock('../../src/main/reimbursement/services/sourceReimbursementService', () => ({
  sourceAlreadyReimbursed: (_db: unknown, sourceType: string, sourceId: number) => {
    state.order.push('local-check')
    state.sourceQueries.push({ type: sourceType, id: sourceId })
    return state.activeBatch ? { batchNo: state.activeBatch } : null
  },
  saveSourceReimbursementItem: () => undefined,
  activeSourceBatchDetails: () => [],
  cancelSourceReimbursementBatch: () => 0
}))

vi.mock('../../src/main/services/travel-reimbursement/travelReimbursementService', () => ({
  listTravelApplications: async () => ({ applications: [], settingsBySchool: {} }),
  deleteTravelApplication: async (id: number) => {
    state.order.push('remote-delete')
    state.deleteCalls.push(id)
    return {
      id,
      application_no: 'CL2026090001',
      applicant_name: '张三',
      unit_name: '测试学校',
      total_amount: 120,
      deleted_at: '2026-09-19 10:00:00'
    }
  }
}))

// 服务端删掉之后，本机副本和本地修改一起清掉；顺序记进 order，确认是远端删成功之后才清。
vi.mock('../../src/main/reimbursement/services/travelLocalCopyService', () => ({
  forgetTravelApplication: () => { state.order.push('forget-local') },
  saveTravelServerSnapshot: () => undefined,
  applyTravelLocalEdits: (result: unknown) => result
}))

// 被测模块的依赖链很重，全量并发跑时首次加载可能超过单个用例的 5 秒超时；
// 放在 beforeAll 里单独给足时间，免得第一个用例超时后异步尾巴污染下一个用例的 state。
let mod: typeof import('../../src/main/reimbursement/services/travelBatchReimbursementService')
beforeAll(async () => {
  mod = await import('../../src/main/reimbursement/services/travelBatchReimbursementService')
}, 60_000)

function removeTravelApplication(id: number) {
  return mod.removeTravelApplication(id)
}

beforeEach(() => {
  state.activeBatch = null
  state.deleteCalls = []
  state.sourceQueries = []
  state.order = []
})

describe('删除差旅登记', () => {
  it('没进批次的，删除请求发到服务端并回报摘要', async () => {
    const result = await removeTravelApplication(7)
    expect(state.deleteCalls).toEqual([7])
    expect(result.application_no).toBe('CL2026090001')
    expect(result.deleted_at).toBeTruthy()
  })

  it('按 travel + 登记 id 查本地批次，不是拿别的来源类型去问', async () => {
    await removeTravelApplication(42)
    expect(state.sourceQueries).toEqual([{ type: 'travel', id: 42 }])
  })

  it('已进有效批次的，拦下来并指明出口是先撤销批次', async () => {
    state.activeBatch = '20260918001'
    await expect(removeTravelApplication(7)).rejects.toThrow(/20260918001/)
    await expect(removeTravelApplication(7)).rejects.toThrow(/撤销该批次/)
  })

  it('被拦下时一个删除请求都不许发出去', async () => {
    state.activeBatch = '20260918001'
    await expect(removeTravelApplication(7)).rejects.toThrow()
    expect(state.deleteCalls).toEqual([])
  })

  it('先查本地再发远端，顺序不能反；远端删成功后才清本机副本和本地修改', async () => {
    await removeTravelApplication(7)
    expect(state.order).toEqual(['local-check', 'remote-delete', 'forget-local'])
  })
})
