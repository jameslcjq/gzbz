# 架构说明

本文按当前代码整理，用于快速判断模块边界、数据入口和改动落点。

## 总体结构

```text
E:\工资报账
  app/
    src/main/                 Electron 主进程、数据库、IPC、业务服务
    src/preload/              contextBridge API
    src/renderer/src/         Vue 渲染端
    src/shared/               主进程和渲染端共享类型、路径、规则
    installer/                NSIS 和 electron-builder 配置
    tests/unit/               Vitest 单元测试
  docs/                       维护文档
  tests/fixtures/             脱敏回归样例
```

## 运行时入口

- `app/src/main/main.ts`：创建窗口、初始化路径、注册工资 IPC、授权 IPC、报账模块、导入监控和自动备份。
- `app/src/preload/preload.ts`：暴露 `window.salaryApi` 和 `window.api`。
- `app/src/renderer/src/App.vue`：顶层页面、模块切换、授权态、工资和报账模块承载。
- `app/src/renderer/src/appModules.ts`：模块列表。

## 实例路径

实例识别在 `app/src/shared/payrollInstance.ts`。打包正式版路径是固定业务路径，不从环境变量覆盖。未打包 Windows 开发主进程必须配置独立 LOCALAPPDATA 副本；路径、会话、写入与外部业务限制见 [开发隔离](development-data-isolation.md)：

| 实例 | 程序目录 | 数据目录 | 导入目录 |
| --- | --- | --- | --- |
| 主实例 | `D:\laojiu\gzbz\gongzibaozhang` | `D:\laojiu\gzbz\gzbzdata` | `D:\laojiu\gzbz\数据导入` |
| 实例2 | `D:\laojiu\gzbz2\gongzibaozhang2` | `D:\laojiu\gzbz2\gzbzdata` | `D:\laojiu\gzbz2\数据导入2` |

主进程路径导出在 `app/src/main/config/paths.ts`，包括：

- `dataRoot`
- `desktopInstallRoot`
- `businessImportRoot`
- `importFolder`
- `importSucceededFolder`
- `importFailedFolder`
- `outputRoot`
- `tempRoot`

文件读取类 IPC 使用 `assertInsideBusinessRoots` 限制在业务根目录内。

## 数据库

统一工资数据库：

- 文件：`salary-system.sqlite`
- 位置：当前实例 `dataRoot`
- 入口：`app/src/main/db/connection.ts`

启动时会：

1. 打开 SQLite 并启用 WAL。
2. 执行 `readRetainedSchemaSql()`。
3. 同步 `docs/data/worksheets-retained.json` 中的工作表字段。
4. 初始化系统表、基础对照种子、人员状态、索引等。

注意：`docs/data/worksheets-retained.json` 是运行时元数据。缺少它会导致 `readWorksheetMetadata()` 抛出 `未找到 worksheets-retained.json`，应用初始化和打包资源收集都会受影响。

报账模块使用同一个数据根，并有自己的迁移：

- 入口：`app/src/main/reimbursement/register.ts`
- 迁移目录：`app/src/main/reimbursement/db/migrations/`
- 种子：`app/src/main/reimbursement/db/seed.ts`

## IPC 分层

工资业务 IPC：

- 注册：`app/src/main/ipc/appApi.ts`
- 渲染端 API：`window.salaryApi`
- 覆盖工作表、导入监控、月度工资、一体化、备份等（统计分析与人事管理模块已于 2026-11-27 剥离下线）。

报账业务 IPC：

- 注册：`app/src/main/reimbursement/register.ts`
- 前缀：`reimbursement:`
- 渲染端 API：`window.api`
- 注册时包装 `ipcMain.handle`，统一做安全策略和审计日志。

IPC 安全入口：

- `app/src/main/ipc/ipcSecurity.ts`
- `app/src/main/ipc/ipcGuard.ts`
- `app/src/main/core/security/`

## 核心业务流

### 导入监控

入口：`app/src/main/services/excelImportWatcher.ts`

流程：

1. 监控当前实例固定导入目录。
2. 忽略 `已导入` 和 `导入失败`。
3. 对报账发票登记工作簿让位给报账模块。
4. 对月度工资专项源文件让位给月度工资模块。
5. 对识别为 `在职工资`、`退休工资`、`其他工资` 的一体化明细，经期间护栏（`integratedAutoImportGuard.ts`）和在职/退休换表拦截后直接入库，不弹字段差异确认；写入规则是「空表全量、非空只增不改」（`integratedSalaryImportMode.ts`），已有行一律不动。要整体替换须先清空表再导入。
6. 其他工作簿按 `inferWorksheet` 推断后入库；成功移动到 `已导入`，失败移动到 `导入失败`。

