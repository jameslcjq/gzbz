# 手机扫码发票小程序同步方案

## 目标

为账务辅助增加一个面向多个单位的小程序扫码采集入口。小程序负责手机端扫码、补充备注和上传；云端负责单位隔离、权限、暂存、同步状态和审计；桌面端负责拉取待导入发票，并沿用现有本地发票入库、查重、归档和报账流程。

第一期不做完整云端账务系统，也不把桌面端本地库全量上云。云端只保存手机采集池和同步状态，桌面端仍是正式业务入库端。

## 总体架构

```text
微信小程序
  扫码/拍照/填写备注
        |
        | HTTPS API
        v
云端服务
  多单位隔离、成员权限、发票采集池、附件存储、同步游标、操作日志
        |
        | HTTPS API
        v
账务辅助桌面端
  登录/授权、拉取待导入、查重确认、写入本地 invoice 表、回写处理状态
```

## 一期功能边界

### 小程序

- 微信登录。
- 加入或切换单位。
- 扫描发票二维码，解析并预填核心字段。
- 支持手动修正发票号码、开票日期、金额、销方名称等字段。
- 可选上传发票图片或附件。
- 查看本人上传记录及处理状态。

### 云端服务

- 管理单位、成员、角色和桌面端设备。
- 保存扫码采集记录和附件元数据。
- 使用数链云查验接口补全销方、税号、税额、价税合计、发票状态等字段。
- 做基础去重：同单位下按 `qr_raw`、`invoice_code + invoice_no`、`invoice_no`、`seller_name + issue_date + total_amount` 标记重复或疑似重复。
- 提供桌面端增量拉取接口。
- 接收桌面端导入结果回写。
- 记录关键审计日志。

### 桌面端

- 设置或授权页中绑定云端单位。
- 新增“手机扫码待导入”入口。
- 拉取当前单位待处理发票。
- 复用现有发票字段映射、查重和本地 `invoice` 入库逻辑。
- 导入成功后回写云端状态。
- 支持重复、驳回、人工修正后导入。

## 多单位模型

所有业务数据都必须带 `tenant_id`，服务端根据登录态和成员关系推导 `tenant_id`，不能信任前端直接传入的单位 ID。

建议角色：

- `owner`：单位拥有者，管理单位、成员、桌面设备和授权。
- `admin`：单位管理员，审核成员、查看全部采集记录、处理异常。
- `staff`：普通扫码人员，只能上传和查看本人记录。
- `desktop`：桌面端设备身份，只能读取本单位待同步数据并回写处理结果。

加入单位建议用两种方式：

- 单位管理员生成短期邀请码或二维码。
- 管理员后台审批微信用户加入申请。

## 数据模型

### units

```sql
id                  TEXT PRIMARY KEY
name                TEXT NOT NULL
code                TEXT
status              TEXT NOT NULL
created_at          TEXT NOT NULL
updated_at          TEXT NOT NULL
```

### users

```sql
id                  TEXT PRIMARY KEY
wechat_openid       TEXT NOT NULL UNIQUE
wechat_unionid      TEXT
name                TEXT
phone               TEXT
status              TEXT NOT NULL
created_at          TEXT NOT NULL
updated_at          TEXT NOT NULL
```

### unit_members

```sql
id                  TEXT PRIMARY KEY
tenant_id           TEXT NOT NULL
user_id             TEXT NOT NULL
role                TEXT NOT NULL
status              TEXT NOT NULL
created_at          TEXT NOT NULL
updated_at          TEXT NOT NULL
UNIQUE(tenant_id, user_id)
```

### desktop_clients

```sql
id                  TEXT PRIMARY KEY
tenant_id           TEXT NOT NULL
device_id           TEXT NOT NULL
device_name         TEXT
license_key         TEXT
status              TEXT NOT NULL
last_seen_at        TEXT
created_at          TEXT NOT NULL
updated_at          TEXT NOT NULL
UNIQUE(tenant_id, device_id)
```

### invoice_captures

```sql
id                  TEXT PRIMARY KEY
tenant_id           TEXT NOT NULL
created_by          TEXT NOT NULL
source              TEXT NOT NULL        -- mini_program / desktop
status              TEXT NOT NULL        -- pending / pulled / imported / duplicate / rejected / error
qr_raw              TEXT
invoice_type        TEXT
invoice_code        TEXT
invoice_no          TEXT
issue_date          TEXT
check_code          TEXT
total_amount        NUMERIC
amount_without_tax  NUMERIC
tax_amount          NUMERIC
seller_name         TEXT
seller_tax_no       TEXT
buyer_name          TEXT
buyer_tax_no        TEXT
remark              TEXT
client_request_id   TEXT NOT NULL
desktop_invoice_id  TEXT
desktop_result      TEXT
duplicate_reason    TEXT
version             INTEGER NOT NULL DEFAULT 1
created_at          TEXT NOT NULL
updated_at          TEXT NOT NULL
UNIQUE(tenant_id, client_request_id)
```

建议索引：

