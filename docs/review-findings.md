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
| B02 | 一体化三张工资表写入与初始化（自动导入、手动导入、期间护栏、在职/退休换表拦截、初始化、导入回滚） | 高 | 10 文件 / ~3.3k | Salary Import 4、8；回滚说明（清空本表） | 已审（2026-10-13，`1d1facd`） |
| B03 | 历史工资档案（回补、文件导入、重新同步本月、清空） | 高 | 7 文件 / ~1.8k | Monthly Close 4（封存只读、local 不被覆盖）、6 | 已审（2026-10-13，`24c45f9`） |
| B04 | 两机同步 A：同步引擎与同步包 | 高 | 7 文件 / ~2.4k | Unified Sync 1–5；Clean-Build 1、6 | 已审（2026-10-13，`9ea294e`） |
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
| R-GZ-20261013-08 | 调资、调整房补、乡镇核对、转退休、回收站恢复改了三张表却不让本月报表过期，调整可能永远到不了一体化 | 缺陷 | P1 | 确定（代码路径） | 待确认（保持 P1；临时：生成后调整须重新生成再推送；修复方案需确认） |
| R-GZ-20261013-09 | 「撤销上次写入」按本机整数 id 找行，在另一台机器上可能改到别人 | 缺陷 | P2 | 很可能 | 待确认（临时：只在写入机撤销；修复轮处理） |
| R-GZ-20261013-10 | 工资工作表的「Excel 导入」对话框自 2.4.0 起没有打开入口，手动导入和导入回滚成了死代码 | 死代码 | P3 | 确定 | 待确认（用户决定删除；修复轮独立任务，删除清单需确认） |
| R-GZ-20261013-11 | 期间护栏放行"比三张表当前月更晚"的文件，未月结时会把新人以下月期间插进来 | 潜在风险 | P3 | 很可能 | 待确认（修复轮出方案，需用户确认） |
| R-GZ-20261013-12 | 初始化的"三张表为空"检查与清空之间没有互斥，期间落库的数据会被清掉 | 潜在风险 | P3 | 怀疑 | 待确认 |
| R-GZ-20261013-13 | "空表全量、非空只增不改"只有纯函数测试，真实导入路径上的过滤和计数失败兜底没有测试 | 测试缺口 | P2 | 确定 | 待确认（用户同意 P2；修复轮补测试） |
| R-GZ-20261013-14 | 五险一金更新在在职工资为空时按电脑日期写业务月份，不按三张表当前期间 | 缺陷 | P3 | 很可能 | 待确认 |
| R-GZ-20261013-15 | 回补、重新同步、文件导入都是"整月替换"，只导入一类工资文件会删掉该月其他类别的历史，且不留快照 | 缺陷 | P1 | 确定（代码路径） | 待确认（用户上调为 P1：在职、退休是分开的两个文件；2025-12 实查未缺失、来源未确认，修复轮先写测试证明，证明不了降级或误报；临时：每次导入历史后检查该月在职和退休是否都在） |
| R-GZ-20261013-16 | 两台机器各自为同一月新建历史期间后同步，整包回滚且每次重试都失败，提示的出路不存在 | 缺陷 | P2 | 确定（代码路径） | 待确认 |
| R-GZ-20261013-17 | 两台机器并发改写同一月，同步后该月明细两份并存，本地封存月混入一体化行 | 缺陷 | P2 | 很可能 | 待确认 |
| R-GZ-20261013-18 | 文件导入多个月时遇到已月结的月份会中途报错、留下一半；"删除该月快照"入口不存在 | 缺陷 | P3 | 确定 | 待确认 |
| R-GZ-20261013-19 | 历史档案写入门禁只有纯函数测试，回补、重新同步、文件导入、清空与恢复的真实路径都没有测试 | 测试缺口 | P3 | 确定 | 待确认 |
| R-GZ-20261013-20 | 一条变更应用失败会让该方向此后所有同步包都失败，没有作废出口；在发送端撤销也解不开 | 缺陷 | P2 | 确定（代码路径） | 待确认 |
| R-GZ-20261013-21 | 回收站恢复在两台机器之间不成立：原机恢复对方每行一个冲突；对方机恢复按原机整数 id 对行 | 缺陷 | P2 | 确定（原机部分）/ 怀疑（挂错月份） | 待确认 |
| R-GZ-20261013-22 | 在另一台机器上「撤销退休」按原机整数 id 删除退休工资行，可能删掉别人并同步回原机 | 缺陷 | P1 | 很可能 | 待确认 |
| R-GZ-20261013-23 | 「字段结构」新加的字段只在本机建列，另一台增量同步时静默丢掉这一列的值 | 缺陷 | P2 | 确定（代码路径） | 待确认 |
| R-GZ-20261013-24 | 发票疑似重复标记 dup_warning_id 存本机行号并原样同步，另一台提示的记录编号错误 | 缺陷 | P3 | 确定 | 待确认 |
| R-GZ-20261013-25 | 同步包没有体积控制：未确认时每轮生成全量超集包、变更日志永久留副本、超 512 MB 整轮中止 | 潜在风险 | P3 | 确定（机制）/ 怀疑（是否达到上限） | 待确认 |
| R-GZ-20261013-26 | 同步引擎的失败路径没有测试：失败包重试、撞唯一键、增量缺列、版本不一致隔离、删后重插 | 测试缺口 | P3 | 确定 | 待确认 |

---

## 审查批次记录

| 日期 | 范围 | 审查版本 | 发现数 |
|---|---|---|---|
| 2026-10-13 | B01 月结 / 反月结 | main / `f04b051` | 5（P2 1，P3 4） |
| 2026-10-13 | B02 三张工资表写入与初始化 | main / `1d1facd` | 7（P1 1，P2 2，P3 4） |
| 2026-10-13 | B03 历史工资档案 | main / `24c45f9` | 5（P2 3，P3 2；分拣后 -15 上调为 P1） |
| 2026-10-13 | B04 两机同步 A：同步引擎与同步包 | main / `9ea294e` | 7（P1 1，P2 3，P3 3） |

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

## B02 三张工资表写入与初始化（2026-10-13）

审查版本：`main` / `1d1facd`，工作区干净，`app/package.json` 版本 2.6.51。只读审查。
基线：`typecheck` 0 错误；`test` 113 文件 / 882 用例全通过；`test:local-master-cycle` 2 文件 / 20 用例全通过。

### 链路：所有写入三张表的路径

路径相对 `app/src/main/services`。"失效"指把本月未归档报表标为过期（`invalidateWorksheetPayrollRuns` 或 `markIntegratedPeriodRunsOutdated`）。

| 路径 | 入口 | 写入方式 | 经过的关卡 | 失效 / 留痕 | 测试 |
|---|---|---|---|---|---|
| 导入监控自动入库 | 导入目录文件 → `excelImportWatcher.ts:209` → `commitExcelImport(..., { integratedAutoConfirm: true })` | 新增（非空表过滤掉 update，`excelImport.ts:540`–`:543`） | 期间护栏 `excelImport.ts:313`–`:317`；换表拦截 `:319`–`:323`；缺证件号码整份拒绝 `:546`；`importQueue` 串行 `:251`–`:264`；一个事务 `:579`–`:659` | 失效：落库后标本期过期（`:335`、`:369`），在事务外、失败只打日志（`:373`–`:381`）；留痕：`import_batches` / `import_batch_rows` | 只有纯函数测试，见 -13 |
| 手动导入 | `import:preview` / `import:commit`（`worksheetDataIpc.ts:174`–`:186`） | 同上 | 只有换表拦截、缺键拒绝；**无期间护栏**；**无失效** | 同上 | 无；**界面入口已不存在**，见 -10 |
| 导入批次回滚 | `import:rollback-batch`（`syncReportsIpc.ts:77`）→ `rollbackImportBatch`（`excelImport.ts:1145`） | 删除本批新增行；还原更新行 | 无期间检查 | 操作批次 `import.rollback` + `delete` 快照（进回收站）；**无失效** | 无；界面入口已不存在，见 -10 |
| 初始化工资数据 | 一体化页 / 工作表「从一体化重新初始化」→ `integrated-salary:initialize` → `initializeIntegratedSalaryData`（`integratedSalaryInitialization.ts:31`） | 清空 + 新增（走 `commitExcelImport`，带期间护栏） | 三张表全空（计数失败即停）`:42`–`:53`；无未月结报表 `:55`–`:62`；先全量备份 `:71` | 清空记 `wipe` 快照；失败自动还原并删掉快照（`:231`）；新增经导入路径失效 | `integratedSalaryInitializationGuard`（4 例，只测准入） |
| 清空本表 | 工作表「清空本表」→ `worksheet:clear` → `clearWorksheet`（`worksheetRecords.ts:207`） | 删除全部 | 无 | 操作批次 `worksheet.clear` + `clear` 快照（进回收站）；**有失效**（同事务） | `worksheetMutationPersistence` |
| 全部清空 | `system:wipe-all` → `wipeAllWorksheetData`（`worksheetRecords.ts:252`） | 删除全部 | 无 | `wipe` 快照进回收站；报账记录表一并清空 | `worksheetMutationPersistence`（1 例） |
| 回收站恢复 | `recycle-bin:restore-batch` → `restoreRecycleBinBatch`（`operationLog.ts:174`） | 按原 id 新增 | 原 id 或唯一索引（证件号码+工资批次编码，`db/connection.ts:768`–`:828`）冲突即跳过；**无期间检查** | 记 `restore`；**无失效** | 无 |
| 界面新增 / 修改 / 删除 / 批量删 / 批量改值 | `worksheet:create-record` / `update-record` / `delete-record(s)` | 新增 / 修改 / 删除 | 修改时按公式重算应发、实发（`worksheetRecords.ts:81`–`:87`）；无期间检查 | **有失效**（同事务）；删除有快照；新增、修改**无逐格留痕** | `worksheetMutationPersistence` |
| 调资 | 在职工资「调资」→ `salary-brief:apply` → `applySalaryBrief`（`salaryBrief/salaryBriefAdjustment.ts:180`）→ `applyLoggedUpdates` | 修改 岗位工资 / 薪级工资 / 岗位津贴 / 生活补贴（只本地数据模式） | 写入前重新比对；只比 001 批次 | 带留痕、可撤销；**无失效、不重算应发实发**，见 -08；撤销见 -09 | `salaryBriefAdjustment`（不含失效、重算） |
| 调整房补 | 退休工资「调整房补」→ `retiree-housing:apply` → `applyRetireeHousing`（`housing-subsidy/newHousingSubsidy.ts:175`） | 修改 住房补贴 | 写入前重新比对 | 同上 | `newHousingSubsidy`（同上） |
| 乡镇补贴核对 | 乡镇补贴页 → `township-check:apply` → `applyTownshipCheck`（`township-allowance/townshipAllowanceCheck.ts:97`） | 修改 其他一、备注一（只本地数据模式） | 写入前重新比对 | 同上 | `townshipAllowanceCheck`（同上） |
| 在职转退休 / 撤销退休 | `worksheet:retire-active-employee`、`recycle-bin:revert-retirement`（`activeRetirementTransfer.ts:70`） | 在职删除 + 退休新增；撤销反向 | 计划校验 `canApply` | 操作批次 + 删除快照；**无失效** | 无（B09 盘点已记） |
| 五险一金更新回写 | 年度调整 `social-base:apply`（`annualAdjustment.ts:136`） | 在职工资为空：新增种子行（`annualAdjustmentHelpers.ts:2399`）；非空：修改社保字段并重算（`:2559`） | 种子只查在职工资为空；无期间护栏、无换表拦截 | 种子记导入批次；修改**无留痕、无失效**；种子期间见 -14 | 无（B15 已记） |
| 生成报表时重算 | 生成流程 → `applyTaxAndRecomputeIntegratedActive` / `recomputeIntegratedOtherLikeWorksheet`（`monthly-payroll/integratedPayroll.ts:172`、`:344`） | 修改个税、应发、实发 | 属 B11 | 生成本身产出新报表 | 属 B11 |
| 工资表模式回写 | 生成流程 → `applyIntegratedWriteBackPlan`（`integratedPayroll.ts:809`） | 修改 | 人工确认差异 | 记导入范围；无逐格留痕 | 属 B10 |
| 一致性审计回写 | `consistency-audit:apply`（`consistencyAudit.ts:404`） | 修改 姓名 / 单位 / 人员状态 | 只处理 warning 级 | 无留痕、无失效 | 属 B26 |
| 月结推进 / 反月结 | B01 | 修改期间、清零补发补扣 | 见 B01 | 见 B01 | 见 B01 |
| 同步接收 | `sync:run` → `applyIncomingChanges` | 按 `sync_uid` 新增 / 修改 / 删除 | 属 B04 | 接收端按指纹失效（`sync/syncSalaryInvalidation.ts`） | 属 B04 / B05 |
| 全量备份恢复 | `backup:restore-full` | 整库替换 | 属 B07 | — | 属 B07 |

