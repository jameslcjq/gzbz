# 已知问题与踩坑记录

## R-QUOTA-20261204：工资额度匹配——退休费不足只跳过本项，其余工资项余额不够单行时拆分

- **现场**：2026-12-03 实例 2 日志，基本工资 / 津贴补贴 / 事业住房补贴均已挂接，第 4 项「事业退休 / 住房补贴」4,125.00 因 30302 退休费不足直接 `break`，后续项目全部未处理。
- **用户口径（2026-12-04 确认）**：退休费（30302）不能混用；30302 不足时**跳过该项**，其余工资项继续匹配；能拆分时拆分。
- **修改**（仅 `renderer/src/integration/salaryQuotaMatchScript.ts`）：
  1. 退休住房补贴、退休费实发的 30302 不足返回 `skip: true`，主循环标记已处理后继续；退休费实发整项跳过（含其中其他工资部分，避免拆半后下次重跑金额对不上本地明细）。金额核对失败、本地汇总读取失败、无规则工资项、可混用指标合计仍不足等其他失败仍立即停止。
  2. 事业住房补贴（主指标 30102 事业人员提租补贴）、事业津贴补贴（主指标 30102 事业人员工资）、退休费实发中的其他工资部分（主指标 30305）由"单行够全额才挂"改为与基本工资相同的 `buildPersonnelExpenseMixAllocations`：先用尽主指标，再按 301xx / 303xx 人员经费拆分；30302 始终排除，各项原有的排除条目不变。`buildPersonnelExpenseMixAllocations` 新增可选 `primaryText`，区分同为 30102 的提租补贴与事业人员工资指标。
  3. 有跳过 / 未处理项目时不自动生成支付申请，结束提示列出已保存项数与未处理原因。
  4. 脚本 `VERSION` 改为 `20261204a-salary-quota-match-skip-retired-split`（门户内同版本脚本会短路复用，不改版本则旧脚本不更新）；`window.__salaryQuotaMatch.planAllocations` 暴露只读分配计算供测试。
- **回归测试**：`tests/unit/salaryQuotaMatchAllocations.test.ts`（真实注入脚本，伪造 datagrid 行，只验证分配方案）。主循环"跳过后继续"、门户实际挂接与保存依赖真实门户页面，**待现场验证**。
- **死代码清理（2026-12-04 用户确认）**：删除改后已无调用方的 `pickPersonnelExpenseFallback`，以及原本就无调用方的 `buildCareerBasicSalaryWholeAllocations`。

## R-B45-DIRECT-FIXES-20261129：2.6.63 全仓审查 45 项口径明确缺陷分批修复（第 1–6 批）

- **背景**：针对 `B45`（`2.6.63` / `655f995`）全量审查梳理出的 59 项待处理事项，先剔除需定业务口径的 7 项（`R-GZ-20261128-01/05/09/14/32/36/41`）、独立删死代码任务 1 项（`45`）及内网环境待验暂缓项 6 项，对其余 **45 项口径明确的问题**（含 38 项 `R-GZ-20261128-*` 新发现与 7 项历史残留 `R-GZ-20261025-01/04/05`、`R-GZ-20261102-02/04/05`、`R-GZ-20261015-10 残留`）按底座→工资核算→校聘与历史→门户推送→发票报账差旅→工具链与文档共 6 批完成修复。
- **核心修复要点**：
  1. **双机同步、恢复、授权与脱敏（第 1 批）**：作废升级前残留的已停用表未发日志并卸载其采集触发器、放开已停用表遗留冲突收敛（`06`）；独立校聘月结与正式月结跨机同步整月合并保留 `local-temporary` 明细与 `schoolHireCloses`（`R-GZ-20261025-01`）；普通表双端冲突选「采用对端」补写决议新版本与变更日志防双端互换静默分叉（`R-GZ-20261102-02`）；设置同内容合并统一收敛至胜出端修订号、首次同步包失败恢复 `suppress_capture` 并在提交配对时作废基线前旧日志、五险核定变更联动降级 `needs-repush`（`33`）；应急恢复与旧 `.zip` 恢复避开 Windows `userData\lockfile` 占用并防止单子目录被误拍平（`07`、`34`）；首次建账未锁库空单位时放行 `unit-settings:set` 试用闭环、支持更晚有效期的验签离线 `.lic` 续期覆盖旧过期缓存、收紧 `reimbursement:settings:set` 单位锁及只读账号门禁（`10`、`11`、`34`）；补齐门户录制 XHR/输入框、`push-log:append` 与复合键/多行敏感字段脱敏及 `windowSecurity` 门户地址解析（`37`）。
  2. **月度工资核算、回传与留档（第 2 批）**：首次人工确认身份证别名提升至范围核对与扣税回写之前并拦截一对多冲突（`02`）；工资表模式生成 `工资导入_*.xls` 按人员真实类别与 `001`/`002` 批次分表组装且不硬覆写非乡镇补贴备注（`03`）；上月仅有独立校聘月结（`sealed=0`）时在职变动与退休房补变动不再误判为“0人已封存”并保留重复历史冲突阻断（`04`）；按写税前哈希留存原工资表备份并合并同次写税前后源版本（`21`）；补齐工资表公式错误/非法金额/带金额异常证件号拦截、退休明细与汇总非空证件号一致口径、本地模式无税表代扣行勾稽、删除运行记录与切源版本门禁、本地补发双向复核与补社保事务后再删旧件、Excel COM `UsedRange.Row` 偏移与 PowerShell 超时回收、跨自然月额度汇总及 `1.0` 月份文本/历史有效行数校验（`22`–`28`）。
  3. **校聘、历史工资、监听与工资页（第 3 批）**：多单位 Key 门户抓历史工资严格按精确唯一单位编码/全称匹配，歧义时阻断不盲选首项（`08`）；校聘 `null -> 0` 个税回写台账、跳过空月后默认取最新未归档期、月结后常驻校聘页自动跟进新期间且弹窗内可见保存错误（`29`）；历史文件导入按规范业务类别预检未封存门户记录覆盖确认、分页列表保留轻量 `*_codename`/`*_name` 展示且抽屉按需懒加载完整 `rawValues`（`30`）；退休分流 `其他工资` 子批次纳入初始化统计与回滚、暂缓文件删除后立即移出 `deferredImportFiles`（`31`）；工资页切月重选目标月校聘合并凭证、已月结优先取归档原表、非在职工资凭证套打不强求在职源表计页、本地改三表统一触发跨页刷新（`35`）。
  4. **门户补发重推、凭证与通知书隔离（第 4 批）**：人工二次确认门户未入库重推时携带受控 `confirmRetryUnknownBackpay` 豁免且仍有拦截文件时保持 `unknown` 不误标 `success`（`16`）；凭证推送要求明确正向成功或有效计数，部分失败缺 `okCount` 时判 `unknown` 停自动重试（`17`）；多单位 Key 待登记凭证合并遇单位树异常/歧义立即抛错阻断、登记前复核本单位单据签名并拦截 0 页空 PDF 落盘（`18`、`43`）。
  5. **发票识别、报账、扫码与差旅（第 5 批）**：数电票空 `invoice_code` 统一归一为 `''` 命中复合唯一索引（`12`）；修复数电千分位金额截断与“〇”大写解析（`13`）；OFD 按 XML 祖先路径隔离购方与销方名称/税号（`15`）；补齐报账监控工作簿在途去重/文件锁重试/授权与同步门禁、识别前置 `file_hash` 硬查重、16:00 后日期时间格防跨日与角分精度、禁改已报销原件并保留分期余额（`38`）；补齐 `sync-server.cjs` 的 `buyer_mismatch` 白名单与抬头比对、传统票按不含税额先查验再落 `pending`、桌面扫码账号管理路由及附件下载 503 失败重试/补拉与孤儿清理（`19`、`40`、`R-GZ-20261102-05`）；修复小程序防连点与稳定 `client_request_id`、禁已导入补拍误导、收紧 URL 发票二维码解析（`20`、`40`）；修复差旅明细打印根节点与预览指令、待入库处理 `resetForm`、保存互斥锁与冻结 `saveEditingId`、本地日期默认、模板空位移、字典删除确认、清空核对规则保留 `[]`、大额医疗数字校验、禁止手改汇总计算列（`39`、`R-GZ-20261025-04/05`、`R-GZ-20261015-10 残留`）；修复 `travel-web` 同名乡镇跨省误判、管理端改出差人数联动重算补助、日期倒置拦截与畸形 URL 防崩溃（`20`、`40`、`R-GZ-20261102-04`）。
  6. **体验细节、工具链、样本脱敏与文档（第 6 批）**：修正下载/录制文件名本地时区、清除 `batchTotals.ts` 两处 `0x00` 字节、补齐 `vitest.config.ts` 的 `@` 别名与 `passWithNoTests`、补齐 CI Windows Electron 单测组与 `.NET` 编译、收紧 C# 助手窗口评分、脱敏测试样本与历史 DOM 快照密钥并同步说明文档（`42`、`43`、`44`、`46`）。
- **边界与回滚**：全程零 SQLite 表结构/迁移变更、零 `syncTableRegistry.ts` 分类变更、零新增/删除 IPC 通道、保持 `2.6.63` 版本号不动、未触碰 `D:\laojiu` 生产数据；代码可按批次独立回退，后续正式升版安装至双机后若需回滚，按仓库规定须回退代码并递增新版本号双端一致安装，严禁降级安装旧版。

## R-STRIP-HR-STAT-20261127：剥离「统计分析」与「人事管理」模块（2.6.63）

- **背景**：按业务规划将「统计分析」（统计报表 + 自定义透视）、「人事管理」（人事信息及教职工子表）、「一致性审计」以及仅服务于人事推导的「岗位工资对照 / 薪级工资对照」整体从本软件剥离下线，保留「调资简表比对」按钮并解耦人事依赖。
- **方案（分两批执行，遵循删功能、留表、静态登记 deprecated 规则）**：
  1. **第 1 批（剥离统计分析）**：移除顶层 `pivot` 模块、`StatReportPage.vue`、`PivotPage.vue`、`statReports.ts`、`pivot.ts`、`pivotExport.ts` 及 `pivot:*`、`stat-report:*` 共 10 个 IPC 通道；`pivot_configs` 在 `syncTableRegistry.ts` 标记 `deprecated: true`。
  2. **第 2 批（解耦并剥离人事管理、一致性审计与两张对照表）**：绩效工资后月缺失人员去向改由三张工资表身份集合判定；调资简表比对改按在职工资姓名匹配 + 人工指定；乡镇补贴补身份证号/单位名只查在职工资与退休工资；删除 `ConsistencyAuditPage.vue`、`consistencyAudit.ts`、`hrMasterSync.ts`、`teacherDetailHrSync.ts`、`masterSyncConfirmation.ts`、`syncDiffHelpers.ts`、`educationNormalize.ts`、`salaryLevelNormalize.ts` 及对应 9 个 IPC 通道；从 `worksheets-retained.json`、`worksheets.json` 与 `lookup-seeds.json` 移除 7 张人事表 + 2 张工资对照表并在 `syncTableRegistry.ts` 全部静态登记 `deprecated: true`。
- **回滚**：代码可按提交回退；SQLite 库表及既有记录零删除；发布回退按项目规则不得降级，须回退代码后再通过 `npm.cmd version` 升新版本号双端一致安装。

## R-AUDIT-20261126-FINAL：第 10 项测试桩恢复与全仓 28 项整改终验全绿

- **现象**：全仓审查基线（`2.6.62`）下 28 项清单中的第 10 项 `monthlyPayrollReconcileOrder.test.ts`（8 条用例）全部失败，报错 `ReferenceError: preprocessConfirming is not defined` 及 `temporarySalaryImported is not defined`。
- **根因**：`MonthlyPayrollPage.vue` 真实业务逻辑本身正常，后续迭代新增了页面级防重变量 `preprocessConfirming` 与校聘工资期间状态 `temporarySalaryImported` / `temporarySalaryPeriod`，但该测试以 AST 抽取三函数并手工构造 `new Function` 作用域，测试桩 `bindings` 未同步补充这三项引用。另 `integrationBalanceQuota.test.ts` 在 233 文件高并发全量运行下偶尔接近默认 5s 超时（单跑约 4.3s）。
- **防护**：仅补充 `monthlyPayrollReconcileOrder.test.ts` 测试桩的 `preprocessConfirming`、`temporarySalaryImported`、`temporarySalaryPeriod` 绑定（零业务代码改动、零测试断言删改），并为 `integrationBalanceQuota.test.ts` 的 5 工作簿写入用例显式设置 15s 超时避免并发假失败。
- **范围**：2 个测试文件（`monthlyPayrollReconcileOrder.test.ts`、`integrationBalanceQuota.test.ts`）与本记录；全仓 4 批 + 终验均保持零数据库结构变更、零 `syncTableRegistry.ts` 变更、零 IPC 通道与授权变更、未修改版本号与生产数据。
- **验证**：`npm.cmd run build`（含 `vue-tsc --noEmit`）0 错误、`npm.cmd run check:scripts` 31/31、`npm.cmd run test:local-master-cycle` 3/3 文件 100/100、`git diff --check` 0 错误、`npm.cmd run test` 双环境全绿（`[unit:host]` 233/233 文件 1871/1871 通过，`[unit:electron]` 2/2 文件 72/72 通过）。真实内网门户、UI 人工交互、手机局域网扫码与 NSIS 实机覆盖安装未执行。
- **回滚**：两个测试文件可直接 `git checkout` 回退；无数据/配置/发布影响。

## R-AUDIT-20261126-BATCH4：手机扫码冲突防护、导入保护与门户队列/导出/审计/清空修复（第 12、13、17、18、19、20、21、22、23、24 项）

- **现象**：
  1. 手机扫码同步发票遇到同银行卡号对应不同收款人时覆盖既有账户持有人，且下载附件未计算 `file_hash` 纳入硬查重；
  2. 后台通用导入接口对 20 位无发票代码的数电发票仅靠 `(invoice_code, invoice_no)` 无法命中查重，且覆盖已报销/已归档/分期中发票保护不严；
  3. 同步数据后门户页仍沿用内存中旧 `pendingPushAutomation` 载荷；直接把项推入 `pendingPushQueue` 绕过统一控制器；仅通过 `pendingPushQueue` 挂载时未按 `pendingPushAutomation` 模式补启；
  4. 一体化门户下载工资明细按本机自然月区分当期与历史工资，月初仍在办上月未月结工资时误把上月工资判为历史工资；
  5. 导入目录遇到被占用/写入中文件在稳定等待超时或读取报共享锁错误时直接移入「导入失败」；`classifyMonthlyPayrollFile` 在首次读取临时失败后未复核已重试成功的缓存（`workbookFactsRetry.test.ts` 失败）；
  6. 统计报表导出页直接向 IPC 传递 Vue 响应式 `Proxy` 对象，且导出 Excel 丢失分级缩进前缀；
  7. 公积金个人信息表在导入监听里依赖 `grxxlist` 文件名识别，改名后无法保留给社保个税年调；
  8. 0 行空 Excel 导入未区分必需非空核心表与允许无人员表；
  9. 一致性审计回写未纳入导入排队与业务独占锁、改完工资表未标未月结报表过期；部分页面未订阅同步刷新信号或系统设置保存后未广播刷新，`MonthlyPayrollPage` 快速切月可能被慢返回的 `refreshSourceVersions` 覆盖；
  10. 「清空全部业务数据」漏清历史工资、校聘工资、差旅本地修改与学校单位锁定键，且未清除同步台账并解除原双机配对（有把清空传播给对端风险）；主实例与实例 2 安装脚本 `customRemoveFiles` 白名单未保留 `native` 登录工具目录。
- **根因**：
  1. `mobileInvoiceSyncService.ts` 同卡号直接 `UPDATE bank_account SET payee_name = ...`，且未在下载附件后写 `file_hash` 或走 `findHardDuplicate`；`reimbursement.ts` 打包支付数据未拦截银行冲突发票；
  2. `import.ts` 缺少面向 `invoice` 的空串规整与数电发票无代码查重，且 `assertInvoiceOverwriteAllowed` 未综合检查 `status === '已报销'`、`batch_no` 与分期记录；
  3. `IntegratedPortalPage.vue` 未监听 `watchSyncDataRefresh` 失效旧内存载荷，`ArchivedInvoiceList.vue` 绕过 `enqueueIntegratedPush`；
  4. `portalDownloadClassifier.ts` 使用 `new Date()` 自然月而不是本地三张工资表在办期间；
  5. `excelImportWatcher.ts` 未识别临时文件锁错误并延后重试、`waitForStableImportFile` 超时直接放弃且未入 `deferredImportFiles`、`classifyMonthlyPayrollFile` 缺少复核缓存；
  6. `StatReportPage.vue` 未对 `result.value` 脱壳、`statReports.ts` 写表未拼接 `indent` 前缀；
  7. `excelImportWatcher.ts` 用文件名 `grxxlist` 判断公积金个人信息表，且 `isDirectImportMonthlyPayrollWorkbook` 未排除公积金表；
  8. `excelImport.ts` 未按表类别区分 0 行异常空表与允许无人员空表；
  9. `consistencyAudit.ts` 缺少排队/独占锁/标过期逻辑，`App.vue` 设置变更未通知刷新，多页未接 `watchSyncDataRefresh`，`MonthlyPayrollPage.vue` `refreshSourceVersions` 缺少请求序号防竞态；
  10. `worksheetRecords.ts` 清空范围不全且未抑制同步捕获/清同步台账解配对，`installer.nsh` / `installer.copy2.nsh` 白名单缺 `native`。
- **防护**：
  1. `mobileInvoiceSyncService.ts` 遇同卡号不同收款人不覆盖原账户，发票正常入库并标 `payee_match_status = 'bank_conflict'` 与 `[银行收款信息冲突，待人工核实]`，下载附件计算 SHA-256 `file_hash` 参与硬查重；`reimbursement.ts` 打包支付前拦截冲突发票；`crud.ts` 人工修正核实后自动清除冲突标记；
  2. `import.ts` 与 `invoiceInstallmentService.ts` 补齐空串规整、20 位无代码数电发票及 `qr_raw`/`file_hash` 查重，严禁覆盖已报销/已归档/分期中发票；
  3. `IntegratedPortalPage.vue` 订阅 `watchSyncDataRefresh` 清空非在途旧载荷并统一挂载启动条件，`ArchivedInvoiceList.vue` 改走 `enqueueIntegratedPush`；
  4. `portalDownloadClassifier.ts` 优先依据 `localSalaryCycle.ts`（本地三张工资表在办期间）判定当期/历史工资，三表期间冲突返回 `unknown` 交人工核实，仅三表全空或离线无库时回退自然月；
  5. `excelImportWatcher.ts` 新增 `isTransientFileLockError` 并将占用/超时文件转入 `deferredImportFiles` 自动重试，补齐 `classifyMonthlyPayrollFile` 复核（修复 `workbookFactsRetry.test.ts`），公积金个人信息表改为按内容字段（证件号码/身份证号 + 个人账号 + 个人缴存基数）识别并在 `isDirectImportMonthlyPayrollWorkbook` 排除；
  6. `StatReportPage.vue` 导出前深拷贝脱壳 `Proxy`，`statReports.ts` 导出保留分级缩进；
  7. `excelImport.ts` 对 `在职工资`/`人事信息`/`在编教职工基本信息` 0 行判异常空表报错拒导，对 `退休工资`/`其他工资` 等允许无人员表返回 `「表名」本期无人员数据（未变更已有数据）` 且不改动既有记录；
  8. `consistencyAudit.ts` 接入 `withPayrollImportQueue` + `withExclusiveBusinessOperation` 并在改工资表后标未月结报表 `is_outdated = 1` / `needs-repush`；`App.vue`、`SettingsDialog.vue`、`HistorySalaryPage.vue`、`AnnualAdjustmentPage.vue`、`AccountSubjectList.vue`、`BankAccountList.vue`、`TravelReimbursementList.vue`、`MonthlyPayrollPage.vue` 补齐同步刷新与 `sourceVersionsRequestId` 竞态保护；
  9. `worksheetRecords.ts` 在独占锁与暂停手机同步服务下彻底清空本机业务数据（含历史工资、校聘、差旅本地修改、学校单位锁定）、清空全部同步台账并解除原双机配对，保留基础对照表、授权、打印/外部网址/规则库；`installer.nsh` 与 `installer.copy2.nsh` 白名单保留 `native`。
- **范围**：23 个业务/安装脚本文件、2 个既有 SFC 测试的模块加载桩补充（`annualAdjustmentMounted.test.ts`、`insuranceAssessmentMounted.test.ts`）、2 个新增回归测试（`batch4InvoiceAndPortal.test.ts`、`batch4ImportReportAuditAndWipe.test.ts`）与本记录；零数据库结构变更、零同步表分类变更、零新增 IPC/授权变更、未改版本号与生产数据。
- **验证**：Batch 4 关联测试 7 文件 28/28 全通过（含 `workbookFactsRetry.test.ts` 转绿）；`npm.cmd run build`（含 `vue-tsc --noEmit`）0 错误，`npm.cmd run check:scripts` 31/31 通过，`npm.cmd run test:local-master-cycle` 3/3 文件 100/100 通过，`git diff --check` 0 错误；全量单测 `[unit:electron]` 72/72 通过，`[unit:host]` 232/233 文件 1863/1871 通过（全仓仅余最终收尾第 10 项既有测试桩失败 `monthlyPayrollReconcileOrder.test.ts` 8 项，零新增回归）。真实内网门户、UI 人工交互与 NSIS 覆盖安装未执行。
- **回滚**：代码可按本批 23 个文件独立回退（共用文件注意保留前 3 批改动）；零 schema/配置变更；发布回退须回退代码后升更高版本号并双端一致安装，不得降级。

