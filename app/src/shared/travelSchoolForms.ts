// 网页端和桌面端共用两张学校纸质样表；不改变审批状态，也不生成签名。
// 转义、套打值包装、人民币大写三件套与桌面端的单据渲染共用一份实现，见 travelFormPrimitives。
// 金额格式两边共用一份（printedAmount），和转义、套打值包装、人民币大写一样。
import {
  escapeFormHtml as esc,
  lastPlaceSegment,
  printedAmount as amt,
  printedValue as v,
  printedValueFit as vFit,
  rmbUpper,
  toFiniteNumber as num
} from './travelFormPrimitives'

export type SchoolFormType = 'school-expense' | 'school-audit'
const sum = (lines: any[], key: string) => lines.reduce((total, line) => total + Math.round(num(line[key]) * 100), 0) / 100

/** 出差人数：整单一个。老登记没有这个字段，读不到或不合法一律按 1 人。 */
const travelerCount = (app: any): number => {
  const value = Math.round(num(app?.traveler_count))
  return Number.isFinite(value) && value >= 1 ? value : 1
}

/** 打印终点日期：登记只存起始日期，结束日按“起始日 + 天数 - 1”计算。 */
export const travelDateParts = (travelDate: unknown, days: unknown): { start: string[]; end: string[] } => {
  const start = String(travelDate || '').split('-')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(travelDate || ''))) return { start, end: start }
  const duration = Number(days)
  if (!Number.isInteger(duration) || duration < 1) return { start, end: start }

  const date = new Date(Date.UTC(Number(start[0]), Number(start[1]) - 1, Number(start[2])))
  if (
    date.getUTCFullYear() !== Number(start[0]) ||
    date.getUTCMonth() !== Number(start[1]) - 1 ||
    date.getUTCDate() !== Number(start[2])
  ) return { start, end: start }

  date.setUTCDate(date.getUTCDate() + duration - 1)
  const end = [
    String(date.getUTCFullYear()),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0')
  ]
  return { start, end }
}


