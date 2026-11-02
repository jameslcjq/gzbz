<script setup lang="ts">
import { renderSchoolForms, travelDateParts } from '@shared/travelSchoolForms'
import TravelTemplateEditor from './TravelTemplateEditor.vue'
import { applyTravelTemplate, emptyTravelTemplates, parseTravelTemplates, travelTemplateSample, type TravelTemplates } from './travelTemplateLayout'
// 转义、套打值包装、人民币大写与两张学校样表共用一份实现；
// 金额格式各留各的：这里要"整数不带小数位"对齐印刷格子，学校样表要两位小数。
import {
  escapeFormHtml as esc,
  lastPlaceSegment,
  printedAmount as amt,
  printedValue as v,
  printedValueAt as vAt,
  printedValueFit as vFit,
  rmbUpper,
  toFiniteNumber as numVal
} from '@shared/travelFormPrimitives'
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
// paper：'sheet' = 按单据实际尺寸提交打印任务（针打/能自定义纸张的机器）；
//        'a4'    = 按 A4 纵向提交，单据内容整体转 90° 贴在页面左上角。
// A4 模式是为激光打印机准备的：不用在 Windows 里建自定义纸张，选 A4 就行。
// 单据宽 230mm 超过 A4 纵向的 210mm，所以纵向送纸时内容必须转 90° 才放得下 ——
// 这也正是「单据纵向放进打印机」的物理含义：短边先进。
// 思路取自 stcw 的凭证打印（voucher-paper / a4-top-left 两种模式）。
type FormPaper = 'sheet' | 'a4'
type FormLayout = { overprint: boolean; landscape: boolean; paper: FormPaper; width: number; height: number; offsetX: number; offsetY: number; scale: number }

const A4_WIDTH_MM = 210
const A4_HEIGHT_MM = 297

const TRAVEL_PRINT_LAYOUT_KEY = 'reimbursement.print.travel.layout'
const TRAVEL_PRINT_PRINTER_KEY = 'reimbursement.print.travel.printer'
const TRAVEL_PRINT_FORMS_KEY = 'reimbursement.print.travel.forms'

// 启用哪几种单据。多数学校只用出差登记单 + 差旅费报销单，两张学校表是另一部分学校才有的，
// 所以默认只开这两张：工具栏只出这两个按钮，「全部打印」也只打这两张。
// 要用学校报销单 / 财务支出审核监督表的，在「打印设置」里勾上即可。本机一份设置。
const DEFAULT_ENABLED_FORMS: SingleFormType[] = ['approval', 'reimbursement']
const enabledForms = ref<SingleFormType[]>([...DEFAULT_ENABLED_FORMS])

// 按工具栏固定顺序输出，别跟着用户勾选的先后次序跑。
const activeForms = computed(() => ALL_PRINT_ORDER.filter((type) => enabledForms.value.includes(type)))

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
  } else {
    // 读不到就退回默认打印机，界面上看不出任何异常 —— 这正是「打印机键没登记进
    // 允许清单」那个 bug 一直没被发现的原因：只有保存时才报错。读失败也要出声。
    ElMessage.error('读取差旅打印机设置失败：' + settingRes.error)
  }
  if (!travelPrinterName.value) {
    travelPrinterName.value = travelPrinters.value.find((printer) => printer.isDefault)?.name || ''
  }
  travelPrinterLoaded.value = true
}

async function loadEnabledForms(): Promise<void> {
  const res = await window.api.settings.get(TRAVEL_PRINT_FORMS_KEY)
  if (!res.success) {
    ElMessage.error('读取启用单据设置失败：' + res.error)
    return
  }
  const raw = String(res.data || '').trim()
  if (!raw) return
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return
    const valid = ALL_PRINT_ORDER.filter((type) => parsed.includes(type))
    // 一张都不留会让工具栏变空、没法自救，这种存量值按默认处理。
    enabledForms.value = valid.length ? valid : [...DEFAULT_ENABLED_FORMS]
  } catch {
    // 值坏了就按默认走，不打断打印。
  }
}

async function saveEnabledForms(): Promise<void> {
  if (!enabledForms.value.length) {
    // 全取消会让工具栏一个按钮都没有，退不回来。至少留一张。
    enabledForms.value = [...DEFAULT_ENABLED_FORMS]
    ElMessage.warning('至少要启用一种单据，已恢复为默认的两张')
  }
  const res = await window.api.settings.set(TRAVEL_PRINT_FORMS_KEY, JSON.stringify(activeForms.value))
  if (!res.success) ElMessage.error('保存启用单据失败：' + res.error)
}

async function saveTravelPrinter(): Promise<void> {
  const res = await window.api.settings.set(TRAVEL_PRINT_PRINTER_KEY, travelPrinterName.value || '')
  if (!res.success) ElMessage.error('保存差旅打印机失败：' + res.error)
}

// 打印设置面板的开关自己控。
// el-select 的下拉默认 teleport 到 body，点里面的选项会被 popover
// 当成「点了外面」而收起 —— 每选一项面板就消失一次，得重新点开。
// 两个 select 都改成 :teleported=false 就地渲染，就不算外面了。
const printSettingsVisible = ref(false)

async function openTravelPrintSettings(): Promise<void> {
  await Promise.all([loadPrintLayouts(), loadTravelPrinterOptions(true), loadEnabledForms()])
}

// 值本来就是改一项存一项（误点外面也不会丢），
// 这个按钮再整体存一次并把面板收起。
async function savePrintSettingsAndClose(): Promise<void> {
  await Promise.all([savePrintLayouts(), saveEnabledForms(), saveTravelPrinter()])
  printSettingsVisible.value = false
  ElMessage.success('打印设置已保存')
}

// **版面尺寸就是纸面尺寸：四张单据都按实际单据的毫米数排版，打印时不缩放。**
//
// 以前版面按 A4 自然尺寸排（登记单 210×148、报销单 210×130、学校表 267×162），
// 打印时用 CSS transform 横竖分别拉到单据尺寸。代价是字形被非等比缩放：
// 字号落在非整数的设备点行上，hinting 和 stem snapping 失效，横笔画随机丢失，
// 在票据打印机（针打）上打出来像断针 —— 同一台机器打报销凭证（按 230×132 真尺寸
// 排版、只平移不缩放）却是清楚的，差别就在这里。
//
// 所以整套版面改成直接按纸面毫米排：下面打印样式里每一个 mm 都是纸上量得到的毫米，
// effectiveScales 在默认参数下返回 1，不产生任何 transform 缩放。
const FORM_NATIVE_SIZE: Record<SingleFormType, { width: number; height: number }> = {
  approval: { width: 230, height: 140 },
  reimbursement: { width: 230, height: 140 },
  'school-expense': { width: 225, height: 135 },
  'school-audit': { width: 225, height: 135 }
}

// 实际单据尺寸（用户量的）：出差登记单、差旅费报销单 230×140；学校报销单、财务支出审核监督表 225×135。
// 四张单据都是印刷好的，所以套打默认就开着——正常用法就是只把登记内容打上去。
// landscape 默认关：纸张尺寸本身就是横的（宽>高），@page 已经把版面摆成横向，
// 报账凭证那张 230×132 就是这么打通的，同一台机器同一类纸，照抄即可。
// 只有实际打出来被转了 90 度时才需要打开它。
// 整体偏移的默认值按实际打样定：登记单左上各挪 5mm，报销单上移 1cm，
// 学校报销单下移 1cm，审核监督表不动（它只有字段级微调）。
// 负数向左/向上。已经在「打印设置」里存过值的，存的那份优先。
// 这些值是一轮轮对着实际单据打样调出来的，累计结果，不是一次拍定的。
// 负数向左/向上。注意：这是**默认值**，「打印设置」里存过偏移的机器以存的为准。
const DEFAULT_OFFSET: Record<SingleFormType, { x: number; y: number }> = {
  approval: { x: -5, y: -5 },
  reimbursement: { x: 18, y: 18 },
  'school-expense': { x: 2, y: 15 },
  'school-audit': { x: 40, y: 10 }
}

