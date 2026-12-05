# Gongzi Project Rules

These rules are part of the repository and apply to AI coding agents and human maintainers working on this project.

本项目已上线，处于维护阶段。首要目标是**稳定**：修复真实问题，不引入新问题，不让旧问题复发。

- 完整维护规范：`docs/maintenance-rules.md`
- 已知问题与踩坑记录：`docs/known-issues.md`（修改任何模块前先查）。已按模块拆分到 `docs/known-issues/`：先看索引，再打开对应分文件
- 架构与核心公共组件清单：`docs/architecture.md`

**规则优先级**：本文件的业务规则（功能冻结、同步、导入、月结、干净版可拆性）与通用维护规则同时生效。两者看起来冲突时，**取更严格的一方**；仍无法判断时，停下来问用户。任何通用规则都不能成为改变业务规则的理由。

---

## 维护硬性规则

1. **先调查，后修改。** 未输出调查结论前不得修改代码（P0 止血除外）。
2. **只改与当前问题直接相关的代码。** 发现其他问题只记录，不顺手修改。
3. **高风险改动必须等待人工确认**（见"人工确认条件"）。
4. **不得让原本通过的测试失败，不得新增类型错误。**
5. **不得删除、跳过或篡改测试断言来让测试通过。**
6. **不得用 try/catch、默认值、类型断言等手段掩盖错误。**
7. **必须分别说明代码、数据、配置、发布四个层面的回滚方式**，无法回滚的必须标为"不可逆"（本项目的特殊约束见"回滚说明"）。
8. **只报告实际执行过的检查。** 未执行的必须写明"未执行"及原因。
9. **不得自主扩大任务边界。** 实际修改超出调查阶段声明的范围时，立即停止，重新做影响分析并等待确认。
10. **不可验证则不得宣称已修复。** 无法完成验证时只能标记"已修改，待验证"。
11. **超过规模阈值即为高风险。** 预计修改超过 5 个业务文件（不含测试）、跨越 2 个以上业务模块，或涉及核心公共组件（清单见 `docs/architecture.md`），必须等待确认。

---

## 实现与复杂度约束

1. **不为猜测的低概率竞态或极端边界增加复杂度。** 可构造复现不等于值得修复。提出新增防护前，必须说明实际触发路径、业务后果、发生概率的依据、计划修改的文件，以及预计新增或修改的业务代码和测试代码量；用户同意后才实施。没有运行数据支持时，明确说明概率未知，不编造百分比，也不把猜测当成高频问题。修改范围仍受前述维护硬性规则约束。
2. **外部数据在对应入口统一校验一次。** 同一信任边界内，已经确定类型并完成校验的值，不在内部流转中反复做防御检查。数据库、文件、网络重新读取的数据在对应入口处理；会随操作变化的业务状态（如月份、余额、版本）按业务要求核验，不因类型正确而省略，也不据此无条件重复校验。
3. **按职责组织函数，不机械拆分。** 不提前抽取只使用一次的简单函数；只有逻辑会复用、封装了复杂逻辑，或代表独立概念时才抽取。主函数以正常业务流程为主，复杂校验和细节放入职责明确的子函数；简单校验就地表达，不为缩短主函数制造额外跳转。
4. **注释只解释不明显的约束和反直觉的逻辑。** 不重复描述显而易见的代码。
5. **生成文件改源头再重新生成。** AI 或工具自动生成的文件不得直接手动修改，应修改其源文件、模板或生成逻辑，再按仓库现有方式生成。
6. **测试真实实现。** 不复制业务逻辑到测试中再验证副本；优先调用真实实现并验证可观察结果，尽量少用 mock。需要隔离外部依赖时，只替换必要边界，不替换待验证的业务逻辑。
7. **沿用仓库现有工具和流程。** 不私自引入仓库未使用的工具、依赖、测试框架或维护流程；确有必要时先说明原因和影响并取得用户同意。

---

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

**"不算新功能"只表示不需要功能冻结提醒，不表示可以跳过人工确认。** 删除代码、依赖升级
仍按"人工确认条件"执行；拆分大文件、删死代码应作为独立任务提出，不得在修复 bug 时顺带进行。

---

## 工作流程

