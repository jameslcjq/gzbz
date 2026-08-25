# 差旅填报审批 Web

这是独立的差旅填报审批服务，先不改动现有工资报账软件。

## 启动

```powershell
cd E:\工资报账\travel-web
npm.cmd start
```

默认地址：

```text
http://127.0.0.1:8788
```

局域网手机访问时，用电脑局域网 IP 替换 `127.0.0.1`。

## 默认账号

```text
admin / 123456
```

## 当前能力

- 手机端、电脑端浏览器填报差旅申请。
- 多学校：管理员可新增学校，切换当前学校；申请、设置、打印按学校隔离。
- 授权中心同步：只同步并允许使用已开通 `工资报账` 的学校。
- 每个学校自动生成二维码，扫码后进入该学校专属填报页。
- 扫码填报无需登录，提交后直接进入后台“已提交”审批状态。
- 学校审批账号：管理员可为每所学校创建审批账号，审批账号只能查看和审批本校差旅申请。
- 管理端列表查询、多选、提交、审批通过、退回。
- 批量打印出差审批单。
- 批量打印差旅费报销单。
- 批量打印审批单 + 报销单。
- 打印次数和最后打印时间记录。
- 附件上传，使用网页上传到本地 `uploads` 目录。
- 差旅基础设置：单位、补助标准、交通工具、审批人、报销经手人。

## 多学校

默认管理员是全局管理员：

```text
admin / 123456
```

登录后在顶部选择当前学校。进入“差旅设置”可以新增学校。每个学校拥有独立的：

- 差旅申请列表
- 打印标题和工作单位
- 默认补助标准
- 默认交通工具
- 审批人
- 报销经手人
- 记账科目

旧版单学校数据会在启动时自动挂到默认学校 `沭阳县桑墟初级中学`。

## 学校管理员与审批账号

建议每个学校配置 1 个学校管理员，由学校管理员维护本校审批账号：

- 总管理员：同步授权中心学校、创建学校、创建或停用学校管理员和审批账号。
- 学校管理员：只能查看和设置自己学校，复制本校二维码，创建、重置或停用本校审批账号。
- 学校审批人：只能查看自己学校的差旅申请，对 `已提交` 申请执行“通过”或“退回”。

总管理员登录后台后进入“差旅设置”，在“学校账号管理”中先为学校创建“学校管理员”。学校管理员登录后进入“差旅设置”，在“本校审批账号”中创建账号：

- 绑定学校
- 登录账号
- 姓名
- 初始密码

所有学校账号都按绑定学校隔离。学校管理员和审批人登录后只能看到自己学校的差旅申请；不能查看、审批、退回、标记报销其他学校的申请。审批账号不能新增学校、不能修改学校设置、不能新增或编辑差旅申请，也不能标记报销。

## 授权中心与二维码

授权中心需要提供服务端同步接口：

```text
GET /api/license/travel/eligible-schools
Authorization: Bearer <TRAVEL_SYNC_TOKEN>
```

差旅系统启动时配置：

```text
TRAVEL_AUTH_CENTER_URL=https://jyj.yunbg.vip
TRAVEL_SYNC_TOKEN=授权中心和差旅系统一致的同步密钥
TRAVEL_WEB_PUBLIC_BASE_URL=https://jyj.yunbg.vip/travel
```

配置后，差旅系统只允许授权中心里 `工资报账` 授权有效的学校使用。管理员登录后进入“差旅设置”，点击“同步授权学校”，系统会创建或更新学校，并为每所学校生成二维码。二维码地址格式：

```text
https://jyj.yunbg.vip/travel/public-form.html?s=<学校二维码标识>
```

老师扫码后，填报页自动绑定到对应学校；后端提交时仍会按二维码标识重新校验学校和授权状态。

## 部署到授权中心服务器

当前服务可以部署到授权中心服务器旁边，建议作为独立 Web 服务运行，再由 Nginx 反向代理到 HTTPS 域名，例如：

```text
https://jyj.yunbg.vip/travel/
```

部署前建议补齐：

- 设置强密码和 `TRAVEL_WEB_SESSION_SECRET`。
- 把 `TRAVEL_WEB_DB` 指向服务器持久化目录。
- 把 `uploads/` 放在服务器备份范围内。
- Nginx 配置请求体大小，保证附件上传可用。
- 用 systemd 单独注册服务，例如 `travel-web.service`。
- 授权中心作为学校准入入口，差旅系统只消费授权中心返回的 `工资报账` 有效学校。