function defaultLayout(type: SingleFormType): FormLayout {
  return {
    overprint: true,
    landscape: false,
    // 默认仍按单据纸走（现在两台机器就是这么用的）；激光打印机在打印设置里改成 A4。
    paper: 'sheet',
    // 纸张尺寸直接取版面尺寸 —— 两者本来就是同一个数，分开写迟早会分岔，
    // 而一旦分岔 effectiveScales 就不再返回 1，缩放会悄悄回来。
    width: FORM_NATIVE_SIZE[type].width,
    height: FORM_NATIVE_SIZE[type].height,
    offsetX: DEFAULT_OFFSET[type].x,
    offsetY: DEFAULT_OFFSET[type].y,
    scale: 100
  }
}

/**
 * 打印缩放比。**默认参数下横竖都精确等于 1，不产生任何缩放** —— 版面已经是纸面尺寸。
 *
 * 只有用户在「打印设置」里改了纸张尺寸或缩放百分比，才会退回旧的拉伸做法。
 * 那是用户自己要的变形：纸真的换了尺寸，格线位置只能靠拉伸去凑。
 * 但要知道代价——一旦不是 1，字形又会被非等比缩放，针打上就会开始掉笔画。
 * 所以这两个输入框的默认值必须保持原样，不要拿它们做日常微调，
 * 日常对位用左右/上下偏移（平移不影响字形渲染）。
 */
function effectiveScales(type: SingleFormType, layout: FormLayout): { x: number; y: number } {
  const native = FORM_NATIVE_SIZE[type]
  const manual = (layout.scale || 100) / 100
  return {
    x: (layout.width / native.width) * manual,
    y: (layout.height / native.height) * manual
  }
}

const printLayouts = reactive<Record<SingleFormType, FormLayout>>({
  approval: defaultLayout('approval'),
  reimbursement: defaultLayout('reimbursement'),
  'school-expense': defaultLayout('school-expense'),
  'school-audit': defaultLayout('school-audit')
})
const printLayoutsLoaded = ref(false)
const fieldTemplates = ref(emptyTravelTemplates())
const templateEditorVisible = ref(false)
const activeLayout = ref<FormLayout>(defaultLayout('approval'))

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, num))
}

/**
 * 默认偏移的版本号。DEFAULT_OFFSET 一改就把它加 1。
 *
 * 存档里的 offsetX/offsetY 优先于默认值，这本来是对的 —— 用户自己调过的不能被覆盖。
 * 但代价是：新装或升级后，代码里调好的默认偏移会被一份「全是 0」的旧存档挡住，
 * 现象就是「改了默认值一点效果都没有」。实际就这么踩过：库里四张单据的偏移都是 0，
 * 连着几轮改 DEFAULT_OFFSET 一次都没生效。
 * 所以存档记下它是按哪一版默认值存的：版本对不上就说明默认值在这之后改过，
 * 这一次以新默认值为准，之后用户再调再存，版本对齐，就不会被覆盖了。
 */
const DEFAULT_OFFSET_VERSION = 7

async function loadPrintLayouts(force = false): Promise<void> {
  if (printLayoutsLoaded.value && !force) return
  const res = await window.api.settings.get(TRAVEL_PRINT_LAYOUT_KEY)
  if (!res.success) throw new Error('读取差旅打印设置失败：' + res.error)
  if (!res.data) { fieldTemplates.value = emptyTravelTemplates(); printLayoutsLoaded.value = true; return }
  let saved: Partial<Record<SingleFormType, Partial<FormLayout>>> & { offsetVersion?: number; fieldTemplates?: unknown } = {}
  try {
    saved = JSON.parse(String(res.data)) || {}
  } catch {
    throw new Error('差旅打印设置不是有效的 JSON，请保留原配置并联系维护人员')
  }
  fieldTemplates.value = parseTravelTemplates(saved.fieldTemplates)
  // 存档比当前默认值旧：这一次的偏移用新默认值，其余（纸张、尺寸、缩放）仍用存档的。
  const useDefaultOffset = Number(saved.offsetVersion || 0) !== DEFAULT_OFFSET_VERSION
  for (const type of ALL_PRINT_ORDER) {
    const one = saved[type]
    if (!one) continue
    const base = defaultLayout(type)
    printLayouts[type] = {
      // 存过的设置里没有这两个字段时按默认走：套打开、方向不额外旋转。
      overprint: one.overprint !== false,
      landscape: one.landscape === true,
      paper: one.paper === 'a4' ? 'a4' : 'sheet',
      width: clampNumber(one.width, base.width, 50, 420),
      height: clampNumber(one.height, base.height, 50, 420),
      // 缺字段时退回这张单据的默认偏移，不要退回 0 —— 默认值本身就是实测出来的。
      offsetX: useDefaultOffset ? base.offsetX : clampNumber(one.offsetX, base.offsetX, -50, 50),
      offsetY: useDefaultOffset ? base.offsetY : clampNumber(one.offsetY, base.offsetY, -50, 50),
      scale: clampNumber(one.scale, 100, 30, 200)
    }
  }
  printLayoutsLoaded.value = true
}

async function savePrintLayouts(): Promise<void> {
  // 带上版本号：存下来的就是「按这一版默认值调过的」，下次不会再被默认值顶掉。
  const payload = { ...printLayouts, offsetVersion: DEFAULT_OFFSET_VERSION }
  try {
    const current = await window.api.settings.get(TRAVEL_PRINT_LAYOUT_KEY)
    if (!current.success) throw new Error(current.error || '无法读取打印设置')
    const latest = current.data ? JSON.parse(String(current.data)) : {}
    const templates = parseTravelTemplates(latest.fieldTemplates)
    const res = await window.api.settings.set(TRAVEL_PRINT_LAYOUT_KEY, JSON.stringify({ ...latest, ...payload, fieldTemplates: templates }))
    if (!res.success) throw new Error(res.error || '无法保存打印设置')
    fieldTemplates.value = templates
  } catch (error) { ElMessage.error('保存打印设置失败：' + (error instanceof Error ? error.message : String(error))) }
}

async function openTemplateEditor(): Promise<void> {
  try {
    await loadPrintLayouts(true)
    templateEditorVisible.value = true
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : String(error)) }
}

async function saveFieldTemplates(templates: TravelTemplates): Promise<void> {
  const validated = parseTravelTemplates(templates)
  const current = await window.api.settings.get(TRAVEL_PRINT_LAYOUT_KEY)
  if (!current.success) throw new Error(current.error || '无法读取打印设置')
  const latest = current.data ? JSON.parse(String(current.data)) : {}
  if (JSON.stringify(parseTravelTemplates(latest.fieldTemplates)) !== JSON.stringify(fieldTemplates.value)) {
    throw new Error('模板已在其他窗口修改，请关闭并重新打开编辑器后再调整')
  }
  // 只合并模板部分，保留最新的纸型、打印偏移以及其他已存布局参数。
  const result = await window.api.settings.set(TRAVEL_PRINT_LAYOUT_KEY, JSON.stringify({ ...latest, fieldTemplates: validated }))
  if (!result.success) throw new Error(result.error || '保存模板失败')
  fieldTemplates.value = validated
}

const TEMPLATE_SAMPLE_SETTINGS: Record<string, TravelSchoolSettings> = { '-1': { unitName: '示例学校', reimbursementSubject: '差旅费' } }
function templatePreviewHtml(type: SingleFormType): string {
  const root = printRootRef.value
  if (!root) throw new Error('打印区域尚未就绪')
  const shell = root.cloneNode(false) as HTMLElement
  shell.className = 'travel-print-root'
  shell.style.setProperty('--tv-page-w', `${FORM_NATIVE_SIZE[type].width}mm`)
  shell.style.setProperty('--tv-page-h', `${FORM_NATIVE_SIZE[type].height}mm`)
  shell.innerHTML = buildPages(type, [travelTemplateSample()], TEMPLATE_SAMPLE_SETTINGS)
  return shell.outerHTML
}

