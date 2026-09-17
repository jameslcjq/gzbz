// 网页端和桌面端共用两张学校纸质样表；不改变审批状态，也不生成签名。
// 转义、套打值包装、人民币大写三件套与桌面端的单据渲染共用一份实现，见 travelFormPrimitives。
// 金额格式没有共用：这两张表要两位小数，登记单/报销单要"整数不带小数位"对齐印刷格子。
import {
  escapeFormHtml as esc,
  lastPlaceSegment,
  printedValue as v,
  printedValueAt as vAt,
  rmbUpper,
  toFiniteNumber as num
} from './travelFormPrimitives'

export type SchoolFormType = 'school-expense' | 'school-audit'
const amt = (value: unknown) => num(value) ? num(value).toFixed(2) : ''
const sum = (lines: any[], key: string) => lines.reduce((total, line) => total + Math.round(num(line[key]) * 100), 0) / 100


export const schoolFormCss = `
@page schoolForm { size: A4 landscape; margin: 12mm; }
/* 打印字体与 E:\打印 项目（微软雅黑常规）及网页端针打 print-plq.css 同一口径：
   宋体笔画细，套打到印刷好的单据上发虚。字号保持不变，格子是印死的。 */
.school-form { page: schoolForm; width: 267mm; box-sizing: border-box; margin: 0 auto; padding: 5mm 0; color:#000; background:#fff; font: 14px "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif; break-after: page; }
.school-form:last-child { break-after: auto; }
.school-form h1 { text-align:center; font: bold 27px "Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif; margin: 0 0 8mm; letter-spacing: 3px; }
.school-form .sf-meta, .school-form .sf-footer { display:flex; justify-content:space-between; margin: 3mm 0; }
.school-form table { width:100%; border-collapse:collapse; table-layout:fixed; }
.school-form td, .school-form th { border:1px solid #000; padding: 1mm; font-weight:normal; text-align:center; overflow-wrap:anywhere; }
.school-form .sf-sign td { height: 10mm; }
.school-form .sf-reason td { height: 8mm; }
.school-form .sf-trip td { height: 8mm; }
.school-form .sf-trip .sf-money { white-space:nowrap; font-size:12px; padding:0.5mm; }
.school-form .sf-total td { height: 9mm; }
/* 合计（大写）：纸上印好了「仟佰拾万仟佰拾元角分」，只打数字。
   整排从分位起右对齐，每个数字占一个固定宽度的格，和印好的单位一一对上。
   --sf-upper-slot 是格宽，--sf-upper-right 是整排距右边的距离；
   实际纸张对不准时改这两个值，不要去动金额或大写的算法。 */
.school-form .sf-upper-cell { position: relative; }
.school-form .sf-upper-digits {
  position: absolute;
  right: var(--sf-upper-right, 6mm);
  top: 0;
  display: flex;
  flex-direction: row;
}
.school-form .sf-upper-slot {
  display: inline-block;
  width: var(--sf-upper-slot, 7mm);
  text-align: center;
}
/* 行级套打微调（对纸实测）。用 relative 只挪打出来的内容，表格几何不动。
   报销事由摘要 +3cm；明细行再 +2cm；合计行上移 2cm；报销人上移 2cm；
   右边那排金额数字格整体左移 2cm。 */
.school-form .sf-shift-reason td { position: relative; left: 30mm; }
.school-form .sf-trip td { position: relative; left: 20mm; }
.school-form .sf-total td { position: relative; top: -20mm; }
/* 写成 td.sf-amount-cell 是为了和 .sf-trip td 同优先级、且排在它后面：
   金额格在明细行里，不写 td 会被明细行那条 left:20mm 盖掉。
   金额这一列不跟明细行右移，它自己往左 2cm。 */
.school-form td.sf-amount-cell { position: relative; left: -20mm; }
.school-form .sf-footer .sf-payer { position: relative; top: -20mm; }
.school-form .sf-left { text-align:left; }
/* 审核监督表的字放大 2 号（基准 14px ≈ 10.5pt，这里 12.5pt）。
   只放大打出来的值，不动单元格字号 —— 单元格字号一动行高就变，格子全串位。 */
.school-form .sf-audit .tv-v { font-size: 12.5pt; }
.school-form .sf-audit td { text-align:left; padding: 2mm; }
.school-form .sf-audit tr { height: 12mm; }
.school-form .sf-audit .sf-purpose { height: 32mm; vertical-align:top; }
.school-form .sf-audit .sf-review { height: 32mm; vertical-align:top; }
.school-form .sf-note { margin-top: 3mm; font-size:12px; }
@media screen { .school-form { margin:12px auto; padding:12px; border:1px solid #ddd; } }
`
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
  return String(cents).padStart(9, ' ').split('').map(d => `<td class="sf-amount-cell">${v(d.trim())}</td>`).join('')
}
function title(app: any, settings: any, suffix: string) {
  return esc((settings.unitName || app.school_name || app.unit_name || '') + suffix)
}
function metadata(app: any) {
  const date = String(app.created_at || '').slice(0, 10).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1 年 $2 月 $3 日')
  // 套打微调（对纸实测）：报销部门向右 2cm。
  // 日期不打印，留空手填 —— 日期本身仍然渲染出来占位，否则这一行的三段会重新分布。
  return `<div class="sf-meta"><span>报销部门：${vAt(esc(app.department || ''), 20)}</span><span>${esc(date)}</span><span>报销形式：现　　银</span></div>`
}
function expense(app: any, settings: any, lines: any[], page: number, pages: number): string {
  const totals = lines.map(line => num(line.allowance_amount) + num(line.city_transport_fee) + num(line.transport_fee) + num(line.hotel_fee) + num(line.meal_allowance) + num(line.insurance_fee) + num(line.ticket_fee))
  const total = totals.reduce((n, v) => n + Math.round(v * 100), 0) / 100
  const other = sum(lines, 'insurance_fee') + sum(lines, 'ticket_fee')
  const reason = [...new Set(lines.map(line => line.purpose).filter(Boolean))].join('；')
  const rows: string[] = []
  for (let i = 0; i < 4; i++) {
    const l = lines[i]
    const date = String(l?.travel_date || '').split('-')
    const amount = l ? totals[i] - num(l.insurance_fee) - num(l.ticket_fee) : 0
    rows.push(`<tr class="sf-trip">${i === 0 ? '<td rowspan="4">差<br>旅<br>费</td>' : ''}
      <td>${v(esc(date[1] || ''))}</td><td>${v(esc(date[2] || ''))}</td><td>${v(esc(lastPlaceSegment(l?.start_place)))}</td>
      <td>${v(esc(date[1] || ''))}</td><td>${v(esc(date[2] || ''))}</td><td>${v(esc(lastPlaceSegment(l?.end_place)))}</td>
      <td>${v(l ? '1' : '')}</td><td>${v(l ? esc(l.days) : '')}</td><td colspan="2">${v(amt(l?.meal_allowance))}</td>
      <td class="sf-money">${v(amt(l?.transport_fee))}</td><td class="sf-money">${v(amt(l?.hotel_fee))}</td><td class="sf-money">${v(l ? amt(num(l.allowance_amount) + num(l.city_transport_fee)) : '')}</td><td></td>${l ? digitCells(amount) : '<td></td>'.repeat(9)}</tr>`)
  }
  return `<section class="school-form"><h1>${title(app, settings, '报销单')}</h1>${metadata(app)}
    <table class="sf-sign"><tr><td>部门负责人</td><td></td><td>分管领导人</td><td></td><td rowspan="2">校长<br>审批</td><td rowspan="2"></td></tr><tr><td>相关部门负责人</td><td></td><td>财务负责人</td><td></td></tr></table>
    <table><colgroup>${[3,2.5,2.5,7,2.5,2.5,7,3,4,4,4,7,7,7,7].map(width => `<col style="width:${width}%">`).join('')}${'<col style="width:3.333%">'.repeat(9)}</colgroup>
    <tr><td colspan="15">报　销　事　由　摘　要</td><td colspan="9">金　额</td></tr>
    <tr class="sf-reason sf-shift-reason"><td colspan="15" class="sf-left">${v(esc(reason))}</td>${'<td></td>'.repeat(9)}</tr>
    <tr class="sf-reason"><td colspan="15" class="sf-left">${other ? `交通保险费 ${v(amt(sum(lines, 'insurance_fee')) || '0.00')} 元；订（退）票费 ${v(amt(sum(lines, 'ticket_fee')) || '0.00')} 元` : ''}</td>${other ? digitCells(other) : '<td></td>'.repeat(9)}</tr>
    <tr><td rowspan="2"></td><td colspan="3">起点</td><td colspan="3">终点</td><td rowspan="2">人数</td><td rowspan="2">出差天数</td><td colspan="2">伙食补助费</td><td rowspan="2">车船费</td><td rowspan="2">住宿费</td><td rowspan="2">市内交通费</td><td rowspan="2">会务费</td>${'百十万千百十元角分'.split('').map(x => `<td rowspan="2">${x}</td>`).join('')}</tr>
    <tr><td>月</td><td>日</td><td>地点</td><td>月</td><td>日</td><td>地点</td><td>途中</td><td>住勤</td></tr>${rows.join('')}
    <tr class="sf-total"><td colspan="15" class="sf-left sf-upper-cell">合计（大写）：${upperAmountDigits(total)}</td>${digitCells(total)}</tr></table>
    <div class="sf-footer"><span>复核：</span><span>出纳：</span><span>审核：</span><span class="sf-payer">报销人：${v(esc(app.applicant_name))}</span><span>附件　　　张</span></div>
    <div class="sf-note">${pages > 1 ? `第 ${page} / ${pages} 张（本页金额）　` : ''}伙食补助未区分途中、住勤，按原登记合计显示；会务费未登记时留空。</div></section>`
}
function audit(app: any, settings: any): string {
  const lines = app.lines || []
  const purpose = [...new Set(lines.map((line: any) => line.purpose).filter(Boolean))].join('；')
  return `<section class="school-form"><h1>${title(app, settings, '财务支出审核监督表')}</h1><div class="sf-meta" style="justify-content:flex-end">${esc(String(app.created_at || '').slice(0, 10))}</div>
    <table class="sf-audit"><tr><td colspan="2">报销内容（按照会计科目分类）：${vAt(esc(settings.reimbursementSubject || ''), 20)}</td></tr>
    <tr><td>报销金额：大写　${vAt(rmbUpper(num(app.total_amount)), 30)}</td><td>小写　${vAt(num(app.total_amount).toFixed(2), 30)}</td></tr>
    <tr><td>单据　　　张</td><td>附件　　　张</td></tr>
    <tr class="sf-purpose"><td colspan="2">支出用途说明：${vAt(esc(purpose), 40)}<br><br><br>经办人：　　　　　　　　　　　　　　　复核人：</td></tr>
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
