# 架构说明

2026-11-14 统一档案隔离候选：travel-web/hr-profile-* 通过现有hr-collaboration会话/学校授权接入，仅显式本机隔离环境启用。人员复用hr_people；明细按kind严格校验，版本、教师提交及上报文件不可改；旧七表切换后只读。统计复用原引擎并切统一档案投影。桌面交换v3复用原IPC，hr_profile_adoptions/hr_profile_links登记sync，结构10，工资与月结不改。验证、源文件及四层回滚见《隔离验收-统一档案教师核对与桌面采纳-20261114》。未正式发布。

2026-11-14 隔离候选版：hrMasterSync、teacherDetailHrSync、townshipHrSync及consistencyAudit的旧跨部门公开写入方法拒绝执行；原IPC签名/权限保留，预览可用，未导出的旧事务实现没有生产调用方。App.vue和一致性审计页仅核对差异。人事更改由网页确认，经现有hrWorksheetExchange原值/版本核验后采纳；工资及封存历史不因核对修改。仅隔离开发完成，生产切换未执行，详见《待确认-旧跨部门写入口隔离切换》。

本文按当前代码整理，用于快速判断模块边界、数据入口和改动落点。

## 总体结构

2026-10-20：校聘工资打印网格通过原temporary-payroll:report-html只读接口的可选printSheet字段传递，MonthlyPayrollPage调用公共工资HTML预览/打印/PDF接口（extraSheetsOnly）及salary打印配置。历史所属月份与版本固定，不从在职当前表取数；独立校聘窗口不再是工资报账页的打印入口。salaryPrintHtml复用工资表排版和金额居中样式，不改变其他报表分支。

2026-10-20：`shared/payrollReportComposition.ts`只组合报表副本，保持在职1、校聘2、保险3及独立推送记录；`monthly-payroll/insurancePaymentGrouping.ts`只汇总支付行，逐险种核对及财务分录保持明细。校聘输出读取、删除和组合Excel导出集中在`temporaryPayrollOutputService.ts`，经受限IPC调用；独立月结对纯保险下月台账按唯一证件号合入新版本，并保留未由社保申报提供的公积金。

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
- `app/src/renderer/src/appModules.ts`：模块列表（内网执行端的隐藏规则已随 runner 一并删除）。

## 实例路径

实例识别在 `app/src/shared/payrollInstance.ts`。打包正式版路径是固定业务路径，不从环境变量覆盖。未打包 Windows 开发主进程必须配置独立 LOCALAPPDATA 副本；路径、会话、写入与外部业务限制见 [开发隔离](development-data-isolation.md)：

| 实例 | 程序目录 | 数据目录 | 导入目录 |
| --- | --- | --- | --- |
| 主实例 | `D:\laojiu\gzbz\gongzibaozhang` | `D:\laojiu\gzbz\gzbzdata` | `D:\laojiu\gzbz\数据导入` |
| 实例2 | `D:\laojiu\gzbz2` | `D:\laojiu\gzbz2\gzbzdata` | `D:\laojiu\gzbz2\数据导入2` |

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
- 覆盖工作表、导入监控、月度工资、一体化、备份、统计、人事等。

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

工资表回传包这条路径已经不存在：2026-08-08 摆渡交换包子系统（`services/exchange/`、`exchangeIpc.ts`、`RunnerCockpit.vue`、`APP_FLAVOR`）整体删除，两台机器改走「同步数据」交换数据。三张表需要整体重建时，先清空再导入（或走「初始化工资数据」，它只在三张表全空时才允许运行），不再有绕过三表保护的投递入口。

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
- 旧交换包：新备份不再打包；`exchange` 根只为恢复 2026-08-08 之前的老备份包而保留

报账模块的 `app/src/main/reimbursement/services/globalBackupService.ts` 已不再生成备份，只负责恢复旧格式 `.zip` 全部备份（从 `backup.ts` 的恢复入口转入），恢复时写回工资数据、数据输出两个顶层目录。维护当前设置页优先看 `backup.ts` 和 `SettingsDialog.vue`。

