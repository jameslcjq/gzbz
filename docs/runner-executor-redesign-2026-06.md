# 内网执行端：功能补齐 + UI 重设计（历史设计基线，非现行操作手册）

> **文档状态：方案已整体下线，仅作历史设计记录保留。**
>
> 2026-08-08 起，内网执行端（runner）连同摆渡交换包子系统已从代码中彻底删除：
> `services/exchange/`（交换包生成/预览/校验/摆渡盘扫描/回执/工资表回传，约 2400 行）、
> `exchangeIpc.ts`、`RunnerCockpit.vue`、`shared/appFlavor.ts`、`APP_FLAVOR` 开关、
> 两个 `electron-builder.runner*.yml` 打包配置。**本文描述的任何机制在当前代码中都不存在。**
>
> 内外网现在装同一个完整客户端，靠「同步数据」（统一增量同步）交换数据，
> 见 [统一客户端增量同步开发计划.md](统一客户端增量同步开发计划.md)。
>
> 保留本文的理由：它记录了当初为什么这么设计、以及踩过的坑（尤其 §4.3 覆盖规则、
> §4.5 报账与工资分开封包的决策）。将来若重做内外网隔离方案，这些结论仍然有参考价值。
> **但它不是现状，也不能作为操作依据。**

- 制定日期：2026-06-27
- 状态：**已下线（2026-08-08 删除全部实现）**，本文仅存历史设计
- 前序：本页所引用的当期可行性、推送分析和开发计划文件已不在当前文档集维护；保留本页仅用于追溯 2026-06 的设计背景。
- 红线约束（不得违反）：见仓库 `AGENTS.md`
  - 不按文件名做导入分类（按内容判定）。
  - 不静默替换工资表工作簿模式（`salary-workbook` / `integrated` 双模长期并存）。
  - 不改监控目录 `D:\laojiu\工资导入`（实例2为 `数据导入2`）。
  - 项目已全程授权、**禁止弹确认对话框**（静默 + 落盘日志兜底）。

---

## 0. 实现进度（2026-06-27，已编码，待发薪日实测）

> 通过 `npm run typecheck` + `npm run check:scripts`(41/0) + `npm run build`。**待 7 月发薪日真实内网实测。**

| 块 | 内容 | 状态 |
|---|---|---|
| 缺口④ | 隐藏余额/通知书"导出直接支付"入口（两门户）+ 备注 | ✅ |
| A 工资表回传 | 内网打包器 `buildSalaryExportBackPackage`（`.ljgzback`）；外网导入 `importSalaryExportBackPackage`（按单位入库复用导入监视 + 已月结禁覆盖 + 去重）；扫描器识别 + App.vue 静默自动入库（仅外网） | ✅ |
| B 报账独立包 | 迁移 `030_reimbursement_push_inbox`；报账 IPC：build/import/choose/list/getRecords/markResult（`.ljbzpkg`）；扫描器识别 + preload + 类型 | ✅ |
| C 新 cockpit | `RunnerCockpit.vue`（接收→选任务→执行工资/报账→导出回传）；门户旧 runner-bar 移除、`exportSalaryBack` + 信号；月结移除（归外网） | ✅ |

**第二轮增强（2026-06-27，全自动接收 + 外网自动生成）：**

| 块 | 内容 | 状态 |
|---|---|---|
| 执行台独立页 | cockpit 从"压在门户上方"改为**独立模块页**（runner 导航：执行台 / 一体化系统）；点推送/导出自动切到一体化页执行；门户恢复纯 webview。报账区改**批次表格**（逐批 + 全部待推）。`appModules` 加 `runner` 模块（full 隐藏）；门户 runner 常驻挂载保证信号/队列就绪 | ✅ |
| B 档全自动接收 | 内网 `handleRunnerAutoReceive`（App.vue，仅 runner）：静默自动取回入库工资包+报账包，不弹确认；`bumpRunnerTasksReload` 通知执行台刷新。**推送仍人工**（避开"一体化未登录"）| ✅ |
| 外网自动生成 | 确认报账（`confirmBatchReimburse`）后自动调 `buildPushExchangePackage`（后台、失败不阻塞）| ✅ |
| 报账包允许覆盖 | `copyExchangeFileToPreferredMedia` 加 `allowOverwrite`；报账包"改了重发"覆盖同名旧包（工资包/回传仍保留防误覆盖）| ✅ |
| 自动补送摆渡盘 | `resendBuiltExchangePackagesToMedia`：按 `exchange_packages.status='built'` 重试送出（生成时摆渡盘未连接的包，连接后自动补送）；每次扫描触发；报账包也记入交换表参与 | ✅ |