## R-AUDIT-20261126-BATCH3：历史工资导入校验、反月结二次中断恢复与双机同步稳定性修复（第 06、09、25、26、27、28 项）

- **现象**：
  1. 历史工资文件导入未校验单位归属、未按「备注一」拆分退休与历史其他工资、缺姓名或证件号码但带金额的行直接带病入库、未封存外部同月历史被静默覆盖；
  2. 反月结后再次月结中途失败时，撤销未完成月结会串用上一轮已反月结的归档搬移记录和 `period-advance` 批次，且未清理本轮半成品归档文件与空目录；
  3. 双机同步（首次基线、增量落库、冲突采用对端）完成后未刷新 `personnel_status_index` 与目标表派生人员状态，且 `connection.ts` 内 `refreshPersonnelStatusesWithoutSyncNoise` 误查不存在的 `sync_runtime_state`；
  4. 两台机器各自独立首次新建同一设置项（如 `app_settings` 同 `key`）时因 `sync_uid` 不同触发 `UNIQUE` 约束报错，导致整包回滚阻断同包其他业务表同步；
  5. 历史工资同内容重导仅更换明细 `sync_uid` 时 `R-GZ-20261017-11` 未入队统一身份；整月冲突人工解决后未作废冲突前未确认旧日志，同包发给对端时产生“提示有冲突、列表为空”的虚假冲突；
  6. 普通表同步冲突处理缺少 `withExclusiveBusinessOperation` 并发互斥保护、列表展示过期本机快照、核对期间本机被修改仍按旧决定覆盖，且接收端重新导入首次同步包时 `clearBaselineTables` 未清理旧 `sync_peer_cursors`、`sync_received_changes` 与 `sync_conflicts`。
- **根因**：
  1. `historySalaryFileImport.ts` 直接将缺省单位回落本校、所有退休行直落 `file-退休工资`、`!name || !idCard` 仍推入 `records`，且仅校验 `assertHistoryPeriodsWritable`；
  2. `monthlyPayrollRuns.ts` 中 `readCompletedArchiveMoves` 仅截断 `cancel-incomplete` 漏掉 `cancel-month-close`，`latestArchiveOperationBatch` 未做反月结截断且 `EXISTS(period-advance)` 排序把已反月结旧批次顶到最前，`cancelIncompleteMonthClose` 未清理半成品归档副本；
  3. `connection.ts` 将 `sync_runtime_flags`/`suppress_capture` 错写为 `sync_runtime_state`/`capture_suppressed`，`syncEngine.ts` 三条落库路径均未在提交后触发人员状态刷新；
  4. `syncEngine.ts` 未区分设置类唯一键撞车与防重复记账类业务唯一键撞车，统一整包回滚；
  5. `historyMonthSync.ts` `refresh()` 未检测仅 `identity` 变化、`prepareHistoryMonthChanges()` 未跳过 `open` 冲突月、`resolveHistoryMonth()` 入队前未作废未确认旧整月日志，`applyIncomingChanges()` 累加了同包随即被覆盖的临时冲突数；
  6. `syncEngine.ts` 普通表 `resolveUnifiedSyncConflict` 未包独占锁、未比对核对前后本机最新内容/版本、`keep-local` 用 `UPDATE` 而非 upsert `sync_record_revisions`，且 `clearBaselineTables` 漏清游标/已收台账/冲突表与本机序号。
- **防护**：
  1. `historySalaryFileImport.ts` 严格拦截外校单位文件，缺单位信息旧文件与未封存外部同月覆盖均弹窗展示差异经人工确认后放行（零新增 IPC），退休文件按 `备注一` 非空或类别含 `其他|遗属|遗补` 拆入 `file-其他工资`，全空白行静默跳过、缺姓名/证件号/月份但有金额的行明确列出文件名、行号与金额整批阻断；
  2. `monthlyPayrollRuns.ts` 将 `cancel-month-close` 建批移入事务内，并在 `readCompletedArchiveMoves` / `latestArchiveOperationBatch` 统一按最新 `cancel-month-close` / `cancel-incomplete`（排除当前进行中撤销批次）截断；`cancelIncompleteMonthClose` 提交后清理本轮半成品生成文件、已安全复原的源归档副本及空归档目录；
  3. `connection.ts` 修正并导出 `refreshPersonnelStatusesWithoutSyncNoise`（改用 `sync_runtime_flags`/`suppress_capture`），`syncEngine.ts` 在基线完成、增量涉及工资/人事表及冲突采用对端提交后自动无噪音刷新人员状态且不触碰历史表；
  4. `syncEngine.ts` 仅对设置白名单表（`app_settings`、`monthly_payroll_identity_aliases`）按自然唯一键实现同内容确定性 `sync_uid` 自动合并、异内容转入 `sync_conflicts` 人工选择而不阻断无关表；资金/账户/报账单据表继续整包回滚；`UnifiedSyncDialog.vue` 补充中文表名显示；
  5. `historyMonthSync.ts` 修复仅明细 `sync_uid` 变化时的入队逻辑（修复 `R-GZ-20261017-11`）、跳过未解决冲突月入队、冲突解决前作废未确认旧整月日志；`syncEngine.ts` 按事务结束时实际仍为 `open` 的新增冲突计数；
  6. `syncEngine.ts` 将 `resolveUnifiedSyncConflict` 整体纳入 `withExclusiveBusinessOperation`，列表实时刷新本机最新快照，提交时拦截核对期间本机变化并要求刷新重选，`keep-local` 使用 `INSERT ... ON CONFLICT DO UPDATE` 推进版本，`clearBaselineTables` 彻底清空旧游标、已收台账、冲突记录并重置本机序号。
- **范围**：6 个业务文件（`historySalaryFileImport.ts`、`monthlyPayrollRuns.ts`、`connection.ts`、`historyMonthSync.ts`、`syncEngine.ts`、`UnifiedSyncDialog.vue`）、1 个既有测试补充单位字段（`historySalaryFileImportMerge.test.ts`）、2 个新增回归测试（`batch3HistoryImportAndMonthClose.test.ts`、`batch3SyncFixes.test.ts`）与本记录；零数据库结构变更、零同步表分类变更、零新增 IPC/授权变更、未改版本号与生产数据。
- **验证**：`npm.cmd run build`（含 `vue-tsc --noEmit`）0 错误，`npm.cmd run check:scripts` 31/31 通过，`npm.cmd run test:local-master-cycle` 3/3 文件 100/100 通过，`git diff --check` 通过；专项回归 5 文件 63/63 通过（`historyMonthSyncPersistence.test.ts` 12/12 全绿，原 `R-GZ-20261017-11` 失败修复，`syncSalaryInvalidation.test.ts` 36/36、`integrationBalanceQuota.test.ts` 2/2、`monthlyPayrollLifecyclePersistence.test.ts` 84/84 全通过）；全量单测 `[unit:electron]` 72/72 通过，`[unit:host]` 228/231 文件 1848 passed / 10 failed（除后续批次既有失败 `monthlyPayrollReconcileOrder` 8 项、`workbookFactsRetry` 1 项外，`integrationBalanceQuota.test.ts` 在高并发全量运行下 5017ms 触及默认 5s 超时，单独运行 4.29s 通过）。真实生产双机与 UI 人工交互未执行。
- **回滚**：代码可按本批 6 个业务文件独立回退（注意保留 `monthlyPayrollRuns.ts` 中的第 1 批改动）；零 schema 变更与配置变更；发布回退须回退代码后升更高版本号并双端一致安装，不得降级。

## R-AUDIT-20261126-BATCH1：报账确认防绕过、额度净差额扣减与门户推送防重（第 11、14、15、16 项）

- **现象**：
  1. 差旅与普通发票报账确认时若省略 `generated`/`importPath` 参数或删除原导入表文件，可绕过 `reportFingerprint` 校验甚至静默重建文件入账；
  2. 一体化支付数据（`integration` 表）导入时在真正写入前就累加 `balance.reimbursed_this_time`，导致重复跳过仍扣额度、覆盖更新按全额重复扣减、不更新 `remaining` 且存在浮点尾差；
  3. 报账直接支付推送、正式工资凭证推送在请求发出后超时/断网/5xx 或进度接口显式返回 `success: false` 时，未能标记 `unknown`（「待人工核实」）并停止自动重试，导致门户重复生成待支付记录或重复记账凭证。
- **根因**：
  1. `travelBatchReimbursementService.ts` 与 `reimbursement.ts` 的指纹校验带有 `generated?.importPath` 前置豁免，且 `reportFingerprint` 未覆盖差旅行程明细、发票经办人及 `importRows`；
  2. `import.ts` 提前调用 `balanceService.ts` 的 `integrationService.beforeInsert`，未在真实 `INSERT`/`UPDATE`/`DELETE` 成功后按分精度计算净差额与跨科目移转；
  3. `pushDirectPayExternalDataScript.ts`、`pushVoucherScript.ts` 缺少 `SUBMITTED`/`REJECTED` 追踪，进度循环未先判 `success: false`，`IntegratedPortalPage.vue` 队列重试未对追加写入类步骤收紧为“仅明确未发送才重试”，且缺少 `unknown` 状态持久化与人工核实门禁。
- **防护**：
  1. 取消差旅与普通发票确认的一切豁免条件：强制要求 `importPath` 与 `reportFingerprint` 均非空、导入表文件磁盘存在（不静默重建）且实时重算指纹一致；指纹覆盖报账人员及明细、金额、收款人、开户行/账号、记账科目、报账日期与 `importRows`；
  2. `balanceService.ts`、`import.ts`、`crud.ts` 改为写入后按分（整数 cent）同步更新 `reimbursed_this_time` 与 `remaining`：首次扣减、重复跳过不变、覆盖按差额/换科目恢复旧科目扣新科目、有效撤销恢复额度；
  3. `pushDirectPayExternalDataScript.ts`、`pushVoucherScript.ts`、`pushInsuranceScript.ts`、`IntegratedPortalPage.vue`、`ArchivedInvoiceList.vue`、`integratedPushController.ts`、`pushStatusAggregation.ts`、`reimbursement.ts`、`monthlyPayrollRuns.ts`、`temporaryPayrollOutputService.ts`、`temporaryIndependentMonthCloseService.ts` 统一落地 `SUBMITTED`/`REJECTED`/`unknown` 判定：追加写入类步骤仅在明确未发送（`retryable: true`）时自动重试，结果不明一律停重试并落库 `unknown`（「待人工核实」），再推送前须人工在门户核实选「标为成功」或经二次确认重推；已成功推送的凭证在后续步骤失败后自动跳过不重传。
- **范围**：确认计划内的 20 个业务源码文件、2 个既有测试文件更新、3 个新增回归测试（`batchConfirmGuard.test.ts`、`integrationBalanceQuota.test.ts`、`portalPushIdempotency.test.ts`）与本记录；零数据库结构变更、零同步表分类变更、零新增 IPC 通道与授权分类变更，未改版本号与生产数据。
- **验证**：`typecheck` 0 错误，`check:scripts` 31/31 通过，`npm.cmd run build` 通过；8 组针对性回归 82/82 通过，`pendingSafety.test.ts` 中 `R-GZ-20261014-33/34/35` 9/9 通过；全量单测 `[unit:host]` 1817 passed / 12 failed（基线 1793 passed / 13 failed，修复原 `travelLocalCopy.test.ts` 失败且零新增回归），`[unit:electron]` 72/72 通过。真实内网门户与生产数据未执行。
- **回滚**：代码可按本批独立回退；零 schema 迁移，回退前须将已产生的 `unknown` 状态人工核实为 `success`/`failed`；已写入外部财政门户的记录及历史错误额度不可通过代码回滚撤销；发布回退须回退代码后升更高版本号并双端一致安装，不得降级。

## R-GZ-20261125-VOUCHER1-BACKPAY：本地一体化模式凭证 1 漏计在职补发工资导致借贷不平

- 现象：实例 1 本地一体化模式生成 2026-11 报表报 `凭证 1（财务会计）借贷不平：借方 1782430.38 元，贷方 1956431.70 元`，差额 `174,001.32` 元与 `在职工资` 表中 `补发工资` 合计完全一致。
- 根因：本地一体化模式下 `loadIntegratedActiveAggregates` 的 `基本工资` 仅含 `岗位工资 + 薪级工资`（不含 `补发工资`），而 `应发工资` 与 `实发合计` 包含 `补发工资`；`monthlyPayroll.ts` 的 `summaryBasic` 与 `autoBasicActual` 未加回 `integratedActive.补发工资`（初始版本即存在，2.6.59 补齐 `assertVoucherBalanced` 后首次拦截）。
- 修复：`monthlyPayroll.ts` 在 `useIntegrated` 分支将 `integratedActive.补发工资` 并入 `summaryBasic` 和 `autoBasicActual`，与工资表模式 `应发基础工资` 及汇总表「其中在职补发数」口径对齐；凭证 1 财会/预算双平衡且与实发合计一致。
- 范围：1 个业务文件（`monthlyPayroll.ts`）、回归测试与本记录；无数据库结构、同步表分类、IPC/授权、导入识别、三张工资表写入或生产数据变更。
- 回滚：代码回退本提交即可；无数据或配置迁移；发布回退按项目规则须回退代码后升更高版本号并双端一致安装，不得降级。

## R-GZ-20261125-SOCIAL-DIFF：在职社保差异弹窗确认与零税未匹配降级

- 现象：实例 1 出现调出人员单独缴纳社保/减员时间差（医保、失业个人合计差额 `-324.91` 元），且个税表含本期应补税额为 0 的已调出人员。原 2.6.60 的本机 `social-reconcile-relax.json` 只放行了分摊第一关，`buildPersonalInsuranceCheck` 仍将差异写入 `warnings`；叠加 0 元未匹配个税 `warnings`，导致前端预处理通过但停止自动生成报表。
- 方案（用户确认，功能冻结例外）：
  1. 移除本机 `social-reconcile-relax.json` 读取逻辑，改为默认严格阻断，遇到在职侧人数/金额双向差异时抛出 `PayrollSocialDiffReviewRequired`，前端弹窗列出差异，经人工点击「确认按实际申报入账并继续」后按实际申报扣减校聘入账，并将 `socialActiveDiffToken`（绑定 `period` + 社保文件 `SHA-256` + 差异清单）记入 `monthly_payroll_source_versions.summary_json`，同文件不重复弹窗；校聘专属险种异常、缺行、人数冲突、分摊为负仍硬阻断。
  2. 已人工确认的在职社保差异在 `buildPersonalInsuranceCheck` 中降为普通核对信息，不再二次塞进 `warnings`（公积金差异保留原告警）。
  3. 个税表中本期应补（退）税额为 `0` 的未匹配人员不弹窗、不记账，改为具名普通信息（`payrollZeroUnmatchedTaxMessages`），不再进入 `warnings` 阻断自动生成报表；本期应补税额 > 0 的未匹配人员保持现行「核对未代扣个税」弹窗确认流程。
- 范围：6 个业务文件（`shared/types.ts`、`monthlyPayrollInsuranceAllocation.ts`、`temporaryStaffOutputScope.ts`、`monthlyPayrollSources.ts`、`monthlyPayroll.ts`、`MonthlyPayrollPage.vue`），3 个测试文件及本记录；无数据库结构、同步表分类、IPC/授权、导入识别、三张工资表写入或月结流程变更，未改版本号与生产数据。
- 回滚：代码回退本次改动文件即可；无 schema/数据/配置迁移；若后续升版发布后需回退，按项目规则不得降级，须回退代码后升更高版本号并双端一致安装。

## R-AUDIT-20261124：全量代码审查六批次稳定性修复（2.6.59 未发布工作区）

- 背景：对约 440 个源码文件执行全量审查后，按用户确认的六批次计划完成修复；按用户明确指示，**暂不修改**手机同步默认口令（`dev-session-secret` / `dev-desktop-token`）及 `nativeRecorder` 门户拦截策略，亦未拆分超大文件。
- 第一批（工资计算、工作表识别与前端报错）：工资表页签 `公办在职` / `遗补` / `遗属补助` 解析、打印与年调匹配改用去首尾空格（`trim()`），解决页签名末尾空格导致无法识别；校聘社保补缴纳入核算与 3 号凭证对账范围，补齐 1 号凭证借贷平衡校验，标题与日期改按目标报账期 `period` 生成；接通 `schoolHireSalaryPeriodMode` 全链路并修复个人代扣税令牌残留；修复 `PivotPage` 响应式对象克隆、乡镇补贴重复 `001` 身份证号、历史工资已分类补扣扣减及多处静默 `catch`。新增回归 `salarySheetNameWhitespace.test.ts`（4/4）。
- 第二批（事务、并发锁与前端竞态）：修复 `connection.ts` 中 `ROLLBACK TO SAVEPOINT` 误释放外层写锁，新增 `savepointWriteTxLock.test.ts`；为 7 项业务写入补齐 `withExclusiveBusinessOperation` 独占锁；将月结最终状态更新合入同一事务（保留推进工资表与最终归档分离以兼容失败重试）；退休/其他工资拆分导入合入同一外层事务；`HistorySalaryPage` / `UnifiedSyncDialog` / `MonthlyPayrollPage` 补齐异步响应代数守卫与按钮互斥。
- 第三批（双机同步与报账入库）：修复 `keep-local` 冲突解决后的版本号收敛、`sync_uid` 缺失快速失败、同步包清理计数准确性；`人员状态` 退出同步捕获且启动刷新期间抑制捕获；修复历史整月同步单月修改误重排全部月份；报账仓储保护 `id`/`sync_uid`/`md_*`，唯一索引冲突改为原地更新而非 `INSERT OR REPLACE`。
- 第四批（备份恢复与文件监听导入）：全量备份导出 `normalRestartArguments()`、跳过启动恢复二次重启并等待清理残留 WAL；旧 `.zip` 恢复修复单位查询、回滚重启防死循环、排除临时目录并先清目标 `data`；导入监听改为先看工作簿内容再判年调、30 秒稳定性超时返回 `false`、记录非 `ENOENT` 移档错误；修复 `commitExcelImport` 重复写失败日志及预览与追加模式不一致。
- 第五批（报账金额、子进程与安全边界）：报账打包改为分/两位小数口径；差旅批次强制校验 `reportFingerprint` 与业务根目录；发票子进程补齐退出校验、定时器清理及未捕获异常回报；加固手机同步附件白名单/MIME/`nosniff`/413/204/CORS 与健康检查地址（默认口令按要求未改）；收紧 `app:open-path`、`confirmBatch`/`openBatchReport`、`pushImportIpc` 路径与体积限制，移除 `unit-settings:set` 与 `monthly-payroll:list-runs` 的 `licenseFree`（保留 `monthly-payroll:print-settings:set` 为 `payroll.view` 以兼容 `R-PRINT-20261017-01`），诊断入口移除硬编码密码，转义 `voucherMergeScript` 状态 HTML，移除 `InvoiceList` 的 `v-html`。
- 第六批（死代码与定时器清理）：移除已弃用的 `sync:get-auto-settings`/`sync:set-auto-settings` IPC 入口及 preload 暴露（保留 `autoSync.ts` 以不破坏现有单测），删除零调用的 `portalDomRecorderScript.ts`，补齐 `IntegratedPortalPage` 与 `MonthlyPayrollPage` 卸载前定时器清理。
- 验证：`typecheck` 通过，`check:scripts` 31/31 通过，`test:electron-security` 通过，`node reimbursement/server/test-sync-server.cjs` 通过，`test:local-master-cycle` 100/100 通过，`test:unified-sync-capture` 通过，9 组回归单测 70/70 通过，6 组 IPC/安全单测 42/42 通过，`npm.cmd run build` 通过，`git diff --check` 通过。未运行完整全量单测（避开旧 Windows 路径依赖及已知时间/运行时基线失败），未改动生产数据，未重新打包安装包（原 `2.6.59` 安装包在修复前构建，发布前需重打）。
- 四层回滚：代码按文件回退本次工作区改动（未提交，版本号 `2.6.59` 沿用既有未提交变更）；无表结构、生产数据或同步登记表分类变更；配置无生产改动；若已发布，按项目规则不得降级，须回退代码后升更高版本号并双端一致安装。

## R-GZ-20261114：已分类保险补缴导致正式工资月结失败

- 现场：2026-11-02 的 10 月月结在文件归档后报“补扣工资不足以对应已确认保险补缴”。13 笔分类共 1239.03 元与现存补扣匹配，不能靠删除分类或更改工资金额解决。
- 根因：清零补扣后立即重算，但月份尚未推进，仍按源月分类校验，导致事务回滚。文件移动不属于该事务，因此目录存在不代表月结成功。
- 修复：归档前校验当前分类；同一事务中清零、推进全部工资表，再重算。月份推进日志保存重算后的完整结果，供反月结保护核验；不放宽原补缴校验，不改变历史封存顺序。
- 回归：真实月结服务、内存 SQLite、既有脱敏分类样本覆盖正常月结、重算失败回滚后重试、重复月结、历史金额保留、反月结恢复和金额不足写前拒绝。新增用例先复现原异常，再验证修复。
- 范围：monthlyPayrollRuns.ts、monthlyPayrollLifecyclePersistence.test.ts 和本记录。未更改版本、依赖、表结构、同步登记或生产数据。已有未提交文档保持原样。
- 验证：修复前相关三组 88/88 通过；新增用例在旧实现上复现两次同一异常。修复后本地主本周期专项 100/100、补缴分类及普通月结专项 7/7 通过，类型检查通过。完整单测未执行，避免旧 Windows 测试访问固定生产路径；真实生产月结未执行。
- 回滚：代码仅还原本次三文件增量；数据、配置未变，无需恢复；未发布安装。后续若发布，回退需使用递增新版本并保持双端一致，不能装回旧版本。生产遗留的过期报表、历史和归档留痕需在实际恢复前核验，不能仅强改月份。
- 构建：npm.cmd run build 通过（含类型检查、主进程及渲染端构建），git diff --check 通过。仅有构建体积和混合导入提示，未生成安装包或安装。

