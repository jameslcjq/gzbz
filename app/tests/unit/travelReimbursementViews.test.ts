import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bankSaveError,
  saveBankAccountRows,
  type BankAccountCrud,
  type BankAccountRow,
  type CrudResult
} from '../../src/renderer/src/reimbursement/modules/reimbursement/views/travelBankAccountSave'

const VIEW_DIR = 'src/renderer/src/reimbursement/modules/reimbursement/views'

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

// 行注释里会照抄这些标识符来解释为什么，扫描前先去掉，免得注释把断言喂饱了。
function codeLines(text: string): string[] {
  return text.split('\n').filter((line) => !line.trim().startsWith('//'))
}

describe('差旅单据打印的学校设置来源', () => {
  // 组件不拉数据，学校设置只能来自父页面。曾经有两个来源（自己拉的 / 父页面传的），
  // 两张学校表漏走了判断，于是从工具栏打印时「报销内容（按照会计科目分类）」是空白。
  // 「查看全部单据」抽屉删掉后，组件自带的那套列表也没了，来源只剩一个。
  const doc = codeLines(source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`))

  it('两张学校表用与 settingsFor 相同的来源', () => {
    expect(doc.join('\n')).toContain('renderSchoolForms(type, buildSchoolFormSource(list), schoolSettingsSource())')
  })

  it('组件不再自己拉列表，学校设置只有父页面这一个来源', () => {
    const text = doc.join('\n')
    expect(text).toContain('return props.schoolSettings || {}')
    expect(text).not.toContain('settingsBySchool')
    expect(text).not.toContain('listTravelApplications')
  })

  it('父页面把自己那份学校设置传给了打印组件', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).toContain(':school-settings="settingsBySchool"')
  })
})

describe('差旅系统不记录报账状态（登记+打印模式）', () => {
  // travel-web 的 setStatus / markIntegrationReimbursed 在 b76e9d6 就整体关掉了，
  // 桌面端却一度把 POST /reimbursed 恢复了：每次确认报账都 100% 回写失败，界面还提示
  // "将在刷新时继续自动回写"，而刷新时那条重试对每条本地已入批次的记录都再发一次，
  // 永远不会成功。报账事实只在本机批次里，不回写，也就没有"回写失败"这种半成品状态。
  const service = source('src/main/services/travel-reimbursement/travelReimbursementService.ts')
  const batch = source('src/main/reimbursement/services/travelBatchReimbursementService.ts')
  const api = source('src/main/ipc/travelReimbursementApi.ts')

  it('集成服务不往差旅系统回写报账状态', () => {
    expect(service).not.toContain('/reimbursed')
    expect(service).not.toContain('markTravelReimbursed')
  })

  it('确认报账不产生"回写失败"这种半成品状态', () => {
    expect(batch).not.toContain('syncWarnings')
    expect(batch).not.toContain('markTravelReimbursed')
  })

  it('没有 mark-reimbursed 频道，prepare/confirm 各走各的口', () => {
    expect(api).not.toContain('travel-reimb:mark-reimbursed')
    expect(api).toContain('travel-reimb:prepare-reimbursement')
    expect(api).toContain('travel-reimb:confirm-reimbursement')

    // 频道策略表要跟着一起清，别留一条指向不存在动作的审计记录。
    const policies = source('src/main/ipc/ipcChannelPolicies.ts')
    expect(policies).not.toContain('travel-reimb:mark-reimbursed')
    expect(policies).toContain('"travel-reimb:prepare-reimbursement"')
    expect(policies).toContain('"travel-reimb:confirm-reimbursement"')
  })

  it('渲染层直接调专用频道，不再借 markTravelReimbursed 复用', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).not.toContain('markTravelReimbursed')
    expect(list).toContain('window.salaryApi.prepareTravelReimbursement(')
    expect(list).toContain('window.salaryApi.confirmTravelReimbursement(')
  })
})

describe('补录收款银行信息', () => {
  function makeCrud(overrides: Partial<BankAccountCrud> = {}) {
    const calls: Array<{ op: 'insert' | 'update'; id?: number; data: Record<string, unknown> }> = []
    let nextId = 100
    const crud: BankAccountCrud = {
      async insert(_repo, data): Promise<CrudResult> {
        calls.push({ op: 'insert', data })
        return { success: true, data: nextId++ }
      },
      async update(_repo, id, data): Promise<CrudResult> {
        calls.push({ op: 'update', id, data })
        return { success: true }
      },
      ...overrides
    }
    return { crud, calls }
  }

  const rows = (): BankAccountRow[] => [
    { payeeName: '张三', payeeBank: '农行沭阳支行', payeeAccount: ' 6228001 ' },
    { payeeName: '李四', payeeBank: '农行沭阳支行', payeeAccount: '6228002' },
    { payeeName: '王五', payeeBank: '农行沭阳支行', payeeAccount: '6228003', bankAccountId: 7 }
  ]

  it('没有记录的新增、已有记录的更新，账号两头的空格去掉', async () => {
    const { crud, calls } = makeCrud()
    const list = rows()
    await saveBankAccountRows(list, crud)
    expect(calls.map((one) => one.op)).toEqual(['insert', 'insert', 'update'])
    expect(calls[0].data.payee_account).toBe('6228001')
    expect(calls[2].id).toBe(7)
    expect(list[0].bankAccountId).toBe(100)
    expect(list[1].bankAccountId).toBe(101)
  })

  // 这是修过的那个 bug：中途失败时前面几条已经落库，如果 id 不回填，
  // 用户改完再点一次会把它们当新增再插一遍，唯一索引必然拦下，
  // 错误还指向一个明明已经存好的人 —— 人就被锁在对话框里出不去。
  it('中途失败后重试不会把已经存好的人再插一遍，能顺利走完', async () => {
    const list = rows()
    let failLiSi = true
    const { crud, calls } = makeCrud({
      async insert(_repo, data) {
        if (failLiSi && data.payee_name === '李四') {
          return { success: false, error: '数据库忙' }
        }
        calls.push({ op: 'insert', data })
        return { success: true, data: data.payee_name === '张三' ? 100 : 101 }
      }
    })

    await expect(saveBankAccountRows(list, crud)).rejects.toThrow('李四：数据库忙')
    expect(list[0].bankAccountId).toBe(100)

    failLiSi = false
    await expect(saveBankAccountRows(list, crud)).resolves.toBeUndefined()
    // 张三第一次是 insert，重试时已有 id，走的是 update。
    expect(calls.filter((one) => one.op === 'insert' && one.data.payee_name === '张三')).toHaveLength(1)
    expect(calls.filter((one) => one.op === 'update' && one.data.payee_name === '张三')).toHaveLength(1)
    expect(list[1].bankAccountId).toBe(101)
  })

  it('账号被别人占用时给出看得懂的话，而不是 SQLite 的英文', () => {
    const row: BankAccountRow = { payeeName: '张三', payeeBank: '农行', payeeAccount: '6228001' }
    const message = bankSaveError(row, 'UNIQUE constraint failed: bank_account.payee_account').message
    expect(message).toContain('6228001')
    expect(message).toContain('已被「银行账号」表里的另一条记录占用')
    expect(bankSaveError(row, '数据库忙').message).toBe('张三：数据库忙')
  })
})

describe('发票报账与差旅报账共用同一份出表实现', () => {
  // 这两条路的明细来源不同，但从明细行往后（凭证汇总、导入表、批次号、指纹）是同一件事。
  // 原先是两份逐字副本，并且已经在漂移：差旅那份的导入表没有表头底色和边框、
  // 批次号 union 的表比发票那份多一张、凭证兜底科目一个「未分类」一个「差旅费」。
  // 副本漂移意味着同一个业务动作在两条路上产出不同的东西。
  const invoiceSide = source('src/main/reimbursement/ipc/reimbursement.ts')
  const travelSide = source('src/main/reimbursement/services/travelBatchReimbursementService.ts')
  const shared = source('src/main/reimbursement/services/reimbursementPackage.ts')

  it('两条路都调共用的 buildReimbursementPackage，不再各拼各的', () => {
    expect(invoiceSide).toContain('buildReimbursementPackage({')
    expect(travelSide).toContain('buildReimbursementPackage({')
  })

  it('导入表表头、批次号、指纹、导入表写盘各只剩一份', () => {
    for (const side of [invoiceSide, travelSide]) {
      expect(side).not.toContain("'*单位代码',")
      expect(side).not.toContain('function nextBatchNo')
      expect(side).not.toContain('function reportFingerprint')
      expect(side).not.toContain('new ExcelJS.Workbook()')
    }
    expect(shared).toContain("'*单位代码',")
    expect(shared).toContain('export function nextBatchNo')
    expect(shared).toContain('export function reportFingerprint')
  })

  it('批次号要同时看三张表，漏一张就会发出重号批次', () => {
    expect(shared).toContain('SELECT batch_no FROM invoice')
    expect(shared).toContain('SELECT batch_no FROM reimbursement_batch')
    expect(shared).toContain('SELECT batch_no FROM reimbursement_source_item')
  })
})

describe('差旅记账科目白名单只有一份', () => {
  // 同一个城市、同一个财政局、同一套导入格式，这是口径不是配置项。
  // 原先主进程两处、渲染层一处各写了一遍，改口径漏一处就变成"界面选得出、后端存不进"。
  // travel-web 那份是另一个部署单元，只能各留各的。
  it('主进程和渲染层都从 shared 取，不各自写死', () => {
    for (const path of [
      'src/main/reimbursement/services/travelBatchReimbursementService.ts',
      'src/main/reimbursement/services/sourceReimbursementService.ts',
      `${VIEW_DIR}/TravelReimbursementList.vue`
    ]) {
      const text = source(path)
      expect(text, `${path} 不应再自己写死科目名单`).not.toMatch(/\[\s*'差旅费'\s*,\s*'培训费'\s*\]/)
      expect(text).toContain('travelReimbursement')
    }
    expect(source('src/shared/travelReimbursement.ts'))
      .toContain("export const TRAVEL_REIMBURSEMENT_SUBJECTS = ['差旅费', '培训费'] as const")
  })
})

describe('人民币大写只有一份实现', () => {
  // 两份大写算法迟早会分岔，而分岔的后果是同一笔钱在两张纸上写出不同的大写金额。
  it('学校样表和桌面端单据都用 travelFormPrimitives 那一份', () => {
    for (const path of [
      'src/shared/travelSchoolForms.ts',
      `${VIEW_DIR}/TravelReimbursementDocuments.vue`
    ]) {
      const text = source(path)
      expect(text, `${path} 不应再自己实现大写金额`).not.toContain('function rmbUpper')
      expect(text).toContain('travelFormPrimitives')
    }
  })

  it('费用金额也只有一份实现：两张纸配套打印，口径必须一致', () => {
    // 曾经是两份 amt：学校样表补两位小数、登记单/报销单整数不带小数位。
    // 2026-09 业务口径统一（两张纸是同一笔报销、钉在一起交上去，印成 320 和 320.00
    // 就是明显的不一致），合并进 travelFormPrimitives.printedAmount，两边 import。
    const primitives = source('src/shared/travelFormPrimitives.ts')
    expect(primitives).toContain('export function printedAmount(value: unknown): string')
    expect(primitives).toContain('Number.isInteger(n) ? String(n)')
    for (const path of [
      'src/shared/travelSchoolForms.ts',
      `${VIEW_DIR}/TravelReimbursementDocuments.vue`
    ]) {
      const text = source(path)
      expect(text, `${path} 应引用公共的 printedAmount`).toContain('printedAmount as amt')
      expect(text, `${path} 不应再自己实现金额格式`).not.toContain('const amt = (value: unknown)')
    }
    // 金额格（学校表 digitCells）和合计大写不受影响，仍按「分」逐位拆。
    expect(source('src/shared/travelSchoolForms.ts')).toContain('function digitCells')
  })
})

describe('单据打印范围只认勾选', () => {
  // 四张单据是套打在印刷好的纸上的，误打整批直接废掉几十张空白单据。
  // 抽屉里那条拦截是后来专门加的，工具栏那条路没跟着改 —— 同一个按钮两种行为。
  it('没勾选就不打印，且规则在组件里，不靠嗅探 DOM 里有几个勾', () => {
    const docs = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)
    expect(docs).toContain('const list = props.rows || []')
    expect(docs).toContain('请先勾选需要打印的差旅登记')

    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).not.toContain('guardDocumentPrint')
    expect(list).not.toContain('is-checked')
    expect(list).toContain('const rowsForPrint = computed(() => selectedRows.value)')
  })

  it('「查看全部单据」抽屉已删除：主界面的筛选已经覆盖它', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).not.toContain('查看全部单据')
    expect(list).not.toContain('el-drawer')
    // 主界面仍然能按未报账/已报账/全部筛选 —— 这是抽屉可以删掉的前提。
    expect(list).toContain('value="unreimbursed"')
    expect(list).toContain('value="reimbursed"')
    expect(list).toContain('value="all"')
  })
})

describe('出差登记单的套打口径', () => {
  // 单据是印刷好的：整页 visibility:hidden，只放行 .tv-v 包起来的值。
  // 所以「打什么」= 哪些内容被 v() 包着，「不打什么」= 留在 v() 外面（仍然占位，保证对格）。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('登记单与报销单的地点只打末一级', () => {
    // 录入值是空格分级的「江苏省 宿迁市 沭阳县 扎下镇」，格子很窄，只打「扎下镇」。
    expect(doc).toContain('vFit(lastPlaceSegment(line.start_place), SP_FIT.bxPlace')
    expect(doc).toContain('vFit(lastPlaceSegment(line.end_place), SP_FIT.bxPlace')
    // 报销单抬头的到达地点改成了拼接多条行程的目的地，每个仍走末级截取。
    expect(doc).toContain('lastPlaceSegment(line.end_place)')
    // 不能再有裸取地点的写法。
    expect(doc).not.toMatch(/esc\((?:line|l)\.(?:start|end)_place\)/)
  })

  it('审批意见栏的日期不打，留空手填', () => {
    expect(doc).toContain('<span class="sp-approve-date"></span>')
    expect(doc).not.toContain('sp-approve-date">${v(')
  })

  it('最下方申请日期只打数字，年月日三个字留在 v() 外面', () => {
    // 年月日三个字留在 v()/vAt() 外面：不打印，但仍然占位，数字才落得准。
    // 位移参数是对纸调出来的，这里只关心「三个字没被包进值里」。
    // 2.6.30 起「年月日」三个字包在 .sp-date-gap 里控制间距，但仍在 vAt() 外面。
    expect(doc).toMatch(
      /申请日期：\$\{vAt\(applyParts[^}]*\}<span class="sp-date-gap">\s*年\s*<\/span>\$\{vAt\(applyParts[^}]*\}<span class="sp-date-gap">\s*月\s*<\/span>\$\{vAt\(applyParts[^}]*\}<span class="sp-date-gap">\s*日\s*<\/span>/
    )
    // 拼好的「2026年9月16日」整串打进去会和纸上印好的年月日重叠。
    expect(doc).not.toContain('function dateCn')
  })
})

describe('桌面端单据的打印字体', () => {
  it('登记单与报销单也用微软雅黑，字号不动', () => {
    const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)
    expect(doc).toContain('font-family: "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif;')
    expect(doc).not.toContain('"SimSun"')
    // 套打格子是印死的，字号一改就可能顶出格 —— 这几个尺寸不许跟着字体一起动。
    // 2.6.30 版面改为纸面尺寸、零缩放后，这里写的就是落到纸上的 pt（原来的 22 / 24
    // 是缩放前的版面值，乘完 0.8333 之后纸上其实是这两个数）。
    expect(doc).toContain('font-size: 20.81pt')
    expect(doc).toContain('font-size: 24.24pt')
  })
})

describe('已报账的差旅单可以补打，但不能再次报账', () => {
  // 原来列表用 :selectable 把已报账的行挡住了，于是筛出「已报账」后一条也勾不上，
  // 打印范围只认勾选 —— 结果就是已报账的单据根本没法补打。
  // 能不能报账应该由报账那一步把关，而不是靠禁止勾选顺带实现。
  const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)

  it('列表不按报账状态禁止勾选，只挡已作废', () => {
    // 2.6.51 加了整单作废：作废的登记不能再勾选，已报账的仍然可以勾选补打。
    expect(list).toContain(':selectable="canSelectApplication"')
    const body = list.match(/function canSelectApplication\([^)]*\)[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? ''
    expect(body).toContain("app.status !== 'voided'")
    expect(body).not.toMatch(/reimburs/i)
  })

  it('勾选里掺了已报账的，「执行报账」不可点，并说明原因', () => {
    expect(list).toContain('const canReimburseSelection = computed(')
    expect(list).toContain(':disabled="!canReimburseSelection"')
    expect(list).toContain('可以补打单据，但不能再次报账')
  })

  it('主进程那一侧的重复报账防线还在，不是只靠界面', () => {
    const source_ = source('src/main/reimbursement/services/sourceReimbursementService.ts')
    expect(source_).toContain('已进入报账批次')
    // 分部唯一索引是最后一道：界面绕过去了，库也挡得住。
    const migration = source('src/main/reimbursement/db/migrations/033_reimbursement_source_items.sql')
    expect(migration).toContain('CREATE UNIQUE INDEX')
    expect(migration).toContain('WHERE cancelled = 0')
  })
})

describe('按学校启用哪几种单据', () => {
  // 多数学校只用出差登记单 + 差旅费报销单，两张学校表是另一部分学校才有的。
  // 默认只开这两张：工具栏只出这两个按钮，「全部打印」也只打这两张。本机一份设置。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('默认只启用登记单和报销单', () => {
    expect(doc).toContain("const DEFAULT_ENABLED_FORMS: SingleFormType[] = ['approval', 'reimbursement']")
  })

  it('工具栏按钮和「全部打印」都跟着启用集合走，不再写死四个', () => {
    expect(doc).toContain('v-for="type in activeForms"')
    expect(doc).toContain("const types = type === 'all' ? activeForms.value : [type]")
    // 写死四个按钮的老写法不该再出现。
    expect(doc).not.toContain(">学校报销单</el-button>")
    expect(doc).not.toContain(">财务支出审核监督表</el-button>")
  })

  it('按固定顺序输出，不跟着勾选先后跑', () => {
    expect(doc).toContain('ALL_PRINT_ORDER.filter((type) => enabledForms.value.includes(type))')
  })

  it('一张都不勾会退回默认，避免工具栏空掉没法自救', () => {
    expect(doc).toContain('至少要启用一种单据，已恢复为默认的两张')
    expect(doc).toContain('valid.length ? valid : [...DEFAULT_ENABLED_FORMS]')
  })

  it('设置键已登记进允许清单', () => {
    const access = source('src/main/reimbursement/security/settingsAccess.ts')
    expect(access).toContain("'reimbursement.print.travel.forms'")
  })
})

describe('A4 套打（激光打印机不用建自定义纸张）', () => {
  // 思路取自 stcw 的凭证打印：voucher-paper（页=单据尺寸）/ a4-top-left（页=A4，内容贴角）。
  // 单据宽 230mm 超过 A4 纵向的 210mm，所以纵向送纸时内容必须转 90° 才放得下 ——
  // 这正是「单据纵向放进打印机」的物理含义：短边先进。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('每张单据各自选纸张模式，默认仍是单据纸', () => {
    expect(doc).toContain("type FormPaper = 'sheet' | 'a4'")
    expect(doc).toContain("paper: 'sheet',")
    expect(doc).toContain('<el-option label="A4" value="a4" />')
  })

  it('A4 模式按 A4 纵向提交，不再用单据尺寸当纸张', () => {
    expect(doc).toContain("layout.paper === 'a4'")
    expect(doc).toContain('const A4_WIDTH_MM = 210')
    expect(doc).toContain('const A4_HEIGHT_MM = 297')
    expect(doc).toContain('`${A4_WIDTH_MM}mm ${A4_HEIGHT_MM}mm`')
  })

  it('A4 模式把内容转 90° 并右移一个单据高度推回页面内', () => {
    expect(doc).toContain("'--tv-rotate': activeLayout.value.paper === 'a4' ? '90deg' : '0deg'")
    expect(doc).toContain('`${activeLayout.value.height}mm`')
    // 旋转要排在缩放之前、平移之后，否则偏移量就不是纸面毫米了。
    expect(doc).toMatch(/translate\(var\(--tv-offset-x[\s\S]*?translateX\(var\(--tv-rotate-shift[\s\S]*?rotate\(var\(--tv-rotate[\s\S]*?scale\(var\(--tv-scale-x/)
  })

  it('A4 模式不再把 landscape 传给驱动，避免转回去', () => {
    expect(doc).toContain("landscape: layout.paper === 'a4' ? undefined : (layout.landscape || undefined)")
  })

  it('单据纸模式行为不变：不转、不位移', () => {
    // 默认值里 rotate 是 0deg、shift 是 0mm，transform 退化成原来的「平移+缩放」。
    expect(doc).toContain("'0deg'")
    expect(doc).toContain("'0mm'")
    expect(doc).toContain('var(--tv-rotate, 0deg)')
    expect(doc).toContain('var(--tv-rotate-shift, 0mm)')
  })
})

describe('差旅费报销单的三个天数列', () => {
  // 子表头 21 列里有三个「天数」：第 10 列住宿费、第 12 列伙食补助费、第 14 列市内交通费。
  //
  // 规则是**有金额才有天数**，两个方向都要成立：
  //   - 有金额没天数：最初只填了第 14 列（每日补助并入市内交通费时顺带放的），
  //     10 和 12 空着，伙食补助费有金额没天数，看着像漏打；
  //   - 没金额却有天数：三列一律填 line.days 之后，没填这笔费用的栏目
  //     （金额格本来就空）还打着出差天数，看着像漏填金额（2026-09-22）。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('有金额才填天数：住宿取住宿晚数，伙食与市内交通取出差天数', () => {
    // 这三组单元格带 bx-fee 类（住宿费/伙食补助费/市内交通费要能整组左右微调）。
    expect(doc).toContain(`<td class="bx-c-hotel-days">\${v(numVal(line.hotel_fee) ? amt(stayDays) : '')}</td><td class="bx-c-hotel-amount">\${v(amt(line.hotel_fee))}</td>`)
    expect(doc).toContain(`<td class="bx-c-meal-days">\${v(numVal(line.meal_allowance) ? amt(line.days) : '')}</td><td class="bx-c-meal-amount">\${v(amt(line.meal_allowance))}</td>`)
    expect(doc).toContain(`<td class="bx-c-city-days">\${v(cityAmount ? amt(line.days) : '')}</td><td class="bx-c-city-amount">\${v(amt(cityAmount))}</td>`)
  })

  it('小计行同样只在有金额时填天数', () => {
    expect(doc).toContain(`<td class="bx-c-hotel-days">\${v(totalHotel ? amt(totalStayDays) : '')}</td><td class="bx-c-hotel-amount">\${v(amt(totalHotel))}</td>`)
    expect(doc).toContain(`<td class="bx-c-meal-days">\${v(totalMeal ? amt(totalDays) : '')}</td><td class="bx-c-meal-amount">\${v(amt(totalMeal))}</td>`)
    expect(doc).toContain('const totalStayDays = sum((l) => lodgingNights(l))')
  })

  it('住宿晚数以登记时填的为准，没有才按出差天数减一兜底', () => {
    expect(doc).toContain('const nights = Number(line.hotel_nights)')
    expect(doc).toContain('if (Number.isFinite(nights) && nights >= 0) return nights')
    expect(doc).toContain('return Math.max(numVal(line.days) - 1, 0)')
  })
})

describe('住宿晚数要能从登记表单一路传到打印', () => {
  // 表单里一直算得出也能手改，但服务端从来没存过这一列，于是桌面端打印时
  // 「住宿费·天数」永远是空的。链路：表单输入 → server 落库 → 集成接口 → 打印。
  it('共享类型里有 hotel_nights', () => {
    expect(source('src/shared/travelReimbursement.ts')).toContain('hotel_nights?: number')
  })

  it('travel-web 建了列、写了值，并且默认按出差天数减一推算', () => {
    const server = readFileSync(resolve(process.cwd(), '../travel-web/server.js'), 'utf8')
    expect(server).toContain("ensureColumn('travel_trip_lines', 'hotel_nights', 'REAL')")
    expect(server).toContain('line_amount, sort_order, hotel_nights')
    expect(server).toContain('defaultHotelNights(line)')
    expect(server).toContain('Math.max(days - 1, 0)')
  })

  it('登记表单里这一格可以手填', () => {
    const form = readFileSync(resolve(process.cwd(), '../travel-web/public/public-form.js'), 'utf8')
    expect(form).toContain('住宿晚数<input type="number"')
    expect(form).toContain('name="hotel_nights"')
    // 手改过就不再被自动推算覆盖。
    expect(form).toContain("const manualInputs = ['hotel_nights', 'meal_allowance', 'city_transport_fee']")
  })
})

describe('差旅费报销单抬头的出差地点', () => {
  // 原来只取第一条行程的终点，多段出差时后面几个地方根本看不见 —— 看着像没打印。
  // 改成把各条行程的目的地拼起来；那一格很窄，最多 3 个，还有更多就加「等」。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('抬头取的是拼接结果，不再只取第一条', () => {
    expect(doc).toContain('const topPlace = joinTravelPlaces(lines)')
    expect(doc).not.toContain('lines[0] ? lastPlaceSegment(lines[0].end_place)')
  })

  it('去重、按原顺序取前 3 个、顿号分隔、超出加「等」', () => {
    // 拼接口径抽成了 joinShortList，地点和事由共用。
    expect(doc).toContain("items.slice(0, 3).join('、')")
    expect(doc).toContain("items.length > 3 ? `${shown}等` : shown")
    expect(doc).toContain('return joinShortList(lines.map((line) => lastPlaceSegment(line.end_place)))')
  })
})

describe('报销单的套打位移各自独立，不叠加', () => {
  // 反复微调时最怕的是「动一处牵动一片」：小计行原来继承明细行那套位移，
  // 调明细行会把小计一起带跑。现在每一条都是独立的绝对值。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('小计行与明细行锁在一起：同一个位移类，永远同进同退', () => {
    // 小计就在明细正下方、共用同样的列，表格已经排好相对位置，
    // 位移必须相同 —— 各调各的只会让这两块脱节。
    expect(doc).toContain('<tr class="bx-r-data bx-line-shift">')
    expect(doc).not.toContain('bx-subtotal-shift')
  })

  it('明细+小计、合计大写行各自写全 top 和 left', () => {
    for (const sel of ['.bx-line-shift td', '.bx-shift-up td']) {
      const at = doc.indexOf(`:deep(${sel}) {`)
      expect(at, `${sel} 应该有独立规则`).toBeGreaterThan(0)
      const block = doc.slice(at, doc.indexOf('}', at))
      expect(block, sel).toContain('position: relative')
      expect(block, sel).toContain('top:')
      expect(block, sel).toContain('left:')
    }
  })

  it('各费用列按列分组、各调各的，明细行和小计行吃同一套值', () => {
    for (const cls of [
      'bx-c-hotel-days', 'bx-c-hotel-amount',
      'bx-c-meal-days', 'bx-c-meal-amount',
      'bx-c-city-days', 'bx-c-city-amount',
      'bx-c-insurance-count', 'bx-c-insurance-amount',
      'bx-c-ticket-count', 'bx-c-ticket-amount'
    ]) {
      expect(doc, cls).toContain(`td.${cls}) { position: relative; left:`)
      expect(doc, cls).toContain(`class="${cls}"`)
    }
    // 列规则要排在行规则之后：同优先级后写的赢，明细行和小计行才不会错开。
    expect(doc.indexOf('td.bx-c-hotel-days)')).toBeGreaterThan(doc.indexOf('.bx-line-shift td) {'))
  })

  it('报销经手人不打印，留手写', () => {
    expect(doc).toContain('<span>报销经手人：</span>')
    expect(doc).not.toContain('报销经手人：${v(')
  })
})

describe('差旅费报销单与学校报销单配套', () => {
  // 两张表是配套的：同一个人同一次报销，页页要对得上。
  // 原来它们既不同组也不同页长 —— 报销单按「人」合并每 6 行一页，
  // 学校报销单按「每张登记单」每 4 行一页，根本配不成对。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('每页行数随启用单据联动：启用学校报销单就取小的 4 行', () => {
    expect(doc).toContain('const BX_LINES_FULL = 6')
    expect(doc).toContain('const SCHOOL_LINES_PER_PAGE = 4')
    expect(doc).toContain("activeForms.value.includes('school-expense') ? SCHOOL_LINES_PER_PAGE : BX_LINES_FULL")
    // 但格子数**不能**跟着走：纸上那张表印死 6 行，少画会让整表被拉高、行高对不上。
    expect(doc).toContain('for (let i = 0; i < BX_LINES_FULL; i++)')
    expect(doc).not.toContain('for (let i = 0; i < linesPerPage.value; i++)')
  })

  it('两张表用同一个按人分组，学校表拿的是合并后的数据源', () => {
    expect(doc).toContain('function groupByPerson(')
    expect(doc).toContain('for (const group of groupByPerson(list))')
    expect(doc).toContain('renderSchoolForms(type, buildSchoolFormSource(list), schoolSettingsSource())')
  })

  it('合并数据源把金额和天数一起合计，审核监督表才能按人出一张', () => {
    expect(doc).toContain('total_amount: group.totalAmount')
    expect(doc).toContain('lines: group.entries.map((one) => one.line)')
  })
})

describe('两张学校表这一轮的位移与不打印项', () => {
  const forms = source('src/shared/travelSchoolForms.ts')

  it('审核监督表：报销内容与大写/小写都带右移，且能按格宽缩字号', () => {
    // 位移值是对着纸调出来的，2.6.30 零缩放后换成纸面实测 mm（原来的 60 / 50 是
    // 缩放前的版面值）。这里钉的是「三处都走 vFit + 带 dx + 有字号下限」，
    // 具体毫米数留给对纸微调，不在测试里写死。
    expect(forms).toMatch(
      /报销内容（按照会计科目分类）：\$\{vFit\(settings\.reimbursementSubject, FIT\.auditSubject, FIT_PT\.audit, \{ dx: -?[\d.]+, minPt: MIN_PT \}\)\}/
    )
    expect(forms).toMatch(
      /\$\{vFit\(rmbUpper\(num\(app\.total_amount\)\), FIT\.auditAmount, FIT_PT\.audit, \{ dx: -?[\d.]+, minPt: MIN_PT \}\)\}/
    )
    expect(forms).toMatch(
      /\$\{vFit\(num\(app\.total_amount\)\.toFixed\(2\), FIT\.auditAmount, FIT_PT\.audit, \{ dx: -?[\d.]+, minPt: MIN_PT \}\)\}/
    )
  })

  it('学校报销单的报销人不打印，留手写', () => {
    expect(forms).toContain('<span class="sf-payer">报销人：</span>')
    expect(forms).not.toContain('报销人：${v(')
  })
})

describe('差旅列表按姓名排序', () => {
  // 同一个人的多张登记排到一起，勾选和打印顺序跟着表格走，
  // 合并出来的报销单/学校表也就按人成组。
  it('姓名列可排序，并且按中文比较', () => {
    const list = source(`${VIEW_DIR}/TravelReimbursementList.vue`)
    expect(list).toContain('prop="applicant_name"')
    expect(list).toContain('sortable')
    expect(list).toContain("'zh-CN'")
  })
})

describe('报销单抬头的出差事由', () => {
  // 原来只要有多条行程，打的就是写死的「开会培训送材料等」，跟实际事由无关。
  // 改成和出差地点同一个口径：去重拼接、最多 3 条、还有更多加「等」。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('不再打写死的「开会培训送材料等」', () => {
    expect(doc).not.toContain("'开会培训送材料等'")
    expect(doc).toContain('const topReason = joinShortList(purposes)')
  })

  it('地点和事由共用同一个拼接口径', () => {
    expect(doc).toContain('function joinShortList(values: string[]): string')
    expect(doc).toContain('return joinShortList(lines.map((line) => lastPlaceSegment(line.end_place)))')
  })

  it('出差人员姓名比抬头基准小一号', () => {
    expect(doc).toContain('.bx-info-name .tv-v)')
    // 抬头基准 11.11pt，姓名小一号 → 10.1pt（2.6.30 纸面实测值）。
    expect(doc).toContain('font-size: 10.1pt')
  })
})

describe('套打时单元格不裁剪', () => {
  // 出差地点、出差事由上移 1cm 后整个不见了：表格 td 上有 overflow:hidden，
  // 而 vAt() 是把 position:relative 加在格子里的 span 上，值一挪出格子就被裁掉。
  // 明细行那些位移加在 td 自身（整格连内容一起挪），所以一直是好的 —— 同一套写法两种结果。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('套打模式下放开 td 裁剪，非套打的满版打印仍保留', () => {
    expect(doc).toContain('.travel-print-root.tv-overprint :deep(td)')
    expect(doc).toContain('overflow: visible !important')
    // 表格本身的 overflow:hidden 要保留，满版打印还靠它防止长文本撑破格子。
    expect(doc).toContain('overflow: hidden')
  })

  it('抬头的出差地点、出差事由确实带纵向位移（会被裁的那种写法）', () => {
    expect(doc).toMatch(/vFitTop\(topPlace, BX_TOP_PLACE_WIDTH_MM, -?[\d.]+, -?[\d.]+\)/)
    expect(doc).toMatch(/vFitTop\(topReason, BX_TOP_REASON_WIDTH_MM, -?[\d.]+, -?[\d.]+\)/)
  })
})

describe('报销单抬头两格：不换行，装不下就缩字号', () => {
  // 这一格高 7.4mm，换行等于第二行落到格线外面 —— 现象就是「右边还空着却断了」。
  // 条目数已经按最多 3 个、多了加「等」控制；宽度上再兜一层：不换行 + 按可用宽度缩字号。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('可用宽度按 colgroup 列宽算出来，不是拍脑袋', () => {
    // 2.6.30 零缩放后换成纸面实测列宽（原 60.6 / 54.2 是缩放前的版面宽）。
    expect(doc).toContain('const BX_TOP_PLACE_WIDTH_MM = 66.37')
    expect(doc).toContain('const BX_TOP_REASON_WIDTH_MM = 59.36')
  })

  it('不换行，字号由可用宽度算出，且有下限', () => {
    expect(doc).toContain('white-space: nowrap')
    // 字宽估算挪进了公共实现，两边共用一套 —— 两套估算迟早分岔。
    expect(doc).toContain('printedValueFit as vFit')
    const primitives = source('src/shared/travelFormPrimitives.ts')
    expect(primitives).toContain('export function fitFontPt(text: string, widthMm: number, basePt: number, minPt = 6)')
    expect(primitives).toContain('Math.max(minPt, Math.min(basePt, Math.floor(fit * 2) / 2))')
    // 半角按半个字宽算，pt→mm 取 0.3528。
    expect(primitives).toContain('0.3528')
  })

  it('两格都走自适应，各带自己的左右/上下偏移', () => {
    expect(doc).toMatch(/vFitTop\(topPlace, BX_TOP_PLACE_WIDTH_MM, -?[\d.]+, -?[\d.]+\)/)
    expect(doc).toMatch(/vFitTop\(topReason, BX_TOP_REASON_WIDTH_MM, -?[\d.]+, -?[\d.]+\)/)
  })

  it('条目上限仍是 3 个、多了加「等」', () => {
    expect(doc).toContain("items.slice(0, 3).join('、')")
    expect(doc).toContain("items.length > 3 ? `${shown}等` : shown")
  })
})

describe('默认偏移不被旧存档挡住', () => {
  // 存档里的 offsetX/offsetY 优先于默认值 —— 用户自己调过的不能被覆盖，这是对的。
  // 但代价是：代码里调好的默认偏移会被一份「全是 0」的旧存档挡住，
  // 现象就是「改了默认值一点效果都没有」。实际踩过：库里四张单据偏移都是 0，
  // 连着几轮改 DEFAULT_OFFSET 一次都没生效。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('存档记版本号，版本对不上就以新默认值为准', () => {
    // 改一次 DEFAULT_OFFSET 就要把版本号加 1，否则新默认值会被上一次的存档挡住。
    expect(doc).toMatch(/const DEFAULT_OFFSET_VERSION = \d+/)
    expect(doc).toContain("const useDefaultOffset = Number(saved.offsetVersion || 0) !== DEFAULT_OFFSET_VERSION")
    expect(doc).toContain('offsetX: useDefaultOffset ? base.offsetX : clampNumber(one.offsetX, base.offsetX, -50, 50)')
    expect(doc).toContain('offsetY: useDefaultOffset ? base.offsetY : clampNumber(one.offsetY, base.offsetY, -50, 50)')
  })

  it('保存时带上版本号，用户调过的下次不会再被默认值顶掉', () => {
    expect(doc).toContain('const payload = { ...printLayouts, offsetVersion: DEFAULT_OFFSET_VERSION }')
  })

  it('只有偏移走这个规则，纸张/尺寸/缩放仍以存档为准', () => {
    expect(doc).toContain('width: clampNumber(one.width, base.width, 50, 420)')
    expect(doc).toContain("paper: one.paper === 'a4' ? 'a4' : 'sheet'")
    expect(doc).toContain('scale: clampNumber(one.scale, 100, 30, 200)')
  })
})

describe('小计行字号与明细行一致', () => {
  it('小计行并入明细行那一组，字号自然一致', () => {
    const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)
    expect(doc).toContain('.travel-print-root :deep(.bx-line-shift .tv-v) {')
    expect(doc).toContain('font-size: 8.58pt')
  })
})

describe('报销单明细格子恒为 6 行', () => {
  // 整张表是按比例拉伸到纸高 140mm 的，所以「设计里写多少毫米」≠「纸上多少毫米」。
  // 纸上印死 6 行明细格：格子照画 6 行时设计总高 129.5mm、拉伸 1.081、行高 7.4→8.0mm（对）；
  // 为配对学校报销单把格子也减到 4 行时总高只剩 114.7mm、拉伸 1.221、行高变 9.0mm（错行）。
  // 每页装几条只决定填几行，多出来的留空。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('渲染的行数用固定上限，不跟着每页条数走', () => {
    expect(doc).toContain('for (let i = 0; i < BX_LINES_FULL; i++) rows.push(bxLineRow(entries[i]))')
  })

  it('分页仍按 linesPerPage 切，两者是两件事', () => {
    expect(doc).toContain('const perPage = linesPerPage.value')
    expect(doc).toContain('group.entries.slice(i, i + perPage)')
  })

  it('明细行行高写的就是纸面高度，不再有拉伸换算', () => {
    // 2.6.30 之前版面按比例拉伸到纸高，所以设计里写 7.4mm 才等于纸上 8mm。
    // 零缩放之后版面就是纸，这里写多少纸上就是多少 —— 别再拿 7.4 这个换算前的数。
    expect(doc).toContain('.bx-r-data td) { height: 8.47mm; }')
  })
})

describe('打印设置面板不会选一项就消失', () => {
  // el-select 的下拉默认 teleport 到 body，点里面的选项会被 popover 当成「点了外面」而收起。
  // 现象就是每选一个选项面板就消失一次，得反复点开。就地渲染就不算外面了。
  const doc = source(`${VIEW_DIR}/TravelReimbursementDocuments.vue`)

  it('面板里的两个下拉都就地渲染', () => {
    // 打印机一个、每张单据的「纸张」一个。
    expect(doc.match(/:teleported="false"/g)).toHaveLength(2)
  })

  it('面板开关自己控，并且有保存并关闭', () => {
    expect(doc).toContain('v-model:visible="printSettingsVisible"')
    expect(doc).toContain('savePrintSettingsAndClose')
    expect(doc).toContain('printSettingsVisible.value = false')
  })

  it('值仍然改一项存一项，误点外面不丢', () => {
    // 保存按钮只是整体再存一次并收起面板，不是唯一的落盘时机。
    expect(doc).toContain('@change="savePrintLayouts"')
    expect(doc).toContain('@change="saveEnabledForms"')
    expect(doc).toContain('@change="saveTravelPrinter"')
  })
})
