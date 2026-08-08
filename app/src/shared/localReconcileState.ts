/**
 * 本地主本改造 · 月结验收结果的留痕与封存门禁（纯函数）。
 *
 * 「一体化与本地完全一致后才能封存」这句话，只有比对当场看一眼是兑现不了的：
 * 关掉页面结果就没了，月结时没人再查。所以每次比对都要落一条记录，月结封存前
 * 回头查这条记录。
 *
 * 光记「通过过」还不够——通过之后再改一笔工资，那次通过就作废了。因此记录里带
 * 一枚**当时三张表内容的指纹**，封存时重算一遍比对：不一致说明验收之后又动过数据，
 * 必须重新比对。
 *
 * 「验收通过」有两条成立路径，写的是同一种记录：
 *   - 机器逐字段比对：选一体化导出文件跑 diff，能查到分；
 *   - 人工核对确认：在一体化界面上核对无误后签字，内外网隔离部署下外网拿不到
 *     导出文件，这是唯一诚实的记法。
 * 强度不同，`bySignoff` 分得清；但指纹作废这一条对两者一视同仁——**签完字再改数据，
 * 那次签字同样作废**，这是门禁里最值钱的一半。
 *
 * 指纹用 FNV-1a 64 位，不是密码学哈希：这里防的是"改了没重新比对"，不是防篡改。
 * 放在 shared 里、不引 node:crypto，是为了渲染层和测试都能直接用。
 */

import type { ReconcileRow } from './salaryReconcile'

export type ReconcileBatchMeta = {
  period?: { year: number; month: number }
  filePath?: string
  /** 该次比对是否完全一致 */
  consistent?: boolean
  /** 比对时三张表该月内容的指纹 */
  fingerprint?: string
  /** 差异人数 */
  diffCount?: number
  /** 比对时间（ISO 字符串），仅用于提示文案 */
  checkedAt?: string
  /**
   * 人工核对确认，而非机器逐字段比对。
   *
   * 内外网隔离部署时外网拿不到一体化导出文件（拿得到就说明反向回传通道还在），
   * 核对是内网那个人在一体化界面上做的。此时唯一诚实的记法就是记下"某人签了字"，
   * 而不是假装跑过 diff。留痕里必须分得清，否则事后无从判断这个月验到什么程度。
   */
  bySignoff?: boolean
  /** 人工核对时填的说明，例如核对了哪些口径 */
  signoffNote?: string
}

/** 验收方式的中文说法，供提示与留痕使用。 */
export function reconcileMethodLabel(meta: ReconcileBatchMeta | undefined): string {
  if (!meta) return '未验收'
  return meta.bySignoff ? '人工核对确认' : '机器逐字段比对'
}

export type SealGateRejection = {
  reason: 'never-reconciled' | 'not-consistent' | 'stale'
  message: string
}

/**
 * 数值化归一，吸收 1234.5 / "1234.50" 这类同值不同写法，避免误判成"改过"。
 *
 * 长度超过 15 位的不做数值化：证件号码是 18 位，转成 number 会丢精度，
 * 保留原文本更稳妥（这里要的是稳定，不是紧凑）。
 */
function normalizeValue(value: unknown): string {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  if (raw.length <= 15) {
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) return parsed.toFixed(4)
  }
  return raw
}

/** FNV-1a 64 位，用 BigInt 保证跨平台结果一致。 */
function fnv1a64(text: string): string {
  const prime = 0x100000001b3n
  const mask = 0xffffffffffffffffn
  let hash = 0xcbf29ce484222325n
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index))
    hash = (hash * prime) & mask
  }
  return hash.toString(16).padStart(16, '0')
}

/**
 * 三张表某月内容的指纹。
 *
 * 先按证件号码排序、再按字段名排序，保证与查询顺序无关——否则换一次
 * SELECT 顺序就会假报"数据变了"。
 */
export function computeLocalReconcileFingerprint(rows: readonly ReconcileRow[]): string {
  const lines = rows
    .map((row) => {
      const fields = Object.keys(row.values)
        .sort()
        .map((field) => `${field}=${normalizeValue(row.values[field])}`)
        .join('')
      return `${String(row.idCard ?? '').trim().toUpperCase()}${fields}`
    })
    .sort()
  return `${rows.length}:${fnv1a64(lines.join(''))}`
}

/** 从 operation_batches.meta_json 里取回验收记录。 */
export function parseReconcileBatchMeta(value: string | null | undefined): ReconcileBatchMeta {
  try {
    const parsed = JSON.parse(value ?? '{}') as Record<string, unknown>
    return {
      period: parsed.period as { year: number; month: number } | undefined,
      filePath: typeof parsed.filePath === 'string' ? parsed.filePath : undefined,
      consistent: parsed.consistent === true,
      fingerprint: typeof parsed.fingerprint === 'string' ? parsed.fingerprint : undefined,
      diffCount: Number(parsed.diffCount) || 0,
      checkedAt: typeof parsed.checkedAt === 'string' ? parsed.checkedAt : undefined,
      bySignoff: parsed.bySignoff === true,
      signoffNote: typeof parsed.signoffNote === 'string' ? parsed.signoffNote : undefined
    }
  } catch {
    // 记录读不出来就当"没通过"，绝不因为字段缺失而放行封存。
    return { consistent: false }
  }
}

/**
 * 封存门禁：该月最近一次验收比对，是否足以放行月结。
 *
 * @param latest 该月最近一次 `local-master.reconcile` 记录；从未比对过传 undefined
 * @param currentFingerprint 三张表该月内容的当前指纹
 * @returns 放行返回 null，拦截返回原因与话术
 */
export function evaluateSealReconcileGate(
  latest: ReconcileBatchMeta | undefined,
  currentFingerprint: string
): SealGateRejection | null {
  if (!latest) {
    return {
      reason: 'never-reconciled',
      message:
        '这个月还没有做过「月结验收比对」，不能封存。' +
        '请先从一体化导出当月工资，执行月结验收比对，确认两边完全一致后再月结。'
    }
  }
  if (!latest.consistent) {
    return {
      reason: 'not-consistent',
      message:
        `最近一次「月结验收比对」未通过（${latest.diffCount || 0} 人存在差异），不能封存。` +
        '请逐条裁决差异后重新比对，通过后再月结。'
    }
  }
  if (!latest.fingerprint || latest.fingerprint !== currentFingerprint) {
    return {
      reason: 'stale',
      message:
        '「月结验收比对」通过之后，三张工资表又发生了改动，那次验收已经作废，不能封存。' +
        '请重新做一次月结验收比对。'
    }
  }
  return null
}