### R-SCHOOLHIRE-COMMON-PRINT-20261020：校聘工资使用公共工资打印

- 用户确认保留“校聘工资表”标签，去掉校聘预览下方“打印与导出、记账凭证”两个按钮；校聘历史行不再显示“报表文件、查看报表”，保留历史“打印与导出”并转到公共预览。
- 原因：校聘使用独立预览窗口及temporary-payroll设置，公共工资报表工具栏只在regular分组出现。现通过原只读HTML接口额外返回指定版本的工资打印网格，公共getSalaryWorkbookHtml/printSalaryWorkbookHtml/exportSalaryWorkbookPdf接收extraSheetsOnly，不加载在职源，不重复扣险。打印类型沿用salary，因此同一打印机、纸张下与在职共用字体、比例、偏移；原机器临时工资设置保留不删。
- 只改5个业务文件：MonthlyPayrollPage.vue、monthlyPayrollPageHelpers.ts、shared/temporaryPayrollReport.ts、temporaryPayrollOutputService.ts、salaryPrintHtml.ts。无新增IPC/权限、数据库、同步、金额或月结规则变更。校聘表保留应发/个人代扣/实发，金额两位小数，银行账号保留字符串，单位承担不打印。历史月份及版本校验、过期异步响应保护保留，版本号仍2.6.55。
- 正式月结和正式报表“全部打印”按钮只在正式分组显示，不能在校聘预览中误操作在职业务；校聘月结仍在历史校聘操作行。校聘“打印当前视图”、PDF/Excel共用公共工具栏，打印/PDF使用同一公共接口及salary配置；Excel仍按已选工资版本导出。凭证查看和推送仍在原“报销凭证/凭证”页及历史操作。
- 回归覆盖指定工资所属月份/版本、公共预览/打印/PDF相同载荷和profile、IPC可克隆性、页码、旧月响应拒绝、去重复入口及正式操作隔离；真实输出服务提供网格且不写输出。隔离Electron用19条虚构记录执行公共分页，A4及210×130均通过，最后一行、账号前导零和金额保留，无单位承担；没有真实打印机操作。详情见release/校聘公共打印验证.txt。

### R-INSURANCE-SUMMARY-20261020：校聘医保合并支付摘要过长

- 校聘个人/单位医保等组合原先逐一列出险种，摘要过长。按用户指定改为“学校＋月份＋校聘医保等四险个人”和“学校＋月份＋校聘医保等四险单位”，保留校聘标识，不影响其他支付摘要。
- 仅改insurancePaymentGrouping.ts输出摘要，分组键及14条支付的金额、经济科目、资金性质、账户、人员/个人单位边界不变；逐险种核对和会计分录不变。按新摘要重新生成，旧文件不直接改写；报表指纹包含保险导入页，新旧摘要不会错误复用。
- 回归增加准确短摘要断言，修改前失败、修改后通过；修改前后14行逐格比较，除指定两条摘要外其余单元格完全一致，合计1166584.88元不变。版本保持2.6.55，未改生产数据。安装包和验证见release/医保摘要精简验证.txt。

### R-RECONCILE-ORDER-20261020：校聘核对与自动生成抢占同一业务锁

- 实例1日志：17:43:59.982开始temporary-payroll:reconcile，17:44:00.001提交monthly-payroll.generate，00.002生成因“正在核对临时工资台账”被拒绝，00.278核对成功。17:45:42再次重复同一顺序。核对约0.3秒，不是卡住数分钟；失败的生成没有排队或自动重试。
- 根因：预处理普通成功分支`void runTemporaryReconcile()`后立即`await runGenerate()`，与主进程独占业务锁冲突。修复仅改MonthlyPayrollPage.vue：去掉该处并发启动，在所有预处理确认分支共用的runGenerate入口等待核对；核对未通过、异常或返回已过期时停止，保留结果和提示。等待期间月份改变不得生成新月。未适用独立核对的情况保持原范围，由生成主进程原有依据检查继续保护。
- businessOperationGate、后台核对、生成期间/金额校验及写入规则不改。未修改数据库、生产数据、同步、IPC、配置和版本号；此前未提交修改保留。
- 回归执行实际页面三个函数，以真实业务锁封装IPC替身；覆盖普通、身份确认、回写确认、两者组合4个入口，核对失败/异常、月份切换和未启用校聘。修改前8项中6失败，修改后8通过，连同业务锁和页面状态专项23通过。安装包和完整检查、基线对比及四层回滚见release/核对生成顺序修复验证.txt。

### R-COMBINED-20261020：校聘报表组合、历史操作及保险支付汇总

- 用户确认：校聘工资表保留独立页签；校聘纸质报销凭证和记账凭证分别组合到原“报销凭证”“凭证”页，在职1、校聘2、五险一金3。组合只生成视图/导出副本，不合并两类业务记录及推送状态。旧编号文件不得直接拼入新编号；提示重新生成，已推送旧编号不得自动改号。Excel组合导出使用后台登记记录、单位/月份和文件哈希校验，不接受页面传入分录。原工资组合PDF导出范围不变。
- 已生成报表按所选报账月自动读取；校聘版本、报账月和异步请求代数均校验，手动选择保留。核对通过不再显示临时人员核对整块提示；实际差异继续展示并由后台检查。新增三个IPC均有显式权限及授权策略。
- 校聘历史可删除同工资版本、同报账月的整组未月结未推送输出。事务中留删除快照审计，删除记录随统一同步传播；工资版本和原物理文件、本机路径登记保留。已月结或推送状态非pending时拒绝删除。
- **修订20261019独立月结的下月存在保护**：下月已有真实工资仍整体拒绝；仅保险台账可按非空、唯一证件号及同名匹配合入新工资版本，旧保险版本保留，不覆盖。下月已核定社保沿用；社保来源未包含公积金且金额为零时，不能冲掉工资沿用的公积金。匹配不明、版本不完整、归档及混合工资停止。一次性项目清零、历史按报账月份归集及正式三表月结规则不变。
- 保险导入支付只在人员类别、个人/单位、险种组合、经济科目、资金性质、收款账户及其他全部支付字段一致时合并，负数和正数分开；险种核对和记账分录不合并。脱敏24条样例合成14条（在职9、校聘5），合计1166584.88元不变，在职单位养老30108、年金30109仍分开。
- 回归覆盖实际SQLite月结合并、版本保留、公积金保护、失败保护、历史归集及加密首次/增量同步；删除审计和同步；真实preload授权；组合页签及凭证文件读取、篡改拦截和导出。未对生产工资执行删除或月结，真实打印/门户推送未执行。完整检查、既有失败及四层回滚见release/校聘组合报表验证.txt。

### R-SCHOOLHIRE-INDEPENDENT-CLOSE-20261019：校聘独立月结，按报账月查询历史

- 用户确认：校聘月结放工资报账历史校聘操作行“打印与导出”之后。202610办理202609工资时，历史保存于202610，记录明确保留工资所属月份202609及工资业务年度；源202609只读，人员及工资结转202610。下月个税、补发补扣、考勤及其他一次性扣款归零，基本工资、其他工资和保险金额沿用，保险待重新核对；不与在职月结绑定。
- 新增temporaryIndependentMonthCloseService.ts及受payroll.edit、授权、首次同步校验和审计保护的temporary-payroll:close-month接口。以当前有效报表ID绑定源版本和报账月，主进程复核台账/报表金额、单位、是否已过期及推送中状态；历史追加、下月版本、源封存及审计批次在同一事务提交，任一步失败全部回滚。下月已有工资或保险台账时停止，不覆盖、不自动合并；无完整报表时不能月结。重复操作核对源指纹及历史展示/原始快照，内容一致只返回已完成，不重复造下月或历史，历史有变动则停止。
- 历史使用既有history_salary_periods/records表，类别local-temporary、显示“校聘工资”，独立batch前缀schoolhire-close:。已有字段配置raw.schoolHireCloses存放独立、可同步的结转留痕；旧temporaryMonthClose留痕保留原兼容，新独立结转不混入旧统一校聘月结档案，不解封或自动转换。校聘单独存历史不把正式工资月份误标封存；正式月结的保存、指纹及撤销只作用于正式范围，校聘历史、字段配置及汇总保留。普通历史导入只能更新正式类别，禁止覆盖/另造已结校聘类别；清空历史原有显式确认提示计入独立校聘本地档案。
- 校聘数据页过滤已归档月份，默认优先读取未归档月份；旧版本与源数据不删除，历史仍可查看和打印，输出标记为历史。历史报表显示“已月结”，按钮禁用，原文件不移动、不删除；月结前修改保存新版本继续令旧报表过期，重新报账生成新报表的既有规则不变。
- 计划及实际14个业务文件：新增temporaryIndependentMonthCloseService.ts；temporaryPayrollMonthClose.ts、temporaryPayrollLedgerService.ts、temporaryPayrollOutputService.ts、historySalary.ts、localSalarySnapshot.ts、temporaryPayrollIpc.ts、ipcChannelPolicies.ts、preload.ts、MonthlyPayrollPage.vue、TemporaryPayrollPage.vue、HistorySalaryPage.vue、shared/temporaryPayrollReport.ts、shared/historySalary.ts。类型集中于报表接口契约，未在shared/temporaryPayrollLedger.ts重复声明。另改6个测试文件，更新AGENTS.md与architecture.md及本文。此前同任务未提交内容保留，无无关清理。
- 未改数据库表结构、同步表登记/引擎、导入识别、三张工资表写入及正式月结业务规则、实例路径/输出目录/备份范围或依赖；未修改生产数据。新历史及台账版本沿既有整月历史与台账同步链路传递；两端各自并行改同一报账月，继续按现有整月冲突机制拦截，不自动拼接。
- 验证：基线类型/构建通过，1692通过、既有10失败；修改后1711通过、同10失败，新增19项通过；类型及构建通过，本地主本周期96项通过。真实SQLite验证三种先后顺序（校聘先结、在职先结、在职已存历史尚未前滚），正式反月结和重新存档、归零与沿用、跨年、报账月归集、历史导入隔离、已有下月拒绝、失败原子回滚与重试、重复月结、历史快照损坏、源改动、单位停用、推送中拒绝及旧留痕保护；真实加密首次/增量同步验证另一端正式历史与独立校聘历史并存、下月及审计外键完整。真实preload授权测试、组件取消/重复点击/刷新测试及隔离Electron界面确认按钮位置、确认内容和完成状态。未操作生产库、未安装或真实打印/门户推送。
- 发布兼容性：旧2.6.54历史整月写入不认识schoolHireCloses，不能在相同版本号下与本次代码混用同步。2026-10-19用户明确确认升至2.6.55并打包实例1，通过npm version同步修改package.json/package-lock.json，包内版本2.6.55；两端需相同新版本再同步，旧版由已有版本校验拦截。中间2.6.54构建不作为交付包。
- 四层回滚：代码只撤本轮增量，保留先前未提交工作；无生产数据迁移，后续实际月结需恢复时先全量备份并另行授权处理历史/下月及同步，不能只回退软件或删除某张表；配置没有变化；正式发布撤回必须回退代码再升更高版本、两端一致安装，不能降级。本轮未执行不可逆业务操作，不新增独立校聘反月结入口。旧归档、已有下月或历史冲突不会自动处置。

### R-SCHOOLHIRE-TAX-20261019：校聘历史四项展示及报账前个税确认

- 根因：校聘历史记录共用在职专用金额列名，完整个人代扣被放在“社保个税”列，容易误认为混合汇总；原校聘报账只读取已存台账，不读取个税文件。用户确认改成报账前核对、确认差异后另存版本再生成。
- 校聘行合并在职专用列区域，独立显示校聘人数、应发、个人代扣、实发；在职原列、位置及操作不变。报账按钮先打开个税核对窗，逐行展示原税额→文件税额和实发变化，勾选确认的差异才写入新版本，不覆盖旧版本；未选差异及未匹配记录保留原值。无差异不额外创建版本。
- 来源固定为当前实例导入根目录，复用内容识别与本期应补（退）税额解析、既有申报期间校验（202610报账的税款所属期为202609）。不使用累计税额，不按文件名或姓名匹配。多份个税文件、错误/混合/缺失期间、非数值或错误公式、负税额或负实发阻断生成。无来源、缺失/重复证件号、姓名不符及未匹配明确提示，需确认保留原值后才能继续；明确0可以经确认清除旧税，源文件空白不视为明确0。
- 主进程保存10分钟核对凭据，绑定单位、工资期间、报账月份、版本和完整台账及来源文件指纹；确认只接受已预览的行号，不接收界面税额。确认及事务内复核指纹，提交前再核文件内容；变化则拒绝旧预览。写税额另验payroll.edit，生成入口仍受payroll.export、授权、首次同步和审计保护。旧生成IPC改为必须经过核对凭据，新预览IPC登记查看权限，不增加licenseFree。
- 版本保存复用既有统一台账持久化事务，保留保险、税前基数、来源工资文件信息和旧报表；备注追加个税核对文件与报账月。已确认新税版本而生成失败时明确提示已保存版本，重新核对后重试不重复造版本。来源多个文件时不猜选最新一份，请移出本次不用的文件再核对。
- 范围：7个业务文件：temporaryPayrollTaxReview.ts（新增）、shared/temporaryPayrollReport.ts、temporaryPayrollIpc.ts、ipcChannelPolicies.ts、preload.ts、TemporaryPayrollPage.vue、MonthlyPayrollPage.vue。4个测试文件及本文；工作区此前同一任务未提交修改完整保留。未改数据库结构、同步登记/引擎、导入识别、三张工资表业务、正式月结、实例路径、配置、版本或依赖，未操作生产数据。
- 验证：修改前类型/构建通过，1671通过、既有10失败；修改后类型/构建通过，1692通过、同10失败，新增21项全通过。新增税额链路测试使用临时目录虚构Excel和内存SQLite，覆盖确认前无写入、另存版本、旧值保留、保险不重复扣除、0税、重复/错名/缺失/未匹配、期间错误、非法数值/负值、文件/版本变化、编辑权限与开关、生成失败重试。实际SFC挂载覆盖确认按钮门禁及核对凭据传递；隔离Electron检查真实历史模板和真实核对窗（虚构19人），截图和检查结果留在测试包验证资料中。未安装、未实机打印、未推送真实门户；本地主本周期专项未执行，因为本轮不改三表写入、月结或正式历史档案。
- 四层回滚：代码仅撤销本轮7个文件的增量，保留此前工作；数据无迁移及批量修复，后续用户确认新增的税版本可查旧版，实际恢复须全量备份后另行授权另存版本，不删除历史；配置无变更；发布回退须回退代码后升更高版本、两台机器一致安装，不能降级。外部已经执行的付款/门户入账不由本轮回滚处理（本轮未执行）。

### R-SCHOOLHIRE-ACCOUNTING-20261019：补齐校聘记账凭证、独立推送与同表展示

- 原因：前几轮只生成校聘工资表及纸质报销凭证，没有用于推送的一体化记账凭证；历史区域仍为另一张表，未满足在职下一行的展示要求。用户已确认完整补齐本轮12个业务文件及新增接口范围。
- 一次校聘工资报账保存两份文件：工资表/报销凭证工作簿、标准51列“凭证”工作簿。原子登记一个业务输出及两条本机文件记录，失败撤销本次文件；已有有效输出复用，文件丢失重建仍保留已推送标记。文件扁平写入数据输出、不覆盖，台账版本和源数据不改。
- 编码依据用户提供的凭证.xlsx中2026-06-28第20号校聘工资凭证：财会500101借完整应发，2307/001030贷个人公积金、2307/001031贷个人五险、210207贷个税、410102贷实发；预算7201010103借实发、61010202贷实发。预算项目321322220000100002079、功能2050204、资金性质2、经济分类30199按模板使用。只适用于已确认的沭阳塘沟高级中学，不将此校预算编码套用其他单位；其他个人扣款暂无确认科目时阻断，不猜测。附件数沿用模板2。
- 同一工资报账历史表中，校聘记录紧跟首条在职记录；使用regular:/schoolhire:前缀防止数值ID碰撞。两类操作分支隔离，不向正式工资汇总、推送状态或月结注入虚构记录。两类报表共用报表视图区，通过在职/校聘工资表/校聘报销凭证切换。
- 校聘推送使用自己的输出ID和尝试ID，无正式工资runId。主进程重新检查单位开关、版本、过期及本机文件SHA256，返回经验证的同一份字节；后台登记queued/success/failed，支持同步。开始前再校验，失败不自动重传，已成功重推须明确确认。推送控制器交接期间保留占用状态，避免600ms切换窗口覆盖队列。结束回写只覆盖同一尝试，不能误改在职或旧尝试状态；外部结果未确认时提示先核对门户。
- 计划与实际均12个业务文件：temporaryPayrollAccounting.ts（新增）、temporaryPayrollReport.ts、temporaryPayrollOutputService.ts、shared/temporaryPayrollReport.ts、TemporaryPayrollPage.vue、MonthlyPayrollPage.vue、integratedPushController.ts、insurancePushQueue.ts、IntegratedPortalPage.vue、temporaryPayrollIpc.ts、preload.ts、ipcChannelPolicies.ts。另有回归及本文。新增生成/推送状态接口按导出/编辑权限和授权审计登记；无schema、同步分类、三张正式工资表、月结、保险缴纳、配置或版本号变化。
- 验证：类型与构建通过；新增回归覆盖51列文件、财会/预算分别平衡、应发100496.78/个人代扣5557.88/实发94938.90、未知编码阻断、两文件失败回滚、重复确认/重建防绕过、文件篡改/过期、输出ID独立回写、队列交接、真实首次及增量状态同步且本机路径不外传、在职下一行及ID碰撞。全量基线1660通过/原有10失败；本轮1671通过/相同10失败。隔离Electron用实际模板和虚构数据核对同表位置及报表区；未操作生产库、安装、实机打印或向门户真实推送。
- 四层回滚：代码只撤回本条12文件改动，保留此前工作区修改；数据无迁移，已保存旧版本/快照不删除，新增输出和结果保留；配置无变化；正式发布后回退要撤代码再升新版本、两端一致。真实门户已入账结果不能通过回退软件撤销，须按外部系统更正流程处理（本轮未执行真实入账）。


### R-SCHOOLHIRE-GROSS-20261019：校聘报表还原应发并完整列示个人代扣

- 用户确认：v3基本工资、其他工资已扣个人五险、公积金但尚未扣个税。两份独立报表按“应发＝扣险后基数＋已扣个人保险”“个人代扣＝个人保险＋个税＋其他个人扣款”“实发＝应发－个人代扣”列示；不把个税再次加回应发，不打印单位承担。
- 调整仅在temporaryPayrollReport.ts的独立工资表/报销凭证派生显示金额；保留台账、计算、同步和输出快照的原始字段口径。原应发模式不再加保险；扣险后模式由实发加完整个人代扣还原应发，可兼容公积金尚未预扣的旧记录。报表逐人校验应发减个人代扣等于实发，工资表/凭证共用相同派生值。
- 更新表格只读检查：202609、19人；76个公式均可独立求值，与缓存结果一致，无公式错误值。但I24的SUM(G24:H24)漏减个税，应改SUM(I4:I23)；I5:I23公式漏减各行个税，当前税为空所以暂未产生差额，建议统一SUM(G行:H行)-N行。原文件未改写，合计行不作为人员导入。
- 脱敏样本经真实解析、导入预览和内存SQLite提交成功：扣险后工资95000.00，个人五险/公积金5496.78，个税61.10，应发100496.78，个人代扣5557.88，实发94938.90，单位9838.38仅保留不打印。原始文件无入库操作。
- 范围：1个业务文件、2个测试文件、1个脱敏fixture及本文；不改导入识别、schema、IPC、同步、三张正式工资表、正式月结、配置和版本号。验证：类型、构建通过；全量1660通过、既有10失败，基线1656通过、相同10失败；新增报表回归先红后绿，相关台账与报表61通过，当前/历史版本快照不被改写。
- 回滚：代码仅回退本条报表派生显示修改；数据未迁移、原表未改写，新增导入测试仅内存库；配置无需回退；正式发布后回退要恢复代码再升新版本，两端一致安装。未用Excel原生重算、未操作生产库、未实机打印或安装。


### R-SCHOOLHIRE-ACTIONS-20261019：选择、清空、工资表精简及历史报表

