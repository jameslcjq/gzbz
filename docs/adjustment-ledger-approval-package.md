# C/D 持久台账及 B 核心规则批准包（待批准，未迁移）

基线：04b5d71；A 实施提交 e9ffac2，复核修补另行提交。本文只设计，尚未在应用初始化中增加任何表或迁移，也没有修改真实数据库。

## 请求批准的三组决策

1. **结构与写入安全**：新增下述7张同步业务表和1张本机路径表；登记同步、schemaVersion 4→5；扩展恢复/重建保全及显式记账节点绑定。一个单位只指定一个记账节点，另一节点可查看/重出核对文件；移交需双方完成同步且无未决执行，不能离线抢占。应用、补扣占用、审计、报表失效同一事务。既有三张工资表、历史表与永久推送账本不改字段。
2. **公共接口与核心输出**：批准下述B/C/D接口与年度接口持久化语义；批准只读逐月历史计算、账本生成一次性补扣输出以及“支出一”输出通道和非空判定；不把负数写到正常工资同名字段。执行确认与数据恢复核验要求 payroll.manage。不批准自动定时写入、生产数据修复、部署或远程推送。
3. **金额和身份口径**：批准下述明确建议的计算契约，或逐项给出替代口径。实际样例不足时不声称与最终VBS端到端等价；不凭文件名/费率猜个人金额、养老身份或历史适用区间。该组涉及维护规则中的核心计算/导入判定，批准前仅保留原始字段检查器。

依据：AGENTS.md 人工确认条件及 docs/maintenance-rules.md §3.2；超过5个业务文件、公共API、工资写入、数据库结构和核心同步/备份组件均在本包内显式列出。用户已批准的A会话门槛不等于批准本包。

## 现有能力与复用边界

| 现有对象 | 已核实结构/语义 | 复用方式 |
| --- | --- | --- |
| operation_batches / record_change_logs / file_operation_logs | 已同步；前后值JSON及操作批次；记录对象以快照sync_uid跨机定位 | 复用 createOperationBatch、logRecordSnapshots，在统一事务内写审计。不是业务余额或永久判重主表 |
| loggedFieldUpdates.ts | 自带事务，支持原值匹配及有条件撤销 | 复用思路，不嵌套调用已有开事务方法；新增接收现有事务连接的内部编排，仍保留原调用方语义 |
| monthly_payroll_backpay_push_ledger | id/year/month/kind/row_key/outcome/file_name/message/created_at；成功或unknown永久留存，只有普通索引 | 原样保留和读取，继续阻止平台累加重复上传；不把success当实际扣款，也不靠此表推算历史险种余额 |
| history_salary_periods / records | 已有封存、本地主本来源及整月因果同步 | 只读历史证据；缺月/缺字段阻断，不回填0、不改历史 |
| temporary_payroll_* | 独立月度工资/缴费、单独输出和本机路径；记录有 insurance_only | 只读身份参考，不能仅凭未匹配判临时。新核定可保存 temporary/unresolved 行并独立导出；首版不覆盖临时工资主表 |
| syncTableRegistry / syncEngine | 基线、增量、外键按sync_uid转换、冲突、版本检查 | 新表纳入；不能默认把账本冲突当最后写入获胜。新增业务事务组完整性核验和冲突阻断 |
| backup.ts / restoreMarker.ts | 整库备份；恢复后userData标记不随备份回退，补发安全门槛已有 | 扩展调整写入门槛；旧备份无新账本时不能判定“从未补扣” |

当前正常工资公式：代扣=五险一金+补扣工资+支出一/二/三，实发=应发−代扣。故在正常工资支出一写−300会使实发增加300，与补扣相反。补发24列模板的支出一在索引23；现有 hasBackpayAdjustments 只检查5/6/7/8/9/17/18，必须经批准增加23，并验证相关汇总及平台输出。只有社保补扣的行必须保留。

## 准确拟建表与字段

