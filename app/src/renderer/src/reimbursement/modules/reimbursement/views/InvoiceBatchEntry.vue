<template>
  <el-dialog :model-value="modelValue" title="新增发票 · 批量录入" width="min(1280px, 96vw)"
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving"
    @update:model-value="close">
    <el-alert title="每行一张发票，金额和摘要必填，其余选填。公共信息会用于每张发票。"
      type="info" :closable="false" show-icon />
    <el-form :model="common" label-width="90px" :disabled="saving || savedCount > 0" class="common-fields">
      <el-row :gutter="16">
        <el-col :span="8"><el-form-item label="收款单位">
          <el-autocomplete v-model="common.payee_name" :fetch-suggestions="queryAccounts"
            value-key="payee_name" placeholder="输入或选择收款单位（选填）" style="width:100%" @select="selectAccount" />
        </el-form-item></el-col>
        <el-col :span="8"><el-form-item label="开户行"><el-input v-model="common.payee_bank" /></el-form-item></el-col>
        <el-col :span="8"><el-form-item label="银行账号"><el-input v-model="common.payee_account" /></el-form-item></el-col>
      </el-row>
    </el-form>
    <el-table :data="rows" border max-height="420" row-key="key">
      <el-table-column type="index" label="序号" width="62" />
      <el-table-column min-width="135"><template #header><span class="required">*</span> 金额（元）</template>
        <template #default="{ row }"><span v-if="row.savedId">{{ row.pay_amount.toFixed(2) }}</span>
          <el-input v-else v-model="row.amountText" inputmode="decimal"
            :disabled="saving" aria-label="金额" @input="updateAmount(row)" @blur="formatAmount(row); void checkRowDuplicate(row)" /></template>
      </el-table-column>
      <el-table-column label="记账科目" min-width="185">
        <template #default="{ row }">
          <el-select :model-value="row.reimbursement_subject" clearable filterable placeholder="选择科目（选填）"
            :disabled="saving || !!row.savedId" aria-label="记账科目" style="width:100%"
            @update:model-value="changeInvoiceEntrySubject(row, $event || '', subjects)">
            <el-option v-for="s in subjects" :key="s.id" :label="s.name" :value="s.name" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column min-width="185"><template #header><span class="required">*</span> 摘要</template>
        <template #default="{ row }"><el-input v-model="row.summary" :disabled="saving || !!row.savedId" aria-label="摘要" /></template>
      </el-table-column>
      <el-table-column label="发票号码" min-width="160">
        <template #default="{ row }"><el-input v-model="row.invoice_no" :disabled="saving || !!row.savedId" /></template>
      </el-table-column>
      <el-table-column width="150"><template #header><span class="required">*</span> 开票日期</template>
        <!-- 敲 8 位数字（20260915），失焦时规范成 2026-09-15。
             原来是日历控件，一叠票录下来点得太慢；键盘连打 8 位快得多，
             而且它是查重 key 的鉴别力来源，非填不可。 -->
        <template #default="{ row }">
          <el-input v-if="!row.date_unknown" v-model="row.invoice_date" inputmode="numeric"
            placeholder="如 20260915" maxlength="10"
            :disabled="saving || !!row.savedId" aria-label="开票日期" @blur="formatDate(row); void checkRowDuplicate(row)" />
          <span v-else class="date-unknown-hint">日期不清（不查重）</span>
          <el-checkbox v-model="row.date_unknown" :disabled="saving || !!row.savedId"
            size="small" @change="onDateUnknownChange(row)">日期不清</el-checkbox>
        </template>
      </el-table-column>
      <el-table-column label="备注" min-width="140">
        <template #default="{ row }"><el-input v-model="row.notes" :disabled="saving || !!row.savedId" /></template>
      </el-table-column>
      <el-table-column label="状态 / 操作" width="155">
        <template #default="{ row, $index }">
          <el-tag v-if="row.savedId" type="success">已保存</el-tag>
          <template v-else>
            <div v-if="row.error" class="required">{{ row.error }}</div>
            <!-- 录入当场的跨库提醒：这时手里还捏着那张纸，翻出来核对最省事；
                 等事后看列表，人已经切走了，再找原件成本高一个量级。
                 只是提示，不拦保存——真是重复的话人自己会删掉这一行。 -->
            <div v-if="row.dupHint" :class="row.dupHintArchived ? 'dup-hit-archived' : 'dup-hit'">
              {{ row.dupHint }}
            </div>
            <el-button link type="danger" :disabled="saving || rows.length === 1" @click="rows.splice($index, 1)">删除</el-button>
          </template>
        </template>
      </el-table-column>
    </el-table>
    <div class="batch-toolbar">
      <el-button :disabled="saving" @click="addRow">添加一张</el-button>
      <span>共 {{ rows.length }} 张，金额合计 {{ total }} 元；已保存 {{ savedCount }} 张</span>
    </div>
    <template #footer>
      <el-button :disabled="saving" @click="close(false)">关闭</el-button>
      <el-button type="primary" :loading="saving" :disabled="savedCount === rows.length" @click="save">保存未入库发票</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { changeInvoiceEntrySubject, invoiceEntryPayload, saveInvoiceEntries, validateInvoiceEntries, type InvoiceEntryRow, type InvoiceEntryCommon, type InvoiceEntrySubject } from '@shared/invoiceBatchEntry'