**出口**：月度工资报表生成（读三张表）；推送前检查只看 `is_outdated` 和复核结果（`monthly-payroll/monthlyPayrollRuns.ts:887`–`:926`）；月结结转把三张表原样封存进历史（`localSalarySnapshot.ts:161`）；在职 / 退休房补变动文件拿本月三张表与上月封存比（`monthly-payroll/activeSalaryChangeFile.ts:23`）。

### 规则对照

| 规则 | 结论 | 说明 |
|---|---|---|
| Salary Import 4：一体化明细直接入库，不扣留为专项文件；"成功 0 行"必须说明原因 | 遵守（现役路径） | 监控器先判专项文件（`excelImportWatcher.ts:195`），再直接入库；全部跳过时消息写明"新增 0 行，跳过已存在 N 行"及整体替换办法（`describeAppendOnlyResult`）；无期间的空文件被护栏拒绝。已失去入口的手动导入对话框只显示"导入完成：0 行"，见 -10。 |
| Salary Import 5：按 工资类别名称 等内容推断目标表 | 无法确认 | 推断逻辑在 `worksheetInference.ts`，属 B08，本批未审。 |
| Salary Import 6：其他工资是退休工资按 备注一 拆出的 | 遵守 | 拆分规则 非空→其他工资、空→退休工资，覆盖所有行（`worksheetInference.ts:136`–`:143`）；导入时按行分组分别写入。补充（未单报）：两组分开提交，后一组失败时前一组已落库，且这时不会执行失效标记（`excelImport.ts:348`–`:369`），已并入 -08。 |
| Salary Import 7：文件名别名只是候选 | 遵守 | `fileNameAliases` 为空数组（`worksheetInference.ts:37`）。 |
| Salary Import 8：空表全量、非空只增不改 | 遵守（所有导入路径） | 唯一的导入写入点是 `insertRowsAsBatch`，非空时过滤掉 update（`excelImport.ts:540`–`:543`）；三张表另有唯一索引（证件号码+工资批次编码）兜底。初始化走同一函数；五险一金种子只在在职工资为空时写。只有纯函数测试，见 -13。 |
| Salary Import 8：计数失败按非空处理 | 遵守 | 导入：失败时 `existing = 1`（`excelImport.ts:1284`–`:1293`）；初始化：失败即停（`integratedSalaryInitialization.ts:273`–`:275`，有测试）；五险一金种子：计数失败直接抛错，不写。没有路径把计数失败当成空表。 |
| Salary Import 8：整体替换先清空本表，破坏性一步单独承担 | 遵守 | 导入不删不改已有行。删除全部行的入口有四个：清空本表、全部清空、初始化（只在全空时）、导入回滚（只删本批新增）；都写操作批次和删除快照，都能在回收站恢复。恢复按原 id 和唯一索引跳过冲突行，不覆盖现有行；恢复不检查期间、不使报表过期（见 -08）。初始化失败时会删掉自己的快照，见 -12。 |
| Salary Import 8：期间护栏（单一期间、不早于表内最新、不晚于下一自然月） | 部分遵守 | 覆盖导入监控和初始化两个现役自动入口；手动导入（已无界面）和五险一金种子不经过护栏。护栏放行"晚于三张表当前月"的文件，见 -11。 |
| Salary Import 8：直接导入后标记本期报表过期 + needs-repush | 遵守（有缺口） | 有标记，但在事务外、失败只打日志；且标记用的是另一份 UPDATE，与 `invalidateWorksheetPayrollRuns.ts:13`–`:15` 注释"只有一份"不符。并入 -08。 |
| Monthly Close 2：三张表只放当月 | 部分违反 | 导入护栏、回收站恢复、五险一金种子三处都可能写进别的月份（-11、-14；恢复见规则 8 一行）。下游生成和月结都会拒绝混月（`payrollPeriod.ts:50`–`:75`、`:88`–`:98`），所以不会算错，但要人工删行。调资、调整房补、乡镇核对只改表内现有行，期间随行，遵守。 |
| Monthly Close 3：覆盖保护靠规则 8，不靠期间比较 | 遵守 | 导入匹配已有行只看证件号码+工资批次编码，不看期间（`excelImport.ts:1417`–`:1438`），与本条一致。 |

### R-GZ-20261013-08：调资、调整房补、乡镇核对、转退休、回收站恢复改了三张表却不让本月报表过期，调整可能永远到不了一体化

- **类型**：缺陷
- **模块**：B02 三张工资表写入（与 B13 推送、B14 工资调整交界）
- **位置**：
  - `app/src/main/services/loggedFieldUpdates.ts:31`–`:58`（`applyLoggedUpdates` 只改格子，不调失效，也不重算应发 / 实发）、`:98`–`:122`（撤销同样）
  - 调用方：`salaryBrief/salaryBriefAdjustment.ts:213`、`housing-subsidy/newHousingSubsidy.ts:188`、`township-allowance/townshipAllowanceCheck.ts:130`
  - `app/src/main/services/activeRetirementTransfer.ts:83`–`:145`（转退休）、`app/src/main/services/operationLog.ts:174`–`:247`（回收站恢复）、`app/src/main/services/annualAdjustmentHelpers.ts:2559`–`:2600`（五险一金修改）：都不调失效
  - `app/src/main/services/excelImport.ts:348`–`:354`、`:369`（拆分导入后一组失败时，前一组已落库但不会走到失效）；`:373`–`:381`（失效在事务外，失败只 `console.warn`）
  - 对照：`app/src/main/services/worksheetRecords.ts:55`、`:100`–`:102`、`:141`、`:186`、`:235` 在同一事务里失效，`worksheetMutationPersistence.test.ts` 还测了"失效失败则修改回滚"
  - `app/src/main/services/sync/syncSalaryInvalidation.ts:17`–`:18`：注释称"本地每一条写路径都调了 invalidateWorksheetPayrollRuns 或 markIntegratedPeriodRunsOutdated"，与上面不符
- **触发条件**：本地数据模式，本月报表已生成、未月结，然后执行调资、调整房补、乡镇补贴核对（或它们的撤销）、在职转退休、回收站恢复中的任意一项，之后没有手动重新生成就推送和月结。
- **影响**：以调资为例：
  1. 报表仍显示有效，推送前检查只看 `is_outdated`（`monthlyPayrollRuns.ts:900`），放行。推送出去的在职变动文件是调资前生成的，不含这个人的变动。
  2. 月结把调资后的三张表原样封存（`localSalarySnapshot.ts:161`）。由于格子是直接改的、没有重算，封存里这个人的岗位工资是新值，应发 / 实发仍是旧值，前后不一致。
  3. 下月生成时，在职变动文件拿本月和**已含新值的**上月封存比（`activeSalaryChangeFile.ts:23`），这个人没有变化，不出文件。

  结果是这次调资永远没有送进一体化，系统里也没有任何提示。调整房补走退休房补变动文件，同理。转退休、回收站恢复是人员增减，后果是报表少人或多人。
- **证据**：上述路径中搜索 `invalidateWorksheetPayrollRuns`、`markPayrollRunsOutdated`、`markIntegratedPeriodRunsOutdated`，均无调用（全 `main` 目录只有 `worksheetRecords.ts` 和 `excelImport.ts` 两处调用）。月结和推送都不比对 `salary_tables_fingerprint`，该指纹只在同步接收时读取（`syncSalaryInvalidation.ts:97`–`:110`）。反证：①三个调整功能的提示写着"生成月度报表时会对比上月封存，自动出变动文件"，暗示要重新生成，但没有强制，也没有把已有报表标过期；②生成时会重算应发实发并写回（`integratedPayroll.ts:172`、`:344`），所以只要重新生成，第 2 步的不一致会消失；③三个调整功能的测试都没有断言失效或重算。
- **把握程度**：确定（代码路径）；"用户生成后又调资且不重新生成"是推断，属正常操作顺序之一（复核发现问题再改）。
- **建议优先级**：P1。关键金额变动静默丢失、不会进入下游，且月结后无法从界面发现；不是数据损坏，不到 P0。
- **如何证明**：在 `monthlyPayrollLifecyclePersistence` 的测试环境里：生成一条本月报表；调用 `applySalaryBrief` 改一人岗位工资；断言该报表 `is_outdated` 仍为 0、`assertMonthlyPayrollRunPushable` 返回 ok；再月结，断言封存记录里该人岗位工资为新值、应发未变。
- **修复方向**：让 `applyLoggedUpdates` / 撤销、转退休、回收站恢复、五险一金修改在同一事务里调 `invalidateWorksheetPayrollRuns`，并在改金额格子时按公式重算应发实发（与 `updateRecord` 一致）；导入的失效改为在写入事务内、失败即整体失败。涉及多个模块和"三张表写入规则"，需人工确认。
- **处理决定**（用户，2026-10-13）：业务背景——平时调资都在生成报表之前做，正常流程不会触发；风险在生成报表后临时补做调整的情况。因为一旦发生就是静默且不可挽回的，保持 P1。临时要求：**生成报表后，凡做过调资、调整房补、乡镇核对、转退休，推送前必须重新生成报表。** 修复放到修复轮；届时先出方案，经用户确认后再改。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### R-GZ-20261013-09：「撤销上次写入」按本机整数 id 找行，在另一台机器上可能改到别人

- **类型**：缺陷
- **模块**：B02 三张工资表写入（带留痕写入，与 B14 交界）
- **位置**：`app/src/main/services/loggedFieldUpdates.ts:81`–`:88`（取最近一次未撤销的批次，不分机器）、`:110`–`:120`（按 `record_id` 取行，只比对改过的那几列，相等就写回旧值）；`record_change_logs.record_id` 不随同步映射（见 R-GZ-20261013-05 的证据：`syncEngine.ts:317`）
- **触发条件**：A 机做了调资（或调整房补、乡镇核对）并同步到 B 机，在 B 机点「撤销上次写入」。两台机器同一个人的行 `id` 不同（清空重导、各自导入、同步基线都会造成），而 B 机上恰好以 A 机那个 `id` 存在的行，被改的那几列刚好等于写入后的值。
- **影响**：B 机把另一个人的岗位工资 / 住房补贴 / 其他一改回成 A 机那个人的旧值，提示"已撤销 N 行"，真正该撤销的人没撤。错误随同步扩散回 A 机。调资常常只改一两项，标准金额（岗位工资、乡镇补贴标准）在同一单位里大量重复，"刚好相等"并不罕见。
- **证据**：`operation_batches`、`record_change_logs` 都是同步表（B01 链路），B 机能找到 A 机的批次；撤销的行定位只有 `WHERE id = ?`，没有核对证件号码或 `sync_uid`。反证：行不存在或值不等时会跳过（安全）；同一台机器上撤销是正确的。R-05 已确认"反月结只在月结机做"，但这里是另一个入口，界面上没有类似限制。另外撤销不检查批次 meta 里的 `period`：月结后再撤销，会把已封存月的调整从当前月改回去（相当于一次新的当月更正，记为口径疑问，不单报）。
- **把握程度**：很可能（代码路径确定；实际撞上的概率取决于两机 id 是否错开和金额是否相同，未实测）
- **建议优先级**：P2。会改错人的金额并同步扩散，但需要跨机器撤销这一前提，且撤销者通常会看到结果。
- **如何证明**：在测试中造两行（甲 id=1、乙 id=2，岗位工资相同），对甲写一条 `record_id=2` 的调资日志（模拟另一台机器的 id），调用 `revertLastSalaryBrief`，断言乙的岗位工资被改。
- **修复方向**：撤销时按 `before_values` 里的证件号码（或 `sync_uid`）再核对一次身份，对不上就跳过；或与反月结一样，限定只在写入的那台机器上撤销并给出提示。
- **处理决定**（用户，2026-10-13）：临时要求——「撤销上次写入」只在做那次写入的同一台机器上操作。修复放到修复轮。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### R-GZ-20261013-10：工资工作表的「Excel 导入」对话框自 2.4.0 起没有打开入口，手动导入和导入回滚成了死代码

