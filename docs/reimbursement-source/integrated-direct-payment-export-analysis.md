# 一体化直接支付导出分析

## 样本表格

本次样本分两类，成对文件内容一致：

- `直接支付录入-录入.xls`、`直接支付录入-录入2.xls`：32 条数据、27 列。
- `直接支付入账通知书登记（2205）-待登记.xls`、`直接支付入账通知书登记（2205）-待登记2.xls`：82 条数据、20 列。

四个 `.xls` 实际都是 Excel 2003 XML，文件头为 `<?xml version="1.0" encoding="UTF-8"?>`，不是二进制 xls。后续导入可直接按 SpreadsheetML/XML 解析。

## 新增表

- `integrated_direct_payment_entry`：保存“直接支付录入”导出的指标/计划余额行。
- `integrated_direct_payment_notice`：保存“直接支付入账通知书登记（2205）-待登记”导出的支付通知书行。

两张表都包含 `import_batch_id`、源文件、源行号、业务字段、拆分后的代码/名称字段和 `raw_json`，方便后续做批量导入、重复判断、字段回放和差异追踪。

## 直接支付录入导出

菜单路径：

`集中支付 -> 支付管理 -> 直接支付录入`

页面信息：

- 页面：`/pay-voucher-web/record/templateslist.html`
- `menuid=de6bb48872684f6e9547c2acad1cfc0e`
- `viewCode=zfm621144001`
- 模块名：`直接支付凭证录入`
- 页签：`录入`

列表查询接口：

```text
POST /pay-voucher-server/gfmis/bgtex/payvoucher/balance/loadQuota?menuid=de6bb48872684f6e9547c2acad1cfc0e
```

普通查询分页为 `rows=50` / `pageSize=50`。点击导出并选择“导出所有数据”后，页面重新请求同一个接口，把 `payPage.pageSize` 放大到 `2000`：

```json
{
  "payQueries": [
    { "qv": 0, "qk": "pay_available_amt", "qc": "5" },
    { "qk": "pay_type_code", "qv": "1,11", "qc": 1 },
    { "qk": "is_gov_pur", "qv": "2", "qc": 1 }
  ],
  "payPage": { "isCount": true, "pageNumber": 0, "pageSize": 2000 },
  "isPayParam": true
}
```

导出字段与样本表头一致：指标文号、经费来源、生效时间、项目、指标下达数、指标冻结数、专门资金标识、计划批复数、计划在途调减数、已支付数、可支付余额、已支付百分比、预算单位、资金性质、支出功能分类科目、部门支出经济分类、政府支出经济分类、指标类型、项目类别、指标管理处室、业务主管处室、直达资金标识、是否采购、是否工资、上级指标文号、三保标识、指标说明。

实现建议：

- 自动化导出不必依赖浏览器下载文件，可以复用当前门户会话直接调用 `loadQuota`。
- 存库时保留中文组合字段，同时拆出 `预算单位`、`资金性质`、功能分类、部门经济分类、政府经济分类中的编码和名称。
- `可支付余额` 是后续直接支付录入匹配的关键金额字段，应保留数值索引。

## 入账通知书待登记导出

菜单路径：

`集中支付 -> 支付管理 -> 直接支付入账通知书登记（2205） -> 待登记`

页面信息：

- 页面：`/pay-voucher-web/record/templateslist.html`
- `menuid=de9660ff1c014ce99acc783482a128e3`
- `viewCode=zfm621104001`
- 模块名：`直接支付入账通知书登记`
- 页签：`待登记`

列表查询接口：

```text
POST /pay-voucher-server/gfmis/bgtex/payvoucher/vouchernote/loadPayVoucherNote?menuid=de9660ff1c014ce99acc783482a128e3
```

普通查询分页为 `rows=100` / `pageSize=100`。导出所有数据时改为 `pageSize=2000`：

```json
{
  "payQueries": [
    { "qk": "q_is_confirm", "qv": "0", "qc": 1 },
    { "qk": "pay_type_code", "qv": "11", "qc": 1 },
    { "qk": "pay_type_code", "qv": 11, "qc": 1 }
  ],
  "payPage": { "isCount": true, "pageNumber": 0, "pageSize": 2000 },
  "sort": "last_ver,pay_note_id",
  "order": "desc,desc"
}
```

导出字段与样本表头一致：摘要、支付凭证号、入账通知书编号、凭证日期、支付（退款）金额、预算单位编码、预算单位名称、预算项目、资金性质、支出功能分类科目、政府支出经济分类、部门支出经济分类、收款人账号、收款人开户行、收款人名称、是否打印、申请日期、打印日期、打印次数、用途。

响应字段已经能直接映射到表字段，例如：

- `pay_note_no` -> 入账通知书编号
- `pay_cert_no` -> 支付凭证号
- `pay_amt` -> 支付（退款）金额
- `pay_date` -> 凭证日期
- `agency_code` / `agency_name` -> 预算单位编码 / 名称
- `pro_name` -> 预算项目
- `fund_type_code_name`、`exp_func_code_name`、`gov_bgt_eco_code_name`、`dep_bgt_eco_code_name` -> 科目组合字段
- `payee_acct_no`、`payee_acct_bank_name`、`payee_acct_name` -> 收款人信息
- `create_time`、`print_time`、`print_num`、`use_des` -> 申请日期、打印日期、打印次数、用途

样本中存在负数退款金额，`pay_refund_amount` 必须允许负数。

## 凭证生成查询录制

第二个录制文件进入的是：

`会计核算 -> 凭证管理 -> 凭证生成`

它没有捕获到 Excel 导出弹窗，而是捕获到待生成凭证的查询链路：

```text
GET/POST /gld-account-server/bill/getBillMapPageTransact?billTypeID=3&billStatus=0&startDate=2026-06-01&endDate=2026-06-20&page=1&rows=50&menuid=a5c71d37157b4b2e9d68a701caf0e6e9&menu_parameter=1
```

请求体为 `{}`，返回 `totalRows=26`，首条数据包含 `bill_no`、`money`、`summary`、`agency_code`、`dep_pro_name`、`fund_type_code`、`exp_func_code`、`exp_eco_code`、`gov_exp_eco_code`、`hold_s1`、`hold_s2` 等字段。

进入该页面前还会加载：

- `/gld-account-server/billType/getBillTypeFilterList`
- `/gld-account-server/voucherType/getVoucherTypeList`
- `/gld-account-server/generateOption/getGenerateOption`，请求体 `billTypeId=3`
- `/gld-account-server/billField/getBillTypeFieldList`，请求体 `bill_type_id=3`

这条链路更像后续“入账通知书/支付单据 -> 会计凭证生成前校验”的数据源，不属于本次两张 Excel staging 表，但后续可作为对账或生成凭证前置检查接入。