```sql
CREATE INDEX idx_invoice_captures_tenant_status_updated
  ON invoice_captures(tenant_id, status, updated_at);

CREATE INDEX idx_invoice_captures_tenant_invoice_no
  ON invoice_captures(tenant_id, invoice_no);

CREATE INDEX idx_invoice_captures_tenant_qr_raw
  ON invoice_captures(tenant_id, qr_raw);
```

### invoice_attachments

```sql
id                  TEXT PRIMARY KEY
tenant_id           TEXT NOT NULL
capture_id          TEXT NOT NULL
storage_key         TEXT NOT NULL
file_name           TEXT
mime_type           TEXT
file_size           INTEGER
sha256              TEXT
created_at          TEXT NOT NULL
```

### sync_events

```sql
id                  TEXT PRIMARY KEY
tenant_id           TEXT NOT NULL
entity_type         TEXT NOT NULL
entity_id           TEXT NOT NULL
event_type          TEXT NOT NULL
payload_json        TEXT
created_at          TEXT NOT NULL
```

## 状态流转

```text
pending
  小程序已上传，等待桌面端处理

pulled
  桌面端已拉取，可选状态；如果要简单，第一期可以不落库这个状态

imported
  桌面端已成功写入本地 invoice 表

duplicate
  桌面端或云端判定重复

rejected
  桌面端人工驳回

error
  同步或入库失败，需要重试或人工处理
```

桌面端回写时需要带 `version`，服务端做乐观锁，避免两个桌面端同时处理同一条采集记录。

## API 草案

### 小程序登录

```http
POST /api/fpgl/mp/session
```

请求：

```json
{
  "code": "wx-login-code"
}
```

返回：

```json
{
  "token": "jwt-or-session-token",
  "user": {
    "id": "usr_...",
    "name": "张三"
  },
  "units": [
    {
      "id": "unt_...",
      "name": "某某学校",
      "role": "staff"
    }
  ]
}
```

### 上传扫码发票

```http
POST /api/fpgl/mp/invoice-captures
```

请求：

```json
{
  "tenant_id": "unt_...",
  "client_request_id": "uuid-from-mini-program",
  "qr_raw": "01,10,...",
  "fields": {
    "invoice_type": "全电发票",
    "invoice_code": "",
    "invoice_no": "241...",
    "issue_date": "2026-05-28",
    "total_amount": "128.00",
    "seller_name": "某某公司",
    "seller_tax_no": "913..."
  },
  "remark": "办公用品"
}
```

返回：

```json
{
  "id": "cap_...",
  "status": "pending",
  "duplicate_hint": null,
  "version": 1
}
```

说明：`tenant_id` 只用于用户选择单位，服务端必须校验当前用户确实属于该单位。

### 小程序查询记录

```http
GET /api/fpgl/mp/invoice-captures?tenant_id=unt_...&status=pending
```

返回：

```json
{
  "items": [
    {
      "id": "cap_...",
      "invoice_no": "241...",
      "issue_date": "2026-05-28",
      "total_amount": "128.00",
      "seller_name": "某某公司",
      "status": "pending",
      "updated_at": "2026-05-28T10:00:00+08:00"
    }
  ]
}
```

### 桌面端拉取待导入

```http
GET /api/fpgl/desktop/invoice-captures/pull?cursor=...&limit=100
```

返回：

```json
{
  "cursor": "next-cursor",
  "items": [
    {
      "id": "cap_...",
      "version": 1,
      "qr_raw": "01,10,...",
      "invoice_type": "全电发票",
      "invoice_code": "",
      "invoice_no": "241...",
      "issue_date": "2026-05-28",
      "total_amount": "128.00",
      "seller_name": "某某公司",
      "seller_tax_no": "913...",
      "remark": "办公用品",
      "created_by_name": "张三",
      "created_at": "2026-05-28T10:00:00+08:00"
    }
  ]
}
```

桌面端本地保存 `cursor`，建议放在 `app_settings`，例如：

```text
cloud_sync.invoice_capture_cursor
```

### 桌面端回写导入结果

```http
POST /api/fpgl/desktop/invoice-captures/{id}/ack
```

请求：

```json
{
  "version": 1,
  "status": "imported",
  "desktop_invoice_id": "123",
  "desktop_result": {
    "invoice_no": "241...",
    "local_duplicate_layer": null,
    "message": "已导入"
  }
}
```

返回：

```json
{
  "id": "cap_...",
  "status": "imported",
  "version": 2
}
```

## 桌面端接入点

当前桌面端已有这些可复用能力：

- `electron/main/services/invoiceParser/qrParser.ts`：已有发票二维码文本解析函数 `parseInvoiceQrText`。
- `electron/main/services/invoiceProcessingCore.ts`：已有识别结果映射、业务默认值、自动入库和识别日志结构。
- `electron/main/services/invoiceDedup.ts`：已有四层查重策略，包含 `qr_raw`、`file_hash`、`invoice_no` 和软重复。
- `electron/main/repositories/index.ts`：`repos.invoice.insert` 已封装空值规范和软重复标记。
- `electron/preload/index.ts`：需要新增 `cloudSync` 或 `mobileInvoice` 命名空间暴露给渲染进程。

一期桌面端建议新增模块：

