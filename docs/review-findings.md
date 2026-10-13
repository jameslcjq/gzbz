# 审查发现清单

审查规则见 `docs/review-rules.md`。新发现追加在对应模块下，格式见审查规则第 2 节。

状态：待确认 → 已证实 / 误报 / 不处理 → 已修复

不得在本文件中记录真实人员、工资、身份证号、银行账号、学校账套等数据。

---

## 审查计划

制定日期：2026-10-11；依据版本：`main` / `9b11e85`（工作区有未提交改动，见"开审前提"）。
只做了盘点（文件清单、行数、IPC 通道、引用关系），**尚未审查任何模块**。

### 规模总览

- `app/src` 共 364 个源文件、约 11.0 万行（主进程约 5.6 万、渲染端约 4.6 万、shared 约 0.8 万）；`app/tests` 约 1.4 万行、113 个单元测试文件。
- 估算口径：一个会话按 2,000–4,000 行主进程代码或 4,000–5,000 行渲染端代码计；超过的拆批。表中"规模"为本批需要通读的文件数 / 行数（不含测试）。

### 开审前提

- 审查规范 1.1 要求工作区干净。当前未提交改动涉及 `monthlyPayrollRuns.ts`、`MonthlyPayrollPage.vue`、报账模块 4 个文件、版本号文件以及若干测试。**B01、B13、B17、B21、B27 在这些改动提交或撤销前不宜开审**，否则结论可能混入半成品。
- 其余批次不碰这些文件，可先行。

### 批次表（按建议审查顺序排列）

| 批次 | 模块 | 风险 | 规模 | 相关规则（AGENTS.md） | 状态 |
|---|---|---|---|---|---|
| B01 | 月结 / 反月结（结转→归档→推进；反月结；重跑指纹比对） | 高 | 9 文件 / ~2.6k | Monthly Close 1–4；回滚说明（数据随同步扩散） | 已审（2026-10-13，`f04b051`） |
| B02 | 一体化三张工资表写入与初始化（自动导入、手动导入、期间护栏、在职/退休换表拦截、初始化、导入回滚） | 高 | 10 文件 / ~3.3k | Salary Import 4、8；回滚说明（清空本表） | 未审 |
| B03 | 历史工资档案（回补、文件导入、重新同步本月、清空） | 高 | 7 文件 / ~1.8k | Monthly Close 4（封存只读、local 不被覆盖）、6 | 未审 |
| B04 | 两机同步 A：同步引擎与同步包 | 高 | 7 文件 / ~2.4k | Unified Sync 1–5；Clean-Build 1、6 | 未审 |
| B05 | 两机同步 B：变更采集、身份、表登记、自动同步、同步后失效标记 | 高 | 17 文件 / ~2.8k | Unified Sync 1–5；预算/经费年报"删功能留表" | 未审 |
| B06 | 数据库初始化与启动校验（工资库建表、报账迁移、元数据） | 高 | 9 文件 / ~2.0k | Unified Sync 4–5；Clean-Build 1 | 未审 |
| B07 | 备份 / 恢复、实例路径与输出目录 | 高 | 9 文件 / ~1.9k | Output Directories；Project Paths；回滚说明 | 未审 |
| B08 | 导入识别与分流（监控目录、按内容识别、别名候选、已导入/导入失败） | 高 | 7 文件 / ~2.0k | Salary Import 1–7；Clean-Build 4 | 未审 |
| B09 | 工作表增删改、清空本表、回收站、操作记录、在职转退休、全部清空 | 高 | 9 文件 / ~2.4k | 回滚说明（三表破坏性操作必须走清空本表）；Salary Import 8 | 未审 |
| B10 | 月度工资报账生成 A：工资表模式（源文件版本、解析、取数、期间校验、个税/社保汇总） | 高 | 14 文件 / ~4.2k | General 2–4；Salary Import 3；Monthly Close 2 | 未审 |
| B11 | 月度工资报账生成 B：一体化模式计算（扣款口径、期间交叉核对、批次合计） | 高 | 6 文件 / ~2.1k | General 2–4；Salary Import 8 末两条；Monthly Close 6 | 未审 |
| B12 | 凭证表与对账 | 高 | 4 文件 / ~1.2k | General 3 | 未审 |
| B13 | 回传文件与推送防重复（在职变动、退休房补变动、补发累加、推送/验收状态、导入文件重建） | 高 | 14 文件 / ~2.3k | Salary Import 8 末条（needs-repush）；退休房补与回传（Relevant Code 节） | 未审 |
| B14 | 工资调整写入（调资简表、调整房补、新房补、乡镇补贴核对、留痕与撤销） | 高 | 13 文件 / ~2.5k | Monthly Close 5–6；退休房补规则（基数取上年 12 月历史） | 未审 |
| B15 | 年度调整（社保基数预览/写入、个税导入表生成） | 高 | 3 文件 / ~3.5k | Monthly Close 6（人事看最新）；Output Directories | 未审 |
| B16 | 授权、IPC 安全与文件访问边界 | 高 | 16 文件 / ~3.5k | Clean-Build 5；维护硬性规则 11（核心公共组件） | 未审 |
| B17 | 报账批次（打包、确认、撤销、备注、通用增删改、表格导入） | 高 | 15 文件 / ~2.3k | Output Directories；Unified Sync 2 | 未审 |
| B18 | 一体化门户推送·工资（额度匹配、送审、工资系统导入、导出、推送前检查） | 高 | 8 文件 / ~5.6k（渲染端注入脚本） | Clean-Build 2–3；General 4 | 未审 |
| B19 | 一体化门户推送·凭证（自动生成、自动录入、推送、科目映射） | 高 | 7 文件 / ~4.0k | Clean-Build 2–3 | 未审 |
| B20 | 一体化门户·直接支付同步与社保推送 | 高 | 8 文件 / ~3.0k | Clean-Build 2–3；Unified Sync 2 | 未审 |
| B21 | 月度工资页面（渲染端关卡、只处理当月、数据源模式显示） | 中 | 6 文件 / ~4.8k | General 3–5 | 未审 |
| B22 | 发票识别解析（PDF/OFD 解析、识别 worker、分类） | 中 | 12 文件 / ~2.7k | Salary Import 1（报账发票也走同一导入目录） | 未审 |
| B23 | 发票登记入库（去重、分期、发票工作簿导入、待处理队列） | 中 | 13 文件 / ~2.1k | Salary Import 1；Unified Sync 2 | 未审 |
| B24 | 临时人员工资（导入、申报表、对账） | 中 | 8 文件 / ~2.4k | Unified Sync 2；Output Directories | 未审 |
| B25 | 乡镇补贴生成、绩效工资、人员经费预算预填 | 中 | 6 文件 / ~1.6k | Monthly Close 6；Output Directories | 未审 |
| B26 | 人事信息维护与同步（人事主表同步、教师明细、乡镇人员、学历/职级规整、一致性审计） | 中 | 12 文件 / ~3.1k | Monthly Close 5–6；统计数据源只认人事信息 | 未审 |
| B27 | 差旅报账（本地副本与本地修改、多人收款、单据打印） | 中 | 11 文件 / ~4.1k | Unified Sync 2；Clean-Build 3 | 未审 |
| B28 | 移动扫码发票（云端拉取、本地服务、账号） | 中 | 7 文件 / ~1.5k | Clean-Build 3；Unified Sync 4 | 未审 |
| B29 | 工作表页面（渲染端：列表、批量编辑、导入对话框、字段结构） | 中 | 6 文件 / ~2.7k | General 5 | 未审 |
| B30 | 报账页面（渲染端：发票列表、已归档、批量录入、打印） | 中 | 10 文件 / ~5.8k，可能要两个会话 | — | 未审 |
| B31 | 一体化·凭证核对与合并 PDF 下载 | 中 | 4 文件 / ~4.4k | Clean-Build 2；Output Directories（合并 PDF 落数据输出） | 未审 |
| B32 | 一体化门户外壳、录制、诊断、导航、预算项目编码 | 中 | 18 文件 / ~6.0k，可能要两个会话 | Clean-Build 2–3；预算模块已删除节 | 未审 |
| B33 | 工资表打印与 PDF | 低 | 11 文件 / ~2.0k | Output Directories | 未审 |
| B34 | 设置、单位配置、规则库 | 低 | 9 文件 / ~2.5k | Clean-Build 4 | 未审 |
| B35 | 统计报表与透视 | 低 | 6 文件 / ~2.5k | 统计数据源只认人事信息 | 未审 |
| B36 | 邮件附件下载 | 低 | 9 文件 / ~1.7k | Salary Import 1 | 未审 |
| B37 | 应用外壳与零散代码 | 低 | 约 12 文件 / ~6.0k（多为 UI 外壳与类型） | — | 未审 |

### 风险理由（一句话）

