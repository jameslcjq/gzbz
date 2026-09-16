<script setup lang="ts">
import { renderSchoolForms } from '@shared/travelSchoolForms'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type {
  TravelApplication,
  TravelIntegrationStatus,
  TravelSchoolSettings
} from '../../../../../../shared/travelReimbursement'

type PrintType = 'approval' | 'reimbursement' | 'school-expense' | 'school-audit' | 'all'

type SingleFormType = Exclude<PrintType, 'all'>
type TravelPrinter = { name: string; displayName?: string; isDefault?: boolean }

// 「全部打印」按工具栏从左到右的顺序依次打。四种单据纸张不一样大，
// 一个打印任务混不了多种纸型，所以是四个任务按顺序发。
const ALL_PRINT_ORDER: SingleFormType[] = ['approval', 'reimbursement', 'school-expense', 'school-audit']

const FORM_LABELS: Record<SingleFormType, string> = {
  approval: '登记单',
  reimbursement: '报销单',
  'school-expense': '学校报销单',
  'school-audit': '财务支出审核监督表'
}

// 套打版面参数：每种单据一组。单据是印刷好的，纸张尺寸各不相同，
// 所以纸宽纸高和两个方向的偏移都要能分开调；调好一次存起来，与报销凭证那套同一个思路。
type FormLayout = { overprint: boolean; landscape: boolean; width: number; height: number; offsetX: number; offsetY: number; scale: number }

const TRAVEL_PRINT_LAYOUT_KEY = 'reimbursement.print.travel.layout'
const TRAVEL_PRINT_PRINTER_KEY = 'reimbursement.print.travel.printer'

const travelPrinters = ref<TravelPrinter[]>([])
const travelPrinterName = ref('')
const travelPrinterLoaded = ref(false)

function travelPrinterLabel(printer: TravelPrinter): string {
  const displayName = printer.displayName && printer.displayName !== printer.name
    ? `${printer.displayName} (${printer.name})`
    : printer.name
  return printer.isDefault ? `${displayName} [默认]` : displayName
}

async function loadTravelPrinterOptions(force = false): Promise<void> {
  if (travelPrinterLoaded.value && !force) return
  const [printerRes, settingRes] = await Promise.all([
    window.api.print.listPrinters(),
    window.api.settings.get(TRAVEL_PRINT_PRINTER_KEY)
  ])
  if (printerRes.success) travelPrinters.value = printerRes.data || []
  if (settingRes.success) {
    const saved = String(settingRes.data || '').trim()
    if (saved) travelPrinterName.value = saved
  }
  if (!travelPrinterName.value) {
    travelPrinterName.value = travelPrinters.value.find((printer) => printer.isDefault)?.name || ''
  }
  travelPrinterLoaded.value = true
}

async function saveTravelPrinter(): Promise<void> {
  const res = await window.api.settings.set(TRAVEL_PRINT_PRINTER_KEY, travelPrinterName.value || '')
  if (!res.success) ElMessage.error('保存差旅打印机失败：' + res.error)
}

async function openTravelPrintSettings(): Promise<void> {
  await Promise.all([loadPrintLayouts(), loadTravelPrinterOptions(true)])
}

// 版面本身是按 A4 排的自然尺寸（mm），实际单据是凭证大小，打印时按两者的比例整体缩过去。
// 数值取自下面打印样式里的固定尺寸：登记单一联 .sp-half 高 148mm；报销单表高约 152mm、
// 页宽沿用 210mm（表格列宽是写死的 mm，改页宽会挤掉「说明」那一列）；两张学校表宽 267mm。
// 宽度是版面里写死的：登记单/报销单的页宽 210mm，两张学校表 .school-form 宽 267mm。
// 高度只作兜底——真实高度在打印前实测（见 measureDesignHeight）。
// 手算过一次并且算错了：把报销单的 6 行明细当成 10 行，高度多算 30mm，
// 纵向拉伸比例从 1.077 变成 0.875，整张表被压扁 19%，套打必然错行。
const FORM_DESIGN_SIZE: Record<SingleFormType, { width: number; height: number }> = {
  approval: { width: 210, height: 148 },
  reimbursement: { width: 210, height: 130 },
  'school-expense': { width: 267, height: 162 },
  'school-audit': { width: 267, height: 162 }
}

// 实际单据尺寸（用户量的）：出差登记单、差旅费报销单 230×140；学校报销单、财务支出审核监督表 225×135。
// 四张单据都是印刷好的，所以套打默认就开着——正常用法就是只把登记内容打上去。
// landscape 默认关：纸张尺寸本身就是横的（宽>高），@page 已经把版面摆成横向，
// 报账凭证那张 230×132 就是这么打通的，同一台机器同一类纸，照抄即可。
// 只有实际打出来被转了 90 度时才需要打开它。
function defaultLayout(type: SingleFormType): FormLayout {
  const small = type === 'school-expense' || type === 'school-audit'
  return {
    overprint: true,
    landscape: false,
    width: small ? 225 : 230,
    height: small ? 135 : 140,
    offsetX: 0,
    offsetY: 0,
    scale: 100
  }
}

// 横竖两个方向分别拉到纸面尺寸，而不是等比缩放。
// 单据是印刷好的，格线铺满整张纸；等比缩只保证放得下，横向会空出一截，
// 格子就跟印刷的对不上了。我们的版面与实际单据行列结构相同，按比例拉满
// 才能让每条格线落到对应位置。再乘上「打印设置」里的微调百分比。
function effectiveScales(type: SingleFormType, layout: FormLayout, designHeight: number): { x: number; y: number } {
  const design = FORM_DESIGN_SIZE[type]
  const manual = (layout.scale || 100) / 100
  return {
    x: (layout.width / design.width) * manual,
    y: (layout.height / (designHeight || design.height)) * manual
  }
}

