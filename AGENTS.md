# Gongzi Project Rules

These rules are part of the repository and apply to AI coding agents and human maintainers working on this project.

Project paths:

- Repo root: `E:\工资报账`
- App root: `E:\工资报账\app`
- Instance 1 data root: `D:\laojiu\gzbz\gzbzdata`
- Instance 1 program root: `D:\laojiu\gzbz\gongzibaozhang`
- Instance 1 data import root: `D:\laojiu\gzbz\数据导入`
- Instance 1 default import monitor folder: `D:\laojiu\gzbz\数据导入`
- Instance 1 salary output root (工资数据): `D:\laojiu\gzbz\工资数据`
- Instance 1 data output root (数据输出): `D:\laojiu\gzbz\数据输出`
- Instance 2 data root: `D:\laojiu\gzbz2\gzbzdata`
- Instance 2 program root: `D:\laojiu\gzbz2\gongzibaozhang2`
- Instance 2 data import root: `D:\laojiu\gzbz2\数据导入2`
- Instance 2 default import monitor folder: `D:\laojiu\gzbz2\数据导入2`
- Instance 2 salary output root (工资数据2): `D:\laojiu\gzbz2\工资数据2`
- Instance 2 data output root (数据输出2): `D:\laojiu\gzbz2\数据输出2`

## Output Directories

Three top-level, sibling business folders (do not bury outputs back inside `gzbzdata`):