| 批次 | 理由 |
|---|---|
| B01 | 顺序错一步当月数据就丢，且结果会随同步扩散到另一台机器。 |
| B02 | 三张表是本地主本，任何绕过"空表全量、非空只增不改"的路径都会让下游覆盖上游。 |
| B03 | 一次"重新同步本月"可覆盖已封存或本地快照期间，是已发生过的事故类型。 |
| B04 | 同步引擎出错会把一台机器的错误数据或缺列写进另一台，基本无法事后分辨。 |
| B05 | 表漏登记或分类错，要么启动被拦停，要么某张业务表静默不同步。 |
| B06 | 建表/迁移出错程序起不来，或两台机器结构不一致导致同步被拒。 |
| B07 | 备份是数据修复的唯一底牌，范围漏一个根目录就恢复不全（已有 P0 先例）。 |
| B08 | 识别错表会把数据写进错误的工资表或被月度专项流程误扣留。 |
| B09 | "清空本表"是三张工资表唯一合法的破坏性入口，回收站恢复失败即丢数据。 |
| B10 | 直接决定报账金额与汇总表，算错即上报错。 |
| B11 | 一体化模式金额计算与期间交叉核对，月份错位会静默算错一个月。 |
| B12 | 凭证金额与明细不符直接进账。 |
| B13 | 防重复失效会让补发重复累加或已推送文件被重复上报。 |
| B14 | 直接改写三张表与人事信息的金额字段，撤销不当会覆盖他人修改。 |
| B15 | 写社保基数并生成个税导入表，影响申报；约 2.9k 行且**没有单元测试**。 |
| B16 | 写操作授权与路径越界检查若有漏口，等于全系统无保护。 |
| B17 | 确认/撤销报账批次决定账面与推送状态，撤销已推送批次有一致性风险。 |
| B18 | 注入脚本把金额填进门户并提交，填错即上报错。 |
| B19 | 凭证自动生成与推送直接进一体化账务。 |
| B20 | 社保推送影响申报；直接支付同步结果写入本地并参与同步。 |
| B21 | "只处理当月"在前端也有一道关卡，但主进程另有校验，出错多为体验问题。 |
| B22 | 识别错金额有人工核对兜底，但会影响报账金额。 |
| B23 | 去重失效会重复报账；有人工核对兜底。 |
| B24 | 生成申报表金额，有对账功能兜底。 |
| B25 | 生成金额文件，需人工复核后才上报。 |
| B26 | 改人事最新值，不直接算金额，但影响报表和后续核算。 |
| B27 | 本地主本与网页记录的覆盖关系复杂，错了会丢本地修改。 |
| B28 | 涉及外网与账号口令，但只进待处理队列，入库需人工确认。 |
| B29–B30 | 渲染端页面，写入都经主进程关卡。 |
| B31 | 以只读核对为主，合并 PDF 只落文件。 |
| B32 | 主要风险是门户依赖渗进主进程业务服务，破坏干净版可拆性。 |
| B33 | 只影响打印；页数喂给凭证附件页码，算错影响有限。 |
| B34 | 配置错误可能影响生成，但改动面小且可见。 |
| B35 | 只读查询。 |
| B36 | 只把附件下到导入目录，后续仍走导入识别。 |
| B37 | 外壳与公共类型，业务逻辑少。 |

### 各批次明细

路径相对 `app/src`（测试相对 `app/tests/unit`）。入口里的 `xxx:yyy` 为 IPC 通道。

**B01 月结 / 反月结**
- 文件：`main/services/monthly-payroll/monthlyPayrollRuns.ts`（重点 `archiveMonthlyPayrollRun` 437 行起、`cancelMonthlyPayrollMonthClose` 718 行起、`moveArchiveFile` / `restoreCompletedArchiveMove` / `cleanupPartiallyArchivedGeneratedFiles` 1433 行起）、`main/services/localSalarySnapshot.ts`、`main/services/localSalaryCycle.ts`、`shared/localReconcileState.ts`、`main/services/monthly-payroll/salaryTablesFingerprint.ts`、`shared/historySalary.ts`、`shared/salaryPeriod.ts`、`shared/monthlyPayrollArchiveNaming.ts`、`main/config/paths.ts`（工资数据期间目录部分）
- 入口：月度工资页「月结」「反月结」按钮 → `monthly-payroll:archive-run`、`monthly-payroll:cancel-month-close`
- 测试：`monthlyPayrollSimpleMonthClose`、`monthlyPayrollArchiveRecovery`、`monthlyPayrollLifecyclePersistence`、`localSalarySnapshotMapping`、`localReconcileState`、`monthlyPayrollArchiveNaming`、`salaryPeriod`；`npm run test:local-master-cycle`

**B02 三张工资表写入与初始化**
- 文件：`main/services/excelImport.ts`（1749 行）、`shared/integratedSalaryImportMode.ts`、`main/services/monthly-payroll/integratedAutoImportGuard.ts`、`payrollPeriod.ts`、`retirementImportConflictGuard.ts`、`shared/retirementImportConflict.ts`、`main/services/integratedSalaryInitialization.ts`、`monthly-payroll/detailImport.ts`、`salaryImportScope.ts`
- 入口：导入监控自动入库；`import:preview` / `import:commit` / `import:rollback-batch`；`integrated-salary:initialize`（初始化工资数据）
- 测试：`integratedSalaryImportMode`、`integratedSalaryInitializationGuard`、`payrollPeriod`、`retirementImportConflict`、`monthlyPayrollIntegratedPeriod`、`worksheetMutationPersistence`

**B03 历史工资档案**
- 文件：`main/services/historySalary.ts`、`historySalaryFileImport.ts`、`historySalarySnapshot.ts`、`main/integration/historySalaryPortal.ts`、`main/db/historySalarySchema.ts`、`main/ipc/handlers/historySalaryIpc.ts`、`renderer/src/components/HistorySalaryPage.vue`
- 入口：`history-salary:sync-missing` / `import-files` / `resync-period` / `clear-all` / 查询类
- 测试：`historySalarySnapshot`；`historyPeriodWriteRejection` 只在 `localSalarySnapshotMapping` 中出现，回补/重同步路径的覆盖需在审查时核实

**B04 同步引擎**
- 文件：`main/services/sync/syncEngine.ts`（1708 行）、`syncPackageFile.ts`、`syncPackageCrypto.ts`、`shared/sync/protocol.ts`、`changeLog.ts`、`columnPolicy.ts`、`uniqueCollision.ts`
- 入口：右上角「同步数据」→ `sync:run`、`sync:resolve-conflict`、`sync:list-conflicts`
- 测试：`syncKernel`、`syncPackageFile`；`npm run test:unified-sync-capture`

**B05 同步采集与登记**
- 文件：`shared/syncTableRegistry.ts`、`main/services/sync/syncCapture.ts`、`syncIdentity.ts`、`syncSchema.ts`、`syncRegistryStore.ts`、`syncInitialPackage.ts`、`syncSalaryInvalidation.ts`、`autoSync.ts`、`syncBusy.ts`、`shared/sync/appSettingsPolicy.ts`、`runtime.ts`、`packageNaming.ts`、`main/ipc/handlers/unifiedSyncIpc.ts`、`renderer/src/components/UnifiedSyncDialog.vue`、`renderer/src/syncDataRefresh.ts`、`syncDiffHelpers.ts`
- 入口：`sync:create-initial-package` / `import-initial-package` / `reset` / `get-auto-settings` / `set-auto-settings`；定时任务 `startAutoSync`（`main.ts`）
- 测试：`syncTableRegistry`、`autoSync`、`syncSalaryInvalidation`、`syncDataRefresh`

**B06 数据库初始化与启动校验**
- 文件：`main/db/connection.ts`（1092 行）、`schema.ts`、`metadata.ts`、`temporaryPayrollSchema.ts`、`main/reimbursement/db/migrate.ts`、`seed.ts`、`client.ts`、`main/reimbursement/db/migrations/`、`docs/data/worksheets-retained.json`、`main/services/lookupSeeds.ts`
- 入口：应用启动（`main.ts` → `connection.ts`、`reimbursement/register.ts`）
- 测试：`databaseConnectionLifecycle`、`syncTableRegistry`

**B07 备份 / 恢复、实例路径与输出目录**
- 文件：`main/services/backup.ts`、`main/reimbursement/services/globalBackupService.ts`、`main/security/safeZip.ts`、`main/services/restoreMarker.ts`、`shared/payrollInstance.ts`、`main/config/paths.ts`、`main/reimbursement/paths.ts`、`main/reimbursement/security/paths.ts`、`renderer/src/components/SettingsDialog.vue`（备份段）
- 入口：`backup:create-full` / `list-full` / `restore-full`；每日自动备份 `runDailyAutoBackup`（`main.ts`）
- 测试：`fullBackupRestore`、`globalBackupOutputRestore`、`payrollInstancePaths`、`payrollInstanceLayout`、`installerPaths`

**B08 导入识别与分流**
- 文件：`main/services/excelImportWatcher.ts`、`worksheetInference.ts`、`excelWorkbookRows.ts`、`portalDownloadClassifier.ts`、`readExternalWorkbook.ts`、`excelIo.ts`、`monthly-payroll/salaryImportWorkbook.ts`（专项源文件判定部分）
- 入口：导入目录文件监控；`import-watcher:get-status` / `open-folder` / `clear-logs`；门户下载落「下载待识别」
- 测试：`worksheetInference`、`portalDownloadClassifier`、`monthlyPayrollWorkbookClassification`、`readExternalWorkbook`、`sheetjsCompatibility`；`tests/fixtures/` 脱敏样本回归