- 根因：校聘页的精简操作参数同时隐藏选择列及批量操作；独立工资表固定包含单位列；校聘输出已持久化但尚无历史列表查询入口。
- 用户确认后补齐行勾选、全选、删除选中和清空本表。清空不受搜索过滤缩小，确认列示月份和行数；后台校验版本、单位开关及归档状态，多月份在一个事务内生成新版本，失败整批回滚，旧版本和已生成输出保留。
- 校聘工资表（含Excel/PDF/打印）不再输出单位承担列及合计；保留数据和原金额计算。工资报账按钮移至“校聘工资”行右端，去掉本地数据及用户指定的期间/版本说明，不移除后台保险、个税期间校验。
- 校聘输出接入工资报账页同一历史报表区域，按报账月份归集并保留工资所属月份、版本、生成时间、状态和文件操作；历史重出使用指定版本。旧工资报账输出未保存报账月时按所属月的次月归集，旧通用台账按自身期间归集。文件路径只从本机登记读取，文件不存在仍可查看版本和重新输出。
- 范围：确认的10个业务文件（3个界面组件，台账服务、报表服务、输出服务，共享报表类型、IPC处理、IPC权限登记、preload）及测试。新增批量移除/历史查询通道，编辑与查看权限分别登记，授权及审计保留；未改schema、同步登记、三张工资表、正式月结、配置和版本号。
- 验证：新增回归先复现单位列问题；类型、构建通过，全量1656通过、原有10失败（基线1649通过、相同10失败），覆盖跨月份事务回滚、归档拒绝、勾选及清空取消、跨期间历史归集、文件不存在、IPC权限及授权。隔离Electron以虚构19人核对复选框、清空及无单位列工资打印样张；未操作生产数据或真实打印机。
- 回滚：仅回退本轮代码，保留之前未提交修改；无生产数据迁移，清空保留历史版本，实际恢复记录需备份并另行授权；配置无需回退；正式发布后撤回必须升新版本并两端一致安装。历史报表不参与正式工资汇总或月结。


### R-SCHOOLHIRE-RECORDS-20261019：校聘逐条维护、空白按零和单独报账

- 用户确认：空白金额按0保存、计算和打印，取代下述早期记录的“空白待补”口径；不把参保状态、缴费基数或未知公积金扣除口径改成默认值。已有版本不批量重写，新保存/导入版本才规范金额。
- 数据页复用三张工资表的列表及详情组件，只保留记录、导入、搜索；单行具体字段表头，业务年度由所属月份派生，逐条保存/删除，保留版本冲突检查。列表可查看各所属月份，导入以文件月份为准。通用组件新增可选参数，三张正式工资表默认行为不变。
- 工资报账页新增校聘工资报账入口，按报账月的上月工资独立打印工资表、报销凭证或两者；不生成保险缴纳单，不重复支付保险。复用原输出、打印和历史快照接口，输出文件记录用途。旧记录非零扩展金额仍列示，避免精简表头后明细与合计无法核对。
- 范围：8个业务文件（校聘页、报账页、通用列表、台账保存、导入存储、报表类型、报表生成、输出服务）及相关测试；无数据库结构、IPC通道、授权、同步、正式工资表、月结、配置或版本号变化。
- 验证：类型检查、构建通过；全量1649通过、10项原有失败，修改前为1644通过、相同10项失败；本地主本周期83通过。使用隔离Electron和虚构19人记录核对单行表头、点击详情及打印样张，未操作生产库或实机打印机。旧空值同步及旧月结测试使用真实旧格式数据构造，保留原断言。
- 回滚：代码撤回本条涉及的修改；数据保留全部历史版本，若需修正新保存金额，应先全量备份再另行授权处理，不能靠降级自动还原；配置无需回滚；正式发布回退需恢复代码后升新版本并两端一致安装。2.6.54测试包不代表已提交、推送或正式发布。

### R-SCHOOLHIRE-VIEW-20261019：名称、v3字段及报账月/所属期分离

- 原因：菜单仍显示临时工资；界面直接展示通用字段全集；工资报账将所选月份同时用于工资和保险台账，导致10月找不到9月校聘工资。
- 用户确认：10月报账默认读取9月校聘工资，保险、个税各按申报文件所属期校验，不把三者统一前移。工资报账页面分别读取上月工资台账与当期保险台账，两个版本状态分开，跨年取上年12月。保险台账缺失时不以工资台账替代。后台原有申报期间检查不变。
- 界面：菜单/设置统一称校聘；列表与主编辑项按v3字段，补充档案、旧金额、参保信息和原计算口径收起保留。v3编辑两项工资同步扣后基数；其他既有收入项非零时保留旧口径，不能覆盖。代扣明细合计留存保险与个税，界面“本次扣款”仍为实际本次扣款，不重复扣险。
- 范围：4个界面文件及界面回归；无数据库结构、同步登记、授权、导入识别、后端工资算法或月结变化。修改前基线：类型/构建通过，全量1641通过、既有10失败。
- 回滚：仅撤回本次界面修改；数据和配置无迁移，隐藏字段不删除；正式发布回退需升新版本并两端一致。


### R-SCHOOLHIRE-BLANK-20261019：v3空白项导致重复扣险和整表拦截

- 根因：扣险后金额只在基本工资、其他工资两格均填写时生成；其他工资为空时回退到应发减全部个人保险的旧算法。另外，已明确扣过公积金仍要求金额明细、空白个税被与真实差额一样拦截。
- 修复边界：仅 v3 解析、校聘专用金额计算和导入核对。v3 按模板 SUM 语义累计已填工资项，原明细空白与 missing 来源保留；所有工资都未填时仍不推算净额。已明确扣过公积金时不重复扣款，不要求个人公积金明细才能计算到账。个税未知可导入待核实版本，预览明确实发是已填小计，正式输出继续阻断；真实差额仍拦截。原应发模式不变。
- 验证：19名虚构人员 fixture 重现（其余工资为空、个税仅首行已填），新增测试先失败再修复；覆盖预览、真实SQLite提交、未知税与住房金额保留、错误实发拒收及未核实输出阻断。
- 回滚：撤回本次三个业务文件；无 schema、配置或生产数据改动。新导入的台账仍保留版本，不删除真实数据回退；恢复旧算法后输出须重新核实。正式发布回退需升新版本并两端一致。既有10项基线失败另行处理，本次不改。


### R-SCHOOLHIRE-PICKER-20261018：校聘工资直接选文件导入

- 现象：未监测到工资表时导入按钮置灰，用户无法选择已有本机文件。
- 调整：复用既有 Excel 选择器；无监控文件也能点击导入，选取后预览差异并确认，提交同一路径与版本/内容指纹。取消选择不丢弃草稿。移除数据页重新读取、预览与输出按钮；原报表接口保留供后续报账调用。
- 文件边界：工资导入允许绝对 Excel 路径，并执行开发隔离、普通文件及大小校验；相对路径保持实例导入目录限制。社保核对路径不变，未新增 IPC 或改变权限/授权分类。
- 回滚：恢复本次页面与导入路由修改；无数据、配置或 schema 迁移；正式发布回退须升新版本、两端一致。测试包仅供单机测试，不能与同版本旧代码混用同步。

### R-SCHOOLHIRE-LOCAL-20261018：工资报账不再依赖校聘工资源文件

- 现象：已使用独立本地台账，工资报账仍显示“临时人员工资表 必需/缺少”，并保留另一条导入入口。
- 修正：移除工资报账页校聘源文件卡片与导入调用；按所选月份读取已保存台账，显示本地版本、人数并保留社保核对。未保存时提示至校聘工资数据页维护，不回退为要求 Excel 文件。
- 边界：仅该页面及回归，无 IPC、库结构、同步登记、导入识别、月结或三张工资表规则变更；数据页原有导入保留。
- 回滚：代码恢复该页面；无数据迁移、配置变更；正式发布后回退需升新版本并两端一致。回归覆盖两种工资来源模式均无校聘文件卡片、无文件时读取本地版本并核对。

### R-SCHOOLHIRE-20261018：校聘工资独立所属月份及 v3 税前净额

- 原因：校聘台账读取、写入和导入依赖三张正式工资表当前期间，正式月结还会封存并推进校聘记录，导致空表报错、次月不能办理上月工资。
- 2026-10-18 用户确认：校聘工资独立选择所属月份，界面和 v3 人员行使用六位年月（202609）；不受在职月结影响。新正式月结不再捕获或推进校聘台账；已存在的旧月结恢复留痕仍按原规则恢复，已归档校聘版本仍只读，不自动解封。
- v3 特定结构（月份、基本工资、其他工资、实发合计）：基本工资和其他工资已扣个人五险及公积金，只再扣个税；个人保险和单位保险原样保存。月份缺年份、混月、表头与行月份冲突均阻断。未填金额仍保留未知，不从空白推算工资。
- 旧业务断言仅针对用户明确变更的月份规则更新；旧月结生命周期断言保留，通过旧格式捕获函数构造升级前留痕，另验证新流程不修改校聘数据。
- 回滚：代码回退本次文件；无 schema 或生产数据迁移，原台账各月份保留；配置无变更；发布回退须升新版本并两端一致，不能直接安装低版本。若已按新规则补录跨月台账，回退前先全量备份并评估旧月结限制，禁止删除补录数据来兼容旧程序。


修改任何模块前先查本文件。P0 / P1 问题修复后，在这里补一条记录。

每条记录的格式：

- **现象**：出了什么问题，或者差点出什么问题
- **原因**：为什么会发生
- **防护**：现在靠什么防止再次发生（规则、代码、测试）
- **相关**：相关代码或文档

> 初稿说明：以下条目从 `AGENTS.md` 原有的历史说明中整理而来。没有记录 bug 编号和具体日期的，请后续补充。

---

## R-GZ-DEV-20261018：开发进程不得共享正式数据或同步身份

- **现象**：原开发启动使用正式固定根，并自动启动同步、监听和门户能力。
- **防护**：未打包 Electron 主进程强制显式独立副本；复制库迁移前审计、路径/别名检查、独立会话和临时目录；同步与外部业务入口后端硬阻断，保留正式授权。
- **限制**：应用级护栏不能替代恶意并发文件替换的 OS 隔离；Office、外部打开和实体打印在开发版停用。最终 CI、独立审查和本机副本验收以 PR #14 为准，未验收不能启动。
- **相关**：[本机准备、验证及四层回滚](development-data-isolation.md)。

## R-GZ-20261018-DIFF：增量导入与回写确认的金额安全

- **现象**：整月替换清掉未提供数据；已扣五险净额重复扣险；保险或个税在完整预览前写入；旧确认在无差异分支绕过校验。
- **原因**：导入覆盖语义、金额口径和预览事务边界分散；Excel 行号不构成身份；无差异不等于确认仍有效。
- **防护**：稳定身份逐字段增量、可空税前净额与公积金口径、完整所有批次差异、原值/来源/上下文绑定一次性令牌、事务及独占锁；纯月结重算不写外部税。未知口径或新口径快照合计失配拒绝输出。
- **回归/限制**：合成测试覆盖金额、令牌、回滚、历史及两库同步；最终 CI 与未完成手工验收以 PR #13 记录为准，不能据此直接上线。
- **相关**：[范围、验证与四层回滚](archive/payroll-confirmed-diff-20261018.md)。新增字段上线并双机同步后不能以安装旧版回退。

## 打印类

### R-PRINT-20261017-03：差旅批量打印只有最后一页使用指定字体

- **现象**：同一次差旅批量打印的首末页字体、换行规则不同。
- **原因**：字体和单行规则误写在 `.print-page:last-child` 中。
- **防护**：字体和单行规则应用到所有打印页，最后一页只保留取消额外分页的规则；原纸型与字段坐标不变。
- **回归**：隔离 Electron 使用实际组件样式，先复现固定基线首末字体不同，再验证当前两页字体一致、无额外空白页；既有差旅打印测试保留。
- **相关**：`TravelReimbursementDocuments.vue`、`scripts/check-reimbursement-print-layout.mjs`。

### R-PRINT-20261017-02：报账纸面预览与针式凭证字体裁切

- **现象**：报账明细的纸张视图没有应用最终打印比例，归档备注列的屏幕和纸面范围不同；凭证切换打印机会沿用旧校准，所选中文字体还可能被固定高度字段裁底。
- **原因**：屏幕和打印各自使用排版规则；旧本机布局按全局保存；单行字段固定 16px 高并隐藏溢出。
- **防护**：明细/导入表的 A4 整页与 130mm 裁剪版复用分页 DOM，最终比例只生效一次，字体和校准按本机打印机/表型/纸型保存。针式保持 230×132mm、既有坐标和物理 100%，实际字形边界校验后输出。金额越界不省略，末行和合计同页。设置损坏或保存失败明确提示，打印期间锁定设置。
- **回归**：6 项 profile 行为回归；实际 Vue/Electron 验证 45 行明细、前导零账号、大金额、合计与裁剪区、超宽阻止、预印凭证中文完整，使用虚构数据及隔离目录。
- **相关**：[实施与验证记录](archive/print-settings-implementation.md)、`scripts/check-reimbursement-print-layout.mjs`。

### R-PRINT-20261017-01：报表最终缩放、字体、预览与实际输出不一致

- **现象**：界面比例与 CSS 内置比例叠乘；工资预览、普通报表、PDF、凭证附件计页采用不同入口。换字体、历史月份或快速打开预览时可能看见旧排版、旧页数。
- **原因**：排版设置未完整传入 HTML 服务和页数缓存；屏幕与打印分别分页；异步设置读取、切换凭证的后台计页缺少时序保护。
- **防护**：按本机打印机/报表/纸型保存最终小数比例、实际系统字体和毫米偏移；迁移原有效比例。预览、PDF、打印与计页共用实际字体测量、重复表头和完整合并块分页；纸面及单元格超界明确阻断。字体变化不复用旧页数，历史计页与打印同源。设置采用部分更新；打印和临时预览加载期间锁定相应输出，拒绝过期结果。工资附件不回退快照旧页数，保险既有附件口径保留。
- **回归**：新增迁移、字体、权限、缓存、实际组件异步行为测试；隔离 Electron 验证 A4/顶部 130mm、单位列显隐、末行金额，静态预览再输出与直接 PDF 逐页像素一致。使用虚构数据，未读取生产库。
- **边界**：Windows 字体/驱动和针式进纸仍需实机验收；原完整测试及安装包限制如实保留。
- **相关**：[实施与验证记录](archive/print-settings-implementation.md)。

### 临时工资台账扩展：历史、人工修改与单位部分输出边界（2026-10-17）

- **现象**：原有临时业务只有导入和汇总核对，没有与在职工资相近的月度维护页面；直接复用
  整月导入会覆盖新增的人工修改，直接把核对大额推算写回工资还会改变个人实发。
- **原因**：旧数据只保存金额数值，没有逐项缺失/零值来源和人工修改标志；页面、核对、输出
  原先没有统一绑定已保存的月度版本。
- **防护**：2.6.52 按用户授权新增专用台账、整月历史版本、来源记录及资金归属快照。保存按
  expectedVersion 核验；人工重导需内容指纹与明确确认；单位费用独立汇总。明确 0 保留，推算
  不写回明细。预览与实际输出读取后台同一版本，输出全月；单位部分可隐藏，完整快照仍保留。
- **回归**：新增台账、真实 preload/安全 IPC、Vue 页面、Excel/HTML/输出服务及实际 SQLite
  加密基线/增量同步用例；具体实际执行结果见实施记录。只读预览不产生业务输出记录；审计不
  记录完整工资对象。旧三表和月结回归继续保留，未调整旧断言使其通过。
- **限制**：已保存的资金归属不等于已完成正式财政付款映射；社保混合申报正式输出待实物确认。
  同月两端离线同时建立不同新版本仍需处理同步冲突，不能自动合并或按最后到达覆盖。
- **相关**：`archive/temporary-payroll-ledger-implementation.md`、`已实施-临时人员工资社保.md`。

### R-GZ-20261017-01：工资报账状态提示混入凭证和报表打印

- **现象**：打印报销凭证、工资汇总等报表时，顶部出现“记录 #…：已月结。本月不能再做工资报账或重新生成报表”等页面状态文字。
- **原因**：当前报表和全部报表共用当前页面打印；`MonthlyPayrollPage.vue` 的打印样式隐藏了工具栏和历史列表，却遗漏了独立的 `.guidance-bar`。
- **防护**：仅在打印媒体下隐藏状态提示区，屏幕提示保留。`monthlyPayrollPrintVisibility.test.ts` 使用实际组件样式及提示区结构，通过 Electron Chromium 生成凭证和报表 PDF，断言提示不进入 PDF、正式标题和金额仍保留，并检查屏幕提示可见；修复前测试因 PDF 含提示失败，修复后通过。
- **验证边界**：测试使用虚构数据及临时目录，不连接生产库；真实打印机的纸张、驱动和套打位置仍需现场确认。

## CI 验收未决项

### Windows Electron 安全回归拒绝测试主窗口（2026-10-17 复核，未修复）

