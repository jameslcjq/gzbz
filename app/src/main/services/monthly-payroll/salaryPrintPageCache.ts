import { statSync } from 'node:fs'
import { all, getDatabase, run } from '../../db/connection'
import { getSalaryHtmlPrintPageSummary, type SalaryHtmlRequest } from './salaryHtmlPrintService'
import type { MonthlyPayrollSalaryPrintPageSummary } from '../../../shared/types'
import { appendMainLog } from '../mainLog'

// 工资表打印页数统计走隐藏 Chromium + PDF 数页，是工资表模式生成的关键路径之一。
// 这里做三级缓存：L1 内存 Map、L2 持久化（app_settings KV，重启后仍命中）、in-flight 单飞（同 key
// 在途只跑一个，避免生成与预热并发重复渲染 PDF）。缓存键含文件 size+mtime，源文件被回写个税后
// mtime 变化即失配自动重算，不会用脏页数。
const KV_PREFIX = 'print-page-summary:'
const memoryCache = new Map<string, MonthlyPayrollSalaryPrintPageSummary>()
const inFlight = new Map<string, Promise<MonthlyPayrollSalaryPrintPageSummary>>()

/**
 * 页数口径版本。缓存没有过期时间，钥匙只有"文件 + 打印机"，所以只要工资表没被改动，
 * 升级后照样命中旧结果——改了统计口径却不动这个数，等于改了个寂寞。
 * 凡是会影响 HTML 分页的改动（页边距、缩放、重复标题行、纸张选择）都要 +1。
 *
 * v7：裁掉工作簿格式残留尾列，按正文内容分配列宽和纸面字号，重新统计分页。
 */
const PAGE_SUMMARY_RULE_VERSION = 'v7-html-content-width-font'

export function salaryPrintSummaryCacheKey(
  salaryWorkbookPath: string | undefined,
  paperKey: string | undefined
): string | null {
  if (!salaryWorkbookPath) return null
  try {
    const stat = statSync(salaryWorkbookPath)
    return [
      salaryWorkbookPath,
      stat.size,
      stat.mtimeMs,
      paperKey ?? '',
      PAGE_SUMMARY_RULE_VERSION
    ].join('|')
  } catch {
    return null
  }
}

async function readPersistent(cacheKey: string): Promise<MonthlyPayrollSalaryPrintPageSummary | undefined> {
  try {
    const database = await getDatabase()
    const rows = await all<{ value: string }>(
      database,
      'SELECT value FROM app_settings WHERE key = ?',
      [KV_PREFIX + cacheKey]
    )
    if (!rows[0]?.value) return undefined
    return JSON.parse(rows[0].value) as MonthlyPayrollSalaryPrintPageSummary
  } catch {
    return undefined
  }
}

async function writePersistent(cacheKey: string, summary: MonthlyPayrollSalaryPrintPageSummary): Promise<void> {
  try {
    const database = await getDatabase()
    await run(
      database,
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [KV_PREFIX + cacheKey, JSON.stringify(summary)]
    )
  } catch (error) {
    appendMainLog('warn', 'perf:print-page-cache', '写持久缓存失败', error)
  }
}

export async function getCachedSalaryPrintSummary(
  request: SalaryHtmlRequest
): Promise<MonthlyPayrollSalaryPrintPageSummary> {
  // 本地工资可随时编辑，不能复用按 Excel 文件时间戳保存的页数。
  if (request.integratedPeriod) return (await getSalaryHtmlPrintPageSummary(request))
  const cacheKey = salaryPrintSummaryCacheKey(request.salaryWorkbookPath, request.paper)
  // 无法定位主文件（如历史报表主源已归档，仅靠 fallback）→ 直接算、不缓存，保持原行为。
  if (!cacheKey) return (await getSalaryHtmlPrintPageSummary(request))

  const l1 = memoryCache.get(cacheKey)
  if (l1) return l1
  const running = inFlight.get(cacheKey)
  if (running) return running

  const task = (async () => {
    const l2 = await readPersistent(cacheKey)
    if (l2) {
      memoryCache.set(cacheKey, l2)
      return l2
    }
    const startedAt = Date.now()
    const summary = await getSalaryHtmlPrintPageSummary(request)
    appendMainLog('info', 'perf:print-page-cache', `HTML 统计工资表页数耗时 ${Date.now() - startedAt}ms（缓存未命中，已落库）`)
    memoryCache.set(cacheKey, summary)
    await writePersistent(cacheKey, summary)
    return summary
  })()
  inFlight.set(cacheKey, task)
  try {
    return await task
  } finally {
    inFlight.delete(cacheKey)
  }
}

// 后台预热：源文件一被选中就先把页数算好落库，用户点“生成”时缓存命中近零耗时。失败静默降级为现状。
export async function prewarmSalaryPrintSummary(request: SalaryHtmlRequest): Promise<void> {
  try {
    await getCachedSalaryPrintSummary(request)
  } catch {
    /* 预热失败不影响任何业务，静默 */
  }
}
