# Rust 重写落地说明

本次先把 Rust 版作为并行入口放在 `src-tauri`，不替换现有 Electron 入口。这样可以继续使用现有版本，同时逐步把后台能力迁到 Rust。

## 已迁移

- Tauri 桌面壳配置：`src-tauri/tauri.conf.json`
- Rust 应用入口：`src-tauri/src/main.rs`
- 数据目录解析：默认仍是 `D:\laojiu\fpdata`，监控目录仍是 `D:\laojiu\发票管理`
- SQLite 迁移：Rust 版内联复用现有 `electron/main/db/migrations/*.sql`
- 通用 CRUD：`paymentVoucher`、`invoice`、`bankAccount`、`accountSubject` 等白名单仓库
- 系统设置读写：`settings.get`、`settings.set`、`settings.getBatch`
- 报账批次核心：预览、确认、批次列表、已报销查询、批次快照、撤销
- 手机扫码队列基础：待处理列表、忽略、导入本地发票
- 前端兼容桥：`src/utils/tauriApiBridge.ts` 在 Tauri 环境下补齐 `window.api`

## 尚未迁移

- OCR/PDF/OFD/二维码识别和后台 worker
- Excel 导入导出与报账导入表实际写文件
- 打印预览和本机打印机列表
- 授权中心在线校验、离线授权导入导出、硬件指纹
- 手机同步云端拉取、附件上传和附件下载
- `safe-file://` 文件安全协议

## 检查

```bash
npm run rust:check
```

后续如果要运行 Tauri 开发模式，需要安装 Tauri CLI 后在项目根目录执行：

```bash
cargo install tauri-cli
cargo tauri dev --manifest-path src-tauri/Cargo.toml
```
