# PWA隔离实施记录

2026-11-14，按用户“PWA放到最后”及本轮“继续”授权实施安装入口。此前六文件跨部门入口已隔离验证；生产迁移仍待另行确认。

调查：网页没有manifest或Service Worker，差旅、人事、发票共用travel-web，线上代理前缀/travel/，本地根路径运行。不得注册控制整个生产域名的worker，不得缓存敏感响应，不得清理同域相册/门户等其他应用的数据。

修改范围：travel-web/server.js（静态入口引用、MIME和不缓存响应）、public/pwa.js（安装/会话结束清屏）、public/pwa-sw.js（本范围网络直读和离线提示）、public/pwa.webmanifest（相对作用域/入口）；图标源public/pwa-icon.svg和其生成PNG，以及图标生成工具build-pwa-icons.cjs。测试和本文不计业务文件。所有逻辑在网页安装支持层，不修改三个模块的业务脚本、数据库、授权、同步、导入、月结或备份结构。

调用关系：现有HTTP服务serveStatic给index/hr/invoices三个静态入口加入外部pwa.js与manifest；浏览器注册同目录worker。worker只处理同源且在注册作用域内的请求；API仍由现有服务处理并核验登录和权限。退出/改密仅在原接口成功后通知受控页面清屏，不改变认证结论。无新依赖。

基线：分支codex/department-collaboration，HEAD846fe6479bf90b62cdc0fc5c790e8d1989741438，app2.6.57、开发schema6。前期全部未提交协作改动保留，server.js已有本任务改动，本次前副本存.codex-dev/pwa-before-20261114/server.js。test-hr-collaboration.cjs及test-school-accounts.cjs修改前通过；上轮完整1955通过1项既有期间失败、类型与构建通过。已查known-issues，无既有PWA记录；学校账号首改密及独立授权规则继续有效。

验证计划：真实Chromium读取manifest/图标及安装条件、root和/travel/作用域；真实登录请求不写CacheStorage，离线不返回业务数据，退出使本应用其他窗口清屏且会话失效，不影响作用域外页面。保留既有人事和发票浏览器回归。只启动虚构临时库和本机端口，不用真实账号。

四层回滚：代码恢复本次前server副本并移除入口引用，保留前期工作；数据无新增业务存储或缓存；生产配置不变；发布本轮未执行。若未来已经部署worker，回退必须先发布同路径停用worker并让已安装客户端更新，不能只删除worker文件；本轮不向生产注册worker。不提交、推送、升版或打包。

参考：Chromium安装清单/图标要求见 https://web.dev/articles/add-manifest ，网络no-store行为见 https://developer.mozilla.org/en-US/docs/Web/API/Request/cache 。安装提示由浏览器决定，不能伪造系统安装完成。

## 验收结果

【验证状态】隔离开发已验证；未部署，也未在Windows/iOS/Android实际安装。

【实现与范围】实际文件与上列计划一致。serveStatic只向差旅、人事、发票三个HTML入口添加引用，业务脚本不改；server的响应统一no-store。manifest固定相对id、作用域及启动页，人事/发票/差旅为快捷入口。Service Worker不调用CacheStorage、不离线排队，不改变请求凭据、请求体或权限校验。仅联网转发；断网导航给503说明，API读取失败。退出/改密成功才通知范围内页面清屏，失败不清屏；差旅发起退出的当前窗口保留原跳转统一门户注销，避免被登录页导航抢占。作用域外页面及存储不清理。用户已下载的Excel/附件不属于PWA缓存，本功能不会删除它们。

【验证】

- node travel-web/build-pwa-icons.cjs：从SVG源渲染192/512 PNG；重复生成SHA256一致，无新依赖。未手改生成PNG。
- 设置HR_VISUAL_SCRIPT为travel-web/test-pwa-browser.cjs，运行node travel-web/test-hr-collaboration.cjs：真实临时HTTP服务、SQLite和Chromium通过。根路径及/travel/真实注册；manifest无解析错误、Page.getInstallabilityErrors为空、图标真实尺寸正确；原登录账号读取HR仍无CacheStorage、离线API拒绝、离线导航不含业务资料；退出与成功改密清除其他本应用窗口，失败改密保留会话；作用域外网页和存储保留，差旅统一门户退出跳转保留。
- 安装按钮无浏览器提示/取消/接受/已安装事件分支通过。安装条件由真实Chromium检查；系统安装事件边界在按钮测试中替换，避免自动安装到操作系统，不能写成已经实机安装。390逻辑像素手机布局无横向溢出，截图已查看。
- HR_VISUAL_SCRIPT=test-hr-excel-browser.cjs配合协作测试通过：真实Excel导出、回导、旧模板、身份更正、协调、卡号遮蔽、即时岗位变更及电脑手机布局保留。
- Electron运行test-invoice-browser.cjs通过：原件/财务结果分离、保存失败重试、终审、登记、电脑手机。该测试HTTP边界为虚构夹具，不替代云端业务迁移验收。
- node travel-web/test-school-accounts.cjs和test-hr-permissions.cjs通过；node --check检查server.js、pwa.js、pwa-sw.js、test-pwa-browser.cjs通过；git diff --check通过。

【测试问题记录】首次测试清理窗口时可能提前退出，未生成结果，未计作PWA通过；增加明确退出/连接清理和45秒阶段超时。安装菜单提示等待失败时，先隔离浏览器原生提示，避免“总走菜单提示”的假设；后续核对发现人事刷新尚未结束时会暂时禁用全页按钮，测试须等按钮恢复可点击再操作。保留原菜单断言，增加明确就绪等待后完整用例通过。调试命令在未加载页面上挂起已定位，先加载about:blank再启用调试。没有通过删除或放宽业务断言处理这些问题。

【基线与未执行】本轮仅网页PWA层，未重跑桌面类型/构建/全量；上轮1955通过1项既有期间失败、类型与构建通过不冒充本轮结果。未操作真实业务库、正式服务、真实账号、手机系统安装或实体打印。浏览器结果和截图见app/.codex-dev/pwa/result.json及mobile.png；报告含实际验证时间和随机临时目录。

【风险与文档】正式运行需HTTPS及/travel/尾斜线路径，浏览器支持和安装提示策略可能不同。服务器端版本撤回不能自动卸载已安装快捷方式。当前没有新增业务数据库或迁移，无数据修复需要。PWA已补齐隔离开发，生产迁移/上线和其他独立服务主题仍不在本次实施内。

## 上线与停用边界（仅方案，未执行）

上线先审查生产server与本地前期协作增量，不能整目录覆盖；先完成另行批准的业务迁移和备份，再部署PWA文件。校验HTTPS下三个入口、manifest/PNG MIME、worker路径与作用域、API no-store、真实退出及改密。不改Nginx监听、EasyTier或其他应用。

若未来需要停用：先去除三个页面的注册入口；仍在原pwa-sw.js地址发布下面的临时停用脚本，保持no-store，让既有客户端收到更新后取消注册并刷新。不能直接删除worker文件或清空整个域名存储。待客户端更新验证后才撤下资源；离线客户端要等下次联网，操作系统快捷方式由用户移除。

```js
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  const scope = self.registration.scope
  await self.registration.unregister()
  for (const client of await self.clients.matchAll({ type: 'window' })) {
    if (client.url.startsWith(scope)) await client.navigate(client.url)
  }
})()))
```

代码回滚只恢复本阶段server副本及入口增量，保留前期协作修改；数据未新增业务存储，无需恢复；配置未改生产；发布未执行，不降级桌面版本，不提交、推送、升版、打包。