**B09 工作表增删改、清空、回收站、在职转退休**
- 文件：`main/services/worksheetRecords.ts`、`worksheetFields.ts`、`worksheetTable.ts`、`worksheetExport.ts`、`operationLog.ts`、`activeRetirementTransfer.ts`（791 行）、`main/ipc/handlers/worksheetDataIpc.ts`、`main/ipc/worksheetViews.ts`、`monthly-payroll/invalidateWorksheetPayrollRuns.ts`
- 入口：`worksheet:create-record` / `update-record` / `delete-record(s)` / `clear` / `save-fields` / `retire-active-employee` / `preview-active-retirement-transfer`；`recycle-bin:restore-batch` / `revert-retirement`；`system:wipe-all`
- 测试：`worksheetMutationPersistence`（在职转退休没有测试；全部清空覆盖程度待核实）

**B10 生成 A：工资表模式**
- 文件：`main/services/monthly-payroll/monthlyPayroll.ts`（1992 行）、`monthlyPayrollSources.ts`、`monthlyPayrollParsers.ts`、`monthlyPayrollDataLoaders.ts`、`monthlyPayrollTax.ts`、`socialSecuritySummary.ts`、`monthlyPayrollIdentityAliases.ts`、`monthlyPayrollSettings.ts`、`monthlyPayrollUtils.ts`、`monthlyPayrollWorkbookUtils.ts`、`monthlyPayrollTypes.ts`、`main/services/workflowRegistry.ts`、`lookupFailureQueries.ts`、`monthlyPayrollRuns.ts`（`persistMonthlyPayrollRun` 段）
- 入口：`app:run-workflow`（月度工资报账预处理 / 汇总生成）；`monthly-payroll:list-source-versions` / `set-source-version-current` / `inspect-source-periods`
- 测试：`monthlyPayrollSocialAppend`、`monthlyPayrollBackpayPeriod`、`monthlyPayrollSettingsMerge`、`monthlyPayrollUtils`、`monthlyPayrollGeneratedFileNaming`

**B11 生成 B：一体化模式计算**
- 文件：`monthly-payroll/integratedPayroll.ts`（1386 行）、`integratedPayrollRules.ts`、`monthlyPayrollPeriodChecks.ts`、`batchTotals.ts`、`monthlyPayrollBusinessSummary.ts`、`quotaMatchLocalSummary.ts`
- 入口：同 B10（`dataSourceMode = integrated`）；`salary-quota-match:local-summary`
- 测试：`integratedActiveDeductions`、`batchTotals`、`monthlyPayrollIntegratedPeriod`

**B12 凭证表与对账**
- 文件：`monthly-payroll/voucherSheet.ts`、`monthlyPayrollReconciliation.ts`、`monthlyPayrollReconciliationCore.ts`、`payrollRunFingerprint.ts`
- 入口：生成流程内部；`monthly-payroll:get-run-report`
- 测试：`monthly-payroll-reconciliation`、`monthly-payroll-voucher-sheet`、`backpayTaxReconciliation`；`npm run test:monthly-payroll-reconciliation` / `test:monthly-payroll-voucher`

**B13 回传文件与推送防重复**
- 文件：`monthly-payroll/activeSalaryChangeFile.ts`、`retireeHousingChangeFile.ts`、`salaryPushPreparation.ts`、`shared/backpayPushLedger.ts`、`backpayPushWorkbook.ts`、`backpayAdjustmentRows.ts`、`salaryBackpayAdjustments.ts`、`retiredBackpaySheet.ts`、`importFileRebuild.ts`、`retireePushReminder.ts`、`insuranceImportPayee.ts`、`integratedSalaryExcelExport.ts`、`monthlyPayrollRuns.ts`（推送/验收状态与逐文件结果段，833–1430 行）、`main/ipc/handlers/printAndRunsIpc.ts`
- 入口：`monthly-payroll:prepare-salary-push` / `assert-pushable` / `record-push-file-result` / `update-push-status` / `update-review-status` / `export-import-files` / `delete-run`
- 测试：`activeSalaryChangeFile`、`retireeHousingChangeFile`、`salaryPushPreparation`、`backpayPushLedger`、`monthlyPayrollImportFileRebuild`、`insuranceImportPayee`、`monthlyPayrollPushGuard`（未提交）

**B14 工资调整写入**
- 文件：`main/services/salaryBrief/salaryBriefAdjustment.ts`、`shared/salaryBrief.ts`、`shared/retireeHousing.ts`、`main/services/housing-subsidy/newHousingSubsidy.ts`、`retireeHousingData.ts`、`main/services/township-allowance/townshipAllowanceCheck.ts`、`shared/townshipAllowanceCheck.ts`、`main/services/loggedFieldUpdates.ts`、`main/ipc/handlers/adjustmentIpc.ts`、`renderer/src/components/SalaryAdjustmentActions.vue`、`SalaryBriefPanel.vue`、`RetireeHousingPanel.vue`、`TownshipAllowanceCheckPanel.vue`
- 入口：在职工资工具栏「调资」、退休工资工具栏「调整房补」、乡镇补贴页核对 → `salary-brief:*`、`retiree-housing:*`、`township-check:*`
- 测试：`salaryBrief`、`salaryBriefAdjustment`、`retireeHousing`、`newHousingSubsidy`、`townshipAllowanceCheck`

**B15 年度调整**
- 文件：`main/services/annualAdjustment.ts`、`annualAdjustmentHelpers.ts`（2660 行）、`renderer/src/components/AnnualAdjustmentPage.vue`
- 入口：`annual-adjustment:choose-files`、`social-base:preview` / `apply`、`personal-tax:generate-import`
- 测试：**未找到**

**B16 授权、IPC 安全与文件访问**
- 文件：`main/services/licenseService.ts`（961 行）、`hardwareFingerprint.ts`、`main/ipc/ipcSecurity.ts`、`ipcGuard.ts`、`ipcChannelPolicies.ts`、`licenseApi.ts`、`appApi.ts`（auth 段）、`main/core/`、`main/security/externalFileGuard.ts`、`windowSecurity.ts`、`main/reimbursement/security/`、`main/reimbursement/safeFileProtocol.ts`、`main/reimbursement/register.ts`、`preload/preload.ts`、`shared/permissions.ts`
- 入口：所有 IPC 调用的包装层；`license:*`、`auth:*`
- 测试：`authPermissions`、`ipcBoundary`、`ipcWritePermissions`、`settingsIpcAccess`、`externalFileGuard`、`safeFileProtocol`、`windowSecurity`、`preloadTypeSurface`、`portalOriginGuard`；`npm run test:electron-security`

**B17 报账批次**
- 文件：`main/reimbursement/ipc/reimbursement.ts`、`crud.ts`、`import.ts`、`export.ts`、`main/reimbursement/services/reimbursementPackage.ts`、`batchReportNotes.ts`、`sourceReimbursementService.ts`、`balanceService.ts`、`paymentService.ts`、`accountingCheckDataService.ts`、`main/reimbursement/repositories/`、`main/reimbursement/security/crudPolicy.ts`、`renderer/src/reimbursement/components/ImportDialog.vue`
- 入口：`reimbursement:prepareBatchPackage` / `confirmBatch` / `revertBatch` / `prepareBatchImportPush` / `markBatchImportPushResult`；`crud:*`；`import:*`（报账表格导入）
- 测试：`batchReportNotes`、`reimbursementCrudPolicy`、`reimbursementImportPaths`、`reimbursementImportFile`

**B18 门户推送·工资**
- 文件：`renderer/src/integration/salaryQuotaMatchScript.ts`（1940 行）、`salarySendReviewScript.ts`、`salarySystemImportScript.ts`、`salaryExportScript.ts`、`integratedPushController.ts`、`integrationPushPreflightScript.ts`、`monthlyRunLifecycle.ts`、`salaryPlanInputScript.ts`（及 `salaryPlanInput.user.js`）
- 入口：一体化系统页面的推送 / 匹配按钮（webview 注入）
- 测试：`salarySystemImportScript`、`automationScriptReuse`；`npm run check:scripts`

**B19 门户推送·凭证**
- 文件：`renderer/src/reimbursement/modules/integration/scripts/autoVoucherGenerateScript.ts`、`pushVoucherScript.ts`、`renderer/src/integration/autoVoucherEntryScript.ts`、`shared/autoVoucherGenerateRules.ts`、`main/reimbursement/services/autoVoucherGenerateRules.ts`、`integratedSubjectMapping.ts`、`renderer/src/components/AutoVoucherGenerateRulesPage.vue`
- 入口：一体化系统页面凭证生成 / 录入 / 推送；`settings:getAutoVoucherGenerateRuleLibrary`
- 测试：`integratedSubjectMapping`