**A. 调查** — 先输出，再动手：
- 变更前快照：分支、commit、`git status`（**工作区可能存在未提交的改动，必须列出**）、测试基线（失败的测试、类型错误数）、当前 `app/package.json` 版本、相关配置
- 历史问题检查：查 `docs/known-issues.md`、本文件相关章节、相关回归测试
- 问题现象、复现路径（无法复现时按完整规范 4.2 处理）、根因
- 影响分析：**列出**所有调用方，以及是否涉及同步表登记、数据库结构、IPC 与授权、导入识别、月结、备份、两台机器的同步
- 修改方案、**计划修改的文件清单**、风险与四层回滚方式
- 是否需要人工确认

**工作区有未提交改动时**：
- 不得把它们混进本次提交。提交时逐个指定本次修改的文件，不用 `git add .` 或 `git add -A`。
- 如果本次要改的文件里已有未提交改动，停下来问用户，不得在别人的半成品上继续改。
- 未提交的版本号改动（`app/package.json`、`package-lock.json`）要特别指出：它决定两台机器能否同步，不得随手带进提交，也不得随手还原。

**B. 修改** — 按方案只改必要代码；能自动测试的 bug 先写失败的回归测试（注明 bug 编号，验证外部可观察行为，只用 `tests/fixtures/` 下的脱敏样本）；需改动清单外文件时立即停止。

**C. 验证** — 运行"检查命令"，与基线对比。

**D. 总结** — 按完整规范第 13 节模板输出，必须包含：验证状态、计划修改 vs 实际修改、实际执行的命令及结果、四层回滚、文档同步、剩余风险、发现的其他问题。

**P0 例外**：允许先止血，登记为"临时修复"，事后补齐根因、正式修复和回归测试。注意本项目的止血不能靠装回旧版本（见"回滚说明"）。

---

## 人工确认条件

以下任一情况，调查完成后停下等待确认：

- 新增功能（同时适用功能冻结提醒）
- 数据库结构变更：工资库表结构、`docs/data/worksheets-retained.json`、报账模块 `reimbursement/db/migrations/`
- `syncTableRegistry.ts` 中任何表的分类变更，或 `syncEngine.ts` 的改动
- IPC 通道新增、删除，或授权分类（`licenseFree`）变更
- 导入识别规则（`worksheetInference.ts`、`excelImportWatcher.ts`）的改动
- 三张工资表的写入规则、历史工资封存规则、月结 / 反月结流程的改动
- 实例路径、输出目录、备份范围的改动
- 删除代码、文件、配置，包括"看起来没用"的代码
- 新增、升级、移除依赖
- 版本号变更
- 修复或改动生产数据（两台机器上的真实数据）
- 任何不可逆操作
- 超过规模阈值，或涉及 `docs/architecture.md` 中的核心公共组件

---

## 回滚说明（本项目特有）

通用规范要求说明代码、数据、配置、发布四层回滚。本项目有以下特殊约束：

- **发布回滚 ≠ 装回旧版本。** 版本号必须单调递增，两台机器版本必须一致才能同步。回滚的做法是：回退代码 → 用 npm 升一个**新**版本号 → 两台机器都安装。
- **数据库结构基本不可回滚。** 两台机器都升级并同步过之后，schema 变更视为不可逆，方案中必须标出。
- **数据错误会随同步扩散。** 一台机器上写错的数据，同步后两台都有。数据修复必须说明在哪台执行、执行后是否需要同步；修复前用 `backup.ts` 的全量备份留底。
- **三张工资表的破坏性操作必须走"清空本表"**（带操作记录和回收站），不得在导入或脚本中夹带覆盖。

---

## Project Paths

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
2. `数据输出` — every generated output **except** monthly payroll: 社保个税 / 绩效 /
   乡镇补贴 / 回传一体化 / 凭证合并 PDF / 报账业务导出. **Flat — no subdirectories**,
   so producers must embed period/timestamp in the filename and never overwrite (auto `(n)` suffix
   via `getUniqueDataOutputPath`). **No exceptions.** (经费年报模块已于 2026-08-08 删除，只保留
   两张 `funding_report*` 表，登记为 `deprecated`，保证旧数据和启动校验不受影响。)