- **类型**：死代码（兼文档不一致）
- **模块**：B02 三张工资表写入
- **位置**：
  - `app/src/renderer/src/App.vue:180`（`importDialogVisible` 只有初值 false）、`:1829`–`:1834`（对话框挂着但无人打开）；打开按钮在 `d349fa5`（2.4.0，2026-07-22）删除
  - `app/src/renderer/src/components/ImportDialog.vue`（整个组件）；报账模块两处同名引用 `@/components/ImportDialog.vue` 指向 `renderer/src/reimbursement/components/`（`app/vite.config.mts` 中 `@` 的别名），不是这一个
  - 仍注册的通道：`app/src/main/ipc/handlers/worksheetDataIpc.ts:167`–`:190`（`import:choose-file` / `preview` / `commit` / `list-batches`）、`app/src/main/ipc/handlers/syncReportsIpc.ts:77`（`import:rollback-batch`）
- **触发条件**：无（已无入口）。
- **影响**：本文件审查计划把 `import:preview` / `import:commit` / `import:rollback-batch` 列为 B02 入口，实际用户无法到达；用户也就没有"回滚导入批次"可用，误导入只能删行或清空本表。若以后有人重新接上这个对话框，下面这些潜伏问题会一起回来：①预览不按只增不改算差异（`excelImport.ts:238`），会提示"更新 N 行"，确认框写"系统将只更新变化字段"，实际提交时这些更新全被过滤（`ImportDialog.vue:96`–`:112`）；②成功提示只显示"导入完成：0 行"，不显示跳过原因（`ImportDialog.vue:113`），违反 Salary Import 4；③手动提交不经期间护栏、不标报表过期（`excelImport.ts:313`）；④回滚不标报表过期。
- **证据**：全仓库搜索 `importDialogVisible`，渲染端只有声明和 `v-model` 两处；`git log -S"importDialogVisible = true"` 指向 `d349fa5`。`commitExcelImport`、`previewExcelFile` 仍被导入监控和初始化在主进程内直接调用，不是死代码；死的是这条 IPC 入口和对话框。
- **把握程度**：确定
- **建议优先级**：P3。不影响现有业务；属清理项。
- **如何证明**：全局搜索 `importDialogVisible.value = true` 无结果；运行程序，工资工作表上找不到"导入"按钮。
- **修复方向**：由用户决定删除（对话框、上述 IPC 通道、preload 方法）还是重新接上；重新接上需先修掉上面四点。删除代码需人工确认，应作为独立任务。
- **处理决定**（用户，2026-10-13）：删除这个没有入口的 Excel 导入对话框及相关代码（IPC 通道、preload 方法等）。放到修复轮作为独立任务；删除前先列出完整清单，经用户确认后再删。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### R-GZ-20261013-11：期间护栏放行"比三张表当前月更晚"的文件，未月结时会把新人以下月期间插进来

- **类型**：潜在风险
- **模块**：B02 三张工资表写入（期间护栏）
- **位置**：`app/src/main/services/monthly-payroll/payrollPeriod.ts:112`–`:127`（只拦早于表内最新、晚于下一自然月）；`app/src/main/services/monthly-payroll/integratedAutoImportGuard.ts:37`；`app/src/main/services/excelImport.ts:1417`–`:1438`（找已有行只看证件号码+工资批次编码，不看期间）、`:540`–`:543`
- **触发条件**：三张表停在 9 月、尚未月结，一份 10 月的一体化工资明细落进导入目录（例如一体化那边先做了月结，或下载了下月数据）。文件期间 10 月 ≥ 表内 9 月、≤ 下一自然月，护栏放行。
- **影响**：只增不改把已有的人全部跳过，只把 10 月才有的新人以 10 月期间插进来，三张表变成 9 月 + 10 月混月。标过期的是 10 月报表（不存在），9 月报表不受影响。之后生成和月结都会以"三张工资表必须全部为 9 月数据"拒绝，需要人工找出并删掉这几行；删掉后这几个新人要等月结推进后重新导入。不会算错钱。
- **证据**：护栏注释写明上界放到下一自然月是为"月结后中转数据前滚"留口子（`integratedAutoImportGuard.ts:15`–`:16`），即设想的是表已推进到 10 月的情况；表还在 9 月时没有对应判断。反证：生成侧 `assertIntegratedTablePeriodStates`、月结侧 `decideMonthCloseWorksheetState` 都会拒绝混月，所以是"堵住后要人工清理"，不是静默算错。
- **把握程度**：很可能（代码路径确定；实际有多常见未核实）
- **建议优先级**：P3。下游有拦截，影响是返工。
- **如何证明**：调用 `decideIntegratedAutoImport([{ year: 2026, month: 10 }], { year: 2026, month: 9 }, { year: 2026, month: 11 })`，断言返回 `ok`；再在表内放一行 9 月数据、导入一份含新人的 10 月文件，断言表内出现 10 月行。
- **修复方向**：非空表时要求文件期间等于表内当前期间（`resolveCurrentSalaryPeriod()`），只在表为空时放行到下一自然月；改护栏属三张表写入规则改动，需人工确认。
- **处理决定**（用户，2026-10-13）：修复放到修复轮；届时先出方案，经用户确认后再改。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### R-GZ-20261013-12：初始化的"三张表为空"检查与清空之间没有互斥，期间落库的数据会被清掉

- **类型**：潜在风险
- **模块**：B02 初始化工资数据
- **位置**：`app/src/main/services/integratedSalaryInitialization.ts:42`–`:53`（计数检查）、`:69`–`:76`（之后才暂存文件、取快照、做全量备份、清空）、`:94`–`:95`、`:231`（失败时按旧快照还原，并删掉本次清空的回收站快照）；`app/src/main/services/excelImport.ts:251`–`:264`（`importQueue` 只串行 `commitExcelImport`，不包括初始化的检查和清空）；初始化不调用 `markSyncBusy`
- **触发条件**：初始化执行中（全量备份要打包整个数据目录，耗时数秒以上），导入监控恰好入库了一份三张表文件，或自动同步收到了三张表的数据。
- **影响**：
  - 新数据落在"计数检查之后、清空之前"：被清空。若初始化最终成功，这些行只在回收站里，原导入批次仍显示"已导入"，用户不知道被清掉了。若初始化失败，按旧快照还原（不含这些行），再删掉回收站快照（`:231`），这些行就彻底没了，只能从「已导入」目录重新导入或从备份恢复。
  - 新数据落在"清空之后、初始化导入之前"：初始化自己的导入变成只增不改，同一人同批次的行被跳过，结果显示成功。
  - 两种情况都等于"三张表不全为空时初始化没有停下"。
- **证据**：代码路径如上；与 R-GZ-20261013-06（月结与导入无互斥）同类。反证：初始化是首次建账动作，通常在导入目录空闲时进行；时间窗不大；落库数据的源文件仍在「已导入」目录，可补救。未实测。
- **把握程度**：怀疑
- **建议优先级**：P3。概率低、可补救。
- **如何证明**：在测试里让 `createBackup` 等待一个 Promise，期间调用 `commitExcelImport` 向在职工资写一行，放行后断言初始化仍成功且该行不在表中；再让后续导入抛错，断言回收站中也找不到该行。
- **修复方向**：初始化全程标记忙（导入监控和自动同步都检查），并在清空的同一事务里再数一次三张表，不为空就停下。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### R-GZ-20261013-13："空表全量、非空只增不改"只有纯函数测试，真实导入路径上的过滤和计数失败兜底没有测试

- **类型**：测试缺口
- **模块**：B02 三张工资表写入
- **位置**：`app/tests/unit/integratedSalaryImportMode.test.ts`（只测 `decideIntegratedSalaryImportMode` / `describeAppendOnlyResult`）；被保护的代码 `app/src/main/services/excelImport.ts:540`–`:544`（过滤 update）、`:1279`–`:1295`（计数失败按非空）；`app/scripts/run-local-master-cycle-test.mjs`；AGENTS.md「检查命令」中 `test:local-master-cycle` 一行
- **触发条件**：以后重构导入时，删掉 `:541`–`:543` 的过滤，或把 `:1292` 的兜底改成 `existing = 0`。
- **影响**：AGENTS.md 要求月结、三张表写入相关改动"必须保证 test:local-master-cycle 中「空表全量 / 非空只增不改」断言为绿"，而这条命令只跑纯函数，上面两种改坏都不会让它变红。这是 `docs/known-issues.md`"一体化导出改写已有行，下游覆盖上游"的唯一防线。期间护栏的数据库胶水（`integratedAutoImportGuard.ts`）和换表拦截在真实导入路径上的调用顺序（必须在任何写入之前）同样只有纯函数测试。
- **证据**：在 `app/tests` 中搜索 `commitExcelImport`、`resolveIntegratedSalaryAppendOnly`、`assertIntegratedAutoImportPeriod`、`assertNoRetirementImportConflict`，只有 `integratedSalaryInitializationGuard` 引用 `commitExcelImport`，且是 mock 掉的。
- **把握程度**：确定
- **建议优先级**：P2。现有代码逻辑正确，但被保护的是已发生过的事故类型，且项目文档明确依赖这条测试命令把关；按测试缺口惯例应为 P3，因防线唯一而上调一级，请用户定夺。
- **如何证明**：把 `excelImport.ts:542` 改为直接用 `rawImportPlan`（不过滤），运行 `npm.cmd run test:local-master-cycle`，仍为绿。
- **修复方向**：在 `monthlyPayrollLifecyclePersistence` 的数据库测试环境里补：非空表导入同一人新金额，断言已有行不变、新增人员插入、提示含跳过数；计数查询抛错时同样不改；旧期间文件被护栏拒绝且无写入；换表冲突整份拒绝且拆分的两组都没写。并把这几例纳入 `test:local-master-cycle`。
- **处理决定**（用户，2026-10-13）：同意上调为 P2。补测试放到修复轮。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### R-GZ-20261013-14：五险一金更新在在职工资为空时按电脑日期写业务月份，不按三张表当前期间

- **类型**：缺陷
- **模块**：B02 三张工资表写入（与 B15 年度调整交界）
- **位置**：`app/src/main/services/annualAdjustmentHelpers.ts:2399`–`:2410`（只查在职工资是否为空）、`:2529`–`:2530`（`业务年度` / `月份` 取 `new Date()`）；调用处 `app/src/main/services/annualAdjustment.ts:169`–`:176`
- **触发条件**：工资表数据源、勾选回写数据库，在职工资为空而退休工资 / 其他工资已有数据，且执行当天的自然月与三张表当前月不同（例如 1 月初做上年 12 月的年度调整）。
- **影响**：在职工资被写成另一个月，三张表混月，生成和月结被拒，需要人工改月份或删行。这条路径也不经过期间护栏和在职 / 退休换表拦截。
- **证据**：Monthly Close 2 要求操作"三张表当前所在月"时用 `resolveCurrentSalaryPeriod()`，不要自己推；这里按电脑日期推。反证：在职工资为空时这条路径才触发，实际多在首次建账时用到；退休 / 其他也为空时不会混月；下游会拒绝混月。
- **把握程度**：很可能（代码路径确定；实际触发频率未核实）
- **建议优先级**：P3。触发面窄，下游有拦截。
- **如何证明**：退休工资放一行 2025 年 12 月数据，把系统时间设在 2026 年 1 月，调用 `seedIntegratedActiveFromSalarySummary`，断言新行月份为 2026-01。
- **修复方向**：种子行期间取 `resolveCurrentSalaryPeriod()`，三张表全空时再退回到自然月或要求用户指定；属三张表写入规则改动，需人工确认。
- **状态**：待确认
- **审查版本**：main / `1d1facd`

### 覆盖说明