> 多批次说明：报账一月多批、当天可多批——包名带批次号、收件表主键为批次号、执行台按批次列表，**不同批次互不覆盖**；同批次改了重发才覆盖（上面 allowOverwrite）。

**已知后续清理（不阻塞实测）**：
- ✅ 已清（2026-06-27）：IntegratedPortalPage 内旧 runner 死函数/ref/watch + 失效 import 全部删除。
- ✅ 已修（2026-06-27）：执行台拆分后额度匹配本地汇总失联的 bug——`currentRunnerTask` 恒为 null 导致汇总取不到、回退本机空汇总。现改为执行台选任务时写入共享 `runnerActiveQuotaSummary`，门户注入额度匹配脚本时读取。
- 报账推送完成后 `reimbursement_push_inbox.push_status` 暂未自动回写（门户 direct-pay 回写走的是 `reimbursement_batch`，内网薄库无该行）；当前状态以门户推送过程面板为准。
- 两套门户脚本去重（§5.5）仍未做。
- 全量覆盖护栏只实现"已月结禁覆盖"；"已改未执行"检测留待后续（§4.3）。

## 1. 定位与范围

### 1.1 两端定位

| 端 | 构建变体 | 定位 |
|---|---|---|
| 外网完整客户端 | `APP_FLAVOR=full` | **主任务 + 权威库 + 月结**：采集、报账、算钱、出表、封包、**入库回传数据、月结/反月结** |
| 内网执行端 | `APP_FLAVOR=runner` | **纯执行器**：导入交换包 → 执行一体化（推送/注入）→ 导出工资表 → 回传；**自己不月结、不算钱、不持久化业务明细** |

### 1.2 本次范围

- **功能补齐**：修复盘点出的 5 个缺口（§5）。
- **交换协议固化**：正向业务包沿用，新增**反向工资表回传通道**（§4）。
- **UI 重设计**：内网执行端从"借工资门户的壳 + 焊 runner-bar"改为专用 `RunnerCockpit` 线性流水页（§6）。

### 1.3 明确不在本次范围

- 余额表 / 入账通知书回传（半成品，**暂搁置并隐藏入口**，§5.4）。
- 交换包加密 / 完整签名体系（沿用现有 SHA256 校验即可）。
- 自动基础数据双向同步的更复杂形态（本次只做"内网工资表→外网"单向种子）。

---

### 1.4 决策记录（2026-06-27，用户已拍板）

1. **报账走独立交换包**：工资业务包 `.ljgzpkg` 与报账交换包**分开封包、分开摆渡、分开导入**（不并入同一包）。理由：两类业务界限分明。见 §4.5、§5.1。
2. **界面重设计优先**：直接新建专用操作页 `RunnerCockpit.vue`，三个功能缺口在新页里一次修对，不在旧 runner-bar 上做"将来要扔的"过渡版。见 §6。
3. **导出后自动打包回传**：内网点"导出工资"后，自动导出 → 自动打回传包 → 自动复制到摆渡盘（一步到位，符合静默自动）；一体化网页内"手动导出"在 runner 下不再自动接管，只走"导出工资"一条正路。见 §5.3、§4.2。

## 2. 总体数据流（闭环）