const printLayouts = reactive<Record<SingleFormType, FormLayout>>({
  approval: defaultLayout('approval'),
  reimbursement: defaultLayout('reimbursement'),
  'school-expense': defaultLayout('school-expense'),
  'school-audit': defaultLayout('school-audit')
})
const printLayoutsLoaded = ref(false)
const activeLayout = ref<FormLayout>(defaultLayout('approval'))

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, num))
}

async function loadPrintLayouts(force = false): Promise<void> {
  if (printLayoutsLoaded.value && !force) return
  printLayoutsLoaded.value = true
  const res = await window.api.settings.get(TRAVEL_PRINT_LAYOUT_KEY)
  if (!res.success || !res.data) return
  let saved: Record<string, Partial<FormLayout>> = {}
  try {
    saved = JSON.parse(String(res.data)) || {}
  } catch {
    return
  }
  for (const type of ALL_PRINT_ORDER) {
    const one = saved[type]
    if (!one) continue
    const base = defaultLayout(type)
    printLayouts[type] = {
      // 存过的设置里没有这两个字段时按默认走：套打开、方向不额外旋转。
      overprint: one.overprint !== false,
      landscape: one.landscape === true,
      width: clampNumber(one.width, base.width, 50, 420),
      height: clampNumber(one.height, base.height, 50, 420),
      offsetX: clampNumber(one.offsetX, 0, -50, 50),
      offsetY: clampNumber(one.offsetY, 0, -50, 50),
      scale: clampNumber(one.scale, 100, 30, 200)
    }
  }
}

async function savePrintLayouts(): Promise<void> {
  const res = await window.api.settings.set(TRAVEL_PRINT_LAYOUT_KEY, JSON.stringify(printLayouts))
  if (!res.success) ElMessage.error('保存打印设置失败：' + res.error)
}

// 屏幕上用不上，但打印时要把纸张尺寸和偏移送给 CSS。
const activeType = ref<SingleFormType>('approval')
const printRootRef = ref<HTMLElement | null>(null)
// 版面内容的实际高度，打印前量出来；量不到时退回 FORM_DESIGN_SIZE 里的兜底值。
const designHeight = ref(FORM_DESIGN_SIZE.approval.height)

// 行数、字号一改，版面自然高度就跟着变，手算迟早会错（已经错过一次）。
// 打印前把打印根临时挪到屏幕外、放开高度限制，量出内容实际占多高，再据此算纵向拉伸。
async function measureDesignHeight(type: SingleFormType): Promise<number> {
  const fallback = FORM_DESIGN_SIZE[type].height
  const root = printRootRef.value
  if (!root) return fallback
  root.classList.add('tv-measuring')
  await nextTick()
  const el = root.querySelector('.print-page, .school-form') as HTMLElement | null
  const px = el ? el.scrollHeight : 0
  root.classList.remove('tv-measuring')
  const mm = px * 25.4 / 96
  return mm > 10 ? mm : fallback
}

const printRootStyle = computed(() => {
  const design = FORM_DESIGN_SIZE[activeType.value]
  const scales = effectiveScales(activeType.value, activeLayout.value, designHeight.value)
  return {
    // 版面盒子仍按自然尺寸排（列宽行高都是写死的毫米值），再拉到实际单据大小。
    '--tv-page-w': `${design.width}mm`,
    '--tv-page-h': `${designHeight.value || design.height}mm`,
    '--tv-offset-x': `${activeLayout.value.offsetX}mm`,
    '--tv-offset-y': `${activeLayout.value.offsetY}mm`,
    '--tv-scale-x': String(scales.x),
    '--tv-scale-y': String(scales.y)
  }
})

// 差旅报账页要把打印按钮放回自己的工具栏，所以这个组件支持「只出打印动作」的用法：
// printOnly 时不渲染筛选和列表、也不自己拉数据，打印哪些行由父页面用 rows 传进来。
const props = defineProps<{
  printOnly?: boolean
  rows?: TravelApplication[]
  schoolSettings?: Record<string, TravelSchoolSettings>
}>()

const status = reactive<TravelIntegrationStatus>({ centerUrl: '', licensed: false })
const loading = ref(false)
const testing = ref(false)
const applications = ref<TravelApplication[]>([])
const settingsBySchool = ref<Record<string, TravelSchoolSettings>>({})
const selectedRows = ref<TravelApplication[]>([])
const printHtml = ref('')

const filters = reactive({
  status: '',
  month: '',
  keyword: ''
})

const statusOptions = [{ value: '', label: '全部登记' }, { value: 'registered', label: '已登记' }]
const statusLabels: Record<string, string> = { registered: '已登记', draft: '历史登记', submitted: '历史登记', approved: '历史登记', returned: '历史登记', reimbursed: '历史已报销', archived: '历史已归档' }