**B20 门户·直接支付与社保推送**
- 文件：`main/reimbursement/services/integratedDirectPaymentSyncService.ts`、`renderer/src/reimbursement/modules/integration/scripts/pushDirectPayExternalDataScript.ts`、`syncDirectPaymentExportsScript.ts`、`renderer/src/integration/pushInsuranceScript.ts`、`insurancePushQueue.ts`、`main/services/insurance-push/parseInsuranceImportXlsx.ts`、`shared/insuranceDeclaration.ts`、`main/ipc/handlers/pushImportIpc.ts`
- 入口：`integration:save-direct-payment-sync`、`insurance-push:parse-xlsx`、`voucher-push:read-xlsx`；已归档发票页「推送」
- 测试：`pushInsuranceScriptOutcome`、`reimbursementHiddenDirectPaymentPages`

**B21–B37**（中、低风险，开审时再细化入口）
- B21：`renderer/src/components/MonthlyPayrollPage.vue`（4263 行）、`monthlyPayrollPageHelpers.ts`、`monthlyPayrollGuidance.ts`、`renderer/src/monthly-payroll/`；测试 `monthlyPayrollGuidance`、`monthlyPayrollHistoryColumns`
- B22：`main/reimbursement/services/invoiceParser/`、`invoiceProcessingCore.ts`、`invoiceProcessor.ts`、`invoiceProcessorFlow.ts`、`invoiceParsingWorkerCore.ts`、`invoiceClassifier.ts`、`workers/invoiceProcessorWorker.ts`；测试 `invoiceParserPartySections`、`invoiceProcessingCompletion`、`invoiceProcessorWorkerBoundary`、`invoiceClassifierAmountGuard`
- B23：`main/reimbursement/ipc/invoice.ts`、`invoiceDedup.ts`、`invoiceFileUtils.ts`、`pendingFileStore.ts`、`invoiceWorkbookImport.ts`、`invoiceInstallmentService.ts`、`shared/invoice*.ts`；测试 `invoiceDedupKey`、`invoiceWorkbookImport`、`invoiceInstallments`、`invoiceRules`、`invoiceDate`、`invoiceBatchEntry`、`invoiceSubjectSummary`
- B24：`main/services/temporary-payroll/`、`shared/temporaryPayroll.ts`、`main/db/temporaryPayrollSchema.ts`、`temporaryPayrollIpc.ts`；测试 `temporaryPayroll*`（4 个）
- B25：`main/services/township-allowance/townshipAllowance.ts`、`performancePayroll.ts`、`personnelExpensePlanPrefill.ts`、`shared/performancePayrollEligibility.ts`、`PerformancePayrollPage.vue`；测试 `townshipAllowanceAnnualIncrease`、`performancePayroll*`
- B26：`hrMasterSync.ts`、`teacherDetailHrSync.ts`、`townshipHrSync.ts`、`hrDetailChildParsers.ts`、`personnelStatus.ts`、`educationNormalize.ts`、`salaryLevelNormalize.ts`、`rankResumeImport.ts`、`schoolLookup.ts`、`consistencyAudit.ts`、`ConsistencyAuditPage.vue`；入口 `hr-master-sync:*`、`teacher-detail-sync:*`、`township-sync:*`、`consistency-audit:*`；测试**未找到**
- B27：`main/services/travel-reimbursement/`、`main/reimbursement/services/travelBatchReimbursementService.ts`、`travelLocalCopyService.ts`、`main/ipc/travelReimbursementApi.ts`、`shared/travel*.ts`、`TravelReimbursementList.vue`、`TravelReimbursementDocuments.vue`；测试 `travel*`（9 个，部分有未提交改动）
- B28：`mobileInvoiceSyncService.ts`（953 行）、`mobileSyncServer.ts`、`mobileSyncSecrets.ts`、`mobileInvoicePayee.ts`、`ipc/mobileSync.ts`、`MobileCaptureQueue.vue`；测试 `mobileInvoicePayee`、`mobileSyncSecrets`
- B29：`WorksheetView.vue`（2017 行）、`RecordFormDialog.vue`、`FieldStructureDialog.vue`、`ImportDialog.vue`、`worksheetViewConfig.ts`；测试 `worksheetBatchEditPopover`
- B30：`InvoiceList.vue`（3471 行）、`ArchivedInvoiceList.vue`、`InvoiceBatchEntry.vue`、`invoiceListHelpers.ts`、`reimbursementPrint.ts`、`ReimbursementPrintControls.vue`、`AccountSubjectList.vue`、`BankAccountList.vue`、`ReimbursementWorkspace.vue`
- B31：`voucherCheckScript.ts`（2322 行）、`voucherMergeScript.ts`（1740 行）、`shared/voucherCheckRules.ts`、`main/services/voucherCheckRules.ts`；测试 `voucherCheckFixedAsset`
- B32：`IntegratedPortalPage.vue`（2475 行）、`recorderScript.ts`、`recorderDevTools.ts`、`portalDiagnosticsScript.ts`、`integrationModuleNavigationScript.ts`、`budgetProjectCodeScript.ts`、`portalSession.ts`、`main/ipc/nativeRecorder.ts`、`main/integration/portalFrameExecution.ts`、`main/automation/`、`main/services/automation/automationHelper.ts`、`AutomationDiagnosticsPage.vue`、`externalSiteAutofill.ts`、`externalSiteCredentials.ts`、`shared/portalHost.ts`、`portalAutomationInstall.ts`；测试 `portalAutomationInstall`、`budgetProjectCodeScript`
- B33：`monthly-payroll/salaryPrint*.ts`、`salaryHtmlPrintService.ts`、`printSalaryViaExcel.ts`、`integratedSalaryPrint.ts`、`printSettings.ts`、`shared/salaryPrintPaper.ts`、`main/reimbursement/ipc/print.ts`；测试 `salaryPrintHtml`、`salaryPrintScripts`、`integratedSalaryPrint`
- B34：`unitSettings.ts`、`ruleLibrary.ts`、`shared/ruleLibrary.ts`、`main/reimbursement/services/settingsService.ts`、`settingsRulesIpc.ts`、`SettingsDialog.vue`（非备份段）、`externalSites.ts`、`shared/moduleFeatures.ts`；测试 `rendererSettingsKeys`、`settingsIpcAccess`、`unitSettingsTemporaryStaff`
- B35：`statReports.ts`、`pivot.ts`、`pivotExport.ts`、`syncReportsIpc.ts`（报表段）、`StatReportPage.vue`、`PivotPage.vue`；测试 `reportSheetNames`
- B36：`main/services/mail/`、`main/ipc/mailApi.ts`、`MailAttachmentPage.vue`；测试 `mailEncryptionMigration`
- B37：见下节"零散代码"

### 不属于任何模块的零散代码

| 位置 | 说明 |
|---|---|
| `main/main.ts`、`renderer/src/App.vue`（2561 行）、`appModules.ts`、`appShellHelpers.ts`、`internalToolsMode.ts`、`renderer/src/main.ts` | 应用外壳、窗口与模块切换；启动顺序（建库→注册 IPC→监控→自动备份→自动同步）需在 B06/B07 时顺带核对 |
| `shared/types.ts`（1619 行）、`shared/types/` | 公共类型，随各模块审查时查阅 |
| `main/services/mainLog.ts`、`pushLog.ts`、`main/core/audit/` | 日志；B16 时核对是否记录敏感信息 |
| `PageTipsButton.vue`、`pageTips.ts` | 页面提示文案 |
| `main/services/excelIo.ts`、`readExternalWorkbook.ts` | Excel 读写公共函数（已并入 B08） |
| `renderer/src/automation/portalPushQueue.ts` | 对 `integration/insurancePushQueue.ts` 的转发，仍有引用 |
| `app/scripts/`（构建、注入脚本检查、测试驱动） | 不在业务审查范围，`test:local-master-cycle` 现在只是转调两个 vitest 文件 |

### 疑似死代码（仅为盘点线索，未逐条确认，审查对应批次时再下结论）

| 位置 | 依据 |
|---|---|
| `main/automation/registry.ts` | 全仓库无任何 import |
| `main/services/sync/syncActivation.ts` | 全仓库无任何 import；内容是旧交换包停用提示，交换子系统已于 2026-08-08 删除 |
| `renderer/src/integration/portalDomRecorderScript.ts` | 全仓库无任何 import |
| `main/reimbursement/services/hardwareFingerprint.ts`、`licenseService.ts`、`pushLog.ts` | 单行 `export *` 转发，无消费者（使用方都直接引 `main/services/` 下的原文件） |
| `renderer/src/integration/voucherMergeScript.ts` | 单行转发，无消费者（同目录 `voucherCheckScript.ts`、`pushVoucherScript.ts` 两个转发仍被 `IntegratedPortalPage.vue` 使用） |
| `renderer/src/shared/types/ipc.d.ts`、`reimbursement.d.ts` | 单行转发声明，未见直接引用；是否被 tsconfig 路径依赖待核实（怀疑） |

不属于死代码、不应报告的：`funding_report*`、六张预算表、人员明细导出 / 新房补两表（"删功能留表"，AGENTS.md 已确认）；`backup.ts` 中的 `exchange` 恢复根（只为恢复老备份包而保留）。

### 盘点中发现的测试空白（待审查确认）

- B15 年度调整（`annualAdjustmentHelpers.ts` 2660 行，写社保基数）没有找到任何单元测试。
- B26 人事信息同步类（`hrMasterSync` / `teacherDetailHrSync` / `townshipHrSync` / `consistencyAudit`）没有找到单元测试。
- B09 在职转退休（`activeRetirementTransfer.ts`）没有找到测试；全部清空只在 `worksheetMutationPersistence` 中被引用，覆盖程度待核实。

