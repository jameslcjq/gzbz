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
   乡镇补贴 / 预算三张表 / 回传一体化 / 凭证合并 PDF / 报账业务导出. **Flat — no subdirectories**,
   so producers must embed period/timestamp in the filename and never overwrite (auto `(n)` suffix
   via `getUniqueDataOutputPath`). **No exceptions.** (经费年报 used to be the one exception, keeping
   `经费年报\<年>\`; that whole module was deleted on 2026-08-08 — only the two `funding_report*`
   tables remain, registered as `deprecated` so old data and startup validation stay intact.)
3. `工资数据` — only monthly payroll month-close archives, keeping the `YYYY-MM` structure.

Path helpers live in `app/src/main/config/paths.ts` (`getDataOutputPath` / `getUniqueDataOutputPath`
/ `getSalaryOutputPath` / `getSalaryPeriodOutputPath` / `resolveSalaryPeriodOutputDirForRead`).
Roots are defined once in `app/src/shared/payrollInstance.ts` (`salaryOutputRoot` / `dataOutputRoot`
/ `legacySalaryOutputRoot`). The old in-`gzbzdata` `工资数据` remains as `legacySalaryOutputRoot`, a
read-only fallback (old files are **not** migrated); period-scoped reads fall back to it. Both backup
systems (`backup.ts` full backup, `globalBackupService.ts`) must include the two new top-level roots.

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
   - If content verification fails, fall through to normal content inference. This keeps broad keywords such as `其他人员` from hijacking integrated salary detail into a budget worksheet.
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

## Local-Master Cutover (工资本地主本)

Plan: `docs/待审核方案-工资本地主本改造.md`. Inventory: `docs/raw_json消费者盘点.md`.

The switch is `UnitSettings.localMasterCutoverPeriod` (`YYYYMM`). **When it is unset, every
rule below is inert and the system behaves exactly as before** — this is the rollback safety
net. Never make local-master behaviour unconditional.

> **⚠ Current state (2026-08-08): the code is live, the UI entries are not.** The seven
> local-master workflows (月结快照 / 月结验收比对 / 人工核对确认 / 从一体化补入新增人员 /
> 反月结 / 生成一体化回传文件 / 按当月工资更新人事信息) were **intentionally removed** from
> `workflowRegistry.ts` and from the MonthlyPayrollPage panel. The services, the gates and the
> cutover switch in 单位设置 all still exist and still fire.
>
> **This makes the cutover field a trap: setting it stops integrated auto-import
> (`assertNotLocalMasterPeriod` is still active) while offering no local workflow to replace it,
> and 月结快照 cannot be reached to satisfy the seal gate.** Leave the field empty until the
> entries come back. Before re-exposing them, re-read rule 3 — the seal gate needs at least one
> of its two satisfaction paths wired, or the month can never be closed.

1. Periods `>=` the cutover month are **local-master**: the three salary tables are the working
   master for that month. Decide with `isLocalMasterPeriod` / `integratedImportRole`
   (`app/src/shared/localMasterCutover.ts`) — never re-implement the comparison.
2. **After the cutover the integrated export must never overwrite the three tables.** It is
   demoted to a reconciliation report (`integratedAutoImportGuard.ts` rejects auto-import and
   points at 月结验收比对). Rule 8 above still governs pre-cutover periods.
3. Monthly cycle: 月份滚动 → edit locally → 生成一体化回传文件 → import into the integrated
   system → payment → **月结验收 → 月结快照 sealed**.
   Reconciliation passing is an *enforced* gate, not a convention: every 验收 writes a
   `local-master.reconcile` operation batch carrying the period, the verdict, and a
   **fingerprint of the three tables at that moment** (`app/src/shared/localReconcileState.ts`).
   `saveLocalSalarySnapshot` refuses to seal when there is no record, the record failed, or the
   fingerprint no longer matches (i.e. the data changed after it passed). Inert when the cutover
   is unset. Two ways to satisfy the gate, both writing the same record:
   - **月结验收比对** — machine diff against the integrated export file (default; 0.005 tolerance);
   - **人工核对确认** — a human signs off after checking in the integrated UI, for deployments
     that cannot get the export file back (内外网隔离). Weaker, so `bySignoff` marks it and the
     seal result states which method was used — but the fingerprint invalidation applies equally.
   (The inbound 工资表回传包 `.ljgzback` used to be rejected here by an explicit guard. That guard
   and the whole ferry subsystem were deleted on 2026-08-08 — there is no回传包 to reject any more.)
4. History archive is a single timeline in `历史工资信息表`, tagged by
   `history_salary_periods.snapshot_source` (`integrated` = 回补, `local` = 本地快照) and
   `sealed`. Two invariants, enforced by `historyPeriodWriteRejection`:
   - a sealed period is read-only — corrections go through 补发/补扣 in the current month;
   - **a `local` period must never be overwritten by an integrated sync.** Without this,
     one "resync this month" silently destroys the local master. This is the single real trap
     found by the raw_json inventory; keep its regression coverage.
5. Salary→HR write-back (`hrSalaryWriteback.ts`) may only run for a local-master period.
   Historical workflows (更新预算, 生成工资年报) read by period and must never write HR data —
   using last December's amounts would push already-promoted staff back to old grades.
6. Field ownership follows the golden-source model: **工资看期间, 人事看最新.** Salary values are
   read for the selected period; HR attributes are read as the current value from 人事信息.
   Derived tables (预算三表, 工资年报) never write back into 人事信息.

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

Local-master cutover code:

- `app/src/shared/localMasterCutover.ts` (cutover parsing + `isLocalMasterPeriod` / `integratedImportRole`; unset = legacy behaviour)
- `app/src/shared/salaryReconcile.ts` (pure月结验收比对: pairing, 0.005 tolerance, four diff states)
- `app/src/shared/localReconcileState.ts` (验收留痕 + 封存门禁: 内容指纹、三种拦截、人工核对确认)
- `app/src/shared/historySalary.ts` (`historyPeriodWriteRejection` — sealed / local-owned write gate)
- `app/src/shared/hrSalaryDerivation.ts` (③区字段推导; empty lookup result must write nothing)
- `app/src/main/services/localSalarySnapshot.ts` (三张表 → 历史工资档案的映射)
- `app/src/main/services/localSalaryCycle.ts` (月份滚动 + 验收比对 + 人工核对确认 + 封存门禁)
- `app/src/main/services/hrSalaryWriteback.ts` (当月工资 → 人事信息③区)
- `app/src/main/services/integratedSalaryExportFile.ts` (生成一体化回传文件)
- `app/scripts/local-master-cycle-harness.ts` (`npm run test:local-master-cycle` 端到端回归)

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

Any change touching the cutover switch must keep the "unset = legacy behaviour" assertions green.

If the user asks for a packaged installer, or the change affects production-visible packaged behavior, build and verify the installer.