- **已审查**：`excelImport.ts`（导入、预览、回滚、只增不改、计数兜底、拆分）、`shared/integratedSalaryImportMode.ts`、`integratedAutoImportGuard.ts`、`payrollPeriod.ts`、`retirementImportConflictGuard.ts`、`shared/retirementImportConflict.ts`、`integratedSalaryInitialization.ts`、`excelImportWatcher.ts`（三张表入库段）、`worksheetRecords.ts`、`operationLog.ts`（回收站）、`loggedFieldUpdates.ts`、调资 / 调整房补 / 乡镇核对的写入与撤销段、`activeRetirementTransfer.ts`（写入段）、`annualAdjustmentHelpers.ts`（写在职工资两段）、`invalidateWorksheetPayrollRuns.ts`、推送前检查、`ImportDialog.vue` 及其入口。
- **未审查**：`monthly-payroll/detailImport.ts`（只写社保 / 个税明细表，不写三张表，已核实）；`salaryImportScope.ts`（只记导入范围）；`worksheetInference.ts` 的推断规则（B08）；生成时重算（B11）、工资表模式回写（B10）、一致性审计（B26）、同步接收（B04）、备份恢复（B07）只列入链路表，未展开；渲染端调整面板的交互未看。未运行应用、未接触真实数据。

### 范围外线索（未展开）

- B11：`monthly-payroll/integratedPayroll.ts:365`–`:373` 退休 / 其他工资重算只取同一证件号码 `id` 最大的一行，同一人有两个工资批次时，另一行的实发是否重算、是否计入合计，待核实（怀疑）。
- B04 / B05：回收站恢复按原 `sync_uid` 重新插入已删除的行，对方机器是否接受一个曾被删除的 `sync_uid` 重新出现，未核实。
- B09：后端 `restoreRecycleBinBatch` 不拒绝"转退休"批次，只靠界面把按钮换成「撤销退休」（`SettingsDialog.vue:1566`）；转退休撤销用的 `insertedRetiredIds` 是本机 id，跨机器情况同 -09。
- B26：一致性审计"人事信息回写来源表"会改三张表的姓名 / 单位 / 人员状态，无留痕、无失效（`consistencyAudit.ts:404`–`:410`）。
- B10：工资表模式回写三张表（`integratedPayroll.ts:809`–`:849`）没有逐格留痕。

## B03 历史工资档案（2026-10-13）

审查版本：`main` / `24c45f9`，工作区干净，`app/package.json` 版本 2.6.51。只读审查。
基线：`typecheck` 0 错误；`test` 113 文件 / 882 用例全通过；`test:local-master-cycle` 2 文件 / 20 用例全通过。

### 链路：所有写入 / 删除历史工资档案的路径

两张表：`history_salary_periods`（`UNIQUE(unit_key, year, month)`，`historySalarySchema.ts:19`）、`history_salary_records`（`period_id` 外键 `ON DELETE CASCADE`，无业务唯一键）。两表都登记为 `sync`（`syncTableRegistry.ts:115`–`:116`）。路径相对 `app/src/main`。

| 路径 | 入口 | 写入方式 | 经过的关卡 | 留痕 / 回收站 | 测试 |
|---|---|---|---|---|---|
| 月结结转 | B01：`monthly-payroll:archive-run` → `saveAutomaticMonthCloseHistory`（`services/localSalarySnapshot.ts:161`）→ `savePeriod(..., 'local', true)` | 整月替换：已有期间行就地 UPDATE、删光明细再插入；没有就 INSERT（`services/historySalary.ts:298`–`:387`，一个事务） | 写入门禁 `assertHistoryPeriodWritable`（`:256`，事务外）；本月已有 local 封存时指纹比对、已推进无历史拒绝、已有其他封存拒绝（`localSalarySnapshot.ts:170`–`:211`） | 无逐行快照（属"新建档案"）；归档批次 meta 记 `enabled` | `monthlyPayrollLifecyclePersistence`（结转成功、中断态）；拒绝分支无测试，见 -07 |
| 同步缺少月份（一体化回补） | 历史工资页「同步缺少月份」→ `history-salary:sync-missing` → `syncMissingHistorySalary`（`integration/historySalaryPortal.ts:56`） | 只写本机还没有的月份，`savePeriod(..., 'integrated', false)` | 本机已有的月份跳过（`:58`–`:59`）；门禁；分页不完整整月不写（`:353`–`:366`）；零行不覆盖（`:115`–`:118`） | 无 | 无（只有 `historySalarySnapshot` 测记录构造） |
| 重新同步当前月份 | 历史工资页按钮（确认框）→ `history-salary:resync-period` → `resyncHistorySalaryPeriod`（`:63`） | 整月替换 | 月份须在一体化可同步月份内（`:70`–`:73`）；门禁：local 或封存的月份拒绝 | 无快照（被替换的旧明细直接 DELETE） | 无 |
| 从文件导入历史工资 | 历史工资页按钮 → `history-salary:import-files` → `importHistorySalaryFiles`（`services/historySalaryFileImport.ts:44`） | 按行里的 业务年度 / 月份 分组，**每个月整月替换**（`:128`–`:133`） | 文件须识别为三张工资表之一（`:65`–`:69`）；门禁；不核对单位编码；不核对文件是否覆盖该月全部工资类别 | 无快照 | 无 |
| 清空历史工资 | 历史工资页按钮（确认框写明本地封存月数和"会同步到另一端"）→ `history-salary:clear-all` → `clearAllHistorySalary`（`services/historySalary.ts:194`） | 两表全部 DELETE（不分单位） | 无业务关卡；权限 `payroll.edit` | 操作批次 `history-salary.clear-all` + 两表整表 `clear` 快照，同一事务（`:214`–`:241`）；回收站可见 | 无 |
| 回收站恢复 | 设置 → 数据维护 → 回收站 → `recycle-bin:restore-batch` → `restoreRecycleBinBatch`（`services/operationLog.ts:174`） | 按原 `id`、原 `sync_uid` 重新插入；按表名排序，期间先于明细 | 原 `id` 或唯一键已占用即跳过，不覆盖；不经写入门禁 | 记 `restore` | 无 |
| 反月结 | B01：`cancelMonthlyPayrollMonthClose` → `removeAutomaticMonthCloseHistory`（`localSalarySnapshot.ts:229`） | 删除该月 local 期间及明细（SAVEPOINT） | 仅当批次 meta `enabled` 为真且该月为 local | 无快照（由反月结整体负责） | 只有源码字符串断言（`monthlyPayrollSimpleMonthClose.test.ts:46`） |
| 同步接收 | `sync:run` → `applyIncomingChanges` → `upsertIncomingRow`（`services/sync/syncEngine.ts:284`、`:423`） | 按 `sync_uid` 增 / 改 / 删 | **不经写入门禁**；同一行版本冲突进 `sync_conflicts`；业务唯一键撞车整包回滚（`:335`–`:341`） | — | 属 B04 |
| 全量备份恢复 / 同步基线 | `backup:restore-full`、基线包 | 整库 / 整表 | 属 B07 / B04 | — | 属 B07 / B04 |

其他：门户下载落到「下载待识别」的历史工资文件只提示用户，不自动入库（`portalDownloadClassifier.ts:175`、`IntegratedPortalPage.vue:1494`）；`system:wipe-all` 不碰历史两表（已核对 `worksheetRecords.ts`）。

**出口（只读）**：历史工资页；工资条打印（`monthly-payroll/integratedSalaryPrint.ts`）；在职变动回传对比上月（`monthly-payroll/activeSalaryChangeFile.ts:270`）；退休房补基数取上年 12 月（`housing-subsidy/retireeHousingData.ts:79`，期间存在但没有退休人员时返回空数组而不是 `null`）；绩效工资资格（`performancePayroll.ts`）；临时工社保合计（`temporary-payroll/activeSideTotals.ts:97`）；月结重跑指纹（`localSalarySnapshot.ts:114`）。

### 规则对照

| 规则 | 结论 | 说明 |
|---|---|---|
| Monthly Close 4：已封存期间只读 | 本机遵守；跨机器违反 | 本机三个写入点（月结、回补、文件导入）都只经 `savePeriod`，都过门禁；封存月只有删除类路径（清空全部、反月结）能动，属设计。同步接收不经门禁，两台机器并发改同一月时，封存月会混进另一台写入的明细，见 -17。 |
| Monthly Close 4：local 期间不得被一体化覆盖 | 本机遵守；跨机器违反 | 回补、重新同步、文件导入都传 `'integrated'`，遇 local 被门禁拒绝。跨机器：同一月一台月结、一台回补 / 文件导入时，要么同步整包卡死（-16），要么明细翻倍、local 月混入一体化行（-17）。门禁只有纯函数测试，见 -19。 |
| Monthly Close 5：只有当前期间能更新人事信息；历史流程不得回写 | 遵守 | 历史表的全部读取方（上面"出口"）都没有写 人事信息；工资年报模块已删除（`shared/historySalary.ts:37`）；B01/B02 中写 人事信息 的路径（调资记人员编号等）不读历史表。 |
| Monthly Close 6：工资看期间、人事看最新 | 遵守 | 历史读取都按 `unit_key + year + month` 取期间；绩效工资判断人员去向读 人事信息 当前值（`performancePayroll.ts:234`）；退休房补基数取上年 12 月历史、当前期间用 `resolveCurrentSalaryPeriod()`（`newHousingSubsidy.ts:99`–`:101`）。 |
| 回滚说明：三表破坏性操作走"清空"并带记录 / 回收站 | 遵守（清空全部）；缺口（整月替换） | 清空全部有操作批次和整表快照，同一事务，回收站可恢复。但回补 / 重新同步 / 文件导入替换一个月时，被替换的旧明细直接 DELETE、不留快照，见 -15。 |
| 数据随同步扩散 | 部分违反 | 清空全部会同步到另一台（确认框已写明）；两机同月并发写入的两种后果见 -16、-17。 |

**清空全部的结论**（任务第 4 点）：删掉两张表的全部行（含所有单位、所有本地封存月）；删除前整表快照进 `record_change_logs`，挂在一个操作批次下，与删除同一事务；回收站里显示为原始 kind 文字 `history-salary.clear-all`（`SettingsDialog.vue:974`–`:984` 没有对应中文名，P3 文案，未单报）。同一台机器上恢复是完整的：按原 `id`、原 `sync_uid` 插回，期间先于明细，外键对得上。例外：清空后若又生成了同一月份（例如点了「同步缺少月份」），该月期间撞唯一键被跳过，其明细因外键失败计为"冲突"，恢复结果提示里能看到冲突数；办法是再清空一次后恢复原批次，可补救，所以不单报。跨机器恢复（另一台机器拿到同步过来的批次后恢复，`period_id` 是原机器的整数 id）未核实，记为范围外线索。确认框与实际删除范围的唯一差别：界面按当前单位统计月数（`listHistorySalaryPeriods` 过滤 `unit_key`），删除不分单位；单位设置变更后才有差别，未单报。

### R-GZ-20261013-15：回补、重新同步、文件导入都是"整月替换"，只导入一类工资文件会删掉该月其他类别的历史，且不留快照

- **类型**：缺陷
- **模块**：B03 历史工资档案
- **位置**：
  - `app/src/main/services/historySalaryFileImport.ts:64`–`:124`（每个文件识别为一张表，所有行按月份分组）、`:128`–`:133`（每组调 `savePeriod` 整月替换）
  - `app/src/main/services/historySalary.ts:309`–`:329`（已有期间：UPDATE 期间行后 `DELETE FROM history_salary_records WHERE period_id = ?`，再插入本次记录；无快照）
  - `app/src/renderer/src/components/HistorySalaryPage.vue:229`–`:243`（成功提示"已从文件导入 N 个月、X 条"，不提示替换了什么）