## 构建变体

构建期配置在 `app/vite.config.mts` 和 `app/package.json`。

- 完整主实例：`npm.cmd run dist`
- 完整实例2：`npm.cmd run dist:copy2`

只有这两个构建目标。内网执行端（runner flavor）已于 2026-08-08 整体下线：
打包配置、`RunnerCockpit.vue`、`shared/appFlavor.ts`、`APP_FLAVOR` 开关以及
`services/exchange/` 摆渡交换包子系统全部删除。内外网现在装同一个客户端，
靠「同步数据」交换。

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
| `app/src/main/services/temporary-payroll/temporaryIndependentMonthCloseService.ts` | 校聘独立月结；源工资所属期封存并结转下月，历史归集报账期；与正式工资事务分开，已有下月或旧归档留痕冲突时停止 |
| `app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts` | 月结推进、月结顺序 |
| `app/src/main/services/localSalaryCycle.ts` | 三张表当前所在期间的唯一判断入口 |
| `app/src/shared/localReconcileState.ts` | 月结重跑时的内容指纹比对 |
| `app/src/main/services/monthly-payroll/integratedAutoImportGuard.ts`、`payrollPeriod.ts` | 自动导入的期间护栏 |
| `app/src/main/services/integratedSalaryInitialization.ts`（路径请核实） | 初始化只在三张表全空时允许 |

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


### 2026-10-23 校聘月份推进

独立月结不再创建下月台账或调用工资/保险合并。工资默认月份读取历史字段配置中的schoolHireCloses.nextPeriod，空月份返回无行、版本0。历史及留痕沿现有同步链路传递，无新增表或列。报账入口根据已月结输出计算下一校聘报账月，与正式工资选择月份分开；实际工资仍须导入或录入。本节替代前文校聘自动结转和纯保险台账合并说明。


## 岗位生效依据及标准版本（2026-11-13，独立分支未发布）

`gradeEvidenceSchema.ts`创建`hr_post_appointments`和`salary_post_standard_versions`，由connection在工作表字段就绪后初始化；两表登记sync，结构版本5。`hrSalaryGradeEvidence.ts`负责管理员登记、更正和作废，确认后不原位覆盖；岗位记录关联人事外键并禁止删除关联人员。`hrSalaryGradeAudit.ts`按当前工资期间、单位和类别读取已确认依据，存在相关表同步冲突时不作确定结论。入口复用SettingsDialog既有核对页，旧人事写入与工资月结流程不变。详情及未发布约束见[实施记录](岗位生效依据与标准版本实施记录.md)。


## 学校默认账号（2026-11-13）

人事七表由共享hrWorksheets.ts读取现有99字段定义，网页hr-worksheets.js按学校保存资料和导入预览；原岗位申报保留。桌面hrWorksheetExchange.ts在管理员核对后以稳定UID和原值比对采纳至既有同步工作表，不新增桌面表或改变同步引擎。SettingsDialog新增“人事网页交换”，尚未打包安装。完整边界与回滚见[七表实施记录](人事七表网页实施记录.md)。

网页school-accounts.js负责财政编码建号及首次改密，账号库新增must_change_password和school_default_accounts。创建学校、授权目录同步和启动补齐默认账号；默认用户名不含下划线。账号不参与桌面双机同步，发票账号暂未互通。详见[实施记录](学校默认账号实施记录.md)。

## 人事工资协作网页（2026-11-13）

网页入口`/travel/hr.html`，复用travel-web登录、学校目录及有效授权；`hr-collaboration.js`通过server.js接入`/api/hr/*`，独立`hr-collaboration.sqlite`保存岗位授权、申报和审计事件。新增协作账号不获得差旅权限，财务不得自审。统一门户通过固定目标`/sso/travel?target=hr`进入。审核通过下载文件，桌面共享规则解析并按单位/人员校验后人工确认保存，以`web:UUID`同步防重；不新增桌面表或IPC，不自动写工资，也不自动把桌面采纳状态回传网页。网页已部署，桌面改动未打包安装。详见[部署记录](人事工资协作网页部署记录.md)。


