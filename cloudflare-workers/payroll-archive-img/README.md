# payroll-archive-img Worker

为工资档案私有 R2 存储桶（`payroll-archive-media`）提供短时签名读图与 VPS 服务端中转写入/删除服务，绑定域名 `https://archive-img.yunbg.vip`。

## 1. 教师端短时签名读图（使用 `R2_SIGNING_SECRET`）

- 健康检查：`GET https://archive-img.yunbg.vip/health`
- 读取单人打码图：`GET https://archive-img.yunbg.vip/archive-img?k=<objectKey>&exp=<unixSec>&sig=<hex>`
  - `k`：R2 对象键，必须以 `archive/` 开头（建议格式：`archive/{schoolUid}/{archiveYear}/{imageSha256}.jpg`），禁止 `..` 与 `//`。
  - `exp`：秒级 Unix 过期时间戳，有效期上限 3600 秒（推荐中台签发 60 秒）。
  - `sig`：`HMAC-SHA256(R2_SIGNING_SECRET, "${k}:${exp}")` 的 64 位小写十六进制字符串。

## 2. VPS 服务中转写入/查重/删除（使用 `R2_UPLOAD_SECRET`，免 R2 S3 令牌）

所有 `/internal/object` 接口均需请求头：`Authorization: Bearer <R2_UPLOAD_SECRET>`。

- **写入图片**：`PUT https://archive-img.yunbg.vip/internal/object?k=<objectKey>`
  - 请求头：`Content-Type: image/jpeg`（支持 `image/jpeg` / `image/png` / `image/webp`）、可选 `X-Content-SHA256: <64位小写hex>`（强烈建议携带，Worker 会强制核验）。
  - 大小上限：`512 KiB`。
  - 成功响应：`200 {"ok":true,"key":"...","size":12345,"sha256":"...","etag":"..."}`。
- **检查存在**：`HEAD https://archive-img.yunbg.vip/internal/object?k=<objectKey>`
  - 存在返回 `200`（带 `ETag`、`X-Object-Size`、`X-Object-SHA256`），不存在返回 `404`。
- **删除对象**：`DELETE https://archive-img.yunbg.vip/internal/object?k=<objectKey>`
  - 成功响应：`200 {"ok":true,"key":"...","deleted":true}`。

## 3. VPS 服务端所需环境变量（仅 3 项）

```env
CF_ARCHIVE_IMAGE_BASE_URL=https://archive-img.yunbg.vip
R2_SIGNING_SECRET=<与 Worker 同值的 64 位随机串>
R2_UPLOAD_SECRET=<与 Worker 同值的 64 位随机串>
```

## 常用运维命令

```powershell
# 部署 Worker
wrangler deploy

# 更新密钥（同步更新 VPS 服务中台环境变量）
wrangler secret put R2_SIGNING_SECRET
wrangler secret put R2_UPLOAD_SECRET
```