```mermaid
flowchart LR
  subgraph 外网[外网完整客户端 · 权威库]
    A1[采集/报账/算钱/出表] --> A2[生成正向业务包 .ljgzpkg]
    A5[按单位全量入库工资表] --> A6[复核/纠错]
    A6 --> A7[人工月结/反月结]
  end
  subgraph 摆渡[摆渡介质 mediaId]
  end
  subgraph 内网[内网执行端 · 薄库]
    B1[导入交换包] --> B2[执行一体化: 工资/保险/凭证/报账]
    B2 --> B3[自动录入/自动送审]
    B3 --> B4[按单位导出工资表]
    B4 --> B5[生成工资表回传包]
  end
  A2 --> 摆渡 --> B1
  B5 --> 摆渡 --> A5
```

关键点：反向流**不是单向尾巴**——内网回传的工资表是外网**下一轮报账的种子数据**，因此整条是闭环。

---

## 3. 职责划分

| 维度 | 外网完整客户端 | 内网执行端 |
|---|---|---|
| 工资明细库（在职/退休/其他） | 权威库 | 不持久化（薄库只存导入的 run + 交换记录 + 临时导出表）|
| 算钱/报账/出表 | ✅ | ❌ |
| 一体化推送（工资/保险/凭证/报账）| ❌（仅组装步骤封包）| ✅ |
| 一体化注入（额度匹配/自动录入/自动送审/自动凭证…）| ❌ | ✅ |
| 导出工资表 | ❌ | ✅ → 回传 |
| 月结 / 反月结 | ✅（人工）| ❌ |
| 回传数据入库 | ✅（静默自动）| ❌ |

> **对 feasibility 文档的修订**：
> 1. **月结从内网改到外网**。原文档 §13 把月结放内网；收窄后内网是纯执行器、权威库与决策人都在外网，月结理应在外网。"外网先月结会冲突"的顾虑由闭环解决——外网是**人确认内网执行成功后**才月结，反月结能力外网已具备（[monthlyPayrollRuns.ts:383](../app/src/main/services/monthly-payroll/monthlyPayrollRuns.ts)）。
> 2. **取消"执行回执"作为状态确认/月结放行闸**。同一个人操作内外网，执行成败人眼可见，无需跨网回传状态来放行。回执退化为**纯数据载体**（只为把工资表搬回外网），见 §4.2。

---

## 4. 交换协议固化

### 4.1 正向业务包 `.ljgzpkg`（已存在，沿用不动）

实现：[exchangePackageService.ts](../app/src/main/services/exchange/exchangePackageService.ts)。已具备 manifest / checksums / 单位月份校验 / packageId 去重 / 导入薄库；并已解决"内网无明细表算不了额度匹配"——外网把 `quotaMatchLocalSummary` 预算好打进包（[exchangePackageService.ts:92](../app/src/main/services/exchange/exchangePackageService.ts)）。**本次不改其结构。**

### 4.2 反向工资表回传包（新）

定位：**数据载体，不是回执**，不携带"放行月结"语义。复用现有摆渡管线（扫描/SHA256 校验/去重/取回：`syncExchangeMedia`、`copyReceiptToImportedIfNeeded`），仅把 payload 从"状态"换成"工资表 + 单位/期间溯源"。

建议结构：

```text
manifest.json              format/version/单位编码/期间/源 packageId/sha256
                           contains: { salaryExport: true }
payload/salary-export.json 单位 × 工资类别 × 批次 的清单与行数
files/salary-export/<单位编码>/<工资类别>_<批次>.xls   （buildSalaryExportScript 产出）
checksums.json
```

- 文件扩展名：沿用 `.ljgzreceipt`（复用现成摆渡/扫描代码），语义改为"工资表回传包"；或新增 `.ljgzback`（实现细节，二选一，倾向沿用以少改代码）。
- 生成时机：**执行完成后即可生成**，**不再要求 `archivedAt`**（要改 [exchangePackageService.ts:591](../app/src/main/services/exchange/exchangePackageService.ts) 的月结前置判断）。
- 是否附执行结果留痕：**默认不附**（内网本地已落盘日志 A3），保持纯数据。

### 4.3 外网入库覆盖规则（静默执行，不弹窗，只落盘）