三张表没有绕过上述写入规则的投递入口（旧的工资表回传包已随摆渡交换包子系统删除）。需要整体重建时，先清空再导入，或走「初始化工资数据」（只在三张表全空时允许运行）。

### 工资工作表入库

入口：

- `app/src/main/services/worksheetInference.ts`
- `app/src/main/services/excelImport.ts`

`worksheetInference` 负责判断目标工作表和拆分规则。`excelImport` 负责实际写入、导入批次和日志。

一体化工资三表的首次建立/重新建立入口为 `integratedSalaryInitialization.ts`：入口必须先确认三张表全部为空，再校验全部导出文件并写入。任一表非空或行数查询失败都会停止；确需整体重建时，经办人必须先逐张执行带操作记录和回收站保护的“清空本表”，再运行初始化。未月结工资报账仍会阻止操作。

### 月度工资报账

入口：

- 渲染端：`app/src/renderer/src/components/MonthlyPayrollPage.vue`
- 主服务：`app/src/main/services/monthly-payroll/monthlyPayroll.ts`
- 历史记录：`monthlyPayrollRuns.ts`
- 源文件版本：`monthlyPayrollSources.ts`
- 期间校验：`monthlyPayrollPeriodChecks.ts`

长期数据源模式：

- `salary-workbook`：工资表 Excel 兼容模式，默认模式。
- `integrated`：从一体化初始化的本地 `在职工资`、`退休工资`、`其他工资` 为本地生成源；上游权威来源仍是一体化系统。

### 校聘工资与报表组合

入口：

- 输出读取、删除和组合 Excel 导出：`app/src/main/services/temporary-payroll/temporaryPayrollOutputService.ts`，经受限 IPC 调用。
- 独立月结：`app/src/main/services/temporary-payroll/temporaryIndependentMonthCloseService.ts`。
- 报表组合：`app/src/shared/payrollReportComposition.ts`，只组合报表副本，保持在职 1、校聘 2、保险 3 的顺序及各自独立的推送记录。
- 保险支付汇总：`app/src/main/services/monthly-payroll/insurancePaymentGrouping.ts`，只汇总支付行；逐险种核对和财务分录仍保持明细。

打印：校聘工资打印网格通过只读接口 `temporary-payroll:report-html` 的可选 `printSheet` 字段传递，由 `MonthlyPayrollPage.vue` 调用公共工资 HTML 预览/打印/PDF 接口（`extraSheetsOnly`）和 salary 打印配置；`monthly-payroll/salaryPrintHtml.ts` 复用工资表排版和金额居中样式，不改变其他报表分支。历史所属月份与版本固定，不从在职当前表取数；独立校聘窗口不是工资报账页的打印入口。

月份推进：独立月结封存本所属期的校聘历史，并在历史字段配置的 `schoolHireCloses` 中记录 `nextPeriod`；**不创建下月台账，也不调用工资/保险合并**。工资默认月份读取该 `nextPeriod`，空月份返回无行、版本 0，实际工资仍须导入或录入。历史和留痕沿现有同步链路传递，无单独的表或列。报账入口按已月结输出计算下一个校聘报账月，与正式工资的选择月份分开。

### 报账业务

入口：

- 主进程：`app/src/main/reimbursement/`
- 渲染端：`app/src/renderer/src/reimbursement/`
- 工作区组件：`app/src/renderer/src/components/ReimbursementWorkspace.vue`

主要能力包括发票登记、发票识别、报账批次、打印、银行账号、科目、移动端扫码暂存、一体化直接支付同步。（报账交换包已停用，两台机器改走「同步数据」。）

### 一体化门户

入口：

- 渲染端页面：`app/src/renderer/src/components/IntegratedPortalPage.vue`
- 注入脚本：`app/src/renderer/src/integration/`
- 主进程辅助：`app/src/main/automation/`

门户使用 Electron `webview`。录制、推送、凭证、工资计划、额度匹配等自动化逻辑主要在注入脚本里。

## 备份

工资全量备份入口：`app/src/main/services/backup.ts`

- 扩展名：`.ljgzbackup`
- 格式：ZIP 容器
- 压缩：`STORE`，即无压缩打包
- 包含：业务数据库、发票图片/附件、数据导入、工资数据、数据输出（后两个是与 `gzbzdata` 平级的顶层目录，两个实例分别是 `工资数据`/`数据输出` 和 `工资数据2`/`数据输出2`）
- 排除：授权、备份库、网页登录缓存、临时文件、调试日志
- 旧交换包：新备份不再打包；`exchange` 根只为恢复旧版备份包而保留