以下为拟实施结构，不是运行脚本。缩写：I=INTEGER、T=TEXT。所有表统一 `id I PRIMARY KEY AUTOINCREMENT`；7张同步表统一 `sync_uid T NOT NULL UNIQUE`（由应用产生UUID）和 `created_at T NOT NULL`。金额均为整数分，拒绝超出JS安全整数；时间只用于显示，不作同步因果优先级。除明确写NULL者外，以下字段均NOT NULL；JSON必须有效并有固定schema_version，不能存机器路径或仅存人名来判重。

### 1. payroll_adjustment_runs（sync，预览版本/应用回执）

`adjustment_key T, preview_version I CHECK(>0), source_kind T CHECK IN('annual','assessment'), unit_key T, data_source_mode T CHECK IN('integrated','salary-workbook'), base_year I NULL, effective_start T, effective_end T, execution_year I, execution_month I CHECK BETWEEN 1 AND 12, action_scope T CHECK IN('normal','arrears','both'), rules_version T, rules_json T, source_manifest_json T, scope_json T, target_snapshot_hash T, payload_hash T, state T CHECK IN('draft','exported','applied','invalid','reversed','superseded'), supersedes_run_id I NULL REFERENCES payroll_adjustment_runs(id) ON DELETE RESTRICT, authority_epoch I, operation_batch_id I NULL REFERENCES operation_batches(id) ON DELETE RESTRICT, applied_at T NULL, updated_at T`。

唯一键 `(adjustment_key,preview_version)`。同一版本的计算/范围/输入快照不可修改；修改创建新版本。state只经合法状态转换改变。source_manifest_json保存文件内容hash、原文件名、表/行证据，不存绝对路径。applied返回原回执，不重新执行。旧A内存草稿不自动迁入，新版必须重新预览。

### 2. payroll_adjustment_rows（sync，当前/历史/临时逐项证据）

`run_id I REFERENCES payroll_adjustment_runs(id) ON DELETE RESTRICT, row_role T CHECK IN('current','history','temporary','unresolved'), person_key T, identity_text T, person_name T, employment_kind T CHECK IN('established','temporary','former','unresolved'), year I, month I CHECK BETWEEN 1 AND 12, insurance T CHECK IN('pension','annuity','medical','unemployment','housing'), scheme T, target_table T, target_row_sync_uid T DEFAULT '', batch_code T DEFAULT '', old_cents I NULL, new_cents I NULL, delta_cents I NULL, source_evidence_json T, target_before_json T, target_after_json T, block_reasons_json T`。

唯一键 `(run_id,row_role,person_key,year,month,insurance,target_row_sync_uid)`。person_key为规范化证件身份与单位组成的稳定业务键摘要，原证件另存受工资权限保护的identity_text；不把人名或机器整数行号当身份。当前目标存三表sync_uid；history行不绑定当前工资行。缺证据用NULL与阻断原因，不能用0。养老scheme明示机关事业/职工基本；禁止同人两个冲突来源相加。

### 3. payroll_insurance_obligations（sync，逐人逐月逐险种唯一义务）

`unit_key T, person_key T, year I, month I CHECK BETWEEN 1 AND 12, insurance T CHECK IN('pension','annuity','medical','unemployment'), current_standard_row_id I REFERENCES payroll_adjustment_rows(id) ON DELETE RESTRICT, revision I CHECK(>0), due_cents I, history_deducted_cents I, history_evidence_json T, history_evidence_hash T, opening_state T CHECK IN('unverified','verified','blocked'), updated_at T`。

唯一键 `(unit_key,person_key,year,month,insurance)`，**不包含文件hash或标准修订版本**。新核定金额修订同一义务，保留原标准关联事件；不能形成一笔可叠加新债。外部旧总额不能自动分摊，opening_state未verified前不安排。

### 4. payroll_insurance_allocations（sync，一次性补扣占用）

`obligation_id I REFERENCES payroll_insurance_obligations(id) ON DELETE RESTRICT, run_id I REFERENCES payroll_adjustment_runs(id) ON DELETE RESTRICT, execution_year I, execution_month I CHECK BETWEEN 1 AND 12, amount_cents I CHECK(<>0), expected_obligation_revision I, status T CHECK IN('scheduled','file-exported','push-unknown','push-confirmed','executed','cancelled','reversed'), output_row_key T, version I CHECK(>0), authority_epoch I, executed_at T NULL, updated_at T`。