export const schoolFormCss = `
@page schoolForm { size: A4 landscape; margin: 12mm; }
/* 打印字体与 E:\打印 项目（微软雅黑常规）及网页端针打 print-plq.css 同一口径：
   宋体笔画细，套打到印刷好的单据上发虚。

   **版面尺寸就是纸面尺寸：225×135mm，打印时不做任何缩放。**
   以前版面是 267×162mm，靠 CSS transform 横 0.843 / 纵 0.833 缩到纸面。
   非等比缩放让字形落在非整数的设备点行上，hinting 失效，横笔画随机丢失，
   针打上打出来像断针（票据打印机实测）。现在全部按纸面实测毫米排版，
   下面每一个 mm 都是**纸上量得到的毫米**，不再需要 ×1.187 / ×1.2 的换算。
   字号同理：原来的设计字号已经乘过 0.8333，写的就是最终落到纸上的大小。 */
.school-form { page: schoolForm; width: 225mm; box-sizing: border-box; margin: 0 auto; padding: 4.05mm 0; color:#000; background:#fff; font: 11.33px "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif; break-after: page;
  /* 印刷好的单据：**整张表不允许换行**。放在根节点上，
     td、底部说明、签字行这些 div 和 span 一并管住。 */
  white-space: nowrap; }
.school-form:last-child { break-after: auto; }
.school-form h1 { text-align:center; font: bold 21.85px "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif; margin: 0 0 6.48mm; letter-spacing: 2.43px; }
.school-form .sf-meta, .school-form .sf-footer { display:flex; justify-content:space-between; margin: 2.43mm 0; }
.school-form table { width:100%; border-collapse:collapse; table-layout:fixed; }
/* 印刷好的单据：**任何一格都不换行**。第二行落到格线外，
   而且行一变高就把下面所有行顶下去，版面总高一变整张表的纵向比例就变了。
   原来这里写的是 overflow-wrap:anywhere，比普通换行还激进，能从数字中间断开。
   文本值改为按格宽缩字号、放不下就截断，见 FIT 和 printedValueFit。
   **唯一的例外是报销事由摘要**：纸上那块本来就印了两行，见 .sf-reason-wrap。 */
.school-form td, .school-form th { border:1px solid #000; padding: 0.81mm 0.84mm; font-weight:normal; text-align:center; white-space:nowrap; }
.school-form .sf-sign td { height: 8.24mm; }
/* 摘要两行合计 15mm（纸面实测）。注意 td 的 height 是**内容高**，
   每行外面还要加内边距 1.62mm 和边框约 0.26mm，实测每行多 1.875mm。
   所以 15 ÷ 2 − 1.875 = 5.63 —— 想要多高就按这个式子反算，别直接填目标高度。 */
.school-form .sf-reason td { height: 5.63mm; }
.school-form .sf-trip td { height: 3.94mm; }
.school-form .sf-trip .sf-money { white-space:nowrap; font-size:9.71px; padding:0.41mm 0.42mm; }
.school-form .sf-total td { height: 3.94mm; }
/* 合计（大写）：纸上印好了「仟佰拾万仟佰拾元角分」，只打数字。
   整排从分位起右对齐，每个数字占一个固定宽度的格，和印好的单位一一对上。
   和右边的金额格一个道理：先对准最右的「分」，再调字间距。
   --sf-upper-right 是「分」那个字的中心距格子右边的距离，--sf-upper-slot 是格宽（字间距）；
   整排右对齐时又多推了半格，所以改格宽不会把「分」带着跑，两个值互不干扰。
   实际纸张对不准时改这两个值，不要去动金额或大写的算法。 */
.school-form .sf-upper-cell { position: relative; }
.school-form .sf-upper-digits {
  position: absolute;
  right: calc(var(--sf-upper-right, 5.06mm) - var(--sf-upper-slot, 11.8mm) / 2);
  top: 10mm; /* 合计大写下移 1cm，只调整套打文字，不改变表格行高。 */
  display: flex;
  flex-direction: row;
}
.school-form .sf-upper-slot {
  display: inline-block;
  width: var(--sf-upper-slot, 11.8mm);
  text-align: center;
}
/* 行级套打微调（对纸实测）。用 relative 只挪打出来的内容，表格几何不动。
   具体数值以下面各行为准 —— 这里不再复述，免得改了值忘了改注释。 */
.school-form .sf-shift-reason td { position: relative; left: 29.49mm; top: var(--sf-body-top, 0mm); }
.school-form .sf-trip td { position: relative; left: var(--sf-trip-left, 25.28mm); top: calc(var(--sf-body-top, 0mm) + 1.98mm); }
/* 合计行和明细行同一档间距：top 与 .sf-trip td 取齐（不齐的话「第4行→合计」
   这一档就会比明细行之间多出两者的差值），行高也取齐，整列金额因此等距。 */
.school-form .sf-total td { position: relative; top: calc(var(--sf-body-top, 0mm) + 1.98mm); }
/* 明细行里按列微调。同样写成 td.xxx，与 .sf-trip td 同优先级且排在其后，
   所以能盖过行基准。括号里只写这一列自己比基准多出来的那点，
   改 --sf-trip-left 是整排一起挪，改括号里的数是单独挪这一列，两个方向不打架。 */
.school-form td.sf-c-start-date { position: relative; left: calc(var(--sf-trip-left, 25.28mm) + 0.85mm); }  /* 起点 月 */
.school-form td.sf-c-start-day { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 0.15mm); }  /* 起点 日 */
.school-form td.sf-c-start-place { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 1mm); }  /* 起点 地点 */
.school-form td.sf-c-end-date, .school-form td.sf-c-end-day { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 4mm); }     /* 终点 月/日 */
.school-form td.sf-c-end-place { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 5mm); }    /* 终点 地点 */
.school-form td.sf-c-persons { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 8.34mm); }     /* 人数 */
.school-form td.sf-c-days { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 8mm); }         /* 出差天数 */
.school-form td.sf-c-meal { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 11.69mm); }        /* 伙食补助费 */
.school-form td.sf-c-transport { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 7.15mm); }   /* 车船费 */
.school-form td.sf-c-hotel { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 9.99mm); }     /* 住宿费 */
.school-form td.sf-c-city { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 14mm); }      /* 市内交通费 */
.school-form td.sf-c-meeting { position: relative; left: calc(var(--sf-trip-left, 25.28mm) - 12mm); }      /* 会务费 */

/* 金额格（百十万千百十元角分）。纸上这排格子每列 5mm，而版面里一列有 7.5mm
   （225mm 宽的表按 3.333% 分 9 列），照版面打会摊成 67.5mm，只有一两位能对上。
   金额是从右往左填的，所以以最右的「分」为基准：--sf-amt-left 定住「分」那一列，
   --sf-amt-pitch 让每一格按「离分几格」（digitCells 写在 --sf-a 里）往右收，把列距压回 5mm。
   （写成 td.sf-amount-cell 是为了和 .sf-trip td 同优先级、且排在它后面：
   金额格在明细行里，不写 td 就会被明细行那条行基准盖掉。） */
/* 四个整排基准集中在这里，换机器/换打印机先改这几个值。
   **全部是纸面实测 mm，所见即所得**——版面已经就是 225×135 的纸，没有缩放，
   要往右挪 1mm 就写 1mm，不用再乘 1.187 / 1.2。 */
.school-form {
  --sf-body-top: -4.85mm;       /* 摘要行及以下（摘要/明细/合计/报销人）整块的纵向基准，负数向上 */
  --sf-trip-left: 25.29mm;   /* 明细行左半（差旅费〜市内交通费）整排的基准 */
  --sf-amt-left: -19.01mm;   /* 最右的「分」列；金额整排跟着它走 */
  --sf-amt-pitch: 2.5mm;     /* 每格向右收 2.5mm，列距 7.5mm → 纸上的 5mm */
  --sf-upper-right: 2.95mm;  /* 合计大写「分」字的中心，调大往左；负数就是越过摘要格右边缘 */
  --sf-upper-slot: 12.1mm;   /* 合计大写的格宽 = 纸上单位字的间距。整排右锚在「分」，
                                所以第 n 位（从分往左数，分=0）的偏移 = n ×（本值 − 纸上间距）。
                                偏大就越往左跑得越多：14.5mm 时「仟」位（n=5）多跑了整整一格，
                                贰仟的贰落到了「万」上，据此反推纸上间距 ≈ 12.1mm。
                                再要微调：本值每减 0.1mm，第 n 位就右移 n × 0.1mm。
                                改它不影响「分」的位置（那是 --sf-upper-right 管的）*/
}
.school-form td.sf-amount-cell {
  position: relative;
  left: calc(var(--sf-amt-left, 0mm) + var(--sf-amt-pitch, 0mm) * var(--sf-a, 0));
}
.school-form .sf-footer .sf-payer { position: relative; top: calc(var(--sf-body-top, 0mm) - 16.19mm); }
/* 字号只改打出来的值，不动单元格字号 —— 单元格字号一动行高就变，格子全串位。
   基准 11.33px ≈ 8.5pt：报销部门、报销事由摘要 +2 号；合计大写 +1 号。 */
/* 报销部门、报销事由摘要、审核监督表那几个值的字号不在这里：
   它们走 printedValueFit，字号是按格宽算出来的行内样式，基准字号见 FIT_PT。
   大写数字是单字，不需要自适应，字号留在这里。 */
.school-form .sf-upper-slot .tv-v { font-size: 9.3pt; }
.school-form .sf-left { text-align:left; }
/* 报销事由摘要：**全表唯一允许换行的地方**。纸上这一块印的就是两行、高约 15mm，
   所以换到第二行不会落到格线外。用 rowspan="2" 把两行的高度一次占满：
   行高是写死的，内容换行也撑不高表格，下面的明细行一毫米都不会被顶下去。
   字号按「两行的总容量」算（调用处传的是 FIT.reason × 2）：
   一行放得下就按基准字号，放不下先缩字号，缩到下限还放不下才截断加「…」。 */
.school-form .sf-reason-cell { vertical-align: top; }
.school-form .sf-reason-wrap {
  white-space: normal;
  display: inline-block;
  width: 125.81mm;   /* = FIT.reason，一行的换行宽度。**改这里必须同步改 FIT.reason**，
                        否则字号预算和实际换行位置对不上 */
  line-height: 1.3;
}
.school-form .sf-audit td { text-align:left; padding: 1.62mm 1.69mm; }
.school-form .sf-audit tr { height: 9.71mm; }
.school-form .sf-audit .sf-purpose { height: 25.9mm; vertical-align:top; }
.school-form .sf-audit .sf-review { height: 25.9mm; vertical-align:top; }
/* 上边距留余量：版面自然高度必须在 135mm 以内，超出就分页、白吃一张印刷单据。
   这一行是固定说明文字，套打时不打印，收紧它不影响任何套打位置。 */
.school-form .sf-note { margin-top: 2mm; font-size:9.71px; }
/* 屏幕预览只加外边距和边框。**不要在这里覆盖 padding**：
   屏幕和打印必须是同一个盒子。版面高度不再被拉伸到纸高（已经按 135mm 排版），
   但自然高度仍然要落在 135mm 附近才不会印到格线外，
   屏幕上改了内边距就等于改了这个高度，而你在屏幕上是看不出来的。 */
@media screen { .school-form { margin:12px auto; border:1px solid #ddd; } }
`
// 可用格宽（**纸面 mm**，已扣掉内边距）和基准字号。表宽 225mm，列宽看 colgroup 里的百分比。
// 印刷单据不换行：值按这个宽度缩字号，缩到下限还放不下就截断加「…」。
const FIT = {
  reason: 125.81,     // 报销事由摘要**一行的换行宽度**（格子本身 157.5mm，提前 3cm 换行）。
                      // 与 .sf-reason-wrap 的 width 是同一个数，改一个必须改另一个。
                      // 调用处传的是 x2（两行的总容量），见 sf-reason-wrap 的注释
  place: 14.07,       // 起点/终点地点：7% × 225
  meal: 16.35,        // 伙食补助费：colspan 2 = 8% × 225
  money: 14.92,       // 车船费/住宿费/市内交通费：7% × 225（这三格内边距 0.42mm）
  department: 50.56,  // 报销部门：sf-meta 第一段，右移之后的余量
  auditSubject: 113.76, // 审核监督表 报销内容：整行减固定文字和 50.56mm 右移
  auditAmount: 37.08, // 大写 / 小写：半行减固定文字和 42.13mm 右移
  auditPurpose: 160.11 // 支出用途说明：整行减固定文字和 33.71mm 右移
}
// 基准字号（纸面 pt）。只管打出来的值，单元格字号一律不动——一动行高就变，格子全串位。
const FIT_PT = { meta: 10.12, cell: 8.5, money: 7.28, audit: 12.12 }
// 缩字号的下限。版面缩放取消后所有尺寸都是纸面值，这个下限也必须跟着落到纸面：
// 原来是版面 6pt，乘 0.833 之后落到纸上本来就只有 5pt。保持 5pt，
// 长事由的截断位置才和以前一致（沿用 6pt 会让 74～88 字的事由凭空被截短）。
const MIN_PT = 5

