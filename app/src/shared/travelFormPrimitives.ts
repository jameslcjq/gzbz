// 差旅纸质单据的公共小工具：转义、套打值包装、人民币大写。
//
// 桌面端的单据渲染（TravelReimbursementDocuments.vue）和两张学校样表
// （travelSchoolForms.ts，同时被 travel-web 打包用）本来各抄了一份，其中人民币大写
// 那四十行是逐字重复的 —— 两份大写算法迟早会分岔，而分岔的后果是同一笔钱在两张
// 纸上写出不同的大写金额。合成一份。
//
// 注意：**金额显示格式没有合并**。学校样表要两位小数，登记单/报销单要"整数不带小数位"
// 以对齐印刷好的格子，这是两套不同的纸面要求，不是重复。

// 行政区划后缀。省/市/县/镇/街道 是用户点名要省的，区/乡/自治区 是同一类东西，
// 一起省掉才不会出现「扎下」和「鼓楼区」混在一张表上。长的放前面，免得
// 「内蒙古自治区」先被「区」吃掉一个字。
const ADMIN_SUFFIX = /(?:壮族自治区|回族自治区|维吾尔自治区|特别行政区|自治区|自治县|自治州|街道|地区|盟|旗|省|市|区|县|镇|乡)$/u

// 出差地点录入时是空格分级的（「江苏省 宿迁市 沭阳县 扎下镇」「江苏省 南京市」「北京市」），
// 四张单据的地点格子都很窄：只取末一级，再把行政区划后缀去掉 —— 扎下 / 南京 / 北京。
// 手填的自由文本没有分隔符（比如「沭阳县桑墟镇」），拆不出层级就只去尾缀，不瞎截。
// 整串就是一个后缀时（「市」「北京市」里的「市」这种极端情况）保留原值，别打出空白。
export function lastPlaceSegment(value: unknown): string {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean)
  const last = parts.length ? parts[parts.length - 1] : ''
  const trimmed = last.replace(ADMIN_SUFFIX, '')
  return trimmed || last
}

/**
 * 套打微调：把某个值单独挪一点，用于纸上格子和版面对不齐的地方。
 * 用 position:relative —— 只动这个值打出来的位置，不影响版面几何，
 * 旁边的格线和其他值一点不动。dx 正数向右、dy 正数向下，单位 mm。
 */
export function printedValueAt(content: unknown, dx = 0, dy = 0): string {
  const text = String(content ?? '')
  if (text === '') return ''
  if (!dx && !dy) return printedValue(text)
  return `<span class="tv-v" style="position:relative;left:${dx}mm;top:${dy}mm">${text}</span>`
}

// 四张单据都是印刷好的，格子是纸上一个固定的物理框。
// **任何一格都不允许换行**：第二行必然落到格线外，而且行一变高就把下面
// 所有行顶下去——版面总高跟着变，纵向拉伸比例跟着变，整张表错行。
// （真出过：示例数据事由短、不换行，真实数据事由长、换了行，
// 同一套参数打出来差 5mm。）
//
// 所以文本值统一走这三步：不换行 → 按格宽缩字号 → 缩到下限还放不下就截断。
// 字宽估算：全角字宽≈字号（1em），pt→mm 取 0.3528，半角按半个算。
const MM_PER_PT = 0.3528

export function textUnits(text: string): number {
  return [...text].reduce((sum, ch) => sum + ((ch.charCodeAt(0) < 256) ? 0.5 : 1), 0)
}

/** 一行装不下就缩字号，不换行。有下限，缩到看不清就没意义了。 */
export function fitFontPt(text: string, widthMm: number, basePt: number, minPt = 6): number {
  const units = textUnits(text)
  if (!units || !(widthMm > 0)) return basePt
  const fit = widthMm / (units * MM_PER_PT)
  return Math.max(minPt, Math.min(basePt, Math.floor(fit * 2) / 2))
}

/** 缩到下限还装不下：按这个字号能放的字数截断，末尾加「…」。 */
export function clipToWidth(text: string, widthMm: number, pt: number): string {
  if (!(widthMm > 0) || !(pt > 0)) return text
  const budget = widthMm / (pt * MM_PER_PT)
  if (textUnits(text) <= budget) return text
  let used = 1 // 省略号自己占一个全角位
  let kept = ''
  for (const ch of text) {
    const width = (ch.charCodeAt(0) < 256) ? 0.5 : 1
    if (used + width > budget) break
    used += width
    kept += ch
  }
  return kept + '…'
}

/**
 * 印刷单据上的一格：不换行 + 按格宽自适应字号 + 装不下就截断 + 可选套打微调。
 *
 * 传进来的是**原文**，转义在内部做：先截断后转义，否则会把 &amp; 这类实体
 * 切成半截；字宽也得按原文算，按转义后的算会把一个字当成五个。
 * 字号写成行内样式，会盖过 CSS 里同一个值的 font-size——要改基准字号改 basePt。
 */
export function printedValueFit(
  content: unknown,
  widthMm: number,
  basePt: number,
  options: { minPt?: number; dx?: number; dy?: number; className?: string } = {}
): string {
  const raw = String(content ?? '')
  if (raw === '') return ''
  const { minPt = 6, dx = 0, dy = 0, className = '' } = options
  const pt = fitFontPt(raw, widthMm, basePt, minPt)
  const text = escapeFormHtml(clipToWidth(raw, widthMm, pt))
  const shift = dx || dy ? `position:relative;left:${dx}mm;top:${dy}mm;` : ''
  return `<span class="tv-v${className ? ' ' + className : ''}" style="${shift}font-size:${pt}pt">${text}</span>`
}

export function toFiniteNumber(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * 费用金额的显示口径：0 留空，整数不带小数位，有小数才打两位以内（不补尾零）。
 *
 * 差旅费报销单和学校报销单**是配套打印、钉在一起的同一笔报销**，所以必须共用一份：
 * 两边各留一份拷贝的话，哪天有人改了其中一份，同一笔 320 元就会在两张纸上
 * 印成 `320` 和 `320.00`。人民币大写当初就是这么合并的，理由一模一样。
 *
 * 注意这只管**费用列**。金额格（学校表的 digitCells）和合计大写仍按「分」逐位拆，
 * 因为纸上那排格子本来就印了「角」「分」两列，必须逐位对上。
 */
export function printedAmount(value: unknown): string {
  const n = toFiniteNumber(value)
  if (n === 0) return ''
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

export function escapeFormHtml(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!)
  )
}

// 套打（单据是印刷好的）时只打填写的内容：值一律包一层 .tv-v，
// 打印侧把整页 visibility:hidden、只放行 .tv-v。用 visibility 而不是 display，
// 因为隐藏的表格线和固定文字仍然占位，值才能落在原来那个格子上。
export function printedValue(content: unknown): string {
  const text = String(content ?? '')
  return text === '' ? '' : `<span class="tv-v">${text}</span>`
}

// 人民币大写：240 → 贰佰肆拾元整
export function rmbUpper(value: number): string {
  const cents = Math.round(toFiniteNumber(value) * 100)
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