async function printTemplateSample(type: SingleFormType, templates: TravelTemplates): Promise<void> {
  if (printing) throw new Error('已有打印任务，请稍后试打')
  printing = true
  try {
    await loadTravelPrinterOptions()
    if (!travelPrinterName.value) throw new Error('请先在打印设置中选择打印机')
    if (await printOneForm(type, [travelTemplateSample()], templates, true)) ElMessage.success('虚构示例已发送到打印机，请核对纸面位置')
  } finally { printing = false }
}

// 屏幕上用不上，但打印时要把纸张尺寸和偏移送给 CSS。
const activeType = ref<SingleFormType>('approval')
const printRootRef = ref<HTMLElement | null>(null)

// 版面高度一旦偏离纸高，套打就会整体错行。以前的做法是打印前实测、再按比例把整页
// 纵向拉到纸高 —— 错行是不会错了，但那个拉伸正是针打掉笔画的根源，所以拉伸取消了。
// 测量本身保留：行数、字号、行高改动会让自然高度漂移，这是当年手算错过一次才加的保护。
// 现在测出来只做告警，不再改变输出 —— 出现告警就去调行高，别去调缩放。
const LAYOUT_DRIFT_TOLERANCE_MM = 0.8

async function warnIfLayoutDrifts(type: SingleFormType): Promise<void> {
  const root = printRootRef.value
  if (!root) return
  root.classList.add('tv-measuring')
  await nextTick()
  const el = root.querySelector('.print-page, .school-form') as HTMLElement | null
  // 量**内容最低点**，不是 scrollHeight —— scrollHeight 含下内边距，
  // 而内边距溢出纸面是不打印也不裁到任何东西的，拿它报警就是误报。
  // 真正要盯的是「最后一行内容会不会被纸边切掉」。
  let px = 0
  if (el) {
    const top = el.getBoundingClientRect().top
    el.querySelectorAll('*').forEach((node) => {
      const bottom = node.getBoundingClientRect().bottom - top
      if (bottom > px) px = bottom
    })
  }
  root.classList.remove('tv-measuring')
  const mm = px * 25.4 / 96
  if (mm <= 10) return
  const expected = FORM_NATIVE_SIZE[type].height
  const overflow = mm - expected
  // 只在**超出纸面**时报警。内容没铺满纸不是毛病（末尾那行说明文字本来就离纸边有距离），
  // 双向报警会天天误报，误报多了就没人看了。超出才是真出事：纸边会切掉最后几行。
  if (overflow > LAYOUT_DRIFT_TOLERANCE_MM) {
    console.warn(
      `[套打] ${FORM_LABELS[type]}的内容最低点在 ${mm.toFixed(2)}mm，已超出纸高 ${expected}mm ` +
      `${overflow.toFixed(2)}mm，纸边会切掉这部分。请调行高把它收回纸内，` +
      `不要用缩放去凑——缩放会让针打掉笔画。`
    )
  }
}

const printRootStyle = computed(() => {
  const native = FORM_NATIVE_SIZE[activeType.value]
  const scales = effectiveScales(activeType.value, activeLayout.value)
  return {
    // 版面盒子直接就是纸面尺寸，不再有「自然尺寸 → 纸面尺寸」这一步。
    '--tv-page-w': `${native.width}mm`,
    '--tv-page-h': `${native.height}mm`,
    '--tv-offset-x': `${activeLayout.value.offsetX}mm`,
    '--tv-offset-y': `${activeLayout.value.offsetY}mm`,
    '--tv-scale-x': String(scales.x),
    '--tv-scale-y': String(scales.y),
    // A4 纵向套打：内容整体顺时针转 90°。绕左上角转完之后内容跑到页面左边外侧，
    // 再右移一个「单据高度」推回页面内，于是它在 A4 上占 高×宽 = 140×230。
    '--tv-rotate': activeLayout.value.paper === 'a4' ? '90deg' : '0deg',
    '--tv-rotate-shift': activeLayout.value.paper === 'a4' ? `${activeLayout.value.height}mm` : '0mm'
  }
})

// 这个组件只做一件事：把父页面勾中的行渲染成四种单据并打印。
// 它以前还带一套自己的筛选、列表和授权提示（「查看全部单据」抽屉里那一套），
// 而主界面本来就能按未报账/已报账/全部筛选 —— 重复的那一套连同抽屉一起删了。
const props = defineProps<{
  rows?: TravelApplication[]
  schoolSettings?: Record<string, TravelSchoolSettings>
}>()

const printHtml = ref('')

// 学校设置一律用父页面传进来的那份，本组件不拉数据。
// 曾经这里有两个来源（自己拉的 / 父页面传的），两张学校表漏走了判断，
// 于是从工具栏打印时「报销内容（按照会计科目分类）」是空白。现在只剩一个来源。
function schoolSettingsSource(): Record<string, TravelSchoolSettings> {
  return props.schoolSettings || {}
}

function settingsFor(app: TravelApplication): TravelSchoolSettings {
  const source = schoolSettingsSource()
  return (app.school_id != null && source[String(app.school_id)]) || {}
}

// ===== 打印：版式对齐沭阳县纸质模板（与差旅系统 print 页一致）。
// 审批单一页上下两联；报销单同一学校同一出差人合并，每张最多 6 行明细，超出自动分单。
// 差旅费报销单一页最多 6 行明细，学校报销单一页最多 4 行 —— 两张表是配套的，
// 同一个人同一次报销要页页对得上。所以启用了学校报销单就一律按 4 行切，
// 取两者里小的那个；不启用学校报销单才用满 6 行。
const BX_LINES_FULL = 6
const SCHOOL_LINES_PER_PAGE = 4
const linesPerPage = computed(() =>
  activeForms.value.includes('school-expense') ? SCHOOL_LINES_PER_PAGE : BX_LINES_FULL
)
const MAX_SP_ROUTES = 4

type TripLine = TravelApplication['lines'][number]
type BxEntry = { app: TravelApplication; line: TripLine }
type BxForm = { app: TravelApplication; entries: BxEntry[] }

/**
 * 出差人数：整单一个。纸上表头本来就有「人数」这一栏（和金额并排的那格），
 * 以前数据行写死成 1，多人出差时单据上永远只显示 1 人。
 * 老登记没有这个字段，读不到按 1 人兜底——和 hotel_nights 同一路子。
 */
function travelerCountOf(app: TravelApplication): number {
  const value = Math.round(Number(app?.traveler_count))
  return Number.isFinite(value) && value >= 1 ? value : 1
}




function datePartsOf(value?: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''))
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