function statusTagType(status: string): 'success' | 'warning' | 'info' {
  if (status === 'reimbursed') return 'success'
  if (status === 'submitted') return 'info'
  return 'warning'
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// 套打（单据是印刷好的）时只打填写的内容：值一律包一层 .tv-v，
// 打印侧把整页 visibility:hidden、只放行 .tv-v。用 visibility 而不是 display，
// 因为隐藏的表格线和固定文字仍然占位，值才能落在原来那个格子上。
function v(content: unknown): string {
  const text = String(content ?? '')
  return text === '' ? '' : `<span class="tv-v">${text}</span>`
}

function yuan(value: unknown): string {
  const num = Number(value ?? 0)
  return Number.isFinite(num) ? num.toFixed(2) : '0.00'
}

function settingsFor(app: TravelApplication): TravelSchoolSettings {
  const source = props.printOnly ? (props.schoolSettings || {}) : settingsBySchool.value
  return (app.school_id != null && source[String(app.school_id)]) || {}
}

async function loadStatus(): Promise<void> {
  try {
    const result = await window.salaryApi.getTravelIntegrationStatus()
    status.centerUrl = result.centerUrl
    status.licensed = result.licensed
  } catch (error) {
    ElMessage.error('读取授权状态失败：' + (error as Error).message)
  }
}

async function testConnection(): Promise<void> {
  testing.value = true
  try {
    const result = await window.salaryApi.testTravelIntegration()
    ElMessage.success(`连接正常，当前可读取 ${result.count} 条差旅登记`)
  } catch (error) {
    ElMessage.error('连接失败：' + (error as Error).message)
  } finally {
    testing.value = false
  }
}

async function loadList(): Promise<void> {
  if (!status.licensed) {
    ElMessage.warning('未检测到有效授权，请先在「授权」页激活工资报账授权')
    return
  }
  loading.value = true
  try {
    const result = await window.salaryApi.listTravelApplications({
      status: filters.status,
      month: filters.month,
      keyword: filters.keyword
    })
    applications.value = result.applications
    settingsBySchool.value = result.settingsBySchool
  } catch (error) {
    ElMessage.error('加载差旅数据失败：' + (error as Error).message)
  } finally {
    loading.value = false
  }
}

function handleSelectionChange(rows: TravelApplication[]): void {
  selectedRows.value = rows
}

function dateRange(app: TravelApplication): string {
  const dates = (app.lines || []).map((line) => line.travel_date).filter(Boolean).sort()
  if (!dates.length) return ''
  const start = dates[0].slice(5)
  const end = dates[dates.length - 1].slice(5)
  return start === end ? start : `${start} ~ ${end}`
}

// ===== 打印：版式对齐沭阳县纸质模板（与差旅系统 print 页一致）。
// 审批单一页上下两联；报销单同一学校同一出差人合并，每张最多 6 行明细，超出自动分单。
const MAX_BX_LINES = 6
const MAX_SP_ROUTES = 4

type TripLine = TravelApplication['lines'][number]
type BxEntry = { app: TravelApplication; line: TripLine }
type BxForm = { app: TravelApplication; entries: BxEntry[] }

function numVal(value: unknown): number {
  const n = Number(value || 0)
  return Number.isFinite(n) ? n : 0
}

// 金额显示：0/空显示空白，整数不带小数位（对齐纸质模板显示效果）
function amt(value: unknown): string {
  const n = numVal(value)
  if (n === 0) return ''
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

// 人民币大写：240 → 贰佰肆拾元整
function rmbUpper(value: number): string {
  const cents = Math.round(numVal(value) * 100)
  if (cents <= 0) return '零元整'
  const D = '零壹贰叁肆伍陆柒捌玖'
  const U1 = ['', '拾', '佰', '仟']
  const U2 = ['', '万', '亿']
  let yuanPart = Math.floor(cents / 100)
  const jiao = Math.floor((cents % 100) / 10)
  const fen = cents % 10
  let text = ''
  let sec = 0
  let needZero = false
  while (yuanPart > 0) {
    const part = yuanPart % 10000
    if (part > 0) {
      let partText = ''
      let p = part
      let zero = false
      for (let i = 0; p > 0; i++) {
        const d = p % 10
        if (d === 0) {
          if (partText) zero = true
        } else {
          partText = D[d] + U1[i] + (zero ? '零' : '') + partText
          zero = false
        }
        p = Math.floor(p / 10)
      }
      text = partText + U2[sec] + (needZero ? '零' : '') + text
      needZero = part < 1000
    } else if (text) {
      needZero = true
    }
    yuanPart = Math.floor(yuanPart / 10000)
    sec += 1
  }
  let result = (text || '零') + '元'
  if (jiao === 0 && fen === 0) return result + '整'
  if (jiao > 0) result += D[jiao] + '角'
  else result += '零'
  if (fen > 0) result += D[fen] + '分'
  return result
}

function datePartsOf(value?: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''))
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

function dateCn(value?: string): string {
  const p = datePartsOf(value)
  return p ? `${p.y}年${p.m}月${p.d}日` : ''
}

function todayCn(): string {
  const d = new Date()
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

function sortedLines(app: TravelApplication): TripLine[] {
  return [...(app.lines || [])].sort((a, b) => String(a.travel_date).localeCompare(String(b.travel_date)))
}

// ----- 出差审批单（一页两联）-----

function approvalRouteRows(lines: TripLine[]): Array<TripLine | null> {
  // 模板固定 4 行“至”；单行程放在第 2 行（与纸质模板一致），多行程从第 1 行起依次填。
  const rows: Array<TripLine | null> = new Array(MAX_SP_ROUTES).fill(null)
  const list = lines.slice(0, MAX_SP_ROUTES)
  if (list.length === 1) rows[1] = list[0]
  else list.forEach((line, index) => { rows[index] = line })
  return rows
}

function approvalHalfHtml(app: TravelApplication): string {
  const settings = settingsFor(app)
  const lines = sortedLines(app)
  const first = lines[0]
  const last = lines[lines.length - 1] || first
  const fp = datePartsOf(first?.travel_date)
  const lp = datePartsOf(last?.travel_date) || fp
  const purposes = [...new Set(lines.map((l) => String(l.purpose || '').trim()).filter(Boolean))]
  const applyDate = dateCn(first?.travel_date) || (app.submitted_at || app.created_at || '').slice(0, 10)
  const routes = approvalRouteRows(lines)
  const routeCell = (line: TripLine | null): string =>
    line ? `${v(esc(line.start_place))} 至 ${v(esc(line.end_place))}` : '至'
  return `
    <div class="sp-half">
      <div class="sp-title">${esc((settings.approvalTitle || '出差登记单').replace(/审批/g, '登记'))}</div>
      <table class="sp-table">
        <colgroup>
          <col style="width:25.3mm"><col style="width:61mm"><col style="width:33.7mm"><col>
        </colgroup>
        <tr class="sp-r-head">
          <td class="sp-label">工作单位</td>
          <td>${v(esc(app.unit_name))}</td>
          <td class="sp-label">出差人</td>
          <td class="sp-center">${v(esc(app.applicant_name))}</td>
        </tr>
        <tr class="sp-r-route">
          <td class="sp-label" rowspan="4">出差地点</td>
          <td class="sp-center">${routeCell(routes[0])}</td>
          <td class="sp-label" rowspan="4">出差事由</td>
          <td class="sp-reason" rowspan="4">${v(esc(purposes.join('；')))}</td>
        </tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[1])}</td></tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[2])}</td></tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[3])}</td></tr>
        <tr class="sp-r-time">
          <td class="sp-label">出差时间</td>
          <td class="sp-center">自 ${v(fp ? fp.m : '')} 月 ${v(fp ? fp.d : '')} 日 至 ${v(lp ? lp.m : '')}月${v(lp ? lp.d : '')}日</td>
          <td class="sp-label">拟乘坐的<br>交通工具</td>
          <td class="sp-center">${v(esc(app.transport || settings.defaultTransport || ''))}</td>
        </tr>
        <tr class="sp-r-approve">
          <td class="sp-label">登记备注</td>
          <td colspan="3">
            <span class="sp-agree">${v('同意')}</span>
            <span class="sp-signer">登记人（签字）</span>
            <span class="sp-approve-date">${v(esc(applyDate))}</span>
          </td>
        </tr>
        <tr class="sp-r-remark">
          <td class="sp-label">备　　注</td>
          <td colspan="3">${v(esc(app.remark || ''))}</td>
        </tr>
      </table>
      <div class="sp-sign">
        <span>申请人：${v(esc(app.applicant_name))}</span>
        <span>申请日期：${v(esc(applyDate))}</span>
      </div>
      <div class="sp-footnote">注：出差人员出差前需填写本单，办理差旅费报销手续时作为“差旅费报销单”附件。</div>
    </div>
  `
}

function approvalPagesHtml(list: TravelApplication[]): string[] {
  const halves = list.map((app) => approvalHalfHtml(app))
  // 一联 148mm。A4 一页装两联；凭证纸（140mm 高）只装得下一联，一页一张。
  const perPage = printLayouts.approval.height >= 2 * FORM_DESIGN_SIZE.approval.height ? 2 : 1
  const pages: string[] = []
  for (let i = 0; i < halves.length; i += perPage) {
    pages.push(`<section class="print-page pg-a4">${halves.slice(i, i + perPage).join('')}</section>`)
  }
  return pages
}

// ----- 差旅费报销单（同一人汇总，每张最多 6 行）-----

function buildReimbursementForms(list: TravelApplication[]): BxForm[] {
  const groups = new Map<string, { app: TravelApplication; entries: BxEntry[] }>()
  for (const app of list) {
    const key = `${app.school_id}|${app.applicant_name}`
    if (!groups.has(key)) groups.set(key, { app, entries: [] })
    const group = groups.get(key)!
    for (const line of app.lines || []) group.entries.push({ app, line })
  }
  const forms: BxForm[] = []
  for (const group of groups.values()) {
    group.entries.sort((a, b) => String(a.line.travel_date).localeCompare(String(b.line.travel_date)))
    for (let i = 0; i < group.entries.length; i += MAX_BX_LINES) {
      forms.push({ app: group.app, entries: group.entries.slice(i, i + MAX_BX_LINES) })
    }
  }
  return forms
}

function bxLineRow(entry?: BxEntry): string {
  if (!entry) {
    return `
      <tr class="bx-r-data">
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td colspan="2"></td>
        <td></td><td></td><td></td><td></td><td></td><td></td>
        <td colspan="2"></td><td colspan="2"></td><td></td><td></td>
      </tr>
    `
  }
  const line = entry.line
  const p = datePartsOf(line.travel_date)
  // 每日补助（天数×标准）与市内交通费合并记入“市内交通费”列，对齐学校纸质模板口径
  const cityAmount = numVal(line.allowance_amount) + numVal(line.city_transport_fee)
  return `
    <tr class="bx-r-data">
      <td>${v(p ? p.m : '')}</td><td>${v(p ? p.d : '')}</td><td>${v(esc(line.start_place))}</td>
      <td>${v(p ? p.m : '')}</td><td>${v(p ? p.d : '')}</td><td>${v(esc(line.end_place))}</td>
      <td>${v('1')}</td><td colspan="2">${v(amt(line.transport_fee))}</td>
      <td></td><td>${v(amt(line.hotel_fee))}</td>
      <td></td><td>${v(amt(line.meal_allowance))}</td>
      <td>${v(amt(line.days))}</td><td>${v(amt(cityAmount))}</td>
      <td colspan="2"></td><td colspan="2">${v(amt(line.insurance_fee))}</td>
      <td></td><td>${v(amt(line.ticket_fee))}</td>
    </tr>
  `
}

function bxFormHtml(form: BxForm): string {
  const settings = settingsFor(form.app)
  const entries = form.entries
  const lines = entries.map((e) => e.line)
  const sum = (fn: (line: TripLine) => number): number => lines.reduce((acc, line) => acc + fn(line), 0)
  const totalDays = sum((l) => numVal(l.days))
  const totalTransport = sum((l) => numVal(l.transport_fee))
  const totalHotel = sum((l) => numVal(l.hotel_fee))
  const totalMeal = sum((l) => numVal(l.meal_allowance))
  const totalCity = sum((l) => numVal(l.allowance_amount) + numVal(l.city_transport_fee))
  const totalInsurance = sum((l) => numVal(l.insurance_fee))
  const totalTicket = sum((l) => numVal(l.ticket_fee))
  const totalAmount = totalTransport + totalHotel + totalMeal + totalCity + totalInsurance + totalTicket
  const purposes = [...new Set(lines.map((l) => String(l.purpose || '').trim()).filter(Boolean))]
  const topReason = purposes.length === 1 ? purposes[0] : '开会培训送材料等'
  const topPlace = lines[0] ? lines[0].end_place : ''
  const rows: string[] = []
  for (let i = 0; i < MAX_BX_LINES; i++) rows.push(bxLineRow(entries[i]))
  return `
    <section class="print-page pg-a4 bx-page">
      <div class="bx-title">${esc(settings.reimbursementTitle || '差旅费报销单')}</div>
      <div class="bx-info">
        <span class="bx-info-name">出差人员姓名：${v(esc(form.app.applicant_name))}</span>
        <span class="bx-info-date">${v(todayCn())} 填报</span>
        <span class="bx-info-attach">附件　　　张</span>
      </div>
      <table class="bx-table">
        <colgroup>
          <col style="width:6.5mm"><col style="width:6.9mm"><col style="width:12.1mm">
          <col style="width:6.7mm"><col style="width:6.7mm"><col style="width:12.6mm">
          <col style="width:9.1mm"><col style="width:7.2mm"><col style="width:7.2mm">
          <col style="width:9.3mm"><col style="width:13.3mm"><col style="width:11.7mm">
          <col style="width:11.7mm"><col style="width:9.7mm"><col style="width:11.7mm">
          <col style="width:5.2mm"><col style="width:5.2mm"><col style="width:7.8mm">
          <col style="width:3.9mm"><col style="width:9.6mm"><col style="width:11.9mm">
          <col>
        </colgroup>
        <tr class="bx-r-top">
          <td colspan="2" class="bx-mini">出差地点</td>
          <td colspan="7">${v(esc(topPlace))}</td>
          <td colspan="2">出差事由</td>
          <td colspan="6">${v(esc(topReason))}</td>
          <td colspan="3">往返天数</td>
          <td></td>
          <td class="bx-note-head">说明</td>
        </tr>
        <tr class="bx-r-group">
          <td colspan="3">起</td>
          <td colspan="3">讫</td>
          <td colspan="3">城 市 间<br>交 通 费</td>
          <td colspan="2">住宿费</td>
          <td colspan="2">伙食补助费</td>
          <td colspan="2">市内交通费</td>
          <td colspan="4">交通保险费</td>
          <td colspan="2">订（退）票费</td>
          <td class="bx-note-cell" rowspan="10">请将交通费、住宿费、保险费、订退票费、出差登记单等凭证粘贴在此单背面。</td>
        </tr>
        <tr class="bx-r-sub">
          <td>月</td><td>日</td><td>地点</td>
          <td>月</td><td>日</td><td>地点</td>
          <td>人数</td><td colspan="2">金额</td>
          <td>天数</td><td>金额</td>
          <td>天数</td><td>金额</td>
          <td>天数</td><td>金额</td>
          <td colspan="2">次数</td><td colspan="2">金额</td>
          <td>次数</td><td>金额</td>
        </tr>
        ${rows.join('')}
        <tr class="bx-r-data">
          <td colspan="7" class="bx-subtotal-label">小　　　　计</td>
          <td colspan="2">${v(amt(totalTransport))}</td>
          <td></td><td>${v(amt(totalHotel))}</td>
          <td></td><td>${v(amt(totalMeal))}</td>
          <td>${v(amt(totalDays))}</td><td>${v(amt(totalCity))}</td>
          <td colspan="2"></td><td colspan="2">${v(amt(totalInsurance))}</td>
          <td></td><td>${v(amt(totalTicket))}</td>
        </tr>
        <tr class="bx-r-total">
          <td colspan="2">以　上<br>差旅费</td>
          <td colspan="3">合计（大写）</td>
          <td colspan="7" class="bx-upper">${v(esc(rmbUpper(totalAmount)))}</td>
          <td>预借<br>旅费</td>
          <td colspan="2"></td>
          <td>元</td>
          <td colspan="3">收回<br>借款</td>
          <td></td>
          <td>元</td>
        </tr>
      </table>
      <div class="bx-footer">
        <span>批准人意见:</span>
        <span>报销经手人：${v(esc(form.app.applicant_name))}</span>
      </div>
    </section>
  `
}

function buildPages(type: PrintType, list: TravelApplication[]): string {
  if (type === 'all') return ALL_PRINT_ORDER.map((one) => buildPages(one, list)).join('')
  if (type === 'school-expense' || type === 'school-audit') return renderSchoolForms(type, list, settingsBySchool.value)
  const pages: string[] = []
  if (type === 'approval') pages.push(...approvalPagesHtml(list))
  if (type === 'reimbursement') pages.push(...buildReimbursementForms(list).map((form) => bxFormHtml(form)))
  return `<div class="tv-print-pages">${pages.join('')}</div>`
}

function installTravelPrintPageStyle(layout: FormLayout): () => void {
  const style = document.createElement('style')
  style.id = 'travel-print-page'
  // 两张学校表在自己的样式里声明了具名页 `@page schoolForm`，这里必须一并覆盖，
  // 否则它们不吃这个尺寸。样式挂到 body 末尾而不是 head：学校表那段 <style> 是
  // v-html 插进 body 的，挂 head 会排在它前面、同名 @page 规则打不过它。
  style.textContent = `
@media print {
  @page { size: ${layout.width}mm ${layout.height}mm; margin: 0; }
  @page schoolForm { size: ${layout.width}mm ${layout.height}mm; margin: 0; }
}`
  document.body.appendChild(style)
  return () => style.remove()
}

async function printOneForm(type: SingleFormType, list: TravelApplication[]): Promise<boolean> {
  const layout = printLayouts[type]
  activeType.value = type
  activeLayout.value = layout
  designHeight.value = FORM_DESIGN_SIZE[type].height
  printHtml.value = buildPages(type, list)
  const removeStyle = installTravelPrintPageStyle(layout)
  try {
    // 等 v-html 真的落到 DOM 上再发打印；只等一帧 requestAnimationFrame 不保证 Vue 已经更新。
    await nextTick()
    designHeight.value = await measureDesignHeight(type)
    await nextTick()
    const res = await window.api.print.currentView({
      printerName: travelPrinterName.value || undefined,
      landscape: layout.landscape || undefined,
      scaleFactor: 100
    })
    // print:currentView 失败时是 resolve({ success:false })，不抛异常，必须看返回值，
    // 否则打印机吐张白纸出来、界面上一点提示都没有。
    if (!res.success) {
      ElMessage.error(`${FORM_LABELS[type]}打印失败：` + (res.error || '未知原因'))
      return false
    }
    return true
  } catch (error) {
    ElMessage.error(`${FORM_LABELS[type]}打印失败：` + (error as Error).message)
    return false
  } finally {
    removeStyle()
    printHtml.value = ''
  }
}

async function doPrint(type: PrintType): Promise<void> {
  const list = props.printOnly
    ? (props.rows || [])
    : (selectedRows.value.length ? selectedRows.value : applications.value)
  if (!list.length) {
    ElMessage.warning('没有可打印的差旅申请')
    return
  }
  await loadTravelPrinterOptions()
  await loadPrintLayouts()
  if (!travelPrinterName.value) {
    ElMessage.warning('请先在“打印设置”中选择打印机')
    return
  }
  const types = type === 'all' ? ALL_PRINT_ORDER : [type]
  const done: string[] = []
  for (const one of types) {
    if (!(await printOneForm(one, list))) return
    done.push(FORM_LABELS[one])
  }
  const selectedPrinter = travelPrinters.value.find((printer) => printer.name === travelPrinterName.value)
  const target = selectedPrinter?.displayName || travelPrinterName.value
  ElMessage.success(`已发送到打印机 ${target}：${done.join('、')}`)
}

onMounted(async () => {
  // printOnly 只借打印能力，授权状态和列表都由父页面负责，这里只准备打印参数。
  if (props.printOnly) {
    await Promise.all([loadPrintLayouts(), loadTravelPrinterOptions()])
    return
  }
  await loadStatus()
  await Promise.all([loadPrintLayouts(), loadTravelPrinterOptions()])
  if (status.licensed) await loadList()
})
</script>

<template>
  <div class="travel-page" :class="{ 'travel-print-only': printOnly }">
    <div class="travel-no-print">
      <div class="travel-toolbar">
        <div v-if="!printOnly" class="travel-filters">
          <el-select v-model="filters.status" size="small" class="travel-status" @change="loadList">
            <el-option v-for="opt in statusOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-input v-model="filters.month" size="small" placeholder="月份 YYYY-MM" class="travel-month" clearable />
          <el-input
            v-model="filters.keyword"
            size="small"
            placeholder="编号 / 出差人 / 单位"
            class="travel-keyword"
            clearable
            @keyup.enter="loadList"
          />
          <el-button size="small" type="primary" :loading="loading" @click="loadList">查询</el-button>
        </div>
        <div class="travel-actions">
          <el-button size="small" @click="doPrint('approval')">打印登记单</el-button>
          <el-button size="small" @click="doPrint('reimbursement')">打印报销单</el-button>
          <el-button size="small" @click="doPrint('school-expense')">学校报销单</el-button>
          <el-button size="small" @click="doPrint('school-audit')">财务支出审核监督表</el-button>
          <el-button size="small" type="primary" plain @click="doPrint('all')">全部打印</el-button>
          <el-popover :width="700" trigger="click" placement="bottom-end" @show="openTravelPrintSettings">
            <template #reference>
              <el-button size="small" text>打印设置</el-button>
            </template>
            <div class="travel-print-setting">
              <div class="travel-printer-setting-row">
                <span class="travel-printer-setting-label">打印机</span>
                <el-select
                  v-model="travelPrinterName"
                  size="small"
                  filterable
                  placeholder="请选择打印机"
                  class="travel-printer-select"
                  @change="saveTravelPrinter"
                >
                  <el-option
                    v-for="printer in travelPrinters"
                    :key="printer.name"
                    :label="travelPrinterLabel(printer)"
                    :value="printer.name"
                  />
                </el-select>
                <el-button size="small" text @click="loadTravelPrinterOptions(true)">刷新</el-button>
              </div>
              <div class="travel-config-tip">
                打印机选择后会自动保存，下次打开继续使用。四张单据都是印刷好的，所以套打默认开着：只打填写的内容，表格线、标题和固定文字不打。
                版面会拉满填写的纸张尺寸，缩放填 100 就是拉满的结果，对不准时在这个基础上加减，位置用偏移调。
                应用会直接按表里的实际纸张尺寸提交打印任务，通常不需要预先在 Windows 建自定义纸张；只有个别驱动不接受应用尺寸时再作为兼容设置。
                「转 90°」平时不要开，只有打出来真被旋转了才开。
              </div>
              <table class="travel-print-grid">
                <thead>
                  <tr><th>单据</th><th>套打</th><th>纸宽 mm</th><th>纸高 mm</th><th>左右 mm</th><th>上下 mm</th><th>缩放 %</th><th>转 90°</th></tr>
                </thead>
                <tbody>
                  <tr v-for="type in ALL_PRINT_ORDER" :key="type">
                    <td>{{ FORM_LABELS[type] }}</td>
                    <td><el-switch v-model="printLayouts[type].overprint" size="small" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].width" size="small" :min="50" :max="420" :step="1" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].height" size="small" :min="50" :max="420" :step="1" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].offsetX" size="small" :min="-50" :max="50" :step="0.5" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].offsetY" size="small" :min="-50" :max="50" :step="0.5" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].scale" size="small" :min="30" :max="200" :step="1" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-switch v-model="printLayouts[type].landscape" size="small" @change="savePrintLayouts" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </el-popover>
          <el-button v-if="!printOnly" size="small" text :loading="testing" @click="testConnection">检测连接</el-button>
        </div>
      </div>

      <el-alert
        v-if="!printOnly && !status.licensed"
        type="warning"
        show-icon
        :closable="false"
        title="未检测到有效授权"
        description="差旅报账凭工资报账授权自动读取本校数据。请先在「授权」页激活工资报账授权，无需单独填写令牌。"
        class="travel-alert"
      />

      <el-table
        v-if="!printOnly"
        :data="applications"
        size="small"
        border
        height="100%"
        class="travel-table"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="42" />
        <el-table-column prop="application_no" label="申请编号" width="150" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTagType(row.status)">
              {{ statusLabels[row.status] || row.status }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="applicant_name" label="出差人" width="90" />
        <el-table-column prop="school_name" label="学校/单位" min-width="160" show-overflow-tooltip />
        <el-table-column label="行程" width="130">
          <template #default="{ row }">{{ dateRange(row) }}</template>
        </el-table-column>
        <el-table-column label="天数" width="70" align="right">
          <template #default="{ row }">{{ yuan(row.total_days) }}</template>
        </el-table-column>
        <el-table-column label="金额" width="100" align="right">
          <template #default="{ row }">{{ yuan(row.total_amount) }}</template>
        </el-table-column>
        <el-table-column prop="batch_no" label="报账批次" width="130" show-overflow-tooltip />
        <el-table-column label="登记时间" width="150">
          <template #default="{ row }">{{ (row.created_at || '').slice(0, 16) }}</template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 打印内容：屏幕隐藏，仅打印时可见 -->
    <div
      ref="printRootRef"
      class="travel-print-root"
      :class="{ 'tv-overprint': activeLayout.overprint }"
      :style="printRootStyle"
      v-html="printHtml"
    ></div>
  </div>
</template>

<style scoped>
/* printOnly 时这个组件只是父页面工具栏里的一组按钮：三层包装都退出布局，
   让 .travel-actions 直接排进父工具栏，不带自己的页面留白和高度。 */
.travel-page.travel-print-only,
.travel-page.travel-print-only .travel-no-print,
.travel-page.travel-print-only .travel-toolbar {
  display: contents;
}

.travel-page {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  height: 100%;
}

.travel-no-print {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.travel-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
}

.travel-filters,
.travel-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}