---

## 汇总

| 编号 | 标题 | 类型 | 优先级 | 把握 | 状态 |
|---|---|---|---|---|---|
| R-GZ-20261012-01 | 真实人员姓名与个税金额进入代码库并已推送远端 | 缺陷 | P1 | 确定 | 误报（用户 2026-10-13 确认为自编测试数据） |
| R-GZ-20261012-02 | 批次报表备注测试含疑似真实的供应商名称、发票备注原文和金额 | 缺陷 | P1 | 很可能 | 已修复（`5375699`） |
| R-GZ-20261012-03 | 报账导入表测试只做源码字符串断言，缺少写文件与重名加 (n) 的行为测试 | 测试缺口 | P3 | 确定 | 待确认 |
| R-GZ-20261013-01 | 复核为 warning 时摘要仍写"自动复核未通过"，与页面状态和推送放行矛盾 | 缺陷 | P2 | 确定 | 待确认 |
| R-GZ-20261013-02 | 复核为 warning 的月份不沿用上次结果，每次都重新生成文件 | 缺陷 | P3 | 确定 | 待确认 |
| R-GZ-20261013-03 | 月结中途失败后三张表又被改动，重跑被拒，提示的两条出路都走不通 | 缺陷 | P2 | 确定 | 待确认 |
| R-GZ-20261013-04 | 归档搬文件"复制成功、删源失败"时留下无记录的重复件 | 缺陷 | P3 | 很可能 | 待确认 |
| R-GZ-20261013-05 | 反月结只能在执行月结的那台机器上做，另一台没有入口也没有说明 | 口径疑问 | P3 | 确定 | 待确认（用户 2026-10-13 确认口径：反月结只在月结机做；提示与文档待定） |
| R-GZ-20261013-06 | 月结 / 反月结与导入监控之间没有互斥 | 潜在风险 | P3 | 怀疑 | 待确认 |
| R-GZ-20261013-07 | 月结重跑的三条拒绝分支和 enabled:false 分支没有服务级测试 | 测试缺口 | P3 | 确定 | 待确认 |

---

## 审查批次记录

| 日期 | 范围 | 审查版本 | 发现数 |
|---|---|---|---|
| 2026-10-13 | B01 月结 / 反月结 | main / `f04b051` | 5（P2 1，P3 4） |

---

<!-- 各模块的发现追加在下方，每个模块一个二级标题 -->

## 敏感数据（范围外，整理工作区时发现）

### R-GZ-20261012-01：真实人员姓名与个税金额进入代码库并已推送远端

- **类型**：缺陷（敏感数据进入代码库）
- **模块**：B12 凭证表与对账（补发个税对账）
- **位置**：
  - `app/tests/unit/backpayTaxReconciliation.test.ts:43`、`:48`、`:55`、`:60`、`:70`（测试数据与断言中共 3 个人员姓名，各带个税金额）
  - `app/src/main/services/monthly-payroll/monthlyPayrollReconciliation.ts:243`（注释中 1 个人员姓名及其个税金额）
  - 本文件不复述姓名与金额，按行号查看。
- **触发条件**：已发生。由提交 `43a53bc`（2026-10-10，2.6.51）引入，该提交已在 `origin/main` 上，即已推送到 GitHub 远端。
- **影响**：真实教职工姓名和对应的个税金额留在源码和 git 历史中，任何能访问仓库的人都能看到；违反 AGENTS.md"敏感数据"一节（回归样例只用脱敏数据）。只改当前文件，历史和远端中仍有。
- **证据**：注释原文写明这些数据来自"回测 9 月数据"/"回测 2026-09"，即取自真实工资月份，不是虚构样例。`git log -S` 确认首次出现于 `43a53bc`；`git branch -r --contains 43a53bc` 包含 `origin/main`。反证：已检查这些姓名是否为项目内约定的虚构样例名，未见此类约定，`tests/fixtures/` 中也没有。
- **把握程度**：确定（数据出现在代码库中）；"是真实人员"这一判断依据是注释所述来源，为很可能。
- **建议优先级**：P1。属于敏感个人数据泄露到代码库和远端；未造成数据损坏，不到 P0。
- **如何证明**：`git grep -n` 上述三个姓名；`git log -S'<姓名>' --oneline` 查看引入提交。
- **修复方向**：当前文件换成虚构姓名（金额可保留，测试需仍通过）；是否清理 git 历史和远端由用户决定，清理属于不可逆操作，需单独确认。同类问题：WIP 分支 `wip/pre-rules-changes` 上 `monthlyPayrollPushGuard.test.ts` 已改为虚构姓名；`batchReportNotes.test.ts` 中有疑似真实供应商名称，留待 B17 审查。
- **处理决定**（用户，2026-10-12）：GitHub 仓库为私有，处理方式为把当前文件中的姓名换成虚构数据，不改写 git 历史。
- **状态**：误报。姓名为开发者自编的测试数据，非真实人员（用户 2026-10-13 确认）；不需要修改。
- **审查版本**：main / `e657d39`

## WIP 分支审查（`wip/pre-rules-changes`，2026-10-12）

范围：`git diff main...wip/pre-rules-changes`，即提交 `cd9838e`（分叉点 `e657d39`，14 个文件）。
只读审查，未切换分支，未运行测试与类型检查（需检出 WIP 分支，本次不允许）。

### 审查结论与用户决定

| 组 | 内容 | 涉及文件 | 核心组件 / 人工确认 | 用户决定（2026-10-12） |
|---|---|---|---|---|
| A | 批次报表「备注」改为按发票号对到本机本批次发票再回读，不再直接用 `report_json` 里生成方机器的行号 | `reimbursement/services/batchReportNotes.ts`、`reimbursement/ipc/reimbursement.ts`、测试 `batchReportNotes` | 否 | 保留；**已合入 main**（`4cf8ef9`） |
| B | 报账导入表落「数据输出」改为不覆盖（重名加 `(n)`）；复用时只认本机 `import_path`，不再按批次号在目录里猜文件 | `reimbursement/ipc/reimbursement.ts`、`reimbursement/paths.ts`、`reimbursement/services/reimbursementPackage.ts`、测试 `reimbursementImportFile` 及 3 个测试的 mock | 否（只调用 `config/paths.ts`，未修改） | 保留；**已合入 main**（`2101277`），已验证 |
| C | 工资推送前检查与生成侧同口径，复核 `warning` 不再挡推送，只拦 `failed`；页面把提醒与差异分开显示 | `monthly-payroll/monthlyPayrollRuns.ts`、`MonthlyPayrollPage.vue`、测试 `monthlyPayrollPushGuard` | **是**（`monthlyPayrollRuns.ts` 为核心公共组件） | 保留；**已合入 main**（`41c6ac3`），按方案 B 改为白名单，已验证 |
| — | 版本号 2.6.51 → 2.6.52（`app/package.json`、`app/package-lock.json`） | — | **是**（版本号变更） | **不合并** |

补充说明：

- A 组的剩余风险（用户已接受）：发票号为空的发票，原生成机上原本能显示备注，改后为空；库里是否存在这类带备注的已报发票未核实。已撤销的批次，本机分期明细被过滤，再打开其报表时备注列为空。
- A 组合入状态：已于 2026-10-13 合入 `main`（提交 `4cf8ef9`，只取 A 组，另按用户确认改了 `reimbursementPackage.ts` 中一行过时注释；未带 C 组和版本号）。验证状态：typecheck 0 错误、单元测试 112 文件 / 877 用例全通过（删 1 个只测已删函数的用例、增 2 个）、build 通过；未做手动验证（两台机器同步后备注是否对上），记为**已修改，待验证**。
- C 组当前唯一的 `warning` 来源是 `monthlyPayrollReconciliation.ts:282`（临时人员个税提醒）；以后新增的 `warning` 类型会自动被推送放行，需在新增时自行评估。
- C 组合入状态：已于 2026-10-13 合入 `main`（提交 `41c6ac3`，只取 C 组，未带版本号 2.6.52）。与 WIP 的差别（用户确认方案 B）：WIP 写的是 `status === 'failed'` 才拦，会顺带放行 `not_run`；合入版改为白名单，只放行 `passed` 和 `warning`，`failed`、`not_run` 及以后新增的状态照旧拦下，并在 `assertMonthlyPayrollRunPushable` 处注释说明。测试在 WIP 基础上补了 `not_run` 被拦、无复核结果时原提示文字两条断言；姓名为虚构的"测试甲"。调用方只有渲染端 `confirmPushTargets`（全部推送、推保险、推凭证、推工资），月结、反月结、送审、报表生成不受影响。验证状态：**已验证**——typecheck 0 错误、单元测试 113 文件 / 882 用例全通过（新增 5 个）、build 通过、`test:local-master-cycle` 20/20 通过；新测试在旧代码上"只有提醒不挡推送"一条失败，确认回归测试有效；手动验证（warning 月份可推送且显示"复核提醒"、failed 月份仍被拦）由用户完成，2026-10-13 用户确认改为已验证。合入时发现的两个问题登记为 R-GZ-20261013-01、R-GZ-20261013-02。
- B 组合入状态：已于 2026-10-12 合入 `main`（提交 `2101277`，只取 B 组，未带 A、C 组和版本号）。验证状态：**已验证**——typecheck 0 错误、单元测试 112 文件 / 876 用例全通过、build 通过；用户已在开发环境用测试数据按手动步骤验证（同批次连续生成两次，第二份为 `(2)` 且第一份未被覆盖；确认后推送使用本机记录的 `import_path`；`import_path` 缺失时重新生成而不拾取同名文件），结果符合预期。
- A、B、C 合入时建议分三次提交，不带版本号；每组提交前在合入后的代码上跑 `typecheck`、`test`、`build` 并与基线对比。
- WIP 分支 `wip/pre-rules-changes`（`cd9838e`）已于 2026-10-13 删除：A、B、C 三组已合入 main（`4cf8ef9`、`2101277`、`41c6ac3`），版本号 2.6.52 未合并。删除前核对过 `git diff main wip/pre-rules-changes`，剩余差异只有版本号、C 组方案 B 的差别、`batchReportNotes.test.ts` 的数据替换、`reimbursementPackage.ts` 一行注释和 docs 文档。

