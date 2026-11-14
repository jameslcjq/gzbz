<script setup lang="ts">
import { computed, ref, shallowRef, toRaw, onMounted, onUnmounted } from 'vue'
import type { HrGradeAuditAction, HrGradeAuditTask } from '@shared/hrGradeAuditExchange'
import type { HrSalaryGradeAuditResult } from '@shared/hrSalaryGradeAudit'
import { postCategoryLabels, parseWebEvidencePackage, type WebEvidencePackage, type AppointmentData, type StandardData, type GradeEvidenceList, type AppointmentRecord, type StandardRecord, type EvidenceReference, type EvidenceKind } from '@shared/hrSalaryGradeEvidence'

const result = ref<HrSalaryGradeAuditResult | null>(null)
const loading = ref(false)
const error = ref('')
const queueTasks = ref<HrGradeAuditTask[]>([])
const queueMessage = ref('')
const queueBusy = ref(false)
const queueLabels: Record<string,string> = {ready:'待导出',exported:'已导出，待网页回执',received:'网页已接收',blocked:'需核实',superseded:'已有更新任务（原记录保留）'}
async function queueAction(action: HrGradeAuditAction, receipt?: unknown): Promise<void> {
  if (queueBusy.value) return
  queueBusy.value = true
  try {
    const response = await window.salaryApi.hrGradeAuditCollaboration(action,receipt)
    queueTasks.value = response.tasks
    queueMessage.value = response.files ? `已导出：${response.files.join('；')}。网页预览并确认后，请下载接收回执并导回。` : action==='receipt' ? `已接收 ${response.accepted} 条回执，重复 ${response.repeated} 条。只确认网页收到资料，不代表差异已解决。` : action==='collect' ? `新增 ${response.generated} 条任务；原工资与人事未修改。` : ''
  } catch(cause) { queueMessage.value = cause instanceof Error ? cause.message : '核对任务处理失败' }
  finally { queueBusy.value = false }
}
async function importQueueReceipt(event: Event): Promise<void> {
  const input=event.target as HTMLInputElement,file=input.files?.[0];input.value=''
  if(!file)return
  try {
    if(file.size>5*1024*1024)throw Error('回执不能超过5MB')
    await queueAction('receipt',JSON.parse(await file.text()))
  } catch(cause) {queueMessage.value=cause instanceof Error?cause.message:'回执读取失败'}
}
const refreshQueue=()=>{void queueAction('list')}
onMounted(()=>{refreshQueue();window.addEventListener('hr-grade-audit-changed',refreshQueue)})
onUnmounted(()=>window.removeEventListener('hr-grade-audit-changed',refreshQueue))
const search = ref('')
const evidence = shallowRef<GradeEvidenceList | null>(null)
const evidenceBusy = ref(false)
const evidenceMessage = ref('')
const blankAppointment = (): AppointmentData => ({ personnel_id: 0, identity_snapshot: '', name_snapshot: '', post_category: 'professional', post_level: 7, effective_date: '', salary_from_period: '', salary_to_period: '', basis_document: '', confirmed_by: '', confirmed_at: '', status: 'draft', change_reason: '' })
const blankStandard = (): StandardData => ({ version_code: '', version_name: '', salary_category_code: '', salary_category_name: '', post_category: 'professional', applicable_scope: '', valid_from_period: '', valid_to_period: '', rates: [], basis_document: '', confirmed_by: '', confirmed_at: '', status: 'draft', change_reason: '' })
const appointment = ref(blankAppointment())
const standard = ref(blankStandard())
const rateText = ref('')
const appointmentCurrent = shallowRef<EvidenceReference>()
const appointmentReplaces = shallowRef<EvidenceReference>()
const standardCurrent = shallowRef<EvidenceReference>()
const standardReplaces = shallowRef<EvidenceReference>()
const pendingVoid = shallowRef<{ kind: EvidenceKind; current: EvidenceReference }>()
const voidReason = ref('')
const statusText = { draft: '草稿', confirmed: '已确认', void: '已作废' }
const webSubmission = shallowRef<WebEvidencePackage>()
async function readWebFile(event: Event): Promise<void> {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || evidenceBusy.value || loading.value) return
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  evidenceBusy.value = true; result.value = null; evidenceMessage.value = ''; resetEditors()
  try {
    if (file.size > 65536) throw new Error('采纳文件不能超过64KB')
    const value = parseWebEvidencePackage(JSON.parse(await file.text()))
    if (value.kind === 'appointment') {
      const matches = evidence.value?.people.filter(person => person.identity_snapshot.trim().toUpperCase() === value.data.identity_snapshot.trim().toUpperCase() && person.name_snapshot === value.data.name_snapshot) ?? []
      if (matches.length !== 1) throw new Error('本机人员身份、姓名不匹配或不唯一，请先核实人事信息')
      appointment.value = { ...value.data, personnel_id: matches[0].personnel_id }
    } else {
      standard.value = { ...value.data, rates: value.data.rates.map(rate => ({ ...rate })) }
      rateText.value = value.data.rates.map(rate => `${rate.level}=${(rate.amount_cents / 100).toFixed(2)}`).join('\n')
    }
    webSubmission.value = value
    evidenceMessage.value = '文件已预填，尚未保存。请核实文件来源、单位、人员及核对记录，再在下方确认保存。'
  } catch (cause) { evidenceMessage.value = cause instanceof Error ? cause.message : '采纳文件读取失败' }
  finally { evidenceBusy.value = false }
}

