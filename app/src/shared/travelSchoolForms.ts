// 网页端和桌面端共用两张学校纸质样表；不改变审批状态，也不生成签名。
export type SchoolFormType = 'school-expense' | 'school-audit'
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!))
const num = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0
const amt = (value: unknown) => num(value) ? num(value).toFixed(2) : ''
// 套打（单据是印刷好的）时只打填写的内容：值一律包一层 .tv-v，
// 打印侧把整页 visibility:hidden、只放行 .tv-v，版面几何一点不动。
const v = (content: unknown) => {
  const text = String(content ?? '')
  return text === '' ? '' : `<span class="tv-v">${text}</span>`
}
const sum = (lines: any[], key: string) => lines.reduce((total, line) => total + Math.round(num(line[key]) * 100), 0) / 100
function rmbUpper(value: number) {
  const cents = Math.round(num(value) * 100)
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


export const schoolFormCss = `
@page schoolForm { size: A4 landscape; margin: 12mm; }
.school-form { page: schoolForm; width: 267mm; box-sizing: border-box; margin: 0 auto; padding: 5mm 0; color:#000; background:#fff; font: 14px SimSun, '宋体', serif; break-after: page; }
.school-form:last-child { break-after: auto; }
.school-form h1 { text-align:center; font: bold 27px SimSun, '宋体', serif; margin: 0 0 8mm; letter-spacing: 3px; }
.school-form .sf-meta, .school-form .sf-footer { display:flex; justify-content:space-between; margin: 3mm 0; }
.school-form table { width:100%; border-collapse:collapse; table-layout:fixed; }
.school-form td, .school-form th { border:1px solid #000; padding: 1mm; font-weight:normal; text-align:center; overflow-wrap:anywhere; }
.school-form .sf-sign td { height: 10mm; }
.school-form .sf-reason td { height: 8mm; }
.school-form .sf-trip td { height: 8mm; }
.school-form .sf-trip .sf-money { white-space:nowrap; font-size:12px; padding:0.5mm; }
.school-form .sf-total td { height: 9mm; }
.school-form .sf-left { text-align:left; }
.school-form .sf-audit td { text-align:left; padding: 2mm; }
.school-form .sf-audit tr { height: 12mm; }
.school-form .sf-audit .sf-purpose { height: 32mm; vertical-align:top; }
.school-form .sf-audit .sf-review { height: 32mm; vertical-align:top; }
.school-form .sf-note { margin-top: 3mm; font-size:12px; }
@media screen { .school-form { margin:12px auto; padding:12px; border:1px solid #ddd; } }
`
function digitCells(amount: number): string {
  const cents = Math.round(amount * 100)
  if (cents < 0 || cents > 999999999) throw new Error('金额超出学校报销单金额格范围')
  return String(cents).padStart(9, ' ').split('').map(d => `<td>${v(d.trim())}</td>`).join('')
}
function title(app: any, settings: any, suffix: string) {
  return esc((settings.unitName || app.school_name || app.unit_name || '') + suffix)
}
function metadata(app: any) {
  const date = String(app.created_at || '').slice(0, 10).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1 年 $2 月 $3 日')
  return `<div class="sf-meta"><span>报销部门：${v(esc(app.department || ''))}</span><span>${v(esc(date))}</span><span>报销形式：现　　银</span></div>`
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
      <td>${v(esc(date[1] || ''))}</td><td>${v(esc(date[2] || ''))}</td><td>${v(esc(l?.start_place || ''))}</td>
      <td>${v(esc(date[1] || ''))}</td><td>${v(esc(date[2] || ''))}</td><td>${v(esc(l?.end_place || ''))}</td>
      <td>${v(l ? '1' : '')}</td><td>${v(l ? esc(l.days) : '')}</td><td colspan="2">${v(amt(l?.meal_allowance))}</td>
      <td class="sf-money">${v(amt(l?.transport_fee))}</td><td class="sf-money">${v(amt(l?.hotel_fee))}</td><td class="sf-money">${v(l ? amt(num(l.allowance_amount) + num(l.city_transport_fee)) : '')}</td><td></td>${l ? digitCells(amount) : '<td></td>'.repeat(9)}</tr>`)
  }
  return `<section class="school-form"><h1>${title(app, settings, '报销单')}</h1>${metadata(app)}
    <table class="sf-sign"><tr><td>部门负责人</td><td></td><td>分管领导人</td><td></td><td rowspan="2">校长<br>审批</td><td rowspan="2"></td></tr><tr><td>相关部门负责人</td><td></td><td>财务负责人</td><td></td></tr></table>
    <table><colgroup>${[3,2.5,2.5,7,2.5,2.5,7,3,4,4,4,7,7,7,7].map(width => `<col style="width:${width}%">`).join('')}${'<col style="width:3.333%">'.repeat(9)}</colgroup>
    <tr><td colspan="15">报　销　事　由　摘　要</td><td colspan="9">金　额</td></tr>
    <tr class="sf-reason"><td colspan="15" class="sf-left">${v(esc(app.applicant_name))}：${v(esc(reason))}</td>${'<td></td>'.repeat(9)}</tr>
    <tr class="sf-reason"><td colspan="15" class="sf-left">${other ? `交通保险费 ${v(amt(sum(lines, 'insurance_fee')) || '0.00')} 元；订（退）票费 ${v(amt(sum(lines, 'ticket_fee')) || '0.00')} 元` : ''}</td>${other ? digitCells(other) : '<td></td>'.repeat(9)}</tr>
    <tr><td rowspan="2"></td><td colspan="3">起点</td><td colspan="3">终点</td><td rowspan="2">人数</td><td rowspan="2">出差天数</td><td colspan="2">伙食补助费</td><td rowspan="2">车船费</td><td rowspan="2">住宿费</td><td rowspan="2">市内交通费</td><td rowspan="2">会务费</td>${'百十万千百十元角分'.split('').map(x => `<td rowspan="2">${x}</td>`).join('')}</tr>
    <tr><td>月</td><td>日</td><td>地点</td><td>月</td><td>日</td><td>地点</td><td>途中</td><td>住勤</td></tr>${rows.join('')}
    <tr class="sf-total"><td colspan="15" class="sf-left">合计（大写）：${v(rmbUpper(total))}</td>${digitCells(total)}</tr></table>
    <div class="sf-footer"><span>复核：</span><span>出纳：</span><span>审核：</span><span>报销人：</span><span>附件　　　张</span></div>
    <div class="sf-note">${pages > 1 ? `第 ${page} / ${pages} 张（本页金额）　` : ''}伙食补助未区分途中、住勤，按原登记合计显示；会务费未登记时留空。</div></section>`
}
function audit(app: any, settings: any): string {
  const lines = app.lines || []
  const purpose = [...new Set(lines.map((line: any) => line.purpose).filter(Boolean))].join('；')
  return `<section class="school-form"><h1>${title(app, settings, '财务支出审核监督表')}</h1><div class="sf-meta" style="justify-content:flex-end">${v(esc(String(app.created_at || '').slice(0, 10)))}</div>
    <table class="sf-audit"><tr><td colspan="2">报销内容（按照会计科目分类）：${v(esc(settings.reimbursementSubject || ''))}</td></tr>
    <tr><td>报销金额：大写　${v(rmbUpper(num(app.total_amount)))}</td><td>小写　${v(num(app.total_amount).toFixed(2))}</td></tr>
    <tr><td>单据　　　张</td><td>附件　　　张</td></tr>
    <tr class="sf-purpose"><td colspan="2">支出用途说明：${v(esc(app.applicant_name))}　${v(esc(purpose))}<br><br><br>经办人：　　　　　　　　　　　　　　　复核人：</td></tr>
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