const UPPER_DIGITS = '零壹贰叁肆伍陆柒捌玖'

/**
 * 合计（大写）：纸上已经印好「仟佰拾万仟佰拾元角分」这排单位字，所以只打大写数字，
 * 一个数字对一个单位格。
 *
 * 必须按位对齐，不能把「叁佰陆拾柒元整」整串打上去 —— 那会和印好的单位字叠在一起。
 * 从分位开始往左填，右对齐：金额位数变了，每个数字仍然落在自己那个单位上。
 * 高位没有数字的地方留空（不补零），与手写习惯一致。
 */
function upperAmountDigits(amount: number): string {
  const cents = Math.round(num(amount) * 100)
  if (cents <= 0) return ''
  const slots = String(cents).split('').map((d) => UPPER_DIGITS[Number(d)])
  return `<span class="sf-upper-digits">${slots
    .map((ch) => `<span class="sf-upper-slot">${v(ch)}</span>`)
    .join('')}</span>`
}

function digitCells(amount: number): string {
  const cents = Math.round(amount * 100)
  if (cents < 0 || cents > 999999999) throw new Error('金额超出学校报销单金额格范围')
  const digits = String(cents).padStart(9, ' ').split('')
  // 首位数字前面补一个人民币符号，堵住前面的空格 —— 纸质单据的惯例，防止被添数字。
  // 九位全满时没有空格可放，就不补。
  const first = digits.findIndex(d => d !== ' ')
  if (first > 0) digits[first - 1] = '¥'
  // --sf-a 是这一格离最右「分」几格，CSS 拿它把版面的列距压成纸上印好的 5mm。
  return digits.map((d, i) => `<td class="sf-amount-cell" style="--sf-a:${digits.length - 1 - i}">${v(d.trim())}</td>`).join('')
}
function title(app: any, settings: any, suffix: string) {
  return esc((settings.unitName || app.school_name || app.unit_name || '') + suffix)
}
function metadata(app: any) {
  const date = String(app.created_at || '').slice(0, 10).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1 年 $2 月 $3 日')
  // 套打微调（对纸实测）：报销部门的位移见 vAt 的参数。
  // 日期不打印，留空手填 —— 日期本身仍然渲染出来占位，否则这一行的三段会重新分布。
  return `<div class="sf-meta"><span>报销部门：${vFit(app.department, FIT.department, FIT_PT.meta, { dx: 35.28, dy: -8.09, minPt: MIN_PT })}</span><span>${esc(date)}</span><span>报销形式：现　　银</span></div>`
}
function expense(app: any, settings: any, lines: any[], page: number, pages: number): string {
  // 出差人数是整单一个。以前这一格写死成 1，多人出差时单据上永远只显示 1 人；
  // 老登记没有这个字段，读不到仍按 1 人。
  const persons = travelerCount(app)
  const totals = lines.map(line => num(line.allowance_amount) + num(line.city_transport_fee) + num(line.transport_fee) + num(line.hotel_fee) + num(line.meal_allowance) + num(line.insurance_fee) + num(line.ticket_fee) + num(line.meeting_fee))
  const total = totals.reduce((n, v) => n + Math.round(v * 100), 0) / 100
  const reason = [...new Set(lines.map(line => line.purpose).filter(Boolean))].join('；')
  const rows: string[] = []
  for (let i = 0; i < 4; i++) {
    const l = lines[i]
    const date = travelDateParts(l?.travel_date, l?.days)
    // 这张表上没有「交通保险费」「订（退）票费」两列，两项合计并进车船费，
    // 所以明细金额也不再把它们扣掉 —— 扣掉的话金额格和车船费就对不上了。
    const transport = l ? num(l.transport_fee) + num(l.insurance_fee) + num(l.ticket_fee) : 0
    const amount = l ? totals[i] : 0
    rows.push(`<tr class="sf-trip">${i === 0 ? '<td rowspan="4">差<br>旅<br>费</td>' : ''}
      <td class="sf-c-start-date">${v(esc(date.start[1] || ''))}</td><td class="sf-c-start-day">${v(esc(date.start[2] || ''))}</td><td class="sf-c-start-place">${vFit(lastPlaceSegment(l?.start_place), FIT.place, FIT_PT.cell)}</td>
      <td class="sf-c-end-date">${v(esc(date.end[1] || ''))}</td><td class="sf-c-end-day">${v(esc(date.end[2] || ''))}</td><td class="sf-c-end-place">${vFit(lastPlaceSegment(l?.end_place), FIT.place, FIT_PT.cell)}</td>
      <td class="sf-c-persons">${v(l ? String(persons) : '')}</td><td class="sf-c-days">${v(l ? esc(l.days) : '')}</td><td colspan="2" class="sf-c-meal">${vFit(amt(l?.meal_allowance), FIT.meal, FIT_PT.cell)}</td>
      <td class="sf-money sf-c-transport">${vFit(l ? amt(transport) : '', FIT.money, FIT_PT.money)}</td><td class="sf-money sf-c-hotel">${vFit(amt(l?.hotel_fee), FIT.money, FIT_PT.money)}</td><td class="sf-money sf-c-city">${vFit(l ? amt(num(l.allowance_amount) + num(l.city_transport_fee)) : '', FIT.money, FIT_PT.money)}</td><td class="sf-money sf-c-meeting">${vFit(amt(l?.meeting_fee), FIT.money, FIT_PT.money)}</td>${l ? digitCells(amount) : '<td></td>'.repeat(9)}</tr>`)
  }
  return `<section class="school-form"><h1>${title(app, settings, '报销单')}</h1>${metadata(app)}
    <table class="sf-sign"><tr><td>部门负责人</td><td></td><td>分管领导人</td><td></td><td rowspan="2">校长<br>审批</td><td rowspan="2"></td></tr><tr><td>相关部门负责人</td><td></td><td>财务负责人</td><td></td></tr></table>
    <table><colgroup>${[3,2.5,2.5,7,2.5,2.5,7,3,4,4,4,7,7,7,7].map(width => `<col style="width:${width}%">`).join('')}${'<col style="width:3.333%">'.repeat(9)}</colgroup>
    <tr><td colspan="15">报　销　事　由　摘　要</td><td colspan="9">金　额</td></tr>
    <tr class="sf-reason sf-shift-reason"><td colspan="15" rowspan="2" class="sf-left sf-reason-cell">${vFit(reason, FIT.reason * 2, FIT_PT.meta, { minPt: MIN_PT, className: 'sf-reason-wrap' })}</td>${'<td></td>'.repeat(9)}</tr>
    <tr class="sf-reason">${'<td></td>'.repeat(9)}</tr>
    <tr><td rowspan="2"></td><td colspan="3">起点</td><td colspan="3">终点</td><td rowspan="2">人数</td><td rowspan="2">出差天数</td><td colspan="2">伙食补助费</td><td rowspan="2">车船费</td><td rowspan="2">住宿费</td><td rowspan="2">市内交通费</td><td rowspan="2">会务费</td>${'百十万千百十元角分'.split('').map(x => `<td rowspan="2">${x}</td>`).join('')}</tr>
    <tr><td>月</td><td>日</td><td>地点</td><td>月</td><td>日</td><td>地点</td><td>途中</td><td>住勤</td></tr>${rows.join('')}
    <tr class="sf-total"><td colspan="15" class="sf-left sf-upper-cell">合计（大写）：${upperAmountDigits(total)}</td>${digitCells(total)}</tr></table>
    <div class="sf-footer"><span>复核：</span><span>出纳：</span><span>审核：</span><span class="sf-payer">报销人：</span><span>附件　　　张</span></div>
    <div class="sf-note">${pages > 1 ? `第 ${page} / ${pages} 张（本页金额）　` : ''}伙食补助未区分途中、住勤，按原登记合计显示；交通保险费、订（退）票费并入车船费；会务费未登记时留空。</div></section>`
}
function audit(app: any, settings: any): string {
  const lines = app.lines || []
  const purpose = [...new Set(lines.map((line: any) => line.purpose).filter(Boolean))].join('；')
  return `<section class="school-form"><h1>${title(app, settings, '财务支出审核监督表')}</h1><div class="sf-meta" style="justify-content:flex-end">${esc(String(app.created_at || '').slice(0, 10))}</div>
    <table class="sf-audit"><tr><td colspan="2">报销内容（按照会计科目分类）：${vFit(settings.reimbursementSubject, FIT.auditSubject, FIT_PT.audit, { dx: 10.56, minPt: MIN_PT })}</td></tr>
    <tr><td>报销金额：大写　${vFit(rmbUpper(num(app.total_amount)), FIT.auditAmount, FIT_PT.audit, { dx: 2.13, minPt: MIN_PT })}</td><td>小写　${vFit(num(app.total_amount).toFixed(2), FIT.auditAmount, FIT_PT.audit, { dx: 22.13, minPt: MIN_PT })}</td></tr>
    <tr><td>单据　　　张</td><td>附件　　　张</td></tr>
    <tr class="sf-purpose"><td colspan="2">支出用途说明：${vFit(purpose, FIT.auditPurpose, FIT_PT.audit, { dx: -6.29, minPt: MIN_PT })}<br><br><br>经办人：　　　　　　　　　　　　　　　复核人：</td></tr>
    <tr class="sf-review"><td colspan="2">单位民主理财小组审核并签字：</td></tr>
    <tr><td colspan="2">公示时间及情况：</td></tr><tr><td colspan="2">部门批准人：</td></tr></table>
    <div class="sf-note">（注：复核人为发生支出科室主要负责人）</div></section>`
}
export function renderSchoolForms(type: SchoolFormType, applications: any[], settingsBySchool: Record<string, any> = {}): string {
  return `<style>${schoolFormCss}</style>` + applications.map(app => {
    const settings = settingsBySchool[String(app.school_id)] || {}
    if (type === 'school-audit') return audit(app, settings)
    const pages = Math.max(1, Math.ceil((app.lines || []).length / 4))
    return Array.from({ length: pages }, (_, i) => expense(app, settings, (app.lines || []).slice(i * 4, i * 4 + 4), i + 1, pages)).join('')
  }).join('')
}
