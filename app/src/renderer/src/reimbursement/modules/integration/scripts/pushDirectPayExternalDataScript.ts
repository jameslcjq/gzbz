/**
 * 把报账导入用记录推送到一体化系统的“直接支付外部数据”。
 *
 * 流程参照工资系统“推送保险”：
 *   1. 打开/定位“直接支付外部数据” templateslist 页面
 *   2. POST /pay-voucher-server/grp/fes/pay/raw/savePayRawData?menuid=...&progress_key=...
 *   3. 轮询 /pay-voucher-server/progress/check 到 100%
 */

import type { DirectPayRawRecord } from '~/types/ipc'

const PAY_VOUCHER_MENUID = '1a4a2a50831b467088f25dbbf13d5453'

export type PushDirectPayExternalDataOptions = {
  batchNo?: string
  openOnly?: boolean
  forceReload?: boolean
  visibleFrame?: boolean
  menuOnly?: boolean
  unit?: {
    unitFullName?: string
    unitImportCode?: string
  }
}

export function buildPushDirectPayExternalDataScript(
  records: DirectPayRawRecord[],
  options: PushDirectPayExternalDataOptions = {}
): string {
  return `
;(async function pushDirectPayExternalData() {
  const RECORDS = ${JSON.stringify(records)}
  const BATCH_NO = ${JSON.stringify(options.batchNo || '')}
  const OPEN_ONLY = ${options.openOnly ? 'true' : 'false'}
  const FORCE_RELOAD = ${options.forceReload ? 'true' : 'false'}
  const VISIBLE_FRAME = ${options.visibleFrame ? 'true' : 'false'}
  const MENU_ONLY = ${options.menuOnly ? 'true' : 'false'}
  const TARGET_UNIT = ${JSON.stringify({
    unitFullName: options.unit?.unitFullName || '',
    unitImportCode: options.unit?.unitImportCode || ''
  })}
  const MENUID = ${JSON.stringify(PAY_VOUCHER_MENUID)}
  var TRACE = []
  var TRACE_T0 = Date.now()
  // SUBMITTED：报账记录已发给一体化；REJECTED：服务端明确拒绝、没有保存。
  var SUBMITTED = false
  var REJECTED = false

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  function normalize(value) { return String(value || '').replace(/\\s+/g, '') }
  function isDirectPayPageText(text) {
    var t = normalize(text)
    return (
      t.indexOf('直接支付外部数据') >= 0 ||
      t.indexOf('直接支付录入') >= 0 ||
      (t.indexOf('直接支付') >= 0 && t.indexOf('外部数据') >= 0)
    )
  }

  function ensureStatus() {
    var el = document.getElementById('zhangwu-directpay-push-status')
    if (el) return el
    el = document.createElement('div')
    el.id = 'zhangwu-directpay-push-status'
    el.style.cssText = [
      'position:fixed','top:100px','right:24px','min-width:320px','max-width:560px',
      'padding:14px 18px','background:rgba(33,33,33,0.92)','color:#fff',
      'border-radius:8px','font-size:13px','line-height:1.6',
      'box-shadow:0 6px 20px rgba(0,0,0,0.35)','z-index:2147483647','white-space:pre-wrap'
    ].join(';')
    document.body.appendChild(el)
    return el
  }

  function status(text, kind) {
    var el = ensureStatus()
    el.textContent = text
    if (kind === 'ok') el.style.background = 'rgba(38,128,80,0.95)'
    else if (kind === 'err') el.style.background = 'rgba(180,40,40,0.95)'
    else if (kind === 'warn') el.style.background = 'rgba(178,112,32,0.95)'
    else el.style.background = 'rgba(33,33,33,0.92)'
    console.log('[zhangwu-directpay-push]', text)
    try { TRACE.push('+' + ((Date.now() - TRACE_T0) / 1000).toFixed(1) + 's ' + text) } catch (error) {}
  }

  function clearStatusLater(ms) {
    setTimeout(function () {
      var el = document.getElementById('zhangwu-directpay-push-status')
      if (el && el.parentNode) el.parentNode.removeChild(el)
    }, ms || 10000)
  }

  function isVisible(el) {
    try {
      var style = el.ownerDocument.defaultView.getComputedStyle(el)
      var rect = el.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
    } catch (error) {
      return true
    }
  }

  function textExistsIn(win, text) {
    try {
      var body = win.document.body
      if (body && normalize(body.innerText || body.textContent || '').indexOf(normalize(text)) >= 0) return true
      for (var i = 0; i < win.frames.length; i++) {
        if (textExistsIn(win.frames[i], text)) return true
      }
    } catch (error) {}
    return false
  }

  function clickElement(el) {
    try {
      var target = el.closest('a,button,li,[role="button"],.menu-item,.app-item,.module-item,.portal-menu-item') || el
      try { target.scrollIntoView({ block: 'center', inline: 'center' }) } catch (error) {}
      try {
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
        target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: target.ownerDocument.defaultView }))
      } catch (error) {}
      target.click()
      return true
    } catch (error) {
      return false
    }
  }

  function clickTextInWin(win, text) {
    try {
      var wanted = normalize(text)
      var nodes = Array.prototype.slice.call(
        win.document.querySelectorAll('a,button,span,div,li,td,p,h1,h2,h3,[role="button"],[title]')
      )
      var exact = []
      var partial = []
      nodes.forEach(function (el) {
        if (!isVisible(el)) return
        var own = normalize(el.innerText || el.textContent || el.title || '')
        if (!own) return
        if (own === wanted) exact.push(el)
        else if (own.indexOf(wanted) >= 0 && own.length <= wanted.length + 40) partial.push(el)
      })
      var picked = exact[0] || partial[0]
      if (picked) return clickElement(picked)
      for (var i = 0; i < win.frames.length; i++) {
        if (clickTextInWin(win.frames[i], text)) return true
      }
    } catch (error) {}
    return false
  }

  async function clickUntil(root, text, ready, timeoutMs, intervalMs) {
    var deadline = Date.now() + (timeoutMs || 60000)
    var clickedOnce = false
    while (Date.now() < deadline) {
      if (ready()) return true
      var clicked = clickTextInWin(root, text)
      clickedOnce = clickedOnce || clicked
      await sleep(clicked ? 700 : (intervalMs || 900))
      if (ready()) return true
    }
    return ready() || clickedOnce
  }

  function isTemplateslistUrl(url) {
    var value = String(url || '')
    if (!/pay-voucher-web\\/record\\/templateslist/i.test(value)) return false
    return value.indexOf(MENUID) >= 0 || /[?&]viewCode=zfm621198001(?:&|$)/i.test(value) || /[?&]myMenuId=2020120616061(?:&|$)/i.test(value)
  }

  function isInjectedFrameElement(frame) {
    try { return !!frame && frame.id === 'zhangwu-directpay-templateslist-iframe' } catch (error) { return false }
  }

  function isInjectedFrameWindow(win) {
    try { return isInjectedFrameElement(win.frameElement) } catch (error) { return false }
  }

  function pageReady(win) {
    try {
      if (isTemplateslistUrl(win.location.href)) return true
    } catch (error) {}
    try {
      var iframes = win.document.querySelectorAll('iframe')
      for (var i = 0; i < iframes.length; i++) {
        var src = iframes[i].src || iframes[i].getAttribute('src') || ''
        if (isTemplateslistUrl(src)) return true
      }
    } catch (error) {}
    try {
      for (var j = 0; j < win.frames.length; j++) {
        if (pageReady(win.frames[j])) return true
      }
    } catch (error) {}
    return false
  }

  function menuFrameReady(win) {
    if (isInjectedFrameWindow(win)) return false
    try {
      if (isTemplateslistUrl(win.location.href)) return true
    } catch (error) {}
    try {
      var iframes = win.document.querySelectorAll('iframe')
      for (var i = 0; i < iframes.length; i++) {
        if (isInjectedFrameElement(iframes[i])) continue
        var src = iframes[i].src || iframes[i].getAttribute('src') || ''
        if (isTemplateslistUrl(src)) return true
      }
    } catch (error) {}
    try {
      for (var j = 0; j < win.frames.length; j++) {
        if (menuFrameReady(win.frames[j])) return true
      }
    } catch (error) {}
    return false
  }

  function frameworkPageReady(root) {
    if (!menuFrameReady(root)) return false
    return textExistsIn(root, '集中支付') && (textExistsIn(root, '直接支付外部数据') || textExistsIn(root, '直接支付录入'))
  }

  function removeTemplateslistIframe(win, seen) {
    seen = seen || []
    if (!win || seen.indexOf(win) >= 0) return
    seen.push(win)
    try {
      var existing = win.document && win.document.getElementById('zhangwu-directpay-templateslist-iframe')
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing)
    } catch (error) {}
    try {
      for (var i = 0; i < win.frames.length; i++) removeTemplateslistIframe(win.frames[i], seen)
    } catch (error) {}
  }

  function findTemplateslistWindow(win) {
    try {
      if (isTemplateslistUrl(win.location.href)) return win
    } catch (error) {}
    try {
      var iframes = win.document.querySelectorAll('iframe')
      for (var i = 0; i < iframes.length; i++) {
        var src = iframes[i].src || iframes[i].getAttribute('src') || ''
        if (isTemplateslistUrl(src)) {
          try {
            var frameWin = iframes[i].contentWindow
            if (frameWin && frameWin.fetch) return frameWin
          } catch (error) {}
          return win
        }
      }
    } catch (error) {}
    try {
      for (var j = 0; j < win.frames.length; j++) {
        var found = findTemplateslistWindow(win.frames[j])
        if (found) return found
      }
    } catch (error) {}
    return null
  }

  function injectTemplateslistIframe(root, forceReload, visibleFrame) {
    try {
      var doc = (root && root.document) || document
      var existing = doc.getElementById('zhangwu-directpay-templateslist-iframe')
      if (existing && forceReload && existing.parentNode) {
        existing.parentNode.removeChild(existing)
        existing = null
      }
      if (existing) {
        if (visibleFrame) {
          existing.style.cssText = [
            'position:fixed','left:0','top:0','width:100%','height:100%',
            'border:0','background:#fff','z-index:2147483000'
          ].join(';')
        }
        return existing
      }
      var url = '/pay-voucher-web/record/templateslist.html?menuid=' + MENUID + '&viewCode=zfm621198001&myMenuId=2020120616061&_=' + Date.now()
      var ifr = doc.createElement('iframe')
      ifr.id = 'zhangwu-directpay-templateslist-iframe'
      ifr.src = url
      ifr.style.cssText = visibleFrame
        ? [
            'position:fixed','left:0','top:0','width:100%','height:100%',
            'border:0','background:#fff','z-index:2147483000'
          ].join(';')
        : 'position:fixed;left:-99999px;top:0;width:1200px;height:800px;border:0;z-index:-1;'
      doc.body.appendChild(ifr)
      return ifr
    } catch (error) {
      return null
    }
  }

  async function openDirectPayViaIframe(root, forceReload, visibleFrame) {
    var ifr = injectTemplateslistIframe(root, forceReload, visibleFrame)
    if (!ifr) return false
    await new Promise(function (resolve) {
      var done = false
      function finish() {
        if (!done) {
          done = true
          resolve()
        }
      }
      try { ifr.addEventListener('load', finish) } catch (error) {}
      setTimeout(finish, 30000)
    })
    await sleep(2000)
    try {
      var w = ifr.contentWindow
      if (w && w.location && w.location.href) return isTemplateslistUrl(w.location.href)
    } catch (error) {}
    return pageReady(root)
  }

  async function openDirectPayPage(root, ready) {
    ready = ready || function () { return pageReady(root) }
    if (ready()) return true

    status('自动导航：进入预算执行模块 ...')
    if (!textExistsIn(root, '集中支付') && textExistsIn(root, '预算执行')) {
      await clickUntil(root, '预算执行', function () {
        return ready() || textExistsIn(root, '集中支付')
      }, 20000)
    }
    if (ready()) return true
    if (!textExistsIn(root, '集中支付')) {
      throw new Error('当前页面找不到“集中支付”菜单。请确认已登录一体化系统，并打开过预算执行入口。')
    }

    status('自动导航：集中支付 → 支付管理 ...')
    await clickUntil(root, '集中支付', function () {
      return ready() || textExistsIn(root, '支付管理')
    }, 20000)
    if (ready()) return true
    if (!textExistsIn(root, '支付管理')) {
      throw new Error('没有展开“集中支付 → 支付管理”。请确认当前账号有直接支付外部数据权限。')
    }

    status('自动导航：支付管理 → 直接支付外部数据 ...')
    await clickUntil(root, '支付管理', function () {
      return ready() || textExistsIn(root, '直接支付外部数据') || textExistsIn(root, '直接支付录入')
    }, 20000)
    await sleep(300)
    await clickUntil(root, '直接支付外部数据', ready, 20000)
    if (!ready()) {
      await clickUntil(root, '直接支付录入', ready, 15000)
    }
    if (!ready()) {
      throw new Error('没有等到“直接支付外部数据”页面加载完成。请确认菜单权限和网络正常后重试。')
    }
    await sleep(1500)
    return true
  }

  try {
    if (window.top && window !== window.top) {
      return { ok: false, skipped: true, reason: 'skip non-top frame' }
    }
    if (!RECORDS.length && !OPEN_ONLY) {
      status('没有可推送的报账记录', 'err')
      clearStatusLater(5000)
      return { ok: false, outcome: 'failed', submitted: false, rejected: false, reason: '记录为空', trace: TRACE, traceText: TRACE.join('\\n') }
    }

    var root = window.top || window
    var readyForOpen = MENU_ONLY ? function () { return frameworkPageReady(root) } : function () { return pageReady(root) }

    if (MENU_ONLY) {
      removeTemplateslistIframe(root)
      if (!readyForOpen() || (OPEN_ONLY && FORCE_RELOAD)) {
        status('自动导航：预算执行 → 集中支付 → 直接支付外部数据 ...')
        try {
          await openDirectPayPage(root, readyForOpen)
        } catch (navErr) {
          status('原系统菜单导航失败：' + (navErr && navErr.message ? navErr.message : navErr), 'warn')
        }
      }
    } else if (!pageReady(root) || (OPEN_ONLY && FORCE_RELOAD)) {
      status('正在打开“直接支付外部数据”页面 ...')
      await openDirectPayViaIframe(root, FORCE_RELOAD, VISIBLE_FRAME)
    }
    if (!readyForOpen() && !MENU_ONLY) {
      status('iframe 直达未成功，改走菜单导航 ...', 'warn')
      try {
        await openDirectPayPage(root)
      } catch (navErr) {
        status('菜单导航也失败：' + (navErr && navErr.message ? navErr.message : navErr), 'warn')
      }
    }
    if (!readyForOpen()) {
      status('未能打开“直接支付外部数据”页面', 'err')
      clearStatusLater(10000)
      return {
        ok: false,
        outcome: 'failed',
        submitted: false,
        rejected: false,
        reason: MENU_ONLY
          ? '未能通过原一体化菜单框架打开“直接支付外部数据”页。请确认当前账号有该菜单权限。'
          : '未能打开“直接支付外部数据”页：菜单导航与页内 iframe 直达都失败。',
        trace: TRACE,
        traceText: TRACE.join('\\n')
      }
    }

    if (OPEN_ONLY) {
      status('已打开“直接支付外部数据”页面', 'ok')
      clearStatusLater(5000)
      return { ok: true, recordCount: 0, opened: true, trace: TRACE, traceText: TRACE.join('\\n') }
    }

    status('推送批次 ' + (BATCH_NO || '-') + '：' + RECORDS.length + ' 条报账记录到直接支付外部数据...')
    var progressKey = 'pushReimbursement' + Date.now()
    var postUrl =
      '/pay-voucher-server/grp/fes/pay/raw/savePayRawData?menuid=' + MENUID +
      '&progress_key=' + progressKey

    var execWin = findTemplateslistWindow(root)
    if (!execWin) {
      throw new Error('已进入预算执行，但没有定位到“直接支付外部数据/直接支付录入”页面，请手动打开该页面后重试。')
    }
    var fetchFn
    try {
      fetchFn = (execWin && execWin.fetch) ? execWin.fetch.bind(execWin) : fetch
    } catch (error) {
      throw new Error('无法在“直接支付外部数据”页面上下文发起推送，请手动打开该页面后重试。')
    }

    function normalizeCode(v) { return String(v || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase() }
    function codeMatches(a, b) {
      var ca = normalizeCode(a)
      var cb = normalizeCode(b)
      return !!(ca && cb && (ca === cb || ca.endsWith(cb) || cb.endsWith(ca)))
    }
    function nameMatches(a, b) {
      var na = normalize(a)
      var nb = normalize(b)
      return !!(na && nb && (na === nb || na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0))
    }

    var expectedCode = normalizeCode(TARGET_UNIT && TARGET_UNIT.unitImportCode) || normalizeCode(RECORDS[0] && RECORDS[0].agency_code)
    var expectedName = normalize(TARGET_UNIT && TARGET_UNIT.unitFullName) || normalize(RECORDS[0] && RECORDS[0].agency_code_name)
    if (expectedCode || expectedName) {
      for (var ri = 0; ri < RECORDS.length; ri++) {
        var rec = RECORDS[ri] || {}
        var recHasIdentity = !!(normalizeCode(rec.agency_code) || normalize(rec.agency_code_name))
        if (recHasIdentity && !codeMatches(rec.agency_code, expectedCode) && !nameMatches(rec.agency_code_name, expectedName)) {
          REJECTED = true
          throw new Error('直接支付数据单位（' + [rec.agency_code || '', rec.agency_code_name || ''].filter(Boolean).join(' ') + '）与本机设置单位不一致，已阻止推送。')
        }
      }
      var sessionUrls = ['/framework-engin2/userSession/user', '/new-framework-engin2/userSession/user?time=' + Date.now()]
      for (var si = 0; si < sessionUrls.length; si++) {
        try {
          var sRes = await fetchFn(sessionUrls[si], { credentials: 'include' })
          if (!sRes || !sRes.ok) continue
          var sJson = await sRes.json()
          var sData = sJson && (sJson.data || sJson.user || sJson)
          if (!sData || typeof sData !== 'object') continue
          var sCode = String(sData.agency_code || sData.agencyCode || sData.orgCode || sData.org_code || sData.budgetUnitCode || sData.unitCode || '').replace(/-0101$/i, '')
          var sName = String(sData.agency_name || sData.agencyName || sData.orgName || sData.org_name || sData.unitName || sData.acctSetName || '')
          if (!normalizeCode(sCode) && !normalize(sName)) continue
          if (!codeMatches(sCode, expectedCode) && !nameMatches(sName, expectedName)) {
            REJECTED = true
            throw new Error('当前一体化登录单位（' + [sCode, sName].filter(Boolean).join(' ') + '）与待推送单位（' + [expectedCode, expectedName].filter(Boolean).join(' ') + '）不一致，已阻止推送直接支付数据。')
          }
          break
        } catch (sErr) {
          if (REJECTED) throw sErr
        }
      }
    }

    // 从这里起记录已经发给一体化。「直接支付外部数据」是追加导入，重复提交会多出一份待支付记录，
    // 除服务端明确拒绝（4xx / 业务失败码）外，任何断网、5xx、返回页面、进度未完成均算结果不明，禁止自动重试。
    SUBMITTED = true
    var postRes = await fetchFn(postUrl, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json;charset=UTF-8' },
      body: JSON.stringify({ data: JSON.stringify(RECORDS) })
    })
    if (!postRes.ok) {
      if (postRes.status >= 400 && postRes.status < 500) REJECTED = true
      throw new Error('savePayRawData HTTP ' + postRes.status)
    }
    var postText = ''
    try { postText = await postRes.text() } catch (error) { postText = '' }
    var postJson = null
    try { postJson = postText ? JSON.parse(postText) : null } catch (error) {}
    if (!postJson) {
      if (/^\\s*</.test(postText || '')) {
        throw new Error('savePayRawData 返回了页面内容，不是推送结果。请确认一体化登录未失效，并停在“直接支付外部数据”页面。')
      }
      throw new Error('savePayRawData 没有返回可识别的推送结果。')
    }
    var postCode = postJson.status_code != null ? String(postJson.status_code) : ''
    var postMessage = String(postJson.reason || postJson.message || postJson.msg || '')
    var looksOk = postJson.success === true || postJson.ok === true || /成功|完成|已保存|已接收/.test(postMessage)
    if (!postCode && !looksOk) {
      throw new Error('savePayRawData 未返回明确成功结果，不能确认数据已保存：' + JSON.stringify(postJson).slice(0, 500))
    }
    if (postCode && postCode !== '200' && postCode !== '0000') {
      REJECTED = true
      throw new Error('savePayRawData 返回 ' + postJson.status_code + ': ' + (postJson.reason || postJson.message || ''))
    }

    status('服务端处理中...')
    var progressUrl =
      '/pay-voucher-server/progress/check?progress_key=' + progressKey +
      '&menuid=' + MENUID + '&_=' + Date.now()
    var lastPct = ''
    var lastProgressText = ''
    var completed = false
    var pollDeadline = Date.now() + 60000
    while (Date.now() < pollDeadline) {
      try {
        var pRes = await fetchFn(progressUrl, { credentials: 'include' })
        var pJson = await pRes.json()
        var pct = pJson.progress_value || ''
        lastProgressText = pJson.progress_text || lastProgressText
        if (pct && pct !== lastPct) {
          status('进度 ' + pct + '：' + (pJson.progress_text || ''))
          lastPct = pct
        }
        var progressText = String(pJson.progress_text || pJson.message || '')
        var explicitFail = pJson.success === false || pJson.ok === false || /失败|错误/.test(progressText)
        if (explicitFail) {
          completed = false
          break
        }
        if (pct === '100%' || pct === '100' || pJson.success === true || /完成|成功/.test(progressText)) {
          completed = true
          break
        }
      } catch (error) {}
      await sleep(700)
    }
    if (!completed) {
      throw new Error('直接支付外部数据处理进度未完成，最后进度：' + (lastPct || '未返回') + (lastProgressText ? '，' + lastProgressText : ''))
    }

    status('完成！已推送 ' + RECORDS.length + ' 条到直接支付外部数据', 'ok')
    clearStatusLater(8000)
    return { ok: true, recordCount: RECORDS.length, batchNo: BATCH_NO, trace: TRACE, traceText: TRACE.join('\\n') }
  } catch (error) {
    var msg = error && error.message ? error.message : String(error)
    status(msg, 'err')
    clearStatusLater(12000)
    var outcome = SUBMITTED && !REJECTED ? 'unknown' : 'failed'
    return { ok: false, outcome: outcome, submitted: SUBMITTED, rejected: REJECTED, reason: msg, batchNo: BATCH_NO, trace: TRACE, traceText: TRACE.join('\\n') }
  }
})()
`
}