import { normalizeInvoiceDate } from '@shared/invoiceDate'

const props = defineProps<{ modelValue: boolean; subjects: InvoiceEntrySubject[]; initial: Partial<InvoiceEntryCommon> }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [] }>()
const common = reactive({ payee_name: '', payee_bank: '', payee_account: '' })
type EntryRow = InvoiceEntryRow & {
  key: number
  amountText: string
  /** 跨库查重的行内提示（只提示，不拦保存）。 */
  dupHint?: string
  dupHintArchived?: boolean
}
const rows = ref<EntryRow[]>([])
const saving = ref(false)
let nextKey = 0
const savedCount = computed(() => rows.value.filter(row => row.savedId).length)
const total = computed(() => (rows.value.reduce((sum, row) => sum + (Number.isFinite(row.pay_amount) ? Math.round(row.pay_amount! * 100) : 0), 0) / 100).toFixed(2))

function addRow() {
  rows.value.push({ key: ++nextKey, amountText: '', reimbursement_subject: '', summary: '', invoice_no: '', invoice_date: '', date_unknown: false, notes: '', dupHint: '', dupHintArchived: false })
}
function updateAmount(row: EntryRow) {
  row.pay_amount = row.amountText.trim() ? Number(row.amountText) : undefined
}
function formatAmount(row: EntryRow) {
  if (typeof row.pay_amount !== 'number' || !Number.isFinite(row.pay_amount)) return
  row.amountText = row.pay_amount.toFixed(2)
  updateAmount(row)
}
// 8 位数字敲完失焦，就地变成 2026-09-15；认不出来就原样留着，
// 由保存时的校验给出具体原因（比在输入框里悄悄清空要好得多）。
function formatDate(row: EntryRow) {
  const normalized = normalizeInvoiceDate(row.invoice_date)
  if (normalized) row.invoice_date = normalized
}
/**
 * 录入当场查一次跨库重复：收款人（顶部公共字段）+ 本行开票日期 + 本行金额。
 *
 * 放在这里是因为**这时人手里还捏着那张纸**，翻出来核对最省事；等事后在列表里看到 ⚠，
 * 人已经切走了，再找原件成本高一个量级。
 *
 * 只出提示、不拦保存：真是重复的话人自己会删掉这一行，而误报时不该挡住正常录入。
 * 撞上「已报销」的要标红——那意味着这笔钱已经付过一次了，和撞上待报销完全不是一回事。
 *
 * 同一次录入内部的重复由 validateInvoiceEntries 在保存时拦（纯前端、不查库），
 * 两者不重叠：这里查的是历史库。
 */