- **触发条件**：某月（一体化回补的月份，即 2026-08 改造前的月份）已有历史，例如 2025 年 12 月已回补了在职和退休。用户分两次从文件导入：先选在职工资导出文件，再选退休工资导出文件；或者只为补一个类别而导入一个文件。
- **影响**：每次导入都把该月整月替换成"这次选中的文件里的行"。第二次导入退休文件后，该月在职明细被删；只导入一个类别时，其他类别被删。被删的明细没有操作记录、不进回收站，界面也不提示。下游后果举例：退休房补的基数取上年 12 月历史（`newHousingSubsidy.ts:100`–`:101`），该月若只剩在职人员，`loadRetireeHistoryRows` 返回空数组而不是 `null`，不会触发"请先回补"的提示，所有退休人员都变成"没有上年基数"；工资条打印、在职变动对比同理缺人。重新同步当前月份对"门户只返回了部分类别"的情况有同样效果（门户返回零行的类别直接跳过，`historySalaryPortal.ts:103`）。
- **证据**：代码路径如上，`savePeriod` 不区分类别，替换的是整月。反证：①在同一个对话框里同时选中全部类别的文件（`multiSelections`）不会丢；②被删的数据若仍在一体化，可用「重新同步当前月份」或一次选齐文件重新导入补回，所以是"可恢复的静默丢失"；③门禁会挡住 local / 封存月，只影响一体化来源的月份；④在 `app/tests` 中没有任何测试调用 `importHistorySalaryFiles` 或 `savePeriod`。
- **把握程度**：确定（代码路径）；"分两次导入"是推断，属自然操作（一体化按工资类别分别导出）。
- **建议优先级**：P1（用户 2026-10-13 上调，原审查建议 P2）。理由：回补和导入时在职、退休是分开的两个文件，正常操作就会触发，退休房补的上年 12 月基数会静默缺失。
- **业务背景**（用户，2026-10-13）：回补或导入历史时，在职和退休是**分开的两个文件**。所以"分两次导入、第二次把第一次的类别删掉"属于正常操作顺序，不是少见的误操作。
- **补充证据**（用户，2026-10-13）：检查了 2025 年 12 月的历史工资，在职和退休人员都在，未发现数据缺失。12 月历史的来源（月结封存还是回补导入）未确认，所以这次检查既不能证明问题存在，也不能排除。
- **处理要求**（用户，2026-10-13）：修复轮第一步须先写测试证明该问题能被触发（见下方"如何证明"）；证明不了则降级或改为误报。在此之前的临时要求：**每次导入历史后，检查该月在职和退休人员是否都在。**
- **如何证明**：在数据库测试里先 `savePeriod(u, {2025,12}, [在职 1 行, 退休 1 行], ..., 'integrated')`，再 `savePeriod(u, {2025,12}, [退休 1 行], ..., 'integrated')`，断言该月只剩 1 行且 `record_change_logs` 无快照；或手动：分两次从文件导入同月的在职和退休导出文件，看历史工资页该月只剩后一类。
- **修复方向**：文件导入按"月份 × 工资类别"替换，只动本次文件涉及的类别；或替换前把旧明细记进操作批次快照，并在提示里写明替换了哪几个月、删了多少行。改写入方式需人工确认。
- **状态**：待确认
- **审查版本**：main / `24c45f9`

### R-GZ-20261013-16：两台机器各自为同一月新建历史期间后同步，整包回滚且每次重试都失败，提示的出路不存在

- **类型**：缺陷
- **模块**：B03 历史工资档案（与 B04 同步引擎交界）
- **位置**：
  - `app/src/main/db/historySalarySchema.ts:19`（`UNIQUE(unit_key, year, month)`）
  - `app/src/main/services/sync/syncEngine.ts:327`–`:341`（新增撞业务唯一键即抛错）、`:435`、`:524`–`:527`（整包回滚）、`:1378`–`:1383`（包留在目录里，每次同步重试）
  - `app/src/shared/sync/uniqueCollision.ts:34`–`:41`、`:60`（`history_salary_periods` 没有专门提示，落到通用的"请先在本机撤销或删除其中一条"）
  - `app/src/main/ipc/handlers/historySalaryIpc.ts:16`–`:23`（历史工资没有按月删除的入口，只有清空全部）
- **触发条件**：两台机器同步之前，各自为同一个月新建了期间行（不是更新同一行），例如：
  - A 机月结 9 月（新建 local 封存期间）；同步前，B 机点「同步缺少月份」，一体化已审核 9 月，B 新建 integrated 9 月；
  - 或两台机器各自从文件导入 / 回补了同一个本机还没有的月份。

  任一端已有该月、另一端是 UPDATE 同一行时不会触发（那是 -17 的情形）。
- **影响**：A 的包在 B 上、B 的包在 A 上都撞 `history_salary_periods` 的唯一键，**整包回滚**：同包里的其他变更（如三张表推进到下月、`monthly_payroll_runs` 的月结标记、调资）也一条都进不来。每次「同步数据」都重试、都失败。用户看到的是"同步导入中止：对方的 history_salary_periods 记录与本机已有记录撞了同一个业务键（unit_key=…，year=2026，month=9）……请先在本机撤销或删除其中一条，再重新同步"，但：
  - 没有按月删除历史的入口；
  - 能删掉该月的只有「清空历史工资」（删所有月份，并会同步到另一端删掉对方的封存档案，确认框也这么写），或在 A 机反月结（会连带撤销归档、推进）。

  两条都是破坏性的大动作，且旧包是否会在之后被"作废"从而不再重试，本次未核实（属 B04）。
- **证据**：B01 范围外线索第 2 条，本次核实：`upsertIncomingRow` 只按 `sync_uid` 找已有行，不按业务键合并；`history_salary_records` 没有业务唯一键，所以撞车只发生在期间表，但足以让整包回滚。触发需要的 `syncMissingHistorySalary` 会把"一体化已审核、本机还没有"的所有月份都写进来，包括刚审核的当月。反证：①只要两台机器在各自写之前先同步一次就不会撞；②若只有一台机器能登录门户，回补只在那一台做，但文件导入和月结两台都能做；③撞车回滚本身是对的（防止两条档案并存），问题在于没有可用的出路。未实测。
- **把握程度**：确定（撞车与整包回滚的代码路径）；"提示的出路不存在"确定；之后能否靠作废旧包自动恢复，无法确认。
- **建议优先级**：P2。不丢数据，但会让同步整体停摆，而解开它的唯一软件内办法是破坏性的。
- **业务背景**（用户，2026-10-13）：历史工资的写入操作（月结、同步缺少月份、重新同步当前月份、从文件导入历史工资）**两台机器都会做**。因此不能靠"只在一台机器上写"来规避，触发条件在日常使用中可能出现；修复时不能只给其中一台加防护。
- **如何证明**：在 `syncKernel` 的两库测试环境里：A 库 `savePeriod(u, {2026,9}, ..., 'local', true)`，B 库 `savePeriod(u, {2026,9}, ..., 'integrated')`，各自产生增量包后互相导入，断言两边都抛出唯一键错误且同包内其他表变更未落库。
- **修复方向**：需要业务决定：一种做法是给历史期间提供按月删除（带快照、能同步）并在撞车提示里指向它；另一种是同步接收时对历史期间按业务键处理（例如 local 优先、integrated 让位）。都涉及 `syncEngine.ts` 或历史档案规则，需人工确认。
- **状态**：待确认
- **审查版本**：main / `24c45f9`

### R-GZ-20261013-17：两台机器并发改写同一月（一台月结、一台重新同步或文件导入），同步后该月明细两份并存，本地封存月混入一体化行

- **类型**：缺陷
- **模块**：B03 历史工资档案（与 B04 同步引擎交界）
- **位置**：
  - `app/src/main/services/historySalary.ts:309`–`:329`、`:359`–`:382`（已有期间：UPDATE 同一期间行，删光旧明细，插入新明细，新明细是新的 `sync_uid`）
  - `app/src/main/services/sync/syncEngine.ts:462`–`:495`（同一行版本冲突只把那一行放进 `sync_conflicts`）、`:505`–`:510`（对方新插入的明细本机没有版本记录，直接插入）；`app/src/shared/sync/changeLog.ts:133`–`:139`
  - 写入门禁只查本机（`historySalary.ts:256`–`:286`），同步接收不经门禁
- **触发条件**：某月已经在两台机器上同步一致（例如之前回补过的 integrated 9 月，或先前同步过来的期间行）。同步前：A 机月结 9 月（`savePeriod(..., 'local', true)`，就地改成 local 封存），B 机对 9 月点「重新同步当前月份」或从文件导入（B 本机看到的是未封存的 integrated，门禁放行）。然后同步。
- **影响**：期间行两边都改了，进 `sync_conflicts` 等人处理；旧明细两边都删了，删除冲突无害；**但两边新插入的明细 `sync_uid` 各不相同，没有冲突，全部落库**。同步后两台机器的 9 月都同时挂着 A 的本地明细和 B 的一体化明细，每人两行。
  - A 的 9 月是 local 封存月，却混进了一体化数据，违反 Monthly Close 4，也不再满足"封存只读"的含义；
  - 在职变动回传（拿上月封存比）、退休房补、工资条打印、临时工合计读这个月都会看到重复人员；
  - A 下次重跑月结的指纹比对会读到混入的行（`localSalarySnapshot.ts:114`–`:136`），9 月若需重跑会被拒；
  - 用户处理 `sync_conflicts` 只能选期间行用哪一边，明细的重复不会消失。只能清空全部或从备份恢复。
- **证据**：代码路径如上；`detectConflict` 对"本机没有该 `sync_uid`"直接判为不冲突，明细表没有业务唯一键兜底。反证：①需要用户在两台机器上对同一个月分别操作且中间不同步；②本次未在两库环境实测，同步采集端如何记录删除版本属 B05，推断依据是 `applyIncomingChanges` 的通用逻辑；③若 B 用的是「同步缺少月份」（只写本机没有的月份），不会走到这里。
- **把握程度**：很可能（代码路径推理，未实测）
- **建议优先级**：P2。会让本地封存档案混入外部数据且同步扩散，但触发需要两机交叉操作同一月，较少见。
- **业务背景**（用户，2026-10-13）：历史工资的写入操作（月结、同步缺少月份、重新同步当前月份、从文件导入历史工资）**两台机器都会做**。"两机交叉操作同一月"的前提在实际使用中成立，不能靠操作约定规避；修复时不能只给其中一台加防护。
- **如何证明**：两库测试：两边先有同一 integrated 9 月（同一 `sync_uid`，各 2 行）；A 调 `savePeriod(..., 'local', true)` 写 2 行，B 调 `savePeriod(..., 'integrated')` 写 2 行；互导增量包；断言两边 9 月明细都是 4 行、`sync_conflicts` 只有期间行一条。
- **修复方向**：历史期间应作为整体同步（明细随期间版本走），或在同步接收时对 local / 封存期间执行与本机相同的门禁；属 `syncEngine.ts` / 同步表处理方式变更，需人工确认。
- **状态**：待确认
- **审查版本**：main / `24c45f9`

### R-GZ-20261013-18：文件导入多个月时遇到已月结的月份会中途报错、留下一半；"请在历史工资页删除该月快照"指向不存在的入口

- **类型**：缺陷
- **模块**：B03 历史工资档案
- **位置**：
  - `app/src/main/services/historySalary.ts:283`–`:285`（"如确需改用一体化数据，请先在历史工资页删除该月快照"）；`app/src/renderer/src/components/HistorySalaryPage.vue:351`–`:364`（页面只有清空全部、重新同步、文件导入、同步缺少月份）
  - `app/src/main/services/historySalaryFileImport.ts:128`–`:133`（逐月 `savePeriod`，每月各自一个事务；某月被门禁拒绝即抛错，前面的月份已写入，后面的不再处理）；`HistorySalaryPage.vue:238`–`:239`（失败只显示错误，不刷新、不说已写入哪些月）
- **触发条件**：①对 local 未封存的旧月份（2026-09-06 前手动"月结快照"留下的，若还有）点「重新同步当前月份」或文件导入；②同一次文件导入含多个月，其中一个是已月结（local 封存）月，例如一体化导出的全年明细含已月结的 8、9 月。
- **影响**：①门禁先判封存（`shared/historySalary.ts:23`），月结写的 local 都是封存的，所以现役数据上用户看到的是"已封存，不能再写入；如需更正请在当月做补发/补扣"，这句是对的；"请先在历史工资页删除该月快照"只在 local 未封存的旧数据上出现，指向一个不存在的按钮，唯一能删的是清空全部（会连其他本地封存月一起删并同步到另一台）。②文件导入报错后，行顺序在前的月份已被整月替换（且按 -15 无快照），在后的月份没导入；界面只弹错误，用户不知道部分成功，重试会再次在同一月报错。
- **证据**：全仓库 IPC 与页面中没有按月删除历史的入口（与 R-GZ-20261013-03 同源）；`importHistorySalaryFiles` 没有在写入前对所有月份预检门禁。反证：门禁本身正确，拒绝是对的；部分写入的月份都是一体化来源月份，能重新取回。
- **把握程度**：确定
- **建议优先级**：P3。不丢本地主本，是提示不实和半成品导入，有替代办法（导入前先剔除已月结月份的行）。
- **如何证明**：从文件导入一份含 2026-07（integrated）和 2026-08（local 封存）两个月、且 7 月行在前的文件，断言 7 月已被替换、8 月报错、界面没有刷新 7 月。
- **修复方向**：写入前对所有月份先过一遍门禁，有被拒的月份就整体不写并列出月份（或跳过这些月并在结果里说明）；提示文字改成实际可行的做法。与 R-GZ-20261013-03 的"按月删除"一并由用户决定。
- **状态**：待确认
- **审查版本**：main / `24c45f9`