function resetEditors(): void {
  webSubmission.value = undefined
  appointment.value = blankAppointment(); standard.value = blankStandard(); rateText.value = ''
  appointmentCurrent.value = undefined; appointmentReplaces.value = undefined
  standardCurrent.value = undefined; standardReplaces.value = undefined
  pendingVoid.value = undefined; voidReason.value = ''
}
async function loadEvidence(): Promise<void> {
  if (evidenceBusy.value || loading.value) return
  evidenceBusy.value = true; evidenceMessage.value = ''; evidence.value = null; result.value = null
  resetEditors()
  try { evidence.value = await window.salaryApi.listHrSalaryGradeEvidence() }
  catch (cause) { evidenceMessage.value = cause instanceof Error ? cause.message : '依据读取失败' }
  finally { evidenceBusy.value = false }
}
function choosePerson(): void {
  const selected = evidence.value?.people.find(person => person.personnel_id === appointment.value.personnel_id)
  appointment.value.identity_snapshot = selected?.identity_snapshot ?? ''
  appointment.value.name_snapshot = selected?.name_snapshot ?? ''
}
function editAppointment(record: AppointmentRecord): void {
  if (evidenceBusy.value) return
  resetEditors()
  appointment.value = { ...record, status: record.status === 'draft' ? 'draft' : 'confirmed', change_reason: '' }
  const expected = { sync_uid: record.sync_uid, fingerprint: record.fingerprint }
  appointmentCurrent.value = record.status === 'draft' ? expected : undefined
  appointmentReplaces.value = record.status === 'confirmed' ? expected : undefined
}
function editStandard(record: StandardRecord): void {
  if (evidenceBusy.value) return
  resetEditors()
  standard.value = { ...record, rates: record.rates.map(rate => ({ ...rate })), status: record.status === 'draft' ? 'draft' : 'confirmed', change_reason: '' }
  rateText.value = record.rates.map(rate => `${rate.level}=${(rate.amount_cents / 100).toFixed(2)}`).join('\n')
  const expected = { sync_uid: record.sync_uid, fingerprint: record.fingerprint }
  standardCurrent.value = record.status === 'draft' ? expected : undefined
  standardReplaces.value = record.status === 'confirmed' ? expected : undefined
}
async function mutate(operation: () => Promise<GradeEvidenceList>): Promise<void> {
  if (evidenceBusy.value || loading.value) return
  evidenceBusy.value = true; evidenceMessage.value = ''; result.value = null
  try {
    evidence.value = await operation(); resetEditors()
    evidenceMessage.value = '依据已保存；请重新核对。工资、人事原字段和封存历史均未改写。'
  } catch (cause) { evidenceMessage.value = cause instanceof Error ? cause.message : '依据保存失败，请刷新核查' }
  finally { evidenceBusy.value = false }
}
function saveAppointment(): Promise<void> {
  return mutate(() => window.salaryApi.saveHrPostAppointment({ data: { ...toRaw(appointment.value) }, current: appointmentCurrent.value, replaces: appointmentReplaces.value, webSubmission: webSubmission.value }))
}
function saveStandard(): Promise<void> {
  return mutate(() => {
    const rates = rateText.value.split(/\r?\n/).filter(line => line.trim()).map(line => {
      const match = line.trim().match(/^(\d{1,2})\s*=\s*(\d+(?:\.\d{1,2})?)$/)
      if (!match) throw new Error('标准金额每行按“等级=元”填写，例如 7=3356.00；金额最多两位小数')
      return { level: Number(match[1]), amount_cents: Math.round(Number(match[2]) * 100) }
    })
    return window.salaryApi.saveSalaryPostStandard({ data: { ...toRaw(standard.value), rates }, current: standardCurrent.value, replaces: standardReplaces.value, webSubmission: webSubmission.value })
  })
}
function prepareVoid(kind: EvidenceKind, record: AppointmentRecord | StandardRecord): void {
  pendingVoid.value = { kind, current: { sync_uid: record.sync_uid, fingerprint: record.fingerprint } }; voidReason.value = ''
}
function confirmVoid(): Promise<void> | undefined {
  const target = pendingVoid.value
  if (target) return mutate(() => window.salaryApi.voidHrSalaryGradeEvidence({ ...target, reason: voidReason.value }))
}
const rows = computed(() => {
  const term = search.value.trim().toLowerCase()
  return (result.value?.rows ?? []).filter(row => !term || [row.identity, ...row.hr.map(record => record.name), ...row.salary.map(record => record.name)].some(value => value.toLowerCase().includes(term)))
})