3. `工资数据` — only monthly payroll month-close archives, keeping the `YYYY-MM` structure.

Path helpers live in `app/src/main/config/paths.ts` (`getDataOutputPath` / `getUniqueDataOutputPath`
/ `getSalaryOutputPath` / `getSalaryPeriodOutputPath` / `resolveSalaryPeriodOutputDirForRead`).
Roots are defined once in `app/src/shared/payrollInstance.ts` (`salaryOutputRoot` / `dataOutputRoot`
/ `legacySalaryOutputRoot`). The old in-`gzbzdata` `工资数据` remains as `legacySalaryOutputRoot`, a
read-only fallback (old files are **not** migrated); period-scoped reads fall back to it. `backup.ts`
(full backup) must pack both top-level roots (`salary-output` / `data-output`) and accept them on restore
via the shared `BACKUP_ROOT_KEYS`. `globalBackupService.ts` no longer creates backups — it only restores
old-format `.zip` packages, and that restore must write both roots back.

---

## 预算模块已删除（2026-09-19）

预算业务已改由 `D:\预算` 下的 VBS 脚本完成，整条链路不经过本程序（删除原因见 `docs/known-issues.md`）。
做法与经费年报一致：**删功能、留表**。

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

要恢复预算模块就是重新加入口，属于新功能，按功能冻结规则先确认。

---

## 统计分析与人事管理模块已剥离（2026-11-27）

统计分析与人事管理两块业务已从本系统整体剥离移除，做法沿用经费年报、预算模块与工资年报先例：**删功能、留表、静态登记 `deprecated`**。

- 已删除：顶层「统计分析」（统计报表 + 自定义透视）、「人事管理」模块及对应 IPC 通道、系统设置「一致性审计」页签、在职工资/在编教职工/乡镇补贴向人事主表同步弹窗、在编教职工四子表拆分入库与详情页签、设置页基础对照表中的「岗位工资对照 / 薪级工资对照」入口。
- 已解耦保留功能：绩效工资后月缺失人员去向改由三张工资表直接判定；在职工资工具栏「调资」（调资简表比对）保留并改按在职工资姓名匹配 + 人工指定，不再读写人事信息；乡镇补贴按姓名补身份证号/单位名只查在职工资与退休工资。
- 保留：`pivot_configs` 系统表，以及从 `docs/data/worksheets-retained.json` 移除的 `人事信息`、`在编教职工基本信息`、`教职工学历`、`教职工教师资格`、`教职工任教信息`、`教职工工作履历`、`职级简历`、`岗位工资对照`、`薪级工资对照` 九张表的历史数据，全部在 `syncTableRegistry.ts` 的 `STATIC_TABLE_RULES` 中静态登记为 `deprecated: true`，确保升级老库启动严格校验通过且不丢历史数据。

---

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

> **There is no build-flavor mechanism any more.** The runner flavor and the `services/exchange/`
> ferry subsystem were deleted on 2026-08-08. One build ships to both machines and they exchange
> data through 「同步数据」. The clean build, when it happens, will be gated by the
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
   - If content verification fails, fall through to normal content inference. This is what keeps a broad keyword such as `其他人员` from hijacking integrated salary detail.
8. **The three salary tables (`在职工资`, `退休工资`, `其他工资`) are the local authoritative source.
   Import never modifies an existing row: empty table ⇒ full import, non-empty ⇒ append-only.**
   (`app/src/shared/integratedSalaryImportMode.ts`, applied in `insertRowsAsBatch`; the plan is
   filtered to `action === 'insert'` before the diff summary, so the confirm prompt never fires.)
   - Salary changes are made here first and then fed to the integrated system. Letting an
     integrated export rewrite existing rows lets the downstream overwrite the upstream.
   - **To replace the data wholesale, clear the table first, then import.** Clearing is a separate
     action with its own operation log and recycle bin: the destructive step is taken on its own,
     never smuggled inside an import. 初始化工资数据 enforces the same thing by refusing to run
     while any of the three tables is non-empty.
   - Row identity is 证件号码 partitioned by 工资批次编码, so the same person in a new batch is a
     genuine insert. Rows missing the identity column still abort the import as before.
   - The count query failing is treated as non-empty (append-only): better to under-write than to
     overwrite. (Why the earlier period-switch approach was removed: see `docs/known-issues.md`.)
   - A period guardrail (`integratedAutoImportGuard.ts` / `payrollPeriod.ts`) protects auto-import: the file must carry a single business period, no older than any target table's newest period (blocks stale-file rollback) and no later than the next natural month (allows post-month-close forward roll; blocks abnormal future data).
   - 2026-10-16 用户确认：三张表非空时，文件不得先于月结进入更晚月份；下月文件保留在导入目录，待三张表月结推进到该月后自动重试。三张表全空的首次初始化仍受下一自然月上界保护。
   - Business order is fixed: finish the current month's payroll first, then run the integrated month-close. The report generator cross-checks this (`assertIntegratedTablesMatchPeriod`): if the three tables were already advanced past the report month, generation is blocked rather than silently computing a wrong month.
   - After a direct integrated import, the file's period marks that month's unarchived runs outdated + `needs-repush` (`markIntegratedPeriodRunsOutdated`).

