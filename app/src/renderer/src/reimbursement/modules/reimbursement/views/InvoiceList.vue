<template>
  <div class="invoice-page">
    <!-- 顶部工具栏 -->
    <div class="watch-bar">
      <div class="watch-info">
        <el-button size="small" type="success" @click="showAddDialog">新增发票</el-button>
      </div>
      <div class="page-tips-slot">
        <PageTipsButton tip-key="reimbursement.invoice" />
      </div>
      <div class="watch-actions">
        <el-input v-model="searchForm.keyword" placeholder="发票号/销方/收款人" clearable style="width: 200px" size="small" @keyup.enter="handleSearch" />
        <el-button size="small" type="primary" @click="handleSearch">搜索</el-button>
        <el-button size="small" @click="fetchData">刷新</el-button>
        <el-badge :value="mobilePendingItems.length" :hidden="mobilePendingItems.length === 0" type="danger">
          <el-button size="small" :loading="mobileSyncLoading" @click="syncMobileInvoices(false)">同步扫码发票</el-button>
        </el-badge>
        <el-tooltip content="电脑重装丢失数据后，从云端找回历史扫码发票；本地已有的发票按发票号跳过，不会改动" placement="bottom">
          <el-button size="small" :loading="mobileRecoverLoading" @click="recoverMobileInvoices">从云端恢复</el-button>
        </el-tooltip>
        <el-button size="small" :icon="User" @click="openMobileAccountDialog">扫码账号</el-button>
        <el-button size="small" @click="resetSearch">重置</el-button>
      </div>
    </div>

    <!-- 待入库队列 -->
    <div v-if="pendingQueueCount > 0" class="pending-section">
      <div class="pending-header">
        <div class="pending-header-left">
          <el-checkbox
            v-if="pendingFiles.length > 0"
            :model-value="pendingAllSelected"
            :indeterminate="pendingSomeSelected"
            @change="togglePendingSelectAll"
          >全选</el-checkbox>
          <span>待入库 ({{ pendingQueueCount }})</span>
          <span class="pending-stat">
            已识别: {{ pendingFiles.filter(f => f.parsedData).length }}
            | 未识别: {{ pendingFiles.filter(f => !f.parsedData).length }}
            <template v-if="mobilePendingItems.length > 0"> | 扫码异常: {{ mobilePendingItems.length }}</template>
          </span>
        </div>
        <div class="pending-header-actions">
          <el-button size="small" :loading="mobileSyncLoading" @click="syncMobileInvoices(false)">同步扫码发票</el-button>
          <el-button v-if="pendingSelected.size > 0" size="small" type="danger" @click="batchDeletePending">删除已选 ({{ pendingSelected.size }})</el-button>
        </div>
      </div>
      <div v-if="procProgress.total > 0" class="ocr-progress">
        <span class="ocr-progress-label">
          后台识别中 {{ procProgress.done }}/{{ procProgress.total }}
          <span v-if="procProgress.currentName" class="ocr-progress-hint">（当前：{{ procProgress.currentName }}）</span>
        </span>
        <el-progress
          :percentage="procProgress.total > 0 ? Math.round(procProgress.done * 100 / procProgress.total) : 0"
          :stroke-width="6"
          :show-text="false"
        />
      </div>
      <div class="pending-list">
        <div v-for="file in pendingFiles" :key="file.path" class="pending-item">
          <el-checkbox :model-value="pendingSelected.has(file.path)" size="small" @change="(val: unknown) => togglePendingSelect(file.path, Boolean(val))" />
          <el-icon><Document /></el-icon>
          <span class="pending-name">{{ file.name }}</span>
          <el-tag v-if="file.missing" type="info" size="small" effect="plain">源文件已删除</el-tag>
          <el-tooltip v-if="file.parse_detail" :content="plainParseDetail(file.parse_detail)" placement="top">
            <el-tag :type="file.parse_type || 'warning'" size="small" effect="plain">
              {{ file.parse_reason || '待手工处理' }}
            </el-tag>
          </el-tooltip>
          <el-tag v-else-if="file.parse_reason" :type="file.parse_type || 'warning'" size="small" effect="plain">
            {{ file.parse_reason }}
          </el-tag>
          <span class="pending-size">{{ formatSize(file.size) }}</span>
          <el-button size="small" type="primary" link :disabled="file.missing" @click="processFile(file)">处理</el-button>
          <el-button size="small" type="warning" link @click="showParseDetail(file)">详情</el-button>
          <el-button size="small" type="info" link :disabled="file.missing" @click="previewFile(file.path)">预览</el-button>
          <el-button size="small" type="danger" link @click="deletePendingFile(file)">删除</el-button>
        </div>

        <MobileCaptureQueue
          :items="mobilePendingItems"
          :importing-id="mobileImportingId"
          :uploading-id="mobileUploadingId"
          @import="importMobileItem"
          @ignore="ignoreMobileItem"
          @payee-change="handleMobilePayeeChange"
          @upload-attachment="uploadMobileAttachment"
        />
      </div>
    </div>

    <el-dialog v-model="parseDetailVisible" :title="parseDetailTitle" width="1000px" class="parse-detail-dialog">
      <!-- 加载中 -->
      <div v-if="parseDetailLoading" class="parse-detail-loading">
        <el-icon class="is-loading"><Loading /></el-icon>
        <span>正在识别中... (QR / PDF / OFD)</span>
      </div>

      <!-- 识别步骤状态 -->
      <div v-else-if="ocrStepsView.steps.length" class="ocr-steps-section">
        <div class="ocr-steps-header">
          <span><b>识别链路</b></span>
          <el-tag v-if="ocrStepsView.classification?.ocrLevel" size="small">
            最终层级: {{ ocrStepsView.classification.ocrLevel }}
          </el-tag>
          <el-tag v-if="ocrStepsView.classification?.importStatus" size="small" type="info">
            状态: {{ ocrStepsView.classification.importStatus }}
          </el-tag>
          <el-tag v-if="ocrStepsView.classification?.amountSource" size="small" :type="amountSourceTagType(ocrStepsView.classification.amountSource)">
            金额来源: {{ amountSourceLabel(ocrStepsView.classification.amountSource) }}
          </el-tag>
          <el-tag v-if="ocrStepsView.classification?.payeeMatchStatus" size="small" type="warning">
            收款人匹配: {{ ocrStepsView.classification.payeeMatchStatus }}
          </el-tag>
        </div>
        <div class="ocr-steps-flow">
          <div v-for="step in ocrStepsView.steps" :key="step.step" class="ocr-step-card" :class="`step-${step.status}`">
            <div class="step-name">{{ stepLabel(step.step) }}</div>
            <div class="step-status">{{ statusLabel(step.status) }}</div>
            <div v-if="step.engine" class="step-meta">引擎: {{ step.engine }}</div>
            <div v-if="step.confidence != null" class="step-meta">置信度: {{ (step.confidence * 100).toFixed(0) }}%</div>
            <div v-if="step.timeMs" class="step-meta">耗时: {{ step.timeMs }}ms</div>
            <div v-if="step.reason" class="step-reason">{{ step.reason }}</div>
            <div v-if="step.errors?.length" class="step-errors">{{ step.errors.join('；') }}</div>
          </div>
        </div>

        <!-- 字段级对比表 -->
        <div class="ocr-fields-compare">
          <div class="compare-header"><b>各源字段对比</b></div>
          <el-table :data="ocrStepsView.compareRows" size="small" border stripe max-height="400">
            <el-table-column prop="label" label="字段" width="120" fixed />
            <el-table-column prop="qr" label="QR码" min-width="120">
              <template #default="{ row }">
                <span :class="row.classes?.qr">{{ row.qr || '—' }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="pdfOfd" label="PDF/OFD" min-width="120">
              <template #default="{ row }">
                <span :class="row.classes?.pdfOfd">{{ row.pdfOfd || '—' }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="final" label="最终采用" min-width="140">
              <template #default="{ row }">
                <span class="final-value">{{ row.final || '—' }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <!-- 旧的纯文本详情（兼容） -->
      <div v-else class="parse-detail" style="white-space: pre-wrap">{{ plainParseDetail(parseDetailContent) || '暂无识别详情' }}</div>
    </el-dialog>

    <!-- 疑似重复详情确认对话框 -->
    <el-dialog v-model="dupDialogVisible" title="疑似重复发票 - 请人工核对" width="760px" class="dup-dialog">
      <div class="dup-detail-info">
        <p>
          <b>当前发票 #{{ dupInfo.current?.id }}：</b>
          {{ dupInfo.current?.payee_name || '未知收款人' }}
          ｜ {{ dupInfo.current?.invoice_date || '无开票日期' }}
          ｜ ¥{{ Number(dupInfo.current?.pay_amount || 0).toFixed(2) }}
          ｜ {{ dupInfo.current?.reimbursement_subject || '未选科目' }}
          <el-tag size="small" :type="dupInfo.amountLevel === '高风险' ? 'danger' : dupInfo.amountLevel === '中风险' ? 'warning' : 'info'">
            {{ dupInfo.amountLevel }}
          </el-tag>
        </p>
        <p class="dup-key-note">
          收款人、开票日期、金额三项完全一致才会提醒，记账科目不参与判断。
        </p>
        <el-table v-loading="dupMatchesLoading" :data="dupMatches" size="small" border max-height="260">
          <el-table-column label="记录" width="72">
            <template #default="{ row }">#{{ row.id }}</template>
          </el-table-column>
          <el-table-column label="状态" width="96">
            <template #default="{ row }">
              <!-- 撞上「已报销」意味着这笔钱已经付过一次，和撞上待报销完全不是一回事 -->
              <el-tag size="small" :type="row.status === '已报销' ? 'danger' : 'warning'">
                {{ row.status || '未知' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="报账批次" width="140">
            <template #default="{ row }">{{ row.batch_no || '—' }}</template>
          </el-table-column>
          <el-table-column label="报账日期" width="110">
            <template #default="{ row }">{{ row.reimbursement_date || '—' }}</template>
          </el-table-column>
          <el-table-column label="记账科目" width="110">
            <template #default="{ row }">{{ row.reimbursement_subject || '—' }}</template>
          </el-table-column>
          <el-table-column prop="summary" label="摘要" min-width="150" show-overflow-tooltip />
          <el-table-column label="发票号码" min-width="140" show-overflow-tooltip>
            <template #default="{ row }">{{ row.invoice_no || '（无）' }}</template>
          </el-table-column>
        </el-table>
        <!-- 三要素后来被改过（比如有人改了开票日期）时会查不到。说实话比空着好。 -->
        <p v-if="!dupMatchesLoading && !dupMatches.length" class="dup-key-note">
          按当前的收款人 / 开票日期 / 金额已经查不到匹配记录（标记指向 #{{ dupInfo.existingId }}）。
          多半是打上标记之后有人改过这三项之一，核对无误就可以消除标记。
        </p>
        <p v-if="dupMatchesHasArchived" class="dup-warn-strong">
          其中有<b>已报销</b>的记录：如果确实是同一张发票，这一次就是重复付款，请先核对原件。
        </p>
        <ul class="dup-actions-hint">
          <li>核对后确认<b>不是</b>重复 → 点「不是重复，消除标记」（会在备注里留一行核对留痕）</li>
          <li>确认<b>是</b>重复 → 点「关闭」，回列表删掉这张，或撤销对应报账批次</li>
        </ul>
      </div>
      <template #footer>
        <el-button @click="dupDialogVisible = false">关闭</el-button>
        <el-button type="primary" @click="confirmDupWarning">不是重复，消除标记</el-button>
      </template>
    </el-dialog>

    <!-- 批量操作栏 -->
    <div v-if="selectedRows.length > 0" class="batch-bar">
      <span>已选 {{ selectedRows.length }} 张，合计 ¥{{ selectedTotal }}</span>
      <el-button type="primary" size="small" :loading="reimbursePreparing" @click="handleBatchReimburse">执行报账</el-button>
      <el-popconfirm title="确定删除所选发票？文件将移入回收站" @confirm="handleBatchDelete">
        <template #reference>
          <el-button type="danger" size="small">批量删除</el-button>
        </template>
      </el-popconfirm>
    </div>

    <el-dialog
      v-model="reimburseDialogVisible"
      title="执行报账"
      width="1120px"
      class="reimburse-dialog"
      :close-on-click-modal="false"
    >
      <div v-if="!reimbursePackage" class="reimburse-package">
        <div class="reimburse-summary">
          <span>本次选择 {{ reimburseDraftRows.length }} 张</span>
          <b>合计 {{ formatCurrency(reimburseDraftTotal) }}</b>
          <span>报账日期</span>
          <el-date-picker
            v-model="reimburseDate"
            type="date"
            value-format="YYYY-MM-DD"
            size="small"
            style="width: 150px"
          />
        </div>
        <el-table :data="reimburseDraftRows" size="small" border max-height="480">
          <el-table-column label="序号" type="index" width="60" />
          <el-table-column prop="payeeName" label="收款人" min-width="180" show-overflow-tooltip />
          <el-table-column label="记账科目" min-width="220">
            <template #default="{ row }">
              <div class="draft-subject-cell">
                <el-select
                  v-model="row.reimbursementSubject"
                  filterable
                  placeholder="选择记账科目"
                  class="draft-subject-select"
                  @change="handleDraftSubjectChange(row, $event)"
                >
                  <el-option
                    v-for="s in draftSubjectOptions(row)"
                    :key="s.id"
                    :label="s.name"
                    :value="s.name"
                  />
                  <el-option
                    v-if="hasMoreSubjects"
                    :key="`more-${row.id}`"
                    :label="draftMoreSubjectLabel(row)"
                    :value="MORE_SUBJECT_VALUE"
                    class="subject-more-option"
                  >
                    <span>{{ draftMoreSubjectLabel(row) }}</span>
                  </el-option>
                </el-select>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="摘要" min-width="210">
            <template #default="{ row }">
              <el-input v-model="row.summary" placeholder="默认取科目摘要" />
            </template>
          </el-table-column>
          <el-table-column label="部门经济分类" min-width="150">
            <template #default="{ row }">
              <span>{{ row.deptEcoClass || '待科目带出' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="累计已报" width="115" align="right">
            <template #default="{ row }">{{ formatCurrency(row.reimbursedAmount) }}</template>
          </el-table-column>
          <el-table-column label="剩余可报" width="115" align="right">
            <template #default="{ row }">{{ formatCurrency(row.remainingAmount) }}</template>
          </el-table-column>
          <el-table-column label="本次报账金额" width="160" align="right">
            <template #default="{ row }">
              <el-input-number v-model="row.amount" :min="0.01" :max="row.remainingAmount" :precision="2" :controls="false" style="width: 135px" />
            </template>
          </el-table-column>
          <el-table-column label="收款账号" min-width="210" show-overflow-tooltip>
            <template #default="{ row }">
              <span v-if="row.payeeBank && row.payeeAccount">{{ row.payeeBank }} / {{ row.payeeAccount }}</span>
              <el-tag v-else type="warning" size="small">缺银行信息</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="70" fixed="right" align="center">
            <template #default="{ row }">
              <el-button link type="danger" size="small" @click.stop="removeReimburseDraftRow(row)">移除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
      <div v-else class="reimburse-package">
        <div class="reimburse-summary reimburse-no-print">
          <el-tag type="primary">批次 {{ reimbursePackage.batchNo }}</el-tag>
          <span>{{ reimbursePackage.date }}</span>
          <span>{{ reimbursePackage.count }} 张</span>
          <b>{{ formatCurrency(reimbursePackage.totalAmount) }}</b>
          <span class="reimburse-printer-label">报表打印机</span>
          <el-select
            v-model="reimbursementPrintSettings.reportPrinterName"
            :disabled="reimbursementPrinting"
            size="small"
            filterable
            clearable
            placeholder="报表打印机"
            class="reimburse-printer-select"
            @change="saveReimbursementPrinter('report')"
          >
            <el-option
              v-for="printer in printers"
              :key="printer.name"
              :label="printerLabel(printer)"
              :value="printer.name"
            />
          </el-select>
          <span class="reimburse-printer-label">票据打印机</span>
          <el-select
            v-model="reimbursementPrintSettings.voucherPrinterName"
            :disabled="reimbursementPrinting"
            size="small"
            filterable
            clearable
            placeholder="票据打印机"
            class="reimburse-printer-select"
            @change="saveReimbursementPrinter('voucher')"
          >
            <el-option
              v-for="printer in printers"
              :key="printer.name"
              :label="printerLabel(printer)"
              :value="printer.name"
            />
          </el-select>
          <el-button size="small" @click="printCurrentReimbursementTab">打印当前表（{{ currentPrintPrinterLabel }}）</el-button>
          <el-button size="small" type="success" @click="openGeneratedFile(reimbursePackage.importPath)">打开导入用表</el-button>
          <ReimbursementPrintControls :tab="reimburseActiveTab" />
        </div>

        <el-tabs v-model="reimburseActiveTab" class="reimburse-tabs" :before-leave="() => !reimbursementPrinting">
          <el-tab-pane label="报账明细" name="detail">
            <div v-reimbursement-print-preview="'detail'" data-print-tab="detail" class="reimburse-print-root" :class="{ 'a4-frame': reimbursementShowA4Frame }" :style="reimbursementReportPrintStyle">
              <section class="print-sheet">
                <h2>{{ reimbursePackage.unitName }}{{ reimbursePrintMonth }}月份报账明细表</h2>
                <table class="print-table detail-print-table">
                  <thead>
                    <tr>
                      <th>序号</th>
                      <th>收款人</th>
                      <th>记账科目</th>
                      <th>金额</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in reimbursePackage.detailRows" :key="row.id">
                      <td>{{ row.seq }}</td>
                      <td>{{ row.payeeName }}</td>
                      <td>{{ row.reimbursementSubject }}</td>
                      <td class="money">{{ formatAmount(row.amount) }}</td>
                    </tr>
                    <tr class="report-total-row">
                      <td colspan="3"><b>合计</b></td>
                      <td class="money"><b>{{ formatAmount(reimbursePackage.totalAmount) }}</b></td>
                    </tr>
                  </tbody>
                </table>
              </section>
            </div>
          </el-tab-pane>

          <el-tab-pane label="报销凭证" name="voucher">
            <div data-print-tab="voucher" class="reimburse-print-root voucher-print-root" :style="reimbursementVoucherPrintStyle">
              <section class="print-sheet voucher-print-sheet">
                <div
                  class="voucher-template-sheet"
                  :style="{ backgroundImage: `url(${voucherTemplateBackgroundUrl})` }"
                >
                  <span
                    v-for="item in reimbursementVoucherTemplateItems"
                    :key="item.id"
                    class="voucher-template-field"
                    :class="{ 'voucher-template-field-multiline': item.multiline }"
                    :style="voucherTemplateItemStyle(item)"
                  >
                    {{ formatVoucherTemplateItem(item) }}
                  </span>
                </div>
              </section>
            </div>
          </el-tab-pane>

          <el-tab-pane label="导入用" name="import">
            <div v-reimbursement-print-preview="'import'" data-print-tab="import" class="reimburse-print-root" :class="{ 'a4-frame': reimbursementShowA4Frame }" :style="reimbursementImportPrintStyle">
              <section class="print-sheet">
                <h2>导入用电子表格</h2>
                <table class="print-table import-print-table">
                  <thead>
                    <tr>
                      <th v-for="header in reimbursePackage.importHeaders" :key="header">{{ header }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, rowIndex) in reimbursePackage.importRows" :key="rowIndex">
                      <td v-for="header in reimbursePackage.importHeaders" :key="header">
                        {{ formatImportCell(row, header) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </section>
            </div>
          </el-tab-pane>
        </el-tabs>
      </div>
      <template #footer>
        <el-button @click="reimburseDialogVisible = false">取消</el-button>
        <el-button v-if="!reimbursePackage" type="primary" :loading="reimbursePreparing" @click="generateReimbursementPackage">
          生成报账表
        </el-button>
        <el-button v-if="reimbursePackage" @click="printCurrentReimbursementTab">打印当前表（{{ currentPrintPrinterLabel }}）</el-button>
        <el-button v-if="reimbursePackage" type="success" @click="openGeneratedFile(reimbursePackage?.importPath)">打开导入表</el-button>
        <el-button v-if="reimbursePackage" type="primary" :loading="reimburseSubmitting" @click="confirmBatchReimburse">
          确认已生成并入库
        </el-button>
      </template>
    </el-dialog>

    <!-- 发票列表 -->
    <el-table ref="tableRef" :data="tableData" border style="width: 100%" :height="tableHeight" :row-class-name="rowClassName" @row-dblclick="handleRowEdit" @selection-change="handleSelectionChange" size="small">
      <el-table-column type="selection" width="40" />
      <el-table-column prop="payee_name" label="实际收款人" min-width="140" show-overflow-tooltip sortable :sort-method="sortByActualPayee">
        <template #default="{ row }">
          <span :class="{ 'payee-is-unit-warn': isPayeeIsUnit(row), 'missing-account-warn': isMissingAccount(row) }">
            {{ displayActualPayee(row) }}
            <el-tooltip v-if="isPayeeIsUnit(row)" content="收款人名称与本单位名称一致，请核实！" placement="top">
              <span class="payee-unit-icon">⚠️</span>
            </el-tooltip>
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="seller_name" label="原收款人/销方" min-width="160" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="{ 'advance-original-payee': row.payee_type === 'advance' }">{{ row.seller_name || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="收款类型" width="100" align="center">
        <template #default="{ row }">
          <div class="payee-type-cell">
            <el-tag size="small" :type="row.payee_type === 'advance' ? 'warning' : 'info'">
              {{ row.payee_type === 'advance' ? '个人垫付' : '直接支付' }}
            </el-tag>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="标记" width="72" align="center">
        <template #default="{ row }">
          <el-tooltip v-if="row.dup_warning_id" :content="dupWarningText(row)" placement="top">
            <span :class="dupWarningClass(row)" style="cursor:pointer" @click="showDupDetail(row)">⚠</span>
          </el-tooltip>
          <!-- 没有开票日期 = 查重三要素缺一 = 这张票不参与重复检查。
               标出来是为了让盲区看得见：不标的话，它和「已经查过、没有重复」长得一样。 -->
          <el-tooltip v-if="!hasInvoiceDedupCover(row.invoice_date)" placement="top"
            content="这张发票没有开票日期，不参与重复报账检查。补上开票日期后即可恢复检查。">
            <span class="dup-nocover">无日期</span>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column prop="payee_bank" label="实际收款人开户行" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="{ 'field-mismatch-warn': isBankMismatch(row) }">{{ row.payee_bank || (isMissingAccount(row) ? '— 无 —' : '') }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="payee_account" label="实际收款人账号" min-width="160" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="{ 'field-mismatch-warn': isBankMismatch(row), 'missing-account-warn': isMissingAccount(row) }">{{ row.payee_account || (isMissingAccount(row) ? '— 缺账号 —' : '') }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="reimbursement_subject" label="记账科目" min-width="120" show-overflow-tooltip sortable :sort-method="zhSortBy('reimbursement_subject')" />
      <el-table-column label="累计已报" width="120" align="right">
        <template #default="{ row }">{{ formatCurrency(row.reimbursed_amount || 0) }}</template>
      </el-table-column>
      <el-table-column label="剩余可报" width="120" align="right">
        <template #default="{ row }">{{ formatCurrency(row.remaining_amount ?? row.pay_amount ?? row.total_amount ?? 0) }}</template>
      </el-table-column>
      <el-table-column prop="pay_amount" label="支付总额" width="120" align="right" sortable :sort-method="numSortBy('pay_amount')">
        <template #default="{ row }">
          <span :class="{ 'amount-need-check': isAmountNeedCheck(row) }">
            {{ row.pay_amount != null ? `¥${Number(row.pay_amount).toFixed(2)}` : '' }}
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="summary" label="摘要" min-width="160" show-overflow-tooltip sortable :sort-method="zhSortBy('summary')" />
      <el-table-column prop="remark" label="发票内容" min-width="160" show-overflow-tooltip />
      <el-table-column prop="notes" label="备注" min-width="150" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="{ 'field-mismatch-warn': isBankMismatch(row) }">{{ row.notes }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <div class="row-actions">
            <el-button link type="primary" size="small" @click="handleRowEdit(row)">编辑</el-button>
            <el-button link type="success" size="small" @click="attachInvoiceFile(row)">{{ row.file_path ? '重传图片' : '补传图片' }}</el-button>
            <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
          </div>
        </template>
      </el-table-column>
    </el-table>

    <!-- 新增/编辑对话框 -->
    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑发票' : '新增发票'" :width="dialogWidth" :close-on-click-modal="false" class="invoice-dialog">
      <template #header="{ titleId, titleClass }">
        <div class="dialog-header">
          <span :id="titleId" :class="titleClass">{{ editingId ? '编辑发票' : '新增发票' }}</span>
          <el-button v-if="!editingId && !pendingSourcePath && !currentFilePath && form.payee_type !== 'advance'" link type="primary" @click="batchEntryVisible = true">批量录入模式</el-button>
          <el-button link type="primary" size="small" @click="togglePreview">
            <el-icon><Document /></el-icon>&nbsp;{{ showPreview ? '隐藏预览' : '显示预览' }}
          </el-button>
          <el-button v-if="currentFilePath" link size="small" @click="openExternalPreview">外部打开</el-button>
        </div>
      </template>
      <div class="dialog-body" :class="{ 'with-preview': showPreview && currentFilePath }">
      <div v-if="showPreview && currentFilePath" class="preview-pane">
        <div v-if="previewKind === 'image'" class="preview-rotate-bar">
          <el-button size="small" circle @click="rotateImage(-90)" title="逆时针旋转90°">↺</el-button>
          <el-button size="small" circle @click="rotateImage(90)" title="顺时针旋转90°">↻</el-button>
          <el-button size="small" @click="rotateImage(0, true)" title="复位">复位</el-button>
          <span class="rotate-angle">{{ imageRotation }}°</span>
        </div>
        <iframe v-if="previewKind === 'pdf'" :src="previewUrl" class="preview-frame" />
        <div v-else-if="previewKind === 'image'" class="preview-image-wrap">
          <img :src="previewUrl" class="preview-image" :style="{ transform: `rotate(${imageRotation}deg)` }" />
        </div>
        <div v-else class="preview-fallback">
          <el-empty :description="`${previewKind === 'ofd' ? 'OFD' : '该类型'} 文件暂不支持内置预览`">
            <el-button type="primary" @click="openExternalPreview">用系统默认程序打开</el-button>
          </el-empty>
        </div>
      </div>
      <el-form :model="form" label-width="100px" class="invoice-form" size="small">
        <el-alert v-if="parseMismatchRows.length" title="解析结果存在冲突，请核对红框字段" type="warning" :closable="false" show-icon class="mismatch-alert">
          <div class="mismatch-list">
            <div v-for="item in parseMismatchRows" :key="item.field">
              <b>{{ item.label }}</b>：{{ item.values }}
            </div>
          </div>
        </el-alert>

        <!-- 核心字段：录入时只需要这些 -->
        <el-form-item label="收款类型">
          <el-radio-group v-model="form.payee_type" size="small" @change="handlePayeeTypeChange">
            <el-radio-button value="vendor">直接支付</el-radio-button>
            <el-radio-button value="advance">个人垫付</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <!-- 开票日期放在最前面：它是查重三要素里唯一需要看着票面抄的，
             录的时候第一眼就在票据右上角；而且第 4 层软查重
             （收款人 + 开票日期 + 金额）缺它就整个不查，见 invoiceDedup.ts。
             与批量录入同一套：敲 8 位数字，失焦规范成 YYYY-MM-DD。 -->
        <el-form-item label="开票日期" :class="{ 'conflict-field': isFieldConflict('invoice_date') }">
          <el-input
            v-model="form.invoice_date"
            inputmode="numeric"
            maxlength="10"
            placeholder="8 位数字，如 20260915；看不清可留空"
            @blur="formatInvoiceDateInput(); void checkFormDuplicate()"
          />
        </el-form-item>
        <!-- 录入当场的跨库提醒，和批量录入同一套：这时手里还捏着那张纸，
             翻出来核对最省事；等保存完回列表看 ⚠，人已经切走了。
             只提示、不拦保存——真是重复的话人自己会放弃这一张。 -->
        <el-form-item v-if="formDupHint" label=" ">
          <span :class="formDupHintArchived ? 'dup-hit-archived' : 'dup-hit'">{{ formDupHint }}</span>
        </el-form-item>
        <el-form-item v-if="form.payee_type === 'advance'" label="垫付人">
          <el-autocomplete
            v-model="form.reimburser_name"
            :fetch-suggestions="queryBankAccounts"
            value-key="payee_name"
            placeholder="实际垫付人/代付款"
            style="width: 100%"
            @select="handleReimburserSelect"
            @blur="handleReimburserBlur"
          />
        </el-form-item>
        <el-form-item v-if="form.payee_type === 'advance'" label="原收款人/销方">
          <el-input v-model="form.seller_name" placeholder="发票销方/原收款人" />
        </el-form-item>
        <el-form-item v-else label="收款人">
          <el-autocomplete
            v-model="form.payee_name"
            :fetch-suggestions="queryBankAccounts"
            value-key="payee_name"
            placeholder="输入收款人名称"
            style="width: 100%"
            @select="handlePayeeSelect"
            @blur="handlePayeeBlur(); void checkFormDuplicate()"
          />
        </el-form-item>
        <el-form-item :label="form.payee_type === 'advance' ? '垫付人开户行' : '收款人开户行'">
          <el-input v-model="form.payee_bank" placeholder="开户行" />
        </el-form-item>
        <el-form-item :label="form.payee_type === 'advance' ? '垫付人账号' : '收款人账号'">
          <el-input v-model="form.payee_account" placeholder="银行账号" />
        </el-form-item>
        <el-form-item label="记账科目">
          <el-select
            v-model="form.reimbursement_subject"
            filterable
            placeholder="选择科目"
            style="width: 100%"
            @change="handleSubjectChange"
          >
            <el-option v-for="s in formSubjectOptions" :key="s.id" :label="s.name" :value="s.name" />
            <el-option
              v-if="hasMoreSubjects"
              key="form-more-subjects"
              :label="formMoreSubjectLabel"
              :value="MORE_SUBJECT_VALUE"
              class="subject-more-option"
            >
              <span>{{ formMoreSubjectLabel }}</span>
            </el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="支付金额" :class="{ 'conflict-field': /\[金额需核对\]/.test(form.notes || '') }">
          <el-input-number v-model="form.pay_amount" :precision="2" :controls="false" style="width: 100%" @blur="void checkFormDuplicate()" />
        </el-form-item>
        <el-form-item label="摘要">
          <el-input v-model="form.summary" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.notes" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item label="发票内容">
          <el-input v-model="form.remark" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item v-if="form.ocr_raw" label="发票原始字段">
          <el-input v-model="form.ocr_raw" type="textarea" :rows="8" readonly style="font-family: monospace; font-size: 12px;" />
        </el-form-item>

        <!-- 完整发票信息（默认折叠） -->
        <el-divider content-position="left">
          <el-link :underline="false" @click="showFullForm = !showFullForm">
            完整发票信息 {{ showFullForm ? '▲' : '▼' }}
          </el-link>
        </el-divider>
        <template v-if="showFullForm">
          <el-row :gutter="16">
            <el-col :span="8">
              <el-form-item label="发票号码" :class="{ 'conflict-field': isFieldConflict('invoice_no') }">
                <el-input v-model="form.invoice_no" placeholder="必填" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="发票代码" :class="{ 'conflict-field': isFieldConflict('invoice_code') }">
                <el-input v-model="form.invoice_code" placeholder="全电票可空" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="8">
              <el-form-item label="价税合计" :class="{ 'conflict-field': isFieldConflict('total_amount') }">
                <el-input-number v-model="form.total_amount" :precision="2" :controls="false" style="width: 100%" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="不含税额" :class="{ 'conflict-field': isFieldConflict('amount') }">
                <el-input-number v-model="form.amount" :precision="2" :controls="false" style="width: 100%" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="税额" :class="{ 'conflict-field': isFieldConflict('tax_amount') }">
                <el-input-number v-model="form.tax_amount" :precision="2" :controls="false" style="width: 100%" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="8">
              <el-form-item label="校验码" :class="{ 'conflict-field': isFieldConflict('check_code') }">
                <el-input v-model="form.check_code" placeholder="后6位" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="发票类型" :class="{ 'conflict-field': isFieldConflict('invoice_type') }">
                <el-select v-model="form.invoice_type" style="width: 100%">
                  <el-option label="普通发票" value="普通发票" />
                  <el-option label="专用发票" value="专用发票" />
                  <el-option label="全电发票" value="全电发票" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="大写金额">
                <el-input v-model="form.total_amount_cn" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="购方名称" :class="{ 'conflict-field': isFieldConflict('buyer_name') }">
                <el-input v-model="form.buyer_name" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="购方税号" :class="{ 'conflict-field': isFieldConflict('buyer_tax_no') }">
                <el-input v-model="form.buyer_tax_no" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="销方名称" :class="{ 'conflict-field': isFieldConflict('seller_name') }">
                <el-input v-model="form.seller_name" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="销方税号" :class="{ 'conflict-field': isFieldConflict('seller_tax_no') }">
                <el-input v-model="form.seller_tax_no" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="开票人">
                <el-input v-model="form.drawer" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="8">
              <el-form-item label="预算项目">
                <el-input v-model="form.budget_project" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="政府经济分类">
                <el-input v-model="form.gov_eco_class" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="部门经济分类">
                <el-input v-model="form.dept_eco_class" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="8">
              <el-form-item label="指标来源">
                <el-input v-model="form.indicator_source" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="预算单位">
                <el-input v-model="form.budget_unit" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="学校">
                <el-input v-model="form.school" />
              </el-form-item>
            </el-col>
          </el-row>
        </template>
      </el-form>
      </div>
      <template #footer>
        <el-button :disabled="saving" @click="handleCancel">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSave()">保存</el-button>
        <el-button v-if="!editingId" type="success" :loading="saving" :disabled="saving" @click="handleSave(true)">保存并新增</el-button>
      </template>
    </el-dialog>

    <InvoiceBatchEntry v-model="batchEntryVisible" :subjects="subjectList" :initial="form" @saved="fetchData" />
    <el-dialog v-model="mobileAccountDialogVisible" title="扫码账号" width="860px" destroy-on-close>
      <div class="mobile-account-dialog">
        <div class="mobile-auth-banner">
          <span v-if="mobileAuthStatus.paired">
            当前配对财务账号：<b>{{ mobileAuthStatus.displayName || mobileAuthStatus.loginName }}</b>
            <template v-if="mobileAuthStatus.schoolName">（{{ mobileAuthStatus.schoolName }}）</template>
          </span>
          <span v-else class="mobile-auth-unpaired">
            尚未配对服务中台财务账号，无法读取扫码账号或同步手机发票
          </span>
          <div class="mobile-auth-banner-actions">
            <el-button size="small" type="primary" link @click="openMobileAuthDialog('accounts')">
              {{ mobileAuthStatus.paired ? '切换账号' : '立即登录配对' }}
            </el-button>
            <el-button v-if="mobileAuthStatus.paired" size="small" type="danger" link @click="logoutMobileAuth">
              退出配对
            </el-button>
          </div>
        </div>
        <el-form :model="mobileAccountForm" label-width="76px" class="mobile-account-form">
          <el-row :gutter="12">
            <el-col :span="8">
              <el-form-item label="手机号">
                <el-input v-model="mobileAccountForm.username" maxlength="11" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="姓名">
                <el-input v-model="mobileAccountForm.displayName" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="密码">
                <el-input v-model="mobileAccountForm.password" type="password" show-password placeholder="默认123456" />
              </el-form-item>
            </el-col>
          </el-row>
          <div class="mobile-account-actions">
            <el-button size="small" @click="resetMobileAccountForm">清空</el-button>
            <el-button size="small" type="primary" :loading="mobileAccountSaving" @click="saveMobileAccount">
              {{ mobileAccountForm.id ? '保存修改' : '新增账号' }}
            </el-button>
          </div>
        </el-form>

        <el-table
          v-loading="mobileAccountLoading"
          :data="mobileAccounts"
          border
          height="360"
          empty-text="暂无扫码账号"
        >
          <el-table-column prop="username" label="手机号" width="130" />
          <el-table-column prop="display_name" label="姓名" min-width="150" show-overflow-tooltip />
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag size="small" :type="isMobileAccountActive(row) ? 'success' : 'info'">
                {{ isMobileAccountActive(row) ? '启用' : '已解绑' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="capture_count" label="扫码数" width="90" align="right" />
          <el-table-column label="操作" width="230" fixed="right">
            <template #default="{ row }">
              <el-button size="small" link type="primary" @click="editMobileAccount(row)">编辑</el-button>
              <el-button size="small" link type="warning" @click="resetMobileAccountPassword(row)">重置密码</el-button>
              <el-button size="small" link type="danger" :disabled="!isMobileAccountActive(row)" @click="disableMobileAccount(row)">解绑</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </el-dialog>

    <el-dialog v-model="mobileAuthDialogVisible" title="服务中台财务账号配对" width="440px" destroy-on-close>
      <el-form :model="mobileAuthForm" label-width="84px" @submit.prevent="submitMobileAuthLogin">
        <el-form-item label="登录名/手机">
          <el-input v-model="mobileAuthForm.loginName" placeholder="请输入服务中台财务账号" autocomplete="username" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input
            v-model="mobileAuthForm.password"
            type="password"
            show-password
            placeholder="请输入登录密码"
            autocomplete="current-password"
            @keyup.enter="submitMobileAuthLogin"
          />
        </el-form-item>
        <div class="mobile-auth-tip">
          使用服务中台本校财务/发票账号登录；会话令牌仅加密保存在本机，有效期 30 天，不随两机同步。
        </div>
      </el-form>
      <template #footer>
        <div class="mobile-auth-footer">
          <el-button v-if="mobileAuthStatus.paired" type="danger" plain @click="logoutMobileAuth">退出配对</el-button>
          <div style="flex: 1" />
          <el-button @click="mobileAuthDialogVisible = false">取消</el-button>
          <el-button type="primary" :loading="mobileAuthSubmitting" @click="submitMobileAuthLogin">登录并配对</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, onUnmounted, computed, nextTick } from 'vue'
import InvoiceBatchEntry from './InvoiceBatchEntry.vue'
import PageTipsButton from '@renderer/components/PageTipsButton.vue'
import { watchSyncDataRefresh } from '@renderer/syncDataRefresh'
import {
  defaultInvoiceSubjectSummary,
  shouldReplaceInvoiceSubjectSummary
} from '@shared/invoiceSubjectSummary'
import { hasInvoiceDedupCover, normalizeInvoiceDate } from '@shared/invoiceDate'
import { COMMON_SUBJECT_LIMIT, MORE_SUBJECT_VALUE, amountSourceLabel, amountSourceTagType, buildExpenseSubjectSummary, displayActualPayee, formatAmount, formatCurrency, formatGridAmount, formatImportCell, reimbursementVoucherTemplateItems, statusLabel, stepLabel, valuesEqualForDisplay, voucherTemplateItemStyle, voucherTemplateItemText } from './invoiceListHelpers'
import type { VoucherTemplateItem } from './invoiceListHelpers'
import { loadReimbursementPrintOptions, printReimbursementTab, reimbursementPrintPrinterLabel, reimbursementPrintSettings, reimbursementPrinterLabel, reimbursementPrinters, reimbursementReportPrintStyle, reimbursementImportPrintStyle, vReimbursementPrintPreview, reimbursementPrinting, reimbursementShowA4Frame, reimbursementVoucherPrintStyle, saveReimbursementPrinter } from './reimbursementPrint'
import ReimbursementPrintControls from './ReimbursementPrintControls.vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Document, Loading, User } from '@element-plus/icons-vue'
import type { Invoice } from '../../../../shared/types/reimbursement'
import voucherTemplateBackgroundUrl from '../../../assets/reimbursement-voucher.background.jpg'
import MobileCaptureQueue from '../components/MobileCaptureQueue.vue'
import { usePendingFileList } from '../composables/usePendingFileList'
import {
  applyParsedInvoiceDefaults,
  buildInvoiceMismatchRows,
  invoiceFieldLabel,
  mapParserFieldName as sharedMapParserFieldName,
  mapParserFieldsToInvoice as sharedMapParserFieldsToInvoice,
} from '~/invoiceRules'

const {
  pendingFiles,
  pendingSelected,
  pendingAllSelected,
  pendingSomeSelected,
  setPendingFiles,
  prependPendingFile,
  removePendingFile,
  updatePendingFile,
  togglePendingSelect,
  togglePendingSelectAll,
} = usePendingFileList()

const tableData = ref<Invoice[]>([])
const props = defineProps<{ active?: boolean }>()
watchSyncDataRefresh(
  () => props.active !== false,
  async () => { await Promise.all([fetchData(), loadSubjects()]) },
  () => ElMessage.error('刷新发票登记失败，请点击刷新重试')
)
const mobilePendingItems = ref<any[]>([])
const mobileSyncLoading = ref(false)
const mobileRecoverLoading = ref(false)
const mobileImportingId = ref('')
const mobileUploadingId = ref('')

type MobileAccount = {
  id: string
  username: string
  display_name?: string
  account_status?: string
  binding_status?: string
  capture_count?: number
}

const mobileAccountDialogVisible = ref(false)
const mobileAccountLoading = ref(false)
const mobileAccountSaving = ref(false)
const mobileAccounts = ref<MobileAccount[]>([])
const mobileAccountForm = reactive({
  id: '',
  username: '',
  displayName: '',
  password: '',
})
const mobileAuthDialogVisible = ref(false)
const mobileAuthSubmitting = ref(false)
const mobileAuthPendingAction = ref<'' | 'accounts' | 'pull' | 'recover'>('')
const mobileAuthStatus = reactive({
  paired: false,
  expired: false,
  loginName: '',
  displayName: '',
  schoolCode: '',
  schoolName: '',
  expiresAt: 0,
})
const mobileAuthForm = reactive({
  loginName: '',
  password: '',
})
const dialogVisible = ref(false)
const batchEntryVisible = ref(false)
const editingId = ref<number | null>(null)
const watching = ref(false)
const watchDir = ref('')
const procProgress = reactive({ queued: 0, inflight: 0, done: 0, total: 0, currentName: '' })
const parseMismatchRows = ref<Array<{ field: string; label: string; values: string }>>([])
const conflictFieldNames = ref<string[]>([])
const parseDetailVisible = ref(false)
const parseDetailTitle = ref('')
const parseDetailContent = ref('')
const ocrStepsRaw = ref<any>(null)  // 当前展示的发票/文件的 ocr_raw 解析结果

const FIELD_LABEL_MAP: Record<string, string> = {
  invoiceNo: '发票号码',
  invoiceCode: '发票代码',
  issueDate: '开票日期',
  checkCode: '校验码',
  sellerName: '销售方',
  sellerTaxNo: '销售方税号',
  buyerName: '购买方',
  buyerTaxNo: '购买方税号',
  totalAmount: '价税合计',
  amountWithoutTax: '不含税金额',
  taxAmount: '税额',
  totalAmountCn: '价税合计(大写)',
  drawer: '开票人',
  invoiceType: '发票类型',
}

const ocrStepsView = computed(() => {
  const raw = ocrStepsRaw.value
  if (!raw || !Array.isArray(raw.steps)) return { steps: [], compareRows: [], classification: null }

  const steps = raw.steps
  const merged = raw.merged || {}
  const classification = raw.classification || null

  // 各源字段
  const qrStep = steps.find((s: any) => s.step === 'qr')
  const pdfStep = steps.find((s: any) => s.step === 'pdf')
  const ofdStep = steps.find((s: any) => s.step === 'ofd')

  const allKeys = new Set<string>()
  for (const s of steps) {
    if (s.fields) for (const k of Object.keys(s.fields)) allKeys.add(k)
  }
  for (const k of Object.keys(merged)) allKeys.add(k)

  // 排序：常用字段在前
  const orderedKeys = Array.from(allKeys).filter(k => FIELD_LABEL_MAP[k])
    .sort((a, b) => Object.keys(FIELD_LABEL_MAP).indexOf(a) - Object.keys(FIELD_LABEL_MAP).indexOf(b))
  const otherKeys = Array.from(allKeys).filter(k => !FIELD_LABEL_MAP[k] && k !== 'items')

  const compareRows = [...orderedKeys, ...otherKeys].map(key => {
    const qr = qrStep?.fields?.[key]
    const pdfOfd = pdfStep?.fields?.[key] || ofdStep?.fields?.[key]
    const final = merged[key]

    const formatV = (v: any) => {
      if (v == null || v === '') return ''
      if (Array.isArray(v)) return `[${v.length}项]`
      if (typeof v === 'object') return JSON.stringify(v).slice(0, 50)
      return String(v)
    }

    // 比较，标红冲突值
    const values = [qr, pdfOfd].filter(v => v != null && v !== '')
    const allSame = values.length <= 1 || values.every(v => String(v) === String(values[0]))
    const classes: Record<string, string> = {}
    if (!allSame) {
      if (qr != null && qr !== '' && String(qr) !== String(final)) classes.qr = 'value-diff'
      if (pdfOfd != null && pdfOfd !== '' && String(pdfOfd) !== String(final)) classes.pdfOfd = 'value-diff'
    }

    return {
      label: FIELD_LABEL_MAP[key] || key,
      qr: formatV(qr),
      pdfOfd: formatV(pdfOfd),
      final: formatV(final),
      classes,
    }
  }).filter(row => row.qr || row.pdfOfd || row.final)

  return { steps, compareRows, classification }
})
// 记录"对话框对应的待处理文件原路径"。保存成功才归档+删除原文件，取消时不留孤儿。
const pendingSourcePath = ref<string | null>(null)

const searchForm = reactive({ keyword: '' })
const showFullForm = ref(false)
const showPreview = ref(true)

const currentFilePath = computed(() => pendingSourcePath.value || form.file_path || '')

const previewKind = computed<'pdf' | 'image' | 'ofd' | 'unknown'>(() => {
  const p = currentFilePath.value.toLowerCase()
  if (p.endsWith('.pdf')) return 'pdf'
  if (/\.(jpe?g|png|bmp|webp|tiff?|gif)$/.test(p)) return 'image'
  if (p.endsWith('.ofd')) return 'ofd'
  return 'unknown'
})

const previewUrl = computed(() => {
  if (!currentFilePath.value) return ''
  const url = 'safe-file://local/file?p=' + encodeURIComponent(currentFilePath.value)
  return previewKind.value === 'pdf' ? `${url}#pagemode=none&navpanes=0&zoom=100` : url
})

const dialogWidth = computed(() => (showPreview.value && currentFilePath.value ? '1300px' : '760px'))

function togglePreview() { showPreview.value = !showPreview.value }

// 图片旋转
const imageRotation = ref(0)
function rotateImage(deg: number, reset = false) {
  if (reset) { imageRotation.value = 0; return }
  imageRotation.value = (imageRotation.value + deg + 360) % 360
}

async function openExternalPreview() {
  if (currentFilePath.value) await window.api.invoice.openFile(currentFilePath.value)
}
type ReimburseDraftRow = {
  id: number
  invoiceNo: string
  payeeName: string
  reimbursementSubject: string
  summary: string
  deptEcoClass: string
  amount: number
  reimbursedAmount: number
  remainingAmount: number
  payeeBank: string
  payeeAccount: string
  showMoreSubjects?: boolean
  lastReimbursementSubject?: string
}

const selectedRows = ref<Invoice[]>([])
const tableRef = ref()
const reimburseDialogVisible = ref(false)
const reimbursePreparing = ref(false)
const reimburseSubmitting = ref(false)
const reimbursePackage = ref<any | null>(null)
const reimburseDraftRows = ref<ReimburseDraftRow[]>([])
const reimburseDate = ref('')
const reimburseActiveTab = ref<'detail' | 'voucher' | 'import'>('detail')
// 打印机与打印逻辑与"已报发票"的批次报表弹窗共享（reimbursementPrint.ts），模板沿用原名。
const printers = reimbursementPrinters
const printerLabel = reimbursementPrinterLabel

const selectedTotal = computed(() =>
  selectedRows.value.reduce((sum, r) => sum + (r.remaining_amount ?? r.pay_amount ?? r.total_amount ?? 0), 0).toFixed(2)
)

const reimburseDraftTotal = computed(() =>
  reimburseDraftRows.value.reduce((sum, r) => sum + Number(r.amount || 0), 0)
)

const configuredCommonSubjectList = computed(() =>
  subjectList.value.filter((item: any) => Number(item.is_common || 0) === 1)
)
const commonSubjectList = computed(() =>
  configuredCommonSubjectList.value.length
    ? configuredCommonSubjectList.value
    : subjectList.value.slice(0, COMMON_SUBJECT_LIMIT)
)
const hasMoreSubjects = computed(() => subjectList.value.length > commonSubjectList.value.length)
const moreSubjectCount = computed(() => Math.max(0, subjectList.value.length - commonSubjectList.value.length))

function subjectOptionsForSelection(selectedName: string, showMore: boolean) {
  if (showMore || !hasMoreSubjects.value) return subjectList.value
  const normalizedSelected = String(selectedName || '').trim()
  const base = commonSubjectList.value
  if (!normalizedSelected || base.some((item: any) => item.name === normalizedSelected)) return base
  const selected = subjectList.value.find((item: any) => item.name === normalizedSelected)
  return selected ? [...base, selected] : base
}

const reimbursePrintMonth = computed(() => {
  const date = String(reimbursePackage.value?.date || '')
  const month = date.slice(5, 7).replace(/^0/, '')
  return month ? `${month}` : ''
})

const currentPrintPrinterLabel = computed(() => reimbursementPrintPrinterLabel(reimburseActiveTab.value))

const reimbursementVoucherData = computed<Record<string, string>>(() => {
  const total = Number(reimbursePackage.value?.totalAmount || 0)
  const actualAmount = Math.max(0, total)
  const subjectSummary = buildExpenseSubjectSummary(reimbursePackage.value?.voucherRows || [], total)
  return {
    '项目': '报账',
    '报账单位': String(reimbursePackage.value?.unitName || ''),
    '报销金额': formatGridAmount(total),
    '未付款金额': '',
    '实际付款金额': formatGridAmount(actualAmount),
    '支付令': formatGridAmount(actualAmount),
    '科目': subjectSummary,
  }
})

function formatVoucherTemplateItem(item: VoucherTemplateItem) {
  return voucherTemplateItemText(
    item,
    String(reimbursePackage.value?.date || ''),
    reimbursementVoucherData.value
  )
}

function handleSelectionChange(rows: Invoice[]) {
  selectedRows.value = rows
}

function localTodayDateString(now = new Date()): string {
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

async function handleBatchReimburse() {
  if (selectedRows.value.length === 0) return
  if (selectedRows.value.length > 100) {
    ElMessage.warning('单次报账最多100行，请拆分批次')
    return
  }
  reimburseDate.value = localTodayDateString()
  reimbursePackage.value = null
  reimburseDraftRows.value = selectedRows.value
    .filter(row => row.id)
    .map(row => ({
      id: row.id!,
      invoiceNo: row.invoice_no || '',
      payeeName: row.payee_name || row.seller_name || '',
      reimbursementSubject: row.reimbursement_subject || '',
      summary: row.summary || '',
      deptEcoClass: row.dept_eco_class || '',
      amount: Number(row.remaining_amount ?? row.pay_amount ?? row.total_amount ?? 0),
      reimbursedAmount: Number(row.reimbursed_amount || 0),
      remainingAmount: Number(row.remaining_amount ?? row.pay_amount ?? row.total_amount ?? 0),
      payeeBank: row.payee_bank || '',
      payeeAccount: row.payee_account || '',
      showMoreSubjects: false,
      lastReimbursementSubject: row.reimbursement_subject || '',
    }))
  reimburseDraftRows.value.forEach(row => {
    if (row.reimbursementSubject) handleDraftSubjectChange(row)
  })
  reimburseDialogVisible.value = true
  void loadReimbursementPrintOptions()
}

function handleDraftSubjectChange(row: ReimburseDraftRow, value?: string) {
  if (value === MORE_SUBJECT_VALUE) {
    row.showMoreSubjects = !row.showMoreSubjects
    row.reimbursementSubject = row.lastReimbursementSubject || ''
    return
  }
  const previousSubject = row.lastReimbursementSubject || ''
  const nextSubject = row.reimbursementSubject || ''
  if (row.reimbursementSubject) row.showMoreSubjects = false
  const subject = subjectList.value.find((s: any) => s.name === row.reimbursementSubject)
  if (!subject) return
  row.deptEcoClass = subject.dept_eco_class || ''
  if (shouldReplaceDraftSummary(row.summary, previousSubject, nextSubject)) {
    row.summary = subjectSummaryForName(nextSubject)
  }
  row.lastReimbursementSubject = nextSubject
}

function subjectSummaryForName(subjectName: string) {
  const subject = subjectList.value.find((s: any) => s.name === subjectName)
  return subject?.default_summary || defaultInvoiceSubjectSummary(subjectName)
}

function shouldReplaceDraftSummary(currentSummary: string, previousSubject: string, nextSubject: string) {
  const current = String(currentSummary || '').trim()
  if (!current) return true
  if (!previousSubject || previousSubject === nextSubject) return false
  const previousDefault = subjectSummaryForName(previousSubject)
  return current === previousDefault || current === defaultInvoiceSubjectSummary(previousSubject)
}

function draftSubjectOptions(row: ReimburseDraftRow) {
  return subjectOptionsForSelection(row.reimbursementSubject || '', Boolean(row.showMoreSubjects))
}

function draftMoreSubjectLabel(row: ReimburseDraftRow) {
  return row.showMoreSubjects ? '收起常用科目' : `更多科目（${moreSubjectCount.value}）`
}

function removeReimburseDraftRow(row: ReimburseDraftRow) {
  const id = Number(row.id)
  reimburseDraftRows.value = reimburseDraftRows.value.filter(item => Number(item.id) !== id)
  selectedRows.value = selectedRows.value.filter(item => Number(item.id) !== id)
  const original = tableData.value.find(item => Number(item.id) === id)
  if (original) tableRef.value?.toggleRowSelection?.(original, false)
  if (reimburseDraftRows.value.length === 0) {
    reimburseDialogVisible.value = false
    ElMessage.info('本次报账已没有发票')
  } else {
    ElMessage.success('已移出本次报账')
  }
}

function buildReimbursementOverrides() {
  const overrides: Record<string, any> = {}
  for (const row of reimburseDraftRows.value) {
    const subject = subjectList.value.find((s: any) => s.name === row.reimbursementSubject)
    overrides[String(row.id)] = {
      amount: row.amount,
      reimbursementSubject: row.reimbursementSubject || '',
      summary: row.summary || subject?.default_summary || defaultInvoiceSubjectSummary(row.reimbursementSubject),
      deptEcoClass: row.deptEcoClass || subject?.dept_eco_class || '',
    }
  }
  return overrides
}

function toPlainJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

async function generateReimbursementPackage() {
  if (!reimburseDraftRows.value.length) return
  if (!reimburseDate.value) {
    ElMessage.warning('请选择报账日期')
    return
  }
  const missingSubject = reimburseDraftRows.value.find(row => !row.reimbursementSubject)
  if (missingSubject) {
    ElMessage.warning(`请先选择记账科目：${missingSubject.payeeName || missingSubject.invoiceNo || missingSubject.id}`)
    return
  }
  const ids = reimburseDraftRows.value.map(row => row.id)
    const overrides = buildReimbursementOverrides()
    reimbursePreparing.value = true
  try {
    const res = await window.api.reimbursement.prepareBatchPackage(ids, reimburseDate.value, overrides)
    if (!res.success) { ElMessage.error('生成报账表失败: ' + res.error); return }
    reimbursePackage.value = { ...res.data, invoiceIds: ids, overrides }
    for (const note of res.data?.mappingNotes || []) {
      ElMessage.info({ message: note, duration: 6000 })
    }
    reimburseActiveTab.value = 'detail'
    void loadReimbursementPrintOptions()
  } finally {
    reimbursePreparing.value = false
  }
}

async function printCurrentReimbursementTab() {
  if (!reimbursePackage.value) return
  const root = document.querySelector<HTMLElement>(`.reimburse-dialog .reimburse-print-root[data-print-tab="${reimburseActiveTab.value}"]`)
  await printReimbursementTab(reimburseActiveTab.value, root)
}

async function openGeneratedFile(filePath?: string) {
  if (!filePath) return
  const res = await window.api.export.openFile(filePath)
  if (!res.success) ElMessage.error('打开文件失败: ' + res.error)
}

async function confirmBatchReimburse() {
  if (!reimbursePackage.value) return
  reimburseSubmitting.value = true
  try {
    const pkg = reimbursePackage.value
    const invoiceIds = Array.isArray(pkg.invoiceIds) ? pkg.invoiceIds.map((id: any) => Number(id)).filter(Number.isFinite) : []
    const overrides = toPlainJson(pkg.overrides || buildReimbursementOverrides())
    const res = await window.api.reimbursement.confirmBatch(
      invoiceIds,
      String(pkg.date || ''),
      String(pkg.batchNo || ''),
      overrides,
      toPlainJson({ importPath: pkg.importPath || '', reportFingerprint: pkg.reportFingerprint }),
    )
    if (!res.success) { ElMessage.error('报账入库失败: ' + res.error); return }
    ElMessage.success(`批次 ${res.data?.batchNo} 已入库；未报完的发票继续保留在待报发票中`)
    reimburseDialogVisible.value = false
    reimbursePackage.value = null
    reimburseDraftRows.value = []
    selectedRows.value = []
    tableRef.value?.clearSelection?.()
    await fetchData()
  } catch (error: any) {
    ElMessage.error('报账入库失败: ' + (error?.message || String(error || '未知错误')))
  } finally {
    reimburseSubmitting.value = false
  }
}

const tableHeight = computed(() => {
  return pendingQueueCount.value > 0
    ? 'calc(100vh - 320px)'
    : 'calc(100vh - 150px)'
})

const pendingQueueCount = computed(() => pendingFiles.value.length + mobilePendingItems.value.length)

const emptyForm = (): Invoice => ({
  invoice_code: '', invoice_no: '', invoice_date: '', check_code: '',
  amount: undefined, tax_amount: undefined, total_amount: undefined, total_amount_cn: '',
  seller_name: '', seller_tax_no: '', buyer_name: '', buyer_tax_no: '',
  invoice_type: '普通发票', status: '待报销', remark: '', file_path: '',
  payee_name: '', payee_type: 'vendor', reimburser_name: '', pay_amount: undefined, payee_account: '', payee_bank: '',
  budget_project: '', gov_eco_class: '', dept_eco_class: '', indicator_source: '',
  school: '', school_short: '', school_code: '', budget_unit: '',
  reimbursement_date: '', reimbursement_subject: '', summary: '', notes: '', qr_raw: '',
  ocr_raw: '',
  drawer: '',
  verify_status: 'pending', verify_source: '', mismatch_fields: '', confidence: undefined,
})

const form = reactive<Invoice>(emptyForm())

// 整表重置：必须先删掉 form 上的全部键，再铺 emptyForm()。
// 只做 Object.assign(form, emptyForm()) 会漏掉 emptyForm() 里没有的键——
// 行编辑塞进来的是整行 SELECT *，带着 sync_uid / file_hash / dup_warning_id / batch_no，
// 这些残留会跟着下一次"新增"一起 INSERT，撞 uniq_sync_uid_invoice，
// 报错再被 UI 误翻译成"该发票号码已存在"。
function resetForm(patch: Partial<Invoice> = {}) {
  for (const key of Object.keys(form)) delete (form as any)[key]
  Object.assign(form, emptyForm(), patch)
  // 换一张票就把上一张的查重提示清掉，别留一条对不上号的红字。
  formDupHint.value = ''
  formDupHintArchived.value = false
}
const subjectList = ref<any[]>([])
const formShowMoreSubjects = ref(false)
const lastFormReimbursementSubject = ref('')
// 连续新增时记住上一次保存的记账科目，作为下一张的默认值（手工新增/保存并新增都沿用）。
const lastSavedReimbursementSubject = ref('')
const formSubjectOptions = computed(() =>
  subjectOptionsForSelection(form.reimbursement_subject || '', formShowMoreSubjects.value)
)
const formMoreSubjectLabel = computed(() =>
  formShowMoreSubjects.value ? '收起常用科目' : `更多科目（${moreSubjectCount.value}）`
)

async function loadSubjects() {
  const res = await window.api.crud.findAll('accountSubject')
  if (res.success) subjectList.value = res.data
}

function handleSubjectChange(subjectName: string) {
  if (subjectName === MORE_SUBJECT_VALUE) {
    formShowMoreSubjects.value = !formShowMoreSubjects.value
    form.reimbursement_subject = lastFormReimbursementSubject.value || ''
    return
  }
  const previousSubject = lastFormReimbursementSubject.value || ''
  const nextSubject = subjectName || ''
  if (subjectName) formShowMoreSubjects.value = false
  const subject = subjectList.value.find((s: any) => s.name === subjectName)
  if (subject) {
    form.dept_eco_class = subject.dept_eco_class || ''
    if (shouldReplaceInvoiceSubjectSummary(
      form.summary || '',
      previousSubject,
      nextSubject,
      subjectSummaryForName(previousSubject)
    )) {
      form.summary = subjectSummaryForName(nextSubject)
    }
  }
  lastFormReimbursementSubject.value = nextSubject
}

async function queryBankAccounts(queryString: string, cb: (results: any[]) => void) {
  if (!queryString) { cb([]); return }
  const res = await window.api.crud.search('bankAccount', { keyword: queryString })
  cb(res.success ? res.data : [])
}

function normalizePayeeName(value: string | undefined | null) {
  return String(value || '').trim()
}

async function lookupBankAccount(payeeName: string) {
  const name = normalizePayeeName(payeeName)
  if (!name) return null
  const res = await window.api.crud.search('bankAccount', { keyword: name })
  if (!res.success) return null
  const rows = res.data || []
  const exact = rows.find((row: any) => normalizePayeeName(row.payee_name) === name)
  return exact || (rows.length === 1 ? rows[0] : null)
}

function applyBankAccountToForm(item: any) {
  if (!item) return
  form.payee_bank = item.payee_bank || ''
  form.payee_account = item.payee_account || ''
}

async function lookupAndApplyBankAccount(expectedName: string) {
  const normalizedName = normalizePayeeName(expectedName)
  const expectedEditingId = editingId.value
  const item = await lookupBankAccount(expectedName)
  if (!dialogVisible.value || editingId.value !== expectedEditingId) return
  if (normalizePayeeName(form.payee_name) !== normalizedName || form.payee_account) return
  applyBankAccountToForm(item)
}

function handlePayeeSelect(item: any) {
  form.payee_name = item.payee_name || form.payee_name
  applyBankAccountToForm(item)
  if (form.payee_type === 'advance' && !form.reimburser_name) {
    form.reimburser_name = item.payee_name || ''
  }
}

async function handlePayeeBlur() {
  if (!form.payee_name || form.payee_account) return
  await lookupAndApplyBankAccount(form.payee_name)
}

async function handlePayeeTypeChange(value: string | number | boolean | undefined) {
  if (value === 'advance') {
    if (!form.reimburser_name && form.payee_name && form.payee_name !== form.seller_name) {
      form.reimburser_name = form.payee_name
    }
    if (form.reimburser_name) {
      form.payee_name = form.reimburser_name
      await lookupAndApplyBankAccount(form.reimburser_name)
    } else {
      form.payee_bank = ''
      form.payee_account = ''
    }
    return
  }
  form.reimburser_name = ''
  if (!form.payee_name && form.seller_name) form.payee_name = form.seller_name
  await lookupAndApplyBankAccount(form.payee_name || form.seller_name || '')
}

function handleReimburserSelect(item: any) {
  form.reimburser_name = item.payee_name || form.reimburser_name
  form.payee_name = form.reimburser_name
  applyBankAccountToForm(item)
}

async function handleReimburserBlur() {
  if (form.payee_type !== 'advance') return
  const reimburserName = String(form.reimburser_name || '').trim()
  if (!reimburserName) return
  form.reimburser_name = reimburserName
  form.payee_name = reimburserName
  await lookupAndApplyBankAccount(reimburserName)
}

function isMissingAccount(row: Invoice): boolean {
  return Boolean(row.payee_name) && !row.payee_account
}

function isPayeeIsUnit(row: Invoice): boolean {
  if (!unitName.value || !row.payee_name) return false
  return row.payee_name.trim() === unitName.value.trim()
}

function rowClassName({ row }: { row: Invoice }): string {
  const classes: string[] = []
  if (isMissingAccount(row)) classes.push('row-missing-account')
  if (isPayeeIsUnit(row)) classes.push('row-payee-is-unit')
  return classes.join(' ')
}

function isAmountNeedCheck(row: Invoice): boolean {
  return /\[金额需核对\]/.test(row.notes || '')
}

function isBankMismatch(row: Invoice): boolean {
  // 1. 备注中已有 [银行账号需核对] 标记
  if (/\[银行账号需核对\]/.test(row.notes || '')) return true
  // 2. 实时比对：发票有账号 且 与银行账号库中记录不一致
  if (row.payee_name && row.payee_account) {
    const stored = bankAccountMap.value.get(row.payee_name.trim())
    if (stored && stored.account && stored.account !== row.payee_account.trim()) return true
  }
  return false
}

function isFieldConflict(field: string) {
  return conflictFieldNames.value.includes(field)
}

function clearParseConflictState() {
  parseMismatchRows.value = []
  conflictFieldNames.value = []
}

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + 'B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + 'KB'
  return (bytes / 1024 / 1024).toFixed(1) + 'MB'
}

// 单位名称（系统设置）+ 银行账号缓存
const unitName = ref('')
const bankAccountMap = ref<Map<string, { bank: string; account: string }>>(new Map())

async function loadBankAccountMap() {
  const res = await window.api.crud.findAll('bankAccount')
  if (res.success) {
    const map = new Map<string, { bank: string; account: string }>()
    for (const r of res.data) {
      if (r.payee_name) map.set(r.payee_name.trim(), { bank: r.payee_bank || '', account: r.payee_account || '' })
    }
    bankAccountMap.value = map
  }
}

// 表头点击排序：中文列按拼音序，金额列按数值序。
const zhCollator = new Intl.Collator('zh-Hans-CN')
function zhSortBy(field: string) {
  return (a: any, b: any) => zhCollator.compare(String(a?.[field] ?? ''), String(b?.[field] ?? ''))
}
function numSortBy(field: string) {
  return (a: any, b: any) => (Number(a?.[field]) || 0) - (Number(b?.[field]) || 0)
}
function sortByActualPayee(a: Invoice, b: Invoice) {
  return zhCollator.compare(displayActualPayee(a), displayActualPayee(b))
}

function storedBankAccount(payeeName: string) {
  const name = normalizePayeeName(payeeName)
  return name ? bankAccountMap.value.get(name) : null
}

function applyBankAccountToMobileItem(item: any, payeeName: string) {
  const stored = storedBankAccount(payeeName)
  if (!stored) return
  item.payeeBank = stored.bank || ''
  item.payeeAccount = stored.account || ''
}

function handleMobilePayeeChange(item: any) {
  const payeeType = item.payeeType === 'advance' ? 'advance' : 'vendor'
  const payeeName = payeeType === 'advance'
    ? normalizePayeeName(item.advancePayeeName || item.reimburser_name)
    : normalizePayeeName(item.proxy_payee_name || item.seller_name)
  if (!payeeName) return
  if (payeeType === 'advance') item.advancePayeeName = payeeName
  applyBankAccountToMobileItem(item, payeeName)
}

function enrichMobileItems(items: any[]) {
  const previous = new Map(mobilePendingItems.value.map((item) => [item.id, item]))
  return (items || []).map((item) => {
    const prev = previous.get(item.id) || {}
    const vendorPayeeName = String(item.proxy_payee_name || item.seller_name || '').trim()
    const knownVendor = vendorPayeeName ? bankAccountMap.value.has(vendorPayeeName) : false
    const payeeType = prev.payeeType || (item.reimburser_name ? 'advance' : knownVendor ? 'vendor' : 'advance')
    const advancePayeeName = prev.advancePayeeName || item.reimburser_name || ''
    const payeeLookupName = payeeType === 'advance' ? advancePayeeName : vendorPayeeName
    const storedPayee = payeeLookupName ? bankAccountMap.value.get(payeeLookupName) : null
    return {
      ...item,
      payeeType,
      advancePayeeName,
      payeeBank: prev.payeeBank || storedPayee?.bank || '',
      payeeAccount: prev.payeeAccount || storedPayee?.account || '',
    }
  })
}

function isMobileAccountActive(row: MobileAccount) {
  return row.account_status === 'active' && row.binding_status === 'active'
}

function resetMobileAccountForm() {
  mobileAccountForm.id = ''
  mobileAccountForm.username = ''
  mobileAccountForm.displayName = ''
  mobileAccountForm.password = ''
}

function isMobileAuthError(msg: unknown): boolean {
  const text = String(msg || '')
  return /未配对|登录已失效|Invalid desktop token/i.test(text)
}

async function loadMobileAuthStatus() {
  try {
    const res = await window.api.mobileSync.getAuthStatus()
    if (res.success && res.data) {
      mobileAuthStatus.paired = Boolean(res.data.paired)
      mobileAuthStatus.expired = Boolean(res.data.expired)
      mobileAuthStatus.loginName = res.data.loginName || ''
      mobileAuthStatus.displayName = res.data.displayName || ''
      mobileAuthStatus.schoolCode = res.data.schoolCode || ''
      mobileAuthStatus.schoolName = res.data.schoolName || ''
      mobileAuthStatus.expiresAt = Number(res.data.expiresAt || 0)
    }
  } catch {
    // 忽略状态读取异常
  }
}

function openMobileAuthDialog(pendingAction: '' | 'accounts' | 'pull' | 'recover' = '') {
  mobileAuthPendingAction.value = pendingAction
  mobileAuthForm.loginName = mobileAuthStatus.loginName || ''
  mobileAuthForm.password = ''
  mobileAuthDialogVisible.value = true
}

async function submitMobileAuthLogin() {
  const loginName = mobileAuthForm.loginName.trim()
  const password = mobileAuthForm.password
  if (!loginName || !password) {
    ElMessage.warning('请输入服务中台财务账号和密码')
    return
  }
  mobileAuthSubmitting.value = true
  try {
    const res = await window.api.mobileSync.login({ loginName, password })
    if (!res.success) {
      ElMessage.error('配对登录失败: ' + res.error)
      return
    }
    if (res.data) {
      mobileAuthStatus.paired = Boolean(res.data.paired)
      mobileAuthStatus.expired = Boolean(res.data.expired)
      mobileAuthStatus.loginName = res.data.loginName || ''
      mobileAuthStatus.displayName = res.data.displayName || ''
      mobileAuthStatus.schoolCode = res.data.schoolCode || ''
      mobileAuthStatus.schoolName = res.data.schoolName || ''
      mobileAuthStatus.expiresAt = Number(res.data.expiresAt || 0)
    }
    mobileAuthDialogVisible.value = false
    mobileAuthForm.password = ''
    ElMessage.success(`已配对财务账号：${mobileAuthStatus.displayName || mobileAuthStatus.loginName}`)
    const nextAction = mobileAuthPendingAction.value
    mobileAuthPendingAction.value = ''
    if (nextAction === 'accounts') await loadMobileAccounts()
    else if (nextAction === 'pull') await syncMobileInvoices(false)
    else if (nextAction === 'recover') await recoverMobileInvoices()
  } finally {
    mobileAuthSubmitting.value = false
  }
}

async function logoutMobileAuth() {
  try {
    await ElMessageBox.confirm('确定退出当前服务中台财务账号配对吗？', '退出配对', {
      type: 'warning',
      confirmButtonText: '退出',
      cancelButtonText: '取消',
    })
    await window.api.mobileSync.logout()
    mobileAuthStatus.paired = false
    mobileAuthStatus.expired = false
    mobileAuthStatus.loginName = ''
    mobileAuthStatus.displayName = ''
    mobileAuthStatus.schoolCode = ''
    mobileAuthStatus.schoolName = ''
    mobileAuthStatus.expiresAt = 0
    mobileAuthDialogVisible.value = false
    ElMessage.success('已退出财务账号配对')
  } catch (error: any) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error?.message || String(error))
  }
}

async function loadMobileAccounts() {
  mobileAccountLoading.value = true
  try {
    const res = await window.api.mobileSync.listAccounts()
    if (!res.success) {
      ElMessage.error('读取扫码账号失败: ' + res.error)
      if (isMobileAuthError(res.error)) {
        await loadMobileAuthStatus()
        openMobileAuthDialog('accounts')
      }
      return
    }
    mobileAccounts.value = (res.data || []) as MobileAccount[]
  } finally {
    mobileAccountLoading.value = false
  }
}

async function openMobileAccountDialog() {
  mobileAccountDialogVisible.value = true
  resetMobileAccountForm()
  await loadMobileAuthStatus()
  await loadMobileAccounts()
}

function editMobileAccount(row: MobileAccount) {
  mobileAccountForm.id = row.id
  mobileAccountForm.username = row.username || ''
  mobileAccountForm.displayName = row.display_name || ''
  mobileAccountForm.password = ''
}

async function saveMobileAccount() {
  const username = mobileAccountForm.username.trim()
  if (!username) {
    ElMessage.warning('请输入手机号')
    return
  }
  if (mobileAccountForm.password && mobileAccountForm.password.length < 6) {
    ElMessage.warning('密码至少 6 位')
    return
  }
  mobileAccountSaving.value = true
  try {
    const res = await window.api.mobileSync.saveAccount({
      id: mobileAccountForm.id || undefined,
      username,
      displayName: mobileAccountForm.displayName.trim(),
      password: mobileAccountForm.password,
    })
    if (!res.success) {
      ElMessage.error('保存扫码账号失败: ' + res.error)
      return
    }
    mobileAccounts.value = (res.data || []) as MobileAccount[]
    resetMobileAccountForm()
    ElMessage.success('扫码账号已保存')
  } finally {
    mobileAccountSaving.value = false
  }
}

async function resetMobileAccountPassword(row: MobileAccount) {
  try {
    const result = await ElMessageBox.prompt('新密码', '重置密码', {
      inputType: 'password',
      inputValidator: (value) => String(value || '').length >= 6,
      inputErrorMessage: '密码至少 6 位',
      confirmButtonText: '重置',
      cancelButtonText: '取消',
    })
    const res = await window.api.mobileSync.resetAccountPassword({
      accountId: row.id,
      password: String(result.value || ''),
    })
    if (!res.success) {
      ElMessage.error('重置密码失败: ' + res.error)
      return
    }
    mobileAccounts.value = (res.data || []) as MobileAccount[]
    ElMessage.success('密码已重置')
  } catch (error: any) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error?.message || String(error))
  }
}

async function disableMobileAccount(row: MobileAccount) {
  try {
    await ElMessageBox.confirm(`确定解绑 ${row.username} 与本单位吗？`, '解绑扫码账号', {
      type: 'warning',
      confirmButtonText: '解绑',
      cancelButtonText: '取消',
    })
    const res = await window.api.mobileSync.disableAccount(row.id)
    if (!res.success) {
      ElMessage.error('解绑失败: ' + res.error)
      return
    }
    mobileAccounts.value = (res.data || []) as MobileAccount[]
    if (mobileAccountForm.id === row.id) resetMobileAccountForm()
    ElMessage.success('已解绑')
  } catch (error: any) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error?.message || String(error))
  }
}

async function loadMobilePending() {
  const res = await window.api.mobileSync.listPending()
  if (res.success) {
    mobilePendingItems.value = enrichMobileItems(res.data || [])
  }
}

async function syncMobileInvoices(silent = false) {
  mobileSyncLoading.value = true
  try {
    const res = await window.api.mobileSync.pull()
    if (!res.success) {
      if (!silent) {
        ElMessage.error('手机发票同步失败: ' + res.error)
        if (isMobileAuthError(res.error)) {
          await loadMobileAuthStatus()
          openMobileAuthDialog('pull')
        }
      }
      return
    }
    mobilePendingItems.value = enrichMobileItems(res.data?.items || [])
    if ((res.data?.imported || 0) > 0) await fetchData()
    if (!silent) {
      const parts = [
        `拉取 ${res.data?.pulled || 0} 条`,
        `入库 ${res.data?.imported || 0} 条`,
      ]
      if (res.data?.mismatched) parts.push(`购方不一致 ${res.data.mismatched} 条`)
      if (res.data?.failed) parts.push(`失败 ${res.data.failed} 条`)
      if (res.data?.ackWarnings) parts.push(`云端回写异常 ${res.data.ackWarnings} 条`)
      ElMessage[res.data?.failed ? 'warning' : 'success'](`扫码发票同步完成，${parts.join('，')}`)
    }
  } finally {
    mobileSyncLoading.value = false
  }
}

// 从云端找回历史扫码发票（电脑重装丢失本地库后使用）。
// 本地已有的发票按发票号跳过、不改动其状态，重复点击安全。
async function recoverMobileInvoices() {
  mobileRecoverLoading.value = true
  try {
    const res = await window.api.mobileSync.recover()
    if (!res.success) {
      ElMessage.error('云端恢复失败: ' + res.error)
      if (isMobileAuthError(res.error)) {
        await loadMobileAuthStatus()
        openMobileAuthDialog('recover')
      }
      return
    }
    const data = res.data!
    const created = data.imported - data.reusedExisting
    mobilePendingItems.value = enrichMobileItems(data.items || [])
    if (created > 0) await fetchData()
    const parts = [`云端历史记录 ${data.pulled} 条`, `新入库 ${created} 张`]
    if (data.reusedExisting > 0) parts.push(`本地已有跳过 ${data.reusedExisting} 张`)
    if (data.failed > 0) parts.push(`失败 ${data.failed} 张`)
    if (data.ackWarnings > 0) parts.push(`云端回写异常 ${data.ackWarnings} 条`)
    ElMessage[data.failed > 0 ? 'warning' : 'success'](`云端恢复完成，${parts.join('，')}`)
  } catch (error: any) {
    ElMessage.error('云端恢复失败: ' + (error?.message || String(error)))
  } finally {
    mobileRecoverLoading.value = false
  }
}

async function importMobileItem(item: any) {
  mobileImportingId.value = item.id
  try {
    const payeeType = item.payeeType === 'advance' ? 'advance' : 'vendor'
    const advancePayeeName = payeeType === 'advance' ? String(item.advancePayeeName || '').trim() : ''
    if (payeeType === 'advance' && !advancePayeeName) {
      ElMessage.warning('个人垫付需要填写垫付人，或切换为直接支付')
      return
    }
    const res = await window.api.mobileSync.importCapture({
      captureId: item.id,
      payeeType,
      advancePayeeName,
      payeeBank: item.payeeBank,
      payeeAccount: item.payeeAccount,
      confirmedTotalAmount: item.confirmedTotalAmount,
    })
    if (!res.success) {
      ElMessage.error('写入失败: ' + res.error)
      return
    }
    mobilePendingItems.value = enrichMobileItems(res.data?.items || [])
    await fetchData()
    if (res.data?.ackError) {
      ElMessage.warning(`已写入发票登记 #${res.data.invoiceId}，但云端回写失败：${res.data.ackError}`)
    } else {
      ElMessage.success(`已写入发票登记 #${res.data?.invoiceId}`)
    }
    await loadBankAccountMap()
  } finally {
    mobileImportingId.value = ''
  }
}

async function ignoreMobileItem(item: any) {
  const res = await window.api.mobileSync.ignoreCapture(item.id)
  if (!res.success) {
    ElMessage.error('忽略失败: ' + res.error)
    return
  }
  mobilePendingItems.value = enrichMobileItems(res.data?.items || [])
}

async function uploadMobileAttachment(item: any) {
  mobileUploadingId.value = item.id
  try {
    const res = await window.api.mobileSync.uploadAttachment(item.id)
    if (!res.success) {
      ElMessage.error('补传失败: ' + res.error)
      return
    }
    if (!res.data?.canceled) {
      mobilePendingItems.value = enrichMobileItems(res.data?.items || [])
      ElMessage.success('附件已上传，入库时会一并归档')
    }
  } finally {
    mobileUploadingId.value = ''
  }
}

async function fetchData() {
  await Promise.all([loadBankAccountMap(), fetchUnitName()])
  const res = await window.api.crud.search('invoice', { status: '待报销', keyword: searchForm.keyword || undefined })
  if (res.success) {
    tableData.value = res.data
    selectedRows.value = []
    tableRef.value?.clearSelection?.()
  }
  await loadMobilePending()
}

async function fetchUnitName() {
  const res = await window.api.settings.get('unit_name')
  if (res.success && res.data) unitName.value = res.data
}

async function handleSearch() {
  const conditions: Record<string, any> = { status: '待报销' }
  if (searchForm.keyword) conditions.keyword = searchForm.keyword
  const res = await window.api.crud.search('invoice', conditions)
  if (res.success) tableData.value = res.data
}

function resetSearch() {
  searchForm.keyword = ''
  fetchData()
}

function showAddDialog() {
  clearParseConflictState()
  pendingSourcePath.value = null
  editingId.value = null
  // 记账科目默认沿用上一次保存的科目（连续录入同类发票时少选一步）。
  const rememberedSubject = lastSavedReimbursementSubject.value || ''
  resetForm({
    reimbursement_subject: rememberedSubject,
    summary: subjectSummaryForName(rememberedSubject)
  })
  formShowMoreSubjects.value = false
  lastFormReimbursementSubject.value = form.reimbursement_subject || ''
  dialogVisible.value = true
}

function handleRowEdit(row: Invoice) {
  clearParseConflictState()
  pendingSourcePath.value = null
  editingId.value = row.id!
  resetForm(row)
  formShowMoreSubjects.value = false
  lastFormReimbursementSubject.value = form.reimbursement_subject || ''
  dialogVisible.value = true
}

function handleCancel() {
  pendingSourcePath.value = null
  clearParseConflictState()
  imageRotation.value = 0
  dialogVisible.value = false
}

const saving = ref(false)
let savingLock = false

async function handleSave(addAnother = false) {
  if (savingLock || saving.value) return
  savingLock = true
  saving.value = true
  try {
  const saveEditingId = editingId.value
  const data = { ...form }
  data.payee_type = data.payee_type === 'advance' ? 'advance' : 'vendor'
  if (data.payee_type === 'advance') {
    const currentPayeeName = normalizePayeeName(data.payee_name)
    const sellerName = normalizePayeeName(data.seller_name)
    const reimburserName = normalizePayeeName(
      data.reimburser_name || (currentPayeeName && currentPayeeName !== sellerName ? currentPayeeName : '')
    )
    if (!reimburserName) {
      ElMessage.warning('个人垫付需要填写垫付人')
      return
    }
    data.reimburser_name = reimburserName
    data.payee_name = reimburserName
  } else {
    data.reimburser_name = ''
  }
  if (data.verify_status === 'conflict') data.verify_status = 'manual'

  // 登记四项必填：开票日期、收款人、记账科目、支付金额。
  //
  // 开票日期原先是「确认一次就能留空」，2026-09-22 起改为真正必填——它是第 4 层软查重
  // （收款人 + 开票日期 + 金额）的鉴别力来源，留空的票根本不参与重复报账检查。
  // 另外三项缺了，到「执行报账」那一步也会被拦回来重填，不如在登记时就挡住。
  const missing: string[] = []
  if (!String(data.invoice_date ?? '').trim()) missing.push('开票日期')
  if (!normalizePayeeName(data.payee_name)) missing.push('收款人')
  if (!String(data.reimbursement_subject ?? '').trim()) missing.push('记账科目')
  const rawAmount = data.pay_amount
  const hasAmount = rawAmount !== undefined && rawAmount !== null
    && String(rawAmount).trim() !== '' && Number.isFinite(Number(rawAmount))
  if (!hasAmount) missing.push('支付金额')
  if (missing.length) {
    ElMessage.warning(`还缺：${missing.join('、')}。这四项都是必填的。`)
    return
  }

  // 金额必须大于零。**冲销在账务系统做，不在发票登记里录负数**（2026-09-22 确认的业务口径）。
  if (Number(rawAmount) <= 0) {
    ElMessage.warning('支付金额必须大于零；冲销请在账务系统处理，不要在这里录零或负数')
    return
  }

  const normalizedDate = normalizeInvoiceDate(data.invoice_date)
  if (!normalizedDate) {
    ElMessage.warning('开票日期认不出来，请填 8 位数字，如 20260915')
    return
  }
  data.invoice_date = normalizedDate
  delete data.id

  // 来自待处理队列的发票，保存前才真正归档（之前为了取消能撤回，一直没动原文件）。
  const sourcePath = pendingSourcePath.value
  if (sourcePath && !data.file_path) {
    // 把 OCR 后才知道的 QR/票号一并传过去，让 archiveFile 在归档阶段跑完整的硬挡。
    const ctx = { qrRaw: data.qr_raw, invoiceNo: data.invoice_no, invoiceCode: data.invoice_code }
    const archiveRes: any = await window.api.invoice.archiveFile(sourcePath, ctx)
    if (!archiveRes.success) {
      if (archiveRes.duplicate && archiveRes.existing) {
        const ex = archiveRes.existing
        const layerLabel = { qr_raw: '二维码', file_hash: '文件指纹', invoice_no: '发票号码' }[archiveRes.layer as string] || '重复'
        ElMessage.warning(`已存在重复发票（按${layerLabel}匹配 → 记录 #${ex.id}，票号 ${ex.invoice_no || '空'}），已在导入目录内标记为 duplicate`)
        // 把源文件追加 duplicate 标记方便人工核查，并从队列移除
        await window.api.invoice.quarantineFromWatch(sourcePath)
        removePendingFile(sourcePath)
        pendingSourcePath.value = null
        dialogVisible.value = false
        return
      }
      ElMessage.error('归档失败: ' + (archiveRes.error || '')); return
    }
    data.file_path = archiveRes.data
    if (archiveRes.hash) data.file_hash = archiveRes.hash
  }

  let insertedId: number | null = null
  if (saveEditingId) {
    const res = await window.api.crud.update('invoice', saveEditingId, data)
    if (!res.success) { ElMessage.error('更新失败: ' + res.error); return }
    ElMessage.success('更新成功')
  } else {
    const res = await window.api.crud.insert('invoice', data)
    if (!res.success) {
      // 只有确实撞票号唯一索引才说票号重复，别把其它 UNIQUE 冲突也翻译成票号问题。
      if (res.error?.includes('invoice_no') || res.error?.includes('idx_invoice_no')) {
        ElMessage.error('该发票号码已存在')
      } else if (res.error?.includes('UNIQUE')) {
        ElMessage.error('新增失败（唯一约束冲突）: ' + res.error)
      } else {
        ElMessage.error('新增失败: ' + res.error)
      }
      // 入库失败但已经归档，回滚归档文件，避免孤儿。
      if (sourcePath && data.file_path) await window.api.invoice.deleteFile(data.file_path)
      return
    }
    insertedId = Number(res.data) || null
    ElMessage.success('新增成功')
  }

  // 归档文件用 {日期}_{票号}_{销方}.ext 重命名，方便用户在文件夹里识别。
  if (data.file_path) {
    const renameRes: any = await window.api.invoice.renameArchive({
      filePath: data.file_path,
      invoiceDate: data.invoice_date,
      invoiceNo: data.invoice_no,
      sellerName: data.seller_name,
    })
    if (renameRes?.success && renameRes.renamed && renameRes.data !== data.file_path) {
      const targetId = saveEditingId || insertedId
      if (targetId) {
        await window.api.crud.update('invoice', targetId, { file_path: renameRes.data })
      }
    }
  }

  // 入库成功才把原文件从监控目录移除。
  if (sourcePath) {
    await window.api.invoice.removeFromWatch(sourcePath)
    removePendingFile(sourcePath)
    pendingSourcePath.value = null
  }
  // 保存银行账号到 bank_account 表
  if (data.payee_name && (data.payee_bank || data.payee_account)) {
    const baRes = await window.api.crud.search('bankAccount', { keyword: data.payee_name })
    const existing = baRes.success ? baRes.data?.find((r: any) => r.payee_name === data.payee_name) : null
    const bankSaveRes = existing
      ? await window.api.crud.update('bankAccount', existing.id, {
          payee_bank: data.payee_bank || existing.payee_bank,
          payee_account: data.payee_account || existing.payee_account,
        })
      : await window.api.crud.insert('bankAccount', {
          payee_name: data.payee_name,
          payee_bank: data.payee_bank || '',
          payee_account: data.payee_account || '',
        })
    if (bankSaveRes?.success) {
      // 仅在银行账号实际写入成功后清除备注中的银行账号提醒标记，且绑定本次保存冻结的记录 ID
      const cleanNotes = data.notes ? data.notes.replace(/\[银行账号[^\]]*\]\s*/g, '').trim() : ''
      const targetId = saveEditingId || insertedId
      if (targetId && cleanNotes !== (data.notes || '')) {
        await window.api.crud.update('invoice', targetId, { notes: cleanNotes })
      }
      await loadBankAccountMap()
    } else {
      ElMessage.warning('发票已保存，但同步写入银行账号失败：' + (bankSaveRes?.error || '该账号可能已绑定其他收款人'))
    }
  }

  // 记住本次记账科目，供"保存并新增"的下一张和下次新增默认沿用。
  lastSavedReimbursementSubject.value = data.reimbursement_subject || ''

  if (addAnother) {
    // 保存并新增：不关闭弹窗，重置为新空表单（保留记账科目），连续录入下一张。
    pendingSourcePath.value = null
    clearParseConflictState()
    imageRotation.value = 0
    editingId.value = null
    resetForm({
      reimbursement_subject: lastSavedReimbursementSubject.value,
      summary: subjectSummaryForName(lastSavedReimbursementSubject.value)
    })
    lastFormReimbursementSubject.value = form.reimbursement_subject || ''
    formShowMoreSubjects.value = false
    fetchData()
    return
  }

  dialogVisible.value = false
  fetchData()
  } finally {
    savingLock = false
    saving.value = false
  }
}

async function handleDelete(row: Invoice) {
  // 记录和当前附件由主进程一起处理，失败时保留记录并恢复附件。
  try {
    const res = await window.api.crud.delete('invoice', row.id!)
    if (!res.success) { ElMessage.error(res.error || '删除失败'); return }
    ElMessage.success('已删除（文件已移入回收站）')
    fetchData()
  } catch (error) {
    ElMessage.error('删除失败：' + (error instanceof Error ? error.message : String(error)))
  }
}

async function handleBatchDelete() {
  if (selectedRows.value.length === 0) return
  let deleted = 0
  const failed: string[] = []
  for (const row of selectedRows.value) {
    try {
      const res = await window.api.crud.delete('invoice', row.id!)
      if (res.success) deleted++
      else failed.push(res.error || '删除失败')
    } catch (error) {
      failed.push(error instanceof Error ? error.message : String(error))
    }
  }
  selectedRows.value = []
  if (deleted) ElMessage.success(`已删除 ${deleted} 张发票（文件已移入回收站）`)
  if (failed.length) ElMessage.error(`${failed.length} 张未删除：${failed.slice(0, 3).join('；')}`)
  fetchData()
}

// 软挡警告的展示逻辑：按金额分级；同时给出疑似重复的关联记录信息。
//
// 分级读 pay_amount 而不是 total_amount：价税合计只有扫码票才有值，
// 手工录入的票那一列全空，按它分级会把一张 2400 元的重复票标成「低风险」。
//
// 金额分级同时是两件事：金额越大**损失越大**，金额越小也**越可能只是巧合**
//（同一天同一家便利店两笔 50 元很正常，两笔 2400 元基本不可能）。
// 单张录入的跨库查重提示。和批量录入弹窗是同一条通道、同一套规矩：
// 三要素（收款人 + 开票日期 + 金额）缺一不查，编辑现有记录时排除自己，
// 只提示不拦保存，查询失败静默跳过——它是提醒，不是门禁。
const formDupHint = ref('')
const formDupHintArchived = ref(false)

async function checkFormDuplicate() {
  formDupHint.value = ''
  formDupHintArchived.value = false
  const payeeName = String(form.payee_name ?? '').trim()
  const invoiceDate = normalizeInvoiceDate(form.invoice_date)
  const payAmount = Number(form.pay_amount)
  if (!payeeName || !invoiceDate || !Number.isFinite(payAmount) || payAmount === 0) return
  try {
    const res = await window.api.invoice.findSoftDuplicates({
      payeeName,
      invoiceDate,
      payAmount,
      // 编辑已有发票时别把自己算成重复
      excludeId: editingId.value ?? null,
    })
    const hits: any[] = res?.success ? (res.data ?? []) : []
    if (!hits.length) return
    const archived = hits.filter((hit) => hit.status === '已报销')
    formDupHintArchived.value = archived.length > 0
    const ids = hits.slice(0, 3).map((hit) => `#${hit.id}`).join('、')
    const more = hits.length > 3 ? ` 等 ${hits.length} 张` : ''
    formDupHint.value = archived.length
      ? `疑似与已报销的 ${ids}${more} 重复，请核对原件`
      : `疑似与 ${ids}${more} 重复`
  } catch {
    formDupHint.value = ''
  }
}

// 开票日期敲完失焦就地变成 2026-09-15；认不出来原样留着，
// 由保存时的校验说清原因——在输入框里悄悄清空比留着错值更让人摸不着头脑。
// 与批量录入弹窗共用 shared/invoiceDate 的同一份实现。
function formatInvoiceDateInput() {
  const normalized = normalizeInvoiceDate(form.invoice_date)
  if (normalized) form.invoice_date = normalized
}

function dupWarningAmount(row: Invoice): number {
  return Number(row.pay_amount || row.total_amount || 0)
}
function dupWarningText(row: Invoice): string {
  const ref = row.dup_warning_id
  const amount = dupWarningAmount(row)
  let level = '提示'
  if (amount >= 1000) level = '高风险'
  else if (amount >= 100) level = '中风险'
  return `疑似与记录 #${ref} 重复（收款人+开票日期+金额完全一致，${level}）。\n点击图标可消除此警告。`
}
function dupWarningClass(row: Invoice): string {
  const amount = dupWarningAmount(row)
  if (amount >= 1000) return 'dup-warn-high'
  if (amount >= 100) return 'dup-warn-mid'
  return 'dup-warn-low'
}

// 疑似重复确认对话框
const dupDialogVisible = ref(false)
const dupInfo = ref<{ current?: Invoice; existingId?: number; amountLevel?: string }>({})
// dup_warning_id 只存得下一个 id，而一张新票撞上历史里好几张是常态
// （快购达 900 元在现有库里就有 3 张）。标记保持单值不动表结构，
// 展开详情时按同一个 key 实时查全，见 invoiceDedup.listSoftDuplicates。
const dupMatches = ref<any[]>([])
const dupMatchesLoading = ref(false)
const dupMatchesHasArchived = computed(() => dupMatches.value.some((row) => row.status === '已报销'))

async function showDupDetail(row: Invoice) {
  dupInfo.value = {
    current: row,
    existingId: row.dup_warning_id!,
    amountLevel: dupWarningAmount(row) >= 1000 ? '高风险' : dupWarningAmount(row) >= 100 ? '中风险' : '低风险',
  }
  dupMatches.value = []
  dupDialogVisible.value = true
  dupMatchesLoading.value = true
  try {
    const res = await window.api.invoice.findSoftDuplicates({
      payeeName: row.payee_name,
      invoiceDate: row.invoice_date,
      payAmount: Number(row.pay_amount ?? row.total_amount ?? 0),
      excludeId: row.id,
    })
    dupMatches.value = res?.success ? (res.data ?? []) : []
  } catch {
    dupMatches.value = []
  } finally {
    dupMatchesLoading.value = false
  }
}

async function confirmDupWarning() {
  const row = dupInfo.value.current
  if (!row) return
  // 消除标记要留痕：否则习惯性点掉之后，没人知道这张票被谁在什么时候判成「不是重复」，
  // 这道防线也就废了。写进已有的 notes 列，不加列、跟着同步走。
  const stamp = localTodayDateString()
  const matched = dupMatches.value.length
    ? dupMatches.value.map((item) => `#${item.id}`).join('、')
    : `#${row.dup_warning_id ?? '?'}`
  const note = `${stamp} 人工核对：与 ${matched} 不是重复，已消除疑似重复标记`
  const notes = [String(row.notes ?? '').trim(), note].filter(Boolean).join('\n')
  await window.api.crud.update('invoice', row.id!, { dup_warning_id: null, notes })
  ElMessage.success('已消除疑似重复标记，核对记录写入备注')
  dupDialogVisible.value = false
  fetchData()
}

async function deletePendingFile(file: any) {
  try { await window.api.invoice.deleteFile(file.path) } catch {}
  try { await window.api.invoice.removeFromWatch(file.path) } catch {}
  try { await window.api.invoice.removePendingFile(file.path) } catch {}
  const next = new Set(pendingSelected.value)
  next.delete(file.path)
  pendingSelected.value = next
  removePendingFile(file.path)
  ElMessage.success(`已删除: ${file.name}`)
}

async function batchDeletePending() {
  const toDelete = pendingFiles.value.filter(f => pendingSelected.value.has(f.path))
  if (toDelete.length === 0) return
  for (const file of toDelete) {
    try { await window.api.invoice.deleteFile(file.path) } catch {}
    try { await window.api.invoice.removeFromWatch(file.path) } catch {}
    try { await window.api.invoice.removePendingFile(file.path) } catch {}
  }
  pendingSelected.value = new Set()
  pendingFiles.value = pendingFiles.value.filter(f => !toDelete.includes(f))
  ElMessage.success(`已删除 ${toDelete.length} 个文件`)
}

async function previewFile(filePath: string) {
  await window.api.invoice.openFile(filePath)
}

async function attachInvoiceFile(row: Invoice) {
  const res = await window.api.invoice.attachFileToRecord({
    invoiceId: Number(row.id),
    invoiceDate: row.invoice_date,
    invoiceNo: row.invoice_no,
    sellerName: row.seller_name,
    currentFilePath: row.file_path,
  })
  if (!res.success) {
    ElMessage.error('补传失败: ' + res.error)
    return
  }
  if (res.data?.canceled) return
  if (res.data?.invoice) {
    const idx = tableData.value.findIndex((item) => item.id === row.id)
    if (idx >= 0) tableData.value[idx] = res.data.invoice
  } else {
    await fetchData()
  }
  ElMessage.success(row.file_path ? '发票文件已重传' : '发票文件已补传')
}

// ---- 文件夹监控 ----

async function scanWatchDir() {
  const res = await window.api.invoice.scanWatchDir()
  if (res.success) {
    const scanned = res.data || []
    // 加载已持久化的处理状态
    const savedRes = await window.api.invoice.getPendingFiles()
    const savedMap = new Map<string, any>()
    if (savedRes.success) {
      for (const f of savedRes.data || []) savedMap.set(f.path, f)
    }
    const scannedPaths = new Set(scanned.map((f: any) => f.path))
    // 合并：扫描到的文件 + 已处理过的状态
    const merged = scanned.map((f: any) => {
      const saved = savedMap.get(f.path)
      if (saved) {
        return { ...f, parse_type: saved.parse_type, parse_reason: saved.parse_reason,
          parse_detail: saved.parse_detail, parsedData: saved.parsedData,
          mismatch_fields: saved.mismatch_fields, file_hash: saved.file_hash, missing: false }
      }
      return f
    })
    const missingSaved = Array.from(savedMap.values())
      .filter((f: any) => !scannedPaths.has(f.path))
      .map((f: any) => ({ ...f, missing: true }))
    setPendingFiles([...missingSaved, ...merged])
    enqueueUnrecognizedFiles(merged)
  }
}

function enqueueUnrecognizedFiles(files: any[]) {
  for (const file of files) {
    if (file.missing) continue
    if (file.parsedData && !shouldAutoProcessCachedFile(file)) continue
    window.api.invoice.enqueueProcess(file.path)
  }
}

function shouldAutoProcessCachedFile(file: any): boolean {
  const status = file?.parsedData?.import_status
  return status === 'AUTO_LOCAL_VERIFIED' || status === 'PENDING_PAYEE'
}

// 监控目录到达的文件：直接投递给主进程后台服务，渲染端不参与任何识别/入库工作。
// 主进程串行处理，每完成一张通过 invoice:processItemDone 事件回报结果。
// 这样无论有多少张图，UI 都保持响应。
async function startWatch() {
  const res = await window.api.invoice.startWatch()
  if (res.success) {
    watching.value = true
    window.api.invoice.onFileDetected((data) => {
      if (pendingFiles.value.find(f => f.path === data.path)) return
      prependPendingFile(data)
      window.api.invoice.enqueueProcess(data.path) // 立即返回，不 await
    })
  }
}

// 待入库成功累计计数，用一个 debounce 计时器一起提示用户，避免连续 toast 风暴。
let savedAccumulator = 0
let savedTimer: ReturnType<typeof setTimeout> | null = null
let manualAccumulator = 0

function summarizeBatchResult() {
  if (savedTimer) clearTimeout(savedTimer)
  savedTimer = setTimeout(() => {
    savedTimer = null
    const parts: string[] = []
    if (savedAccumulator > 0) parts.push(`${savedAccumulator} 张已自动入库`)
    if (manualAccumulator > 0) parts.push(`${manualAccumulator} 张需手工处理`)
    if (parts.length) ElMessage.success(parts.join('，'))
    savedAccumulator = 0
    manualAccumulator = 0
  }, 1500)
}

async function handleProcessItemDone(result: any) {
  if (!result?.filePath) return
  if (result.status === 'excel-imported') {
    await fetchData()
    ElMessage.success(`已从${result.sheetName ? `“${result.sheetName}”` : '表格'}导入 ${result.importedCount || 0} 条发票登记`)
    // 因开票日期空/写错被拦下的行必须单独说，否则用户只看到「导入 N 条」，
    // 不会意识到还有几行根本没进来。
    if (result.missingDateCount > 0) {
      const detail = (result.dateIssues || [])
        .slice(0, 5)
        .map((issue: { rowNumber: number; message: string }) => `第 ${issue.rowNumber} 行：${issue.message}`)
        .join('\n')
      ElMessage.warning({
        message: `其中 ${result.missingDateCount} 行因开票日期为空或写错未导入。${detail ? `\n${detail}` : ''}`,
        duration: 10000,
        showClose: true
      })
    }
    return
  }
  if (result.status === 'excel-skipped') {
    ElMessage.warning(result.reason || '表格未导入：未找到可导入的发票登记数据')
    return
  }
  if (result.status === 'excel-error') {
    ElMessage.error(result.reason || '发票登记表格导入失败')
    return
  }
  if (result.status === 'auto-saved') {
    // 自动入库的就从 pending 列表移除，并把主进程回读的新行增量插入表格。
    removePendingFile(result.filePath)
    if (result.invoiceData && matchesCurrentInvoiceFilter(result.invoiceData)) {
      tableData.value = [result.invoiceData, ...tableData.value]
    }
    savedAccumulator += 1
    summarizeBatchResult()
    return
  }
  if (result.status === 'duplicate') {
    // 重复文件已在导入目录内追加 duplicate 标记，pending 列表里移除
    removePendingFile(result.filePath)
    ElMessage.warning(result.reason || '重复发票已跳过')
    return
  }
  if (result.status === 'manual-needed') {
    // 字段缺失或冲突 → 留在 pending，标注原因，把已识别的字段挂上以便后续打开表单
    updatePendingFile(result.filePath, {
      parse_type: 'warning',
      parse_reason: result.reason || '需手工处理',
      parsedData: result.parsedData, // 用户点"处理"时直接用
    })
    manualAccumulator += 1
    summarizeBatchResult()
    return
  }
  if (result.status === 'error') {
    updatePendingFile(result.filePath, {
      parse_type: 'danger',
      parse_reason: result.reason || '识别失败',
    })
    return
  }
}

function canAutoSave(inv: Invoice, hasMismatch: boolean): boolean {
  if (hasMismatch) return false
  if (inv.total_amount == null) return false
  if (!inv.seller_name) return false
  if (inv.dup_warning_id) return false
  return true
  // 注意：银行账号匹配不作为自动入库的硬门槛，仅用于提醒和自动填充
}

async function persistPendingRecognition(file: any, reason: any, parsed: Invoice) {
  try {
    await window.api.invoice.savePendingFileState({
      filePath: file.path,
      fileName: file.name,
      fileSize: file.size,
      fileHash: file.file_hash,
      parseType: reason.parse_type,
      parseReason: reason.parse_reason,
      parseDetail: reason.parse_detail,
      parsedData: parsed,
      mismatchFields: conflictFieldNames.value,
    })
  } catch {
    // 持久化失败不阻塞当前表单/详情展示。
  }
}

function matchesCurrentInvoiceFilter(row: Invoice) {
  if (row.status && row.status !== '待报销') return false
  const kw = searchForm.keyword.trim()
  if (!kw) return true
  return [row.invoice_no, row.seller_name, row.payee_name, row.remark]
    .some((value) => String(value || '').includes(kw))
}

function fieldCount(result: any): number {
  return Object.keys(result?.fields || {}).filter((key) => result.fields[key] !== undefined && result.fields[key] !== null && result.fields[key] !== '').length
}

function sourceLabel(source?: string, meta?: any): string {
  const labels: Record<string, string> = { qr: '二维码', ocr: 'OCR(本地)', api: 'OCR(百度云)', pdf: 'PDF文本', ofd: 'OFD', manual: '手工' }
  if (source === 'ocr' && meta?.provider === 'baidu') return 'OCR(百度云)'
  return labels[source || ''] || (source || '未知')
}

function buildOcrRawLocal(results: any[], mergedFields: any): string {
  const sources: Record<string, any> = {}
  for (const r of results) {
    if (r.fields && Object.keys(r.fields).length > 0) {
      sources[r.source] = {
        fields: r.fields,
        confidence: r.confidence,
        errors: r.errors || [],
        timeMs: r.meta?.timeMs,
        blockCount: r.meta?.blockCount,
        engine: r.meta?.engine,
      }
    }
  }
  return JSON.stringify({ merged: mergedFields, sources }, null, 2)
}

function escapeHtml(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function detailHtml(lines: string[]): string {
  return lines.filter(Boolean).map(escapeHtml).join('<br />')
}

function plainParseDetail(raw: string | null | undefined): string {
  if (!raw) return ''
  return String(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

function formatDetailValue(value: any): string {
  if (value === undefined || value === null || value === '') return ''
  if (Array.isArray(value)) {
    return value.map(formatDetailValue).filter(Boolean).join('，')
  }
  if (typeof value === 'object') {
    const word = value.word ?? value.words ?? value.value ?? value.text
    if (word !== undefined && word !== null && word !== '') return String(word)
    return JSON.stringify(value)
  }
  return String(value)
}

function formatMappedFields(fields: Record<string, any> = {}): string[] {
  return Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `  映射字段 ${fieldLabel(mapParserFieldName(key))}=${formatDetailValue(value)}`)
}

function formatParsedDataSummary(parsedData: any): string {
  if (!parsedData) return ''
  const rows = [
    ['发票号码', parsedData.invoice_no],
    ['开票日期', parsedData.invoice_date],
    ['销售方', parsedData.seller_name],
    ['价税合计', parsedData.total_amount],
    ['不含税金额', parsedData.amount],
    ['税额', parsedData.tax_amount],
    ['识别层级', parsedData.ocr_level],
    ['金额来源', parsedData.amount_source ? amountSourceLabel(parsedData.amount_source) : ''],
    ['导入状态', parsedData.import_status],
  ]
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => `${label}: ${formatDetailValue(value)}`)
  return detailHtml(rows.length ? rows : ['已有识别缓存，但没有可展示的明细字段'])
}

function buildParseReason(file: any, parseRes: any, parsed: Invoice, hasMismatch: boolean) {
  if (!parseRes.success) {
    return {
      parse_type: 'danger',
      parse_reason: '解析失败',
      parse_detail: detailHtml([parseRes.error || '解析过程异常']),
    }
  }

  const merged = parseRes.data || {}
  const results = Array.isArray(merged.results) ? merged.results : []
  const detailLines = results.flatMap((result: any) => {
    const count = fieldCount(result)
    const errors = Array.isArray(result.errors) ? result.errors.filter(Boolean).join('；') : ''
    const lines = [`${sourceLabel(result.source, result.meta)}：${count > 0 ? `识别到 ${count} 项映射字段` : '未识别到有效映射字段'}${errors ? `；${errors}` : ''}`]
    lines.push(...formatMappedFields(result.fields || {}))
    if (result.source === 'qr' && result.rawText) lines.push(`  二维码原文=${result.rawText}`)
    return lines
  })

  const isImage = /\.(jpe?g|png|bmp|webp|tiff?)$/i.test(file.path || file.name || '')
  if (isImage && !results.some((result: any) => result.source === 'qr')) {
    detailLines.push('二维码：未识别到二维码（图片件无法自动获取销售方，请人工补录或走平台查验）')
  }

  const missing: string[] = []
  if (parsed.total_amount == null) missing.push('价税合计')
  if (!parsed.seller_name) missing.push('销方名称')

  if (hasMismatch) {
    detailLines.push(...parseMismatchRows.value.map((item) => `字段冲突：${item.label} ${item.values}`))
    return {
      parse_type: 'danger',
      parse_reason: '字段冲突',
      parse_detail: detailHtml(detailLines),
    }
  }

  if (missing.length) {
    detailLines.push(`自动入库要求：价税合计、销方名称都必须识别到；当前缺少 ${missing.join('、')}`)
    return {
      parse_type: 'warning',
      parse_reason: `缺少${missing.join('、')}`,
      parse_detail: detailHtml(detailLines),
    }
  }

  return {
    parse_type: 'warning',
    parse_reason: '入库失败',
    parse_detail: detailHtml(detailLines.concat('识别成功，但复制归档或写入数据库失败，请手工处理。')),
  }
}

async function autoSaveInvoice(inv: Invoice, sourcePath: string): Promise<boolean> {
  const data = { ...inv }
  delete data.id

  const ctx = { qrRaw: data.qr_raw, invoiceNo: data.invoice_no, invoiceCode: data.invoice_code }
  const archiveRes: any = await window.api.invoice.archiveFile(sourcePath, ctx)
  if (!archiveRes.success) {
    // 重复文件：追加 duplicate 标记，从监控队列移除。
    if (archiveRes.duplicate) {
      await window.api.invoice.quarantineFromWatch(sourcePath)
      return true
    }
    return false
  }
  data.file_path = archiveRes.data
  if (archiveRes.hash) data.file_hash = archiveRes.hash

  const res = await window.api.crud.insert('invoice', data)
  if (!res.success) {
    if (data.file_path) await window.api.invoice.deleteFile(data.file_path)
    return false
  }
  const newId = Number(res.data) || null

  // 用业务字段重命名归档文件，更新 DB 里的 file_path。
  if (data.file_path && newId) {
    const renameRes: any = await window.api.invoice.renameArchive({
      filePath: data.file_path,
      invoiceDate: data.invoice_date,
      invoiceNo: data.invoice_no,
      sellerName: data.seller_name,
    })
    if (renameRes?.success && renameRes.renamed && renameRes.data !== data.file_path) {
      await window.api.crud.update('invoice', newId, { file_path: renameRes.data })
    }
  }

  await window.api.invoice.removeFromWatch(sourcePath)
  removePendingFile(sourcePath)
  return true
}

// 识别阶段就命中"已有同哈希记录"——追加 duplicate 标记方便核查，不再开表单。
async function handleParseDuplicate(file: any, existing: any): Promise<boolean> {
  ElMessage.warning(`此文件已识别过（记录 #${existing.id}，发票号 ${existing.invoice_no || '空'}），已在导入目录内标记为 duplicate`)
  await window.api.invoice.quarantineFromWatch(file.path)
  removePendingFile(file.path)
  return true
}

// 重新解析（结构化 PDF/OFD + 二维码，OCR 已移除）：解析 → 套用入库规则
async function processFile(file: any) {
  clearParseConflictState()

  const parsed = emptyForm()

  // 已经被后台识别过（manual-needed）的文件直接复用结果，不再 OCR 一次。
  if (file.parsedData) {
    Object.assign(parsed, file.parsedData)
    // 标记冲突字段
    try {
      const mf = Array.isArray(file.parsedData.mismatch_fields)
        ? file.parsedData.mismatch_fields
        : (typeof file.parsedData.mismatch_fields === 'string' && file.parsedData.mismatch_fields
            ? JSON.parse(file.parsedData.mismatch_fields) : [])
      conflictFieldNames.value = mf || []
    } catch { /* ignore */ }
    resetForm(parsed)
    formShowMoreSubjects.value = false
    lastFormReimbursementSubject.value = form.reimbursement_subject || ''
    editingId.value = null
    pendingSourcePath.value = file.path
    showPreview.value = true
    dialogVisible.value = true
    return
  }

  const parseRes: any = await window.api.invoice.parseFile(file.path)
  if (parseRes.success && parseRes.data?.duplicate) {
    await handleParseDuplicate(file, parseRes.data.existing)
    return
  }
  if (parseRes.success && parseRes.data) {
    await applyMergedParseResult(parsed, parseRes.data)
  }
  const reason = buildParseReason(file, parseRes, parsed, parseMismatchRows.value.length > 0)

  if (canAutoSave(parsed, parseMismatchRows.value.length > 0)) {
    const ok = await autoSaveInvoice(parsed, file.path)
    if (ok) {
      fetchData()
      return
    }
  }
  updatePendingFile(file.path, { ...reason, parsedData: parsed })
  await persistPendingRecognition(file, reason, parsed)

  resetForm(parsed)
  formShowMoreSubjects.value = false
  lastFormReimbursementSubject.value = form.reimbursement_subject || ''
  editingId.value = null
  pendingSourcePath.value = file.path
  showPreview.value = true
  dialogVisible.value = true

  if (parseMismatchRows.value.length) {
    ElMessage.warning('存在字段冲突，请核对红框字段后保存')
  } else if (!parsed.invoice_no && !parsed.total_amount && !parsed.seller_name) {
    ElMessage.info('未能自动识别关键信息，请手工录入')
  }
}

const parseDetailLoading = ref(false)

function extractOcrRaw(raw: any): any {
  if (!raw) return null
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) } catch { return null }
  }
  if (typeof raw === 'object') return raw
  return null
}

function convertLegacyOcrRaw(raw: any): any {
  // api 原本错写成 local_ocr，与主进程的映射不一致；OCR 移除时一并改回 platform_verify。
  const sourceMap: Record<string, string> = {
    qr: 'qr', pdf: 'pdf', ofd: 'ofd', api: 'platform_verify',
  }
  const steps: any[] = []
  for (const [src, data] of Object.entries(raw.sources || {})) {
    // OCR 已移除，老缓存里的 ocr 来源不再还原成步骤——界面上已经没有对应的列。
    if (src === 'ocr') continue
    const d: any = data
    const hasFields = d.fields && Object.keys(d.fields).length > 0
    steps.push({
      step: sourceMap[src] || src,
      status: hasFields ? (d.errors?.length ? 'partial' : 'success') : 'fail',
      fields: d.fields || {},
      confidence: d.confidence,
      errors: d.errors || [],
      engine: d.engine,
      timeMs: d.timeMs,
    })
  }
  return { steps, merged: raw.merged || {}, classification: null }
}

async function showParseDetail(file: any) {
  // 立即打开弹窗，避免卡顿
  parseDetailTitle.value = `识别详情 - ${file.name}`
  parseDetailContent.value = file.parse_detail || ''
  ocrStepsRaw.value = null
  parseDetailLoading.value = false
  parseDetailVisible.value = true

  // 已有识别结果 → 直接展示
  let existingRaw = extractOcrRaw(file.parsedData?.ocr_raw)
  if (existingRaw && !existingRaw.steps && existingRaw.sources) {
    existingRaw = convertLegacyOcrRaw(existingRaw)
  }
  if (existingRaw && Array.isArray(existingRaw.steps) && existingRaw.steps.length) {
    ocrStepsRaw.value = existingRaw
    return
  }
  if (file.parse_detail || file.parsedData) {
    parseDetailContent.value = file.parse_detail || formatParsedDataSummary(file.parsedData)
    return
  }
  if (file.missing) {
    parseDetailContent.value = detailHtml(['源文件已删除；当前只有待处理记录，没有可重跑识别的原文件。'])
    return
  }

  // 没识别过 → 异步识别，期间显示 loading
  parseDetailLoading.value = true
  try {
    clearParseConflictState()
    const parsed = emptyForm()
    const parseRes: any = await window.api.invoice.parseFile(file.path)
    if (parseRes.success && parseRes.data?.duplicate) {
      parseDetailVisible.value = false
      await handleParseDuplicate(file, parseRes.data.existing)
      return
    }
    if (parseRes.success && parseRes.data) {
      await applyMergedParseResult(parsed, parseRes.data)
      // parseFile 返回的 merged 包含 results 数组（每个源），转成 steps 格式
      ocrStepsRaw.value = buildStepsFromMergedResult(parseRes.data)
    }
    const reason = buildParseReason(file, parseRes, parsed, parseMismatchRows.value.length > 0)
    updatePendingFile(file.path, { ...reason, parsedData: parsed })
    await persistPendingRecognition(file, reason, parsed)
  } finally {
    parseDetailLoading.value = false
  }
}

// 把 parseInvoiceFile 返回的 merged result（results 数组）转成 steps 数组
// （用于"还没走完整 processInvoiceFile 流程"的展示场景）
function buildStepsFromMergedResult(merged: any): any {
  if (!merged || !Array.isArray(merged.results)) return null
  const stepMap: Record<string, string> = {
    qr: 'qr', pdf: 'pdf', ofd: 'ofd', api: 'platform_verify',
  }
  const steps = merged.results
    .filter((r: any) => r?.source !== 'ocr')
    .map((r: any) => ({
    step: stepMap[r.source] || r.source,
    status: r.errors?.length ? (Object.keys(r.fields || {}).length ? 'partial' : 'fail')
            : (Object.keys(r.fields || {}).length ? 'success' : 'fail'),
    fields: r.fields || {},
    confidence: r.confidence,
    errors: r.errors || [],
    engine: r.meta?.engine,
    timeMs: r.meta?.timeMs,
  }))
  // 补齐 platform_verify 状态。原来这里还会造一条 baidu_ocr「未触发」的占位行，
  // 纯粹为了让界面上那一列有东西显示；OCR 移除后连同那一列一并删掉。
  if (!steps.some((s: any) => s.step === 'platform_verify')) {
    steps.push({ step: 'platform_verify', status: 'not_called', reason: '未触发', fields: {} })
  }
  return { steps, merged: merged.fields || {}, classification: null }
}

async function applyMergedParseResult(target: Invoice, merged: any) {
  const mapped = mapParserFieldsToInvoice(merged.fields || {})
  Object.assign(target, mapped)
  target.verify_status = merged.verify_status || 'pending'
  target.verify_source = merged.verify_source || ''
  target.confidence = typeof merged.confidence === 'number' ? merged.confidence : undefined
  const qrResult = Array.isArray(merged.results) ? merged.results.find((r: any) => r.source === 'qr' && r.rawText) : null
  if (qrResult?.rawText) target.qr_raw = qrResult.rawText
  // 保存 OCR 原始字段
  target.ocr_raw = buildOcrRawLocal(merged.results || [], merged.fields || {})
  const mismatchFields = Array.isArray(merged.mismatch) ? merged.mismatch.map((m: any) => mapParserFieldName(m.field)).filter(Boolean) : []
  target.mismatch_fields = JSON.stringify(mismatchFields)
  conflictFieldNames.value = mismatchFields
  parseMismatchRows.value = buildMismatchRows(merged.mismatch || [])
  await applyBusinessDefaults(target, merged.fields || {})
}

// 发票解析完成后的业务默认值。
// - 销方 → 收款人；价税合计 → 支付金额（用户报账时几乎总是这样，省一次抄写）
// - 项目明细 → 备注（多行原文，方便查账时核对发票真实内容）
// - 含"工程"/"维修"字样 → 报账科目=维修（护）费，摘要=支付维修（护）费
async function applyBusinessDefaults(target: Invoice, parsedFields: Record<string, any>) {
  let matches: any[] = []
  if (target.payee_name) {
    const res = await window.api.crud.search('bankAccount', { keyword: target.payee_name })
    matches = res.success ? (res.data || []) : []
  }
  applyParsedInvoiceDefaults(target, parsedFields, matches)
}

function mapParserFieldsToInvoice(fields: Record<string, any>): Partial<Invoice> {
  return sharedMapParserFieldsToInvoice(fields) as Partial<Invoice>
}

function buildMismatchRows(mismatch: any[]) {
  return buildInvoiceMismatchRows(mismatch)
}

function mapParserFieldName(field: string): string {
  return sharedMapParserFieldName(field)
}

function fieldLabel(field: string) {
  return invoiceFieldLabel(field)
}

function waitForFirstPaint() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

async function initializeInvoicePage() {
  await nextTick()
  await waitForFirstPaint()

  const dirRes = await window.api.invoice.getWatchDir()
  if (dirRes.success) watchDir.value = dirRes.data!

  await Promise.all([fetchData(), loadSubjects()])
  void loadReimbursementPrintOptions()
  void syncMobileInvoices(true)
  await scanWatchDir()
  await startWatch()
}

onMounted(() => {
  // 主进程后台处理服务的进度和事件回报
  window.api.invoice.onProcessProgress((p) => {
    procProgress.queued = p.queued
    procProgress.inflight = p.inflight
    procProgress.done = p.done
    procProgress.total = p.total
    procProgress.currentName = p.currentName || ''
  })
  window.api.invoice.onProcessItemDone((r) => { void handleProcessItemDone(r) })

  void loadMobileAuthStatus()
  void initializeInvoicePage()
})

onUnmounted(() => {
  window.api.invoice.offFileDetected()
  window.api.invoice.offProcessProgress()
  window.api.invoice.offProcessItemDone()
})
</script>

<style scoped>
.invoice-page {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.dup-warn-high   { color: #f56c6c; font-size: 16px; font-weight: bold; }
.dup-warn-mid    { color: #e6a23c; font-size: 16px; }
.dup-warn-low    { color: #909399; font-size: 14px; }
/* 录入当场的行内提醒：撞上待报销橙色（撤一条就行），
   撞上已报销红色（钱已经付过一次了）。与批量录入弹窗同一口径。 */
.dup-hit          { color: var(--el-color-warning); font-size: 12px; line-height: 1.6; }
.dup-hit-archived { color: var(--el-color-danger); font-size: 12px; line-height: 1.6; font-weight: 600; }
.dup-key-note    { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.7; margin: 6px 0; }
.dup-warn-strong { color: #f56c6c; font-size: 13px; margin: 8px 0 0; }
.dup-actions-hint{ padding-left: 20px; line-height: 1.9; margin: 8px 0 0; }
/* 「无日期」= 没有查重保护。灰字、不刺眼：它是允许的状态，不是错误；
   但必须看得见，否则盲区就成了隐形的。 */
.dup-nocover     { color: #909399; font-size: 11px; border: 1px solid #dcdfe6; border-radius: 3px; padding: 0 3px; cursor: default; }
.field-mismatch-warn { color: #e6a23c; font-weight: bold; }
.missing-account-warn { color: #f56c6c; font-weight: bold; }
.amount-need-check { color: #f56c6c; font-weight: bold; }
.payee-is-unit-warn { color: #e6a23c; font-weight: bold; }
.payee-unit-icon { margin-left: 2px; font-size: 14px; }
.payee-type-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
}
.advance-original-payee {
  color: #606266;
}

:deep(.row-missing-account) { background-color: #fef0f0 !important; }
:deep(.row-payee-is-unit) { background-color: #fdf6ec !important; }
.ocr-progress    { padding: 4px 12px; background: #f5f7fa; border-radius: 4px; margin: 4px 0; }
.ocr-progress-label { font-size: 12px; color: #606266; display: block; margin-bottom: 4px; }
.ocr-progress-hint  { color: #409eff; margin-left: 6px; }
.watch-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  flex-wrap: wrap;
  gap: 8px;
}
.watch-info {
  display: flex;
  align-items: center;
  gap: 8px;
}
.watch-actions {
  display: flex;
  gap: 6px;
  align-items: center;
}
.mobile-account-dialog {
  display: grid;
  gap: 12px;
}
.mobile-account-form {
  border-bottom: 1px solid #ebeef5;
  padding-bottom: 10px;
}
.mobile-account-form :deep(.el-form-item) {
  margin-bottom: 10px;
}
.mobile-account-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.dialog-header {
  display: flex;
  align-items: center;
  gap: 12px;
}
.dialog-body {
  display: flex;
  gap: 12px;
}
.dialog-body.with-preview .invoice-form {
  flex: 0 0 540px;
  max-height: 75vh;
  overflow-y: auto;
  order: 2;
}
.dialog-body .preview-pane {
  flex: 1;
  min-height: 75vh;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  overflow: hidden;
  background: #fafafa;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  order: 1;
}
.preview-rotate-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: #fff;
  border-bottom: 1px solid #e4e7ed;
}
.preview-image-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;
  min-height: 0;
}
.preview-frame {
  width: 100%;
  flex: 1;
  border: 0;
}
.preview-image {
  max-width: 100%;
  object-fit: scale-down;
  display: block;
  flex-shrink: 0;
  transition: transform 0.3s ease;
}
.preview-fallback {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.batch-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  margin-bottom: 8px;
  background: #ecf5ff;
  border-radius: 4px;
  font-size: 13px;
  color: #409eff;
}
.row-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
}
.row-actions .el-button + .el-button {
  margin-left: 0;
}
.pending-section {
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  margin-bottom: 10px;
  background: #fafafa;
}
.pending-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  font-size: 13px;
  font-weight: 500;
  border-bottom: 1px solid #e4e7ed;
}
.pending-header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.pending-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pending-stat {
  color: #909399;
  font-weight: normal;
  font-size: 12px;
}
.pending-list {
  max-height: 260px;
  overflow-y: auto;
}
.pending-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: 13px;
  border-bottom: 1px solid #f0f0f0;
}
.pending-item:last-child {
  border-bottom: none;
}
.pending-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pending-size {
  color: #909399;
  font-size: 12px;
}
.pending-mobile-item {
  align-items: flex-start;
  gap: 10px;
}
.pending-mobile-main {
  flex: 1;
  min-width: 260px;
}
.pending-mobile-title,
.pending-mobile-meta,
.pending-mobile-payee,
.pending-mobile-actions {
  display: flex;
  align-items: center;
}
.pending-mobile-title {
  gap: 8px;
  font-weight: 600;
  color: #303133;
}
.pending-mobile-title > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pending-mobile-meta {
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 4px;
  color: #606266;
  font-size: 12px;
}
.pending-mobile-payee {
  flex: 1.2;
  min-width: 380px;
  gap: 8px;
  flex-wrap: wrap;
}
.pending-mobile-input {
  width: 120px;
}
.pending-mobile-bank {
  width: 170px;
}
.pending-mobile-account {
  width: 150px;
}
.pending-mobile-vendor-account {
  color: #909399;
  font-size: 12px;
}
.pending-mobile-actions {
  gap: 8px;
}
.parse-detail {
  max-height: 60vh;
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  background: #fafafa;
  color: #303133;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.8;
  white-space: normal;
}
/* 识别详情面板 */
.parse-detail-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 80px 20px;
  color: #909399;
  font-size: 14px;
}
.parse-detail-loading .el-icon {
  font-size: 24px;
}
.ocr-steps-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ocr-steps-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ocr-steps-flow {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.ocr-step-card {
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  padding: 8px 12px;
  min-width: 130px;
  font-size: 12px;
  background: #fafafa;
}
.ocr-step-card .step-name {
  font-weight: bold;
  color: #303133;
  margin-bottom: 4px;
}
.ocr-step-card .step-status {
  font-size: 13px;
  margin-bottom: 4px;
}
.ocr-step-card .step-meta {
  color: #909399;
  font-size: 11px;
  line-height: 1.5;
}
.ocr-step-card .step-reason {
  color: #909399;
  font-style: italic;
  font-size: 11px;
  margin-top: 4px;
}
.ocr-step-card .step-errors {
  color: #f56c6c;
  font-size: 11px;
  margin-top: 4px;
  word-break: break-all;
}
.ocr-step-card.step-success { border-left: 3px solid #67c23a; }
.ocr-step-card.step-partial { border-left: 3px solid #e6a23c; }
.ocr-step-card.step-fail { border-left: 3px solid #f56c6c; }
.ocr-step-card.step-not_called { border-left: 3px solid #c0c4cc; background: #fafafa; opacity: 0.7; }
.ocr-step-card.step-quota_exhausted { border-left: 3px solid #e6a23c; opacity: 0.85; }

.ocr-fields-compare {
  margin-top: 8px;
}
.compare-header {
  margin-bottom: 6px;
  font-size: 13px;
}
.value-diff {
  color: #f56c6c;
  font-weight: 500;
}
.value-cross-match {
  display: inline-block;
  padding: 0 4px;
  border: 1px solid #67c23a;
  border-radius: 4px;
  color: #2f8f46;
  font-weight: 500;
  background: #f0f9eb;
}
.final-value {
  color: #409eff;
  font-weight: 500;
}
.reimburse-package {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.reimburse-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  background: #f7f9fb;
}
.draft-subject-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.draft-subject-select {
  flex: 1;
  min-width: 0;
}
:global(.subject-more-option) {
  border-top: 1px solid #ebeef5;
  color: #337ecc;
  font-weight: 600;
}
.reimburse-printer-select {
  width: 210px;
}
.reimburse-printer-label {
  color: #606266;
  font-size: 13px;
  white-space: nowrap;
}
.reimburse-tabs :deep(.el-tabs__content) {
  overflow: visible;
}
.reimburse-print-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.print-sheet {
  padding: 18px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  background: #fff;
}
.voucher-print-root {
  overflow-x: auto;
}
.voucher-print-sheet {
  width: 230mm;
  min-height: 132mm;
  box-sizing: border-box;
  padding: 0;
}
.voucher-template-sheet {
  position: relative;
  width: 230mm;
  height: 132mm;
  box-sizing: border-box;
  background-color: #fff;
  background-repeat: no-repeat;
  background-position: 0 0;
  background-size: 100% 100%;
  overflow: hidden;
}
.voucher-template-field {
  position: absolute;
  box-sizing: border-box;
  display: block;
  /* 只按实物坐标定位；实际字形由打印前边界检查保护，避免固定16px框削掉字体底部。 */
  overflow: visible;
  color: #000;
  font-family: var(--voucher-font, SimSun, "宋体", serif);
  line-height: 1.16;
  white-space: nowrap;
  /* 套打对位：字段整体相对模板挪动，屏幕上看到的位移就是打印出来的位移。 */
  transform: translate(var(--voucher-offset-x, 0mm), var(--voucher-offset-y, 0mm));
}
.voucher-template-field-multiline {
  white-space: pre-wrap;
  line-height: 1.25;
}
.print-sheet h2 {
  margin: 0 0 14px;
  text-align: center;
  font-size: 15pt;
  font-weight: 700;
}
.voucher-meta {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 18px;
  margin-bottom: 12px;
  font-size: 13px;
}
.print-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 13px;
}
.print-table th,
.print-table td {
  border: 1px solid #303133;
  padding: 6px 8px;
  line-height: 1.45;
  word-break: break-word;
}
.print-table th {
  text-align: center;
  background: #f2f6fc;
}
.print-table .money {
  text-align: right;
}
.import-print-table {
  min-width: 980px;
  table-layout: auto;
}
/* 报账明细表：整张表按内容收缩后居中，不再撑满纸面。
   撑满时富余宽度会摊给各列，内容短的时候列就显得空。 */
.detail-print-table {
  table-layout: auto;
  width: auto;
  max-width: 100%;
  margin: 0 auto;
  font-size: 10pt;
}
.detail-print-table .money {
  white-space: nowrap;
}
/* 序号列表头本来就居中，单元格走默认左对齐，两边对不齐。 */
.detail-print-table td:first-child {
  text-align: center;
}
/* 收款人吃掉大部分宽度后序号列会被挤到"序/号"两行，钉住不换行。 */
.detail-print-table th:first-child {
  white-space: nowrap;
}
/* 列宽：收款人目标 12cm，记账科目与金额各不少于 2.5cm，内容超出再自动加宽。
   只写在表头单元格上——自动布局按整列取最大值定宽，而合计行是 colspan 合并单元格，
   写在 td 上会用 nth-child 错位命中金额列。
   收款人用 width 而不是 min-width：12+2.5+2.5+序号 ≈ 18.1cm 超过纸面可用的 17cm
   （A4 减左右各 2cm），min-width 是硬下限会把表顶出纸外、打印裁掉一截；
   width 是软目标，放得下就给 12cm，放不下自动收窄。想真拿到 12cm 就把左右边距调小。 */
.detail-print-table thead th:nth-child(2) {
  width: 120mm;
}
.detail-print-table thead th:nth-child(3),
.detail-print-table thead th:nth-child(4) {
  min-width: 25mm;
}
/* 表头不要底色，打印出来才是干净的白底黑框。 */
.detail-print-table th {
  background: transparent;
}
/* 纸张预览由实际字体和最终比例分页；同一份页面直接用于打印。 */
.reimburse-print-root:not(.voucher-print-root) {
  font-family: var(--report-font, SimSun, "宋体", serif);
}
.reimbursement-generated-pages { display: none; }
.reimburse-print-root.a4-frame .reimbursement-preview-source { display: none; }
.reimburse-print-root.a4-frame .reimbursement-generated-pages { display: block; }
.reimbursement-preview-error { padding: 10px 12px; color: #a12622; background: #fff2ee; font-size: 13px; }
.detail-print-table th, .detail-print-table td { padding: 1.3mm 1.8mm; line-height: 1.35; }
.print-table .money { font-variant-numeric: tabular-nums; }
.print-table tr { break-inside: avoid; page-break-inside: avoid; }
@media screen {
  .reimburse-print-root.a4-frame { padding: 16px; overflow-x: auto; background: #7f8288; border-radius: 4px; }
  .reimburse-print-root.a4-frame .print-preview-page {
    margin: 0 auto 24px !important; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35); background: #fff;
  }
  .print-preview-page[data-paper="small"] .print-report-area { border-bottom: 1px dashed #aaa; box-sizing: border-box; }
  .report-preview-page-label { position: absolute; left: 15mm; bottom: 5mm; font: 12px sans-serif; color: #777; }
}
@media print {
  :global(body *) {
    visibility: hidden !important;
  }
  .reimburse-print-root,
  .reimburse-print-root * {
    visibility: visible !important;
  }
  .reimbursement-preview-source,
  .reimbursement-preview-error,
  .report-preview-page-label,
  .reimbursement-preview-measuring { display: none !important; }
  .reimbursement-generated-pages { display: block !important; }
  .print-preview-page {
    height: 297mm !important; margin: 0 !important; box-shadow: none;
    break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always;
  }
  .print-preview-page:last-child { break-after: auto; page-break-after: auto; }
  .reimburse-print-root {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    display: block;
    color: #000;
    background: #fff;
  }
  .reimburse-no-print,
  :deep(.el-dialog__header),
  :deep(.el-dialog__footer) {
    display: none !important;
  }
  .print-sheet {
    border: none;
    border-radius: 0;
    padding: 0;
    margin: 0;
  }
  .voucher-print-root,
  .voucher-print-sheet {
    width: 230mm;
  }
  .voucher-print-sheet {
    min-height: 132mm;
    box-sizing: border-box;
    padding: 0;
  }
  .voucher-template-sheet {
    width: 230mm;
    height: 132mm;
    background-image: none !important;
  }
  .page-break {
    page-break-before: always;
  }
  @page {
    size: A4 portrait;
    margin: 12mm;
  }
}
.invoice-form .el-input-number {
  width: 100%;
}
.mismatch-alert {
  margin-bottom: 12px;
}
.mismatch-list {
  line-height: 1.8;
  font-size: 13px;
}
.conflict-field :deep(.el-input__wrapper),
.conflict-field :deep(.el-input-number .el-input__wrapper),
.conflict-field :deep(.el-select__wrapper) {
  box-shadow: 0 0 0 1px var(--el-color-danger) inset;
}
.mobile-auth-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  background: #f5f7fa;
  font-size: 13px;
  color: #303133;
}
.mobile-auth-unpaired {
  color: #b88230;
}
.mobile-auth-banner-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.mobile-auth-tip {
  margin-left: 84px;
  font-size: 12px;
  line-height: 1.5;
  color: #909399;
}
.mobile-auth-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
</style>
