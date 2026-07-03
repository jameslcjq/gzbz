// ⚠ 当前未接线（2026-07 决定）：教育经费站点改为「用户手动点站点“导出Excel” + 主进程
// will-download 拦截入库」（见 main.ts saveEducationFundingReportDownload），不再注入本模块的
// 自动下载按钮——仿造导出请求要从页面抓单位/地区代码，页面形态一变就可能抓错字段导出空模板。
// 保留本模块作为站点接口的参考实现：/index/goqhnf 年度切换、/expExcel_{年度}/doExpJb 导出、
// /file/excelFileDownload 取文件；如需恢复一键下载，在 IntegratedPortalPage 的
// installPortalAutomationScripts 教育页签分支重新注入 buildFundingEducationReportButtonScript 即可。
export type FundingEducationDownloadOptions = {
  targetYear?: number
}

export type FundingEducationDownloadResult =
  | {
      ok: true
      base64: string
      filename: string
      sourceUrl: string
      contentType: string
      bytes: number
      method: string
      frameUrl: string
      diagnostics?: string[]
    }
  | {
      ok: false
      reason: string
      frameUrl?: string
      skipped?: boolean
      triggeredDownload?: boolean
      confirmed?: boolean
      candidates?: string[]
      errors?: string[]
      diagnostics?: string[]
    }

export type FundingEducationButtonInstallResult = {
  ok: boolean
  injected: boolean
  frameUrl: string
  reason?: string
}

