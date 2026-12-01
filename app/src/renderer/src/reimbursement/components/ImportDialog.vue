<template>
  <div class="import-page" :class="{ 'import-page--embedded': props.embedded }">
    <h2 v-if="props.title">{{ props.title }}</h2>
    
    <el-steps :active="activeStep" finish-status="success" simple style="margin-bottom: 20px">
      <el-step title="选择文件" />
      <el-step title="字段映射" />
      <el-step title="预览与执行" />
    </el-steps>

    <!-- Step 1 -->
    <div v-if="activeStep === 0" class="step-content">
      <el-form label-width="120px">
        <el-form-item label="目标数据表">
          <el-select v-model="selectedTable" placeholder="请选择目标表" :disabled="props.lockedTable">
            <el-option label="支付凭证" value="payment_voucher" />
            <el-option label="凭证明细" value="voucher_detail" />
            <el-option label="发票登记" value="invoice" />
            <el-option label="一体化" value="integration" />
            <el-option label="余额表" value="balance" />
            <el-option label="银行账号" value="bank_account" />
            <el-option label="记账科目" value="account_subject" />
            <el-option label="学校对照表" value="school_ref" />
          </el-select>
        </el-form-item>
        <el-form-item label="重复策略">
          <el-radio-group v-model="duplicateStrategy">
            <el-radio value="skip">跳过重复</el-radio>
            <el-radio value="overwrite">覆盖原有</el-radio>
            <el-radio value="append">直接追加</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="Excel文件">
          <el-input v-model="filePath" readonly placeholder="请选择 .xlsx 文件">
            <template #append>
              <el-button @click="chooseFile">选择文件</el-button>
            </template>
          </el-input>
        </el-form-item>
      </el-form>
      <div class="actions">
        <el-button v-if="!props.lockedTable" @click="downloadTemplate">下载导入模板</el-button>
        <el-button type="primary" :disabled="!filePath || !selectedTable" @click="readHeaders">下一步</el-button>
      </div>
    </div>

    <!-- Step 2 -->
    <div v-if="activeStep === 1" class="step-content">
      <el-table :data="mappingData" border>
        <el-table-column prop="excelHeader" label="Excel 列名" />
        <el-table-column label="映射到数据库字段">
          <template #default="{ row }">
            <el-select v-model="row.dbField" clearable placeholder="不映射">
              <el-option v-for="col in dbColumns" :key="col" :label="col" :value="col" />
            </el-select>
          </template>
        </el-table-column>
      </el-table>
      <div class="actions">
        <el-button @click="activeStep = 0">上一步</el-button>
        <el-button type="primary" @click="previewData">下一步</el-button>
      </div>
    </div>

    <!-- Step 3 -->
    <div v-if="activeStep === 2" class="step-content">
      <h3>预览前 10 行</h3>
      <el-table :data="previewRows" border size="small" style="margin-bottom: 20px">
        <el-table-column v-for="col in selectedDbFields" :key="col" :prop="col" :label="col" />
      </el-table>
      <div class="actions">
        <el-button @click="activeStep = 1">上一步</el-button>
        <el-button type="success" @click="executeImport" :loading="isImporting">开始导入</el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage } from 'element-plus'

const props = withDefaults(defineProps<{
  defaultTable?: string
  lockedTable?: boolean
  title?: string
  embedded?: boolean
}>(), {
  defaultTable: '',
  lockedTable: false,
  title: '数据导入',
  embedded: false,
})

const emit = defineEmits<{
  (event: 'finished'): void
}>()

const activeStep = ref(0)
const selectedTable = ref(props.defaultTable)
const duplicateStrategy = ref('skip')
const filePath = ref('')
const excelHeaders = ref<string[]>([])
const mappingData = ref<{ excelHeader: string, dbField: string }[]>([])
const previewRows = ref<any[]>([])
const isImporting = ref(false)

// 简单的字典，后续可以从 DB PRAGMA 动态获取或由 props 传入
const tableColumns: Record<string, string[]> = {
  payment_voucher: ['seq_no', 'budget_unit', 'voucher_no', 'fund_source', 'func_subject', 'dept_eco_class', 'gov_eco_class', 'project_name', 'pay_amount', 'pay_date', 'settle_date', 'pay_method', 'settle_method', 'voucher_status', 'payee_name', 'payee_account', 'payee_bank', 'summary', 'is_gov_procurement', 'created_date', 'operator', 'indicator_no', 'indicator_summary', 'fund_nature'],
  voucher_detail: ['budget_unit', 'voucher_type', 'voucher_no', 'subject_code', 'subject_name', 'debit', 'credit', 'summary', 'attachment_count', 'voucher_month'],
  invoice: ['payee_name', 'pay_amount', 'payee_account', 'payee_bank', 'subject_id', 'archived', 'created_at'],
  integration: ['pay_amount', 'summary', 'budget_unit', 'budget_project', 'gov_eco_class', 'dept_eco_class', 'payee_name', 'payee_account', 'payee_bank', 'indicator_source', 'balance_id', 'archived', 'created_at'],
  balance: ['unit_name', 'dept_eco_class', 'indicator_source', 'plan_available', 'reimbursed_this_time', 'remaining', 'is_public_fund'],
  bank_account: ['payee_name', 'payee_account', 'payee_bank', 'created_at', 'source'],
  account_subject: ['name', 'sort_order', 'is_common', 'budget_project', 'gov_eco_class', 'dept_eco_class', 'indicator_source', 'default_summary'],
  school_ref: ['unit_code', 'unit_name', 'budget_unit', 'school_short', 'school_code', 'stage']
}

