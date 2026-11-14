(() => {
  'use strict'
  const base = new URL('./', document.currentScript.src)
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return
  const panel = document.createElement('aside')
  panel.id = 'pwa-install-panel'
  panel.setAttribute('aria-label', '网页安装')
  panel.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:8px 16px;font:inherit'
  const button = document.createElement('button')
  button.type = 'button'; button.textContent = '安装到桌面'
  const hint = document.createElement('span')
  hint.setAttribute('role', 'status'); hint.textContent = '需要联网使用，不保存离线业务数据。'
  panel.append(button, hint); document.body.prepend(panel)
  const style = document.createElement('style')
  style.textContent = '@media print{#pwa-install-panel{display:none!important}}'
  document.head.append(style)
  const standalone = matchMedia('(display-mode: standalone)')
  const updateDisplay = () => { panel.style.display = standalone.matches || navigator.standalone === true ? 'none' : 'flex' }
  standalone.addEventListener('change', updateDisplay); updateDisplay()
  let installation
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault(); installation = event
  })
  button.addEventListener('click', async () => {
    if (!installation) {
      hint.textContent = '请使用浏览器菜单中的“安装应用”或“添加到主屏幕”；若未提供，可继续在浏览器使用。'
      return
    }
    const pending = installation; installation = undefined; button.disabled = true
    try {
      await pending.prompt()
      const choice = await pending.userChoice
      hint.textContent = choice.outcome === 'accepted' ? '已接受安装，请等待浏览器完成。' : '已取消安装，可继续在浏览器使用。'
    } catch (error) {
      hint.textContent = `安装未完成：${error.message}`
    } finally { button.disabled = false }
  })
  window.addEventListener('appinstalled', () => { installation = undefined; panel.style.display = 'none' })
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.source !== navigator.serviceWorker.controller || event.data?.type !== 'school-session-ended') return
    // 先清掉当前文档和表单，再加载登录页，其他窗口不会继续展示旧账号资料。
    document.body.replaceChildren(document.createTextNode('登录已结束，请重新登录。'))
    localStorage.removeItem('travel_web_school_id')
    location.replace(new URL('hr.html', base).href)
  })
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
  navigator.serviceWorker.register(new URL('pwa-sw.js', base), { scope: base.href, updateViaCache: 'none' }).catch(error => {
    hint.textContent = `桌面安装支持未就绪：${error.message}。可继续在浏览器使用。`
  })
})()
