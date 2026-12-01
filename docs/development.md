# 开发与验证

本文记录本仓库日常开发、检查和回归方式。

## 环境

推荐在 PowerShell 中操作：

```powershell
cd E:\工资报账\app
npm.cmd install
```

Node 依赖在 `app/package.json`。构建 .NET helper 需要本机可用 `dotnet`。

## 启动开发版

```powershell
cd E:\工资报账\app
npm.cmd run dev
```

开发版也使用固定业务目录：

- `D:\laojiu\gzbz\gzbzdata`
- `D:\laojiu\gzbz\数据导入`

不要假设开发版会写到仓库里的临时数据目录。

## 常用检查

```powershell
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build
```

脚本含义：

- `typecheck`：`vue-tsc --noEmit`
- `test`：运行 `scripts/run-unit-tests.mjs`，按 `host` 与 `electron` 两组覆盖 `tests/unit/**/*.test.ts`
- `build`：清理构建目录、类型检查、Vite 构建、修补报账 worker import（如需重新发布本地 .NET 辅助工具，单独运行 `npm.cmd run build:helper`）
- `check:scripts`：检查注入脚本生成/复用状态
- `test:monthly-payroll-reconciliation`：月度工资对账脚本
- `test:monthly-payroll-voucher`：月度工资凭证表脚本

## 改动类型和建议验证

| 改动类型 | 建议验证 |
| --- | --- |
| 普通 TypeScript/Vue 改动 | `npm.cmd run typecheck` |
| 共享业务逻辑 | `npm.cmd run test` + `npm.cmd run typecheck` |
| 构建、主进程、preload、worker | `npm.cmd run build` |
| 导入分类 | `worksheetInference`、路径、安装器相关单测 + 手工样例 |
| 月度工资 | 月度工资相关单测/脚本 + `typecheck` + `build` |
| 打包或生产可见行为 | 对应 `dist*` 脚本并检查 `release/` 产物 |
| 一体化注入脚本 | `npm.cmd run check:scripts`，必要时用离线仿真页或录屏日志验证 |
| 报账发票识别 | 发票相关单测，必要时用脱敏 PDF/图片/Excel 样例 |

## 现有单元测试重点

- `tests/unit/payrollInstancePaths.test.ts`：固定路径和实例识别。
- `tests/unit/installerPaths.test.ts`：安装器路径、图标和数据目录保留。
- `tests/unit/worksheetInference.test.ts`：一体化工资明细按内容分类、退休拆分。
- `tests/unit/invoiceWorkbookImport.test.ts`：发票登记工作簿识别。
- `tests/unit/reimbursementCrudPolicy.test.ts`：报账 CRUD 边界。
- `tests/unit/monthly-payroll-reconciliation.test.ts`：月度工资对账核心。
- `tests/unit/monthly-payroll-voucher-sheet.test.ts`：月度工资凭证表。

## 脱敏样例

仓库内样例规则见 `../tests/fixtures/README.md`。

原则：

- 不提交真实 Excel、数据库、导出文件或日志。
- 人名、证件号、银行卡、金额都用虚构值。
- 月度工资逻辑只允许当前月，样例期间不等于当前年月时需要测试专用时间注入或临时替换样例期间。

## 一体化离线仿真

额度匹配离线仿真页：

```powershell
cd E:\工资报账\app
node dev-fixtures/quota-match-mock/serve.mjs
```

浏览器打开：

```text
http://localhost:4519/dev-fixtures/quota-match-mock/salSalaryAuditSCZF.html
```

改一体化注入脚本后，如需重新生成开发 userscript：

```powershell
node scripts/generate-dev-userscripts.mjs
```

## 文档维护

文档要写当前代码真实存在的入口、规则和验证方式。不要把计划、猜测或已删除的流程写成现状。

`docs/data/worksheets-retained.json` 是运行时元数据，不是普通说明文档。删除或移动它前，必须同步修改 `app/src/main/db/metadata.ts`、打包配置和相关测试。

改动业务规则时，同步检查：

- `AGENTS.md`
- `docs/business-rules.md`
- `docs/import-classification.md`
- 相关单元测试或脱敏样例