唯一键 `(run_id,obligation_id)`；索引 `(obligation_id,status)`、`(execution_year,execution_month,status)`、`output_row_key`。一义务可有已执行旧分次和新的合法剩余额度，不能用“唯一一个安排”误禁修订。同人净额抵销获批时，allocation保留每项有符号数：+20和−5保存两行，输出净补扣15（支出一−15）；负行表示本次占用的抵销额度，不是另行自动退款。同人同run同执行期整组的净额必须>0，执行、取消和冲正整组原子完成，禁止只确认正行或重复使用负行抵销额度。事务中按revision CAS核验余额、插入占用并推进义务revision。所有pending/unknown/confirmed未执行状态占用额度；cancelled释放；executed归入已完成并释放pending占用，不能两边同时扣减。

### 5. payroll_adjustment_events（sync，永久追加事件）

`event_key T UNIQUE, authority_id I NULL REFERENCES payroll_adjustment_authorities(id) ON DELETE RESTRICT, run_id I NULL REFERENCES payroll_adjustment_runs(id) ON DELETE RESTRICT, obligation_id I NULL REFERENCES payroll_insurance_obligations(id) ON DELETE RESTRICT, allocation_id I NULL REFERENCES payroll_insurance_allocations(id) ON DELETE RESTRICT, event_type T CHECK IN('apply','standard-revision','external-completed','schedule','export','push-result','execute-confirmed','cancel','reverse','restore-verified','authority-transfer'), net_deducted_cents I DEFAULT 0, included_in_history I CHECK IN(0,1), evidence_json T, reverses_event_id I NULL REFERENCES payroll_adjustment_events(id) ON DELETE RESTRICT, actor_key T, authority_epoch I`。

CHECK至少一个run/obligation/allocation/authority非NULL。外部追加补扣为正、已退回为负；included_in_history=1不再抵减。事件只追加，撤销/冲正关联原event，不删除。event_key为操作幂等键，不用时间戳。source归属不清的总额只进未核实资料，不创建external-completed余额事件。

### 6. payroll_adjustment_outputs（sync，可重出文件快照）

`run_id I REFERENCES payroll_adjustment_runs(id) ON DELETE RESTRICT, kind T CHECK IN('review','social-declaration','housing-declaration','temporary-review','backpay','receipt'), generation I CHECK(>0), content_hash T, snapshot_json T, file_name T, state T CHECK IN('ready','outdated'), output_business_key T UNIQUE`。

唯一键 `(run_id,kind,generation)`。snapshot_json存完整可重出内容及渲染规则版本，不依赖本机原文件；跨机缺原文件时只准重出快照，不准改变输入计算。backpay输出只在已建立唯一allocation后生成，preview review不是补发指令。

### 7. payroll_adjustment_authorities（sync，单位记账权）

`unit_key T UNIQUE, owner_node_id T, epoch I CHECK(>0), state T CHECK IN('active','blocked','transfer-pending'), activation_evidence_json T, updated_at T`。

owner_node_id采用既有sync_nodes.node_id（其本机身份不作为外键同步）。授权依据另保存在userData下 `adjustment-authority.json`，记录unit_key/epoch/node_id与恢复核验标识；不随备份复制。未激活、恢复过、两端冲突、同步未完成、过期epoch一律禁写。新机不能因恢复到一条active业务行就获得记账权。此本机新文件及恢复钩子属于本包的路径/安全变更，不静默实施。

### 8. payroll_adjustment_local_files（local，仅机器定位）

`id I PRIMARY KEY AUTOINCREMENT, run_sync_uid T, output_sync_uid T DEFAULT '', role T CHECK IN('source','output'), absolute_path T, content_hash T, verified_at T, UNIQUE(run_sync_uid,output_sync_uid,role,absolute_path)`。

无跨机整数FK。只缓存本机位置，不是业务防重凭据；删除或恢复失败只影响打开文件，不能使应用状态变回未执行。不得把身份证加进路径。

