'use strict'
const scope = new URL(self.registration.scope)
self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()) })
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()) })
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  event.respondWith((async () => {
    let response
    try {
      response = await fetch(event.request, { cache: 'no-store' })
    } catch (error) {
      if (event.request.mode !== 'navigate') throw error
      return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>需要联网</title><body><h1>学校业务协作需要联网</h1><p>当前无法连接服务。联网后请刷新页面；本应用不缓存离线业务数据。</p></body></html>', {
        status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
      })
    }
    const route = url.pathname.slice(scope.pathname.length)
    if (event.request.method === 'POST' && ['api/auth/logout', 'api/auth/change-password'].includes(route) && response.ok) {
      const result = await response.clone().json()
      if (result.success === true) {
        for (const client of await self.clients.matchAll({ type: 'window' })) {
          if (!client.url.startsWith(scope.href)) continue
          // 差旅当前窗口还须跳转统一门户注销，不能用登录页导航抢占它。
          const page = new URL(client.url).pathname
          if (client.id === event.clientId && route === 'api/auth/logout' && [scope.pathname, scope.pathname + 'index.html'].includes(page)) continue
          client.postMessage({ type: 'school-session-ended' })
        }
      }
    }
    return response
  })())
})