### R-GZ-20261012-02：批次报表备注测试含疑似真实的供应商名称、发票备注原文和金额

- **类型**：缺陷（敏感数据进入代码库）
- **模块**：B17 报账批次（批次报表备注列）
- **位置**（`main` / `a279d9f` 的行号；本文件不复述内容，按行号查看）：
  - `app/tests/unit/batchReportNotes.test.ts:45`、`:46`（供应商全称及金额）
  - `app/tests/unit/batchReportNotes.test.ts:49`、`:50`、`:52`、`:53`（发票备注原文，含金额拆分）
  - `app/tests/unit/batchReportNotes.test.ts:72`–`:74`、`:78`、`:81`（供应商简称、备注原文及金额）
  - `app/tests/unit/batchReportNotes.test.ts:71`（批次号，是否取自真实批次未核实）
  - WIP 分支 `wip/pre-rules-changes` 保留了上述内容（行号随改动偏移）。
- **触发条件**：已发生。由提交 `771d59e`（2026-09-21）引入，已在 `origin/main` 上。
- **影响**：供应商名称、合并开票的金额拆分和暂付金额等查账信息留在源码和 git 历史中；违反 AGENTS.md"敏感数据"一节（回归样例只用脱敏数据）。
- **证据**：文件头注释（`:14`–`:17`）说明这些用例对应"实测当时库里"的已报销发票备注情况；名称为真实格式的企业全称，备注是具体金额拆分，不像虚构样例；`tests/fixtures/` 和项目约定中未见这些名称作为虚构样例。
- **把握程度**：很可能（数据确在代码库中；"取自真实发票"依据注释与内容形态推断）。
- **建议优先级**：P1。与 R-GZ-20261012-01 同类，敏感业务数据进入代码库和远端；未造成数据损坏，不到 P0。
- **如何证明**：查看上述行；`git log -S'<名称>' --oneline -- app/tests/unit/batchReportNotes.test.ts` 查看引入提交。
- **修复方向**：当前文件换成虚构的供应商名称、备注和金额，测试需仍通过；不改写 git 历史。
- **处理决定**（用户，2026-10-12）：同 R-GZ-20261012-01，只替换当前文件为虚构数据，不改写 git 历史。
- **状态**：已修复（提交 `5375699`，2026-10-13）。供应商名称、备注原文、金额、发票号、批次号已换成明显虚构的值，用例与断言结构不变，单元测试 112 文件 / 877 用例全通过；文件头注释中的统计数字（151 / 18 张）按用户决定保留。git 历史中仍有原内容（按用户决定不改写）。
- **审查版本**：main / `a279d9f`；WIP / `cd9838e`

### R-GZ-20261012-03：报账导入表测试只做源码字符串断言，缺少写文件与重名加 (n) 的行为测试

- **类型**：测试缺口
- **模块**：B17 报账批次（报账导入表落盘与复用）
- **位置**：`app/tests/unit/reimbursementImportFile.test.ts`（随 B 组于 `2101277` 合入 `main`）
- **触发条件**：B 组合入后，若 `getUniqueReimbursementExportPath` / `getUniqueDataOutputPath` 的行为被改坏（例如重名时又覆盖），而源码字符串没变，测试仍为绿。
- **影响**：「数据输出」不覆盖的规则在报账导入表上只有字符串层面的保护，覆盖上一份导入表或复用错文件时不会被测试发现。
- **证据**：该测试三条用例都是 `readFileSync` 读源码后 `toContain` / `not.toContain` / `toMatch`，没有调用 `writeImportWorkbook` 写文件，也没有构造同名文件验证 `(n)` 后缀。与 AGENTS.md 工作流程 B"验证外部可观察行为"的要求有差距。
- **把握程度**：确定
- **建议优先级**：P3。B 组代码本身逻辑正确，缺的是防回归的行为测试，不影响当前业务。
- **如何证明**：把 `getUniqueReimbursementExportPath` 改回固定 `path.join` 返回同名路径，现有测试仍会通过。
- **修复方向**：补一个在临时目录真实调用 `writeImportWorkbook` 两次（同批次号）的用例，断言生成两个文件、第二个带 `(n)` 且第一个未被覆盖；`ensureBatchImportFile` 在 `import_path` 缺失时重新生成而不拾取目录中同名文件。
- **状态**：待确认
- **审查版本**：WIP / `cd9838e`；合入后 main / `2101277`（测试内容未变，缺口仍在）

### R-GZ-20261013-01：复核为 warning 时摘要仍写"自动复核未通过"，与页面状态和推送放行矛盾

- **类型**：缺陷（文案与状态不一致）
- **模块**：B12 凭证表与对账（自动复核摘要）
- **位置**：`app/src/main/services/monthly-payroll/monthlyPayrollReconciliation.ts:131`–`:133`
- **触发条件**：复核只有提醒、没有错误（总状态 `warning`），例如个税文件里有不在在职工资表的临时人员。
- **影响**：摘要显示"自动复核未通过：发现 0 项错误、1 项提醒"。C 组合入后，同一条记录的摘要已不标红、推送也照常放行，文案却说"未通过"，用户会误以为必须处理才能推送。
- **证据**：`summary` 只区分 `passed` 与其他，`warning` 落入"未通过"分支；C 组后 `MonthlyPayrollPage.vue` 只对 `failed` 加红色、`assertMonthlyPayrollRunPushable` 放行 `warning`。
- **把握程度**：确定
- **建议优先级**：P2。局部文案与业务状态矛盾，有替代判断途径（复核标签显示"有提醒"），不影响数据和推送结果。
- **如何证明**：用含临时人员个税的测试数据生成报账，看摘要文字与标签、推送是否一致。
- **修复方向**：为 `warning` 单独给出摘要文案（例如"自动复核通过，有 N 项提醒"），并补对应断言；属于改文案，不改状态判定。
- **状态**：待确认
- **审查版本**：main / `41c6ac3`

### R-GZ-20261013-02：复核为 warning 的月份不沿用上次结果，每次都重新生成文件

- **类型**：缺陷（行为不一致 / 多余重算）
- **模块**：B10 月度工资报账生成 A（`monthlyPayroll.ts` 沿用上次结果的判断）
- **位置**：`app/src/main/services/monthly-payroll/monthlyPayroll.ts:826`
- **触发条件**：同一月份、同一数据源、报表指纹不变，上次复核为 `warning`，再次生成。
- **影响**："本次报表内容无变化，沿用上次输出结果"只认 `passed`，`warning` 月份每次都重新生成文件。不影响推送放行与数据正确性，只是多余重算、多出文件和记录。
- **证据**：条件为 `previousRun?.reportSnapshot?.reconciliation?.status === 'passed'`，与生成侧（只拦 `failed`）和推送侧（放行 `passed` / `warning`）口径不一致。
- **把握程度**：确定（代码路径）；实际多出的文件与记录数量未核实。
- **建议优先级**：P3。不影响业务结果的技术债；按维护规范不得为此冒险改动核心逻辑。
- **如何证明**：用含临时人员个税的测试数据连续生成两次，观察第二次是否提示"沿用上次输出结果"。
- **修复方向**：评估沿用条件是否放宽为 `passed` 或 `warning`；重新生成是否会产生新的报账记录、是否影响推送状态需一并确认后再改。
- **状态**：待确认
- **审查版本**：main / `41c6ac3`

## B01 月结 / 反月结（2026-10-13）

审查版本：`main` / `f04b051`，工作区干净，`app/package.json` 版本 2.6.51。只读审查。
基线：`typecheck` 0 错误；`test` 113 文件 / 882 用例全通过；`test:local-master-cycle` 2 文件 / 20 用例全通过。

### 链路

