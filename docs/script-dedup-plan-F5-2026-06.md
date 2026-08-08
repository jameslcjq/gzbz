# F5 开发方案：一体化注入脚本去重（双份合一）

- 制定日期：2026-06-28
- 状态：方案（**发薪后再实施**，不在发薪做账周动）
- 来源：二轮代码审查 F5；配套见 [runner-executor-redesign-2026-06.md](runner-executor-redesign-2026-06.md)
- 红线：发薪主流程稳定优先；金额/推送相关脚本改动必须可验证、可回滚

## 0. 一句话（业务角度）

工资侧和报账侧各有一套"自动操作一体化系统"的本事，很多动作是**重复的两份**、还慢慢长得不一样了。F5 就是把真正重复的合成**一份共用**，以后"改一次、两边都对"。这是为以后省事、少出错的长期投资，**不是当前必须修的 bug**，所以挑发薪后的安全窗口、小步慢做。

## 1. 现状（精确范围）

两套同名脚本：
- 工资侧（**规范源**）：`src/renderer/src/integration/`
- 报账侧：`src/renderer/src/reimbursement/modules/integration/scripts/`

`npm run check:scripts` 比对结果：**12 个同名脚本里 8 个已经是 0 差异**（报账侧只有一行 `export * from '../../../../integration/<名>'` 再导出工资侧），**只剩 4 个"明显分叉"**需要处理：

| 脚本 | 差异行 | 业务动作 |
|---|---|---|
| `voucherCheckScript` | ~1539 | 凭证检查 |
| `voucherMergeScript` | ~1391 | 凭证合并（PDF）|
| `pushVoucherScript` | ~837 | 凭证推送上传 |
| `integrationPushPreflightScript` | ~238 | 推送前单位/批次预检 |

> 已 0 差异的 8 个（autoVoucherEntry、budgetProjectCode、integrationModuleNavigation、portalDiagnostics、portalDomRecorder、pushLogger、recorderDevTools、recorderScript）**不动**。报账侧独有的（autoVoucherGenerate、syncDirectPaymentExports、pushDirectPayExternalData）和工资侧独有的（salary*）**不是重复，不在本次范围**。

## 2. 目标方法

把 4 个分叉脚本统一成"**工资侧一份规范实现（差异用参数表达）+ 报账侧一行再导出**"，与已 0 差异的 8 个完全一致。

- **规范源 = 工资侧**（8 个已 0 差异的都从这边再导出，沿用同一方向）。
- 两侧的真实差异（不同 `menuid`/接口/页面/上下文）用**函数入参（options/mode/context）**表达，由调用方各自传入，而不是各存一份代码。
- 合并后报账侧文件变成：`export * from '../../../../integration/<名>'`（必要时再加一个带默认参数的薄封装）。

## 3. 前置原则（务必先做）

1. **逐脚本人工比对，分清"有意差异 vs 漂移"**：
   - *有意差异*（报账 vs 工资面对一体化不同入口/接口）→ 用参数保留，**不能抹平**。
   - *漂移*（一方修过、一方没修的同一逻辑）→ 以"更对的那版"为准合并。
2. **先有验证基座再动**：扩充离线仿真页（`app/dev-fixtures/`）覆盖凭证检查/合并/推送/预检，否则改完只能等发薪日才知道对错。
3. **发薪周冻结**：只在发薪做账窗口之外实施。

## 4. 分阶段实施（先易后难，每步独立可回滚）

| 阶段 | 内容 | 说明 |
|---|---|---|
| S0 验证基座 | 用已采集的真实 DOM 扩离线仿真页，覆盖 4 个动作的关键路径 | 没有它就只能发薪日验证，风险不可控 |
| S1 `integrationPushPreflightScript`（238，最小）| 比对差异→参数化→合并→报账侧改再导出→`check:scripts` 该项归 0→仿真页验证 | 先拿最小的练手、跑通流程 |
| S2 `pushVoucherScript`（837）| 同上 | 凭证上传，合同字段(`file`+`param`)必须保持 |
| S3 `voucherMergeScript`（1391）| 同上 | 合并 PDF 走主进程 will-download 静默存盘，注意别动这条 |
| S4 `voucherCheckScript`（1539，最大）| 同上 | 体量最大，放最后 |

每个阶段的固定动作：**人工 diff → 参数化合并 → 报账侧改 `export *` → `npm run check:scripts` 该项 0 差异 → 仿真页/真实页验证 → 单独一个 commit（坏了可单独回滚）**。

## 5. 风险控制

- **逐脚本、单独提交**：一次只动一个，坏了只回滚那一个，不牵连其他。
- **`check:scripts` 当守门**：合并后该脚本必须 0 差异；CI 已接入，分叉即红。
- **仿真页先验**：S0 的离线仿真页跑通再上真实页。
- **真实验证只在发薪日**：S1–S4 的最终确认放发薪窗口，按推送顺序实测（工资/保险/凭证/报账）。
- **可回滚**：每阶段独立 commit；保留合并前版本号包，必要时回退安装包。

## 6. 验收

- `npm run check:scripts`：4 处"明显分叉"全部归 0（与已有 8 个一致）。
- 完整版报账模块：凭证检查/合并/推送/预检功能**不回归**。
- ~~内网执行端：推送链路**不回归**。~~（内网执行端已于 2026-08-08 整体下线，该验收项失效）
- `npm run typecheck` / `npm test` / `npm run build` 全过。

## 7. 边界（不做 / 保留）

- 有意差异（不同入口/接口）用参数保留，**不强行抹平**。
- 已 0 差异的 8 个脚本、两侧各自独有的脚本，**不在本次范围**。
- 不在发薪做账周实施。

## 8. 工作量估计

- S0 仿真页：1–2 人日（取决于复用已采集 DOM 的程度）。
- S1–S4：每个 0.5–1 人日（含验证），大的（voucherCheck/Merge）偏 1 人日。
- 合计约 **3–5 人日**，其中**验证占大头**，必须卡发薪窗口。