const dbColumns = computed(() => tableColumns[selectedTable.value] || [])
const selectedDbFields = computed(() => mappingData.value.filter(m => m.dbField).map(m => m.dbField))

const chooseFile = async () => {
  const res = await window.api.import.chooseFile()
  if (res.success && !res.canceled && res.filePath) filePath.value = res.filePath
}

const downloadTemplate = () => {
  ElMessage.info('模板下载功能：将拷贝 resources/templates 到您的下载目录')
}

const readHeaders = async () => {
  const res = await window.api.import.readHeaders(filePath.value)
  if (res.success) {
    excelHeaders.value = (res as any).headers
    const allowedCols = new Set(dbColumns.value)
    // Auto map simple heuristic
    mappingData.value = (res as any).headers.map((h: string) => {
      // 真实项目中可以加载预置默认模板
      const alias: Record<string, string> = {
        '年月': 'year_month',
        '预算单位': 'budget_unit',
        '凭证编号': 'voucher_no',
        '凭证号': 'voucher_no',
        '资金来源': 'fund_source',
        '资金性质': 'fund_nature',
        '功能科目': 'func_subject',
        '功能分类': 'func_subject',
        '部门经济分类': 'dept_eco_class',
        '政府经济分类': 'gov_eco_class',
        '项目名称': 'project_name',
        '金额': 'pay_amount',
        '支付金额': 'pay_amount',
        '清算日期': 'settle_date',
        '支付方式': 'pay_method',
        '结算方式': 'settle_method',
        '收款人': 'payee_name',
        '收款人名称': 'payee_name',
        '收款单位': 'payee_name',
        '开户行': 'payee_bank',
        '收款人账号': 'payee_account',
        '收款账号': 'payee_account',
        '银行账号': 'payee_account',
        '账号': 'payee_account',
        '收款银行': 'payee_bank',
        '收款人开户行': 'payee_bank',
        '开户银行': 'payee_bank',
        '摘要': 'summary',
        '指标来源': 'indicator_source',
        '借方金额': 'debit',
        '贷方金额': 'credit',
        '会计科目': 'subject_name',
        '科目名称': 'name',
        '记账科目': 'name',
        '序号': 'sort_order',
        '排序号': 'sort_order',
        '常用': 'is_common',
        '常用科目': 'is_common',
        '是否常用': 'is_common',
        '预算项目': 'budget_project',
        '政府经济分类编码': 'gov_eco_class',
        '部门经济分类编码': 'dept_eco_class',
        '默认摘要': 'default_summary',
        '来源': 'source',
      }
      const candidate = alias[h] || ''
      return { excelHeader: h, dbField: allowedCols.has(candidate) ? candidate : '' }
    })
    activeStep.value = 1
  } else {
    ElMessage.error('读取 Excel 失败: ' + res.error)
  }
}

const previewData = async () => {
  const mapping: Record<string, string> = {}
  mappingData.value.forEach(m => {
    if (m.dbField) mapping[m.excelHeader] = m.dbField
  })
  
  if (Object.keys(mapping).length === 0) {
    ElMessage.warning('请至少映射一个字段')
    return
  }

  const res = await window.api.import.preview(filePath.value, mapping)
  if (res.success) {
    previewRows.value = (res as any).rows
    activeStep.value = 2
  } else {
    ElMessage.error('预览失败: ' + res.error)
  }
}

const executeImport = async () => {
  const mapping: Record<string, string> = {}
  mappingData.value.forEach(m => {
    if (m.dbField) mapping[m.excelHeader] = m.dbField
  })

  isImporting.value = true
  const res = await window.api.import.execute({
    filePath: filePath.value,
    tableName: selectedTable.value,
    mapping,
    duplicateStrategy: duplicateStrategy.value
  })
  isImporting.value = false

  if (res.success) {
    const inserted = Number((res as any).insertedCount || 0)
    const skipped = Number((res as any).skippedCount || 0)
    if (inserted <= 0) {
      ElMessage.warning(
        skipped > 0
          ? `未写入新记录（共跳过 ${skipped} 条重复或无效行）`
          : '未导入任何有效记录，请检查字段映射或表格内容'
      )
      return
    }
    ElMessage.success(`导入成功，共写入 ${inserted} 条记录${skipped > 0 ? `，跳过 ${skipped} 条` : ''}`)
    activeStep.value = 0
    filePath.value = ''
    selectedTable.value = props.defaultTable
    emit('finished')
  } else {
    ElMessage.error('导入失败: ' + res.error)
  }
}
</script>

<style scoped>
.import-page {
  max-width: 800px;
  margin: 0 auto;
}
.import-page--embedded {
  max-width: none;
}
.import-page--embedded h2 {
  display: none;
}
.step-content {
  margin-top: 30px;
}
.actions {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