## 同步、备份、恢复和并发

- 所有业务外键使用声明FK，本地id仅作SQL关联；沿用syncEngine已有 `resolveForeignReferences` / 接收映射，把FK通过父记录sync_uid传输。动态工资目标用target_row_sync_uid，不能拿另一机record_id更新。
- 新表必须参与 ensureSyncSchema、触发器、基线和增量；schemaVersion由4升5，协议仍3（无载荷格式变化）。正式发布再通过npm递增应用版本，双机同版；本批准不包含实际发布。
- 不在新业务表内保存本机路径；local_files登记local。全量备份包含数据库和现有数据输出根，无需另造业务目录；输出快照同步，原始工资/核定文件不随同步包自动传输。
- **单个SQLite唯一键不能解决离线双写。** 普通同步按行，亦不能证明跨表业务事务已完整到达。首版只允许authorities指定节点记账；其他节点只读/预览。同步后有缺父子记录、业务payload hash不符、义务/占用或authority冲突时禁止安排/执行，必须完成整组对账。不得用最后写入覆盖冲突。
- 恢复旧备份、重建同步、清空历史/普通报账记录时均保留新台账。恢复标记在userData不能被旧库覆盖；恢复后authority置为本地不可用，先与另一端账本和外部执行凭证核对，再由管理员确认新的epoch。不能靠恢复旧库或重命名文件重新补扣。
- 永久事件、义务、占用和推送账本不提供物理删除IPC；同步接收对这些业务删除记录阻断/隔离，不悄悄重放。初始化重建只允许清理本机路径缓存，不清业务判重证据。若整个机器及userData也回滚/克隆，必须外部账本核对；没有外部证据就停写，不能承诺绝对恢复所有历史。
- R-GZ-20261014-11需新增专项验收：删除monthly_payroll_runs、恢复旧备份、基线重建、重复包/乱序增量、主节点转移、两个节点分叉，均不得重新占用或执行已处理/结果不明额度。

## 事务与执行状态

一次apply使用BEGIN IMMEDIATE：校验权限/authority/版本/范围/封存/原值/来源→取得或返回唯一run回执→CAS更新义务revision→插入allocation及事件→按原值更新当前正常扣款与合计→写operation_batches/record_change_logs→标本期报表失效（仅历史补扣也必须触发）→记录run applied→COMMIT。文件生成在事务之外；失败不能撤销已成功数据库操作，只重出文件。

状态严格区分：scheduled已占用；file-exported只有文件；push-confirmed只证明上传反馈，push-unknown保持占用并阻止普通取消；executed需管理员结合实际扣款依据确认。普通取消仅限未执行、未推送/无外部结果不明、当前期未封存且原目标仍为本次结果；后来编辑的工资不恢复旧值。已执行只能带证据追加冲正，不清台账。

正常四项与历史补扣分开。未执行当前月更新正常扣款后，不再把同一差额重复安排历史补扣。历史剩余=应扣−该月已扣−未含在该已扣中的已完成净追加补扣−未执行占用；已完成净追加为负代表退回。每项保存原证据，禁止历史工资和外部补扣两边重复减。

## B核心计算需要明确批准的契约

