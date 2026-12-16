# payroll-archive-img Worker

为工资档案私有 R2 存储桶（`payroll-archive-media`）提供短时签名读图服务，绑定域名 `https://archive-img.yunbg.vip`。

## 路由与签名协议

- 健康检查：`GET https://archive-img.yunbg.vip/health`
- 读取单人打码图：`GET https://archive-img.yunbg.vip/archive-img?k=<objectKey>&exp=<unixSec>&sig=<hex>`
  - `k`：R2 对象键，必须以 `archive/` 开头（建议格式：`archive/{schoolUid}/{archiveYear}/{imageSha256}.jpg`），禁止 `..` 与 `//`。
  - `exp`：秒级 Unix 过期时间戳，有效期上限 3600 秒（推荐中台签发 60 秒）。
  - `sig`：`HMAC-SHA256(R2_SIGNING_SECRET, "${k}:${exp}")` 的 64 位小写十六进制字符串。

## 常用运维命令

```powershell
# 部署 Worker
wrangler deploy

# 更新签名密钥（同步更新 VPS 服务中台 R2_SIGNING_SECRET）
wrangler secret put R2_SIGNING_SECRET
```