.travel-status { width: 150px; }
.travel-month { width: 130px; }
.travel-keyword { width: 190px; }
.travel-batch { width: 150px; }

.travel-alert { margin-bottom: 10px; }

.travel-table {
  flex: 1;
  min-height: 0;
}

.travel-config-tip {
  font-size: 12px;
  color: var(--text-2, #888);
}

.travel-printer-setting-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.travel-printer-setting-label {
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
}

.travel-printer-select {
  flex: 1;
  min-width: 0;
}

/* 打印内容在屏幕上隐藏 */
.travel-print-root {
  display: none;
}

/* 量版面自然高度用的临时状态：挪到屏幕外、放开高度限制，
   宽度仍照版面自然宽度，否则量出来的高度不作数。用完立即移除。 */
.travel-print-root.tv-measuring {
  display: block !important;
  position: fixed;
  left: -10000px;
  top: 0;
  visibility: hidden;
  pointer-events: none;
}

.travel-print-root.tv-measuring :deep(.print-page) {
  height: auto !important;
}

/* 发票登记、已报发票两个页面都是被工作区静态 import 进来的，
   它们那句 @media print { :global(body *) { visibility: hidden } } 一直在文档样式里，
   只放行自己的 .reimburse-print-root。差旅这边以前只把自己 display:block，
   整张纸仍然是隐形的——票据打印机吃一张纸、什么都没打就吐出来。
   这里沿用同一套 visibility + 绝对定位的写法，顺便把打印根从
   .travel-page（height:100%）这个定高容器里拉出来贴到纸张原点，避免被裁掉。 */
@media print {
  :global(body *) {
    visibility: hidden !important;
  }
  /* 打印内容是 v-html 塞进来的，没有 scoped 的 data-v 属性，
     写 `.travel-print-root *` 会被编译成 `*[data-v-xxx]` 而选不中，必须 :deep()。 */
  .travel-print-root,
  .travel-print-root :deep(*) {
    visibility: visible !important;
  }
  .travel-print-root {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    display: block !important;
    color: #000;
    background: #fff;
  }
  .travel-no-print {
    display: none !important;
  }

  /* 纸张尺寸和偏移都由「打印设置」按单据给，屏幕上用不到。 */
  .travel-print-root :deep(.print-page) {
    width: var(--tv-page-w, 210mm);
    height: var(--tv-page-h, 296mm);
  }
  /* 先按纸面毫米平移，再整体缩到单据大小；transform-origin 固定左上，
     这样偏移量始终是纸面上的毫米数，不会被缩放放大。 */
  .travel-print-root :deep(.print-page),
  .travel-print-root :deep(.school-form) {
    transform: translate(var(--tv-offset-x, 0mm), var(--tv-offset-y, 0mm)) scale(var(--tv-scale-x, 1), var(--tv-scale-y, 1));
    transform-origin: top left;
  }

  /* 套打：单据是印刷好的，整页先藏起来，只放行包了 .tv-v 的填写内容。
     用 visibility 而不是 display —— 表格线和固定文字虽然不打，但仍然占位，
     值才会落在印刷单据上原来那个格子里，版面几何一点不动。 */
  .travel-print-root.tv-overprint :deep(*) {
    visibility: hidden !important;
  }
  .travel-print-root.tv-overprint :deep(.tv-v) {
    visibility: visible !important;
  }
}

.travel-print-setting {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.travel-print-grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.travel-print-grid th,
.travel-print-grid td {
  padding: 3px 4px;
  text-align: center;
  white-space: nowrap;
}

.travel-print-grid th {
  font-weight: 600;
  color: var(--text-2, #888);
}

.travel-print-grid td:first-child {
  text-align: left;
}

.travel-print-grid :deep(.el-input-number) {
  width: 78px;
}

/* ===== 打印版式（对齐沭阳县纸质模板，与差旅系统 print 页同一套类名）===== */
.travel-print-root :deep(.tv-print-pages) {
  display: block;
}

.travel-print-root :deep(.print-page) {
  width: var(--tv-page-w, 210mm);
  height: var(--tv-page-h, 296mm);
  background: #fff;
  color: #000;
  page-break-after: always;
  box-sizing: border-box;
  font-family: "SimSun", "宋体", "NSimSun", "Songti SC", serif;
}

/* ----- 出差审批单：一页上下两联 ----- */

.travel-print-root :deep(.sp-half) {
  height: 148mm;
  padding: 16mm 13.5mm 0 30mm;
  box-sizing: border-box;
  overflow: hidden;
}

.travel-print-root :deep(.sp-title) {
  text-align: center;
  font-size: 22pt;
  font-weight: 700;
  line-height: 1.1;
  margin-bottom: 11mm;
}

.travel-print-root :deep(.sp-table) {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 11pt;
}

.travel-print-root :deep(.sp-table td) {
  border: 1px solid #000;
  padding: 0.5mm 1.5mm;
  vertical-align: middle;
  overflow: hidden;
  white-space: normal;
}

.travel-print-root :deep(.sp-label) { text-align: center; }
.travel-print-root :deep(.sp-center) { text-align: center; }
.travel-print-root :deep(.sp-reason) { line-height: 1.4; font-size: 10pt; padding: 1mm 2mm; }

.travel-print-root :deep(.sp-r-head td) { height: 8mm; }
.travel-print-root :deep(.sp-r-route td) { height: 7.9mm; }
.travel-print-root :deep(.sp-r-time td) { height: 9.6mm; }
.travel-print-root :deep(.sp-r-approve td) { height: 13.1mm; }
.travel-print-root :deep(.sp-r-remark td) { height: 9.4mm; }

.travel-print-root :deep(.sp-agree) { margin-left: 6mm; }
.travel-print-root :deep(.sp-signer) { margin-left: 10mm; }
.travel-print-root :deep(.sp-approve-date) { float: right; margin-right: 8mm; }

.travel-print-root :deep(.sp-sign) {
  display: flex;
  margin-top: 3mm;
  font-size: 11pt;
}
.travel-print-root :deep(.sp-sign span:first-child) { width: 97mm; }
.travel-print-root :deep(.sp-footnote) { margin-top: 7mm; font-size: 10.5pt; }

/* ----- 差旅费报销单：一页一张，最多 6 行明细 ----- */

.travel-print-root :deep(.bx-page) { padding: 13mm 0 0 6mm; }

.travel-print-root :deep(.bx-title) {
  width: 193.2mm;
  text-align: center;
  font-size: 24pt;
  font-weight: 700;
  letter-spacing: 1em;
  text-indent: 1em;
  line-height: 1.05;
}

.travel-print-root :deep(.bx-info) {
  display: flex;
  align-items: baseline;
  width: 193.2mm;
  margin: 4.5mm 0 1.8mm;
  font-size: 11pt;
}
.travel-print-root :deep(.bx-info-name) { width: 79mm; }
.travel-print-root :deep(.bx-info-date) { width: 78mm; }
.travel-print-root :deep(.bx-info-attach) { margin-left: auto; }

.travel-print-root :deep(.bx-table) {
  border-collapse: collapse;
  table-layout: fixed;
  width: 193.2mm;
  font-size: 10.5pt;
}

.travel-print-root :deep(.bx-table td) {
  border: 1px solid #000;
  text-align: center;
  vertical-align: middle;
  padding: 0.3mm 0.5mm;
  overflow: hidden;
  line-height: 1.25;
}

.travel-print-root :deep(.bx-r-top td) { height: 7.4mm; }
.travel-print-root :deep(.bx-r-group td) { height: 10.6mm; }
.travel-print-root :deep(.bx-r-sub td) { height: 7.4mm; }
.travel-print-root :deep(.bx-r-data td) { height: 7.4mm; }
.travel-print-root :deep(.bx-r-total td) { height: 12.4mm; }

.travel-print-root :deep(.bx-note-head) { font-size: 9.5pt; white-space: nowrap; }
.travel-print-root :deep(.bx-mini) { font-size: 8.5pt; white-space: nowrap; letter-spacing: -0.02em; }

.travel-print-root :deep(.bx-note-cell) {
  writing-mode: vertical-rl;
  font-size: 9pt;
  padding: 2mm 0.8mm;
  letter-spacing: 0.15em;
  line-height: 1.55;
  text-align: start;
}

.travel-print-root :deep(.bx-upper) { letter-spacing: 0.1em; }

.travel-print-root :deep(.bx-footer) {
  display: flex;
  width: 193.2mm;
  margin-top: 2mm;
  font-size: 11pt;
}
.travel-print-root :deep(.bx-footer span:first-child) {
  width: 134mm;
  padding-left: 2mm;
  box-sizing: border-box;
}
</style>