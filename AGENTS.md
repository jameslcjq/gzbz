# Gongzi Project Rules

These rules are part of the repository and apply to AI coding agents and human maintainers working on this project.

Project paths:

- Repo root: `E:\工资报账`
- App root: `E:\工资报账\app`
- Instance 1 data root: `D:\laojiu\gzbz\gzbzdata`
- Instance 1 program root: `D:\laojiu\gzbz\gongzibaozhang`
- Instance 1 data import root: `D:\laojiu\gzbz\数据导入`
- Instance 1 default import monitor folder: `D:\laojiu\gzbz\数据导入`
- Instance 2 data root: `D:\laojiu\gzbz2\gzbzdata`
- Instance 2 program root: `D:\laojiu\gzbz2`
- Instance 2 data import root: `D:\laojiu\gzbz2\数据导入2`
- Instance 2 default import monitor folder: `D:\laojiu\gzbz2\数据导入2`

## General

1. Preserve the existing business workflow unless the user explicitly changes the business decision.
2. Do not silently replace the salary workbook source mode with integrated payroll tables.
   - `salary-workbook` and `integrated` are both long-term modes.
   - The salary workbook remains the default mode unless the user explicitly approves a change.
3. Persist and display `dataSourceMode` consistently in backend input, saved runs, history, and generated output.
4. Enforce current-month-only processing in both renderer and main-process/backend paths when this business rule applies.
5. Preserve user-refined Chinese labels and history table column order unless the user asks for a wording or layout change.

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
8. Integrated salary tables (`在职工资`, `退休工资`, `其他工资`) auto-import directly; do not gate the monitor path behind the "field changed, needs manual confirm" prompt.
   - This system is downstream of the integrated system, which is the authoritative source of these three tables. Periodic re-import of the authoritative source must land directly (`integratedAutoConfirm` in `excelImport.ts`).
   - Only the manual `ImportDialog` path (other channels writing back) keeps the diff-confirm prompt.
   - A period guardrail (`integratedAutoImportGuard.ts` / `payrollPeriod.ts`) protects auto-import: the file must carry a single business period, no older than any target table's newest period (blocks stale-file rollback) and no later than the next natural month (allows post-month-close forward roll; blocks abnormal future data).
   - Business order is fixed: finish the current month's payroll first, then run the integrated month-close. The report generator cross-checks this (`assertIntegratedTablesMatchPeriod`): if the three tables were already advanced past the report month, generation is blocked rather than silently computing a wrong month.
   - After a direct integrated import, the file's period marks that month's unarchived runs outdated + `needs-repush` (`markIntegratedPeriodRunsOutdated`).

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

## Validation

After code changes, run project-native checks from `E:\工资报账\app`:

```powershell
npm.cmd run typecheck
npm.cmd run build
```

For import-classification changes, add or run regression checks with representative workbook samples:

- monthly salary source workbook
- monthly tax workbook
- monthly social-security workbook
- integrated active salary detail workbook
- integrated retirement salary detail workbook
- retirement detail rows that split into `其他工资`

If the user asks for a packaged installer, or the change affects production-visible packaged behavior, build and verify the installer.
