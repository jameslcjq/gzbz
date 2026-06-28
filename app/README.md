# 应用开发说明

`app/` 是老九工资报账系统的 Electron 应用工程。它包含工资系统、报账业务、一体化门户自动化、内网执行端和打包安装器配置。

## 技术栈

- Electron 30 + Vite + Vue 3 + TypeScript
- Element Plus
- SQLite via `better-sqlite3`
- Excel 处理：`xlsx`、`exceljs`
- 报账发票解析：PDF、图片、二维码、OFD 相关服务
- 一体化自动化：Electron `webview` + 注入脚本 + 本地 .NET helper

## 入口

- 主进程：`src/main/main.ts`
- 预加载：`src/preload/preload.ts`
- 渲染入口：`src/renderer/src/main.ts`
- 主页面：`src/renderer/src/App.vue`
- 模块配置：`src/renderer/src/appModules.ts`
- 固定路径和实例识别：`src/shared/payrollInstance.ts`、`src/main/config/paths.ts`
- SQLite 初始化：`src/main/db/connection.ts`
- 报账模块注册：`src/main/reimbursement/register.ts`

## 常用命令

```powershell
npm.cmd run dev
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
npm.cmd run dist
npm.cmd run dist:copy2
npm.cmd run dist:runner
npm.cmd run dist:runner:copy2
```

说明：

- `dev` 启动 Vite + Electron 开发版。
- `typecheck` 只跑 `vue-tsc --noEmit`。
- `test` 只收集 `tests/unit/**/*.test.ts`。
- `build` 会清理构建目录、构建 .NET helper、类型检查、构建渲染端/主进程/worker，并修补报账 worker import。
- `dist*` 在 `build` 之后生成 Windows NSIS 安装包。

## 业务模块

渲染端主要模块在 `src/renderer/src/appModules.ts`：

- `一体化系统`
- `工资数据`
- `工资业务`
- `报账业务`
- `预算`
- `统计分析`
- `人事管理`
- 内网执行端使用 `runner` 变体，只保留执行台相关入口。

构建期特性开关在 `vite.config.mts` 注入：

- `APP_FLAVOR=runner` 切换为内网执行端。
- `PAYROLL_MODULE_ENABLED`
- `REIMBURSEMENT_MODULE_ENABLED`
- `PAYROLL_AUTOMATION_ENABLED`
- `REIMBURSEMENT_AUTOMATION_ENABLED`
- `PAYROLL_PORTAL_HOST`

## 数据和 IPC

工资业务 IPC 集中在 `src/main/ipc/appApi.ts`，通过 `window.salaryApi` 暴露给渲染端。

报账业务 IPC 由 `src/main/reimbursement/register.ts` 加 `reimbursement:` 前缀注册，通过 `window.api` 暴露。报账 IPC 会走安全策略和审计包装。

统一数据库默认在当前实例的数据根目录：

- 实例1：`D:\laojiu\gzbz\gzbzdata\salary-system.sqlite`
- 实例2：`D:\laojiu\gzbz2\gzbzdata\salary-system.sqlite`

工作表结构来自 `../docs/data/worksheets-retained.json`，启动时由 `src/main/db/connection.ts` 同步列结构。这个 JSON 虽然位于 `docs/data`，但属于运行时元数据，不是可随意删除的说明文档。报账模块还有自己的 SQL 迁移目录：`src/main/reimbursement/db/migrations/`。

## 高风险代码入口

工资导入和月度工资相关改动，先看：

- `src/main/services/excelImportWatcher.ts`
- `src/main/services/worksheetInference.ts`
- `src/main/services/monthly-payroll/monthlyPayroll.ts`
- `src/main/services/monthly-payroll/monthlyPayrollSources.ts`
- `src/main/services/monthly-payroll/monthlyPayrollRuns.ts`
- `src/main/services/monthly-payroll/monthlyPayrollPeriodChecks.ts`
- `src/renderer/src/components/MonthlyPayrollPage.vue`

报账和发票相关改动，先看：

- `src/main/reimbursement/ipc/`
- `src/main/reimbursement/services/`
- `src/main/reimbursement/repositories/`
- `src/renderer/src/components/ReimbursementWorkspace.vue`
- `src/renderer/src/reimbursement/`

一体化自动化相关改动，先看：

- `src/renderer/src/integration/`
- `src/main/automation/`
- `src/main/adapters/portal/`
- `src/main/ipc/appApi.ts` 中 `integration:*`、`portal-recorder:*` 相关 IPC

## 开发原则

业务规则以 `AGENTS.md` 和 `docs/business-rules.md` 为准。工资导入分类必须按工作簿内容判断；`salary-workbook` 和 `integrated` 都是长期模式；默认导入目录不能改成数据根下的子目录。