## 协作后续隔离开发（2026-11-13，未上线）

发票新增invoice_collaboration_outbox统一同步业务表，037迁移；开发同步结构版本6，桌面仍2.6.57，不能与正式同版本旧结构交换。队列记录原操作人、请求编号、前序回执和云端冲突；发票修改及报账状态在原事务中形成请求。invoiceCollaborationCapture保留原始响应并单独使用财务结果首次入库；云端report-status不等于付款，也不解除终审锁。

travel-web/hr-people.js、hr-coordination.js维护云端四张业务表hr_people、hr_person_events、hr_difference_snapshots、hr_coordination_events。经现有人事登录、学校及岗位检查进入，事件和差异快照不可原位更新/删除。任职状态独立留痕，不由工资表缺人推导；协调决定不写另一部门资料。此四表不在桌面建立，尚未生产迁移。

已发现的待接通边界：共享parseHrExchange仍拒绝身份变化，因此网页身份更正不可通过现有七表包直接采纳到桌面；不得绕过校验或改base冒充初始资料。受控身份更正交换及桌面工资关联检查已提出单独范围确认。桌面核对结果导出和发票冲突重发IPC也待确认。详细证据、当前基线失败和四层回滚见《发票协作与人事统计隔离开发记录》。


### 2026-11-14 已接通三项隔离接口

hr-salary-grade:export使用payroll.export，服务重新读取当前期核对结果并写数据输出根目录；网页差异导入复用暂存预览表，确认前核对人员指纹。mobileSync:collaboration使用reimbursement.edit，按学校读取云端版本并人工创建重发请求，旧请求supersededBy关联通过现有队列表同步，后续旧决策不自动重放。hrWorksheets v2显式携带身份更正事件链；v1规则不变；桌面核对三张工资表的目标身份冲突后仅采纳七表，更正依据存既有operation_batches.meta_json。此段替代前节三项“待确认”的状态；仍未生产启用，schema6/app2.6.57不变。
# 自动核对任务与回执补充（2026-11-14，隔离开发）

`App.vue` 在已登录、授权有效且具备导出权限时每30秒调用 `hr-salary-grade:collaboration`；服务 `hrGradeAuditQueue.ts` 复用现有岗位核对预览，仅对业务摘要变化的人员/期间持久生成任务。读取来源不依赖首次配对后的同步触发器。`hrGradeAuditQueueSchema.ts` 创建同步业务表 `hr_grade_audit_outbox` 和仅本机游标 `hr_grade_audit_cursor`；开发同步schema为7、协议仍为3，应用版本未变，不能用于正式两机交换。

`hrGradeAuditExchange.ts` 定义任务及严格回执解析；页面 `HrSalaryGradeAuditPage.vue` 提供导出、回执导入与状态。网页 `hr-coordination.js` 验证v2请求原文摘要、请求编号和单位权限，复用既有快照保存不可变接收结果；`public/hr-coordination.js` 提供当前操作员回执下载。接收不代表差异协调完成。完整边界与验证见[实施记录](自动核对与接收回执隔离实施记录.md)。

历史追溯补充：`hrSalaryGradeAudit.ts` 只读 `history_salary_periods/history_salary_records`，按既有单位键、记录单位编码及人员身份筛选，历史摘要进入原核对行 `historySource`。网页入口统一校验后保存在既有快照JSON；`hr-people.js` 按本校稳定人员及生效事件查询，页面显示实际月份/封存/来源时间和待财务核对。无新增表、IPC或schema升级，不读取历史金额和卡号。详见[最终核对](历史期间追溯实施与开发方案最终核对.md)。

## 2026-11-14 统一认证第一阶段（隔离，未发布）