function fundingEducationDownloadWorker(
  options: FundingEducationDownloadOptions = {}
): Promise<FundingEducationDownloadResult> {
  return (async () => {
    const frameUrl = window.location.href
    const host = window.location.hostname.toLowerCase()
    if (host !== 'jyjjxx.moe.edu.cn') {
      return { ok: false, skipped: true, reason: '非教育经费站点', frameUrl }
    }

    // 「上年经费年报」是报表年度（去年）的上一年基表：站点年度按数据年度计，默认取前年。
    const targetYear = Number(options.targetYear) || new Date().getFullYear() - 2
    const diagnostics: string[] = [`frame=${frameUrl}`, `targetYear=${targetYear}`]
    const delay = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms))
    const uniq = (items: string[]): string[] => Array.from(new Set(items.filter(Boolean)))
    const formHeaders = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest'
    }
    const textOf = (el: Element | null | undefined): string =>
      String((el as HTMLElement | null)?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim()
    const attrOf = (el: Element | null | undefined, name: string): string => el?.getAttribute?.(name) || ''
    const controlText = (el: Element): string =>
      [
        textOf(el),
        String((el as HTMLInputElement).value || ''),
        attrOf(el, 'title'),
        attrOf(el, 'aria-label'),
        attrOf(el, 'onclick'),
        attrOf(el, 'href'),
        attrOf(el, 'id'),
        attrOf(el, 'name'),
        attrOf(el, 'class')
      ]
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    const clickableOf = (el: Element): HTMLElement => {
      const direct = el as HTMLElement
      return (direct.closest?.('button,a,[onclick],.layui-btn,.mini-button,.el-button') as HTMLElement | null) || direct
    }
    const findExportButton = (): HTMLElement | undefined => {
      const candidates = Array.from(
        document.querySelectorAll('button,a,input,span,div,.layui-btn,.mini-button,.el-button,[onclick]')
      )
      return candidates.find((el) => {
        if ((el as HTMLElement).dataset?.gzbzFundingDownload) return false
        const text = controlText(el)
        if (/导出\s*Excel|导出全部数据|全部导出/.test(text)) return true
        return /(?:excelFileDownload|downloadExcel|downLoadExcel|exportExcel|ExportExcel|toExcel)/i.test(text)
      }) as HTMLElement | undefined
    }
    const isBaseReportPage = (): boolean => {
      const bodyText = textOf(document.body)
      return Boolean(
        findExportButton() ||
          /人员情况表|收入表|支出表|费用表|资产价值量|资产实物量/.test(bodyText) ||
          /\/(?:JYJF8\/)?j2Controller_\d+\/goTbbPage(?:Tree)?/i.test(window.location.pathname)
      )
    }
    const dispatchInputEvents = (el: Element): void => {
      for (const type of ['input', 'change', 'blur']) {
        el.dispatchEvent(new Event(type, { bubbles: true }))
      }
    }
    const clickQueryAfterYearChange = async (): Promise<void> => {
      const btn = Array.from(document.querySelectorAll('button,a,input,.layui-btn,.mini-button,.el-button')).find(
        (el) => {
          const label = controlText(el)
          return /查询|搜索|检索|确定/.test(label) && !/导出|下载|删除/.test(label)
        }
      ) as HTMLElement | undefined
      if (btn) {
        clickableOf(btn).click()
        diagnostics.push('年度切换后已点击查询/确定')
        await delay(1200)
      }
    }
    const trySwitchYear = async (): Promise<void> => {
      if (!Number.isFinite(targetYear) || targetYear < 2000) return
      const yearText = String(targetYear)

      try {
        const res = await fetch(new URL('/index/goqhnf', window.location.origin).href, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: formHeaders,
          body: new URLSearchParams({ year: yearText }).toString()
        })
        const body = await res.text().catch(() => '')
        if (res.ok && /true|success|切换成功/i.test(body)) {
          diagnostics.push(`已调用年度切换接口 /index/goqhnf：${targetYear}`)
          await delay(500)
          return
        }
        diagnostics.push(`年度切换接口未确认成功：HTTP ${res.status} ${body.slice(0, 80)}`)
      } catch (error) {
        diagnostics.push(`年度切换接口失败：${error instanceof Error ? error.message : String(error)}`)
      }

      const selects = Array.from(document.querySelectorAll('select')) as HTMLSelectElement[]
      for (const select of selects) {
        const option = Array.from(select.options).find((opt) =>
          `${opt.value || ''} ${opt.textContent || ''}`.includes(yearText)
        )
        if (!option) continue
        const before = `${select.value || ''} ${select.selectedOptions?.[0]?.textContent || ''}`.trim()
        if (before.includes(yearText)) {
          diagnostics.push(`年度 select 已是 ${targetYear}`)
          return
        }
        select.value = option.value
        option.selected = true
        dispatchInputEvents(select)
        diagnostics.push(`已切换年度 select：${before || '-'} -> ${targetYear}`)
        await clickQueryAfterYearChange()
        await delay(800)
        return
      }

      const inputs = Array.from(document.querySelectorAll('input')) as HTMLInputElement[]
      for (const input of inputs) {
        const info = controlText(input)
        const current = String(input.value || '')
        if (!/20\d{2}|年度|年份|year|busiYear|nd/i.test(`${current} ${info}`)) continue
        if (current.includes(yearText)) {
          diagnostics.push(`年度 input 已是 ${targetYear}`)
          return
        }
        input.focus()
        input.value = yearText
        dispatchInputEvents(input)
        diagnostics.push(`已切换年度 input：${current || '-'} -> ${targetYear}`)
        await clickQueryAfterYearChange()
        await delay(800)
        return
      }

      const jq = (window as unknown as { $?: unknown; jQuery?: unknown }).$ ||
        (window as unknown as { jQuery?: unknown }).jQuery
      if (typeof jq === 'function') {
        try {
          const $ = jq as (selector: string) => { each?: (cb: (this: Element) => void) => void }
          let switched = false
          $('.easyui-combobox,.combo-f,input[name*=year],input[id*=year],input[name*=Year],input[id*=Year]').each?.(
            function (this: Element) {
              if (switched) return
              try {
                const wrapped = (jq as (el: Element) => { combobox?: (method: string, value?: string) => unknown })(
                  this
                )
                if (typeof wrapped.combobox !== 'function') return
                wrapped.combobox('select', yearText)
                switched = true
              } catch {}
            }
          )
          if (switched) {
            diagnostics.push(`已尝试 easyui combobox 切换年度：${targetYear}`)
            await clickQueryAfterYearChange()
            await delay(1000)
          }
        } catch (error) {
          diagnostics.push(`easyui 年度切换失败：${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    await trySwitchYear()

    if (!isBaseReportPage()) {
      const labels = Array.from(document.querySelectorAll('button,a,input'))
        .slice(0, 25)
        .map((el) => controlText(el).slice(0, 50))
        .filter(Boolean)
      return {
        ok: false,
        skipped: true,
        reason: '当前 frame 不是基表页面',
        frameUrl,
        diagnostics: [...diagnostics, `controls=${labels.join(' | ') || '(空)'}`]
      }
    }

    const absolutize = (raw: string): string | null => {
      const cleaned = String(raw || '').trim()
      if (!cleaned || /^javascript:/i.test(cleaned) || /[{}]/.test(cleaned)) return null
      try {
        return new URL(cleaned.replace(/&amp;/g, '&'), window.location.href).href
      } catch {
        return null
      }
    }
    const filenameFromDisposition = (header: string | null): string => {
      if (!header) return ''
      const utf = /filename\*=UTF-8''([^;]+)/i.exec(header)
      if (utf?.[1]) {
        try {
          return decodeURIComponent(utf[1].replace(/["']/g, ''))
        } catch {
          return utf[1].replace(/["']/g, '')
        }
      }
      const normal = /filename="?([^";]+)"?/i.exec(header)
      if (!normal?.[1]) return ''
      try {
        return decodeURIComponent(normal[1])
      } catch {
        return normal[1]
      }
    }
    const bufferToBase64 = (buffer: ArrayBuffer): string => {
      const bytes = new Uint8Array(buffer)
      let binary = ''
      const chunk = 0x8000
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
      }
      return btoa(binary)
    }
    const looksLikeExcel = (bytes: Uint8Array, contentType: string, filename: string): boolean => {
      const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b
      const isOle =
        bytes.length >= 8 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0
      return isZip || isOle || /excel|spreadsheet|octet-stream/i.test(contentType) || /\.(xlsx|xls)$/i.test(filename)
    }

    const errors: string[] = []
    const cleanValue = (value: string): string => {
      const trimmed = String(value || '').trim()
      if (!trimmed || /^(undefined|null)$/i.test(trimmed)) return ''
      try {
        return decodeURIComponent(trimmed).trim()
      } catch {
        return trimmed
      }
    }
    const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const readFromUrl = (keys: string[]): string => {
      const params = new URLSearchParams(window.location.search)
      for (const key of keys) {
        const value = params.get(key) || params.get(key.toLowerCase()) || params.get(key.toUpperCase())
        if (value) return cleanValue(value)
      }
      return ''
    }
    const readFromControls = (keys: string[]): string => {
      const lookup = keys.map((key) => key.toLowerCase())
      const controls = Array.from(document.querySelectorAll('input,select,textarea')) as Array<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >
      for (const el of controls) {
        const name = String(el.getAttribute('name') || '').toLowerCase()
        const id = String(el.getAttribute('id') || '').toLowerCase()
        if (!lookup.includes(name) && !lookup.includes(id)) continue
        const value = cleanValue(String(el.value || el.getAttribute('value') || ''))
        if (value) return value
      }
      return ''
    }
    const readFromHtml = (keys: string[]): string => {
      const htmlSource = document.documentElement?.innerHTML || ''
      for (const key of keys) {
        const escaped = escapeRegExp(key)
        const patterns = [
          new RegExp(`(?:var\\s+)?${escaped}\\s*[=:]\\s*['"]([^'"]+)['"]`, 'i'),
          new RegExp(`name=["']${escaped}["'][^>]*value=["']([^"']*)["']`, 'i'),
          new RegExp(`id=["']${escaped}["'][^>]*value=["']([^"']*)["']`, 'i')
        ]
        for (const pattern of patterns) {
          const match = pattern.exec(htmlSource)
          const value = cleanValue(match?.[1] || '')
          if (value) return value
        }
      }
      return ''
    }
    const readFromText = (labels: string[]): string => {
      const bodyText = textOf(document.body)
      for (const label of labels) {
        const match = new RegExp(`${escapeRegExp(label)}\\s*[:：]\\s*([^\\s，,；;|｜]+)`).exec(bodyText)
        const value = cleanValue(match?.[1] || '')
        if (value) return value
      }
      return ''
    }
    // 页面 HTML 里常有 "…dwdm='+dwdm+'…" 这类拼接源码，readFromHtml 的正则会把 "+dwdm+"
    // 当成值抓出来；这里逐个来源取值、过滤代码片段，再按字段格式校验，抓不到就放弃录制接口。
    const looksLikeCodeFragment = (value: string): boolean =>
      /[\r\n{}<>'"`]/.test(value) || /^\+|\+$/.test(value) || /\+\s*[\w$.]+\s*\+/.test(value)
    const readField = (
      keys: string[],
      labels: string[] = [],
      validate?: (value: string) => boolean
    ): string => {
      for (const candidate of [readFromControls(keys), readFromUrl(keys), readFromHtml(keys), readFromText(labels)]) {
        if (!candidate || looksLikeCodeFragment(candidate)) continue
        if (validate && !validate(candidate)) continue
        return candidate
      }
      return ''
    }
    const tryRecordedApiExport = async (apiYear: number): Promise<Extract<FundingEducationDownloadResult, { ok: true }> | null> => {
      const isCodeValue = (value: string): boolean => /^[0-9A-Za-z]{2,32}$/.test(value)
      const isDigitCode = (value: string): boolean => /^\d{1,15}$/.test(value)
      const isTypeValue = (value: string): boolean => /^[\w.-]{1,20}$/.test(value)
      const isNameValue = (value: string): boolean => value.length <= 60 && !/[+=;$[\]()]/.test(value)
      const dwdm = readField(['DWDM', 'dwdm', 'dwbh'], [], isCodeValue)
      const dqdm = readField(['DQDM', 'dqdm'], [], isDigitCode)
      const xxlbdm = readField(['XXLBDM', 'xxlbdm', 'XXLB', 'xxlb', 'xxjb'], [], isDigitCode) || '413'
      const zxxcfxxlb = readField(['ZXXCFXXLB', 'zxxcfxxlb'], [], isDigitCode) || '0'
      const dwmc = readField(['DWMC', 'dwmc'], ['学校名称', '单位名称', '学校'], isNameValue) || dwdm
      const dqmc = readField(['DQMC', 'dqmc'], ['地区名称', '地区'], isNameValue)
      const lsgxmc = readField(['LSGXMC', 'lsgxmc'], ['隶属关系', '隶属'], isNameValue)
      const lsgxdm = readField(['LSGXDM', 'lsgxdm'], [], isDigitCode)
      const xxlbmc = readField(['XXLBMC', 'xxlbmc'], ['学校类别'], isNameValue)
      const fzr = readField(['FZR', 'fzr'], ['负责人'], isNameValue)
      const tbr = readField(['TBR', 'tbr'], ['填表人'], isNameValue)
      const lxfs = readField(['LXFS', 'lxfs'], ['联系电话', '联系方式'], isNameValue)
      const tbrq = readField(['TBRQ', 'tbrq'], ['填表日期'], isNameValue)
      const jblx = readField(['jblx', 'JBLX'], [], isTypeValue) || 'jb2'
      const reportType = readField(['reportType', 'REPORTTYPE'], [], isTypeValue) || 'j2_1'

      if (!dwdm) {
        errors.push('录制接口缺少有效的 DWDM/dwbh（单位代码），跳过基表导出请求')
        return null
      }

      const namePart = (value: string): string =>
        String(value || '').replace(/[\\/:*?"<>|,\s]+/g, '').slice(0, 40)
      const reportName = [String(apiYear), dqdm, dwdm, dwmc].map(namePart).filter(Boolean).join('_')
      const exportBody = new URLSearchParams()
      const put = (name: string, value: string): void => {
        exportBody.set(name, value || '')
      }
      put('cflx', '')
      put('reportName', reportName)
      put('reportType', reportType)
      put('jedw', '')
      put('path', '')
      put('treedwbh', '')
      put('XXLBDM', xxlbdm)
      put('DWDM', dwdm)
      put('ZXXCFXXLB', zxxcfxxlb)
      put('xxlbdm', xxlbdm)
      put('dwdm', dwdm)
      put('zxxcfxxlb', zxxcfxxlb)
      put('DWMC', dwmc)
      put('DQDM', dqdm)
      put('dqdm', dqdm)
      put('DQMC', dqmc)
      put('LSGXMC', lsgxmc)
      put('LSGXDM', lsgxdm)
      put('XXLBMC', xxlbmc)
      put('FZR', fzr)
      put('TBR', tbr)
      put('LXFS', lxfs)
      put('TBRQ', tbrq)
      put('jblx', jblx)
      put('downloadType', 'file')

      const exportUrl = new URL(`/expExcel_${apiYear}/doExpJb`, window.location.origin).href
      diagnostics.push(`尝试录制接口导出：${exportUrl}`)
      try {
        const exportRes = await fetch(exportUrl, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: formHeaders,
          body: exportBody.toString()
        })
        const exportText = await exportRes.text()
        let payload: { success?: boolean | string; url?: string; msg?: string } | null = null
        try {
          payload = JSON.parse(exportText) as { success?: boolean | string; url?: string; msg?: string }
        } catch {}
        const filePath = cleanValue(String(payload?.url || ''))
        const success = payload?.success === true || String(payload?.success || '').toLowerCase() === 'true'
        if (!exportRes.ok || !success || !filePath) {
          errors.push(
            `${exportUrl} -> HTTP ${exportRes.status}, ${exportText.replace(/\s+/g, ' ').slice(0, 160) || '空响应'}`
          )
          return null
        }

        const downloadUrl = new URL(`/file/excelFileDownload?time=${Date.now()}`, window.location.origin).href
        const downloadBody = new URLSearchParams()
        const outputFilename = `${reportName}.xlsx`
        downloadBody.set('fileName', encodeURIComponent(outputFilename))
        downloadBody.set('filePath', filePath)
        downloadBody.set('isLteIE8', 'false')
        const downloadRes = await fetch(downloadUrl, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: formHeaders,
          body: downloadBody.toString()
        })
        const contentType = downloadRes.headers.get('content-type') || ''
        const disposition = downloadRes.headers.get('content-disposition')
        const filename = filenameFromDisposition(disposition) || outputFilename
        const buffer = await downloadRes.arrayBuffer()
        const bytes = new Uint8Array(buffer)
        if (downloadRes.ok && bytes.length > 1024 && looksLikeExcel(bytes, contentType, filename)) {
          return {
            ok: true,
            base64: bufferToBase64(buffer),
            filename,
            sourceUrl: downloadUrl,
            contentType,
            bytes: bytes.length,
            method: 'api-expExcel',
            frameUrl,
            diagnostics
          }
        }
        errors.push(`${downloadUrl} -> HTTP ${downloadRes.status}, ${contentType || 'no-content-type'}, ${bytes.length} bytes`)
      } catch (error) {
        errors.push(`${exportUrl} -> ${error instanceof Error ? error.message : String(error)}`)
      }
      return null
    }

    const recordedApiResult = await tryRecordedApiExport(targetYear)
    if (recordedApiResult) return recordedApiResult

    const candidates: string[] = []
    const now = Date.now()
    const firstSegment = window.location.pathname.split('/').filter(Boolean)[0] || ''
    const basePrefixes = [
      '',
      firstSegment && !/^j2Controller_\d+|static|index|zcnbIndex|file$/i.test(firstSegment) ? `/${firstSegment}` : ''
    ]
    for (const prefix of basePrefixes) {
      candidates.push(`${window.location.origin}${prefix}/file/excelFileDownload?time=${now}`)
    }
    candidates.push(`${window.location.origin}/JYJF8/file/excelFileDownload?time=${now}`)

    const html = document.documentElement?.innerHTML || ''
    const re =
      /['"]([^'"<>]{0,180}(?:excelFileDownload|downloadExcel|downLoadExcel|exportExcel|ExportExcel|toExcel)[^'"<>]{0,220})['"]/gi
    let match: RegExpExecArray | null
    while ((match = re.exec(html))) {
      const url = absolutize(match[1])
      if (url) candidates.push(url)
      if (candidates.length > 30) break
    }

    for (const url of uniq(candidates).slice(0, 24)) {
      try {
        const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
        const contentType = res.headers.get('content-type') || ''
        const disposition = res.headers.get('content-disposition')
        const filename = filenameFromDisposition(disposition) || '基表信息.xlsx'
        const buffer = await res.arrayBuffer()
        const bytes = new Uint8Array(buffer)
        if (res.ok && bytes.length > 1024 && looksLikeExcel(bytes, contentType, filename)) {
          return {
            ok: true,
            base64: bufferToBase64(buffer),
            filename,
            sourceUrl: url,
            contentType,
            bytes: bytes.length,
            method: 'api',
            frameUrl,
            diagnostics
          }
        }
        errors.push(`${url} -> HTTP ${res.status}, ${contentType || 'no-content-type'}, ${bytes.length} bytes`)
      } catch (error) {
        errors.push(`${url} -> ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const clickConfirm = (): boolean => {
      const btn = Array.from(document.querySelectorAll('button,a,.layui-layer-btn0,.layui-btn')).find((el) => {
        const label = textOf(el)
        return label === '确定' || label === '确认'
      }) as HTMLElement | undefined
      if (!btn) return false
      clickableOf(btn).click()
      return true
    }

    const exportButton = findExportButton()
    if (exportButton) {
      clickableOf(exportButton).click()
      await delay(800)
      const confirmed = clickConfirm()
      return {
        ok: false,
        reason: confirmed ? 'API 未直接返回 Excel，已触发页面导出' : 'API 未直接返回 Excel，已触发页面导出并等待确认',
        frameUrl,
        triggeredDownload: true,
        confirmed,
        candidates: uniq(candidates).slice(0, 8),
        errors: errors.slice(-8),
        diagnostics
      }
    }

    return {
      ok: false,
      reason: '未找到可用的 API 下载结果，也未找到“导出Excel”按钮',
      frameUrl,
      candidates: uniq(candidates).slice(0, 8),
      errors: errors.slice(-8),
      diagnostics
    }
  })()
}

function fundingEducationConfirmWorker(): { clicked: boolean; frameUrl: string } {
  const textOf = (el: Element | null | undefined): string =>
    String((el as HTMLElement | null)?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim()
  const candidates = Array.from(document.querySelectorAll('button,a,.layui-layer-btn0,.layui-btn'))
  const btn = candidates.find((el) => textOf(el) === '确定' || textOf(el) === '确认') as HTMLElement | undefined
  if (btn) {
    btn.click()
    return { clicked: true, frameUrl: window.location.href }
  }
  return { clicked: false, frameUrl: window.location.href }
}

function fundingEducationButtonWorker(
  downloadWorker: (options?: FundingEducationDownloadOptions) => Promise<FundingEducationDownloadResult>,
  options: FundingEducationDownloadOptions = {}
): FundingEducationButtonInstallResult {
  const frameUrl = window.location.href
  const host = window.location.hostname.toLowerCase()
  if (host !== 'jyjjxx.moe.edu.cn') {
    return { ok: true, injected: false, reason: '非教育经费站点', frameUrl }
  }

  // 与下载 worker 的默认口径一致：上年经费年报 = 报表年度（去年）的上一年，即前年基表。
  const targetYear = Number(options.targetYear) || new Date().getFullYear() - 2
  const textOf = (el: Element | null | undefined): string =>
    String((el as HTMLElement | null)?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim()
  const attrOf = (el: Element | null | undefined, name: string): string => el?.getAttribute?.(name) || ''
  const controlText = (el: Element): string =>
    [
      textOf(el),
      String((el as HTMLInputElement).value || ''),
      attrOf(el, 'title'),
      attrOf(el, 'aria-label'),
      attrOf(el, 'onclick'),
      attrOf(el, 'href'),
      attrOf(el, 'id'),
      attrOf(el, 'name'),
      attrOf(el, 'class')
    ]
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  const rootId = 'gzbz-funding-education-download-root'
  const markerKey = '__gzbzFundingEducationButtonInstalled'
  const state = window as unknown as Record<string, boolean | undefined>

  if (!document.body) {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        fundingEducationButtonWorker(downloadWorker, options)
      },
      { once: true }
    )
    return { ok: true, injected: false, reason: '等待页面 body', frameUrl }
  }

  let root = document.getElementById(rootId) as HTMLDivElement | null
  const existing = Boolean(root)
  if (!root) root = document.createElement('div')
  root.id = rootId
  root.style.cssText = [
    'position:fixed',
    'right:18px',
    'top:18px',
    'z-index:2147483647',
    'align-items:center',
    'gap:8px',
    'font-family:Arial,"Microsoft YaHei",sans-serif',
    'display:none'
  ].join(';')

  let status = root.querySelector<HTMLSpanElement>('[data-gzbz-funding-status="1"]')
  if (!status) {
    status = document.createElement('span')
    status.dataset.gzbzFundingStatus = '1'
  }
  status.style.cssText = [
    'max-width:430px',
    'padding:6px 9px',
    'border-radius:4px',
    'background:rgba(32,36,43,.9)',
    'color:#fff',
    'font-size:12px',
    'line-height:1.4',
    'box-shadow:0 4px 12px rgba(0,0,0,.18)',
    'display:none'
  ].join(';')

  let button = root.querySelector<HTMLButtonElement>('[data-gzbz-funding-download="1"]')
  if (!button) {
    button = document.createElement('button')
    button.dataset.gzbzFundingDownload = '1'
  }
  button.type = 'button'
  button.textContent = '下载上年经费年报'
  button.title = `自动切到 ${targetYear} 年后下载上年经费年报`
  button.style.cssText = [
    'height:34px',
    'padding:0 14px',
    'border:0',
    'border-radius:4px',
    'background:#1677ff',
    'color:#fff',
    'font-size:14px',
    'font-weight:600',
    'cursor:pointer',
    'box-shadow:0 4px 12px rgba(22,119,255,.25)'
  ].join(';')

  const setStatus = (message: string, show = true): void => {
    status.textContent = message
    status.style.display = show ? 'inline-block' : 'none'
  }
  const sanitizeFileName = (filename: string): string => {
    const clean = String(filename || '基表信息.xlsx').replace(/[\\/:*?"<>|]/g, '_')
    return /^上年经费年报/i.test(clean) ? clean : `上年经费年报_${clean}`
  }
  const base64ToObjectUrl = (base64: string, contentType: string): string => {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return URL.createObjectURL(
      new Blob([bytes], {
        type: contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      })
    )
  }
  const triggerBlobDownload = (result: Extract<FundingEducationDownloadResult, { ok: true }>): void => {
    const objectUrl = base64ToObjectUrl(result.base64, result.contentType)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = sanitizeFileName(result.filename)
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    window.setTimeout(() => {
      anchor.remove()
      URL.revokeObjectURL(objectUrl)
    }, 3000)
  }
  const canReadWindow = (win: Window): boolean => {
    try {
      return win.location.hostname.toLowerCase() === 'jyjjxx.moe.edu.cn' && Boolean(win.document)
    } catch {
      return false
    }
  }
  const collectWindows = (): Window[] => {
    const out: Window[] = []
    const seen = new Set<Window>()
    const visit = (win: Window, depth: number): void => {
      if (seen.has(win) || depth > 8) return
      seen.add(win)
      if (canReadWindow(win)) out.push(win)
      try {
        for (let i = 0; i < win.frames.length; i += 1) visit(win.frames[i], depth + 1)
      } catch {}
    }
    try {
      visit(window.top || window, 0)
    } catch {
      visit(window, 0)
    }
    if (!seen.has(window)) visit(window, 0)
    return out
  }
  const findExportButtonIn = (win: Window): HTMLElement | null => {
    try {
      const doc = win.document
      const candidates = Array.from(
        doc.querySelectorAll('button,a,input,span,div,.layui-btn,.mini-button,.el-button,[onclick]')
      )
      return (candidates.find((el) => {
        if ((el as HTMLElement).dataset?.gzbzFundingDownload) return false
        const text = controlText(el)
        if (/导出\s*Excel|导出全部数据|全部导出/.test(text)) return true
        return /(?:excelFileDownload|downloadExcel|downLoadExcel|exportExcel|ExportExcel|toExcel)/i.test(text)
      }) || null) as HTMLElement | null
    } catch {
      return null
    }
  }
  const isBaseReportWindow = (win: Window): boolean => {
    try {
      const bodyText = textOf(win.document.body)
      return Boolean(
        findExportButtonIn(win) ||
          /人员情况表|收入表|支出表|费用表|资产价值量|资产实物量/.test(bodyText) ||
          /\/(?:JYJF8\/)?j2Controller_\d+\/goTbbPage(?:Tree)?/i.test(win.location.pathname)
      )
    } catch {
      return false
    }
  }
  const anyBaseReportWindow = (): boolean => collectWindows().some((win) => isBaseReportWindow(win))
  const isTopWindow = (): boolean => {
    try {
      return window.top === window
    } catch {
      return true
    }
  }
  const topAlreadyHasButton = (): boolean => {
    try {
      const topWin = window.top
      if (!topWin || topWin === window) return false
      const topRoot = topWin.document.getElementById(rootId)
      if (!topRoot) return false
      return topWin.getComputedStyle(topRoot).display !== 'none'
    } catch {
      return false
    }
  }
  const runDownloadIn = async (win: Window): Promise<FundingEducationDownloadResult> => {
    if (win === window) return downloadWorker(options)
    try {
      const source = downloadWorker.toString()
      const evalInFrame = (win as Window & { eval: (code: string) => unknown }).eval
      return (await evalInFrame.call(win, `(${source})(${JSON.stringify(options)})`)) as FundingEducationDownloadResult
    } catch (error) {
      return {
        ok: false,
        skipped: true,
        reason: `跨 frame 执行失败：${error instanceof Error ? error.message : String(error)}`,
        frameUrl: (() => {
          try {
            return win.location.href
          } catch {
            return ''
          }
        })()
      }
    }
  }

  if (!button.dataset.gzbzFundingBound) {
    button.dataset.gzbzFundingBound = '1'
    button.addEventListener('click', () => {
      void (async () => {
        if (button.disabled) return
        button.disabled = true
        button.style.opacity = '.72'
        setStatus(`正在切到 ${targetYear} 年并下载...`)
        try {
          const frames = collectWindows()
          const baseTargets = frames.filter((win) => isBaseReportWindow(win))
          const otherTargets = frames.filter((win) => !isBaseReportWindow(win))
          const reasons: string[] = []
          for (const win of baseTargets) {
            const result = await runDownloadIn(win)
            if (result.ok) {
              triggerBlobDownload(result)
              console.info('[funding-education-report] API 下载已触发', result.filename, result.bytes, result.diagnostics)
              setStatus('已触发下载，完成后会自动保存到经费年报源目录。')
              return
            }
            if (result.triggeredDownload) {
              console.info('[funding-education-report] 已退回网页导出', result.reason, result.diagnostics)
              setStatus(result.confirmed ? '已触发网页导出，下载完成后会自动保存。' : '已触发网页导出，请确认弹窗。')
              return
            }
            if (!result.skipped || result.diagnostics?.length) {
              reasons.push([result.reason, ...(result.diagnostics || [])].filter(Boolean).join('；'))
            }
          }
          for (const win of otherTargets) {
            const result = await runDownloadIn(win)
            if (result.ok) {
              triggerBlobDownload(result)
              console.info('[funding-education-report] API 下载已触发', result.filename, result.bytes, result.diagnostics)
              setStatus('已触发下载，完成后会自动保存到经费年报源目录。')
              return
            }
            if (result.triggeredDownload) {
              console.info('[funding-education-report] 已退回网页导出', result.reason, result.diagnostics)
              setStatus(result.confirmed ? '已触发网页导出，下载完成后会自动保存。' : '已触发网页导出，请确认弹窗。')
              return
            }
            if (!result.skipped || result.diagnostics?.length) {
              reasons.push([result.reason, ...(result.diagnostics || [])].filter(Boolean).join('；'))
            }
          }
          const message = reasons[0] || '未找到基表页面或导出按钮，请确认已进入“基表录入与查询”的具体表页'
          console.warn('[funding-education-report] 下载失败', reasons)
          setStatus(message.slice(0, 220))
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          console.error('[funding-education-report] 下载异常', message)
          setStatus(`下载失败：${message}`)
        } finally {
          window.setTimeout(() => {
            button.disabled = false
            button.style.opacity = '1'
          }, 1200)
        }
      })()
    })
  }

  if (!status.parentElement) root.appendChild(status)
  if (!button.parentElement) root.appendChild(button)
  if (!existing) document.body.appendChild(root)

  // 登录页（有密码框）不显示；登录后顶层窗口常驻显示，未进入基表页面时给出导航提示。
  // 早先的做法是「检测到基表页面才显示」，用户登录后停在首页会以为按钮没注入。
  const isLoginPage = (): boolean => {
    try {
      return Boolean(document.querySelector('input[type="password"]'))
    } catch {
      return false
    }
  }
  const NAV_HINT = '请先进入「基表录入与查询」打开一张基表，再点“下载上年经费年报”'
  const refreshVisibility = (): void => {
    if (!root) return
    if (isTopWindow()) {
      const loginPage = isLoginPage()
      root.style.display = loginPage ? 'none' : 'flex'
      // 只在「无提示」或「当前就是导航提示」时改写 status，避免盖掉下载过程中的进度/结果消息。
      const showHint = !loginPage && !anyBaseReportWindow()
      if (showHint && (status.style.display === 'none' || status.textContent === NAV_HINT)) {
        setStatus(NAV_HINT)
      } else if (!showHint && status.textContent === NAV_HINT) {
        setStatus('', false)
      }
      return
    }
    root.style.display = isBaseReportWindow(window) && !topAlreadyHasButton() ? 'flex' : 'none'
  }
  if (!state[markerKey]) {
    state[markerKey] = true
    const observer = new MutationObserver(() => refreshVisibility())
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true })
    window.setInterval(refreshVisibility, 1500)
    window.addEventListener('hashchange', refreshVisibility)
    window.addEventListener('popstate', refreshVisibility)
    window.setTimeout(refreshVisibility, 300)
    window.setTimeout(refreshVisibility, 1200)
    window.setTimeout(refreshVisibility, 3000)
  }
  refreshVisibility()
  if (!existing) {
    console.info('[funding-education-report] 下载按钮脚本已注入', frameUrl)
  }
  return {
    ok: true,
    injected: root.style.display !== 'none',
    reason: root.style.display === 'none' ? '已安装监听，等待离开登录页/进入经费年报页面' : undefined,
    frameUrl
  }
}

export function buildFundingEducationReportDownloadScript(options: FundingEducationDownloadOptions = {}): string {
  return `(${fundingEducationDownloadWorker.toString()})(${JSON.stringify(options)});`
}

export function buildFundingEducationReportConfirmScript(): string {
  return `(${fundingEducationConfirmWorker.toString()})();`
}

export function buildFundingEducationReportButtonScript(options: FundingEducationDownloadOptions = {}): string {
  return `(${fundingEducationButtonWorker.toString()})(${fundingEducationDownloadWorker.toString()}, ${JSON.stringify(options)});`
}