## Monthly Close (工资月结)

2026-10-19 用户确认：**校聘工资按独立所属月份办理（界面/表格用202609），单独月结，不与在职工资月结绑定。** “校聘月结”位于工资报账历史校聘操作行的“打印与导出”后；按对应报表的报账月份保存至历史工资信息（202610办理202609工资，则在202610历史查询，并明确保留工资所属月份202609），封存源月、人员和工资结转至下月。下月个税、补发补扣、考勤及其他一次性扣款清零，基本工资、其他工资及保险金额沿用，保险需重新核对；下月已有台账时停止，不覆盖、不自动合并。正式月结不封存、复制或推进校聘台账，正式月结/反月结/历史导入不得覆盖、删除独立校聘历史；校聘月结也不得改变三张正式工资表的业务规则。已有旧统一月结恢复留痕保留兼容，不能自动解封或混入新独立月结。校聘v3表基本工资、其他工资已扣个人五险和公积金，只再扣个税，保险金额单独留存核对。


Plan: `docs/已实施-工资本地主本改造.md`. Inventory: `docs/raw_json消费者盘点.md`.

**There is no cutover switch any more.** `UnitSettings.localMasterCutoverPeriod` and
`shared/localMasterCutover.ts` were deleted on 2026-08-09 (`shared/salaryPeriod.ts` keeps only the
period tuple). Both behaviours it used to gate are now unconditional. Do not re-introduce a switch
for them (reason: see `docs/known-issues.md`).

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
3. Overwrite protection is Salary Import rule 8 ("空表全量、非空只增不改"), not a period comparison.
4. History archive is a single timeline in `历史工资信息表`, tagged by
   `history_salary_periods.snapshot_source` (`integrated` = 回补, `local` = 本地快照) and
   `sealed`. Two invariants, enforced by `historyPeriodWriteRejection`:
   - a sealed period is read-only — corrections go through 补发/补扣 in the current month;
   - **a `local` period must never be overwritten by an integrated sync.** Without this,
     one "resync this month" silently destroys the local master. Keep its regression coverage.
5. **There is no salary→HR write-back.** `hrSalaryWriteback.ts` / `hrSalaryDerivation.ts` were
   deleted on 2026-09-19 as dead code (never wired to any entry point). The rule they existed to
   enforce still stands and applies to anything that might replace them:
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
- `app/src/shared/salaryBrief.ts` + `app/src/main/services/salaryBrief/salaryBriefAdjustment.ts` (调资简表比对：按在职工资姓名匹配 + 人工指定，本地数据模式写在职工资，工资表模式只导出差异清单)
- `app/src/shared/townshipAllowanceCheck.ts` + `app/src/main/services/township-allowance/townshipAllowanceCheck.ts` (乡镇补贴核对：新标准 + 边远补贴对比在职工资其他一)
- `app/src/main/services/loggedFieldUpdates.ts` (上面两项共用的带留痕写入与防覆盖撤销)
- 人员明细导出不再入库（2.6.43）：「调整房补」直接读电子表格；「新房补」表也停用（比对后直接写退休工资），两张表只保留旧数据
- 入口：在职工资工具栏「调资」、退休工资工具栏「调整房补」（`renderer/src/components/SalaryAdjustmentActions.vue`，点了先选文件再开抽屉）；乡镇补贴核对只在乡镇补贴页