| 该单位+期间状态 | 收到全量工资表回传 |
|---|---|
| 未月结、无待执行修改 | **全量替换**（正常路径）|
| 有"已改未执行"的本地修改 | **跳过覆盖** + 落盘日志，待执行回推后放行 |
| 已月结 | **禁止覆盖**（已最终确认，要改须先反月结）|

入库复用现有"一体化模式"导入链路（`detailImport` / `integratedPayroll` / `worksheetInference`，按内容判 在职/退休/其他、`备注一` 拆其他），**不新写入库逻辑、不改 `dataSourceMode`**。

### 4.4 单位对应

- 导出：`buildSalaryExportScript` 按 `filterUnitCode`/`filterUnitName` **按单位**导出（[salaryExportScript.ts:32](../app/src/renderer/src/integration/salaryExportScript.ts)）。
- 入库：以**单位编码**为键，逐单位整表替换，其它单位不动。多单位账号也能逐单位对齐。

### 4.5 报账交换包（新，独立于工资包 — 决策1）

报账与工资**分开封包**。报账交换包携带"已报发票批次"的推送所需数据，让内网能选中该批次并推到一体化"直接支付外部数据"。

- 扩展名：建议 `.ljbzpkg`（报账业务包），或沿用 `.ljgzpkg` 但 `businessType` 区分（实现时定，倾向独立扩展名以便人工辨识）。
- 内容（建议）：`manifest.json`（单位/期间/批次号/businessType=`reimbursement`）+ `payload/reimbursement-batch.json`（批次记录、推送用导入表）+ `checksums.json`。
- 外网生成：报账业务模块封包（数据来源 = 已报发票批次 `prepareBatchPush` 现有的"导入表准备/重建"逻辑产物）。
- 内网导入：写入报账薄库的批次表，runner 任务列表据此列出"报账批次"任务；执行时组装 `direct-pay` 步骤推送。
- 复用现有摆渡管线（扫描/校验/去重/取回）。

> 注意：报账推送是**单向（外网→内网执行）**，不需要像工资那样反向回传数据。报账的反向只有"推送结果/状态"，而结果状态人眼可见，按 §3 注不跨网回传。

---

## 5. 功能补齐（逐条带代码位置）

### 5.1 缺口① 报账推送在 runner 不可达 🔴（必修）

- 现象：唯一触发点"已报发票"在 runner 隐藏（[appModules.ts:14](../app/src/renderer/src/appModules.ts) 把 `reimbursement` 列入 `runnerHiddenModuleKeys`）；runner-bar 无"报账"按钮；`pushTargetsForRow` 不含 `direct-pay`（[integratedPushController.ts:58](../app/src/renderer/src/integration/integratedPushController.ts)）。
- 事实：工资侧门户 `runOneStep` **本就支持** `direct-pay` 步骤（[IntegratedPortalPage.vue:800](../app/src/renderer/src/components/IntegratedPortalPage.vue)）——只是没人喂它步骤。
- 修复：① runner cockpit 增加"报账"动作并组装 `direct-pay` 步骤；② 报账任务（已报发票批次）需能在 runner 选择并执行——**经独立报账交换包带入**（决策1，见 §4.5），runner 任务选择器同时列"工资 run / 报账批次"。

### 5.2 缺口② 月结按钮焊在 runner 工具条（必修）

- 位置：[IntegratedPortalPage.vue:2279](../app/src/renderer/src/components/IntegratedPortalPage.vue) runner-bar 的"月结"按钮 + `runnerArchive`。
- 修复：从内网移除月结动作；月结归外网完整客户端（既有能力）。

### 5.3 缺口③ 导出工资在 runner 仍"本地入库"（必修）

- 位置：`exportSalary` → `saveSalaryExportXls`（本地入库，[IntegratedPortalPage.vue:2043](../app/src/renderer/src/components/IntegratedPortalPage.vue)）。
- 问题：runner 是薄库，本地入库无意义。
- 修复：runner 下"导出工资"改为**导出 → 装入工资表回传包 → 自动复制到摆渡盘**；完整版保持"本地入库"不变（按 `isRunnerFlavor` 分支）。

### 5.4 缺口④ 余额/通知书入口隐藏 + 备注（必修）

