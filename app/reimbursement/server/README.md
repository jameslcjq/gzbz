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
```

Desktop sync requests use:

```text
Authorization: Bearer dev-desktop-token
```

Mini program requests use the token returned by `/api/fpgl/mp/session`.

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