// 填报日期按年月日拆开：纸上「年」「月」「日」已经印好，只打数字。
function todayParts(): { y: number; m: number; d: number } {
  const d = new Date()
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }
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
  // R-GZ-20261015-18：登记单取全部行程的最晚结束日，不能只取最后一段的出发日。
  const endDates = lines.map(line => travelDateParts(line.travel_date, line.days).end.join('-')).sort()
  const fp = datePartsOf(first?.travel_date)
  const lp = datePartsOf(endDates.at(-1)) || fp
  const purposes = [...new Set(lines.map((l) => String(l.purpose || '').trim()).filter(Boolean))]
  const applyParts = datePartsOf(first?.travel_date) || datePartsOf(app.submitted_at || app.created_at)
  const routes = approvalRouteRows(lines)
  // 出差地点整列向右 1cm、向上 1cm。版面就是纸面，写的就是纸上的毫米，不再换算。
  const routeCell = (line: TripLine | null): string =>
    line
      ? `${vFit(lastPlaceSegment(line.start_place), SP_FIT.place, 9.93, { dx: 8.95, dy: -8.03 })} 至 ${vFit(lastPlaceSegment(line.end_place), SP_FIT.place, 9.93, { dx: 8.95, dy: -8.03 })}`
      : '至'
  return `
    <div class="sp-half">
      <div class="sp-title">${esc((settings.approvalTitle || '出差登记单').replace(/审批/g, '登记'))}</div>
      <table class="sp-table">
        <colgroup>
          <col style="width:27.71mm"><col style="width:66.81mm"><col style="width:36.91mm"><col>
        </colgroup>
        <tr class="sp-r-head">
          <td class="sp-label">工作单位</td>
          <td>${vFit(app.unit_name, SP_FIT.unit, 9.93, { dx: 5.48 })}</td>
          <td class="sp-label">出差人</td>
          <td class="sp-center">${v(esc(app.applicant_name))}</td>
        </tr>
        <tr class="sp-r-route">
          <td class="sp-label" rowspan="4">出差地点</td>
          <td class="sp-center">${routeCell(routes[0])}</td>
          <td class="sp-label" rowspan="4">出差事由</td>
          <td class="sp-reason" rowspan="4">${vFit(joinShortList(purposes), SP_FIT.reason, 9.46, { dx: 10.95 })}</td>
        </tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[1])}</td></tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[2])}</td></tr>
        <tr class="sp-r-route"><td class="sp-center">${routeCell(routes[3])}</td></tr>
        <tr class="sp-r-time">
          <td class="sp-label">出差时间</td>
          <td class="sp-center">自 ${vAt(fp ? fp.m : '', 8.95, -2)} 月 ${vAt(fp ? fp.d : '', 8.95, -2)} 日 至 ${vAt(lp ? lp.m : '', 8.95, -2)}月${vAt(lp ? lp.d : '', 8.95, -2)}日</td>
          <td class="sp-label">拟乘坐的<br>交通工具</td>
          <td class="sp-center">${vFit(app.transport || settings.defaultTransport || '', SP_FIT.transport, 9.93)}</td>
        </tr>
        <tr class="sp-r-approve">
          <td class="sp-label">登记备注</td>
          <td colspan="3">
            <!-- 「同意」不打印，纸面留白。 -->
            <span class="sp-agree"></span>
            <span class="sp-signer">登记人（签字）</span>
            <!-- 审批意见这一栏的日期不打，留空由签字人手填。 -->
            <span class="sp-approve-date"></span>
          </td>
        </tr>
        <tr class="sp-r-remark">
          <td class="sp-label">备　　注</td>
          <td colspan="3">${vFit(app.remark || '', SP_FIT.remark, 9.93)}</td>
        </tr>
      </table>
      <div class="sp-sign">
        <!-- 申请人不打印，留空手签：这一栏是本人签字栏，打上去就失去签字的意义。
             「申请人：」三个字纸上已经印好，这里只占位、不输出内容。 -->
        <span>申请人：</span>
        <!-- 「年」「月」「日」纸上已经印好了，只把数字打进对应的空档：
             这三个字放在 v() 外面，不打印但仍然占位，数字才落得准。
             与上面出差时间那一行同一个做法。 -->
        <span>申请日期：${vAt(applyParts ? applyParts.y : '', 10.95)}<span class="sp-date-gap"> 年 </span>${vAt(applyParts ? applyParts.m : '', 10.95)}<span class="sp-date-gap"> 月 </span>${vAt(applyParts ? applyParts.d : '', 10.95)}<span class="sp-date-gap"> 日 </span></span>
      </div>
      <div class="sp-footnote">注：出差人员出差前需填写本单，办理差旅费报销手续时作为“差旅费报销单”附件。</div>
    </div>
  `
}

function approvalPagesHtml(list: TravelApplication[]): string[] {
  const halves = list.map((app) => approvalHalfHtml(app))
  // 一联就是一张单据纸的高度（140mm）。纸高够两联才一页两联；凭证纸一页一张。
  const perPage = printLayouts.approval.height >= 2 * FORM_NATIVE_SIZE.approval.height ? 2 : 1
  const pages: string[] = []
  for (let i = 0; i < halves.length; i += perPage) {
    pages.push(`<section class="print-page pg-a4">${halves.slice(i, i + perPage).join('')}</section>`)
  }
  return pages
}

// ----- 差旅费报销单（同一人汇总，每张最多 6 行）-----

type PersonGroup = { app: TravelApplication; entries: BxEntry[]; totalAmount: number }

/**
 * 按「学校 + 出差人」把选中的登记合并成一组，行程按日期排序。
 *
 * 三张单据都用这一个分组：差旅费报销单、学校报销单按同样的组和同样的每页行数切页，
 * 才能页页对得上；审核监督表一个人只出一张，金额是这一组的合计。
 * 学校报销单原来是「按每张登记单、每 4 行一页」，与报销单的「按人、每 6 行一页」
 * 既不同组也不同页长，两张表根本配不成对。
 */
function groupByPerson(list: TravelApplication[]): PersonGroup[] {
  const groups = new Map<string, PersonGroup>()
  for (const app of list) {
    const key = `${app.school_id}|${app.applicant_name}`
    if (!groups.has(key)) groups.set(key, { app, entries: [], totalAmount: 0 })
    const group = groups.get(key)!
    group.totalAmount += numVal(app.total_amount)
    for (const line of app.lines || []) group.entries.push({ app, line })
  }
  for (const group of groups.values()) {
    group.entries.sort((a, b) => String(a.line.travel_date).localeCompare(String(b.line.travel_date)))
  }
  return [...groups.values()]
}

function buildReimbursementForms(list: TravelApplication[]): BxForm[] {
  const forms: BxForm[] = []
  const perPage = linesPerPage.value
  for (const group of groupByPerson(list)) {
    for (let i = 0; i < group.entries.length; i += perPage) {
      forms.push({ app: group.app, entries: group.entries.slice(i, i + perPage) })
    }
  }
  return forms
}

/**
 * 两张学校表的数据源：把同一个人的多张登记合并成一条，行程接在一起、金额合计。
 * 学校报销单据此每 4 行切一页，与差旅费报销单页页对应；
 * 审核监督表一个人一张，金额是合计、支出用途是各次事由拼接。
 */
function buildSchoolFormSource(list: TravelApplication[]): TravelApplication[] {
  return groupByPerson(list).map((group) => ({
    ...group.app,
    total_amount: group.totalAmount,
    total_days: group.entries.reduce((sum, one) => sum + numVal(one.line.days), 0),
    lines: group.entries.map((one) => one.line)
  }))
}

/**
 * 住宿晚数：登记时填了就用填的（表单里可以手改），没有就按「出差天数 − 1」推算 ——
 * 当天来回不住宿，今天去明天回住一晚。负数按 0。
 * 老数据没有 hotel_nights 这一列，走的就是兜底这一路。
 */
function lodgingNights(line: TripLine): number {
  if (line.hotel_nights != null && String(line.hotel_nights).trim() !== '') {
    const nights = Number(line.hotel_nights)
    if (Number.isFinite(nights) && nights >= 0) return nights
  }
  return Math.max(numVal(line.days) - 1, 0)
}

/**
 * 抬头那一格的「出差地点」：把各条行程的目的地拼起来。
 * 原来只取第一条行程的终点，多段出差时后面几个地方根本看不见。
 * 去重后按原顺序取前 3 个、顿号分隔，还有更多就加「等」—— 那一格很窄，放不下更多。
 */
