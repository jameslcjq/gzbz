# 发布与安装包

本文记录当前 Windows 安装包构建方式和发布检查点。

## 版本来源

应用版本在 `app/package.json` 的 `version` 字段。

产品名和安装包名也在 `app/package.json` 及 `app/installer/*.yml` 中配置。改版本或产品名时，要保持主实例和实例2配置一致。

## 安装包脚本

在 `E:\工资报账\app` 下运行：

```powershell
npm.cmd run dist
npm.cmd run dist:copy2
```

脚本对应关系：

| 脚本 | 产物形态 | 配置 |
| --- | --- | --- |
| `dist` | 主实例完整版 | `package.json` 内置 build 配置 |
| `dist:copy2` | 实例2完整版 | `installer/electron-builder.copy2.yml` |

当前发布固定只构建以上两个完整客户端实例。内网执行端（`dist:runner` 系列）已于 2026-08-08 连同打包配置一并删除，不再存在该构建目标。

安装包输出目录：`app/release/`。

安装包**未签名**（本项目没有代码签名证书），安装时 SmartScreen 会提示，点「更多信息 → 仍要运行」。详见《安全修复部署说明》的「Windows 代码签名」一节。

## 固定安装路径

主实例：

- 程序：`D:\laojiu\gzbz\gongzibaozhang`
- 数据：`D:\laojiu\gzbz\gzbzdata`
- 导入：`D:\laojiu\gzbz\数据导入`

实例2：

- 程序：`D:\laojiu\gzbz2\gongzibaozhang2`（2.5.15 及以前误装在 `D:\laojiu\gzbz2` 本身，安装器会重定向）
- 数据：`D:\laojiu\gzbz2\gzbzdata`
- 导入：`D:\laojiu\gzbz2\数据导入2`

安装器脚本：

- `app/installer/installer.nsh`
- `app/installer/installer.copy2.nsh`

升级和卸载清理不能删除业务数据目录和数据导入目录。

## 打包资源

`electron-builder` 会打入：

- `dist/**`
- `dist-electron/**`
- `package.json`
- `../docs/data/worksheets-retained.json`
- `installer/resources/lookup-seeds.json`
- `installer/resources/license_public_key.pem`
- `installer/assets/app-icon.ico`
- `public/templates/**`
- `src/main/reimbursement/db/migrations/*.sql`
- `reimbursement/resources/**`
- `reimbursement/server/**`
- `reimbursement/miniprogram/**`

`better-sqlite3` 会通过 `asarUnpack` 解包。

采集助手 `laojiu-automation-helper.exe` 自 2026-09-22 起不随安装包分发，需要时手动拷到程序安装目录的 `native\` 下（见 `automationHelper.ts`）。

注意：`../docs/data/worksheets-retained.json` 是打包资源。它缺失时，安装包构建或运行时工作表初始化会失败。

## 发布前检查

至少执行：

```powershell
cd E:\工资报账\app
npm.cmd run typecheck
npm.cmd run build
```

如果构建安装包，继续执行 `dist` 和 `dist:copy2`，并检查：

- `app/release/` 下是否生成预期安装包。
- 安装包文件名是否包含当前版本。
- 主实例和实例2的安装路径、导入路径是否符合固定路径。
- 桌面快捷方式是否指向正确数据导入和工资数据目录。
- 安装后是否保留已有 `gzbzdata` 和数据导入目录。
- 需要生产验证时，用实际安装包启动，而不是只看开发版。

## 改路径或安装器时的测试

路径和安装器相关改动至少跑：

```powershell
cd E:\工资报账\app
npm.cmd run test -- tests/unit/payrollInstancePaths.test.ts
npm.cmd run test -- tests/unit/installerPaths.test.ts
```

如果改了图标、资源、打包配置或 `electron-builder` 配置，也跑：

```powershell
npm.cmd run build
```

并实际检查 `release/`。

## 发布备注建议

发布说明至少写清：

- 版本号。
- 本次变更范围。
- 是否涉及工资导入、月度工资、报账、备份、一体化自动化或授权。
- 已运行的验证命令。
- 安装包文件名和路径。
- 是否需要用户重新打开一体化页面或重启程序。