async function exportAudit(): Promise<void> {
  if (loading.value || evidenceBusy.value) return
  loading.value = true; error.value = ''
  try { const saved = await window.salaryApi.exportHrSalaryGradeAudit(); evidenceMessage.value = `已重新读取并导出 ${saved.rowCount} 条核对结果：${saved.filePath}。请在本校网页预览确认。` }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '导出失败' }
  finally { loading.value = false }
}
async function refresh(): Promise<void> {
  if (loading.value || evidenceBusy.value) return
  loading.value = true
  error.value = ''
  result.value = null
  try {
    result.value = await window.salaryApi.previewHrSalaryGradeAudit()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '读取失败，请重新核对'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section class="grade-audit">
    <h3>人事岗位等级与工资执行等级核对预览</h3>

    <p>核对不改写工资、人事原字段或封存历史。人事现存“职级”与旧岗位工资对照仅供参考，不能代替独立确认的岗位依据和标准版本。</p>
    <p>按工资月份、单位编码、工资类别和岗位类别选择已确认依据。生效日不自动决定工资执行月；缺少依据、期间重叠或金额对应多个等级时不强行得出结论。其他特殊待遇或折算条件不在本次核对范围内。</p>
    <div class="grade-controls">
      <el-button type="primary" :loading="loading" :disabled="loading || evidenceBusy" @click="refresh">读取 / 重新核对</el-button>
      <el-button :disabled="evidenceBusy || loading" @click="loadEvidence">读取依据 / 管理登记</el-button>
      <el-button :disabled="loading || evidenceBusy" @click="exportAudit">导出网页差异核对文件</el-button>
      <el-input v-model="search" placeholder="按姓名或证件号码筛选" clearable aria-label="筛选核对记录" />
    </div>
    <section aria-label="自动核对与回执">
      <h4>自动核对与接收回执</h4>
      <p>登录且授权有效时，每30秒检查本机来源变化；首次全量核对，之后只生成变化人员的任务。内网资料须经同步数据到外网，再导出给网页；接收回执不表示差异已解决。</p>
      <el-button :disabled="queueBusy" @click="queueAction('collect')">立即核对 / 重试</el-button>
      <el-button :disabled="queueBusy" @click="queueAction('export')">导出待接收任务</el-button>
      <el-button :disabled="queueBusy" @click="queueAction('list')">刷新任务</el-button>
      <label>导入网页接收回执 <input type="file" accept=".json" :disabled="queueBusy" @change="importQueueReceipt" /></label>
      <p role="status">{{ queueMessage }}</p>
      <table v-if="queueTasks.length"><thead><tr><th>人员身份</th><th>月份</th><th>状态</th><th>生成时间</th><th>说明</th></tr></thead><tbody><tr v-for="task in queueTasks" :key="task.requestId"><td>{{ task.identity }}</td><td>{{ task.period }}</td><td>{{ queueLabels[task.state] || task.state }}</td><td>{{ task.createdAt }}</td><td>{{ task.error }}</td></tr></tbody></table>
    </section>
    <p v-if="loading" role="status">正在读取本机现存记录…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="evidenceMessage" role="status">{{ evidenceMessage }}</p>
    <section v-if="evidence" class="grade-evidence">
      <h3>岗位依据与标准版本</h3>
      <p>确认人及日期来自业务文件或人工核实记录，不代表该人员已经登录签署。首期由系统管理员登记；双机均可维护，修改后须摆渡并重新核对。</p>
      <details>
        <summary>岗位依据记录（{{ evidence.appointments.length }}）</summary>
        <article v-for="item in evidence.appointments" :key="item.sync_uid" class="grade-record">
          <p>{{ item.name_snapshot }} · {{ item.identity_snapshot }} · {{ postCategoryLabels[item.post_category] }}{{ item.post_level }}级 · {{ statusText[item.status] }}</p>
          <p>生效日 {{ item.effective_date || '未确认' }}；工资期间 {{ item.salary_from_period || '未确认' }} 至 {{ item.salary_to_period || '未确定截止' }}</p>
          <p>依据：{{ item.basis_document || '未填写' }}；确认：{{ item.confirmed_by }} {{ item.confirmed_at }}；录入账号：{{ item.recorded_by }}</p>
          <p v-if="item.supersedes_uid">替代记录：{{ item.supersedes_uid }}；更正原因：{{ item.change_reason }}</p>
          <p v-if="item.status === 'void'">作废：{{ item.voided_by }} {{ item.voided_at }}；{{ item.void_reason }}</p>
          <template v-if="evidence.canManage && !evidence.hasSyncConflicts && item.status !== 'void'">
            <button :disabled="evidenceBusy" @click="editAppointment(item)">{{ item.status === 'draft' ? '编辑草稿' : '新增更正记录' }}</button>
            <button :disabled="evidenceBusy" @click="prepareVoid('appointment', item)">作废此依据</button>
          </template>
        </article>
      </details>
      <details>
        <summary>标准版本记录（{{ evidence.standards.length }}）</summary>
        <article v-for="item in evidence.standards" :key="item.sync_uid" class="grade-record">
          <p>{{ item.version_code }} · {{ item.version_name }} · {{ statusText[item.status] }}</p>
          <p>单位编码 {{ item.applicable_scope }}；工资类别 {{ item.salary_category_code }} {{ item.salary_category_name }}；{{ postCategoryLabels[item.post_category] }}</p>
          <p>适用期间 {{ item.valid_from_period || '未确认' }} 至 {{ item.valid_to_period || '未确定截止' }}</p>
          <p>等级金额（元）：{{ item.rates.map(rate => `${rate.level}级=${(rate.amount_cents / 100).toFixed(2)}`).join('；') }}</p>
          <p>依据：{{ item.basis_document }}；确认：{{ item.confirmed_by }} {{ item.confirmed_at }}；录入账号：{{ item.recorded_by }}</p>
          <p v-if="item.supersedes_uid">替代记录：{{ item.supersedes_uid }}；更正原因：{{ item.change_reason }}</p>
          <p v-if="item.status === 'void'">作废：{{ item.voided_by }} {{ item.voided_at }}；{{ item.void_reason }}</p>
          <template v-if="evidence.canManage && !evidence.hasSyncConflicts && item.status !== 'void'">
            <button :disabled="evidenceBusy" @click="editStandard(item)">{{ item.status === 'draft' ? '编辑草稿' : '新增更正版本' }}</button>
            <button :disabled="evidenceBusy" @click="prepareVoid('standard', item)">作废此标准</button>
          </template>
        </article>
      </details>
      <p v-if="evidence.hasSyncConflicts" role="alert">存在未解决的同步冲突，请先处理，再登记或核对依据。</p>
      <template v-if="evidence.canManage && !evidence.hasSyncConflicts">
        <label>读取网页财务核对通过的采纳文件（仅预填）<input type="file" accept=".json,application/json" :disabled="evidenceBusy || loading" @change="readWebFile" /></label>
        <p v-if="webSubmission">文件单位：{{ webSubmission.schoolName }}（{{ webSubmission.schoolCode }}）；申报 {{ webSubmission.id }}；填报 {{ webSubmission.submittedBy }}；财务核对 {{ webSubmission.reviewedBy }} {{ webSubmission.reviewedAt }}。文件内容未在线验签，请核实来源。</p>
        <button v-if="webSubmission" :disabled="evidenceBusy" @click="resetEditors">取消文件预填</button>
        <p>已确认记录只能作废或新增更正，原记录保留。关联岗位记录的人事行不可直接删除。更正过去适用期间可能改变本页核对结果，但不会改写封存历史或自动补发。</p>
        <form v-if="pendingVoid" @submit.prevent="confirmVoid">
          <fieldset :disabled="evidenceBusy"><legend>确认作废 {{ pendingVoid.current.sync_uid }}</legend>
            <label>原因 <input v-model="voidReason" required maxlength="2000" /></label>
            <button type="submit">确认作废，保留原记录</button><button type="button" @click="pendingVoid = undefined">取消</button>
          </fieldset>
        </form>
        <details :open="Boolean(appointmentCurrent || appointmentReplaces || webSubmission?.kind === 'appointment')">
          <summary>登记 / 更正岗位依据</summary>
          <form @submit.prevent="saveAppointment"><fieldset :disabled="evidenceBusy"><legend>{{ appointmentReplaces ? '更正已确认记录' : appointmentCurrent ? '编辑草稿' : '新增岗位依据' }}</legend>
            <label>人员 <select v-model.number="appointment.personnel_id" @change="choosePerson"><option :value="0">请选择</option><option v-for="person in evidence.people" :key="person.personnel_id" :value="person.personnel_id">{{ person.name_snapshot }} · {{ person.identity_snapshot }}</option></select></label>
            <label>岗位类别 <select v-model="appointment.post_category"><option v-for="(label, key) in postCategoryLabels" :key="key" :value="key">{{ label }}</option></select></label>
            <label>岗位等级 <input v-model.number="appointment.post_level" type="number" min="1" max="13" required /></label>
            <label>人事生效日 <input v-model="appointment.effective_date" type="date" /></label>
            <label>工资执行起始月 <input v-model="appointment.salary_from_period" placeholder="YYYYMM，未确认可留空" /></label>
            <label>工资适用截止月 <input v-model="appointment.salary_to_period" placeholder="包含该月，可留空" /></label>
            <label>依据文件 / 文号 <input v-model="appointment.basis_document" maxlength="2000" /></label>
            <label>业务确认人 <input v-model="appointment.confirmed_by" /></label>
            <label>业务确认日期 <input v-model="appointment.confirmed_at" type="date" /></label>
            <label>状态 <select v-model="appointment.status"><option value="draft">草稿</option><option value="confirmed">已核实，确认适用依据</option></select></label>
            <label>更正原因 <input v-model="appointment.change_reason" /></label>
            <button type="submit">保存岗位依据</button><button type="button" @click="resetEditors">取消编辑 / 新建</button>
          </fieldset></form>
        </details>
        <details :open="Boolean(standardCurrent || standardReplaces || webSubmission?.kind === 'standard')">
          <summary>登记 / 更正标准版本</summary>
          <form @submit.prevent="saveStandard"><fieldset :disabled="evidenceBusy"><legend>{{ standardReplaces ? '更正整版标准' : standardCurrent ? '编辑标准草稿' : '新增标准版本' }}</legend>
            <label>版本编号 <input v-model="standard.version_code" required /></label><label>版本名称 <input v-model="standard.version_name" required /></label>
            <label>适用单位编码 <input v-model="standard.applicable_scope" placeholder="须与工资表单位编码一致" /></label>
            <label>工资类别编码 <input v-model="standard.salary_category_code" /></label><label>工资类别名称 <input v-model="standard.salary_category_name" /></label>
            <label>岗位类别 <select v-model="standard.post_category"><option v-for="(label, key) in postCategoryLabels" :key="key" :value="key">{{ label }}</option></select></label>
            <label>适用起始月 <input v-model="standard.valid_from_period" placeholder="YYYYMM" /></label><label>适用截止月 <input v-model="standard.valid_to_period" placeholder="包含该月，可留空" /></label>
            <label>完整标准清单，每行“等级=金额（元）” <textarea v-model="rateText" rows="8" placeholder="7=3356.00&#10;8=2935.00" /></label>
            <label>依据文件 / 文号 <input v-model="standard.basis_document" maxlength="2000" /></label>
            <label>业务确认人 <input v-model="standard.confirmed_by" /></label><label>业务确认日期 <input v-model="standard.confirmed_at" type="date" /></label>
            <label>状态 <select v-model="standard.status"><option value="draft">草稿</option><option value="confirmed">已核实，确认适用标准</option></select></label>
            <label>更正原因 <input v-model="standard.change_reason" /></label>
            <button type="submit">保存整版标准</button><button type="button" @click="resetEditors">取消编辑 / 新建</button>
          </fieldset></form>
        </details>
      </template>
      <p v-else>当前账号仅可查看，依据登记限系统管理员。</p>
    </section>
    <template v-if="result">
      <p>工资月份：{{ result.period.year }}年{{ result.period.month }}月 · 读取时间：{{ result.generatedAt }} · {{ rows.length }} / {{ result.rows.length }} 组</p>
      <p>来源为本机现存副本；更新时间不是生效日期，也不证明另一台机器已完成摆渡。业务记录变化后请重新核对。</p>
      <p v-if="!rows.length">没有符合条件的记录。</p>
      <article v-for="row in rows" :key="row.key" class="grade-row">
        <h4>{{ row.name || '姓名缺失' }} · {{ row.identity || '证件号码缺失' }} — {{ row.periodCheck?.status ?? row.observation }}</h4>
        <div v-if="row.periodCheck" class="grade-record">
          <p v-for="message in row.periodCheck.messages" :key="message">{{ message }}</p>
          <p v-for="item in row.periodCheck.appointments" :key="item.sync_uid">岗位依据：{{ postCategoryLabels[item.post_category] }}{{ item.post_level }}级；生效日 {{ item.effective_date }}；工资期间 {{ item.salary_from_period || '未确认' }} 至 {{ item.salary_to_period || '未确定截止' }}；{{ item.basis_document }}</p>
          <p v-for="item in row.periodCheck.standards" :key="item.sync_uid">标准：{{ item.version_code }} {{ item.version_name }}；期间 {{ item.valid_from_period }} 至 {{ item.valid_to_period || '未确定截止' }}；{{ item.basis_document }}</p>
          <p v-if="row.periodCheck.expectedAmountCents !== undefined">人事岗位对应金额：{{ (row.periodCheck.expectedAmountCents / 100).toFixed(2) }} 元；工资金额对应候选等级：{{ row.periodCheck.executionLevels.join('、') || '无匹配' }}</p>
        </div>
        <div class="grade-sides">
          <div>
            <strong>人事信息原记录</strong>
            <p v-if="!row.hr.length">无对应记录</p>
            <div v-for="record in row.hr" :key="record.recordId" class="grade-record">
              <p>{{ record.name }} · 记录 {{ record.recordId }}</p>
              <p>职称：{{ record.values['职称'] || '未填写' }}；现存职级：{{ record.values['职级'] || '未填写' }}</p>
              <p>更新：{{ record.updatedAt || '未知' }}；旧人事字段不含独立岗位生效日期</p>
            </div>
          </div>
          <div>
            <strong>在职工资原记录</strong>
            <p v-if="!row.salary.length">无对应记录</p>
            <div v-for="record in row.salary" :key="record.recordId" class="grade-record">
              <p>{{ record.name }} · 记录 {{ record.recordId }} · {{ record.values['业务年度'] }}年{{ record.values['月份'] }}月</p>
              <p>类别：{{ record.values['工资类别名称'] || '未填写' }}；批次：{{ record.values['工资批次编码'] || '未填写' }} {{ record.values['工资批次名称'] }}</p>
              <p>岗位工资原值：{{ record.values['岗位工资'] || '未填写' }}；更新：{{ record.updatedAt || '未知' }}</p>
            </div>
          </div>
        </div>
        <details>
          <summary>旧岗位工资对照参考（非已确认标准）</summary>
          <div v-for="candidate in row.candidates" :key="candidate.salaryRecordId">
            <p>工资记录 {{ candidate.salaryRecordId }}：{{ candidate.records.length }} 条候选（按金额、已填写工资类别匹配）</p>
            <div v-for="record in candidate.records" :key="record.recordId" class="grade-record">
              <p>岗位工资对照记录 {{ record.recordId }} · 更新：{{ record.updatedAt || '未知' }}</p>
              <dl><template v-for="(value, field) in record.values" :key="field"><dt>{{ field }}</dt><dd>{{ value || '未填写' }}</dd></template></dl>
              <p>标准版本、适用期间：未登记；以上等级仅为推导候选。</p>
            </div>
          </div>
        </details>
        <ul v-if="!row.periodCheck"><li v-for="reason in row.reasons" :key="reason">{{ reason }}</li></ul>
      </article>
    </template>
    <p v-else-if="!loading && !error">点击“读取 / 重新核对”查看当前资料。</p>
  </section>
</template>

<style scoped>
.grade-audit { padding: 16px; line-height: 1.6; }
.grade-controls { display: flex; gap: 16px; flex-wrap: wrap; }
.grade-controls .el-input { max-width: 320px; }
.grade-row { border: 1px solid var(--el-border-color); border-radius: 6px; margin-top: 16px; padding: 16px; overflow-wrap: anywhere; }
.grade-sides { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.grade-record { border-left: 3px solid var(--el-border-color); padding-left: 12px; margin: 12px 0; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; }
dd { margin: 0; }
[role='alert'] { color: var(--el-color-danger); }
.grade-evidence { margin: 16px 0; padding: 12px; background: var(--el-fill-color-light); }
.grade-evidence fieldset { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; border: 1px solid var(--el-border-color); margin: 12px 0; }
.grade-evidence label { display: flex; flex-direction: column; gap: 4px; }
.grade-evidence input, .grade-evidence select, .grade-evidence textarea { box-sizing: border-box; width: 100%; min-width: 0; font: inherit; padding: 6px; }
.grade-evidence button { font: inherit; padding: 6px 12px; margin-right: 8px; cursor: pointer; }
.grade-evidence details { margin: 12px 0; overflow-wrap: anywhere; }
@media (max-width: 720px) { .grade-evidence fieldset { grid-template-columns: 1fr; } }
@media (max-width: 720px) { .grade-sides { grid-template-columns: 1fr; } }
</style>