账号权威仍为travel-web的users/sessions，不新建认证库。门户统一调用登录接口，管理员兼容签名须匹配中央有效用户；授权管理按需使用独立服务凭据。管理员与学校账号共用已有改密校验与会话撤销，已有密码不再受启动环境配置覆盖。公网原生管理端口仍需在正式切换前处理；不能认为隔离改造已经覆盖公网所有路径。详见[实施与上线记录](统一认证隔离实施与塘沟人事上线-20261114.md)。塘沟人事240条已按原有正式七表协议单独上线，不依赖本次认证发布。

## 2026-11-14 发票登记隔离候选
共享invoiceRegistration规则由现有esbuild生成网页与云端模块。云端fpgl_payee_directory按学校隔离，是本地bank_account稳定sync_uid对应的派生镜像；新登记不得反向自动覆盖银行主目录。本地mobile_invoice_captures增加登记字段，开发schema为8；正式双机升级与真实目录上传尚未实施。详见《网页发票登记对齐本地隔离实施-20261114.md》。

## 2026-11-14 收款账号目录由镜像改为合并
用户确认后，fpgl_payee_directory在隔离候选中同时接收网页成功登记与本地账户，不再是可用桌面快照覆盖的单向缓存。payee-directory.js统一去重并保留同账号资料冲突；桌面接收新账户进入已有bank_account及原双机同步，不新增表或改变同步分类。新增资料双向合并，删除不跨云端传播。详见《收款人账号库双向合并隔离实施-20261114.md》。

## 2026-11-14 后续隔离实施结果

用户已确认，收款账号停用、留痕删除、恢复、冲突裁决与回执已完成隔离开发测试。此前‘删除不传播/尚未实施’描述为前阶段状态；新候选支持状态传播，正式环境尚未迁移或发布。全量243文件1987项通过，类型检查通过；schema为9，app仍2.6.57。字段、文件、验收及四层回滚见[实施记录](收款账号生命周期隔离实施-20261114.md)。

## 2026-11-14 统一认证正式收口完成

已通过EasyTier核验原服务器指纹并完成正式认证发布。3800改由网关保留桌面接口、拒绝外部管理访问；13800和3900仅服务器内部可访问；域名管理入口含备份接口统一校验中央会话。正式登录、退出撤销、旧入口拒绝及实际浏览器验证通过，账号密码不变。此前SSH阻断仅影响公网连接方式，不再是本次部署阻断。详见[部署、验证与回滚记录](统一认证正式入口收口-20261114.md)。账号库新结构仍未上线。

## 2026-11-14 人事统计分析网页完整移植（隔离）

已按新增确认完成17张固定报表、明细/Excel、自定义透视与账号绑定方案的隔离开发。计算直接从桌面源码生成，新增云端hr_analysis_configs仅保存网页个人设置，不改桌面同步结构。R-HR-ANALYTICS-20261114岗位等级computed条件被显示归一化导致钻取空集的问题，另获确认后修复并先失败后通过；全量1988项通过。未上线或改真实数据。详见[实施与验证记录](人事统计分析完整网页移植隔离实施-20261114.md)。

2026-11-14 后续隔离候选：工资单向发布网页，本地绩效状态及调资编号改读工资期间最小快照，旧人事核对/采纳入口退出。新增同步表payroll_personnel_snapshots，schema11；云端payroll_web_publications不可变。应用2.6.57未升版/部署，正式两端须同版本升级。细节和2023项回归见《工资网页发布与本地人事退出-隔离验收-20261114.md》。

2026-11-15：统一档案候选加入按权限聚合的只读待办与管理员任务进度；业务资料变化指纹在学校切换后读统一档案。build-hr-profile.cjs生成自带既有Excel依赖的服务集成包。TRAVEL_PROFILE_ENABLED是显式生产启用开关，默认关闭；TRAVEL_PROFILE_ISOLATED继续强制本机独立库。候选尚未正式部署，清单及验证见《统一档案收尾与发布候选验收-20261115.md》。

2026-11-15后续：用户确认后已正式启用TRAVEL_PROFILE_ENABLED并发布10文件/24新增空表；旧记录保留，真实学校切换仍需独立合并流程，本地程序未发布。生产备份与真实登录验收见同日发布记录末节。
