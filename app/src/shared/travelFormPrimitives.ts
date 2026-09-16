// 差旅纸质单据的公共小工具：转义、套打值包装、人民币大写。
//
// 桌面端的单据渲染（TravelReimbursementDocuments.vue）和两张学校样表
// （travelSchoolForms.ts，同时被 travel-web 打包用）本来各抄了一份，其中人民币大写
// 那四十行是逐字重复的 —— 两份大写算法迟早会分岔，而分岔的后果是同一笔钱在两张
// 纸上写出不同的大写金额。合成一份。
//
// 注意：**金额显示格式没有合并**。学校样表要两位小数，登记单/报销单要"整数不带小数位"
// 以对齐印刷好的格子，这是两套不同的纸面要求，不是重复。

// 出差地点录入时是空格分级的（「江苏省 宿迁市 沭阳县 扎下镇」「江苏省 南京市」「北京市」），
// 四张单据的地点格子都很窄，一律只打末一级：扎下镇 / 南京市 / 北京市。
// 手填的自由文本没有分隔符（比如「沭阳县桑墟镇」），拆不出层级就原样保留，不瞎截。
export function lastPlaceSegment(value: unknown): string {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : ''
}

export function toFiniteNumber(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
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