- 金额输入读明确个人金额列；含“应缴费额”但不明个人/单位时阻断。两列或多工作表相互矛盾不按顺序取首项。率只用于校验识别，不计算个人扣款，不用文件名兜底。
- 建议用十进制定点整数运算，允许最多6位小数输入，超过或格式不明则阻断；统一两位half-away-from-zero。示例±1.005→±1.01。VBS使用Double/Int，某些二进制边界可能不同，这是明确的精度契约，需样例确认，不宣称逐位复刻。
- 四个工资字段不变；公积金不从核定文件推断。养老按经确认身份选择机关事业或职工基本来源，不相加。同人同险同所属期相同金额去重，冲突阻断；不用姓名自动补证件匹配。
- 医疗输入必须标明excluded/included/separate/unknown：excluded仅加一次5；included不加；separate将明确基本医疗个人额与明确大病个人额合并，若大病非5需业务确认；unknown阻断。5是本次口径，不是普遍政策。负来源金额先进入异常核查，不当正常标准；负差额完整保留。
- 历史按实际逐人逐月标准/工资/已办证据，不做统一乘月数。建议同一人的已确认历史明细作有符号净额，分别展示正补扣总额、负退回参考、净额；净额>0才安排负支出一输出，净额<=0不自动安排补扣。绝不跨人抵销。**跨月抵销采用上述同人净额是新增业务决策，必须批准；未批准则只列逐月结果，不开放安排。**
- 临时人员必须有明确身份或人工分类依据。未匹配、离职、身份冲突各自保留，不能混入临时工资或正式补发。只有个人保险数据不补零覆盖临时完整工资和单位承担额。
- 补发支出一为负的出口沿用VBS契约，但正常工资支出一的正扣款公式不变；台账将正补扣纳入一次性扣款汇总，减少本期实发。已有补发行支出一非0则阻断，不直接覆盖或静默相加。新增index23通道、净额/凭证/报表失效需虚构+批准脱敏样例验收。

## 公共IPC及计划代码范围

新增 `insurance-assessment:inspect`（raw检查）、`:preview`（只读计算）、`payroll-adjustments:list/get/export/apply/revert`、`insurance-arrears:register-external/confirm-executed/reverse`、`payroll-adjustments:bind-authority/verify-after-restore`。list/get/inspect/preview要求payroll.view；export/apply/register-external要求payroll.edit；revert/confirm-executed/reverse/bind-authority/verify-after-restore要求payroll.manage。全部维持license检查，写/导出有审计，日志不带完整身份证或金额明细。apply仅run稳定编号+version+幂等键，不接收写入金额；register-external/execute-confirm/reverse必须有明确证据引用和原因。

现有 `social-base:*` 保持A调用方式，编号改为持久run编号，跨重启重试可查询原回执；跨机重出文件后还必须重新核验原值，不能因另一机曾导出直接放行。

计划触及：新 `db/payrollAdjustmentSchema.ts`、`services/payroll-adjustments/*`、只读检查器的后续解析服务、`shared/types.ts`及新规则类型、年度页面/核定页面/记录组件、`adjustmentIpc.ts`/preload/ipcChannelPolicies；`connection.ts`、`syncTableRegistry.ts`、`shared/sync/protocol.ts`、`syncEngine.ts`（台账冲突/事务组和删除保全）、`backup.ts`/`restoreMarker.ts`（恢复门槛）、`monthlyPayroll.ts`/DataLoaders/Runs、`backpayAdjustmentRows.ts`、`salaryPushPreparation.ts`、相关当前工资合计与一次性扣款汇总调用点、审计服务的事务复用接口。新增依赖不在此批准内；若需要额外文件或规则变更重新列明。

## 迁移、兼容与四层回滚

新增表为空，不从旧审计/推送记录猜历史险种分摊。现有生产表不ALTER，不改历史金额；老A回执不导入。初始化迁移在独占启动阶段一笔事务创建新表/索引并登记schema5；失败整体回滚，空表创建不扫描历史大表。应用前先核对旧VBS/人工办理资料，opening_state默认unverified。

旧客户端因schema/app版本不一致不能同步；不允许旧版在升级库上继续写入。**两机同步新账本后schema回滚按项目规则视为不可逆**。不提供DROP TABLE脚本作为“回滚”。代码回滚须保留识别新表的兼容保护并禁用新写入口；数据回滚采取补偿事件，不能恢复一个旧库就当未执行；配置保留rules_json和authority epoch，不覆盖旧规则；发布回滚用新递增版本双机部署，另行授权。迁移前备份，不用删除台账换取兼容。

批准后的必要演练：空/旧库迁移、失败事务回滚、双机基线/增量/冲突/外键映射、旧备份恢复停写、仅社保补扣输出、正负方向、已执行/unknown取消拦截、跨月标准缺失、原值冲突撤销、DB成功而导出失败重试。全部在隔离SQLite和临时Excel，演练通过后才讨论生产升级。
