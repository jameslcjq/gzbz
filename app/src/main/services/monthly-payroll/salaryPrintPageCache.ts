import { statSync } from 'node:fs'
import { all, getDatabase, run } from '../../db/connection'
import { getSalaryWorkbookPrintPageSummary, type PrintSalaryViaExcelRequest } from './printSalaryViaExcel'
import type { MonthlyPayrollSalaryPrintPageSummary } from '../../../shared/types'
import { appendMainLog } from '../mainLog'

// 工资表打印页数统计走 Excel COM（PowerShell 冷启动 2~8 秒），是工资表模式生成的关键路径瓶颈。
// 这里做三级缓存：L1 内存 Map、L2 持久化（app_settings KV，重启后仍命中）、in-flight 单飞（同 key
// 在途只跑一个，避免生成与预热并发重复 spawn Excel）。缓存键含文件 size+mtime，源文件被回写个税后
// mtime 变化即失配自动重算，不会用脏页数。
const KV_PREFIX = 'print-page-summary:'
const memoryCache = new Map<string, MonthlyPayrollSalaryPrintPageSummary>()
const inFlight = new Map<string, Promise<MonthlyPayrollSalaryPrintPageSummary>>()

/**
 * 页数口径版本。缓存没有过期时间，钥匙只有"文件 + 打印机"，所以只要工资表没被改动，
 * 升级后照样命中旧结果——改了统计口径却不动这个数，等于改了个寂寞。
 * 凡是会影响 Excel 分页的改动（页边距、缩放、重复标题行、纸张选择）都要 +1。
 *
 * v2：每页内容高度限制在 130mm，下边距按实际纸高反算（此前按 A4 写死，
 *     遇到矮纸会把 56 行的工资表统计成 65 页）。
 *
 * 纸型规则（打印机有「发票」自定义纸型就用它、否则 A4）自 v2 以来没变过，
 * 所以版本停在 v2；曾一度改为固定 A4 并升到 v3，业务确认后已回退，
 * 缓存口径与 v2 一致，不再递增版本，避免让现有缓存全部失效白算一遍。
 */
const PAGE_SUMMARY_RULE_VERSION = 'v2'

export function salaryPrintSummaryCacheKey(
  salaryWorkbookPath: string | undefined,
  printerName: string | undefined
): string | null {
  if (!salaryWorkbookPath) return null
  try {
    const stat = statSync(salaryWorkbookPath)
    return [
      salaryWorkbookPath,
      stat.size,
      stat.mtimeMs,
      printerName ?? '',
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
  request: PrintSalaryViaExcelRequest
): Promise<MonthlyPayrollSalaryPrintPageSummary> {
  const cacheKey = salaryPrintSummaryCacheKey(request.salaryWorkbookPath, request.printerName)
  // 无法定位主文件（如历史报表主源已归档，仅靠 fallback）→ 直接算、不缓存，保持原行为。
  if (!cacheKey) return getSalaryWorkbookPrintPageSummary(request)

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
    const summary = await getSalaryWorkbookPrintPageSummary(request)
    appendMainLog('info', 'perf:print-page-cache', `Excel 统计工资表页数耗时 ${Date.now() - startedAt}ms（缓存未命中，已落库）`)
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
export async function prewarmSalaryPrintSummary(request: PrintSalaryViaExcelRequest): Promise<void> {
  try {
    await getCachedSalaryPrintSummary(request)
  } catch {
    /* 预热失败不影响任何业务，静默 */
  }
}