- **月结**：工资报账页「月结」（`MonthlyPayrollPage.vue:2450`，`canArchiveRun`：未归档、未过期、社保已补齐）→ `monthly-payroll:archive-run`（`printAndRunsIpc.ts:125`，`withSyncBusy` 只挡自动同步；权限 `payroll.manage`）→ `archiveMonthlyPayrollRun`（`monthlyPayrollRuns.ts:437`）：
  1. 关卡：本条已归档 / 同月已有归档直接返回（448–469）；取同月最新未过期记录，无则"已过期"（471–478）；社保未补齐拒绝（480–483）；三张表期间检查，混月拒绝，`empty` / `from` / `to` 三态（487–488）。
  2. **结转**：`saveAutomaticMonthCloseHistory`（`localSalarySnapshot.ts:161`）→ `savePeriod(..., 'local', sealed)`（经 `assertHistoryPeriodWritable`）。写 `history_salary_periods` / `history_salary_records`，自带事务。已封存时：未推进则指纹比对（170–186），已推进则直接沿用；已推进但没有历史则拒绝（200–205）。
  3. 写 `operation_batches`（meta 含 `automaticHistory.enabled`）、`record_change_logs`（action `archive`）；删过期记录的生成文件（`file_operation_logs`）。
  4. **归档**：10 类文件逐个 `moveArchiveFile` 到 `工资数据\YYYY-MM`，每个文件写 `move-to-archive` 日志；重跑按日志沿用落点（532–570）。
  5. **推进**（仅 `from` 态，一个事务）：清零补发 / 补扣并重算三张表（`clearMonthCloseAdjustmentFields`，日志 action `update`）→ 改 业务年度 / 月份（`advanceMonthCloseWorksheetPeriods`，日志 action `period-advance`）（618–627）。
  6. 写清单 JSON；更新 `monthly_payroll_runs`（archived_at / archive_dir / archive_manifest / 路径 / report_snapshot），清掉同月过期记录的路径（629–703）。
- **反月结**：页面「反月结」只在 `row.archiveDir` 存在时显示（`MonthlyPayrollPage.vue:2443`）→ `monthly-payroll:cancel-month-close` → `cancelMonthlyPayrollMonthClose`（718）：关卡 `assertMonthCloseCanBeReversed`（1730；需要有 `period-advance` 日志，逐行按 `id` 比对非 md_ 字段，行数也比对），事务内依次恢复期间、恢复补发补扣并重算、复制回源文件、`archiveBatchManagesAutomaticHistory` 为真时删除该月 local 历史、解除所有同月记录的归档；提交后再删归档文件。
- **重跑**：同一入口。按三张表状态分支：`from` + 已封存 → 指纹比对；`to` → 不再推进、只补文件与记录；`to` + 无历史 → 拒绝。选批次用 `latestArchiveOperationBatch`（优先带 `period-advance` 的批次）。
- **出口**：历史工资页、工资条打印等读 `history_salary_*`；工资报账页 / 生成流程读 `monthly_payroll_runs.archived_at`（"已月结不能再生成"）；三张表的期间供下月生成与导入护栏使用；`工资数据\YYYY-MM` 归档文件；全量备份。
- **同步**：三张表、`history_salary_*`、`monthly_payroll_runs`、`operation_batches` / `record_change_logs` / `file_operation_logs` 都登记为 `sync`；但 `monthly_payroll_runs` 的 `archive_manifest`、`archive_dir` 和所有 `*_path` 列是本机列（`columnPolicy.ts:22–33`、`54–62`），各表的整数 `id` 也不随同步（`syncEngine.ts:317`），归档文件本身不过机器。接收端收到工资变更后会把本机未归档、指纹不符的报表标过期，标记时关闭了变更采集，不会回传（`syncSalaryInvalidation.ts`、`syncEngine.ts:521–522`）。

### 规则对照

| 规则 | 结论 | 说明 |
|---|---|---|
| Monthly Close 1：结转 → 归档 → 推进 | 遵守 | 代码顺序 490 → 557 → 621；推进与清零补发补扣在同一事务。中途失败的重跑：文件日志失败、重算失败、清单失败、解除月结保存失败都有测试。指纹不一致后**无法恢复**，见 R-GZ-20261013-03。 |
| Monthly Close 1：重跑指纹比对能挡住"封存后又改过" | 遵守 | 指纹覆盖本月全部行的全部业务字段、行数和证件号码（`localReconcileState.ts:58`），数值同值异写不误报；`to` 态不比对（数据已在下月，属正常）。比对分支没有服务级测试，见 -07。 |
| Monthly Close 1：`enabled` 保留在批次 meta；反月结不碰 `enabled: false` | 遵守 | meta 写入 516–521；判断 2073–2085；选批次优先带推进日志的那一批，`false` 的老批次不会删历史。没有测试，见 -07。补充（未报）：判断只看 `enabled`，不看 `created`，所以反月结也会删掉"月结时已存在、并非本次创建"的 local 封存快照。这样设计是对的（重跑批次的 `created` 本来就是 false）；唯一例外是 2026-09-06 前手动"月结快照"按钮生成、到升级时仍未月结的月份，该时间窗已过，未报。 |
| Monthly Close 2：三张表只放当月 | 遵守 | 月结要求三张表全部在本月（`from`）或全部已推进（`to`），混月与空表拒绝；工资表模式下三张表为空也不能月结，与 `docs/已实施-工资本地主本改造.md` 十一.6 一致，属已确认口径。 |
| Monthly Close 3 / Salary Import 8 | 遵守 | 月结、反月结不经过导入；推进是原地改期间。反月结前有新增、删除、修改都拒绝（有测试）。 |
| Monthly Close 4：封存只读；local 不被一体化覆盖 | 遵守（本批范围内） | 月结只写 `local` + 封存，经门禁；本月原为未封存 integrated 时被覆盖，属预期。反月结用 DELETE 直接删 local 期间，不经写入门禁，属设计；若该月原先是 integrated 回补数据，反月结后该月历史为空，需要重新回补（未报，影响小）。一体化回补 / 文件导入路径属 B03。 |
| 回滚说明：数据随同步扩散 | 部分无法确认 | 月结、反月结的结果完整过机器；反月结只能在月结机做，见 -05。两机各自写同月历史时 `UNIQUE(unit_key, year, month)` 的撞车属 B03 / B04，未展开。 |

### R-GZ-20261013-03：月结中途失败后三张表又被改动，重跑被拒，提示的两条出路都走不通

- **类型**：缺陷
- **模块**：B01 月结 / 反月结
- **位置**：
  - `app/src/main/services/localSalarySnapshot.ts:170`–`:185`（指纹不一致时的拒绝与提示文字）
  - `app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts:490`（先封存历史），`:557`–`:570`、`:618`–`:627`（之后才搬文件、推进，任何一步失败都留下"已封存、未推进"）
  - `app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts:1733`–`:1737`（反月结要求有月结批次和 `period-advance` 日志）
  - `app/src/renderer/src/components/MonthlyPayrollPage.vue:2443`（反月结按钮只在已归档时显示）
  - `app/src/main/ipc/handlers/historySalaryIpc.ts:16`–`:23`（历史工资只有"清空全部"，没有按月删除）
- **触发条件**：月结在封存历史之后、推进之前失败。最常见的是源工资表或导入文件正在 Excel 里打开，搬文件失败；另外还有归档目录无法创建、重算报错等。失败后用户在重跑前改了三张表的任何业务值，例如换了个税 / 社保文件重新生成报表（生成会把个税写回在职工资），或手工修正一行。
- **影响**：重跑月结被拒，提示"请先取消该月月结记录或删除该月本地历史后，再重新月结"。但这两条都做不到：
  - 反月结在页面上不出现（记录未归档）；后端也会因为"缺少工资月份推进快照"拒绝；删除这条报账记录也不会动历史。
  - 历史工资页没有按月删除，唯一能删的是「清空全部」，会连其他所有月份的本地封存档案一起删掉。按 `historySalary.ts:186` 的注释，这些档案没有第二个来源。

  结果是这个月无法月结，用户只能把三张表一分不差地改回去、从备份恢复，或者清空全部历史。
- **证据**：代码路径如上。`monthlyPayrollLifecyclePersistence.test.ts:134`–`:143` 已证明"文件日志失败后历史已封存（3 行）、月份仍为 8"这个中间态真实存在，只是测试在重跑前没有改表。反证：①拒绝本身是对的（防止用旧快照封存新数据），问题只在没有出路和提示不实；②查了 IPC 和页面，没有其他能删除单月 local 封存历史的入口；③「回收站恢复批次」能否把"清空全部"再恢复回来，本次未核实，所以"清空全部"是否算可逆记为无法确认。
- **把握程度**：确定（被拒且无出路）；"用户在失败后会去改表"是推断，属常见操作。
- **建议优先级**：P2。不丢数据，但当月月结被卡死，唯一的软件内出路是破坏性操作。
- **如何证明**：在 `monthlyPayrollLifecyclePersistence` 的测试环境里：`failLog = 2` 让 `archiveMonthlyPayrollRun(1)` 失败；改一行 `在职工资` 的业务字段；再次月结，断言被拒；再调 `cancelMonthlyPayrollMonthClose(1)`，断言以"缺少工资月份推进快照"被拒。
- **修复方向**：需要业务决定。一种做法是给"已封存、未推进、对应记录未归档"的中间态提供一个专门的、带日志和快照的撤销动作，或允许在这种状态下用当前数据重新结转；另一种做法是只修正提示文字，如实告诉用户怎么办。两种都涉及月结流程或历史封存规则，需人工确认。
- **状态**：待确认
- **审查版本**：main / `f04b051`