- 位置：
  - 工资侧门户"导出直接支付"按钮（[IntegratedPortalPage.vue:2201](../app/src/renderer/src/components/IntegratedPortalPage.vue)，`syncDirectPaymentData`）。
  - 报账侧门户同名入口（[reimbursement/.../IntegratedPortalPage.vue:749](../app/src/renderer/src/reimbursement/modules/integration/views/IntegratedPortalPage.vue)）。
- 处理：按钮隐藏，脚本与服务（`syncDirectPaymentExportsScript`、`pushDirectPayExternalDataScript`、`integrated_direct_payment_entry/notice`）**保留勿删**，加清晰备注：`// 半成品·暂时搁置（2026-06）·勿删，详见 runner-executor-redesign-2026-06.md §1.3`。

### 5.5 缺口⑤ 两套门户脚本重复（后续/可选）

- 现象：工资侧与报账侧各有一份 `voucherMerge` / `voucherCheck` / `autoVoucher*` / `budgetProjectCode` / `portalDiagnostics` / `recorder*`。
- 处理：**本次不强行合并**（风险高、收益慢）。重设计后 runner 只用一套门户，报账侧门户在 runner 不再渲染；待完整版也收敛后再做去重。先在两份文件头加交叉引用备注，标明"主副本/请同步修改"。

---

## 6. UI 重设计：RunnerCockpit

### 6.1 现状判断

当前 runner = 完整版 UI + `appModules` 藏模块 + 工资门户工具栏焊一条 runner-bar，是"借壳"。缺口 ①②③ 都是借壳的错位症状。

### 6.2 目标：线性流水单页

执行端真实使用是一条流水线，UI 照此纵向编排：

```text
┌─ RunnerCockpit ───────────────────────────────────────────┐
│ 第1步 接收   [扫描摆渡盘] [导入交换包]   发现/已导入: N      │
│ 第2步 任务   单位/期间: [▼ 选择已导入任务]   状态: 待执行    │
│ 第3步 执行   [全部] [工资] [保险] [凭证] [报账]             │
│             → 自动录入 → 自动送审      进度: ●●●○○ 3/5     │
│ 第4步 导出   [导出工资表(按单位)]      已导出: 3 单位        │
│ 第5步 回传   [生成回传包→摆渡盘]       回传: 已复制          │
├───────────────────────────────────────────────────────────┤
│ 一体化门户 webview（下半区，标签页 + 推送过程日志面板）       │
└───────────────────────────────────────────────────────────┘
```

### 6.3 状态可视

每个任务有清晰状态链（§7），cockpit 顶部显示当前任务卡在哪一步、上一步结果（成功/失败/跳过），失败可一键复制调试信息（沿用现有 `copyPushLog`）。

### 6.4 组件与"巨文件只减不增"原则

- 新建独立组件 `RunnerCockpit.vue`（控制流水线 + 状态），**不再往 [IntegratedPortalPage.vue](../app/src/renderer/src/components/IntegratedPortalPage.vue)（2459 行）继续加 runner 逻辑**；把现有 runner-bar 相关逻辑（§4.1 那段 runner 代码）迁出到新组件。
- 门户 webview 宿主仍复用现有 webview/标签/推送日志能力，cockpit 通过既有 `executeJavaScript` 注入路径驱动。
- runner 下 `App.vue` 直接渲染 `RunnerCockpit`（而非 `IntegratedPortalPage` 全屏 + runner-bar）。

---

## 7. 内网执行端状态机

```text
发现交换包 → 已复制到本机 inbox → 校验通过 → 已导入(待执行)
   → 执行中 → 已执行(工资/保险/凭证/报账 各自状态)
   → 已导出工资表 → 回传包已生成 → 已复制到摆渡盘
```

内网**不再有"月结完成"态**。外网侧状态：…→ 收到回传包 → 已入库 → 复核 → 已月结 → 归档。

---

## 8. 实现计划（尊重发薪周冻结：发薪前只设计，改动排发薪后）

