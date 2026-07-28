# Invoice Sync Server

This is a small local MVP backend for the mini program and desktop sync flow.
It is designed to be moved behind the formal HTTPS domain later.

The local MVP uses Node 24 built-in SQLite, so it does not require rebuilding
the Electron `better-sqlite3` dependency just to run server-side tests.

## Run

```powershell
node server/sync-server.cjs
```

Default URL:

```text
http://127.0.0.1:8787
```

Useful environment variables:

```text
PORT=8787
INVOICE_SYNC_DB=server/data/invoice-sync.db
SESSION_SECRET=change-me
DESKTOP_SYNC_TOKEN=dev-desktop-token
DESKTOP_TENANT_ID=unt_demo
FPGL_ADMIN_TOKEN=
WECHAT_APP_ID=
WECHAT_APP_SECRET=
FPGL_MOBILE_DEMO_USERNAME=13800000000
FPGL_MOBILE_DEMO_PASSWORD=123456
FPGL_MOBILE_DEMO_DISPLAY_NAME=测试账号
FPGL_INVOICE_VERIFY_PROVIDER=shulianyun
FPGL_SHULIANYUN_APPCODE=
FPGL_INVOICE_VERIFY_ON_CAPTURE=1
```

The local server also loads `server/.env.local` automatically. Keep real
AppCode values there or in the process environment, not in the mini program.

The mobile login account uses a phone number as `username` and is bound to units through `mobile_account_units`.
`FPGL_MOBILE_DEMO_USERNAME` and `FPGL_MOBILE_DEMO_PASSWORD` seed one local
test account and bind it to the default unit. The default password is only
used when creating the account for the first time; user password changes are
not overwritten on server restart.

When `WECHAT_APP_ID` and `WECHAT_APP_SECRET` are not set, `/api/mp/session`
uses a deterministic development OpenID derived from the login code. That is
only for local testing.

## API

```text
GET  /health
POST /api/fpgl/mp/session
POST /api/fpgl/mp/password
POST /api/fpgl/mp/invoice-captures
GET  /api/fpgl/mp/invoice-captures
GET  /api/fpgl/mp/invoice-captures/:id
POST /api/fpgl/mp/invoice-captures/:id/attachments
GET  /api/fpgl/desktop/invoice-captures/pull
GET  /api/fpgl/desktop/invoice-captures/:id/attachments/:attachmentId
POST /api/fpgl/desktop/invoice-captures/:id/ack
GET  /api/fpgl/admin/tenants
GET  /api/fpgl/admin/invoice-captures
GET  /api/fpgl/admin/invoice-captures/:id
GET  /api/fpgl/admin/invoice-captures/:id/attachments/:attachmentId
```

Desktop sync requests use:

```text
Authorization: Bearer dev-desktop-token
```

Mini program requests use the token returned by `/api/fpgl/mp/session`.

## Admin API（跨单位只读）

`/api/fpgl/admin/*` 供教育局统一管理入口 `https://jyj.yunbg.vip/admin-portal/` 的
「扫码发票」页调用，可跨全部租户（学校）查询扫码记录，只读、不改状态。

```text
Authorization: Bearer <FPGL_ADMIN_TOKEN>
```

`FPGL_ADMIN_TOKEN` 未配置时，这组接口一律返回 404，等于关闭；不存在默认口令。

`GET /api/fpgl/admin/invoice-captures` 支持的查询参数：

```text
tenant_id    单个租户 ID，留空为全部学校
status       pending,pulled,imported,duplicate,rejected,error（可逗号分隔）
keyword      发票号码/代码、销方、购方、报销人、记账科目、备注 模糊匹配
date_field   created（默认，扫码时间，按 Asia/Shanghai 计日）| issue（开票日期）
from / to    YYYY-MM-DD
limit        默认 50，上限 500
offset       分页偏移
```

返回 `total`、`total_amount`（合计价税合计）、`status_counts`（当前筛选下的状态分布）
和 `items`（含 `tenant_name` / `created_by_name` / `attachments`）。

## Invoice Verification Provider

The first provider is Shulianyun on Alibaba Cloud Marketplace:

```text
GET https://slyreceipt.market.alicloudapi.com/invoice/check
Authorization: APPCODE <FPGL_SHULIANYUN_APPCODE>
```

The server sends these query parameters when available:

```text
invoiceCode
invoiceNo
invoiceDate
invoiceAmt
verCode
```

`invoiceAmt` uses the tax-included amount for full electronic invoices, and
uses the tax-excluded amount for legacy VAT invoices.

## Smoke Test

```powershell
node server/test-sync-server.cjs
```