// 抬头两格的可用宽度，按 colgroup 里的列宽累加得来（留 1mm 余量，避免顶到格线）。
// 出差地点 = 第 3~9 列 67.47mm；出差事由 = 第 12~17 列 60.46mm。
const BX_TOP_PLACE_WIDTH_MM = 66.37
const BX_TOP_REASON_WIDTH_MM = 59.36

/**
 * 可用格宽（**纸面 mm**，已扣内边距）。四张单据都是印刷好的，哪一格都不能换行：
 * 第二行落到格线外，而且行一变高就把下面所有行顶下去，整张表往下全部串位。
 * 值按这个宽度缩字号，缩到下限还放不下就截断，见 printedValueFit。
 */
const SP_FIT = {
  unit: 58.05,    // 工作单位：第 2 列 66.81mm 减内边距和 5.48mm 右移
  place: 21.9,    // 起讫地点：第 2 列里两个地点各占一半
  reason: 83.24,  // 出差事由：第 4 列 98.57mm 减内边距和 10.95mm 右移
  transport: 94.19, // 拟乘坐的交通工具：第 4 列 98.57mm 减内边距
  remark: 198.24, // 备注：colspan 3
  bxPlace: 11.5   // 报销单明细行的起讫地点：13.25 / 13.8mm 减内边距
}

/** 抬头那两格专用：不换行 + 按宽度自适应字号 + 套打位移。 */
function vFitTop(text: string, widthMm: number, dx: number, dy: number, basePt = 8.58): string {
  return vFit(text, widthMm, basePt, { dx, dy, className: 'bx-top-value' })
}

function joinShortList(values: string[]): string {
  const items = [...new Set(values.map((one) => String(one || '').trim()).filter(Boolean))]
  if (!items.length) return ''
  const shown = items.slice(0, 3).join('、')
  return items.length > 3 ? `${shown}等` : shown
}

function joinTravelPlaces(lines: TripLine[]): string {
  return joinShortList(lines.map((line) => lastPlaceSegment(line.end_place)))
}

function bxLineRow(entry?: BxEntry): string {
  if (!entry) {
    return `
      <tr class="bx-r-data bx-line-shift">
        <td></td><td></td><td></td><td></td><td></td><td></td><td></td><td colspan="2"></td>
        <td></td><td></td><td></td><td></td><td></td><td></td>
        <td colspan="2"></td><td colspan="2"></td><td></td><td></td>
      </tr>
    `
  }
  const line = entry.line
  const p = datePartsOf(line.travel_date)
  const end = datePartsOf(travelDateParts(line.travel_date, line.days).end.join('-'))
  // 每日补助（天数×标准）与市内交通费合并记入“市内交通费”列，对齐学校纸质模板口径
  const cityAmount = numVal(line.allowance_amount) + numVal(line.city_transport_fee)
  // 三个「天数」列都要填：住宿费(第10列)、伙食补助费(第12列)、市内交通费(第14列)。
  // 住宿天数取登记时填的住宿晚数；老数据没有这个字段，按「出差天数 − 1」兜底
  // （当天来回不住宿，今天去明天回住一晚）。
  const stayDays = lodgingNights(line)
  // 天数只在对应金额有值时才打：没填这笔费用（金额格本来就空），
  // 天数栏还打着出差天数，看着像漏填了金额。三栏同一条规矩。
  return `
    <tr class="bx-r-data bx-line-shift">
      <td>${v(p ? p.m : '')}</td><td>${v(p ? p.d : '')}</td><td>${vFit(lastPlaceSegment(line.start_place), SP_FIT.bxPlace, 9.09)}</td>
      <td>${v(end ? end.m : '')}</td><td>${v(end ? end.d : '')}</td><td>${vFit(lastPlaceSegment(line.end_place), SP_FIT.bxPlace, 9.09)}</td>
      <td>${v(String(travelerCountOf(entry.app)))}</td><td colspan="2">${v(amt(line.transport_fee))}</td>
      <td class="bx-c-hotel-days">${v(numVal(line.hotel_fee) ? amt(stayDays) : '')}</td><td class="bx-c-hotel-amount">${v(amt(line.hotel_fee))}</td>
      <td class="bx-c-meal-days">${v(numVal(line.meal_allowance) ? amt(line.days) : '')}</td><td class="bx-c-meal-amount">${v(amt(line.meal_allowance))}</td>
      <td class="bx-c-city-days">${v(cityAmount ? amt(line.days) : '')}</td><td class="bx-c-city-amount">${v(amt(cityAmount))}</td>
      <td colspan="2" class="bx-c-insurance-count"></td><td colspan="2" class="bx-c-insurance-amount">${v(amt(line.insurance_fee))}</td>
      <td class="bx-c-ticket-count"></td><td class="bx-c-ticket-amount">${v(amt(line.ticket_fee))}</td>
    </tr>
  `
}

function bxFormHtml(form: BxForm): string {
  const settings = settingsFor(form.app)
  const entries = form.entries
  const lines = entries.map((e) => e.line)
  const sum = (fn: (line: TripLine) => number): number => lines.reduce((acc, line) => acc + fn(line), 0)
  const totalDays = sum((l) => numVal(l.days))
  const totalStayDays = sum((l) => lodgingNights(l))
  const totalTransport = sum((l) => numVal(l.transport_fee))
  const totalHotel = sum((l) => numVal(l.hotel_fee))
  const totalMeal = sum((l) => numVal(l.meal_allowance))
  const totalCity = sum((l) => numVal(l.allowance_amount) + numVal(l.city_transport_fee))
  const totalInsurance = sum((l) => numVal(l.insurance_fee))
  const totalTicket = sum((l) => numVal(l.ticket_fee))
  const totalAmount = totalTransport + totalHotel + totalMeal + totalCity + totalInsurance + totalTicket
  const purposes = [...new Set(lines.map((l) => String(l.purpose || '').trim()).filter(Boolean))]
  // 原来多段行程时打的是写死的「开会培训送材料等」，跟实际事由无关。
  // 改成和出差地点同一个口径：去重拼接，最多 3 条，还有更多加「等」。
  const topReason = joinShortList(purposes)
  const topPlace = joinTravelPlaces(lines)
  const today = todayParts()
  const rows: string[] = []
  // 明细格子永远画满 6 行 —— 纸上那张表就是印死的 6 行，格子数不能跟着每页装几条走。
  // 行高是写死的 8.0mm（纸面实测），少画 2 行整张表就短 16mm，
  // 合计行、批准人意见这些跟在后面的东西全部上移，落不到印好的格子里。
  // 每页装几条（4 或 6，取决于有没有启用学校报销单）只决定填几行，多出来的留空。
  for (let i = 0; i < BX_LINES_FULL; i++) rows.push(bxLineRow(entries[i]))
  return `
    <section class="print-page pg-a4 bx-page">
      <div class="bx-title">${esc(settings.reimbursementTitle || '差旅费报销单')}</div>
      <div class="bx-info">
        <span class="bx-info-name">出差人员姓名：${vAt(esc(form.app.applicant_name), 15.95, -18.2)}</span>
        <!-- 「年」「月」「日」纸上印好了，只打数字；三个字留在 v() 外面，
             不打印但仍然占位。再各加一点间距，数字之间别挤在一起。 -->
        <!-- 填报日期不打印，留空手填；数字仍然渲染出来占位，否则这一行三段会重新分布。 -->
        <span class="bx-info-date">${today.y}<span class="bx-date-gap"> 年 </span>${today.m}<span class="bx-date-gap"> 月 </span>${today.d}<span class="bx-date-gap"> 日 </span>填报</span>
        <span class="bx-info-attach">附件　　　张</span>
      </div>
      <table class="bx-table">
        <colgroup>
          <col style="width:7.12mm"><col style="width:7.56mm"><col style="width:13.25mm">
          <col style="width:7.34mm"><col style="width:7.34mm"><col style="width:13.8mm">
          <col style="width:9.97mm"><col style="width:7.89mm"><col style="width:7.89mm">
          <col style="width:10.19mm"><col style="width:14.57mm"><col style="width:12.81mm">
          <col style="width:12.81mm"><col style="width:10.62mm"><col style="width:12.81mm">
          <col style="width:5.7mm"><col style="width:5.7mm"><col style="width:8.54mm">
          <col style="width:4.27mm"><col style="width:10.51mm"><col style="width:13.03mm">
          <col>
        </colgroup>
        <tr class="bx-r-top">
          <td colspan="2" class="bx-mini">出差地点</td>
          <td colspan="7">${vFitTop(topPlace, BX_TOP_PLACE_WIDTH_MM, 0, -20.2)}</td>
          <td colspan="2">出差事由</td>
          <td colspan="6">${vFitTop(topReason, BX_TOP_REASON_WIDTH_MM, -10.95, -20.2)}</td>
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
        <tr class="bx-r-data bx-line-shift">
          <td colspan="7" class="bx-subtotal-label">小　　　　计</td>
          <td colspan="2">${v(amt(totalTransport))}</td>
          <td class="bx-c-hotel-days">${v(totalHotel ? amt(totalStayDays) : '')}</td><td class="bx-c-hotel-amount">${v(amt(totalHotel))}</td>
          <td class="bx-c-meal-days">${v(totalMeal ? amt(totalDays) : '')}</td><td class="bx-c-meal-amount">${v(amt(totalMeal))}</td>
          <td class="bx-c-city-days">${v(totalCity ? amt(totalDays) : '')}</td><td class="bx-c-city-amount">${v(amt(totalCity))}</td>
          <td colspan="2" class="bx-c-insurance-count"></td><td colspan="2" class="bx-c-insurance-amount">${v(amt(totalInsurance))}</td>
          <td class="bx-c-ticket-count"></td><td class="bx-c-ticket-amount">${v(amt(totalTicket))}</td>
        </tr>
        <tr class="bx-r-total bx-shift-up">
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
        <!-- 报销经手人不打印，留空手写。 -->
        <span>报销经手人：</span>
      </div>
    </section>
  `
}