| 阶段 | 内容 | 验收 |
|---|---|---|
| 阶段1 功能补齐（轻改）| §5.1~5.4：补报账推送、拆月结、导出改回传分支、隐藏余额/通知书入口 | runner 能完整执行 工资/保险/凭证/报账；无月结按钮；导出走回传 |
| 阶段2 反向通道 | §4.2/4.3：工资表回传包 build/import + 外网按单位全量替换入库 + 覆盖规则 | 内网导出→摆渡→外网静默入库，幂等可复跑 |
| 阶段3 UI 重设计 | §6：新建 `RunnerCockpit.vue`，迁移 runner 逻辑、线性流水 + 状态可视 | runner 不再借工资门户壳；五步流水可视 |
| 阶段4 实测 | 7 月发薪日内网真实环境跑通闭环 | 一轮完整闭环 + 采证 |

> 阶段1/2 可在发薪后立即开工；阶段3 依赖 1/2 稳定后做（重设计动作本身包含 1/2 的拆改，不白干）。

---

## 9. 涉及文件清单（实现时主要触及）

| 层 | 文件 | 改动 |
|---|---|---|
| 主进程·交换 | [exchangePackageService.ts](../app/src/main/services/exchange/exchangePackageService.ts) | 回传包改数据载体、去月结前置、外网入库覆盖规则 |
| 主进程·导入 | `monthly-payroll/detailImport.ts` / `integratedPayroll.ts` | 复用为回传工资表的按单位入库（不新写） |
| 主进程 | [main.ts](../app/src/main/main.ts) | will-download 在 runner 下导出改"装回传"而非本地入库（或保留落盘、由 cockpit 收集封包）|
| 渲染·执行端 | 新建 `RunnerCockpit.vue` | 线性流水 UI + 状态机 |
| 渲染·门户 | [components/IntegratedPortalPage.vue](../app/src/renderer/src/components/IntegratedPortalPage.vue) | 迁出 runner-bar；`exportSalary` 按 flavor 分支；隐藏"导出直接支付" |
| 渲染·推送组装 | [integratedPushController.ts](../app/src/renderer/src/integration/integratedPushController.ts) | `pushTargetsForRow` 纳入 `direct-pay`（报账）|
| 渲染·模块 | [appModules.ts](../app/src/renderer/src/appModules.ts) | runner 模块裁剪随 cockpit 调整 |
| 渲染·报账门户 | [reimbursement/.../IntegratedPortalPage.vue](../app/src/renderer/src/reimbursement/modules/integration/views/IntegratedPortalPage.vue) | 隐藏"导出直接支付"入口 + 备注 |

---

## 10. 验证

代码改动后在 `app/` 跑：

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd run check:scripts   # 注入脚本语法校验
npm.cmd test                # 算钱/导入回归
```

回归矩阵（至少）：

- 正向包导入 → runner 执行 工资/保险/凭证/**报账** 四类全部可达。
- runner 导出工资表（多单位）→ 回传包生成 → 外网按单位**全量替换**入库，复跑幂等。
- 外网入库覆盖三态：未月结替换 / 有待执行修改跳过 / 已月结禁止。
- 隐藏余额/通知书入口后，工资/报账主流程不受影响。
- 单位编码不一致包被拦截（沿用现有校验）。

---

## 11. 风险与未决（需实测确认）

| 项 | 说明 | 处置 |
|---|---|---|
| 一体化重推覆盖语义 | 纠错后重推，一体化能否干净覆盖上次错误推送，未知 | **7 月发薪日实测**确认；若被锁需先在一体化撤销 |
| 全量覆盖 vs 外网待执行修改 | 静默全量可能冲掉外网未执行的本地修改 | §4.3 护栏（有待执行修改则跳过 + 落盘）|
| 冷启动种子 | 首月外网无基础表 | 首次手工播种，或提供一次性"导出基础表→回传"独立动作 |

---

## 12. 不做清单（红线保护）

- 不按文件名做导入分类（回传工资表入库仍按内容判定）。
- 不静默改 `dataSourceMode`（导入只刷新基础表）。
- 不弹确认对话框（静默 + 落盘日志）。
- 不改监控目录约定。
- 不在未建回归测试前重构算钱核心。
