/**
 * 业务数据根目录选哪一个。
 *
 * 候选是「D 盘 → C 盘 → 家目录」，见 `payrollInstance.buildBusinessRootCandidates`。
 * 原先只靠「哪个候选下面已经有 gzbzdata」来判断，这在盘临时不可用时会把数据劈成两份：
 *
 *   1. D 盘没插（移动硬盘、域策略抖动），启动时找不到既有目录，于是在 C 盘新建一个空库；
 *   2. 用户在这个空库里录了一天的数据；
 *   3. D 盘回来了，下次启动第一轮又命中 D 盘的旧库——C 盘那天的数据从此看不见，
 *      而且两边都「正常」，没有任何提示。
 *
 * 所以选定之后要**钉住**：把实际落点记到一个与业务盘无关的位置（userData），
 * 之后每次启动都认这个记录。钉住的盘不可用时**不另起炉灶**，直接判定为失败，
 * 由主进程弹窗说明——宁可启动不了，也不能让数据分叉。
 */

export type DataRootReason = 'pinned' | 'existing' | 'created' | 'failed'

export interface DataRootDecisionInput {
  /** 按优先级排好的候选根目录。 */
  candidates: readonly string[]
  /** 上次钉住的根目录；没有钉过就不传。 */
  pinnedRoot?: string
  /** 该候选下面是否已经有数据目录。 */
  hasDataDir: (root: string) => boolean
  /** 该候选能否创建并写入。 */
  canCreateAndWrite: (root: string) => boolean
}

export interface DataRootDecision {
  root: string
  candidates: string[]
  reason: DataRootReason
  /** 没落在首选（通常是 D 盘）上。 */
  usedFallback: boolean
  /** 需要把这个根写进钉住记录。已经钉住且一致时为 false。 */
  shouldPin: boolean
  failureMessage?: string
}

export function decideDataRoot(input: DataRootDecisionInput): DataRootDecision {
  const candidates = [...input.candidates]
  const preferred = candidates[0] ?? ''
  const pinned = String(input.pinnedRoot ?? '').trim()

  if (pinned) {
    // 钉住的盘还在，就用它——哪怕首选盘此刻也可用。切回去会丢掉钉住期间录的数据。
    if (input.hasDataDir(pinned) || input.canCreateAndWrite(pinned)) {
      return {
        root: pinned,
        candidates,
        reason: 'pinned',
        usedFallback: pinned !== preferred,
        shouldPin: false
      }
    }
    // 钉住的盘不可用：**不换地方**。换了就是两套数据各自往前走，
    // 而且以后无论哪一边都不完整。让启动失败、把话说清楚，比默默分叉好。
    return {
      root: pinned,
      candidates,
      reason: 'failed',
      usedFallback: pinned !== preferred,
      shouldPin: false,
      failureMessage:
        `数据目录 ${pinned} 当前不可用（上次就用的是这里）。` +
        '为避免在别处新建空库、把数据劈成两份，程序不会自动换位置。' +
        '请确认磁盘或网络位置可访问后重试。'
    }
  }

  // 没钉过（首次安装，或从旧版本升上来）：沿用原来的两轮判断，选完立刻钉住。
  for (const candidate of candidates) {
    if (input.hasDataDir(candidate)) {
      return {
        root: candidate,
        candidates,
        reason: 'existing',
        usedFallback: candidate !== preferred,
        shouldPin: true
      }
    }
  }
  for (const candidate of candidates) {
    if (input.canCreateAndWrite(candidate)) {
      return {
        root: candidate,
        candidates,
        reason: 'created',
        usedFallback: candidate !== preferred,
        shouldPin: true
      }
    }
  }

  return {
    root: preferred,
    candidates,
    reason: 'failed',
    usedFallback: false,
    shouldPin: false,
    failureMessage: `无法创建或写入数据目录，已尝试：${candidates.join('、')}`
  }
}
