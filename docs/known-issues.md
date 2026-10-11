# 已知问题与踩坑记录

修改任何模块前先查本文件。P0 / P1 问题修复后，在这里补一条记录。

每条记录的格式：

- **现象**：出了什么问题，或者差点出什么问题
- **原因**：为什么会发生
- **防护**：现在靠什么防止再次发生（规则、代码、测试）
- **相关**：相关代码或文档

> 初稿说明：以下条目从 `AGENTS.md` 原有的历史说明中整理而来。没有记录 bug 编号和具体日期的，请后续补充。

---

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