### R-GZ-20261013-19：历史档案写入门禁只有纯函数测试，回补、重新同步、文件导入、清空与恢复的真实路径都没有测试

- **类型**：测试缺口
- **模块**：B03 历史工资档案
- **位置**：`app/tests/unit/localSalarySnapshotMapping.test.ts:100`–`:120`（只测 `historyPeriodWriteRejection`）；被保护的代码 `app/src/main/services/historySalary.ts:256`–`:297`（`assertHistoryPeriodWritable` 及其在 `savePeriod` 中的调用）、`app/src/main/integration/historySalaryPortal.ts:123`、`app/src/main/services/historySalaryFileImport.ts:130`、`app/src/main/services/historySalary.ts:194`
- **触发条件**：以后重构 `savePeriod`（例如把门禁挪进调用方、或给某个调用方加"强制覆盖"参数），或新增一个写历史的调用方而不经 `savePeriod`。
- **影响**：`docs/known-issues.md`"一次『重新同步本月』会覆盖本地主本"写明"这条的回归测试不得删除"，但现有测试只证明判定函数正确，不证明真实写入路径调用了它。上面任何一种改动都不会让 `test` 或 `test:local-master-cycle` 变红。清空全部的快照、回收站恢复两表顺序与外键，也没有测试。
- **证据**：在 `app/tests` 中搜索 `savePeriod`、`importHistorySalaryFiles`、`syncMissingHistorySalary`、`resyncHistorySalaryPeriod`、`clearAllHistorySalary`，均无命中；涉及 `historySalary` 服务的两个测试（`integratedSalaryPrint`、`temporaryPayrollStore`）都把它 mock 掉了。
- **把握程度**：确定
- **建议优先级**：P3。现有代码逻辑正确，缺的是防回归；若用户认为与 R-GZ-20261013-13 同理（守的是已发生过的事故类型），可上调到 P2。
- **如何证明**：把 `historySalary.ts:297` 的 `await assertHistoryPeriodWritable(...)` 注释掉，运行 `npm.cmd run test` 与 `npm.cmd run test:local-master-cycle`，仍全部通过。
- **修复方向**：在 `monthlyPayrollLifecyclePersistence` 的数据库测试环境里补：local 封存月被 `savePeriod(..., 'integrated')` 拒绝且明细不变；封存月被 `'local'` 再写也拒绝；文件导入含封存月时的结果；清空全部后回收站恢复，两表行数、`sync_uid` 与外键一致。并纳入 `test:local-master-cycle`。
- **状态**：待确认
- **审查版本**：main / `24c45f9`

### 覆盖说明

- **已审查**：`main/services/historySalary.ts`（全文）、`historySalaryFileImport.ts`（全文）、`historySalarySnapshot.ts`（全文）、`main/integration/historySalaryPortal.ts`（全文，门户接口字段解析只看了是否会写不完整数据）、`main/db/historySalarySchema.ts`、`main/ipc/handlers/historySalaryIpc.ts`、`ipcChannelPolicies.ts` 中历史通道的权限、`shared/historySalary.ts`、`HistorySalaryPage.vue`（按钮与四个动作的确认 / 提示段）、`localSalarySnapshot.ts`（结转与反月结删除段）、`operationLog.ts`（回收站恢复）、`SettingsDialog.vue`（回收站段）、`syncEngine.ts`（接收、撞车、冲突与包重试段）、`uniqueCollision.ts`、`changeLog.ts:133`；历史表的全部读取方只看了是否写 人事信息 和是否按期间读取。
- **未审查**：同步采集端如何记录删除与新增的版本（B05）；同步包失败后旧包是否会被作废（B04）；全量备份恢复与同步基线对历史表的处理（B07 / B04）；`HistorySalaryPage.vue` 的查询、分页、字段显示段；工资条打印、绩效、临时工合计对重复行的具体表现。未运行应用、未接触真实数据、未做两库实测。

### 范围外线索（未展开）

- B04 / B09：清空全部的回收站批次会随同步出现在另一台机器上；在另一台恢复时，`history_salary_records.period_id` 用的是原机器的整数 id，若与本机后来新建的期间 id 相同，明细会挂到别的月份上（怀疑，未核实）。
- B04：一个同步包因撞车失败、留在目录里重试时，对方后续的包是否照常被应用（导致本机收到"后面的变更"却缺"前面的变更"），未核实。
- B04 / B05：清空全部的快照把每行约 7 KB 的 `raw_json` 整表写进 `record_change_logs`，而该表参与同步；历史月数多时同步包体积会很大（未量化）。
- B05：`retireeHousingData.ts:87` 查期间失败时 `.catch(() => [])` 当作"该月不存在"，与"查询出错"无法区分（轻微）。

---

## B04 两机同步 A：同步引擎与同步包（2026-10-13）

审查版本：`main` / `9ea294e`，工作区干净，`app/package.json` 版本 2.6.51。只读审查。
基线：`typecheck` 0 错误；`test` 113 文件 / 882 用例全通过；`test:unified-sync-capture`（Electron 两库回归）通过。

### 链路

路径相对 `app/src/main/services/sync`，另注明的除外。

1. **导出（发送端）**：`sync:run` → `runUnifiedSync` → `performUnifiedSync` 后半段（`syncEngine.ts:1386`–`:1402`）。
   - 先 `activateUnifiedSyncCapture`：补 `sync_uid`、按当前列重建采集触发器（`syncCapture.ts:264`）。
   - `collectIncrementalPayload`（`syncEngine.ts:854`，一个事务）：取本机 `sync_change_log` 中序号大于对端确认游标的全部行（该行有未处理冲突的除外，`:872`–`:878`）。从未导出过的按行合并、读当前整行组装，**组装结果冻结写回 `payload_json`**（`:928`–`:930`）；导出过的直接原样使用冻结内容（`:891`–`:898`）；被合并掉 / 表已不可同步 / 行已不存在的序号记作废。写入：`sync_change_log.payload_json`、`voided`。失败：事务回滚。
   - 只要还有未确认的变更，每轮都写一个新包（`:843`），内容是全部未确认变更：AES-256-GCM 加密后放进 zip（`syncPackageFile.ts:173`），先写 `.tmp` 再改名（`syncEngine.ts:725`）。写入：摆渡目录 `数据包-日期-时间.zip`。
2. **传输**：程序只读写摆渡目录，不管传输。自动同步默认 20 分钟一轮（`autoSync.ts:24`）。
3. **接收校验**（`syncEngine.ts:1309`–`:1335`、`syncPackageFile.ts:205`、`shared/sync/protocol.ts:210`）：按文件名排序逐个处理；超过 512 MB 抛错（在单包 try 之外，见 -25）；首次同步包跳过；依次比对协议版本 → `appVersion`（精确字符串）→ `schemaVersion` → 配对编号 → 回环 / 目标节点；再校验载荷哈希、解密。回环、目标不是本机的包原样留给对端；其余拒收的包、发送节点不是已配对对端的包，移入「已拒收」子目录（`syncEngine.ts:963`）。
4. **应用**（`applyIncomingChanges`，`syncEngine.ts:423`，整包一个事务）：关采集 → 记对方作废的序号 → 按序号排序、缺失的父记录提前（`:533`）→ 逐条：已收过的跳过；表未登记抛错；内容哈希不符抛错；按 `sync_record_revisions` 判冲突（`:462`–`:496`）；删除，或 upsert（声明的外键按 `sync_uid` 换成本机 id，找不到抛错 `:274`；本机没有的列静默丢弃 `:256`–`:258`；业务唯一键撞车抛错 `:335`–`:341`）；写版本号与"已收"记录 → 工资报表失效标记（`syncSalaryInvalidation.ts`）→ 开采集 → COMMIT。成功后在事务外更新对端确认游标、删包（崩溃后重放会按 changeId 跳过）。
5. **冲突处理**：对方变更的基准版本 ≠ 本机版本（含本机已删除的行）即进 `sync_conflicts`，计为"已收"，游标照常前进；冲突未处理前本机对该行的改动不发出。`sync:resolve-conflict` 逐条处理（`:1577`）：「采用对端」写入对方内容并补做报表失效；「保留本机」作废本机对该行的旧变更，以当前内容另记一条变更发给对端，本机已无该行时发删除。界面没有批量处理。
6. **失败回滚**：整包 ROLLBACK、采集开关复位，不留半套数据；包留在目录，下轮自动重试；游标不前进，发送端下一个包仍包含这些变更。没有作废单个包或单条变更的入口；唯一出路是「重建首次同步」（两端清空同步台账，接收端业务表被基线整表覆盖，覆盖前自动备份）。
7. **首次同步 / 基线**：`assertInitialOffer` 精确比对三项版本（`:1011`）；导入前先检查全部分块的表和列，缺表缺列整体拒绝（`:1235`–`:1253`）；之后逐块一个事务，第一块先清空全部同步表。中断后标"失败"，需选原包续导（中断期间业务表是半套的；首次同步流程属 B05，未展开）。

**出口**：同步窗口的结果与警告（`UnifiedSyncDialog.vue:406`–`:415`）、自动同步通知（只带前 5 条警告）、冲突列表、`sync_runs`。

### 规则对照

| 规则 | 结论 | 说明 |
|---|---|---|
| Unified Sync 1：新业务表默认参与同步 | 遵守 | 未登记的表启动时严格校验、直接拦停（`main.ts:578`、`syncRegistryStore.ts:148`–`:151`）；工作表业务表按元数据默认 `sync`。启动后才懒建的表要到下次启动才被校验（现有懒建表都已登记，未单报）。 |
| 2：`sync_uid`、触发器、基线、增量、冲突；外键按 `sync_uid` | 部分违反 | 引擎对所有 `sync` 表统一处理。已核对全部声明的 `REFERENCES`，均为 sync→sync，都按 `sync_uid` 映射。没有声明为外键、却存本机整数 id 并原样过机器的：`invoice.dup_warning_id`（-24）、`operation_batches.meta_json` 中的退休行 id（-22）、`record_change_logs.record_id` / `before_values`（-05、-09 已报；回收站恢复见 -21）。`mobile_invoice_captures.local_invoice_id` 已登记为本机列，正确。harness 覆盖通用表、历史表、发票、差旅的基线和增量增删改。 |
| 3：已同步表新增列自动同步 | 违反 | 随程序升级加的列：两端版本一致后成立。用户在「字段结构」里加的列只在一台存在，对方增量接收时静默丢弃，见 -23。 |
| 4：例外登记为 `local` / `derived` 并写明理由 | 遵守 | 全部例外都有 `note`；`syncTableRegistry.test` 有断言。 |
| 5：版本一致才交换；缺表缺列不得静默跳过 | 部分违反 | 版本：协议、`appVersion`、`schemaVersion` 都精确比对，拒收并移入「已拒收」；发送端的未确认变更在升级后会重发，不丢。缺表：接收端抛错，不静默（但会卡住，见 -20）。缺列：基线检查并拒绝；增量不检查、静默丢弃，见 -23。 |
| Clean-Build 1：构建开关不得影响数据结构 | 遵守 | `__*_MODULE_ENABLED__` / `__*_AUTOMATION_ENABLED__` 在主进程只用于拒绝 IPC 和注册入口（`ipcSecurity.ts:36`–`:37`、`main.ts:614`）；报账迁移与种子在开关判断之前无条件执行（`reimbursement/register.ts:50`–`:53`）；同步登记与引擎不读开关。 |
| Clean-Build 6：版本单调且两端一致 | 一致性遵守；单调性无法确认 | 引擎只做精确相等比较，"单调递增"靠发布流程（`npm version`），代码不检查。 |

### 重点检查结论

