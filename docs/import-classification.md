# 导入识别规则

本文专门记录导入监控和工资工作簿分类规则。改导入逻辑前必须先读。

## 关键文件

- `app/src/main/services/excelImportWatcher.ts`
- `app/src/main/services/worksheetInference.ts`
- `app/src/main/services/excelImport.ts`
- `app/src/main/services/monthly-payroll/monthlyPayrollParsers.ts`
- `app/src/main/services/monthly-payroll/detailImport.ts`
- `app/src/main/services/monthly-payroll/salaryImportWorkbook.ts`
- `app/src/main/reimbursement/services/invoiceWorkbookImport.ts`

## 监控流程

`excelImportWatcher` 只监控当前实例固定导入目录。

处理顺序：

1. 忽略临时文件和非 `.xlsx`、`.xls`、`.csv`。
2. 如果是报账发票登记工作簿，让报账模块处理。
3. 如果是月度工资专项源文件，保留给月度工资页面。
4. 如果内容识别为一体化工资数据三表明细，拒绝监控目录回灌并提示走“从一体化重新初始化”。
5. 其余工作簿用 `inferWorksheet` 推断工作表并调用 `commitExcelImport`。

成功后移动到 `已导入`。失败后移动到 `导入失败`。

## 月度专项源文件识别

`classifyMonthlyPayrollFile` 读取工作簿前 80 行样本。

工资表源文件：

- 存在 `公办在职` 工作表。
- 前若干行至少匹配 `身份证号`、`姓名`、`岗位工资`、`薪级工资`、`实发工资合计` 中的大部分字段。
- 存在有效身份证号行。

社保源文件：

- 表头含 `征收品目` 或 `征收项目` 等。
- 表头含应缴、应补退金额字段。
- 表头含 `费款所属期起`、`所属期` 等期间字段。

个税源文件：

- 表头含 `姓名` 和 `证件号码`。
- 表头含应补退税额字段。
- 表头含 `税款所属期起`、`所得期间` 等期间字段。

一体化工资明细：

- 表头含 `单位编码`、`单位名称`、`工资类别名称`、`业务年度`、`月份`、`姓名`、`证件号码`。
- 表头含 `工资批次编码` 或 `工资批次名称`。
- 表头含工资金额字段，例如 `岗位工资`、`薪级工资`、`住房补贴`、`实发工资合计` 或 `实发合计`。
- 命中后不作为月度专项源文件保留，也不通过监控目录直接入库；监控器会移入 `导入失败` 并提示使用受控初始化。

## 一体化工资数据的受控初始化

“在职工资、退休工资、其他工资”三表只在首次使用或用户明确重新初始化时整体建立。入口为：

- **工资数据 → 更多操作 → 从一体化重新初始化**；或
- **一体化系统 → 初始化工资数据**。

该流程会先导出并逐份预览一体化工资文件，确认目标表和有效行数后才备份、清空和导入。它仍使用 `worksheetInference` 的内容判定，以及下文的 `工资类别名称` 和拆分规则；区别是不能将单份监控文件直接覆盖本地中转数据。

## 工作表推断

`worksheetInference` 的主要策略：

1. 读取工作表元数据。
2. 对少量预算和年报文件名别名做兼容。
3. 读取首个工作表。
4. 尝试多行表头表识别。
5. 找最佳表头行。
6. 按字段签名匹配工作表。
7. 当 `在职工资`、`退休工资`、`其他工资` 表头高度重叠时，使用 `工资类别名称` 消歧。

注意：文件名别名只用于少量历史预算/年报兼容，不应扩展为工资明细分类依据。

## 一体化工资明细分类（仅用于受控初始化）

同一类一体化工资明细表头相似，必须看数据行里的 `工资类别名称`。

规则：

| `工资类别名称` | 导入路径 |
| --- | --- |
| 含 `退休` | `退休工资` |
| 含 `离休` | `退休工资` |
| 含 `其他` | `退休工资`，再拆分 |
| 含 `遗属` | `退休工资`，再拆分 |
| 含 `遗补` | `退休工资`，再拆分 |
| 其他 | `在职工资` |

`其他工资` 不直接由文件名或工资类别名决定。它由退休工资拆分规则产生。

## 拆分规则

`getSplitConfig('退休工资')`：

- 字段：`备注一`
- 非空：`其他工资`
- 为空：`退休工资`

`在职工资` 不参与拆分。

## 回归测试

导入分类相关变更至少跑：

```powershell
cd E:\工资报账\app
npm.cmd run test -- tests/unit/worksheetInference.test.ts
npm.cmd run test -- tests/unit/payrollInstancePaths.test.ts
npm.cmd run test -- tests/unit/installerPaths.test.ts
```

如果改到发票登记工作簿识别，再跑：

```powershell
npm.cmd run test -- tests/unit/invoiceWorkbookImport.test.ts
```

如果改到月度工资源文件识别，需要补或运行代表性样例：

- 月度工资表源文件。
- 月度个税工作簿。
- 月度社保工作簿。
- 集成在职工资明细。
- 集成退休工资明细。
- 会拆到 `其他工资` 的退休明细行。

当前 `tests/fixtures/README.md` 说明了脱敏样例规则。不要把真实工资表或真实人员信息提交到仓库。