- **现象与位置**：`test:electron-security` 的独立 harness 调用 `app:get-version` 时，`assertTrustedIpcSender` 报“该接口只允许可信主窗口的主页面调用”；该步骤退出 1，后续同步服务 HTTP 回归被跳过。
- **级别与范围**：P2，Windows 自动验收未通过；现有证据不能推定生产权限绕过或资金数据错误。本地隔离检查通过不替代 Windows 验收。
- **已确认的边界**：改动前 `3ed36d9`（2.6.51）CI run 39006771178 attempt 3 和打印源码 `4ce0132`（2.6.53）CI run 39030762767 均出现同一失败；相关 guard、主窗口信任登记、harness、runner 和 workflow 未修改，新字体/打印设置服务不在 harness 依赖链中。
- **原因与建议**：具体失败条件未定位；应在 Windows 独立检查窗口对象、主 frame 身份与页面 URL 比较结果，保留可信窗口保护和原断言，不先归为误报或放宽权限。本轮仅记录。
- **相关**：[打印实施与 CI 记录](archive/print-settings-implementation.md#github-ci-最终源码复核)、`app/scripts/electron-security-harness.ts`、`app/src/main/ipc/ipcGuard.ts`。

## 数据安全类

### 一次"重新同步本月"会覆盖本地主本

- **现象**：历史工资中 `local`（本地快照）期间，被一体化同步重写，本地手工调整全部丢失。
- **原因**：历史工资是单一时间线，早期没有区分期间的来源归属。这是 raw_json 消费者盘点中发现的唯一真实陷阱。
- **防护**：`historyPeriodWriteRejection` 禁止一体化同步覆盖 `local` 期间；已封存期间只读，更正走当月补发/补扣。**这条的回归测试不得删除。**
- **相关**：`app/src/shared/historySalary.ts`、`docs/raw_json消费者盘点.md`

### 一体化导出改写已有行，下游覆盖上游

- **现象**：一份放错的导出文件就能抹掉一个月的手工调整。
- **原因**：工资先在本系统改，再推给一体化。如果导入允许修改已有行，就是下游数据反过来覆盖上游权威数据。
- **防护**：三张工资表"空表全量、非空只增不改"；整体替换必须先单独"清空本表"（带操作记录和回收站），再导入；行数查询失败按非空处理。
- **相关**：`app/src/shared/integratedSalaryImportMode.ts`、`npm.cmd run test:local-master-cycle`

### 全量备份能生成、却恢复不了（P0，2026-08-16 修复）

- **现象**：2.4.0（2026-07-22）把 `工资数据`、`数据输出` 移出 `gzbzdata` 成为顶层目录后，全量备份照常生成，但恢复任何新备份包都报「全量备份包包含无效文件根目录」。平时不会发现，只有数据库损坏、真要恢复时才暴露。
- **原因**：打包侧加了 `salary-output` / `data-output` 两个根，恢复校验 `validateManifestEntry` 的白名单仍是另写的一份 `['data', 'import', 'exchange']`，两份清单没有同步。
- **防护**：打包和校验共用同一份 `BACKUP_ROOT_KEYS`；恢复路径表 `resolveManagedRestorePath` 用 `Record<BackupRootKey, string>`，以后加根目录漏写这里会编译失败；`fullBackupRestore.test.ts` 覆盖含两个输出根的包可恢复、老备份包恢复时不清空这两个目录、哈希损坏在清理前停止等情况（旧格式恢复由 `globalBackupOutputRestore.test.ts` 覆盖）。

### 恢复旧备份后沿用旧同步序号（P1，2026-10-15 修复）

- **现象**：一台电脑恢复到较早备份后继续同步，新产生的修改可能重复使用对端已经接收过的序号，被当成旧消息跳过。
- **原因**：整库恢复同时恢复了旧的同步身份、发送序号和确认进度，程序重启后仍按原配对继续增量同步。
- **防护**：恢复成功后在备份范围外写入“必须重建首次同步”标记；普通同步和自动同步均停用，直到两台电脑分别执行重建，并由人工选择数据完整的一端创建首次同步包。重建不会自动抬高序号，也不会自行覆盖另一台数据。
- **相关**：`R-GZ-20261013-33`、`restoreMarker.ts`、`syncEngine.ts`、`UnifiedSyncDialog.vue`

### 恢复标记写入失败后保护失效（P2，2026-10-15 修复）

- **现象**：恢复已经覆盖数据，但恢复时间标记写入失败时，系统仍可能把后续补发当作从未恢复过而放行。
- **原因**：恢复标记在覆盖数据完成后才写入，写入异常只记录警告，不影响恢复成功结果。
- **防护**：当前格式和旧格式恢复都在安全备份完成后、覆盖任何业务文件之前写入标记；写入失败直接中止恢复，当前业务数据保持不动。后续写盘失败时保留标记并按恢复过保守处理。
- **相关**：`R-GZ-20261013-36`、`restoreMarker.ts`、`backup.ts`、`globalBackupService.ts`

### 恢复中途失败留下半套数据（P2，2026-10-15 修复）

- **现象**：恢复已经清理当前目录并写回部分文件后发生磁盘或权限错误，程序可能继续面对缺文件或新旧混合的数据。
- **原因**：恢复前虽然生成了安全备份，但写回失败后只把错误返回页面，没有自动还原，也没有阻止下次正常启动。
- **防护**：当前格式和旧 ZIP 恢复失败后都自动用本轮安全备份回滚一次；回滚成功后重启。回滚仍失败时记录安全备份位置并进入跨重启维护状态，数据库、导入监控和同步都不会启动。
- **相关**：`R-GZ-20261013-35`、`backup.ts`、`globalBackupService.ts`、`restoreMarker.ts`、`main.ts`
- **相关**：`app/src/main/services/backup.ts`、`app/src/main/reimbursement/services/globalBackupService.ts`，修复提交 `d5111c4`

### 用历史期间数据回写人事信息

- **现象**（设计上的风险）：如果用上年 12 月的工资金额反推人事属性，已晋升人员会被推回旧档次。
- **原因**：人事信息是"最新值"表，工资是"按期间"表，两者口径不同。
- **防护**：只有三张表**当前所在期间**才可以更新人事信息；工资年报等历史流程只读不写。工资→人事回写代码已整体删除，重新加回属于新功能。
- **相关**：`AGENTS.md` Monthly Close 第 5、6 条

### 月结顺序错误会丢失当月数据

- **现象**（设计上的风险）：先推进三张表到下月、再结转，当月数据已被改写，归档会丢。
- **原因**：推进会就地改写 业务年度/月份。
- **防护**：月结固定顺序为 结转 → 归档 → 推进；重跑半完成的月结时，已封存月份用内容指纹比对，不一致则拒绝而不是覆盖。
- **相关**：`archiveMonthlyPayrollRun`、`localSalarySnapshot.ts`、`monthlyPayrollRuns.ts`

### 工资调整后旧报表仍可推送（P1，2026-10-15 修复）

- **现象**：本月报表生成后再做调资、退休房补、乡镇补贴、转退休或回收站恢复，旧报表没有失效，可能继续推送调整前的文件。
- **原因**：这些工资写入绕过普通工作表修改入口，没有调用既有的报表失效保护。
- **防护**：调整及其撤销、转退休及其撤销、回收站恢复、五险一金回写和工资明细导入均在各自写入事务内标记对应月份未归档报表过期；失效失败时工资修改一并回滚。拆分导入逐张表处理，每张表写入后即完成失效，后续分组失败也不会漏掉已写入部分。
- **相关**：`R-GZ-20261013-08`、`app/src/main/services/loggedFieldUpdates.ts`、`activeRetirementTransfer.ts`、`operationLog.ts`、`annualAdjustmentHelpers.ts`、`excelImport.ts`、`worksheetMutationPersistence.test.ts`

### 分次导入历史工资删除同月其他类别（P1，2026-10-15 修复）

- **现象**：先导入某月在职文件，再导入同月退休文件时，整月替换会删掉先前的在职历史。
- **原因**：历史导入把单个工资类型的文件当成该月全部数据，`savePeriod` 删除整月明细后再写入。
- **防护**：文件导入按 `salary_type_id` 局部替换，保留同月其他工资类型；替换后在事务中重算期间统计和字段配置。
- **相关**：`R-GZ-20261013-15`、`app/src/main/services/historySalary.ts`、`historySalaryFileImport.ts`、`historySalaryFileImportMerge.test.ts`

### 跨机撤销转退休按本机行号删错人（P1，2026-10-15 修复）

- **现象**：A 机办理转退休后，在 B 机撤销时可能按 A 机的整数行号删掉 B 机上的另一人。
- **原因**：操作批次的 `meta_json` 只保存新建退休行的本机 `id`，而整数 `id` 不参与两机同步身份映射。
- **防护**：新批次记录退休行和源操作批次的 `sync_uid`，撤销按稳定身份预检、删除和判重；旧批次缺少稳定身份时停止自动撤销。
- **相关**：`R-GZ-20261013-22`、`app/src/main/services/activeRetirementTransfer.ts`、`activeRetirementCrossMachineRevert.test.ts`

---

## 同步与版本类

### 手改版本号导致 CI 长期失败

- **现象**：CI 从 2.0.1 一直红到 2.5.1。
- **原因**：手改 `app/package.json` 的 `version`，`package-lock.json` 没跟着变，CI 的 `npm ci` 拒绝安装。
- **防护**：版本号只能用 `npm.cmd version <new-version> --no-git-tag-version` 修改。
- **相关**：`.github/workflows/ci.yml`

### 两台机器版本不一致时同步被拒

- **现象**：同步包被拒绝。
- **原因**：`syncEngine.ts` 按字符串精确比较 `appVersion` 和 `schemaVersion`。
- **防护**：版本号单调递增，两台机器必须安装同一 commit 构建的同一版本。**回滚也必须发新版本号，不能装回旧版本。**
- **相关**：`syncEngine.ts`

### 删除功能后，残留的表让程序启动失败

- **现象**：老库里表还在，但 `classifySyncTable` 认不出，启动严格校验直接拦停程序。
- **原因**：删除模块时把表从 `worksheets-retained.json` 移除，但没有在同步登记表里处理。
- **防护**：删功能、留表的做法：表在 `syncTableRegistry.ts` 的 `STATIC_TABLE_RULES` 静态登记为 `deprecated`。经费年报（`funding_report*`）和预算六张表都按此处理。
- **相关**：`app/src/shared/syncTableRegistry.ts`

### `worksheets-retained.json` 缺失导致初始化失败

- **现象**：抛出 `未找到 worksheets-retained.json`，应用初始化和打包资源收集都受影响。
- **原因**：该文件是运行时元数据，不只是文档。
- **防护**：不得把 `docs/data/worksheets-retained.json` 当普通文档删除或移动；修改它属于数据库结构变更，需人工确认。
- **相关**：`readWorksheetMetadata()`、`docs/architecture.md` 数据库一节

---

## 导入识别类

### 宽泛的文件名别名劫持了一体化工资明细

- **现象**：文件名含 `其他人员` 等宽泛关键词的工作簿，被错误路由到别名对应的表。
- **原因**：文件名别名命中即直接决定目标表。
- **防护**：文件名别名只是候选，命中后必须用内容确认（标题行含 `titleKeyword`），确认失败回落到内容推断。整体原则：按内容识别，不按文件名。
- **相关**：`worksheetInference.ts` 的 `fileNameAliases`

### 导入报告"成功 0 行"

- **现象**：导入显示成功，实际一行没写。
- **防护**：`成功0行` 不是合法的业务结果，必须给出明确的跳过或失败原因（除非流程明确定义空导入有效）。
- **相关**：`AGENTS.md` Salary Import Rules 第 4 条

---

### 退休、其他工资扣回按本月实发列支（P2，2026-10-15 修复）

- **现象**：退休工资或其他工资存在“代扣工资”时，报销凭证仍按应发金额列支，实际付款却应按实发金额，复核因金额不一致而阻止生成。
- **原因**：报表只处理了在职工资的五险一金、个税代扣，没有定义退休、其他工资扣回的业务含义。
- **确认口径**：这类扣回是工资发放以后发现错误，在以后月份更正；本月报账和记账直接按扣回后的“实发合计”列支，不另记代扣往来科目。
- **防护**：工资汇总、自动生成表、报销凭证用途和记账凭证统一使用退休、其他工资“实发合计”；在职工资原有五险一金、个税代扣保持不变，并保留凭证借贷平衡回归。
- **相关**：`R-GZ-20261014-10`、`app/src/main/services/monthly-payroll/monthlyPayroll.ts`、`app/scripts/monthly-payroll-voucher-sheet.test.ts`

## 设计教训类

### 只管一半行为的开关比没有开关更糟

- **现象**：`localMasterCutoverPeriod` 设置项看起来有意义，但它只控制两件事，界面还引导用户去找已经不存在的按钮。
- **原因**：用"期间开关"去管理一组固定的写入路径，工具选错了；开关只生效一半，造成误导。
- **防护**：开关已删除，两项行为改为无条件。不要为月结 / 导入覆盖保护重新加开关或门禁。
- **相关**：`docs/已实施-工资本地主本改造.md`

### 写好并测试过、但从未接入的代码

- **现象**：`hrSalaryWriteback.ts`、`hrSalaryDerivation.ts`、月结验收门禁（`evaluateSealReconcileGate` 等）都有实现和测试，但从未接到任何 IPC、工作流或按钮。
- **原因**：测试通过 ≠ 功能可用。只验证了函数本身，没验证入口链路。
- **防护**：验证修复时，要确认改动的代码确实在真实调用路径上（从 IPC / 按钮一路追到实现）。已于 2026-09-19 作为死代码删除。

### 文档引用了已经不存在的文件

- **现象**：文档写着运行 `app/scripts/local-master-cycle-harness.ts`，该文件早已不存在。
- **防护**：删除或重命名文件时，同步搜索 `docs/`、`AGENTS.md`、`README.md` 中的引用。实际命令是 `npm.cmd run test:local-master-cycle`。

---

## 已删除模块的背景

### 预算模块（2026-09-19 删除）

预算三张表一年报一次、口径每年变，但改一行就要升版本、打包、两台机器都装、版本严格一致才能同步，维护成本与使用频率完全不成比例。实际工作已由 `D:\预算` 下的 VBS 脚本完成（已迭代到 v17），差异清单覆盖了原「更新预算」的全部类别，口径的真实归属已在脚本那边。删除范围和保留的表见 `AGENTS.md`。

### 经费年报模块（2026-08-08 删除）

只保留两张 `funding_report*` 表，登记为 `deprecated`。它曾是 `数据输出` 扁平目录规则的唯一例外，删除后该规则不再有例外。

### 内网执行端与摆渡交换包（2026-08-08 删除）

`APP_FLAVOR`、`shared/appFlavor.ts`、`RunnerCockpit.vue`、两个 `electron-builder.runner*.yml`、整个 `services/exchange/` 子系统全部删除。两台机器装同一客户端，通过「同步数据」交换。

### 多工资文件推送状态被最后一个文件覆盖（P2，2026-10-15 修复）

- **现象**：一次工资推送包含多个文件时，前一文件失败、后一文件成功，整条工资推送曾被最终标成成功；以后点击“全部推送”会误以为工资已完成并跳过。
- **原因**：每个文件分别改写同一报账记录的工资推送状态，最后完成的文件覆盖此前结果。
- **防护**：同一报账记录、同一推送目标按整组汇总；任一文件失败即保持失败，只有全部文件成功才标记成功。重新推送时仍重新建立本轮汇总，不影响正常恢复。
- **相关**：`R-GZ-20261014-31`、`renderer/src/integration/pushStatusAggregation.ts`、`renderer/src/components/IntegratedPortalPage.vue`、`tests/unit/pushStatusAggregation.test.ts`

### 删除报账记录导致补发防重复凭据丢失（P2，2026-10-15 修复）

- **现象**：未月结报账记录已经推送补发后，如果删除该记录并重新生成，同一笔补发曾可能再次自动上传；一体化补发是累加导入，会形成重复补发风险。
- **原因**：逐文件推送结果只保存在可删除的 `monthly_payroll_runs` 行内，删除记录时唯一防重依据一并消失。
- **防护**：新增同步表 `monthly_payroll_backpay_push_ledger`，永久保存成功或结果不明的补发行级业务键；普通报账记录删除不影响账本。明确失败不写账本，允许正常重试。
- **相关**：`R-GZ-20261014-11`、`monthlyPayrollRuns.ts`、`syncTableRegistry.ts`、`salaryPushPreparation.test.ts`

### 工资工作表旧 Excel 导入入口成为死代码（P3，2026-10-15 清理）

- **现象**：工资工作表早已没有打开旧导入对话框的按钮，但组件、IPC、预加载方法和回滚服务仍保留，容易被误认为可用流程。
- **处理**：按用户决定删除整条无入口旧链路。导入监控、工资初始化及内容识别使用的核心预览和提交函数保留；报账模块的导入对话框属于另一套流程，不受影响。
- **相关**：`R-GZ-20261013-10`

### 数据库打不开时没有恢复入口（2026-10-15 修复）

- 数据库启动失败或已有恢复维护标记时，在业务任务启动之前提供当前格式全量备份恢复。
- 先验证包与候选数据库完整性，再核对备份单位和本机授权；当前数据库及 WAL 原件保留后才覆盖。写盘失败还原原件并保持维护状态。
- 普通恢复也先重启到专用阶段，避免业务任务与恢复同时写入；旧 ZIP 保留正常恢复，不作为损坏库应急输入。
- 相关：R-GZ-20261013-35、R-GZ-20261013-37、backup.ts、emergencyRestoreDatabase.ts、main.ts。

## 附件重传保存失败破坏旧链接（2026-10-15 修复）
R-GZ-20261014-44：重传必须以数据库当前记录为准；异步选择后检查记录未变化，事务失败还原被移动旧附件并清理新副本。禁止先移动旧附件后无补偿地保存关联。8 项临时文件与 SQLite 回归覆盖失败和正常分支。


## 重新生成报账结果失败先删除旧输出（2026-10-15 修复）
R-GZ-20261014-04：旧记录失效与新记录插入必须同步事务提交，提交前不得删除旧输出。提交后清理必须保留新记录引用的文件，清理失败不能报告为生成失败。真实 SQLite 与临时文件回归覆盖。


## 重复人员编号误匹配调资对象（2026-10-15 修复）
R-GZ-20261014-16：人事编号对应多人时，不能保留首人自动匹配，也不能自动退回姓名匹配；必须进入已有人工指定流程。预览与执行都检查，唯一编号优先级不变。


## 社保回写旧批次选择失效（2026-10-15 修复）
R-GZ-20261014-20：所选批次在当前计划中必须恰好对应一行，不存在或重复时阻止执行并要求重新预览，不能让所有行进入清零分支。


## 社保多批次确认不能截断（2026-10-15 修复）
R-GZ-20261014-21：待人工选择的项目必须完整返回，执行端不得用缺少选择代表用户同意默认值；应在工资文件写回前验证全部选择。500/501边界回归保护。


## 退休及其他工资多批次汇总遗漏（2026-10-15 修复）
R-GZ-20261014-07：重算必须与报表读取一样按证件号码加批次保留最新行；金额合计所有批次，人数单独按人去重。两表含代扣、同批旧行及跨批合计回归保护。


## 历史工资读取权限遗漏（2026-10-15 修复）
R-GZ-20261014-25：历史工资期间、明细和原始字段读取均必须 payroll.view，不能归入公共 core.read。跨工资/报账角色矩阵覆盖实际安全检查。


## 预览过期后旧勾选覆盖新金额（2026-10-15 修复）
R-GZ-20261014-15：调资/房补/乡镇补贴选择键绑定预览金额、期间、模式与行身份；执行端重新生成并匹配。共用留痕写入以整行旧值条件更新，失败整体回滚，不能只按本机id无条件写入。


## 一致性审计旧快照覆盖后来修改（2026-10-15 修复）
R-GZ-20261015-05：双向回写前在同一同步事务内核对整批来源/目标身份、旧值及更新时间，再执行写入；任一变化整批取消并重新审计。正常同一人多字段不能被本批更新时间误判冲突。


## 发票备注金额污染价税合计（2026-10-15 修复）
R-GZ-20261014-41：通用解析小写金额只接受紧跟标签的值，禁止从附近窗口挑最大值；大小写冲突不给自动总额，交现有人工金额核对。数电票特化与OFD结构化规则保持。


## 撤销不能依赖另一台机器的整数行号（2026-10-15 修复）
R-GZ-20261013-09：共用留痕撤销按快照sync_uid唯一定位并核对写后金额，旧日志无稳定身份拒绝自动撤销。不得退回record_id猜测人员。


### 2026-10-16 自动导入必须复核授权（R-GZ-20261014-26）
后台监控不经过交互IPC，不能因此跳过商业授权。工作表提交排队后和创建批次前复核；失效保留源文件并暂停，授权恢复后重试。授权失效不得当作文件格式错误移入失败目录。回归：integratedSalaryImportPersistence.test.ts、importWatcherLicense.test.ts。现有授权缓存信任及离线文件优先级另行处理。

### 2026-10-16 月结与表格导入须串行（R-GZ-20261013-06）
syncBusy只是自动同步的忙标记，不是互斥锁。archiveMonthlyPayrollRun、cancelMonthlyPayrollMonthClose、commitExcelImport在服务边界共用payrollImportQueue；失败必须释放后续任务，队列内不得再次排队并等待自身。范围不包括所有手工写入或初始化全流程，不得据此关闭初始化并发问题。回归：monthlyPayrollLifecyclePersistence.test.ts、integratedSalaryImportPersistence.test.ts。

### 2026-10-16 个税统一补扣工资（R-GZ-20261014-08）
用户批准取消可选个税字段。当前设置读取/保存固定补扣工资，旧配置自动按此口径处理；历史报账记录仍解析其原字段。不得同时扣两列。实际服务回归验证税100、应发1000、实发900且重算幂等；两种数据来源仍保留。

### 2026-10-16 下月明细等待月结（R-GZ-20261013-11）
非空工资表的自动导入必须核对三表当前月，不能仅核对目标表。晚于当前月的文件保留并重试，不当格式错误；月结推进后再入库。空表初始化保留自然月上界。不得把等待文件移进失败目录或每30秒重复刷日志。回归integratedImportCurrentPeriod、importWatcherLicense。

### 2026-10-16 初始化必须独占工资写入（R-GZ-20261013-12）
初始化不只是一次导入，空表检查、备份、导入和失败还原必须作为整体保护。businessOperationGate跟踪IPC、后台导入及自动同步，初始化有其他活动时拒绝，独占期间只允许本次内部调用。不能把初始化塞进非重入payrollImportQueue并等待内部导入。最后清空前再次检查空表，异常行不能被清除。实际服务与实际SQLite导入的交叉测试守护这一约束。

### 2026-10-16 首次同步失败必须暂停业务（R-GZ-20261013-27）
接收端baseline_role=receiver且baseline_status未complete时，IPC和后台导入必须拒绝业务读写；同步、备份恢复和必要管理走明确允许清单。reset不能清除这个保护，也不能把半套数据导出作基准。首次/增量同步独占期间必须等待手机接收子进程退出；HTTP入口自身也核对状态。回归initialSyncBusinessGuard、mobileInitialSyncGuard、mobileSyncPause及unified-sync-capture-harness。

### 2026-10-16 回收站恢复延续同步版本（R-GZ-20261013-21）
删除后插回相同sync_uid必须以删除版本继续递增，不能重置base0/new1；否则未修改的对端也产生冲突。新删除快照绑定本地local.recycle-origin，不随同步传递该键；异机与缺标记旧批次拒绝自动恢复，保留快照。两库harness同时验证恢复无冲突及后续并发修改仍冲突。整库跨机恢复不属于该来源标记保护范围。

### 2026-10-16 同步重建必须先备份（R-GZ-20261013-20）
错误记录不允许静默跳过。重建入口先独占并停止手机写入，完整备份成功才清同步关系；备份失败保留日志和配对。两端各自备份，保留旧失败包作诊断但不可再混入新同步目录，使用完整一端重建基线。半套基线仍受业务锁保护。回归unified-sync-capture-harness。

### 2026-10-16 未完成月结须有原子恢复凭据（R-GZ-20261013-03）
历史保存事务同时写local.month-close-receipt本机凭据；三表仍在本月、无成功归档且历史指纹一致才允许撤销。不得按月份直接删历史。撤销保留当前工资及归档原件、留历史快照、报表过期待重出。旧无凭据批次拒绝自动删除并交维护核对。回归monthlyPayrollLifecyclePersistence。

### 2026-10-16 授权不能相信明文缓存（R-GZ-20261014-23/24）
在线缓存须系统保护并匹配设备、产品、授权码和时间；离线每次验证原签名，不相信source=offline布尔缓存。服务器明确停用优先，可信在线续期优于无效离线旧件。系统保护不是服务器签名，服务端凭据及可配置公钥/地址的信任根仍待收口，-23不能全关。回归licenseCacheTrust及emergencyRestoreLicense。

### 2026-10-16 历史工资不能逐行混合冲突（R-GZ-20261013-16/17）
历史期间及明细必须作为整月处理。当前整包预检拒绝同月不同身份、父子版本冲突、本地封存降为一体化及旧未处理历史冲突，防止父行跳过后新明细继续插入。逐行冲突按钮不得处理历史表。整月选择与跨包快照协议尚未实现，保持部分修复；两端各有有效改动时不能冒用整库重建覆盖。回归syncHistoryMonthGuard。

### 2026-10-16 历史工资整月选择完成（R-GZ-20261013-16/17）
用户确认：相同业务内容自动统一身份；本地封存优先于回补；其他实质差异人工选择整月，不按时间抢占，不逐人合并。historyMonthSync保存完整月份、因果版本和未采用原件；首次基线携带月份状态，增量冻结整月载荷并作废原逐行历史日志。协议3阻止旧客户端混用。过期包不能推翻已确认选择或删除；核对后内容变化要求刷新重选，双端相反决定再次冲突。所有金额、明细和所属月份同事务提交；失败不留下半份。不要让已确认且清理payload的旧日志再次制造新整月包。
回归：historyMonthSyncPersistence、syncHistoryMonthGuard及unified-sync-capture-harness实际加密包双库流程。原有损坏生产数据不自动去重；真实历史纠正仍需备份和专项核对。

### 2026-10-16 授权信任根剩余风险由用户接受（R-GZ-20261014-23）
用户明确“目前的状况已经可以接受了”，停止扩大授权改造，按接受现状关闭。本机缓存保护及续期修复保留；可配置服务器、公钥来源和服务端签名在线凭据未收口的限制仍在，不得宣称该强化已完成。

## R-GZ-20261017-INSURANCE 最终补扣的重复输出与结果丢失保护

新增最小核定流程只保存最终业务结果，复用 monthly_payroll_runs.report_snapshot，不能把预览、上传成功和实际执行混为一谈。重生成保存必须保留 insuranceFinalResults；普通删除未取消或已执行补扣记录必须阻断。补发输出仅叠入当前执行期待安排结果，记录本次输出金额以免重出时再次相加；已有非零支出一冲突需核查，纯社保补扣的第24列不得被非空判断漏掉。历史已扣变化时须阻断再次抵扣，不能把已完成追加扣款在历史和最终结果两处扣除。

已补虚构SQLite事务、真实XLS输出、规则和挂载UI测试，详见 docs/archive/insurance-assessment-minimal-delivery.md。仍不承诺离线双机同时安排的全局防重；恢复标记触发人工核查。未新增表或同步架构。此前年度源文件替换后恢复的竞争属于正常UI不可触发的P3边界，已以捕获字节及事务提交前检查加固，不声称文件系统与SQLite具备共同原子事务。

## 2026-10-17 B38 / B39 业务线修复复盘

本节对应 abbc4fc 审查后用户授权直接修复的 18 个场景，保留前文历史处理记录。审查 B38 的 R-GZ-20261017-01 与前文打印问题曾使用相同编号，本节明确称为“B38-01 核定目标批次”，不改写打印问题的历史。逐项提交和验收边界见 [修复验证记录](archive/repair-validation-abbc4fc.md)。

### B38-01 核定目标批次：多条候选不能把空编码当成已选择

- **现象**：人员有多条当前工资批次，界面未选择目标，仍可能命中编码为空的记录。
- **原因**：空输入直接参与精确匹配；旧测试覆盖多批次选择，却没有空编码候选。
- **防护**：多候选必须提供去空格后非空且唯一的批次编码；单候选仍自动选择。新增空串、纯空格失败回归及单行对照。
- **相关**：insuranceAssessment.ts；insuranceAssessmentWorkflow.test.ts。

### R-GZ-20261017-02 五险最终结果同步后，独立月报仍有效

- **现象**：另一台机器新增、取消或移除最终补扣结果，本机独立生成的旧月报未失效。
- **原因**：失效检查只依赖工资三表指纹；最终结果保存在月报快照中，不改变该指纹。旧测试未覆盖独立报告及同包到达顺序。
- **防护**：同步写前、写后记录受影响单位和执行期；整包落库后复用既有最终结果读取和补扣输出算法，比较相关未归档月报。匹配最新结果的同包新报告保持有效，其他单位、期间及归档记录不受影响。
- **相关**：syncSalaryInvalidation.ts；syncSalaryInvalidation.test.ts，实际 SQLite 同步及冲突采用路径。

### R-GZ-20261017-03 公开学校接口返回管理凭据

- **现象**：无需登录的学校信息响应中包含学校授权相关字段。
- **原因**：公开响应从完整学校记录展开，仅删除少数字段；新增私有列也可能随之泄露。旧测试没有逐项检查匿名响应字段集合。
- **防护**：公开 DTO 仅返回 id、school_name；管理端也使用独立白名单保留所需非敏感字段。真实匿名 HTTP 回归加入虚构授权值和未来私有字段，断言均不外泄。
- **相关**：travel-web/server.js、test-registration.cjs。代码交付不会自动部署服务或轮换曾经回显的凭据。

### R-GZ-20261017-04 月报生成异步期间读到旧工资、保存为新有效报告

- **现象**：生成已取快照，等待打印计页时工资发生修改，随后旧结果仍作为新有效记录入库。
- **原因**：已有失效规则只处理当时已存在的报告，生成入口没有把读取、异步计算和持久化覆盖在同一次业务独占内。
- **防护**：公开生成入口使用既有可重入独占机制，直到 persistMonthlyPayrollRun 完成才释放。回归在实际生成的异步点暂停，检查双向并发拒绝、失败释放及正常重新生成、月结。
- **相关**：monthlyPayroll.ts；monthlyPayrollGenerationConcurrency.test.ts、monthlyPayrollLifecyclePersistence.test.ts。

### R-GZ-20261017-05 人事同步确认未绑定用户看到的值

- **现象**：预览后来源或目标发生变化，旧确认仍能写入后来重新计算的值。
- **原因**：三个入口只提交人员和字段键，没有把旧值、新值及来源、目标身份作为确认依据。
- **防护**：渲染层携带完整预览快照；主进程独占并在事务内重建差异，全部所选项一致后才开始写入。任一过期、缺失或重复项整批拒绝；空主表初始化也绑定本次预览。
- **相关**：masterSyncConfirmation.ts、hrMasterSync.ts、teacherDetailHrSync.ts、townshipHrSync.ts、syncDiffHelpers.ts、App.vue；hrMasterSyncConfirmation.test.ts。

### R-GZ-20261017-06 自动工资导入中无效期间被有效行掩盖

- **现象**：一份文件同时存在有效期间行和空月、坏月份行时，文件整体期间检查可能放行。
- **原因**：收集不同期间时静默跳过无法解析的行，只检查剩余集合。
- **防护**：逐行拒绝无效期间并提示业务行序号，再执行原有当前期、月结和首次初始化规则。入口核对确认关卡位于拆分、建批次和写入之前。
- **相关**：integratedAutoImportGuard.ts；integratedImportCurrentPeriod.test.ts。新增回归执行实际关卡，不声称已运行真实 Excel 到 commitExcelImport 的完整链路。

### R-GZ-20261017-07 临聘核对读取过时个税列或混合补扣金额

- **现象**：在职个税显示为零或使用不属于该期的口径，工资表模式的混合补扣也无法直接当作纯个税。
- **原因**：固定汇总旧税列，未同时考虑数据源、期间、保存时税列及独立税款分项。既有临聘 fixture 沿用旧列，未暴露来源变化。
- **防护**：当前一体化读取当前有效税列；工资表模式验证唯一来源副本、SHA-256、既有税款所属期和身份别名。历史使用本单位本期有效报告且优先归档依据，读取该期税列或纯税通道。退税保留负值，明确零保持零；缺依据返回待核实及原因，保险结果和阻断项保持原口径。
- **相关**：activeSideTotals.ts、temporaryPayrollReconcileService.ts、insuranceDeclaration.ts、MonthlyPayrollPage.vue；activeSideTotalsTax.test.ts、temporaryPayrollStore.test.ts。

### R-GZ-20261017-08 统计人数和分类钻取明细不一致

- **现象**：一个分类显示一人，点击后可能出现未被实际计入该分类的另一人。
- **原因**：汇总按分类优先级和身份去重，钻取重新使用较宽的字段条件，两个集合不一致。
- **防护**：分类及“其他”的钻取条件使用汇总实际入组记录的 ID；原分类优先级、去重和列口径保留。真实 SQLite 回归比较统计格与钻取人数，并覆盖重叠分类及空集合。
- **相关**：statReports.ts；statTechDrillCohort.test.ts。

### R-GZ-20261017-09 手填住宿晚数在保存和打印链路中丢失

- **现象**：三天行程填写零晚或一晚，服务端仍按默认两晚保存；管理端重算或打印也可能覆盖手填值。
- **原因**：把天数推导当成所有记录的值，未区分明确零、手填值与旧记录缺值。
- **防护**：创建、修改、读取、中转和打印均保留明确晚数；仅缺值使用既有默认。管理页恢复已有值时标记为已手填，保留既有零晚打印为空白的展示约定。
- **相关**：travel-web/server.js、public/app.js、public/admin-travel-auto.js、TravelReimbursementDocuments.vue；实际 HTTP 回归及 travelHotelNights.test.ts。已经被旧版覆盖的历史晚数不会自动重建。

### R-GZ-20261017-10 最终生成的资产核对脚本误解析正常日期

- **现象**：有效资产记录的普通日期被解析为无效，资产金额被错误排除。
- **原因**：String.raw 模板中的正则再次转义，产物匹配字面反斜线。旧字符串检查没有运行真实生成函数中的日期路径。
- **防护**：修正实际脚本实现中的两处转义；新增用例执行生成产物，覆盖标准日期、范围及无效日期边界。
- **相关**：reimbursement/modules/integration/scripts/voucherCheckScript.ts；voucherCheckFixedAsset.test.ts、check:scripts。

### R-GZ-20261017-11 整月内容相同但明细身份不同，反复产生回传

- **现象**：两端历史月份业务金额一致，父 UID 相同、明细 UID 不同，确认并清理载荷后仍能再次产生同步回声。
- **原因**：相同业务哈希分支只用父 UID 决定身份，未将子记录身份纳入稳定选择。
- **防护**：使用父 UID 与排序后的完整子 UID 共同决定一致身份；保留因果版本、封存和实质冲突规则。真实 SQLite 覆盖接收、再次导出、ACK 清理和无新回传。
- **相关**：historyMonthSync.ts；historyMonthSyncPersistence.test.ts、syncHistoryMonthGuard.test.ts。

### R-GZ-20261013-09 批次撤销判重仍使用跨机不稳定的整数 ID

- **现象**：人员定位已改成 UID，但“最近可撤销批次”仍可能选到外机已经撤销的批次，阻塞正常撤销。
- **原因**：之前只加固人员身份，没有同时修正源批次与撤销批次的关系。
- **防护**：新操作记录稳定撤销协议标记，撤销以 sourceBatchSyncUid 排除已撤批次；旧记录存在无法排除的身份歧义时明确拒绝。旧记录无歧义和正常新批次仍可撤销。
- **相关**：loggedFieldUpdates.ts；loggedFieldUpdatesGuard、newHousingSubsidy、salaryBriefAdjustment、townshipAllowanceCheck 回归。

### R-GZ-20261013-15 历史局部替换忽略门户与文件的技术类型差异

- **现象**：门户先导入某类历史，文件更正同类后同人仍留下两行；按同一文件类型粗删又可能损失另一细类。
- **原因**：前次修复从整月删除改为 salary_type_id 删除，未处理门户数字类型与 file-工作表名之间的业务类别一致性，既有测试只使用同种类型。
- **防护**：按明确业务细类替换跨来源旧行，保留其他细类及所用旧列；无法识别的旧行保留原显式按 type 替换语义。退休工资、在职工资、其他工资等泛称与同大类细分类无法确定范围时，在任何删除或插入前拒绝并要求补齐类别，不推断或整类清空。
- **相关**：historySalary.ts；monthlyPayrollLifecyclePersistence.test.ts 的双向真实记录形态、其他类别保留及事务完整回滚回归。

### R-GZ-20261013-22 跨机恢复在职行失败后仍删除退休行

- **现象**：源快照整数 ID 在接收端被另一人占用，恢复被跳过，但退休行删除仍提交，人员从两张当前工资表消失。
- **原因**：前次修复保护了退休行 UID 定位，没有把在职恢复失败和退休删除合成不可分割的业务结果。
- **防护**：可靠 UID 匹配下，整数 ID 冲突使用本机新 ID；按实际恢复 ID 记录审计。实质冲突、缺失或坏快照使整个事务回滚，退休行保留。
- **相关**：activeRetirementTransfer.ts；activeRetirementCrossMachineRevert.test.ts、retirementImportConflict.test.ts。

### R-GZ-20261013-43 独立退休撤销绕过当前工资期间限制

- **现象**：上月转退休在月结后撤销，将上月在职快照插回本月三表，造成混月。
- **原因**：普通回收站已有期间守卫，独立退休撤销入口没有复用。
- **防护**：预览和执行事务内均使用既有完整快照期间检查；同月合法撤销与三表全空的既有兼容行为保留，不通过改写快照月份绕过规则。
- **相关**：activeRetirementTransfer.ts、operationLog.ts；退休撤销及回收站期间回归。

### R-GZ-20261014-26 已配对的自动同步未复核当前商业授权

- **现象**：商业授权后来失效，已有配对的定时同步仍进入业务写入服务。
- **原因**：前次加固覆盖手工入口和后台导入，未覆盖自动同步调度 tick。
- **防护**：实际启动同步前重读既有有效授权；无效或读取异常时暂停，不推进尝试时间，恢复后下一轮可重试。此处不扩展用户已经接受的授权信任根方案。
- **相关**：sync/autoSync.ts；autoSyncLicense.test.ts 使用真实调度器、假时钟及写入服务边界替身。

### R-GZ-20261014-44 分期发票拒删，但附件已先移入回收站

- **现象**：部分报账发票的数据库删除被正确拒绝，附件却已从原路径移走，预览失效且页面未明确提示。
- **原因**：页面先调用文件删除，再调用业务 CRUD；前次附件补偿加固只覆盖重传，没有覆盖删除入口。
- **防护**：页面只发起业务删除，由主进程在事务中先检查分期限制，再协调删除记录及移动附件；事务提交失败恢复附件，恢复再次失败保留两层错误与回收路径。单条和批量失败均明确反馈。
- **相关**：InvoiceList.vue、repositories/index.ts、invoiceTrash.ts、invoiceFileUtils.ts、ipc/invoice.ts；发票分期与文件补偿回归。文件系统和 SQLite 不宣称具备跨进程断电原子性。

### R-GZ-20261015-13 当前工资清空后，历史和临聘业务未锁定单位

- **现象**：已有正式历史或临聘记录，但当前工资与其他锁定表为空，仍允许修改基础单位身份，使旧业务从当前单位列表消失。
- **原因**：单位锁清单补了正式报账表，却漏了独立历史、临聘的期间和明细。
- **防护**：四张正式业务表纳入原单位锁；预算、账户、临时人员开关等原来允许编辑的配置保持有效。真实 SQLite 覆盖先形成业务再清空当前表的可达路径。
- **相关**：unitSettings.ts；unitSettingsBusinessLockPersistence.test.ts、unitSettingsTemporaryStaff.test.ts。


## R-GZ-20261017-WF 当前工资期间、临时月结与保险核定边界

状态：已修改，待验证（独立草稿 PR；没有运行测试或接触生产库）。
- 根因：临时台账以电脑月份和独立期间工作，普通月结未包含它；保险核定要求手选险种/批量身份，并在确认时新建 scheduled 补扣结果。
- 防护：临时当前页由正式工资期间解析，保存、导入和核对写入检查当前期/历史封存；历史采用独立临时类别与完整内容指纹，推进/反月结保留旧版本并拒绝覆盖或删除已改下月。
- 保险按来源内容及实际名册判断，医疗包含不明即阻断；新补扣只计算导出，历史只读，不产生新安排。旧结果和重复执行保护保持。
- 复盘：不能将隐藏执行按钮当作阻止自动输出，既有 scheduled 实际在报表生成叠加负支出一。新增回归明确隔离新核定与旧业务事实。
- 详见 `archive/current-payroll-insurance-review.md`；所有新增/调整回归均未执行，不能宣称问题已验证解决。


## R-GZ-20261018-TEMP 单位长期临时人员配置统一生效

- 用户确认：`hasTemporaryStaff` 是单位长期配置，不是逐月启停；已有数据保留，三张工资表业务规则不变。
- 原因：台账保存及核对已有局部检查，但临时工资输出、统一月结收集和保险核定读取仍存在绕过开关的路径。正式付款生成仍按混合申报全额，不能用隐藏菜单代替金额边界。
- 处理：菜单与前置空行同时受控；停用时导入预览与全部临时工资输出拒绝调用，保险核定不读临时名册；新月结不收集临时工资，不建立临时快照标记，也不推进临时数据。已有历史只读和旧月结恢复/反月结按原有凭据处理，避免破坏已形成事实。
- 正式预处理/生成在任何重算之前校验范围：社保按明确期间、险种、参保人数和正式个人代扣核验；企业养老、未知行、调整项、人数冲突或金额无法对齐时停止。个税有无法匹配正式名册的非零金额时停止，不用停用的临时台账去猜扣减。不新增财政科目映射或临时付款工作流。
- 回归：真实 SQLite 验证停用后月结及反月结保持临时数据原样、三表正常推进与还原；全部输出停用拒绝；真实申报解析验证混合金额拦截；保留旧三表追加导入与月结断言。
- 验证限制：全量测试存在变更前的 10 项失败（开发隔离原生模块 ABI、启动文本匹配、临时 IPC 参数、输出清理），未借本任务修改其断言。无生产库写入、未安装运行验收。


## R-GZ-20261018-SYNC-RETENTION 同步文件七天清理与首次包保留

用户明确要求普通同步包超过七天不论拒收/未接收/冲突等原因均删除，随后确认首次同步包永久保留。规则覆盖同步根目录及固定的“已拒收”“待清理”，以文件最后修改时间计算严格超过 7×24 小时，移动隔离不重新计时；不按文件名日期判断。首次包按现有格式内容识别，成功导入也不再删除。损坏到无法识别为首次格式的包按普通包到期处理。

清理在手动/自动同步的同一业务互斥入口、扫描接收前执行；程序未运行、自动同步关闭、介质不可用或尚未配对时不另起系统计划任务。只处理已知同步包命名及隔离碰撞后缀，不删除其他 ZIP、临时文件、数据库或备份；固定子目录不跟随链接，不递归其他目录；删除前复核目录及文件未被替换。删除失败进入本轮警告，仅实际删除计数。

风险：用户选择的是时间淘汰，而非对端确认淘汰，未同步成功的包也可能消失；已删除包不可恢复。旧未确认变更通常仍在发送端同步日志，但不承诺一定可重发；必要时需要重建首次同步。首次包长期保留仍只是当时的快照，不取代持续全量备份。

回归覆盖七天边界、拒收重名、首次包、目录链接、删除失败，以及真实双端 Electron 的首次导入留包、过期失败包删除、基线/增量/冲突/重试。


## R-GZ-20261018-TEMP-UI 临时工资暂不提供资金归属填写

用户要求等完整业务口径确定后，再决定是否移至系统设置或固定软件规则。因此暂时移除临时工资页面的“本月资金归属与付款渠道”填写区及其本月备注，不新增其他入口。保留最近核对信息、人员行备注、已有资金字段、历史与输出快照；编辑工资再次保存时必须原样携带已有资金信息，不能因界面撤下而清空。回归保留完整工资档案保存断言，改用已保存资金作为输入验证数据保全。不涉及数据库结构、同步、工资计算、输出科目或版本号变更。

本次计划与实际均为3文件：TemporaryPayrollPage.vue、temporaryPayrollPage.test.ts、本维护说明。验证状态：部分验证。页面回归23通过；npm.cmd run typecheck通过；npm.cmd run test为1622通过、10项原有失败，失败名称与基线一致；git diff --check通过；变更前npm.cmd run build通过，变更后npm.cmd run dist -- --config.electronDist=node_modules/electron/dist --config.directories.output=release-temp-ui-verified退出0，包含类型检查、构建和实例1打包。真实界面/打印/生产安装未执行。

验证包（2.6.53，版本未改，未安装）：E:\工资报账\app\release-temp-ui-verified\老九工资报账系统安装包-2.6.53.exe；时间 2026-10-18 20:15:32；字节 118385397；Authenticode NotSigned；SHA256 E0C4EE2761A8C821C647C127F3735B7111A0BCDCF5B97232B64048416AEB75C3。没有覆盖原release交付包，未提交/推送。

四层回滚：代码仅撤销本次三个文件，基线main/09b11e7；数据没有删除、迁移或改写生产记录，无需数据回滚；配置没有变化；发布尚未安装，若今后正式发布后回滚，必须回退代码后用npm升更高版本，双机一致安装，不装回旧版本。无不可逆数据操作。剩余风险为原有10项测试失败及未执行真实界面验收；没有发现与本次直接相关的其他问题。

2026-10-18 用户授权升小版、打包实例1、提交main并推送：通过 npm.cmd version 2.6.54 --no-git-tag-version 同步版本和lockfile；npm.cmd run dist -- --config.electronDist=node_modules/electron/dist退出0，包含类型检查及构建。本次只有升版，未重复运行刚已完成的页面23项和全量1622通过/10项存量失败回归；业务代码与上轮验证一致。安装包：E:\工资报账\app\release\老九工资报账系统安装包-2.6.54.exe；时间 2026-10-18 20:33:21；字节 118385516；Authenticode NotSigned；SHA256 4D5EA9B30FCE0996FFEFA255CCE95A6EC835FA16D5163BCBBEB31F57ABF5F7ED。未安装、未接触生产数据；正式回滚须用更高版本，不能装回旧版本号。


## R-GZ-20261020 既有补扣工资中的保险补缴不能作为个税

- 现象：本地工资模式的13笔保险补缴被一并列入补发回传个税，导致个税复核差异1239.03元，生成被拦截。
- 根因：本地“补扣工资”同时承载个税和保险补缴；重算、取数、回传和凭证都曾把该列视作纯个税。
- 修复：以可同步的 `operation_batches` 分类依据（单位、期间、证件号、工资批次、险种金额、来源文件SHA-256及源行）解释原扣款；保留原补扣和实发。个税走纯税通道，补缴走支出一回传并按险种挂其他应付款，不重复加入本期保险付款。缺失、冲突或不平的分类继续拒绝；没有分类的金额仍接受既有个税复核，不能自动把差额当保险。
- 回归：`payrollDeductionClassification.test.ts`、`payrollWriteReview.test.ts`，覆盖明确零税保留保险、重复重算不变、回传遗漏/重复/误分类拒绝、工资凭证借贷平衡和本期保险付款不增。
- 数据修复仅实例1执行；分类记录通过既有统一同步传送，另一端须安装同一源码构建的2.6.55测试包后使用。本次不执行同步、推送或月结。


## R-GZ-20261020-TAX-SCOPE 已匹配校聘个税被误报缺少在职记录

- 原因：预处理提醒只看在职税额写入人数；报表复核把所有非在职人员都当成提醒，没有区分校聘已扣税。独立保险核对摘要又直接把在职混合补扣列当个税、把本期保险台账的零税额当成上月校聘工资个税。
- 修正：用证件号码分别匹配在职、申报所属期的校聘工资，校聘非零税额须与工资已扣金额一致。不重复写入在职；正常匹配不提醒，未匹配零税人员仍具名提示，非零未知人员/重复身份/校聘金额不符继续拦截。核对摘要读取当前已登记、SHA256一致的税源及对应期间的校聘工资；在职税额排除有明确分类依据的保险补缴。缺税源时显示待核实，不能借用保险月零税额。
- 实例1数据处理：全量备份后，仅从当前导入个税文件删除用户指定8条零税行（239→231人，总税196.95元不变）；按税表补齐丁魁证件号码，202609校聘工资保存第2版并保留第1版，金额和原来源标签保留。正常保存接口把旧空字段来源归一化为manual，维护时已在操作记录中留痕恢复原来源标签；未修改该接口，另案再处理。
- 回归：temporaryStaffOutputScope、backpayTaxReconciliation、activeSideTotalsTax及独立核对服务测试，正常校聘无误报、已扣不符不放行、未匹配零税仍提醒、混合保险排除、无税源明确待核实。

- 实测补充：独立核对页仍有“源文件含多个月份即阻断”的旧检查。已按确认的只核对本期口径修正：明确属于其他月份的行先排除，缺期间、逆序或横跨本期无法分离的行保留并阻断；本期缺行、人数、金额检查保持。temporaryPayrollStore 新增红→绿回归覆盖已知其他月份不误拦、横跨本期仍拦。

## R-PRINT-20261020-01 工资报表金额溢出及扣发列漏印

- 现象：五险一金打印被“部分文字超出单元格宽度”拦截；在职工资金额右对齐，整列为零的扣发项目不显示。
- 原因：182mm七列模板的贷方金额列仅约16.3mm，9.5pt等宽数字无法容纳百万金额；本地打印按非零金额选列，未为扣发及个人五险一金保留完整列。
- 修正：仅打印层调整五险一金金额为8pt、缩小水平内边距；工资明细金额居中；在职工资始终保留补扣、个税、公积金、养老、年金、医疗、失业、支出一至三、代扣工资及汇总列，已有数值照原值，空白金额仅打印为0。不改变工资写入或计算，不移除防溢出检查。
- 来源：本地模式当前月读取三张工资表，封存月或当前表已推进时读取对应历史；工资表文件模式仍按原工作簿打印。
- 验证：payrollPrintLayout使用脱敏样表、真实Electron Chromium，覆盖A4/210×130、默认/宋体/微软雅黑、百万金额、长项目名称、241行工资与居中；integratedSalaryPrint覆盖扣发零列保留。实例1本期五险一金实际1166584.88元及241人工资只读快照均通过同一分页防溢出检查并生成PDF，未向打印机出纸。
- 全量检查：typecheck与dist通过；test最终1739通过、10项既有失败，新增断言通过。首次全量还遇到IPC扫描超时，隔离复测通过；初版新增样表遗漏标题合并已修正，未降低断言。生产数据、配置、版本未变，未安装、未提交或推送。
- 回滚：代码撤回本次3个打印文件或恢复本次源码快照；数据未写入无需恢复；配置未改无需恢复；若安装发布后需回滚，必须回退代码后升更高版本并双端一致安装，不能装回旧版本。

## R-SCHOOLHIRE-CLONE-20261020 个税核对确认生成出现无法克隆对象

- 现象：校聘工资报账完成个税预览后，点击“保留原值并生成”或“确认调整，保存新版本并生成”出现 `An object could not be cloned`，生成请求未能通过IPC。
- 根因：TemporaryPayrollPage把普通请求放进深层ref，嵌套layout被Vue转成Proxy。确认时顶层展开只复制了外层，嵌套Proxy仍被传给ipcRenderer.invoke。
- 修正：该请求为只读快照，使用shallowRef存放，保持layout为可结构化克隆的普通对象。页面显示用的个税复核状态、差异选择、未匹配确认和主进程检查不变，没有JSON转换或异常吞掉。
- 回归：temporaryPayrollPage使用真实SFC与Vue状态，在生成API替身处执行structuredClone；修复前稳定复现错误，修复后覆盖保留原值、选择差异及未匹配确认。temporaryPayrollTaxReview保留金额、版本、来源变化及阻断检查。
- 范围：1个业务文件及对应测试；无生产数据、配置、结构、IPC通道、月结、同步、版本变化。回滚为恢复本次页面源码快照；数据和配置无需恢复；发布后回退必须升更高版本并保持双端一致，不能安装旧版本。

## R-SCHOOLHIRE-TABS-20261020 校聘报表页签并入同一行

- 用户要求：校聘工资表、校聘报销凭证与自动生成、五险一金等位于同一行，去掉外层在职/校聘三按钮分组。
- 调整：仅MonthlyPayrollPage页面布局及选中路由。保留正式报表原有顺序，末尾增加两个校聘页签；选择校聘时仍读取当前选中历史的工资所属月、版本，打印与导出和记账凭证入口不变。切回正式页签不改所选校聘历史或报账月份；只有校聘输出时也能显示两个页签。
- 验证：monthlyReportPrintRequests新增真实组件函数回归，验证校聘所属月与版本、文档类型不混用，切回五险一金不修改校聘记录；打印提示隐藏回归仍通过。离线Electron使用实际页签模板和Vue/ElementPlus编译渲染，13个页签同一行且能选中校聘报销凭证。首次验证工具把SFC自闭合标签直接作为浏览器DOM解析导致嵌套，改为Vue模板编译后验证通过，未为此修改生产代码。
- 范围：1个业务文件及1个测试文件；数据、配置、IPC、同步、月结、版本未变。源码快照用于代码回滚，数据/配置无需恢复，安装发布后回退仍须以更高版本双端一致安装。
# R-PRINT-20261021 打印设置折叠与纸张方向

- 用户确认：工资报账页打印设置默认收起，点击标题展开后三列；月结、打印和导出留在折叠区外，加入横向/纵向。去掉打印页码输入，底层页码接口保留。
- 调查：原工具栏始终展开且两列排列，左侧空白随右侧高度扩大；打印参数未存方向，HTML分页固定210×297。当前变更前为main / ead0516，版本2.6.56，源码干净，仅Claude导出未跟踪。
- 实施：MonthlyPayrollPage.vue调整布局；reportPrintSettings.ts保存可选orientation并严格校验，旧配置无字段时维持旧版纵向；salaryPrintHtml.ts按方向设置页面尺寸；reportPrintPagination.ts用命名@page保留组合输出每页方向；salaryHtmlPrintService.ts把首张实际报表方向传给打印对话框。A4裁剪模式继续保留顶部130mm内容高度，模板设计宽度和缩放口径不变。针式报销凭证230×132固定纸型保持原样。
- 影响：正式工资和校聘工资共用此工具栏及HTML链路，预览、打印、PDF、附件计页使用相同参数；计页缓存已包含标准化配置，改变方向会生成不同缓存键。其他读取ReportPrintProfile的报账/校聘独立页面不新增入口；缺省字段不影响旧输出。不改同步表分类、库结构、IPC通道和授权、导入识别、工资写入、月结、历史、备份范围或两端同步规则。
- 计划与实际业务文件一致，共5个。测试覆盖保存隔离、非法方向、真实Chromium混合方向PDF尺寸与内容、默认折叠和三列交互、打印设备参数、缓存失效。类型检查和构建通过；Windows相关用例共63项通过；WSL全量基线1767通过/13失败，修改后1772通过/13失败（11项重合，2项新增Chromium测试因Linux缺Electron失败，但Windows实际验证通过）。日志、全量对比和布局截图位于outputs/print-collapse-20261021。实体打印机、真实月结及生产安装未执行，原因是本次仅修改打印设置且自动验证使用虚构样本和隔离环境。
- 回滚：代码撤回本次5个业务文件及相关测试/记录；数据未修改，无需恢复；配置可将方向切回纵向或恢复推荐值，旧参数仍兼容；未升版或发布，若之后发布再回退，应撤回代码后升更高版本，两端安装一致，禁止降级。

## R-PRINT-RIGHT-20261021 打印设置集中右侧并对齐

- 用户要求：整个打印设置集中右侧，注意对齐，去掉右侧“月结该月”。原工具栏纵向布局使设置横跨全宽，三列底部对齐使带字体样例的控件与打印机标签错位。
- 修改：MonthlyPayrollPage使用左右网格，左侧报表信息、右侧设置和打印导出按钮顶部对齐；展开后保持三列且顶部对齐，默认折叠及横纵向不变。仅移除右侧重复月结按钮，历史列表月结、校聘月结及后台流程不变；窄屏自动换行。
- 范围：计划1个业务文件、对应测试和本记录；实际增加更新schoolHireCommonPrint旧布局断言，因为它要求右侧按钮存在，与本次用户要求直接冲突。改为同时验证右侧按钮不存在、历史月结仍存在，其他校聘断言保留。无数据库、IPC、同步、导入、备份、数据、配置或版本变化。
- 基线：main/ec140d8，版本2.6.56；开始时仅Claude导出未跟踪，保留未动。已检查本文件此前打印布局记录。修改前后typecheck及build均通过；相关测试从2文件8项扩展至3文件12项，全部通过。真实Chromium验证右侧定位、三列顶端对齐、默认折叠、方向切换及外部操作按钮。
- 全量：按开发隔离规则在WSL临时副本执行npm test，修改前后均1785项、1772通过、13失败；原失败项保持（其中打印布局测试更名），无新增失败。日志和布局截图在outputs/print-right-20261021。Windows未执行全量，避免旧测试固定路径触及生产；实体打印、真实月结和安装未执行，本次仅界面变更，不需要数据修复。未打包、提交或推送。
- 回滚：代码恢复本次页面、两份测试及本记录；数据未写入无需恢复；配置未修改无需恢复；本次未发布，后续若发布后撤回须回退代码、升更高版本并两端一致安装，禁止降级。无不可逆操作。
- 后续发布：用户要求保版打包、提交推送；维持2.6.56，dist及dist:copy2均成功，两实例app.asar哈希一致，新布局标记与授权/基础数据资源校验通过。安装包SHA256、时间、大小与签名状态记录于app/release/2.6.56-发布校验.json；未安装或修改生产数据。

## R-PRINT-OPTIONS-20261021 打印字号与排版设置

- 用户确认增加全部讨论的排版设置，Excel导出暂时不变。原A4只提供可用纸张高度，并不自动放大少行报表；字体选择不等于字号调整。
- 变更前：main/4e48ca5，版本2.6.56，仅Claude导出未跟踪。基线typecheck/build通过，4组相关测试11项通过；隔离WSL全量1785项、1772通过/13失败。已查本文件打印缩放、金额溢出及横纵向记录。
- 实施范围与计划一致：MonthlyPayrollPage.vue、reportPrintSettings.ts、salaryPrintHtml.ts、reportPrintPagination.ts共4个业务文件，另有对应回归测试、脱敏样例和本记录。设置区默认折叠、右侧三列，支持正文字号6–24pt、最小行高3–30mm、四边页边距、手动/适合宽度、自然/单页舒展、每页最多明细行、重复表头、已有合计签字区紧随明细/末页底部、各报表页码及当前视图打印页码范围。针式套打保留固定纸型专用设置。
- 口径：显式字号和行高按最终纸面尺寸；适合宽度替代手动缩放，左右留空时各5mm并为横向偏移预留空间；单页舒展最多30mm行高，多页不强行拉满。只移动已有表尾合计、签字、备注行，不生成或重算合计；每页明细上限不拆分合并单元格。若合计签字区与明细有跨行合并，末页底部模式明确拒绝并提示选择紧随明细，防止插入间隔行破坏原合并结构；已用真实Chromium回归验证。字号过大、边距无剩余或不可拆分区域超页时继续明确阻断，不裁字或丢行。页码范围只影响当前视图打印，切换报表清空范围，全部打印和PDF输出仍完整。
- 调用与影响：工资表模式、本地工资及校聘工资的公共HTML预览、打印、PDF和附件计页共用设置；页数缓存纳入全部新增参数。其他使用公共配置类型的报账及旧校聘页面不新增入口，字段缺省时原行为不变。未改Excel导出函数、源工作簿、工资计算、数据库、IPC通道/授权、导入识别、月结、备份、路径和两端同步。
- 验证：typecheck/build通过；11文件42项相关测试通过，实际Chromium/PDF覆盖横纵向、A4/裁剪纸、字号/行高、四边边距、偏移适配、单页/多页、重复表头、页尾、页码及行序完整。另复测最终偏移修正和原金额溢出/混合方向共4项通过。隔离全量1788项、1774通过/14失败：13项与基线重合，新增Chromium测试因WSL无法启动Electron失败，同一用例Windows通过。日志和截图位于outputs/print-layout-options-20261021。隐藏窗口截图增加等待绘制，未更改业务断言；新几何测试采用与分页器相同0.75px容差容纳折叠边框。
- 未执行：Windows全量（旧测试可触及固定生产路径）、真实打印机出纸、生产安装及真实月结。无需生产数据修复。维护技能要求另做安装包校验，版本保持2.6.56，不自动提交推送。
- 四层回滚：代码恢复上述4个业务文件及相关测试/记录；数据未写入，无需恢复；配置通过恢复推荐值清除本报表新增选项，旧配置缺省兼容；发布后回退须回退代码再升更高版本并双端一致安装，禁止降级。无不可逆数据变更。剩余限制：物理打印机不可打印边缘由实际驱动决定，过密表格可能需要横向、较小字号或更多页。
- 安装包验证：最终npm run dist成功，实例2以npm exec -- electron-builder --win nsis --config installer/electron-builder.copy2.yml复用同一已验证构建生成。两包业务app.asar一致，新排版标记、授权公钥、基础数据资源校验通过；均未签名。版本2.6.56未变、未安装、未提交推送，源码哈希与两包大小/时间/SHA256在app/release/2.6.56-发布校验.json，标记为4e48ca5基础上的未提交工作区。

## R-INVOICE-PERF-20261021 手工发票保存、收款人查询反复等待硬件探测

- 现象：用户反馈手工新增发票保存等待几秒，输入收款人查询历史也慢。调查前main/ca06f78、版本2.6.56，业务源码干净，仅Claude导出未跟踪。已检查发票去重、附件恢复与维护规范；因涉及授权流程，按维护规范3.2单独征得用户确认后实施。
- 根因证据：InvoiceList.queryBankAccounts → reimbursement:crud:search → assertIpcSecurity → getCachedLicenseStatus → buildDevicePayload → getHardwareIdentity，每次重新启动PowerShell执行5类CIM查询。相同电脑连续3次仅硬件查询耗时1642/1636/1646ms；手工保存还串联发票插入、银行账号查询/写入/全量读取，多次重复此开销。并非已测得数据库查询耗时，也未在生产数据上新增发票测整链路。
- 方案与实际一致：仅修改hardwareFingerprint.ts及6项回归测试、脱敏硬件样例和本记录。成功Windows硬件身份内存复用最多5分钟；并发调用共用一次探测；到期或时钟回拨重查；失败和无候选时保留原降级行为且不缓存；返回副本防止调用方修改缓存。设备身份算法、别名、测试专用覆盖规则不变。没有缓存授权有效结论，签名、有效期、服务器撤销、单位绑定仍每次校验。
- 调用影响：直接调用方仅licenseService.buildDevicePayload，间接覆盖受授权保护的IPC、授权信息读取及应急恢复授权检查。没有改IPC通道或授权分类、工资/发票数据写入、数据库结构、导入识别、月结、同步、备份或路径配置。未触碰两台机器生产数据和授权文件。
- 验证：新回归修复前4失败/2通过，修改后6项全通过；原授权信任测试11项通过，共17项。修改前后typecheck通过，修改前build通过，修改后dist包含build校验。修复后同一实测脚本连续3次1699/<1/<1ms，首查及5分钟到期仍有真实硬件查询开销。隔离全量基线1788项、1774通过/14既有失败；修改后1794项、1780通过/14失败，失败名单一致。日志位于outputs/invoice-performance-20261021。
- 未执行：生产发票保存、真实页面端到端计时、Windows旧全量测试（可触及固定生产路径）、生产安装。可验证结论为重复硬件探测开销已消除，不宣称整次保存低于1ms。另发现保存末尾与fetchData重复读取全部收款人；未测其实际耗时，本次不扩大修改。
- 回滚：代码恢复本次硬件服务及测试/记录；数据未修改无需恢复；配置未修改，缓存仅在进程内，重启清空；发布后回退须回退代码再升更高版本并双端一致安装，禁止降级。无不可逆操作，无需数据修复。
- 安装包验证：npm.cmd run dist及实例2封装均成功，版本保持2.6.56；两实例业务app.asar一致，包内主进程与本次构建一致，授权公钥及基础资源校验通过。两包均未签名；大小、时间、SHA256及未提交源码状态记录于app/release/2.6.56-发布校验.json。未安装、未提交或推送。


## R-SCHOOLHIRE-20261023：校聘月结只推进月份，不复制工资

用户确认：10月办理9月校聘工资、10月保险单独核对，工资以实际工资表金额为准，只再扣个税，不补扣保险差额。校聘月结封存源工资及报账月历史，下一工资月份和报账月份分别推进；不复制人员工资、不创建空金额台账、不合并或覆盖下月已有工资和保险。默认工资月份从已同步的独立月结留痕确定；报账入口单独显示下一校聘报账月，在职月份不受影响。新报账文件名同时带报账月和工资所属月，仍在数据输出根目录平铺。工资来源中已扣保险的会计列示不改为本期保险，不修改既有会计科目；两类推送保持独立。

本次不迁移、不删除本机测试数据，不新增旧数据兼容分支；已有旧统一月结保护未作无关清理。未改数据库结构、同步登记/引擎、IPC权限、导入识别、实例路径、版本及依赖。新增回归先确认旧月结多建下月台账，再验证不建下月、已有下月不变、失败回滚、跨年及首次/增量同步。最终检查结果见本次交付说明。

回滚：代码仅回退本次增量；本次未操作生产/测试业务库，后续真实月结若需撤销须先全量备份并另行确认，不能仅回退代码；配置无变更；发布回滚必须升更高版本并两端一致，本次未打包或安装。原硬件指纹及本文已有修改保留。

本次最终验证：npm.cmd run typecheck 通过；npm.cmd run build 通过；npm.cmd run test:local-master-cycle 为 97/97 通过。npm.cmd run test -- --reporter=json --outputFile=../audit-test-results.json 为 1787/1797 通过、10 项失败；本次涉及的月结持久化、同步、界面状态、报表及公共打印五组共 133 项全部通过。剩余失败为 developmentIsolation 的 6 项原生模块 ABI 不匹配、startupFailureGuard 的 2 项源文本断言、temporaryPayrollIpc 的 1 项 Windows 路径断言、temporaryPayrollOutputService 的 1 项文件清理断言；未扩大范围修改。git diff --check 通过。计划 8 个业务文件，实际修改 7 个，shared/historySalary.ts 无需变更；另更新 5 个测试文件与本说明、架构及 AGENTS 规则。未执行真实门户推送、实体打印及安装后人工验收；本次未打包、安装、提交或修改版本。

### R-GZ-20261015-18：补齐审批登记单和差旅费报销单的结束日期（2026-10-27）

- **验证状态**：源码与生成的打印 HTML 已验证；安装版未更新，未执行实机纸张打印。不是生产数据修复。
- **根因 / 历史问题**：旧修复只覆盖 `travelSchoolForms.ts` 的学校报销单。`TravelReimbursementDocuments.vue` 的审批 / 登记单把最后一段的出发日当终点，差旅费报销单起止栏都直接用了 `travel_date`，多日行程仍错。历史依据见 review-findings.md 的 2026-10-15 起止日期处理记录及 travelSchoolForms.test.ts 原回归；沿用旧问题编号，补齐遗漏入口。
- **修改**：导出并复用现有 `travelDateParts`，保持“结束日 = 起始日 + 天数 - 1”的 UTC 自然日算法；审批登记单取最早出发日和全部行程中最晚结束日，报销单逐行取对应结束日。保留当日往返、原版式、金额、住宿晚数及原记录，未修改既有日期 helper 的规则。
- **调用方 / 影响**：`buildPages` 的 approval、reimbursement、all 路径；工具栏单项 / 全部打印及查看窗口 `printApplication` 共用这些输出。既有学校报销单、学校审核表、travel-forms-preview 脚本继续使用原渲染入口。新增共享导出不改变既有参数或返回结构。无数据库、同步登记 / 引擎、IPC / 授权、导入识别、工资月结、备份、生产配置或双机数据写入变更。
- **计划及实际文件（完全一致）**：`app/src/renderer/src/reimbursement/modules/reimbursement/views/TravelReimbursementDocuments.vue`、`app/src/shared/travelSchoolForms.ts`；新增 `app/tests/unit/travelPrintDates.test.ts`、`app/tests/fixtures/travel-print-dates.json`；`app/tests/unit/travelHotelNights.test.ts` 只给原函数测试补入真实复用函数依赖，未改断言；以及本文。共 2 个业务源码、2 个测试、1 个虚构样例、1 份文档，未扩大范围。
- **变更前快照**：main / `2386ae6b4a065b58c9f8c1f401ae694165b4a190`，app 2.6.57；已有 `docs/review-findings.md` 的 116 行追加及未跟踪 `Claude导出/`、`audit-test-results.json`，均原样保留。版本 / lock 未修改。没有新增依赖、schema 迁移或配置改动。
- **先红后绿**：新测试执行实际组件完整脚本和 `buildPages`，只隔离挂载时设置 IPC / 打印设备，从最终 HTML 读日期。虚构输入全部在 fixtures 下。修改前 15 项中 13 失败、2 当日往返对照通过，明确得到“10/27 至 10/27”而非“10/27 至 10/29”；修改后 15 项全通过。覆盖多日、跨月、跨年、闰年 / 平年二月、多段最大结束日、全部打印的三张单据一致及输入不被修改。
- **实际命令 / 基线对比**：app 下修改前后分别运行 `npm.cmd run typecheck`、`npm.cmd run test -- --reporter=dot --silent`、`npm.cmd run build`。两次类型均 0 错误，两次构建退出 0；构建仅有原有 chunk / 静动态导入提示。完整测试由 219 文件、1787 通过 / 10 失败变为 220 文件、1802 通过 / 同 10 失败；新增 15 项全通过，未让原通过测试失败。
- **定向命令**：先运行 `npm.cmd exec -- vitest run tests/unit/travelPrintDates.test.ts --reporter=dot --silent` 证实失败；修复后运行同一 Vitest 命令并加入 travelSchoolForms、travelHotelNights、travelDetailPrint、travelReimbursementViews、travelFormNoWrap 六个文件，总计 128 项通过。最后核对 `git diff --check`、文件清单和版本差异。
- **既有测试失败 / 其他问题**：developmentIsolation.test.ts 6 项 ABI 146/137 不匹配；startupFailureGuard.test.ts 2 项 CRLF/LF 源码断言；temporaryPayrollIpc.test.ts 1 项 Windows/POSIX 路径断言；temporaryPayrollOutputService.test.ts 1 项默认宿主运行时文件清理断言。修改前后相同，未顺手修、未跳过或删断言，不将完整套件写成全通过。
- **未执行及原因**：未操作真实差旅记录、未连接门户 / 打印机、未安装或打包发布。此次只改打印取值，未运行工资月结及双机同步专项；完整现有单测已运行。项目无 lint 命令。
- **四层回滚**：代码只撤销本次 6 个文件的增量，保留既有审查报告及其他工作区内容；数据无写入 / 迁移，无需数据回滚；配置和依赖未变，无需配置回滚；尚未发布，无发布回滚。未来发布后若回退，应撤代码后升更高版本并两端一致安装，不装回低版本。无本轮不可逆操作。
- **文档与剩余风险**：本文记录漏入口原因、覆盖范围、检查和回滚。安装版需通过后续正常发布取得该修复；现场套打仍应核对一笔多日行程，但本轮未改任何位置、字体或纸型参数。

### R-GZ-20261028-01：市内交通费默认只补往返，保留公务出差手填（2026-10-28）

【验证状态】默认计算、扫码提交数据及后台编辑保存已验证；用户随后授权部署、打包、提交推送，线上 3 个脚本已更新并通过公网校验，实例 1 安装包核验通过。未安装、未实体打印，详见下方发布补记。

【根因】原计算将市内交通日标准乘全部自然天数。用户确认学校填报默认按去、回各一天，同日往返只计一天；实际公务出差由填报人手工改金额。这是填报默认值调整，不把两天解释为政策上限。原页面还将自动金额用于超标判断，必须同时保留全程标准的比较，否则手填真实公务出差金额会被误报。

【修改内容】每条行程明细的默认金额改为日标准 × min(实际自然天数, 2) × 人数；县内/县外原标准、单位派车为零、实际日期天数、伙食及住宿规则不变。手填金额（含零）保留，旧单据原金额保留，显式“重填”恢复当前默认。超标判断继续按完整行程 × 日标准 × 人数，未放开真正超标或派车补助的提示。

【变更范围】计划与实际一致，未扩大范围：

- 业务文件：`travel-web/public/travel-policy.js`、`travel-web/public/public-form.js`、`travel-web/public/admin-travel-auto.js`，共 3 个，均属差旅网页填报模块。
- 测试与记录：`travel-web/test-travel-policy.cjs`、新增 `app/tests/unit/travelCityTransportDefaults.test.ts` 和 `app/tests/fixtures/travel-city-transport-defaults.json`、本文，共 7 个文件。原三天行程的金额断言由 240 改为用户明确要求的 160，其余原断言保留；不是跳过或削弱测试。
- 直接调用：扫码 `calcRow → syncAutoAmounts / lineFromRow / overLimitMessages`；后台 `rowResult / upgradeRow → syncLegacyFields / ruleText → collectApplicationForm`；旧增强脚本的 `resultFor` 仍可使用同一返回结构。
- 下游核对：服务端 `normalizeLine` 直接接受已填金额；桌面 `travelLocalEdit.ts` 和打印取已保存金额。本轮无同步登记/引擎、数据库结构、IPC及授权、导入识别、月结、备份、路径或两台机器数据写入变更。不涉及核心公共组件，无需额外人工确认。

【测试】

- 新回归 R-GZ-20261028-01 共 29 项，使用 fixtures 下虚构行程。修改前 9 失败 / 20 通过，复现五天 400 而非 160；修改后全部通过。覆盖当天/跨日、县内/县外、多人、跨年、缺少/倒置日期、派车、常驻地、手填零及全程金额、旧记录重新打开、重填及超标边界。测试执行真实政策函数、表单函数与生成的输入 HTML，浏览器 DOM 边界为模拟，未声称真实浏览器端到端验收。
- app 下修改前后执行 `npm.cmd run typecheck`：均通过，类型错误 0 → 0。
- app 下基线 `npm.cmd run test -- --reporter=dot --silent`：220 文件、1802 通过 / 10 失败；修改后同一命令两次为 221 文件、1830 通过 / 11 失败，均多出 `ipcBoundary` 的 5 秒扫描超时。`npm.cmd exec -- vitest run tests/unit/ipcBoundary.test.ts --reporter=dot --silent` 隔离复测 2/2 通过；不改超时或断言，再运行 `npm.cmd run test -- --maxWorkers=4 --reporter=dot --silent`，最终 1831 通过 / 与基线相同的 10 失败，新增 29 项全部通过。
- app 定向命令：`npm.cmd exec -- vitest run tests/unit/travelCityTransportDefaults.test.ts tests/unit/travelPrintDates.test.ts tests/unit/travelSchoolForms.test.ts tests/unit/travelHotelNights.test.ts tests/unit/travelDetailPrint.test.ts tests/unit/travelReimbursementViews.test.ts tests/unit/travelFormNoWrap.test.ts --reporter=dot --silent`，7 文件 157 项全部通过。
- travel-web 下修改前后分别执行 `npm.cmd run check`、`npm.cmd run test`：均通过；后者包括临时数据库的真实 HTTP 登记/打印/集成/扫码流程、政策、地点和删除测试，未操作生产数据库。
- app 下修改前后分别执行 `npm.cmd run build`：均通过，退出 0。`git diff --check` 通过。项目未配置 lint。
- 修改阶段未执行部署、打包、提交推送；用户随后授权的执行结果见下方发布补记。真实浏览器人工填报、实体打印及安装未执行。工资月结和双机同步专项未执行，因为相应代码/结构未变。

【基线对比】类型错误 0 → 0；完整测试最终失败数 10 → 10，默认并发另出现可隔离通过的 IPC 扫描超时；没有删除、跳过测试或修改测试超时配置。

【变更前快照】main / `c1272dfc8fc8e97b19f34629249db02e5af6bb61`，app 2.6.57、travel-web 0.1.0。原有 `docs/review-findings.md` 的 116 行追加、未跟踪 `Claude导出/` 和 `audit-test-results.json` 原样保留。本次业务文件修改前干净；版本、依赖、锁文件、配置、schema 均未改。

【回滚方式】代码仅回退上述 7 个文件本次增量，保留原有未提交内容；数据无写入/迁移，无需恢复；配置无变更，无需恢复。网页回退仅恢复 `/opt/backups/travel-city-transport-20261028/before/` 内 3 个静态脚本到 `/opt/travel-web/public/`，不覆盖业务数据与配置；安装包未安装，未来安装发布若需回退仍须回退代码后升更高版本、两端一致安装，禁止降级。无不可逆操作。

【历史问题检查】已查 R-GZ-20261017-09 手填住宿晚数、R-GZ-20261015-18 打印结束日期及相关回归，保留 `days` 的完整自然天数，防止结束日期和住宿晚数复发。查阅维护规范与核心公共组件清单后实施。

【文档同步】本文记录用户确认的默认口径、调用影响、先红后绿结果和四层回滚；未改动原审查报告。

【剩余风险】线上脚本已更新，已打开的填报页面需刷新后使用新默认值；这些脚本不在桌面安装包的打包清单内，本次已单独部署。旧金额不会批量重算。

【发现的其他问题】

- P2：`TravelReimbursementDocuments.vue:bxLineRow` 的市内交通“天数”栏一直使用实际 `line.days`，数据库没有单独的市内交通补助天数。五天行程手填/默认 160 元时，该栏仍显示五天；金额及行程结束日期正确。影响通用报销单天数栏，建议另行确定补助天数的存储与打印口径，不能把实际行程天数截成两天。本次未扩大到打印和数据结构。
- P3：`ipcBoundary.test.ts` 在完整套件默认并发下出现 5 秒超时，隔离与 4 worker 完整执行通过。建议独立调查测试资源竞争，本次不删测试、不改业务或测试超时。
- 基线遗留失败未扩大修复：`developmentIsolation` 6 项原生 ABI 146/137 不匹配、`startupFailureGuard` 2 项 CRLF/LF 断言、`temporaryPayrollIpc` 1 项 Windows/POSIX 路径断言、`temporaryPayrollOutputService` 1 项宿主文件清理断言。

【是否需要数据修复】不需要，历史单据金额保留，本轮未操作生产数据。

【2026-10-28 发布补记】用户明确要求“部署打包提交推送”，继续执行当前 7 个文件范围，不改版本、不打实例 2。

- 部署前只读核验 `121.43.59.141` 上 `travel-web.service` 为 active/running，工作目录 `/opt/travel-web`。政策和扫码脚本与 Git 基线一致；后台脚本比基线少此前已提交并回归通过的住宿晚数保留修复，本次使用当前验证过的脚本版本。原文件及属性备份到 `/opt/backups/travel-city-transport-20261028/before/`，核对原哈希、上传哈希和 JS 语法后替换 3 个静态脚本，保留文件属主/权限。未改 server.js、Nginx、环境配置、依赖或业务库，服务无需重启。
- 服务器执行真实政策函数：县外当天 80 元、跨日 160 元、实际 5 天仍为 5 天、原伙食 500 元；全部断言通过。公网 `https://jyj.yunbg.vip/travel/` 下 3 个脚本均 HTTP 200 且逐字节等于本地文件，`api/health` 返回正常。线上核验没有新增正式登记或打印记录。
- app 下执行 `npm.cmd run dist` 退出 0，含本轮类型检查及构建。实例 1 安装包：`E:\工资报账\app\release\老九工资报账系统安装包-2.6.57.exe`，2026-10-28 11:08:04（北京时间），118326989 字节，Authenticode 为 NotSigned。SHA256：`9C7D8C3A1BFDBE32B2F032D82FE062FD33D6F64FDF8134AA39AA1D2CCF1D991B`。
- 当前包内 65 个构建文件与本地构建一致，4 个关键资源一致；实际 NSIS 解出 `app-64.7z` 完整性检测通过，里面的 app.asar 和 4 个资源与已核验构建一致。桌面 app.asar 与 2026-10-27 交付相同，本轮功能变更全部在网页侧。实例 1 路径仍为 `D:\laojiu\gzbz\gongzibaozhang`，未安装或改生产数据。
- 发布阶段沿用上一轮同一源码的 157 项差旅专项、网页全部测试、完整测试最终 1831 通过 / 10 项原有失败；无新业务代码修改，未重复整套测试。安装包、部署、公网及最终 Git 状态校验记录保存在 `app/release/2.6.57-instance1-20261028-发布校验.json` 及同前缀资料；这些产物不提交 Git。既有旧包清理在上一轮被自动审批以 blocked by policy 拒绝，本轮未重试或绕过，旧产物仍保留。


### R-AUDIT-20261126-BATCH2 全仓业务问题整改第 2 批（01、02、03、04、05、07、08）（2026-11-26）

- **整改范围**：对应 [审查问题业务说明-2026-11-25.md](archive/审查问题业务说明-2026-11-25.md) 第 `01、02、03、04、05、07、08` 项（含已确认的 02 空白个税弹窗确认按 0 元/退回修改细则、04 无校聘单位社保差异确认细则）。
- **核心改动**：
  1. `01`：`monthlyPayrollDataLoaders.ts` 汇总 6 个暂不使用扩展工资项目（`绩效工资`、`工作性津贴`、`特岗性津补贴`、`基础绩效奖`、`其他二`、`其他三`）的非零人数与合计，`monthlyPayroll.ts` 在生成报表前拦截并列出「项目名称、涉及人数、合计金额」（不自动清零）；修正 `app/scripts/monthly-payroll-voucher-sheet.test.ts` 样本 `actualPay: 1000 -> 1460`，保留双借贷平衡硬校验。
  2. `02`：`monthlyPayrollParsers.ts` 拦截个税表非数字文本、乱码与 Excel 错误公式并列出人员与原内容，同时将有人员但税额空白的行归集至 `blankTaxRows`；`monthlyPayrollPeriodChecks.ts` 增加空表完整性校验；`temporaryStaffOutputScope.ts`、`monthlyPayrollSources.ts`、`monthlyPayroll.ts`、`MonthlyPayrollPage.vue` 接入 `PayrollBlankTaxReviewRequired` 人工确认与 `blankTaxZeroToken` 留痕复用，并将 `clearTaxWhenMissing` 修正为仅在提供最新完整有效个税文件时生效、未提供新个税文件时保留原税额；`integratedPayroll.ts` 在无新个税文件但合计发生变更时仍保留写库预览确认；`temporaryPayrollTaxReview.ts` 与 `TemporaryPayrollPage.vue` 同步统一校聘换表清旧税与空白税额人工确认规则。
  3. `03`：`temporaryPayrollLedgerService.ts`、`temporaryPayrollReconcileService.ts`、`temporaryStaffOutputScope.ts` 与 `MonthlyPayrollPage.vue` 统一按 `schoolHireSalaryPeriodMode` 解析校聘工资所属月份（首次空库兜底自然月，其余按正式工资当前期推算，跨年 `2027-01 -> 2026-12` 正确），个税所属期仍严格按实际发放月上一月核对。
  4. `04`：`monthlyPayrollInsuranceAllocation.ts` 为无校聘人员单位开放人数与个人四险双向差异的 `SocialActiveDiffPendingError` 人工确认与按实际申报入账路径（不修改个人工资代扣、不转入校聘/学校承担；企业养老冲突、缺行、人数冲突、负数金额仍硬阻断），复用于 `monthly_payroll_source_versions` 的 `socialActiveDiffToken` 留痕。
  5. `05`：`loggedFieldUpdates.ts` 在写入与撤销同一事务内对 `在职工资`、`退休工资`、`其他工资` 当场调用 `applyIntegratedComputedFieldsForUpdate` 重算应发/代扣/实发合计（保留业务分项撤销比对与未月结报表过期标记）。
  6. `07`：`activeSideTotals.ts` 修正历史月份保险补缴查询常量为 `DEDUCTION_CLASSIFICATION_KIND`（`monthly-payroll.deduction-classification`），按历史所属期剔除保险补缴后再核对个税。
  7. `08`：`monthlyPayrollIdentityAliases.ts` 提供冲突安全的已确认身份证别名映射并统一接入人员分流、个税核对、工资表/在职库扣税与回写、自动复核及网页/Excel 打印；同名未确认绝不自动匹配，多条冲突直接拦截。
- **验证结果（隔离环境，未操作生产数据）**：
  - 定向 12 套单元测试（含新增 `batch2TaxAndAliases`、`batch2LoggedTotalsAndHistoryArrears`、`batch2SchoolHirePeriod`）：**169/169 通过**；`run-monthly-payroll-voucher-sheet-test.mjs` 通过；
  - `npm.cmd run build`（含 `vue-tsc --noEmit`）：0 错误；`npm.cmd run check:scripts`：31/31 通过；
  - `npm.cmd run test:local-master-cycle`：3/3 文件、100/100 通过；
  - `npm.cmd run test`：`[unit:host]` 226 通过 / 3 失败（1835 通过 / 10 失败，基线由 12 失败降至 10 失败，新增 0 回归；剩余 3 文件为后续批次既有失败：`monthlyPayrollReconcileOrder` 8、`workbookFactsRetry` 1、`historyMonthSyncPersistence` 1）；`[unit:electron]` 2/2 文件、72/72 通过；
  - `git diff --check` 通过。
- **零结构与配置变更**：未改数据库 schema、未改 `syncTableRegistry.ts`、未增删 IPC 通道或 `licenseFree`、未改 `app/package.json` 版本号（仍为 `2.6.62`）。


### R-B45-DIRECT-AND-BUSINESS-20261130 全仓审查 B45 直接修复项与 7 项确认业务口径收口（2026-11-30）

- **整改范围**：基于 `2.6.63`（`655f995`）全仓代码审查 `B45`，先完成 45 项无口径争议缺陷修复（含 B44 遗留 7 项），再按用户逐项拍板的业务口径完成 7 项业务规则收口（`R-GZ-20261128-01、05、09、14、32、36、41`），并经用户单独确认完成独立删死代码与打包资源瘦身项 `R-GZ-20261128-45`（删除 19 个历史下线模块零引用文件与 `app/public/rules/`，移除双实例安装包配置中无用的 `public/rules` 与 `reimbursement/miniprogram` 打包项，保留现有测试依赖的 `.xls` 兼容样本与 SQLite `deprecated` 表）；仅保留前轮既定 6 项内网实机暂缓项。
- **7 项用户拍板业务口径与落地**：
  1. `R-GZ-20261128-01`（工资表模式缺表）：严格阻断不生成。`salary-workbook` 模式下未检测到工资表 Excel 时，前后端在任何写库前立即拦截并提示放入工资表或到系统设置切换本地数据模式，绝不清零本地 `补扣工资`。
  2. `R-GZ-20261128-05`（系统设置危险操作）：按“彻底重置本机业务数据”统一常驻文案与弹窗说明（清空正式三表、历史工资、校聘工资、报账发票/批次并解锁单位设置、解除同步配对；保留授权、打印配置、基础对照表、规则库与差旅云端主本）；修正校聘核对表名、非工作表快照 `worksheetName` 置空、按外键拓扑父表优先恢复并区分外键与唯一键约束、清空后刷新单位表单与回收站。
  3. `R-GZ-20261128-09`（单管理员与角色边界）：保持单管理员＋诊断密码解锁现状；补齐隐藏 `lookups` 模块使点击「学校对照表 / 乡镇工作年限对照」不丢侧栏；`App.vue` 轮询加 `payroll.view` 守卫；`reimbursement:settings:set` 下放至 `reimbursement.view`（由 `settingsAccess.ts` 限定仅允许保存本机 `reimbursement.print.*` 打印偏好）。
  4. `R-GZ-20261128-14`（手机扫码未验真/零负金额）：仅具备有效正数含税总额的扫码记录自动进入「待报销」；传统增值税二维码仅含不含税额、缺含税总额或零/负金额记录留在「手机待核实队列」，由人工核实填写含税价税合计后再入库。
  5. `R-GZ-20261128-32`（乡镇补贴跨年递增与单连接事务）：保持自然日历 1 月 1 日开机涨年限（不等 12 月月结），移至统一同步运行时就绪与首次同步完成后执行，加 `EXISTS` 保护使未满最低档新进人员保留原「新标准」不被置空；为 `townshipHrSync.ts` 补齐独占锁与批次留痕；在 `connection.ts` 拦截异步写事务未提交期间混入的同步 `.transaction()` 并在报账 IPC 入口等待异步写事务空闲，消除嵌套 `SAVEPOINT` 连带回滚风险。
  6. `R-GZ-20261128-36`（财政门户交互与防串户）：1 月份账务检查按门户当前账套年度判断（仍在上年账套时查上年 `1..12` 月，明确切入新年账套时允许查 `1` 月）并按本单位过滤退票通知书；凭证自动生成保持整页匹配规则单据不看勾选，修复重注入时实时刷新规则库；人员经费用款计划默认摘要按当前年份与季度自动生成、阻断多单位列表错填外校行，并在填表后弹确认框再送审；同时收口 `unknown` 推送确认去重与内存状态同步、`clickDialogButton` 限定可见弹窗、单项推送统一跑单位预检（含超时保护）、报账直接支付推送增加单位核对、子页签存在时不原地篡改 `tab.partition`。
  7. `R-GZ-20261128-41`（绩效双月拆行与固定资产核验）：用户确认绩效工资仅「岗位工资」变化拆两行保持现状（不改 `performancePayroll.ts`）；固定资产入账核验保持已读借方足额即判 `verified`，当存在未读出凭证时在说明末尾附注 `（另有 N 张凭证读取失败未计入）` 并同步更新 `docs/business-rules.md`。
- **零结构与版本变更**：未改 SQLite 表结构或迁移、未改 `syncTableRegistry.ts` 或 `worksheets-retained.json`、未增删 IPC 通道、未升级依赖、`app/package.json` 保持 `2.6.63`、未触碰 `D:\laojiu` 生产目录。