1. `数据导入` — inputs (monitor root; `下载待识别` staging under it).
2. `数据输出` — every generated output **except** monthly payroll: 社保个税 / 绩效 / 统计报表 /
   乡镇补贴 / 回传一体化 / 凭证合并 PDF / 报账业务导出. **Flat — no subdirectories**,
   so producers must embed period/timestamp in the filename and never overwrite (auto `(n)` suffix
   via `getUniqueDataOutputPath`). **No exceptions.** (经费年报 used to be the one exception, keeping
   `经费年报\<年>\`; that whole module was deleted on 2026-08-08 — only the two `funding_report*`
   tables remain, registered as `deprecated` so old data and startup validation stay intact.)
3. `工资数据` — only monthly payroll month-close archives, keeping the `YYYY-MM` structure.

Path helpers live in `app/src/main/config/paths.ts` (`getDataOutputPath` / `getUniqueDataOutputPath`
/ `getSalaryOutputPath` / `getSalaryPeriodOutputPath` / `resolveSalaryPeriodOutputDirForRead`).
Roots are defined once in `app/src/shared/payrollInstance.ts` (`salaryOutputRoot` / `dataOutputRoot`
/ `legacySalaryOutputRoot`). The old in-`gzbzdata` `工资数据` remains as `legacySalaryOutputRoot`, a
read-only fallback (old files are **not** migrated); period-scoped reads fall back to it. `backup.ts`
(full backup) must pack both top-level roots (`salary-output` / `data-output`) and accept them on restore
via the shared `BACKUP_ROOT_KEYS`. `globalBackupService.ts` no longer creates backups — it only restores
old-format `.zip` packages, and that restore must write both roots back.

## Feature Freeze (功能冻结) — 2026-08-09 起

**这个系统不再添加新功能。** 当前范围已经覆盖业务需要，剩下要做的是把已有功能做稳、
做简单、把死代码清掉。

对 AI 代理的硬性要求:**用户每次提出新增功能时，先提醒这条规则，再问是否确认。**
不要直接开工，也不要因为"顺手"就加。提醒话术要具体，例如:

> 这条是新功能。按 AGENTS.md 的功能冻结规则，先提醒一下:当前阶段的方向是只做
> 稳定性、简化和清理。确认要做吗?确认的话我就开始。

用户明确确认后照做，不必反复劝阻——提醒一次就够。

**这条规则本身只能由用户明确指示删除**，不要因为"看起来过时了""项目又开始开发了"
之类的推断自行移除。

什么**不算**新功能，不需要提醒:

- 修 bug、补错误处理、改文案
- 性能优化、拆分大文件、删死代码
- 已有功能的口径修正（业务规则本来就该是那样）
- 文档、注释、测试
- 依赖升级、构建与打包问题

什么**算**新功能，需要先提醒:

- 新的页面、菜单项、按钮、工作流
- 新的业务表、新的导入/导出格式
- 新的外部集成（门户接口、站点对接、云端服务）
- 给已有功能加"顺便还能……"的额外能力

## 预算模块已删除（2026-09-19）

预算三张表（事业在职在编 / 事业退休 / 其他人员）报给财政局，一年报一次、口径每年变，
而改一行就要升版本、打包、两台机器都装、两端版本严格一致才能同步——维护成本和使用
频率完全不成比例。实际工作已改由 `D:\预算` 下的 VBS 脚本完成：输入是一体化**原样下载**
的预算人员表（4 个 sheet，含 `sourceElementSheetName29/97` 这类系统内部 sheet）+ 工资条 +
人员明细导出，就地更新后输出「核对后」工作簿和「核对差异」清单，整条链路不经过本程序。
那份脚本已迭代到 v17，差异清单覆盖了原「更新预算」的全部类别（跨表自动新增、人员类别
变化、同名不同证件只记差异不改数据），口径的真实归属已经在它那边。

做法与 2026-08-08 的经费年报一致：**删功能、留表**。

- 已删除：更新预算 / 生成预算表格两个工作流、预算 xls 导入与门户被动拦截入库、
  预算在职→人事信息主表同步、预算受控字段规整、预算三表的 md_status 状态视图与手工设置、
  工资卡从预算回填人事信息、工资年报「学历」回退到预算在职的第三顺位。
- 保留：`预算在职` / `预算退休` / `预算其他` / `预算行政在职` / `预算行政离退休` /
  `退休养老金` 六张表的**数据**。它们已从 `docs/data/worksheets-retained.json` 移除，
  因此必须在 `syncTableRegistry.ts` 的 `STATIC_TABLE_RULES` 里静态登记为 `deprecated`——
  否则老库里表还在、`classifySyncTable` 认不出，启动时的严格校验会直接把程序拦停。
- 不受影响：`人员明细导出`（核算新房补要用）、一体化门户的「预算执行模块」页签与
  预算项目编码读取（那是报账凭证用的）、人员经费预算录入（salaryPlanInput）。
- 门户下载到的预算人员表现在只落「下载待识别」，不再自动入库，界面提示改为让用户取给 VBS。

要恢复预算模块就是重新加入口，属于新功能，按上面的功能冻结规则先确认。

## General

1. Preserve the existing business workflow unless the user explicitly changes the business decision.
2. Do not silently replace the salary workbook source mode with integrated payroll tables.
   - `salary-workbook` and `integrated` are both long-term modes.
   - The salary workbook remains the default mode unless the user explicitly approves a change.
3. Persist and display `dataSourceMode` consistently in backend input, saved runs, history, and generated output.
4. Enforce current-month-only processing in both renderer and main-process/backend paths when this business rule applies.
5. Preserve user-refined Chinese labels and history table column order unless the user asks for a wording or layout change.

## Clean-Build Splittability (干净版可拆性)

Plan: `docs/待实现计划-干净版拆分（对外推广版）.md`.

A portal-automation-free "clean" build (for selling to other schools) is **planned but not yet
implemented**. The injection build stays for in-house use. These rules exist so that ordinary
feature work and bug fixes never quietly make the split impossible — they apply **now**, to
every change, not only when the split is built.

> **There is no build-flavor mechanism any more.** The runner flavor was deleted on 2026-08-08
> (`APP_FLAVOR`, `shared/appFlavor.ts`, `RunnerCockpit.vue`, both `electron-builder.runner*.yml`,
> and the whole `services/exchange/` ferry subsystem). Today one build ships to both machines and
> they exchange data through 「同步数据」. The clean build, when it happens, will be gated by the
> `__*_AUTOMATION_ENABLED__` compile flags — not by a flavor.

1. **Build-time switches must never affect data structure.** They may only change UI visibility and
   feature entry points. They must never change table creation, migrations, or
   `app/src/shared/syncTableRegistry.ts`. Tables behind removed features (e.g.
   `reimbursement_push_inbox`) still get created in every build — `syncEngine.ts` compares
   `schemaVersion` and `appVersion` between the two clients and rejects a mismatched package.
2. **New business features default to the clean side** — no webview, no injected script, no portal
   API. Portal-dependent code lives under `renderer/src/integration/` or
   `reimbursement/modules/integration/`, is reachable only from the 「一体化系统」 module, and must
   stay an *optional accelerator*. Acceptance test for any new feature: **with the portal automation
   deleted, does the workflow still close via 导出文件 → 导入 → 生成一体化回传文件?** It must.
3. **Portal dependencies must not leak into main-process business services.** `main/services/**`
   must not reference the portal host, portal tokens, or injection results; take portal data as an
   imported file, or have the renderer pass the result down.
4. **Keep import classification hard-coded, not user-configurable.** Same city ⇒ same 财政局 ⇒ same
   export formats. The content-based worksheet inference rules are an asset here; making them
   user-mapped would destroy both determinism and supportability.
5. **License checks stay at the write layer** (`main/ipc/ipcSecurity.ts` channel table), never in
   the UI. New IPC channels are license-checked by default; mark `licenseFree` only for channels
   genuinely unrelated to business data.
6. **App version stays monotonic and shared.** `syncEngine.ts` compares `appVersion` by exact string
   equality, so the version must never go backwards and both instances must ship the same version
   from the same commit.

## Unified Sync Rules

These rules are mandatory for all future database and worksheet development.

1. Every newly added business table and worksheet-backed table must participate in the unified two-client sync by default.
   - A feature that adds a business table is not complete until that table can be transferred by the single `同步数据` workflow.
   - Do not leave a new business table silently unclassified or local-only.
2. The same change that creates a new business table must also:
   - register it in `app/src/shared/syncTableRegistry.ts` as `sync`;
   - ensure it receives `sync_uid`, change-capture triggers, baseline handling, incremental handling, and conflict handling;
   - map declared foreign-key relationships through the related record's `sync_uid`, not through machine-local integer IDs;
   - preserve every business field, while explicitly listing any machine-local path, cache, token, attachment, or runtime-state field that must not cross machines;
   - add regression coverage for first baseline transfer and later incremental insert/update/delete synchronization.
3. A new column on an existing synchronized table must also synchronize automatically after both clients upgrade and restart, unless it is explicitly documented and tested as machine-local or derived.
4. Exceptions are limited to synchronization infrastructure, machine-bound credentials/settings, caches, temporary/import ledgers, and safely rebuildable derived data.
   - Every exception must be explicitly registered as `local` or `derived`, include a reason in the registry, and have a regression assertion.
   - Unknown or unclassified tables must be treated as a release-blocking validation failure; a log-only warning is not sufficient for newly shipped schema changes.
5. Any synchronization schema change requires both clients to be upgraded to the same application/schema version before exchanging packages. A missing table or field on either client must never be silently skipped.

## Salary Import Rules

These rules are critical. Do not undo them during refactors.

1. Keep the import monitor folder at the current instance's fixed import root.
   - Instance 1 uses `D:\laojiu\gzbz\数据导入`.
   - Instance 2 uses `D:\laojiu\gzbz2\数据导入2`.
   - It is used for both direct salary detail imports and monthly payroll source files.
   - Do not change the default to a subdirectory under the instance data root.
   - Reimbursement invoice/image/workbook imports also use the same current-instance import folder.
   - Processed import files are moved into `已导入` or `导入失败` under the current-instance import root; do not use English `imported` / `failed` names under the import root.
2. Classify salary-related spreadsheets by workbook content, not by file name.
   - File names may be used for display, logging, archive names, or user messages only.
   - Do not decide `工资表`, `专项处理文件`, `在职工资`, `退休工资`, or `其他工资` from words in the file name.
   - Use worksheet names, header rows, and data-column meaning.
3. Monthly payroll source files are reserved for special processing only when their content matches the source format.
   - Salary source workbook examples include columns such as `身份证号`, `姓名`, `岗位工资`, `薪级工资`, and `实发工资合计`.
   - Tax source workbook examples include columns such as `证件号码`, `税款所属期起`, `税款所属期止`, and tax amount fields.
   - Social-security source workbook examples include columns such as `费款所属期起`, `费款所属期止`, `征收项目`, `征收品目`, and amount fields.
   - Known names such as `512扎下小学.xlsx`, `202605_税款计算_工资薪金所得.xls`, and `社保费未申报汇总信息.xls` are regression examples, not name-matching rules.
4. Integrated salary detail workbooks must import directly into the local database when their content matches direct-import tables.
   - Direct-import targets include `在职工资`, `退休工资`, and rows split into `其他工资`.
   - Such workbooks must not be held as monthly special-processing files.
   - Reporting import success with `成功0行` is not a valid business result. Show a clear skip or failure reason unless a workflow explicitly defines empty import as valid.
5. Infer salary detail target sheets from row content and columns.
   - Use fields such as `工资类别名称`, not the workbook file name.
   - `工资类别名称` containing `退休` or `离休` maps to `退休工资`.
   - `工资类别名称` containing `其他`, `遗属`, or `遗补` enters the `退休工资` import path so the split rule can route rows correctly.
   - Other integrated salary detail rows map to `在职工资`.
6. `其他工资` is a split result from `退休工资`.
   - Do not choose `其他工资` by file name.
   - The retirement detail import split currently uses `备注一`: matching non-empty rows route to `其他工资`, and the rest remain `退休工资`.
7. File-name aliases (`fileNameAliases` in `worksheetInference.ts`) are candidates only, never final decisions.
   - After a name alias hits, confirm the workbook content before routing (the multi-row title row must contain the config's `titleKeyword`).
   - If content verification fails, fall through to normal content inference. This is what keeps a broad keyword such as `其他人员` from hijacking integrated salary detail. (The budget aliases that motivated this rule are gone with the module; the rule stands for whatever aliases exist.)
8. **The three salary tables (`在职工资`, `退休工资`, `其他工资`) are the local authoritative source.
   Import never modifies an existing row: empty table ⇒ full import, non-empty ⇒ append-only.**
   (`app/src/shared/integratedSalaryImportMode.ts`, applied in `insertRowsAsBatch`; the plan is
   filtered to `action === 'insert'` before the diff summary, so the confirm prompt never fires.)
   - Salary changes are made here first and then fed to the integrated system. Letting an
     integrated export rewrite existing rows lets the downstream overwrite the upstream — one
     mis-dropped file wipes a month of manual adjustments.
   - **To replace the data wholesale, clear the table first, then import.** Clearing is a separate
     action with its own operation log and recycle bin: the destructive step is taken on its own,
     never smuggled inside an import. 初始化工资数据 enforces the same thing by refusing to run
     while any of the three tables is non-empty.
   - Row identity is 证件号码 partitioned by 工资批次编码, so the same person in a new batch is a
     genuine insert. Rows missing the identity column still abort the import as before.
   - This replaced the earlier "auto-import lands directly, gated by the local-master cutover
     month" rule. A period switch was the wrong tool for a fixed set of write paths — and a switch
     that only half works is worse than none. The count query failing is treated as non-empty
     (append-only): better to under-write than to overwrite.
   - A period guardrail (`integratedAutoImportGuard.ts` / `payrollPeriod.ts`) protects auto-import: the file must carry a single business period, no older than any target table's newest period (blocks stale-file rollback) and no later than the next natural month (allows post-month-close forward roll; blocks abnormal future data).
   - Business order is fixed: finish the current month's payroll first, then run the integrated month-close. The report generator cross-checks this (`assertIntegratedTablesMatchPeriod`): if the three tables were already advanced past the report month, generation is blocked rather than silently computing a wrong month.
   - After a direct integrated import, the file's period marks that month's unarchived runs outdated + `needs-repush` (`markIntegratedPeriodRunsOutdated`).

## Monthly Close (工资月结)

Plan: `docs/已实施-工资本地主本改造.md`. Inventory: `docs/raw_json消费者盘点.md`.

**There is no cutover switch any more.** `UnitSettings.localMasterCutoverPeriod` and
`shared/localMasterCutover.ts` were deleted on 2026-08-09 (`shared/salaryPeriod.ts` keeps only the
period tuple). It gated exactly two things and both are now unconditional; a switch that governed
only half of a behaviour turned out to be worse than no switch at all — it made the settings field
look meaningful while pointing users at buttons that no longer existed.

1. 月结 (`archiveMonthlyPayrollRun`) always does the same three things, in this order:
   **把当月三张表结转进历史工资信息表 → 归档报账文件 → 把三张表推进到下月.**
   Order matters: the advance rewrites 业务年度/月份 in place, so after it the source month is no
   longer in the three tables — archiving after advancing would lose the month.
   - 结转 is `saveAutomaticMonthCloseHistory` (`localSalarySnapshot.ts`); 推进 is
     `advanceMonthCloseWorksheetPeriods` (`monthlyPayrollRuns.ts`). Neither asks for 验收比对 and
     neither needs an extra button — this is the confirmed business rule, do not re-add a gate.
   - Re-running a half-finished 月结 is safe: an already-sealed month is detected, its stored
     records are fingerprinted against the current three tables, and a mismatch is refused rather
     than silently overwritten.
   - `AutomaticMonthCloseHistoryResult.enabled` is now always `true` but must stay in the archive
     batch meta: 反月结 reads it to decide whether the month's history was created by 月结 and may
     be removed. Batches archived while the cutover existed carry `false` — never touch those.
2. The three salary tables hold **only the current month**; history lives in 历史工资信息表.
   Anything that operates on "the month the tables are on" resolves it with
   `resolveCurrentSalaryPeriod()` rather than re-deriving it.
3. Overwrite protection is rule 8 above ("空表全量、非空只增不改"), not a period comparison.
4. History archive is a single timeline in `历史工资信息表`, tagged by
   `history_salary_periods.snapshot_source` (`integrated` = 回补, `local` = 本地快照) and
   `sealed`. Two invariants, enforced by `historyPeriodWriteRejection`:
   - a sealed period is read-only — corrections go through 补发/补扣 in the current month;
   - **a `local` period must never be overwritten by an integrated sync.** Without this,
     one "resync this month" silently destroys the local master. This is the single real trap
     found by the raw_json inventory; keep its regression coverage.
5. **There is no salary→HR write-back.** `hrSalaryWriteback.ts` / `hrSalaryDerivation.ts`
   (工资金额反查 ③区: 薪级/职称/职级/岗位职务/乡镇工作年限) were written and tested but never
   wired to any IPC channel, workflow or button; they were deleted on 2026-09-19 as dead code.
   The rule they existed to enforce still stands and applies to anything that might replace them:
   only the period the three tables are **currently** on may update 人事信息, because HR is a
   "latest value" table. Historical workflows (生成工资年报) read by period and must never write
   HR data — using last December's amounts would push already-promoted staff back to old grades.
   Re-adding the write-back means re-adding an entry point, i.e. a new feature: see the feature
   freeze above.
6. Field ownership follows the golden-source model: **工资看期间, 人事看最新.** Salary values are
   read for the selected period; HR attributes are read as the current value from 人事信息.
   Derived tables (工资年报) never write back into 人事信息.

## Relevant Code

Check these files before changing salary import detection or monthly payroll source behavior:

- `app/src/main/services/excelImportWatcher.ts`
- `app/src/main/services/worksheetInference.ts`
- `app/src/main/services/monthly-payroll/monthlyPayroll.ts`
- `app/src/main/services/monthly-payroll/monthlyPayrollTypes.ts`
- `app/src/main/services/monthly-payroll/monthlyPayrollSources.ts`
- `app/src/main/services/monthly-payroll/monthlyPayrollDataLoaders.ts`
- `app/src/main/services/monthly-payroll/salaryImportWorkbook.ts`
- `app/src/main/services/monthly-payroll/integratedPayroll.ts`
- `app/src/main/services/monthly-payroll/detailImport.ts`
- `app/src/main/services/monthly-payroll/payrollPeriod.ts` (pure period tuple + auto-import guardrail decision)
- `app/src/main/services/monthly-payroll/integratedAutoImportGuard.ts` (DB-side glue for the auto-import period guardrail)
- `app/src/main/services/monthly-payroll/monthlyPayrollPeriodChecks.ts` (`assertIntegratedTablesMatchPeriod` generation-side cross-check)
- `app/src/main/services/excelImport.ts` (`integratedAutoConfirm` option; `commitExcelImportInternal`)

Monthly-close / local-master code:

- `app/src/shared/salaryPeriod.ts` (period tuple + `nextPeriod`; the cutover switch that used to live here is gone)
- `app/src/shared/integratedSalaryImportMode.ts` (空表全量 / 非空只增不改 — the overwrite protection)
- `app/src/shared/localReconcileState.ts` (三张表内容指纹；月结重跑时判断"封存后又改过没有")
- `app/src/shared/historySalary.ts` (`historyPeriodWriteRejection` — sealed / local-owned write gate)
- `app/src/main/services/localSalarySnapshot.ts` (三张表 → 历史工资档案的映射)
- `app/src/main/services/localSalaryCycle.ts` (`resolveCurrentSalaryPeriod`：三张表当前停在哪个月)
- `app/src/main/services/monthly-payroll/activeSalaryChangeFile.ts` (本地数据模式的在职变动回传：对比上月封存，按类别×批次分表；取代了已删除的全量导出 `integratedSalaryExportFile.ts`)
Retiree housing / writeback code (plan: `docs/已实施-退休转换与一体化回传.md`; rules in `docs/business-rules.md`):

- `app/src/shared/retireeHousing.ts` (年度房补公式、自动核算条件、执行三种情况、月度变动比较)
- `app/src/main/services/housing-subsidy/newHousingSubsidy.ts` (核算基数取**上年 12 月历史**，不读当前住房补贴)
- `app/src/main/services/monthly-payroll/retireeHousingChangeFile.ts` (退休房补变动文件，对比上月封存)
- `app/src/shared/backpayPushLedger.ts` + `monthly-payroll/salaryPushPreparation.ts` (补发累加导入的防重复；`monthly_payroll_runs.push_file_results` 逐文件结果参与同步)
- `app/src/shared/retirementImportConflict.ts` (在职/退休换表的导入冲突，写入前整份拦下)
- `app/src/shared/salaryBrief.ts` + `app/src/main/services/salaryBrief/salaryBriefAdjustment.ts` (调资简表比对：人员编号记进人事信息，本地数据模式写在职工资，工资表模式只导出差异清单)
- `app/src/shared/townshipAllowanceCheck.ts` + `app/src/main/services/township-allowance/townshipAllowanceCheck.ts` (乡镇补贴核对：新标准 + 边远补贴对比在职工资其他一)
- `app/src/main/services/loggedFieldUpdates.ts` (上面两项共用的带留痕写入与防覆盖撤销)
- 人员明细导出不再入库（2.6.43）：「调整房补」直接读电子表格；「新房补」表也停用（比对后直接写退休工资），两张表只保留旧数据
- 入口：在职工资工具栏「调资」、退休工资工具栏「调整房补」（`renderer/src/components/SalaryAdjustmentActions.vue`，点了先选文件再开抽屉）；乡镇补贴核对只在乡镇补贴页

- `npm run test:local-master-cycle` 跑 `tests/unit/monthlyPayrollLifecyclePersistence.test.ts`
  与 `tests/unit/integratedSalaryImportMode.test.ts`（此前文档里写的
  `app/scripts/local-master-cycle-harness.ts` 早已不存在）

已删除的模块，不要再照文档去找：`shared/salaryReconcile.ts`、`shared/localMonthCloseState.ts`、
`shared/hrSalaryDerivation.ts`、`main/services/hrSalaryWriteback.ts`，以及 `localReconcileState.ts`
里的验收留痕与封存门禁（`evaluateSealReconcileGate` 等）。普通工资月结**不要求验收比对**是
已确认的业务规则，那套门禁从未接上任何调用路径，2026-09-19 一并清理。

## Validation

After code changes, run project-native checks from `E:\工资报账\app`:

```powershell
npm.cmd run typecheck
npm.cmd run build
```

Version bumps must go through npm so the lockfile follows:

```powershell
npm.cmd version <new-version> --no-git-tag-version
```

Hand-editing `version` in `app/package.json` leaves `app/package-lock.json` behind, and GitHub
Actions (`.github/workflows/ci.yml`) runs `npm ci`, which refuses to install when the two disagree.
That is what kept CI red from 2.0.1 through 2.5.1.

For import-classification changes, add or run regression checks with representative workbook samples:

- monthly salary source workbook
- monthly tax workbook
- monthly social-security workbook
- integrated active salary detail workbook
- integrated retirement salary detail workbook
- retirement detail rows that split into `其他工资`

For local-master changes also run:

```powershell
npm.cmd run test:local-master-cycle
```

月结相关改动必须同时跑上面这条，并保证「空表全量 / 非空只增不改」的断言为绿。

If the user asks for a packaged installer, or the change affects production-visible packaged behavior, build and verify the installer.
