// 工资报账页的状态提示文案映射。
//
// 硬约束（见 docs/待审核方案-操作指引.md）：
//   业务事实复用现有状态和校验；本模块只做「状态 → 文案」的翻译，不另造任何资格判断。
//   月结资格由调用方传入 canArchiveRun(row) 的结果，这里不重新实现那四个条件。
//
// 首批只描述两个归属可确定的对象：
//   1. 页面选中的月份（自然月，与三张工资表的业务期间无关）；
//   2. 选中的那条历史记录自身的字段。
// 明确不描述：上次操作结果（切月不清空）、当前材料是否齐全
// （refreshSourceVersions 失败保留旧列表且无防竞态）、报表加载进度、回写确认进行到哪一步。

export type GuidanceTone = 'info' | 'warning' | 'success'

export type GuidanceRunInput = {
  id?: number | null
  /** 直接用 MonthlyPayrollRun.createdAt 原值，与页面其他处显示方式一致，不另行格式化。 */
  createdAt?: string | null
  archivedAt?: string | null
  isOutdated?: boolean
  outdatedReason?: string | null
  /** 调用方传 canArchiveRun(row) 的结果。 */
  canArchive: boolean
}

export type GuidanceInput = {
  /** selectedMonthDisplay，例如 2026年9月。 */
  monthDisplay: string
  /** isSelectedMonthCurrent：比较的是自然月。 */
  isCurrentNaturalMonth: boolean
  /** selectedHistoryRun，没有则为 null。 */
  run: GuidanceRunInput | null
}

export type GuidanceLine = { text: string; tone: GuidanceTone }

export type GuidanceResult = {
  month: GuidanceLine
  record: GuidanceLine
}

function trimmed(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

function monthLine(input: GuidanceInput): GuidanceLine {
  const label = trimmed(input.monthDisplay) || '当前月份'
  if (input.isCurrentNaturalMonth) {
    return { text: `当前查看：${label}`, tone: 'info' }
  }
  // 后半句沿用 runGenerate 的既有提示原话。
  return {
    text: `当前查看：${label}（非当前自然月）。工资报账只能处理当月业务，请切回当前月份。`,
    tone: 'warning'
  }
}

/**
 * 记录标识必须带编号或生成时间：pickLatestMonthRun 是「已月结优先、再按 id 降序」，
 * 默认选中的未必是最新生成的那条，不标出来会让人认错对象。
 */
function runLabel(run: GuidanceRunInput): string {
  const hasId = typeof run.id === 'number' && Number.isFinite(run.id)
  const created = trimmed(run.createdAt)
  if (hasId && created) return `记录 #${run.id}（生成于 ${created}）`
  if (hasId) return `记录 #${run.id}`
  if (created) return `记录（生成于 ${created}）`
  return '本月记录'
}

function recordLine(run: GuidanceRunInput | null): GuidanceLine {
  if (!run) return { text: '本月暂无报账记录。', tone: 'info' }

  const label = runLabel(run)

  // 判断顺序与 canArchiveRun 的条件一致：已月结、已过期时它必然为 false。
  if (trimmed(run.archivedAt)) {
    return {
      text: `${label}：已月结。本月不能再做工资报账或重新生成报表。`,
      tone: 'info'
    }
  }

  if (run.isOutdated) {
    const reason = trimmed(run.outdatedReason)
    return {
      text: reason ? `${label}：已过期——${reason}` : `${label}：已过期。`,
      tone: 'warning'
    }
  }

  if (run.canArchive) {
    // 只说「可发起」：后端会按月份重新选择该月最新、未过期、未归档的记录，
    // 可能仍是这条，也可能是另一条；之后还有社保产物与工资表期间两道校验。
    return { text: `${label}：可发起月结。`, tone: 'success' }
  }

  // 不复制既有那句「社保文件未补齐」——缺的可能是 insuranceImportPath 而非社保源文件。
  return { text: `${label}：暂不满足月结条件。`, tone: 'warning' }
}

export function buildMonthlyPayrollGuidance(input: GuidanceInput): GuidanceResult {
  return {
    month: monthLine(input),
    record: recordLine(input.run)
  }
}

/** 常驻说明，不依赖任何状态，因此没有归属风险。只陈述按下去会发生什么，不催促操作。 */
export const MONTHLY_PAYROLL_STATIC_NOTES: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: '点「工资报账」',
    body: '先做预处理；通过且没有提醒时会自动继续生成报表。有提醒会停下，需要你查看后再决定。'
  },
  {
    title: '月结',
    body:
      '依次保存当月历史、归档报账文件、清零在职/退休/其他工资中的补发工资与补扣工资，' +
      '并把工资数据前滚到下月。月结后本月不能再做工资报账或重新生成报表。'
  }
]