### R-GZ-20261013-04：归档搬文件"复制成功、删源失败"时留下无记录的重复件

- **类型**：缺陷
- **模块**：B01 月结 / 反月结
- **位置**：`app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts:1468`–`:1473`（`moveArchiveFile`：rename 失败后改为 copyFile + unlink），`:1474`–`:1482`（日志在其后才写）
- **触发条件**：Windows 下源文件被占用，例如工资表在 Excel 里打开。这时 rename 失败，copyFile 能成功（共享读），unlink 失败（EBUSY / EPERM），异常抛出时还没写 `move-to-archive` 日志。用户关掉 Excel 后重跑。
- **影响**：第一次复制的件留在 `工资数据\YYYY-MM`，不在清单、没有日志；重跑时源文件仍在，会另存为 `_2`。归档目录里多出一份同名重复件；反月结只删清单内的文件，这份留下，目录也删不掉。不影响数据和金额。
- **证据**：重跑时 `existsSync(sourcePath)` 为真，走 `uniqueArchivePath` 生成新名（1460–1467）；`findCompletedArchiveTarget` 只认有日志的落点。反证：1483–1491 的回退只处理"日志写失败"，不处理"unlink 失败"；`monthlyPayrollArchiveRecovery` 测试模拟的是日志失败，不是删除失败。
- **把握程度**：很可能（"Excel 打开时 rename 失败、复制成功"是 Windows 的常见行为，本次未实测）
- **建议优先级**：P3。只多一个文件，可人工删除。
- **如何证明**：mock `unlink` 对源文件抛 EBUSY、`rename` 抛 EXDEV，月结失败后恢复 mock 再重跑，断言归档目录只有一份该文件。
- **修复方向**：unlink 失败时删掉刚复制的目标件再抛错（与日志失败时的回退对称）。
- **状态**：待确认
- **审查版本**：main / `f04b051`

### R-GZ-20261013-05：反月结只能在执行月结的那台机器上做，另一台没有入口也没有说明

- **类型**：口径疑问（兼文档缺口）
- **模块**：B01 月结 / 反月结（同步一致性）
- **位置**：
  - `app/src/shared/sync/columnPolicy.ts:22`–`:33`、`:54`–`:62`（`archive_dir`、`archive_manifest`、各 `*_path` 不同步）
  - `app/src/renderer/src/components/MonthlyPayrollPage.vue:2443`（反月结按钮依赖 `archiveDir`）；`app/src/renderer/src/integration/monthlyRunLifecycle.ts:10`（已归档时月结按钮也禁用）
  - `app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts:1748`、`:1798`、`:1952`（反月结按本机整数 `id` 对行；`id` 不随同步，见 `app/src/main/services/sync/syncEngine.ts:317`）
- **触发条件**：A 机月结并同步到 B 机后，需要在 B 机反月结。例如月结的是 A，但 A 不在手边，或 A 已重装。
- **影响**：B 机上该月显示"已月结"（`archived_at` 同步过来了），但没有反月结按钮，也没有任何提示说要去 A 机操作。就算绕过界面调用通道，`record_change_logs` 里的 `id` 是 A 机的行号，B 机按 `id` 找行，几乎必然对不上，会被拒并提示"在月结后已被修改"，这个说法不实。A 机反月结的结果同步到 B 机时是一致的，无数据问题。
- **证据**：B 机的 `archive_dir` 为空，所以按钮条件为假。同步引擎不搬整数主键，`record_change_logs` 只有声明的外键 `batch_id` 按 sync_uid 映射，`before_values` JSON 中的 `id` 不映射。反证：两台机器的行 `id` 恰好完全一致时（例如插入顺序相同）能通过，并且只会对上业务字段完全相同的行，不会改错行，所以不是数据安全问题。另外源文件和归档文件只在 A 机，从设计上看反月结本来就应在 A 机做。`docs/已实施-工资本地主本改造.md` 九节、`docs/操作手册-草稿.md` 都没有写明这一点。
- **把握程度**：确定（代码路径）
- **建议优先级**：P3。有替代办法（回 A 机操作），不影响数据。
- **如何证明**：用两份库模拟一次月结并同步后，在 B 机打开该月记录，看按钮；或在测试里改动 `id` 后调用 `cancelMonthlyPayrollMonthClose`，断言被拒及其提示。
- **修复方向**：由用户决定"反月结只在月结机做"是否就是口径。是的话，在 B 机已月结记录上提示"请在执行月结的电脑上反月结"，并写进操作手册；不是的话，属于功能调整，需另议。
- **处理决定**（用户，2026-10-13）：口径确认——反月结只在执行月结的那台机器上做。B 机无反月结入口属于符合口径的行为，不是缺陷。是否在 B 机加提示、写进操作手册，以及同步到 AGENTS.md，另行决定（审查会话只能写本文件）。
- **状态**：待确认（口径已确认；提示与文档待定）
- **审查版本**：main / `f04b051`

### R-GZ-20261013-06：月结 / 反月结与导入监控之间没有互斥

- **类型**：潜在风险
- **模块**：B01 月结 / 反月结（与 B08 导入监控交界）
- **位置**：`app/src/main/ipc/handlers/printAndRunsIpc.ts:125`–`:134`（`withSyncBusy` 只供自动同步判断）；`app/src/main/services/excelImportWatcher.ts:177`–`:185`（导入只标记忙，不检查月结是否在进行）；`app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts:490`–`:621`（结转与推进之间隔着逐个搬文件）
- **触发条件**：月结正在搬文件时（结转已完成、推进未开始），导入目录恰好落进一份当月的一体化工资明细，其中有三张表里还没有的人员（只增不改会插入新行）。
- **影响**：新行带着本月期间被一并推进到下月，但历史快照里没有这些人，本月历史档案就不完整。之后反月结也会因行数不符被拒。如果导入正好落在推进事务内，还可能因同一连接嵌套 `BEGIN` 报错，或把导入的写入混进月结事务。
- **证据**：两条路径都异步运行在同一个数据库连接上，代码中没有共享锁。反证：时间窗只有几秒，需要用户同时往导入目录放文件；导入护栏只看期间，不挡这种情况。没有实测。
- **把握程度**：怀疑
- **建议优先级**：P3。概率低，但一旦发生，本月历史会悄悄缺人。
- **如何证明**：在测试中让 `moveArchiveFile` 等待一个 Promise，期间调用三张表的导入写入一行同期间新人员，放行后断言历史行数与推进后的行数不一致。
- **修复方向**：月结、反月结运行期间，让导入监控推迟本轮（与自动同步同一套忙标记，但导入侧需要检查）。
- **状态**：待确认
- **审查版本**：main / `f04b051`

### R-GZ-20261013-07：月结重跑的三条拒绝分支和 enabled:false 分支没有服务级测试

- **类型**：测试缺口
- **模块**：B01 月结 / 反月结
- **位置**：`app/src/main/services/localSalarySnapshot.ts:180`–`:185`（已封存但指纹不一致）、`:200`–`:205`（已推进但没有历史）、`:207`–`:211`（已有非本地封存历史）；`app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts:763`–`:766`、`:2073`–`:2085`（`enabled: false` 时反月结保留历史）
- **触发条件**：以后改动月结或历史写入时，把上述任一分支改坏。
- **影响**：这几条正是 AGENTS.md Monthly Close 1 点名的保护（"mismatch is refused rather than silently overwritten"、"never touch those"），目前只有纯函数测试（`localReconcileState`、`payrollPeriod`）守着，被改坏时 `test:local-master-cycle` 仍会是绿的。
- **证据**：在 `app/tests` 中搜索这几条的提示文字和 `automaticHistory` / `enabled: false`，没有命中；`monthlyPayrollLifecyclePersistence.test.ts` 的重跑用例都没有在中断后改表。
- **把握程度**：确定
- **建议优先级**：P3。现有代码逻辑正确，缺的是防回归。
- **如何证明**：把 `localSalarySnapshot.ts:180` 的条件改为恒假，现有测试仍全部通过。
- **修复方向**：在 `monthlyPayrollLifecyclePersistence` 的测试环境里补四个用例：中断后改表再重跑被拒且历史不变；手工推进期间、删掉历史后重跑被拒；预置 integrated 封存期间后月结被拒；预置 meta `enabled: false` 的推进批次后反月结，历史保留。
- **状态**：待确认
- **审查版本**：main / `f04b051`

### 范围外线索（未展开）

- B03：`app/src/main/services/historySalary.ts:284` 的提示"请先在历史工资页删除该月快照"，同样指向一个不存在的按月删除入口。
- B03 / B04：两台机器各自为同一月写入历史期间（各自回补，或一台回补、一台月结），且之前没有同步时，`history_salary_periods` 的 `UNIQUE(unit_key, year, month)` 会让整个同步包撞车回滚。
- B13：已月结记录在另一台机器上没有文件，依赖「重出导入文件」，其正确性归 B13。