function buildPages(type: PrintType, list: TravelApplication[], settingsOverride?: Record<string, TravelSchoolSettings>): string {
  if (type === 'all') return ALL_PRINT_ORDER.map((one) => buildPages(one, list, settingsOverride)).join('')
  if (type === 'school-expense' || type === 'school-audit') {
    if (settingsOverride) return renderSchoolForms(type, buildSchoolFormSource(list), settingsOverride)
    return renderSchoolForms(type, buildSchoolFormSource(list), schoolSettingsSource())
  }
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
  // A4 模式固定按 A4 纵向提交，驱动里选 A4 即可，不用建自定义纸张。
  const pageSize = layout.paper === 'a4'
    ? `${A4_WIDTH_MM}mm ${A4_HEIGHT_MM}mm`
    : `${layout.width}mm ${layout.height}mm`
  style.textContent = `
@media print {
  @page { size: ${pageSize}; margin: 0; }
  @page schoolForm { size: ${pageSize}; margin: 0; }
}`
  document.body.appendChild(style)
  return () => style.remove()
}

async function printOneForm(type: SingleFormType, list: TravelApplication[], templates = fieldTemplates.value, sample = false): Promise<boolean> {
  const layout = printLayouts[type]
  activeType.value = type
  activeLayout.value = layout
  printHtml.value = buildPages(type, list, sample ? TEMPLATE_SAMPLE_SETTINGS : undefined)
  const removeStyle = installTravelPrintPageStyle(layout)
  try {
    // 等 v-html 真的落到 DOM 上再发打印；只等一帧 requestAnimationFrame 不保证 Vue 已经更新。
    await nextTick()
    const root = printRootRef.value
    if (root && (Object.keys(templates.forms[type].fields).length || templates.forms[type].rowGapMm)) {
      root.classList.add('tv-measuring')
      try {
        await document.fonts.ready
        applyTravelTemplate(root, templates.forms[type])
      } finally { root.classList.remove('tv-measuring') }
    }
    await warnIfLayoutDrifts(type)
    await nextTick()
    const res = await window.api.print.currentView({
      printerName: travelPrinterName.value || undefined,
      // A4 模式下方向固定纵向：转 90° 是我们自己在内容上做的，
      // 再让驱动转一次就正好转回去了。
      landscape: layout.paper === 'a4' ? undefined : (layout.landscape || undefined),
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
  // 打印范围只认勾选，不勾就不打。这四张单据是套打在印刷好的纸上的，
  // 误打整批直接废掉几十张空白单据 —— 以前"没勾就打当前列表全部"就出过这个事，
  // 于是在抽屉外面加了一层拦截；但工具栏那条路没跟着改，同一个按钮两种行为。
  // 规则收进组件自己这里，外面不用再嗅探 DOM 里有几个勾。
  const list = props.rows || []
  await printRows(type, list)
}

let printing = false
async function printApplication(application: TravelApplication): Promise<void> {
  await printRows('reimbursement', [application])
}
defineExpose({ printApplication })

async function printRows(type: PrintType, list: TravelApplication[]): Promise<void> {
  if (printing) return
  if (!list.length) {
    ElMessage.warning('请先勾选需要打印的差旅登记')
    return
  }
  if (list.some(application => application.status === 'voided')) {
    ElMessage.warning('所选登记包含已作废记录，不能打印报销单，请取消勾选作废记录')
    return
  }
  printing = true
  try {
    await loadTravelPrinterOptions()
    await loadPrintLayouts()
    if (!travelPrinterName.value) {
      ElMessage.warning('请先在“打印设置”中选择打印机')
      return
    }
    const types = type === 'all' ? activeForms.value : [type]
    const done: string[] = []
    for (const one of types) {
      if (!(await printOneForm(one, list))) return
      done.push(FORM_LABELS[one])
    }
    const selectedPrinter = travelPrinters.value.find((printer) => printer.name === travelPrinterName.value)
    const target = selectedPrinter?.displayName || travelPrinterName.value
    ElMessage.success(`已发送到打印机 ${target}：${done.join('、')}`)
  } catch (error) {
    ElMessage.error('准备打印失败：' + (error as Error).message)
  } finally {
    printing = false
  }
}

onMounted(async () => {
  // 授权状态和列表都由父页面负责，这里只准备打印参数。
  try { await Promise.all([loadPrintLayouts(), loadTravelPrinterOptions(), loadEnabledForms()]) }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : String(error)) }
})
</script>

<template>
  <div class="travel-page travel-print-only">
    <div class="travel-no-print">
      <div class="travel-toolbar">
        <div class="travel-actions">
          <el-button
            v-for="type in activeForms"
            :key="type"
            size="small"
            @click="doPrint(type)"
          >打印{{ FORM_LABELS[type] }}</el-button>
          <el-button
            v-if="activeForms.length > 1"
            size="small"
            type="primary"
            plain
            @click="doPrint('all')"
          >全部打印</el-button>
          <el-button size="small" @click="openTemplateEditor">编辑四种模板</el-button>
          <el-popover
            v-model:visible="printSettingsVisible"
            :width="700"
            trigger="click"
            placement="bottom-end"
            @show="openTravelPrintSettings"
          >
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
                  :teleported="false"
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
                针式打印机纸张选单据纸，激光打印机选 A4。对不准用左右/上下偏移调，不要改纸宽、纸高和缩放。
                「转 90°」只在打出来被旋转时开。
              </div>
              <div class="travel-printer-setting-row">
                <span class="travel-printer-setting-label">启用单据</span>
                <el-checkbox-group v-model="enabledForms" size="small" @change="saveEnabledForms">
                  <el-checkbox v-for="type in ALL_PRINT_ORDER" :key="type" :value="type">
                    {{ FORM_LABELS[type] }}
                  </el-checkbox>
                </el-checkbox-group>
              </div>
              <div class="travel-config-tip">
                只勾本校在用的单据。
              </div>
              <table class="travel-print-grid">
                <thead>
                  <tr><th>单据</th><th>套打</th><th>纸张</th><th>纸宽 mm</th><th>纸高 mm</th><th>左右 mm</th><th>上下 mm</th><th>缩放 %</th><th>转 90°</th></tr>
                </thead>
                <tbody>
                  <tr v-for="type in ALL_PRINT_ORDER" :key="type">
                    <td>{{ FORM_LABELS[type] }}</td>
                    <td><el-switch v-model="printLayouts[type].overprint" size="small" @change="savePrintLayouts" /></td>
                    <td>
                      <el-select
                        v-model="printLayouts[type].paper"
                        size="small"
                        style="width: 92px"
                        :teleported="false"
                        @change="savePrintLayouts"
                      >
                        <el-option label="单据纸" value="sheet" />
                        <el-option label="A4" value="a4" />
                      </el-select>
                    </td>
                    <td><el-input-number v-model="printLayouts[type].width" size="small" :min="50" :max="420" :step="1" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].height" size="small" :min="50" :max="420" :step="1" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].offsetX" size="small" :min="-50" :max="50" :step="0.5" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].offsetY" size="small" :min="-50" :max="50" :step="0.5" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-input-number v-model="printLayouts[type].scale" size="small" :min="30" :max="200" :step="1" controls-position="right" @change="savePrintLayouts" /></td>
                    <td><el-switch v-model="printLayouts[type].landscape" size="small" @change="savePrintLayouts" /></td>
                  </tr>
                </tbody>
              </table>
              <div class="travel-print-setting-actions">
                <el-button size="small" type="primary" @click="savePrintSettingsAndClose">保存并关闭</el-button>
              </div>
            </div>
          </el-popover>
        </div>
      </div>


    </div>

    <TravelTemplateEditor v-model="templateEditorVisible" :templates="fieldTemplates" :preview="templatePreviewHtml" :save="saveFieldTemplates" :print-sample="printTemplateSample" />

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
/* 这个组件就是父页面工具栏里的一组按钮：三层包装都退出布局，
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

.travel-print-setting-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 10px;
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

  /* 纸张尺寸和偏移都由「打印设置」按单据给，屏幕上用不到。
     两张学校表的根元素是 .school-form（自己的样式里只定了宽），这里一并把高钉上。 */
  .travel-print-root :deep(.print-page),
  .travel-print-root :deep(.school-form) {
    width: var(--tv-page-w, 210mm);
    height: var(--tv-page-h, 296mm);
    /* **不许溢出到第二页**。版面高度以前是实测出来再整体拉到纸高的，盒子永远正好装下；
       现在按固定毫米排版，超出哪怕 0.2mm 都会分页 —— 而分出来的第二页会吃掉一张
       印刷好的单据。实测就出过：报销单 140.23mm、学校报销单 135.20mm，两张都多吐一张纸。
       版面漂了要去调行高（warnIfLayoutDrifts 会在控制台报出来），这里只是最后一道闸。 */
    overflow: hidden;
  }
  /* **默认情况下这里只有平移**：--tv-scale-x/y 都是 1、--tv-rotate 是 0deg，
     合成矩阵就是一个纯位移，字形按最终尺寸矢量渲染，针打上笔画完整。
     报账凭证那条打印路径一直就是这样（只 translate），打出来一直是清楚的。
     scale 只在用户改了纸张尺寸或缩放百分比时才不为 1 —— 那会重新引入非等比缩放，
     字形落不到设备点行上，针打会开始掉笔画，看起来像断针。所以日常对位一律用偏移。
     transform-origin 固定左上，偏移量始终是纸面上的毫米数。 */
  .travel-print-root :deep(.print-page),
  .travel-print-root :deep(.school-form) {
    transform:
      translate(var(--tv-offset-x, 0mm), var(--tv-offset-y, 0mm))
      translateX(var(--tv-rotate-shift, 0mm))
      rotate(var(--tv-rotate, 0deg))
      scale(var(--tv-scale-x, 1), var(--tv-scale-y, 1));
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

  /* 套打时单元格不裁剪。
     .bx-table td / .sp-table td 上有 overflow:hidden（防止满版打印时长文本撑破格子），
     但 vAt() 是把 position:relative 加在格子里的 span 上 —— 值一挪出格子就被裁掉，
     一个字都打不出来。出差地点、出差事由上移 1cm 后整个不见了，就是栽在这里。
     （明细行那些位移加在 td 自身，整格连内容一起挪，不受裁剪影响，所以一直是好的。）
     套打模式下格线和固定文字本来就不打印，放开裁剪不会有东西"溢出来"；
     非套打的满版打印仍然保留裁剪。 */
  .travel-print-root.tv-overprint :deep(td) {
    overflow: visible !important;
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
  /* 所有单据使用同一字体和换行规则，不能只作用于批量中的最后一张。 */
  white-space: nowrap;
  font-family: "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif;
}

/* 最后一张之后不要再断页，否则会多吐一张空白单据。
   以前版面盒子比纸略矮（高度取的是实测自然高度），末尾那次强制断页被浏览器
   当成空页省掉了；现在盒子正好等于纸高，这一断就实打实多出一页。
   两张学校表的样式里早就有同一条（.school-form:last-child { break-after: auto }），
   .print-page 一直漏了。 */
.travel-print-root :deep(.print-page:last-child) {
  page-break-after: auto;
}

/* ----- 出差审批单：一页上下两联 ----- */

/* 下面每一个 mm / pt 都是**纸面实测值**：版面尺寸就是单据尺寸（230×140mm），
   打印时不缩放。以前这些数是 A4 版面里的设计值，再靠 transform 横 1.095 / 纵 0.946
   拉到纸上 —— 那个非等比缩放就是针打掉笔画的根源，见 FORM_NATIVE_SIZE 的说明。
   要往下挪 1mm 就写 1mm，不用再换算。 */
.travel-print-root :deep(.sp-half) {
  height: 140mm;
  padding: 15.14mm 14.79mm 0 32.86mm;
  box-sizing: border-box;
  overflow: hidden;
}

.travel-print-root :deep(.sp-title) {
  text-align: center;
  font-size: 20.81pt;
  font-weight: 700;
  line-height: 1.1;
  margin-bottom: 10.41mm;
}

.travel-print-root :deep(.sp-table) {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 10.41pt;
}

.travel-print-root :deep(.sp-table td) {
  border: 1px solid #000;
  padding: 0.47mm 1.64mm;
  vertical-align: middle;
  overflow: hidden;
  /* 印刷好的单据：不换行。原来这里是 normal，出差事由一长就换行，
     而那一格是 rowspan 4，行一高就把出差地点以下整块顶下去。 */
  white-space: nowrap;
}

.travel-print-root :deep(.sp-label) { text-align: center; }
.travel-print-root :deep(.sp-center) { text-align: center; }
.travel-print-root :deep(.sp-reason) { line-height: 1.4; font-size: 9.46pt; padding: 0.95mm 2.19mm; }

.travel-print-root :deep(.sp-r-head td) { height: 7.57mm; }
.travel-print-root :deep(.sp-r-route td) { height: 7.47mm; }
.travel-print-root :deep(.sp-r-time td) { height: 9.08mm; }
.travel-print-root :deep(.sp-r-approve td) { height: 12.39mm; }
.travel-print-root :deep(.sp-r-remark td) { height: 8.89mm; }

.travel-print-root :deep(.sp-agree) { margin-left: 6.57mm; }
.travel-print-root :deep(.sp-signer) { margin-left: 10.95mm; }
.travel-print-root :deep(.sp-approve-date) { float: right; margin-right: 8.76mm; }

.travel-print-root :deep(.sp-sign) {
  display: flex;
  margin-top: 2.84mm;
  font-size: 10.41pt;
}
.travel-print-root :deep(.sp-sign span:first-child) { width: 106.24mm; }
/* 申请日期三个数字之间的间距。年/月/日 是纸上印好的字，套打时不打印但仍占位，
   给它们加左右内边距就把后面的数字往右推。一个数字比前一个多推 2×这个值。
   要改间距只改这一个数。（报销单的填报日期是同一套做法，见 .bx-date-gap） */
.travel-print-root :deep(.sp-date-gap) { padding: 0 1.6mm; }
.travel-print-root :deep(.sp-footnote) { margin-top: 6.62mm; font-size: 9.93pt; }

/* ----- 差旅费报销单：一页一张，最多 6 行明细 ----- */

/* 同上：下面全是**纸面实测毫米**。这张表以前的设计值要乘 横 1.095 / 纵 1.081
   才落到纸上（旧注释里那句「行高从纸上的 8.0mm 变成 9.0mm」说的就是这个比例），
   现在直接写最终值，打印时零缩放。 */
.travel-print-root :deep(.bx-page) { padding: 13.13mm 0 0 6.57mm; }

.travel-print-root :deep(.bx-title) {
  width: 211.6mm;
  text-align: center;
  font-size: 24.24pt;
  font-weight: 700;
  letter-spacing: 1em;
  text-indent: 1em;
  line-height: 1.05;
}

.travel-print-root :deep(.bx-info) {
  display: flex;
  align-items: baseline;
  width: 211.6mm;
  margin: 4.54mm 0 1.82mm;
  font-size: 11.11pt;
}
.travel-print-root :deep(.bx-info-name) { width: 86.52mm; }
.travel-print-root :deep(.bx-info-date) { width: 85.43mm; }
.travel-print-root :deep(.bx-info-attach) { margin-left: auto; }

.travel-print-root :deep(.bx-table) {
  border-collapse: collapse;
  table-layout: fixed;
  width: 211.6mm;
  font-size: 10.6pt;
}

.travel-print-root :deep(.bx-table td) {
  border: 1px solid #000;
  text-align: center;
  vertical-align: middle;
  padding: 0.3mm 0.55mm;
  overflow: hidden;
  line-height: 1.25;
  /* 印刷好的单据：不换行。地点、金额一长就换行，
     行一变高把下面所有行顶下去，整张表的纵向比例跟着变。 */
  white-space: nowrap;
}

.travel-print-root :deep(.bx-r-top td) { height: 7.47mm; }
.travel-print-root :deep(.bx-r-group td) { height: 10.7mm; }
.travel-print-root :deep(.bx-r-sub td) { height: 7.47mm; }
.travel-print-root :deep(.bx-r-data td) { height: 8.47mm; }
.travel-print-root :deep(.bx-r-total td) { height: 12.52mm; }

.travel-print-root :deep(.bx-note-head) { font-size: 9.59pt; white-space: nowrap; }
.travel-print-root :deep(.bx-mini) { font-size: 8.58pt; white-space: nowrap; letter-spacing: -0.02em; }

.travel-print-root :deep(.bx-note-cell) {
  writing-mode: vertical-rl;
  font-size: 9.09pt;
  padding: 2.02mm 0.88mm;
  letter-spacing: 0.15em;
  line-height: 1.55;
  text-align: start;
}

.travel-print-root :deep(.bx-upper) { letter-spacing: 0.1em; }

/* 报销单各处的套打位移。
   每一条都写成**独立的绝对值**，不从别的规则叠加上来 ——
   要调哪一处就只改它自己这几行，不会牵动其它元素。 */

/* 明细行 + 小计行。两者在纸上是连在一起的一块（小计就在明细正下方、共用同样的列），
   表格本身已经排好相对位置，所以位移必须相同 —— 各调各的只会让它们脱节。 */
.travel-print-root :deep(.bx-line-shift td) {
  position: relative;
  top: -19.19mm;
  left: 14.24mm;
}



/* 明细行的字号比表格基准（11.35pt）小 2 号。
   只改打出来的值（.tv-v），不改单元格字号 —— 单元格字号一动，行高跟着变，
   下面所有行都会串位。套打只在乎落到纸上的那几个字有多大。 */
.travel-print-root :deep(.bx-line-shift .tv-v) {
  font-size: 8.58pt;
}

/* 小计行与合计（大写）行整体再上移 1cm。用 relative 只挪打出来的内容，
   表格几何不动，上面的明细行照旧落在原来的格子里。 */
/* 明细行里按列分组的横向位移。写成绝对值、排在行级规则之后：
   同优先级后写的赢，所以明细行和小计行的同一列吃同一个值，列不会错开。
   每一列各调各的，互不影响。 */
.travel-print-root :deep(td.bx-c-hotel-days) { position: relative; left: 9.86mm; }      /* 住宿费 天数 */
.travel-print-root :deep(td.bx-c-hotel-amount) { position: relative; left: 8.76mm; }    /* 住宿费 金额 */
.travel-print-root :deep(td.bx-c-meal-days) { position: relative; left: 5.48mm; }       /* 伙食补助费 天数 */
.travel-print-root :deep(td.bx-c-meal-amount) { position: relative; left: 3.29mm; }     /* 伙食补助费 金额 */
.travel-print-root :deep(td.bx-c-city-days) { position: relative; left: 3.29mm; }       /* 市内交通费 天数 */
.travel-print-root :deep(td.bx-c-city-amount) { position: relative; left: 1.1mm; }      /* 市内交通费 金额 */
.travel-print-root :deep(td.bx-c-insurance-count) { position: relative; left: -7.67mm; }/* 交通保险费 次数 */
.travel-print-root :deep(td.bx-c-insurance-amount) { position: relative; left: -2.19mm; }/* 交通保险费 金额 */
.travel-print-root :deep(td.bx-c-ticket-count) { position: relative; left: -7.67mm; }   /* 订（退）票费 次数 */
.travel-print-root :deep(td.bx-c-ticket-amount) { position: relative; left: -4.38mm; }  /* 订（退）票费 金额 */

/* 抬头行（出差地点、出差事由）的值：不换行，字号由 vFitTop 按可用宽度内联算出。
   这一格高 7.4mm，换行等于第二行落到格线外面。
   只改打出来的值，不动单元格字号 —— 单元格字号一动行高就变，下面所有行串位。 */
.travel-print-root :deep(.bx-top-value) {
  white-space: nowrap;
}

/* 出差人员姓名比抬头那行基准（11.89pt）小一号 */
.travel-print-root :deep(.bx-info-name .tv-v) {
  font-size: 10.1pt;
}

/* 合计（大写）行 */
.travel-print-root :deep(.bx-shift-up td) {
  position: relative;
  top: -20.2mm;
  left: 0mm;
}

/* 填报日期：数字之间留出间距，别挤成一团。这三个字本身不打印（不在 .tv-v 里），
   但仍然占位，数字才落得准。 */
.travel-print-root :deep(.bx-date-gap) { padding: 0 2.19mm; }

/* 上边距比按比例换算出来的 2.02mm 小一点：版面自然高度要**留在纸高以内**。
   超出一丝就会分页，而分出来的第二页会吃掉一张印刷好的单据 —— 以前版面是按实测
   高度整体拉到纸高的，盒子永远正好装下，钉成固定毫米之后这个余量必须自己留。
   收在这里不影响任何套打位置：批准人意见这一行是固定文字，套打时根本不打印。 */
.travel-print-root :deep(.bx-footer) {
  display: flex;
  width: 211.6mm;
  margin-top: 1.6mm;
  font-size: 11.11pt;
}
.travel-print-root :deep(.bx-footer span:first-child) {
  width: 146.76mm;
  padding-left: 2.19mm;
  box-sizing: border-box;
}
</style>