```text
electron/main/services/cloudInvoiceSyncService.ts
electron/main/ipc/cloudInvoiceSync.ts
src/modules/reimbursement/views/MobileInvoiceImport.vue
```

渲染层新增入口建议放在发票管理菜单附近：

```text
发票登记
手机扫码待导入
已归档发票
```

## 桌面端本地导入策略

云端传回的是结构化字段，不一定有本地文件。第一期可以分两种情况：

### 仅二维码字段

桌面端把云端字段映射成 `invoice` 可写字段，调用本地查重后写库：

- `qr_raw` -> `invoice.qr_raw`
- `invoice_code` -> `invoice.invoice_code`
- `invoice_no` -> `invoice.invoice_no`
- `issue_date` -> `invoice.invoice_date`
- `total_amount` -> `invoice.total_amount` 和 `invoice.pay_amount`
- `seller_name` -> `invoice.seller_name` 和默认 `payee_name`
- `seller_tax_no` -> `invoice.seller_tax_no`
- `buyer_name` -> `invoice.buyer_name`
- `buyer_tax_no` -> `invoice.buyer_tax_no`
- `remark` -> `invoice.remark`
- 固定 `verify_status = manual` 或 `auto`
- 固定 `verify_source = 手机扫码`
- 固定 `import_status = MOBILE_CAPTURED` 或沿用现有 `AUTO_LOCAL_VERIFIED`

如果没有附件，`file_path` 可以为空，后续允许用户补附件或仅作为发票登记数据使用。

### 有图片或附件

桌面端下载附件到监控目录或临时目录，再走现有 `invoiceProcessingCore` 的识别/归档流程。好处是能复用 OCR、文件归档、哈希和缓存；缺点是流程更慢。

建议第一期默认走“结构化字段直接入库”，附件只做可选保存；第二期再做“附件下载后完整识别校验”。

## 去重策略

云端只做提示，不做最终业务裁决；桌面端最终裁决仍以本地库为准。

云端：

- 同单位 `client_request_id` 唯一，防止小程序重试造成重复写入。
- 同单位 `qr_raw` 命中时提示重复。
- 同单位 `invoice_code + invoice_no` 或 `invoice_no` 命中时提示重复。
- 同单位 `seller_name + issue_date + total_amount` 命中时提示疑似重复。

桌面端：

- 导入前调用本地查重逻辑。
- 命中硬重复时回写云端 `duplicate`。
- 命中软重复时允许导入，但在本地 `dup_warning_id` 和云端结果中标记。

## 安全要求

- 所有 API 必须 HTTPS。
- 小程序端使用微信登录，后端换取 `openid` 并签发自己的登录态。
- 桌面端使用授权码、设备码或桌面端专用 token 登录。
- 所有查询都必须按 `tenant_id` 隔离。
- 邀请码必须短期有效，可撤销，建议限制次数。
- 附件使用对象存储，不把文件直接塞进数据库。
- 关键操作写审计日志：加入单位、上传发票、桌面拉取、导入、驳回、成员变更。

## 后端部署建议

长期更推荐自有后端 API，而不是只依赖小程序云开发：

- 这个项目已经有授权服务概念，后续单位、授权、设备和扫码同步可以统一。
- 桌面端不是微信环境，使用自有 API 更直接。
- 多单位、审计、对象存储、后续网页管理后台都更容易扩展。

如果要快速验证，也可以用云函数和云数据库做 MVP，但接口和数据模型应按上面的结构设计，方便后续迁移。

## 开发顺序

### 第 0 步：确认账号和服务端

- 确认旧小程序 AppID 是否继续使用。
- 确认后端放在现有授权服务，还是新建独立服务。
- 确认对象存储方案。
- 确认单位绑定方式：邀请码、管理员审批，或两者都做。

### 第 1 步：云端基础

- 建表：单位、用户、成员、桌面设备、发票采集、附件、同步事件。
- 实现小程序登录和单位绑定。
- 实现上传扫码发票接口。
- 接入数链云查验 provider，并缓存查验结果。
- 实现桌面端拉取和回写接口。

### 第 2 步：小程序 MVP

- 新建小程序工程。
- 做登录、单位选择、扫码上传、记录列表。
- 本地解析发票二维码，无法解析时允许手工录入。

### 第 3 步：桌面端同步

- 新增 `cloudInvoiceSyncService`。
- 新增 IPC 和 preload API。
- 新增“手机扫码待导入”页面。
- 拉取待导入列表，导入本地 `invoice` 表，回写结果。

### 第 4 步：联调和验收

- 一人多单位切换。
- 多人同单位上传。
- 桌面端离线后恢复同步。
- 重复扫码、重复导入、两个桌面端同时处理。
- 发票图片上传和下载。
- 权限越权测试。

## 第一版验收标准

- 小程序可以扫码并上传一张发票。
- 云端按单位保存，其他单位不可见。
- 桌面端能看到待导入发票。
- 桌面端导入后，本地发票列表出现记录。
- 同一张发票重复上传或重复导入有明确提示。
- 小程序能看到该发票已导入或重复。
- 断网、重试、重复点击不会产生重复数据。