- **失败包会不会卡住后续包**：会。发送端每个包都是"全部未确认变更"的超集，一条失败，后续每个包都在同一条上整包回滚；不会出现"后面的变更进来、前面的缺着"（B03 线索关闭）。失败包会自动重试，但不能作废；在发送端撤销也解不开，见 -20。
- **事务与回滚**：增量整包一个事务，失败完整回滚；游标更新和删包在事务外，崩溃后重放按 changeId 幂等跳过。曾怀疑同一连接上的其他写入会在同步事务打开期间混进来并被关掉采集：已排除——数据库调用是同步执行，`await` 只让出微任务，IPC 等宏任务插不进来；显式事务另有全局排队（`db/connection.ts:167`–`:213`）。
- **未登记分类的表**：启动严格校验能拦住（见规则 1）；`deprecated` 的表不进同步，与"删功能留表"口径一致。
- **整数 id 过机器**：见规则 2；新发现 -22（撤销退休，删除）、-24（发票提示编号），回收站恢复见 -21。
- **清空 / 回收站恢复**：清空本身正常同步（删除 + 快照），但包体积大、且没有体积控制（-25）；恢复后在对方机器上每行一个冲突（-21）。
- **版本不一致的提示**：拒收的包移入「已拒收」，警告形如"应用版本不一致（对端 x，本机 y），请先将两端升级到同一版本再同步。，已移入「已拒收」"，两个版本号都给出，能看出该升级哪一台；升级后对方的未确认变更会自动重发，「已拒收」里的旧包不必处理。判断为清楚，不单报。小瑕疵：带"对端较新 / 较旧"的那句结构版本提示，因为先比 `appVersion`，实际不会出现。

### R-GZ-20261013-20：一条变更应用失败会让该方向此后所有同步包都失败，没有作废出口；在发送端撤销也解不开

- **类型**：缺陷
- **模块**：B04 同步引擎
- **位置**：
  - `app/src/main/services/sync/syncEngine.ts:435`–`:528`（整包一个事务，任一条抛错整包回滚）、`:1378`–`:1383`（失败只记警告，包留在目录）
  - `:860`–`:898`、`:928`–`:930`（发送端取"序号大于对端游标"的全部变更；导出过一次的变更冻结在 `payload_json`，此后每个包原样重放，不参与合并，`:887`）
  - `:843`（只要还有未确认的变更，每轮都生成一个新包）
  - `app/src/shared/sync/uniqueCollision.ts:34`–`:41`、`:60`–`:65`（提示"撤销其中一个批次 / 删掉重复的那一条 / 在本机撤销或删除其中一条……这个包会自动重试"）
- **触发条件**：对方包里任何一条变更在本机应用时抛错。已知会抛错的：业务唯一键撞车（`reimbursement_source_item` 的 (source_type, source_id)、报账批次号、银行账号、`history_salary_periods` 的 (unit_key, year, month)——后者即 -16）；外键父记录在本机不存在（"找不到关联记录"，例如本机删了父记录、对方同时新增了子记录）；其他约束错误。
- **影响**：
  1. 该方向（对方→本机）的同步全部停摆，直到本机把撞车的那条删掉。对方之后做的工资调整、月结标记、报账等一条也过不来。
  2. 停摆期间发送端每轮（默认 20 分钟）再写一个包含全部积压的新包，接收端每轮全部读一遍、整包回滚一遍（体积问题见 -25）。
  3. 撞车提示让人"撤销其中一个"，但如果在**发送端**撤销（删掉自己那条），发送端的新增已经冻结，下一个包仍先重放这条新增、再重放删除，接收端照样在新增这一步撞车；只有在**接收端**删掉本机那条才解得开。提示没有说要在哪台电脑上做。
  4. 没有"作废这个包 / 跳过这一条"的入口；唯一的软件内办法是「重建首次同步」：接收端业务表被基线整表覆盖，接收端尚未发出的修改全部丢失（有自动备份）。
- **证据**：代码路径如上。撞车和外键缺失不是"冲突"，不进冲突列表，用户在冲突界面没有可处理的条目。反证：①整包回滚本身正确，不留半套数据；②`resolveUnifiedSyncConflict` 会作废发送端对同一行的旧变更（`:1604`–`:1610`），但只用于冲突，不适用于撞车；③按提示在接收端删掉本机那条后，下一轮可以通过；④harness 和单元测试中没有"包失败后重试 / 撞车"的用例，`uniqueCollision` 只测了报错文字解析。未做两库实测。
- **把握程度**：确定（代码路径）
- **建议优先级**：P2。不丢数据，但一条撞车就能让单向同步长期停摆，两条最自然的出路（在发送端撤销、重建首次同步）一条无效、一条代价很大。-16 是它的一个触发点。
- **如何证明**：harness 中两端各插一条相同 `payee_account` 的 `bank_account`，A 同步 → B 同步，断言失败包 1 且 A 之后的其他改动到不了 B；在 A 删掉那条、A 同步、B 同步，断言仍然失败；在 B 删掉本机那条后，断言恢复。
- **修复方向**：撞车提示写明"在弹出这条提示的这台电脑上处理"；进一步给单条失败的变更提供"作废 / 转入冲突列表"的出口，而不是整包无限重试。涉及 `syncEngine.ts`，需人工确认。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### R-GZ-20261013-21：回收站恢复在两台机器之间不成立：在原机恢复，对方每行生成一个冲突；在对方机恢复，按原机的整数 id 对行

- **类型**：缺陷
- **模块**：B04 同步引擎（与 B09 回收站交界）
- **位置**：
  - `app/src/main/services/operationLog.ts:287`–`:319`（按快照原样插回，含原 `id`、原 `sync_uid`；原 `id` 已被占用即记"冲突"跳过）
  - `app/src/main/services/sync/syncCapture.ts:172`–`:174`、`:185`–`:189`（插入触发器沿用原 `sync_uid`，本机版本号重置为 1，记一条基准版本 0 的 `insert`）
  - `app/src/shared/sync/changeLog.ts:133`–`:139`、`app/src/main/services/sync/syncEngine.ts:462`–`:496`（对方有该 `sync_uid` 的版本记录——包括已删除的——且基准版本不等，即判冲突）
  - `app/src/main/services/sync/syncEngine.ts:1636`–`:1699`（「保留本机」在本机已无该行时发出删除）；`app/src/renderer/src/components/UnifiedSyncDialog.vue:156`–`:176`（冲突逐条点、逐条确认，无批量）
  - `app/scripts/unified-sync-capture-harness.ts:675`（测试注释："删了再插同一个 sync_uid 会被对方当冲突"）
- **触发条件**：A 机清空本表 / 清空历史工资 / 删除记录并已同步到 B，之后在 A 的回收站恢复该批次。或者 B 在回收站里看到 A 同步过来的批次（`operation_batches`、`record_change_logs` 都同步）并在 B 上恢复。
- **影响**：
  - **在 A 恢复**：A 上恢复完整；B 收到的每一行都是"本机已删、对方插回同一个 `sync_uid`"，全部进冲突列表，一行也不落到 B。清空一张几百上千行的表再恢复，B 上就是几百上千条冲突，只能逐条「采用对端」并逐条确认；如果点「保留本机数据」，会给 A 发删除，把 A 刚恢复的行再删掉。历史工资同理，而且明细冲突要等所属期间先「采用对端」才能处理，否则报"找不到关联记录"。
  - **在 B 恢复**：快照里的 `id` 是 A 的行号。B 上该 `id` 被别人占着就跳过（提示"冲突 N 行"），空着就用 A 的 `id` 和 `sync_uid` 插入，插入的行回到 A 又是一行一冲突。历史明细的 `period_id` 也是 A 的期间 id：期间被跳过时，明细会挂到 B 上碰巧占着这个 id 的期间，即挂到别的月份（B03 范围外线索；怀疑，取决于两台 id 的走向）。
- **证据**：代码路径如上。冲突判定只看 `sync_record_revisions.revision`，不看 `deleted`；冲突判定在应用之前，所以明细不会先因外键报错，而是同样进冲突。反证：①A 上恢复正确，数据不丢；②B 上逐条「采用对端」后能与 A 一致；③harness 注释表明"删了再插同一 sync_uid 成冲突"是已知的引擎行为，差旅那里专门改成"只清空内容、不删行"来绕开，回收站恢复没有绕开。未做两库实测。
- **把握程度**：确定（在 A 恢复的部分，代码路径）；怀疑（在 B 恢复时明细挂错月份）
- **建议优先级**：P2。A 不丢数据，但大批量恢复后另一台实际上跟不上，冲突界面的「保留本机」还会把恢复撤掉；而回收站恢复是清空类操作唯一的后悔药。
- **如何证明**：harness 中 A 插 3 行 → 同步 → 删除 → 同步 → 用原 `sync_uid` 插回 → 同步，断言 B 冲突数为 3、B 行数为 0；对其中一条在 B 点「保留本机」，同步后断言 A 少一行。
- **修复方向**：需业务决定。方向之一：引擎把"本机已删除、对方以基准版本 0 插回同一 `sync_uid`"当作恢复直接应用；或限定只在执行删除的那台机器上恢复（与 -05 反月结的口径一致）。涉及 `syncEngine.ts`，需人工确认。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### R-GZ-20261013-22：在另一台机器上「撤销退休」按原机的整数 id 删除退休工资行，可能删掉别人，并同步回原机

- **类型**：缺陷
- **模块**：B04（跨机器整数 id；代码属 B09 在职转退休）
- **位置**：
  - `app/src/main/services/activeRetirementTransfer.ts:110`–`:128`（转退休时把本机新插入的退休行 `id` 记进 `operation_batches.meta_json.insertedRetiredIds`，注释写"据此精确删除"）
  - `:595`–`:619`（撤销时从 meta 读出这些 id）、`:748`–`:773`（`DELETE FROM 退休工资 WHERE id = ?`，不核对证件号码或 `sync_uid`）、`:666`–`:690`（预检也只按 id 数行）
  - `:637`–`:651`（"已撤销过"用本机批次 id 去比 meta 里的 `sourceBatchId`；另一台机器上同一批次的 id 不同，认不出）
  - `app/src/renderer/src/components/SettingsDialog.vue:499`–`:506`（确认框显示 meta 里原机那个人的姓名、证件号，以及"删除退休工资 N 行"）
  - `operation_batches` 登记为 `sync`，`meta_json` 原样过机器；整数 `id` 列不过机器（`app/src/shared/sync/columnPolicy.ts:119`）
- **触发条件**：A 机给某人办了转退休并同步到 B；之后在 B 的设置 → 回收站，对这条"人员转退休"点「撤销退休」。B 的 `退休工资` 里恰好有一行的本机 `id` 等于 A 当时记下的 id。两台机器的行号各自递增：B 做过更多导入或清空重导、或首次同步前 B 的自增序号更大时，A 的新行号在 B 上通常已被别人占用。
- **影响**：B 删掉的是**另一位退休人员**的退休工资行，而确认框和结果提示显示的都是要撤销的那个人，看不出删错了人。删除会被同步采集，A 上那位退休人员的同一行（同 `sync_uid`）也被删掉。这次删除的快照记为 `archive`，回收站只列 `delete` / `clear` / `wipe`（`operationLog.ts:156`），所以在回收站里看不到、不能一键恢复。真正该撤的人在 B 上仍留在退休工资里。A 已撤销过的批次在 B 上仍显示可撤销，重复撤销同样会走到按 id 删除这一步。
- **证据**：代码路径如上。反证：①两台机器的 id 恰好一致时（例如 B 是全新安装、按 A 的行顺序收到全部行且 A 没有空洞），删的是对的人；②A 的 id 超出 B 的最大行号时只提示"另有 N 行已不存在"，无害；③在 A 上撤销完全正确；④在职行插回时若原 `id` 被占会跳过，但不影响退休行的删除照常执行。未做两库实测。
- **把握程度**：很可能（是否删错取决于两台机器行号的走向）
- **建议优先级**：P1。删掉的是真实人员的工资行，两台机器同时丢失，回收站里找不回，提示文字还掩盖了错误。与 -09 同类（按本机 id 跨机器操作），但这里是删除而不是改值，也没有"值刚好相等"的附加条件。若用户认为"在另一台撤销"这个前提与 -09 一样少见，可按 -09 的口径定为 P2。
- **如何证明**：两库测试：先在 B 的 `退休工资` 多插几行使 B 的自增序号领先，A 转退休一人并同步到 B；在 B 上对该批次调用 `revertActiveRetirement`，断言 B 上被删那一行的证件号码与 meta 中的 `idCard` 不同；同步回 A，断言 A 也少了那个人。
- **修复方向**：转退休时一并记下退休行的 `sync_uid`，撤销时按 `sync_uid` 或"证件号码 + 批次"定位并在删除前核对身份；"已撤销过"按批次的 `sync_uid` 判断。或按 -05 的口径限定只在办理转退休的那台机器上撤销。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### R-GZ-20261013-23：「字段结构」里新加的字段只在本机建列，另一台机器增量同步时静默丢掉这一列的值

