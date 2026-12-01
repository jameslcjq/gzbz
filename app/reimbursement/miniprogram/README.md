# 发票扫码小程序

## 打开项目

使用微信开发者工具打开当前仓库下的小程序目录：

```text
E:\工资报账\app\reimbursement\miniprogram
```

首次打开后，把 `project.config.json` 里的 `appid` 从 `touristappid` 改成旧小程序 AppID。

## 本地联调

先启动同步后端：

```powershell
node ../server/sync-server.cjs
```

默认本地服务地址：

```text
http://127.0.0.1:8787
```

正式授权服务器地址示例：

```text
https://jyj.yunbg.vip
```

在微信开发者工具中调试本地 HTTP 接口时，需要在详情/本地设置里勾选“不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书”。正式发布时必须换成 HTTPS 域名，并在微信公众平台配置 request 合法域名。

本地默认测试账号来自后端 `server/.env.local`：

```text
13800000000 / 123456
```

手机号就是登录用户名，初始密码默认 `123456`。登录成功后，后端会返回这个账号绑定的单位；一个账号绑定多个单位时，可在“我的/切换单位”里选择。用户可在“我的”页自行修改默认密码。

## 当前页面

- `pages/capture/index`：扫码、解析、上传发票。
- `pages/records/index`：查看扫码记录和处理状态。
- `pages/records/detail`：查看发票详情，给扫码记录补拍附件。
- `pages/profile/index`：配置服务地址、登录、查看当前单位。
- `pages/unit/index`：切换单位。

## 当前限制

- 登录接口本地环境会使用开发 OpenID，正式环境需要配置 `WECHAT_APP_ID` 和 `WECHAT_APP_SECRET`。
- 正式发布时除了 request 合法域名，还需要把同一个 HTTPS 域名加入 uploadFile 合法域名。
- 老版增值税发票二维码中的金额按“不含税金额”提交，数电票 URL 中的 `jshj` 按“价税合计”提交。