报账模块的 `app/src/main/reimbursement/services/globalBackupService.ts` 已不再生成备份，只负责恢复旧格式 `.zip` 全部备份（从 `backup.ts` 的恢复入口转入），恢复时写回工资数据、数据输出两个顶层目录。维护当前设置页优先看 `backup.ts` 和 `SettingsDialog.vue`。

## 构建变体

构建期配置在 `app/vite.config.mts` 和 `app/package.json`。

- 完整主实例：`npm.cmd run dist`
- 完整实例2：`npm.cmd run dist:copy2`

只有这两个构建目标，两台机器安装同一个客户端，靠「同步数据」交换数据。没有构建变体（flavor）机制；内网执行端和摆渡交换包已删除，背景见 `AGENTS.md`「Clean-Build Splittability」。

## 核心公共组件清单

修改以下文件或目录，按 `AGENTS.md` 视为**高风险改动，必须等待人工确认**。判断依据：被多处依赖、决定数据结构或两台机器的一致性、或守护着"不能被重构掉"的业务不变量。

### 数据结构与同步

| 组件 | 为什么是高风险 |
| --- | --- |
| `app/src/shared/syncTableRegistry.ts` | 所有表的同步分类；未分类的表会让启动严格校验拦停程序 |
| `syncEngine.ts` | 两台机器同步的核心；按版本号精确匹配拒绝不一致的包 |
| `app/src/main/services/sync/historyMonthSync.ts` | 历史工资整月原件、因果版本、冲突选择及双端收敛；禁止退回逐行混合 |
| `app/src/main/db/connection.ts` | 工资库初始化、建表、索引 |
| `docs/data/worksheets-retained.json` | 运行时元数据，缺失或改错会导致初始化失败 |
| `app/src/main/reimbursement/db/migrations/` | 报账模块迁移，上线后基本不可回滚 |

### 路径与安全

| 组件 | 为什么是高风险 |
| --- | --- |
| `app/src/shared/payrollInstance.ts` | 两个实例的所有根路径只在这里定义一次 |
| `app/src/main/config/paths.ts` | 输出目录规则（扁平、不覆盖）和历史目录回落 |
| `app/src/main/ipc/ipcSecurity.ts`、`ipcGuard.ts`、`app/src/main/core/security/` | 授权检查与 IPC 安全策略 |
| `app/src/main/services/businessOperationGate.ts` | 初始化、同步及撤销月结的独占操作与嵌套调用身份；不得绕过或等待自身 |
| `app/src/main/services/sync/syncBusinessGuard.ts` | 首次同步未完成时仅开放恢复与必要管理，后台导入亦受约束 |

### 工资数据保护（业务不变量）

| 组件 | 守护的规则 |
| --- | --- |
| `app/src/shared/integratedSalaryImportMode.ts` | 三张工资表"空表全量、非空只增不改" |
| `app/src/shared/historySalary.ts` | 已封存期间只读；`local` 期间不得被一体化同步覆盖 |
| `app/src/main/services/localSalarySnapshot.ts` | 月结结转 |
| `app/src/main/services/temporary-payroll/temporaryPayrollMonthClose.ts` | 旧统一月结快照及恢复留痕兼容，不自动接管独立校聘月结 |
| `app/src/main/services/temporary-payroll/temporaryIndependentMonthCloseService.ts` | 校聘独立月结；封存源工资所属期并记录下一所属期（不创建下月台账），历史归集报账期；与正式工资事务分开，留痕冲突时停止 |
| `app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts` | 月结推进、月结顺序 |
| `app/src/main/services/localSalaryCycle.ts` | 三张表当前所在期间的唯一判断入口 |
| `app/src/shared/localReconcileState.ts` | 月结重跑时的内容指纹比对 |
| `app/src/main/services/monthly-payroll/integratedAutoImportGuard.ts`、`monthly-payroll/payrollPeriod.ts` | 自动导入的期间护栏 |
| `app/src/main/services/integratedSalaryInitialization.ts` | 初始化只在三张表全空时允许 |

### 导入识别

| 组件 | 守护的规则 |
| --- | --- |
| `app/src/main/services/worksheetInference.ts` | 按内容识别、不按文件名；别名只是候选 |
| `app/src/main/services/excelImportWatcher.ts` | 固定导入目录、文件分流、已导入/导入失败 |
| `app/src/main/services/excelImport.ts` | 实际写入、导入批次和日志 |

### 备份

| 组件 | 为什么是高风险 |
| --- | --- |
| `app/src/main/services/backup.ts`、`app/src/main/reimbursement/services/globalBackupService.ts` | 数据修复和回滚的最后保障；备份范围必须覆盖全部业务根目录 |

清单需随代码变化维护。新增一个守护业务不变量的模块时，应同时加入本清单。