## 报账业务集成（工资报账软件对接 · 授权中心中转）

工资报账软件「报账业务 → 差旅报账」**不直接**连差旅系统，也**不在客户端填任何令牌**：

```text
工资报账软件 ──(凭已有授权 license_key)──► 授权中心 ──(携共享令牌，内网)──► travel-web
```

- 授权中心用 `license_key` 定位该客户对应学校（`customer_code`，与同步学校口径一致），
  再携 `TRAVEL_SYNC_TOKEN` 内网调用 travel-web 集成接口，只返回**本校**数据。
- 客户端零配置：装了工资报账、激活了授权即可用。

travel-web 集成接口（由授权中心服务端调用，令牌鉴权，未配置令牌返回 403）：

```text
GET  /api/integration/applications?status=&month=&school_code=&keyword=
POST /api/integration/applications/:id/reimbursed   body: { "batch_no": "可选", "school_code": "归属校校验" }
Authorization: Bearer <TRAVEL_INTEGRATION_TOKEN 或 TRAVEL_SYNC_TOKEN>
```

- 列表默认返回 `approved` 与 `reimbursed` 状态，含出差明细与所属学校打印设置。
- 写回接口只允许把 `approved` 标记为 `reimbursed`（已报销/已归档幂等返回）；带 `school_code` 时校验申请归属该校，防越权。
- 令牌用 `TRAVEL_INTEGRATION_TOKEN`，未单独设置时回退 `TRAVEL_SYNC_TOKEN`（与授权中心共用的同一密钥）。

**授权中心侧**（`stcw-license-server/dist/app.js`）新增中转端点，客户端调用：

```text
GET  /api/license/travel/applications?license_key=<key>&status=&month=&keyword=
POST /api/license/travel/applications/:id/reimbursed   body/header 带 license_key
```

授权中心可选环境变量 `TRAVEL_WEB_INTERNAL_URL`（默认 `http://127.0.0.1:8788`）指向本机 travel-web 服务端口。

## 安全相关环境变量

```text
TRAVEL_WEB_SESSION_SECRET=强随机会话密钥（默认值会在启动时告警）
TRAVEL_WEB_ADMIN_PASSWORD=管理员初始密码（默认 123456 会在启动时告警）
TRAVEL_WEB_SECURE_COOKIE=1   # 反代 HTTPS 时给会话 Cookie 加 Secure；https 公开地址会自动开启
TRAVEL_WEB_TRUSTED_PROXY_HOPS=1   # 取 X-Forwarded-For 倒数第几段作为客户端地址；0 = 完全不认这个头
TRAVEL_WEB_TRUSTED_PROXY_IPS=     # 反代不在本机/内网时，逗号分隔列出它的地址
```

登录失败限流按客户端地址计数：同一地址同一账号 15 分钟最多失败 5 次；为避免学校共用
出口地址下某位老师输错密码锁住所有人，地址级 30 次总桶只累计“账号不存在”的失败。
而地址是从 `X-Forwarded-For` 取的。Nginx 的 `$proxy_add_x_forwarded_for` 往链尾追加它
看到的地址，所以默认取**倒数第 1 段**；取链首会让请求自带的这个头赢过反代，限流的键
就等于交给调用方随便挑了。多加一层反代（如 CDN 回源）就把 `HOPS` 相应调大。
直连方不是本机/内网时一律忽略该头、以 socket 地址为准，需要例外就用 `TRUSTED_PROXY_IPS`。

## 本地数据

- SQLite 数据库：`data/travel.sqlite`
- 附件目录：`uploads/`

这些运行时数据已被仓库 `.gitignore` 忽略。

## 环境变量

```text
TRAVEL_WEB_HOST=0.0.0.0
TRAVEL_WEB_PORT=8788
TRAVEL_WEB_DB=E:\工资报账\travel-web\data\travel.sqlite
TRAVEL_WEB_SESSION_SECRET=change-me
TRAVEL_WEB_ADMIN_PASSWORD=change-admin-password
TRAVEL_AUTH_CENTER_URL=https://jyj.yunbg.vip
TRAVEL_SYNC_TOKEN=change-me-too
TRAVEL_WEB_PUBLIC_BASE_URL=https://jyj.yunbg.vip/travel
```
