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

当前发布固定只构建以上两个完整客户端实例，没有其他构建目标。

安装包输出目录统一为：`E:\工资报账\app\release`（`app/release/`）。2026-10-19用户确认，正式包和测试包都使用这里，不再创建并列的`release-*`目录，也不再使用`--config.directories.output`覆盖为其他位置。这里只保留当前交付版本安装包及对应验证资料；核对新包及资料完整、SHA256一致后，旧测试包和打包中间目录直接删除、不归档。删除仅限release内旧产物，不涉及生产数据或源代码；如果工具审批拦截，须报告删除未完成，不得绕过。

安装包**未签名**（本项目没有代码签名证书），安装时 SmartScreen 会提示，点「更多信息 → 仍要运行」。详见 [安全修复部署说明](安全修复部署说明.md) 的「Windows 代码签名」一节。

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

更早版本（2.6.55–2.6.57）的发布记录见 [archive/发布记录-2.6.55至2.6.57.md](archive/发布记录-2.6.55至2.6.57.md)。

## 2.6.64（2026-12-01）

汇总完成 B45 全仓代码审查的 53 项整改收口（45 项直接缺陷修复、7 项经用户逐项拍板的业务口径修正、1 项已下线模块残留废文件与安装包资源瘦身；6 项前轮内网暂缓项维持暂缓不变）。涉及月度工资报账与回传文件、校聘工资与历史档案、双机统一同步与应急恢复、商业授权门禁、报账发票识别/去重/手机扫码队列、财政一体化门户推送与跨年账务检查，并从桌面安装包移除无用的经费年报旧规则文件与微信小程序源码目录。未修改 SQLite 表结构、迁移或 `syncTableRegistry.ts`，未增删 IPC 通道。主实例与实例 2 使用同一提交构建，两台办公电脑须同步升级至 `2.6.64` 后再执行「同步数据」，升级后建议重启程序并刷新已打开的一体化页面。

验证：`npm.cmd run build`（含 `vue-tsc --noEmit`）0 错误；`npm.cmd run check:scripts` 30/30 通过；`npm.cmd run test` 全量通过（Host 236/236 文件共 1,859 项 + Electron 2/2 文件共 72 项，合计 238 文件 / 1,931 项）；`test:local-master-cycle`（100 项）、`test:electron-security`、`test:unified-sync-capture`、`test:monthly-payroll-reconciliation`、`test:monthly-payroll-voucher`、`travel-web` 自检与 `test-sync-server.cjs` 全部通过。双实例 NSIS 安装包构建与 SHA256 校验记录于 `app/release/2.6.64-发布校验.json`；安装包未代码签名，本次未自动覆盖安装、未操作生产数据。回滚：代码通过反向提交回退；数据与配置无结构变更；安装后若需发布回滚，须回退代码后升更高版本号并双端一致安装，严禁装回旧版本。