- **类型**：缺陷
- **模块**：B04 同步引擎（与 B29 字段结构交界）
- **位置**：
  - `app/src/main/services/worksheetFields.ts:106`–`:118`（保存字段时对本机表 `ALTER TABLE ADD COLUMN`，列名取字段名，见 `app/src/shared/worksheetColumns.ts:4`–`:14`）；字段定义写进本机程序目录下的 `worksheets-retained.json`（`app/src/main/db/metadata.ts:26`–`:28`），不参与同步
  - `app/src/main/services/sync/syncEngine.ts:252`–`:258`（增量接收时，本机没有的列直接丢弃，不报错不提示）；对比：基线导入会检查缺列并拒绝（`:1245`–`:1251`）
  - `app/src/main/services/sync/syncCapture.ts:155`–`:159`、`:192`–`:194`（更新触发器只比较建触发器时已有的列）；`worksheet:save-fields`（`app/src/main/ipc/handlers/worksheetDataIpc.ts:28`–`:31`）保存后不重建触发器，要等下一次同步或重启
  - 入口：工作表工具栏「字段结构」（`app/src/renderer/src/components/WorksheetView.vue:656`）
- **触发条件**：在一台机器上给某张工作表新增一个自定义字段并填值，另一台没有加同名字段。
- **影响**：
  - 另一台收到的每一行都缺这一列的值，不报错，同步结果里也没有提示，两台数据从此不一致。版本号相同，版本闸门挡不住。违反 Unified Sync 3、5（缺列不得静默跳过）。
  - 新加列之后、下一次同步或重启之前，只改这一列的编辑不会被采集，永远发不出去；要等该行其他字段被改时才会把当前值带出去。
  - 两台都加了同名字段才能互通；列名取字段名，一台改名一台没改时同样静默丢失（未展开）。
- **证据**：代码路径如上；`resolveIncomingValues` 只保留本机现有的列。反证：①随程序升级加的列两端同版本后都有，不受影响；②首次同步会拒绝缺列的包；③若两台都没用过自定义字段则不触发——是否在用无法确认（不读真实数据）。
- **把握程度**：确定（代码路径）
- **建议优先级**：P2。违反同步硬规则，静默且难发现；但只影响用户自定义字段，不影响标准列。若确认两台都没用自定义字段，可降为 P3。
- **如何证明**：harness 中只给 A 的 `business_records` 加一列并赋值，再改一次其他字段，同步到 B，断言 B 收到了该行但没有该列，且同步结果没有警告、`failedPackages` 为 0。
- **修复方向**：增量接收遇到本机没有的列时拒收整包并提示"两端字段结构不一致"（与基线一致）；保存字段后立即重建该表的采集触发器。字段结构本身是否同步属业务决定。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### R-GZ-20261013-24：发票疑似重复标记 dup_warning_id 存本机行号并原样同步，另一台提示"疑似与记录 #N 重复"指向错误的发票

- **类型**：缺陷
- **模块**：B04（跨机器整数 id；代码属 B23 发票）
- **位置**：`app/src/main/reimbursement/db/migrations/011_invoice_dedup.sql:5`（`dup_warning_id INTEGER`，未声明外键）；`app/src/main/reimbursement/repositories/index.ts:89`–`:98`、`:120`–`:134`（写入命中发票的本机 `id`）；`app/src/shared/sync/columnPolicy.ts:89`–`:112`（未列为本机列，`invoice` 整行同步）；`app/src/renderer/src/reimbursement/modules/reimbursement/views/InvoiceList.vue:2110`–`:2116`（提示文字显示 `#${dup_warning_id}`）
- **触发条件**：A 机录入一张疑似重复的发票（带 ⚠ 标记），同步到 B。
- **影响**：B 上该发票的提示写"疑似与记录 #N 重复"，N 是 A 的行号，在 B 上指向另一张发票或不存在。点开详情时按收款人 + 开票日期 + 金额实时重查（`InvoiceList.vue:2135` 起），详情列表是对的，所以只误导提示文字。
- **证据**：引擎只映射 `PRAGMA foreign_key_list` 里声明的外键（`syncEngine.ts:194`），这一列没有声明。反证：详情重查正确；⚠ 是否显示两边一致。
- **把握程度**：确定
- **建议优先级**：P3。只影响提示里的编号。
- **如何证明**：两库同步一张带 `dup_warning_id` 的发票，断言 B 上的值等于 A 的行号，而不是 B 上对应发票的行号。
- **修复方向**：提示里不显示行号（改显示对方的发票号码），或把该列登记为本机列、由各机自行重算。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### R-GZ-20261013-25：同步包没有体积控制：对方未确认时每轮都生成全量超集包，变更日志永久保留整行副本，单包超过 512 MB 时接收端整轮中止

- **类型**：潜在风险
- **模块**：B04 同步引擎
- **位置**：
  - `app/src/main/services/sync/syncEngine.ts:843`–`:850`（只要有未确认变更，每轮都写一个包含全部未确认变更的新包）；`app/src/main/services/sync/autoSync.ts:24`（默认 20 分钟一轮）
  - `syncEngine.ts:928`–`:930`（导出时把整行内容写进 `sync_change_log.payload_json`）；全库只有基线清空和重建同步会删这张表（`:595`、`:1469`），确认后不清理
  - `app/src/main/services/sync/syncPackageFile.ts:173`–`:188`（先加密再 DEFLATE，密文压缩不了，包体积约等于 JSON 明文）
  - `syncEngine.ts:1316`（接收端 512 MB 上限，抛错位置在单包 try（`:1337`）之外：整轮同步失败，后面的包不再处理，本机这一轮也不发包）；发送端没有对应的上限
- **触发条件**：一次大批量变更（清空历史工资：两表每行一条删除，外加 `record_change_logs` 每行约 7 KB `raw_json` 的整行快照；清空 / 恢复工资表），并且对方几天没同步或因 -20 卡住。
- **影响**：①对方不消费期间，目录里每 20 分钟多一个包含全部积压的包，接收端每轮要逐个读入、解密、解析（已应用的按编号跳过，但仍整包读）；②`sync_change_log` 里的整行副本只增不减，数据库和全量备份随之变大；③单包一旦超过 512 MB，接收端每轮读到它就整轮失败、本机也不再发包——双向停摆，而发送端下一个包只会更大。
- **证据**：代码路径如上。反证：①两台机器经常同步时，包很快被对方删掉，积压不会形成；②512 MB 是否可达取决于人数和历史月数，本次不读真实数据，无法量化（按每行快照约 7 KB 加两层 JSON 转义粗估，约 5 万行历史明细接近上限）。
- **把握程度**：确定（机制）；怀疑（实际是否会达到上限）
- **建议优先级**：P3。没有证据表明已经发生；一旦发生是双向停摆，只能重建首次同步。
- **如何证明**：harness 中让接收端不同步、发送端连续同步 5 次，断言目录里有 5 个包且每个都含全部变更；在目录里放一个超过 512 MB、文件名符合格式的文件，断言 `performUnifiedSync` 整体抛错、本轮没有发出的包。
- **修复方向**：目录里已有本机未被消费的包时用新包替换而不是新增；把 512 MB 检查移进单包的 try，并在发送端同样检查；已确认变更的 `payload_json` 可清空。涉及 `syncEngine.ts`，需人工确认。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### R-GZ-20261013-26：同步引擎的失败路径没有测试：失败包重试、撞唯一键、增量缺列、版本不一致的拒收与隔离、删后重插

- **类型**：测试缺口
- **模块**：B04 同步引擎
- **位置**：`app/scripts/unified-sync-capture-harness.ts`（`test:unified-sync-capture`，唯一驱动 `performUnifiedSync` 的回归）；`app/tests/unit/syncKernel.test.ts:68`–`:105`、`:354`–`:399`、`app/tests/unit/syncPackageFile.test.ts:80`（版本判定、撞车文字都只测纯函数）
- **触发条件**：今后改动 `applyIncomingChanges`、`performUnifiedSync` 的失败分支、`quarantineNote`、`collectIncrementalPayload` 的冻结逻辑。
- **影响**：harness 覆盖了正常路径（基线、增量增删改、两种冲突处理、重叠包、父子顺序、基线缺表拒绝、基线中断续导），但下列行为没有任何用例：包应用失败后整包回滚、下一轮重试；撞唯一键后的提示与解开方式；增量包含本机没有的列；版本不一致的包移入「已拒收」、对方升级后未确认变更重发；同一 `sync_uid` 删后重插；超限包。-20、-21、-23、-25 涉及的行为被改动时，不会有测试变红。
- **证据**：在 `app/tests`、`app/scripts` 中搜索 `quarantine`、`已拒收`、`restoreRecycleBinBatch`、`revertActiveRetirement`，无同步相关用例；harness 对 `failedPackages` 只断言为 0（`:785`、`:798`、`:811`）。
- **把握程度**：确定
- **建议优先级**：P3。现有正常路径有覆盖，缺的是失败路径的防回归。
- **如何证明**：把 `syncEngine.ts:1325` 的 `quarantineNote` 调用去掉，运行 `npm.cmd run test` 与 `npm.cmd run test:unified-sync-capture`，仍全部通过。
- **修复方向**：在 harness 里按 -20、-21、-23、-25 的"如何证明"各补一个用例，外加一个"版本不一致的包被隔离、升级后重发"的用例。
- **状态**：待确认
- **审查版本**：main / `9ea294e`

### 覆盖说明

- **已审查**：`syncEngine.ts`（全文）、`syncPackageFile.ts`、`syncPackageCrypto.ts`、`shared/sync/protocol.ts`、`changeLog.ts`、`columnPolicy.ts`、`uniqueCollision.ts`、`packageNaming.ts`（全文）；为回答本批的问题顺带看了 `syncCapture.ts`（全文）、`syncRegistryStore.ts`（全文）、`shared/syncTableRegistry.ts`（全文）、`unifiedSyncIpc.ts`、`autoSync.ts`（调度与通知段）、`UnifiedSyncDialog.vue`（结果、冲突、重建段）、`db/connection.ts`（事务排队与外键开关）、全部 `REFERENCES` 声明与 `_id` 整数列、`operationLog.ts`（回收站恢复）、`activeRetirementTransfer.ts`（转退休记录与撤销）、`worksheetFields.ts` / `metadata.ts`（自定义字段）、`main.ts`（启动校验与开关）、`reimbursement/register.ts`、`moduleFeatures.ts`；测试 `syncKernel`、`syncPackageFile`、`unified-sync-capture-harness.ts`。
- **未审查**：`syncIdentity.ts`、`syncSchema.ts`、`syncInitialPackage.ts`、`syncSalaryInvalidation.ts` 的内部逻辑（B05）；首次同步中断期间业务表是半套数据时，界面是否阻止继续操作（B05）；自动同步通知在界面上的表现（B05）；`app_settings` 白名单内容（B05）；JSON 列里还有没有其他被当作行定位依据的整数 id——只核对了转退休和回收站两处，其他批次类型（调资、月结等）的 meta 未逐一核对。未运行应用、未接触真实数据、未做两库实测（只运行了现有 harness）。

### 范围外线索（未展开）

- B06 / B29：自定义字段的定义写在程序目录的 `worksheets-retained.json`（`metadata.ts:7`–`:13` 优先取 `process.resourcesPath`），升级安装是否会覆盖掉用户加的字段定义（表里的列还在、界面上字段消失），未核实。
- B09：「撤销退休」的删除快照记为 `archive`，回收站不列出，本机误删也无法从回收站恢复（与 -22 同一位置，本机场景未单报）。
- B05：首次同步中断后，业务表是清空后的半套数据，用户在补导前继续工作会怎样，未核实。