已删除的模块，不要再照文档去找：`shared/salaryReconcile.ts`、`shared/localMonthCloseState.ts`、
`shared/hrSalaryDerivation.ts`、`main/services/hrSalaryWriteback.ts`、
`app/scripts/local-master-cycle-harness.ts`，以及 `localReconcileState.ts`
里的验收留痕与封存门禁（`evaluateSealReconcileGate` 等）。普通工资月结**不要求验收比对**是
已确认的业务规则，不要重新加门禁。

---

## 检查命令

所有命令在 `E:\工资报账\app` 下执行。**修改前运行一次记录基线，修改后再运行一次对比。**

| 检查 | 命令 | 何时运行 |
|---|---|---|
| 类型检查 | `npm.cmd run typecheck` | 每次 |
| 单元测试 | `npm.cmd run test` | 每次 |
| 构建 | `npm.cmd run build` | 每次（会先构建 .NET 助手，再类型检查、Vite 构建、worker import 修补） |
| 本地主本周期 | `npm.cmd run test:local-master-cycle` | 月结、三张工资表写入、历史工资相关改动；必须保证「空表全量 / 非空只增不改」断言为绿 |
| lint | 项目当前未配置（如有请补充） | — |

导入识别相关改动，还需用 `tests/fixtures/` 下的脱敏样本跑回归，覆盖：

- monthly salary source workbook
- monthly tax workbook
- monthly social-security workbook
- integrated active salary detail workbook
- integrated retirement salary detail workbook
- retirement detail rows that split into `其他工资`

新增或修改同步表时，回归必须覆盖首次基线传输和后续增量 insert / update / delete。

版本号只能通过 npm 修改，让 lockfile 同步：

```powershell
npm.cmd version <new-version> --no-git-tag-version
```

手改 `app/package.json` 的 `version` 会导致 CI 的 `npm ci` 失败（见 `docs/known-issues.md`）。

用户要求安装包，或改动影响打包后的生产行为时，构建并验证安装包（`npm.cmd run dist` / `npm.cmd run dist:copy2`）。

2026-10-19 用户确认：**以后所有正式包、测试包统一输出到 `E:\工资报账\app\release`，只保留当前交付版本安装包及对应验证资料，旧测试包直接删除、不归档。** 使用现有默认输出目录，不再新建并列的 `release-*` 打包目录，不再通过 `--config.directories.output` 把包输出到其他位置。清理旧包之前，先核对新安装包及对应验证资料完整、SHA256一致；删除范围只限release内旧产物，不得涉及生产数据或项目源代码。工具审批拦截删除时必须如实报告未完成，不得改用其他方式绕过。

---

## 敏感数据

不要提交真实人员、工资、社保、个税、发票、银行账号、授权文件、数据库、日志或导出包。回归样例只用脱敏 JSON 或虚构 Excel 样本，放到 `tests/fixtures/` 或明确的临时目录。

---

## 文档索引

| 文档 | 用途 |
|---|---|
| `docs/maintenance-rules.md` | 完整维护规范：规则细节、特殊情况、总结模板 |
| `docs/known-issues.md` | 已知问题与踩坑记录；修改模块前先查，P0/P1 修复后更新 |
| `docs/architecture.md` | 架构、模块边界、核心公共组件清单 |
| `docs/business-rules.md` | 业务规则 |
| `docs/import-classification.md` | 导入识别规则 |
| `docs/development.md` | 开发与验证 |
| `docs/release.md` | 发布与安装包 |


### 2026-10-23 校聘月结规则更新（优先于前文旧结转说明）

校聘月结只封存源工资及报账月历史并推进月份，不复制人员或工资金额，不创建下月工资台账，不合并下月保险。已有下月工资和保险原样保留。10月报账使用9月实际工资及10月保险：工资金额只再扣个税，不补扣保险差额，保险单独核对；所有报表按报账月归集，物理文件仍在数据输出根目录平铺。在职全部推送不带校聘，校聘推送不带在职。不迁移或删除现有校聘测试数据，不新增旧数据兼容。