async function checkRowDuplicate(row: EntryRow) {
  row.dupHint = ''
  row.dupHintArchived = false
  if (row.savedId || row.date_unknown) return
  const payeeName = common.payee_name.trim()
  const invoiceDate = normalizeInvoiceDate(row.invoice_date)
  const payAmount = row.pay_amount
  // 三要素缺一就不查，也不猜——和后端 findSoftDuplicate 同一条规矩。
  if (!payeeName || !invoiceDate || typeof payAmount !== 'number' || !Number.isFinite(payAmount)) return
  try {
    const res = await window.api.invoice.findSoftDuplicates({ payeeName, invoiceDate, payAmount })
    const hits: any[] = res?.success ? (res.data ?? []) : []
    if (!hits.length) return
    const archived = hits.filter((hit) => hit.status === '已报销')
    row.dupHintArchived = archived.length > 0
    const ids = hits.slice(0, 3).map((hit) => `#${hit.id}`).join('、')
    const more = hits.length > 3 ? ` 等 ${hits.length} 张` : ''
    row.dupHint = archived.length
      ? `疑似与已报销的 ${ids}${more} 重复，请核对原件`
      : `疑似与 ${ids}${more} 重复`
  } catch {
    // 查重失败不影响录入：它是提醒，不是门禁。
    row.dupHint = ''
  }
}

// 勾「日期不清」时清掉已敲的日期，避免留下一个不会被保存的残值。
function onDateUnknownChange(row: EntryRow) {
  if (!row.date_unknown) return
  row.invoice_date = ''
  // 没有日期就没有查重结论，旧提示必须一起清掉，别留一条对不上号的红字。
  row.dupHint = ''
  row.dupHintArchived = false
}
function reset() {
  for (const key of Object.keys(common) as Array<keyof InvoiceEntryCommon>) common[key] = props.initial[key] || ''
  rows.value = []
  addRow()
}
watch(() => props.modelValue, visible => { if (visible) reset() }, { immediate: true })
async function close(value: boolean) {
  if (saving.value) return
  if (rows.value.some(row => !row.savedId && (row.pay_amount !== undefined || row.reimbursement_subject || row.summary || row.invoice_no || row.invoice_date || row.notes))) {
    try { await ElMessageBox.confirm('尚有未保存的发票，关闭将放弃这些录入内容。', '关闭批量录入', { type: 'warning' }) }
    catch { return }
  }
  emit('update:modelValue', value)
}
async function queryAccounts(query: string, callback: (items: any[]) => void) {
  try {
    const result = await window.api.crud.search('bankAccount', { keyword: query })
    callback(result.success ? result.data || [] : [])
  } catch { callback([]) }
}
function selectAccount(account: Record<string, any>) {
  common.payee_bank = account.payee_bank || ''
  common.payee_account = account.payee_account || ''
}
async function save() {
  if (saving.value) return
  const errors = validateInvoiceEntries(rows.value)
  errors.forEach((error, i) => { rows.value[i].error = error })
  if (errors.some(Boolean)) { ElMessage.warning('请补齐或修正标记的行'); return }
  saving.value = true
  try {
    const saved = await saveInvoiceEntries(rows.value, row => window.api.crud.insert('invoice', invoiceEntryPayload(common, row)))
    if (saved) emit('saved')
    const remaining = rows.value.length - savedCount.value
    if (remaining) ElMessage.warning(`本次已保存 ${saved} 张，另有 ${remaining} 张未保存，请查看行内提示`)
    else ElMessage.success(`已保存全部 ${savedCount.value} 张发票`)
  } finally { saving.value = false }
}
</script>

<style scoped>
.common-fields { margin-top: 18px; }
.required { color: var(--el-color-danger); }
.batch-toolbar { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; }
/* 「日期不清」= 这张票没有查重保护。做成灰字而不是红字：它是允许的例外，
   不是错误；但也不能做得太淡，否则会变成一条安静的偷懒路径。 */
.date-unknown-hint { color: var(--el-text-color-secondary); font-size: 12px; }
/* 撞上待报销的票：橙色提醒，撤掉一条就行。
   撞上已报销的票：红色——钱已经付过一次了，这一次是第二次付。 */
.dup-hit          { color: var(--el-color-warning); font-size: 12px; line-height: 1.6; }
.dup-hit-archived { color: var(--el-color-danger); font-size: 12px; line-height: 1.6; font-weight: 600; }
</style>
