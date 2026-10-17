<script setup lang="ts">
import { ref, watch, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { AssessmentInput, AssessmentPreview, InsuranceFinalResult, InsuranceKind } from '@shared/insuranceAssessment'
const kinds: Array<{kind:InsuranceKind;label:string}> = [{kind:'pension-established',label:'机关事业养老'},{kind:'pension-employee',label:'职工基本养老'},{kind:'annuity',label:'职业年金'},{kind:'medical',label:'基本医疗'},{kind:'unemployment',label:'失业'},{kind:'major-medical',label:'单列大病'}]
const form=ref<AssessmentInput>({files:[],employment:'established',batchCode:'',excludedIds:[],action:'normal',historyMonths:[],priorHandlingVerified:false})
const months=ref(''), exclusions=ref(''), busy=ref(false), confirmed=ref(false)
const preview=ref<AssessmentPreview|null>(null), results=ref<InsuranceFinalResult[]>([])
let generation=0
watch([form,months,exclusions],()=>{generation++;preview.value=null;confirmed.value=false},{deep:true})
async function choose(kind:InsuranceKind){
  const files=await window.salaryApi.chooseAnnualAdjustmentFiles({title:'选择'+kinds.find(item=>item.kind===kind)!.label+'逐月核定文件',multi:true})
  if(files)form.value.files=[...form.value.files.filter(file=>file.kind!==kind),...files.map(file=>({path:file.filePath,kind}))]
}
async function calculate(){
  busy.value=true;confirmed.value=false
  const request=generation
  try{
    const value=await window.salaryApi.previewInsuranceAssessment({...structuredClone(JSON.parse(JSON.stringify(form.value))),historyMonths:months.value.split(/[,，\s]+/).filter(Boolean),excludedIds:exclusions.value.split(/[,，\s]+/).filter(Boolean)})
    if(request===generation)preview.value=value
  }catch(error){ElMessage.error(String(error))}finally{busy.value=false}
}
async function exportReview(){
  if(!preview.value)return
  busy.value=true;confirmed.value=false
  try{preview.value=await window.salaryApi.exportInsuranceAssessment({previewId:preview.value.previewId,version:preview.value.version})}catch(error){ElMessage.error(String(error))}finally{busy.value=false}
}
async function apply(){
  if(!preview.value||!confirmed.value)return
  busy.value=true
  try{preview.value=await window.salaryApi.applyInsuranceAssessment({previewId:preview.value.previewId,version:preview.value.version});await loadResults();ElMessage.success(preview.value.message||'已保存最终结果')}catch(error){ElMessage.error(String(error))}finally{busy.value=false}
}
async function loadResults(){try{results.value=await window.salaryApi.listInsuranceFinalResults()}catch(error){ElMessage.error(String(error))}}
async function openReview(){if(preview.value?.reviewPath)await window.salaryApi.openLocalPath(preview.value.reviewPath)}
async function changeResult(result:InsuranceFinalResult,action:'execute'|'cancel'){
  try{
    const answer=await ElMessageBox.prompt(action==='execute'?'请填写已实际扣款的凭证依据；文件上传成功不等于实际扣款。':'确认该补扣尚未执行，填写取消依据。','最终补扣结果',{inputValidator:value=>Boolean(value?.trim())||'依据不能为空'})
    busy.value=true
    await window.salaryApi.changeInsuranceFinalResult({key:result.key,action,evidence:answer.value});await loadResults();preview.value=null
  }catch(error){if(error!=='cancel'&&error!=='close')ElMessage.error(String(error))}finally{busy.value=false}
}
onMounted(loadResults)
</script>
<template>
  <section class="insurance-panel">
    <h2>五险核定与补缴</h2>
    <p>预览 → 生成核对表 → 人工核对 → 确认写入。过程仅在本次会话保留；正式补扣只保存最终结果。</p>
    <el-form :disabled="busy" label-width="130px">
      <el-form-item label="本次人员身份"><el-select v-model="form.employment"><el-option value="established" label="在编：机关事业养老"/><el-option value="employee" label="正式工资人员：职工基本养老"/><el-option value="temporary" label="临时人员（只核对）"/></el-select></el-form-item>
      <el-form-item label="处理范围"><el-select v-model="form.action"><el-option value="normal" label="仅更新正常四项"/><el-option value="arrears" label="仅安排历史补扣"/><el-option value="both" label="两者同时处理"/></el-select></el-form-item>
      <el-form-item v-for="item in kinds" :key="item.kind" :label="item.label">
        <el-button @click="choose(item.kind)">选择文件</el-button>
        <div v-for="file in form.files.filter(file=>file.kind===item.kind)" :key="file.path" class="file-row">
          <span>{{file.path}}</span>
          <el-select v-if="item.kind==='medical'" v-model="file.medicalMode" placeholder="明确医疗5元来源"><el-option value="included" label="已包含5元，不再加"/><el-option value="excluded" label="未包含，另加5元"/><el-option value="separate" label="大病单列5元"/></el-select>
          <el-button @click="form.files=form.files.filter(row=>row!==file)">移除</el-button>
        </div>
      </el-form-item>
      <el-form-item label="多人多批次扣款"><el-input v-model="form.batchCode" placeholder="按实际工资批次编码选择；单批次无需填写"/></el-form-item>
      <el-form-item label="显式排除人员"><el-input v-model="exclusions" placeholder="证件号码，用逗号隔开；排除名单写入核对表"/></el-form-item>
      <template v-if="form.action!=='normal'">
        <el-form-item label="历史所属月份"><el-input v-model="months" placeholder="例如2026-01,2026-02；每月须有核定和历史工资依据"/></el-form-item>
        <el-form-item><el-checkbox v-model="form.priorHandlingVerified">已逐月核实以前VBS/人工补扣已反映于历史已扣或本系统最终结果；无无法归属的旧总额</el-checkbox></el-form-item>
      </template>
      <el-button type="primary" :loading="busy" @click="calculate">计算预览（不写入）</el-button>
    </el-form>
    <template v-if="preview">
      <p>单位：{{preview.unitName}}；执行工资期：{{preview.executionMonth}}；预览版本：{{preview.version}}</p>
      <el-alert v-for="message in preview.blockers" :key="message" :title="message" type="error" :closable="false"/>
      <el-alert v-for="message in preview.warnings" :key="message" :title="message" type="warning" :closable="false"/>
      <el-table :data="preview.rows" max-height="380"><el-table-column prop="name" label="姓名"/><el-table-column prop="month" label="月份"/><el-table-column prop="field" label="险种"/><el-table-column prop="batchCode" label="目标批次"/><el-table-column prop="oldValue" label="原已扣"/><el-table-column prop="newValue" label="核定金额"/><el-table-column prop="difference" label="差额"/><el-table-column prop="remaining" label="本次剩余"/></el-table>
      <el-button :disabled="busy||preview.applied" @click="exportReview">生成核对表（不修改工资）</el-button>
      <p v-if="preview.reviewPath">核对表：{{preview.reviewPath}} <el-button @click="openReview">打开</el-button></p>
      <el-checkbox v-if="preview.canApply" v-model="confirmed" :disabled="busy">已核对单位、执行期、逐项金额和其他批次清零；确认按本预览写入正常四项／安排一次性补扣</el-checkbox>
      <el-button type="danger" :disabled="busy||!preview.canApply||!confirmed" @click="apply">确认写入当前工资数据库</el-button>
      <p v-if="preview.message">{{preview.message}}</p>
      <p v-else-if="preview.reviewPath&&!preview.canApply&&!preview.blockers.length">无需写入</p>
    </template>
    <h3>最终补扣结果</h3><el-button :disabled="busy" @click="loadResults">刷新</el-button>
    <p>已安排不等于实际执行。当前离线同步不能保证两台电脑同时离线安排不重复，请固定一台办理并核对最终结果。</p>
    <el-table :data="results"><el-table-column prop="name" label="姓名"/><el-table-column prop="executionMonth" label="执行期"/><el-table-column prop="amount" label="补扣金额"/><el-table-column prop="status" label="状态"/><el-table-column label="操作"><template #default="scope"><el-button :disabled="busy||scope.row.status!=='scheduled'" @click="changeResult(scope.row,'execute')">登记实际执行</el-button><el-button :disabled="busy||scope.row.status!=='scheduled'" @click="changeResult(scope.row,'cancel')">取消未执行安排</el-button></template></el-table-column></el-table>
  </section>
</template>
<style scoped>.insurance-panel{padding:20px;border:1px solid var(--el-border-color);border-radius:8px;margin-bottom:20px}.file-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;width:100%;margin-top:8px}.file-row span{overflow-wrap:anywhere;max-width:65%}.insurance-panel p{line-height:1.6}.el-alert{margin:6px 0}</style>
