<template>
  <div class="dict-page">
    <div class="toolbar">
      <el-input v-model="keyword" placeholder="搜索收款人" clearable style="width: 220px" size="small" @input="handleSearch" />
      <span class="toolbar-spacer" />
      <el-button size="small" @click="fetchData">刷新状态</el-button>
      <el-button size="small" @click="importDialogVisible = true">导入</el-button>
      <el-button size="small" :loading="exporting" @click="handleExport">导出</el-button>
      <el-button type="primary" size="small" @click="showAdd">新增</el-button>
    </div>
    <el-table :data="tableData" border size="small" :height="tableHeight" highlight-current-row>
      <el-table-column prop="payee_name" label="收款人" width="200" show-overflow-tooltip />
      <el-table-column prop="payee_bank" label="开户行" width="300" show-overflow-tooltip />
      <el-table-column prop="payee_account" label="账号" show-overflow-tooltip />
      <el-table-column label="状态" width="180"><template #default="{ row }">{{ row.directory_state === 'active' ? '启用' : row.directory_state === 'disabled' ? '停用' : '已删除（留痕）' }}{{ row.directory_pending ? ' · 待发送' : '' }}{{ row.directory_conflict ? ' · 需核对' : '' }}</template></el-table-column>
      <el-table-column label="操作" width="240" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="showEdit(row)">{{ row.directory_conflict ? '核对冲突' : '编辑' }}</el-button>
          <el-button link size="small" @click="changeState(row, row.directory_state === 'active' ? 'disable' : 'restore')">{{ row.directory_state === 'active' ? '停用' : '恢复' }}</el-button>
          <el-button link type="danger" size="small" @click="changeState(row, 'delete')">留痕删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑银行账号' : '新增银行账号'" width="500px" :close-on-click-modal="false">
      <el-form :model="form" label-width="80px">
        <el-form-item label="收款人">
          <el-input v-model="form.payee_name" />
        </el-form-item>
        <el-form-item label="开户行">
          <el-input v-model="form.payee_bank" />
        </el-form-item>
        <el-form-item label="账号">
          <el-input v-model="form.payee_account" />
        </el-form-item>
        <el-form-item v-if="editingId" label="理由"><el-input v-model="reason" maxlength="1000" /></el-form-item>
        <el-form-item v-if="conflictReceipt" label="处理状态"><el-select v-model="resolvedState"><el-option label="启用" value="active" /><el-option label="停用" value="disabled" /><el-option label="留痕删除" value="deleted" /></el-select></el-form-item>
        <pre v-if="conflictReceipt" style="white-space:pre-wrap;overflow-wrap:anywhere">{{ JSON.stringify(conflictReceipt, null, 2) }}</pre>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="handleSave">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="importDialogVisible" title="导入银行账号" width="920px" :close-on-click-modal="false" destroy-on-close>
      <ImportDialog
        default-table="bank_account"
        locked-table
        embedded
        title=""
        @finished="handleImportFinished"
      />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import ImportDialog from '@/components/ImportDialog.vue'

const tableData = ref<any[]>([])
const allData = ref<any[]>([])
const keyword = ref('')
const dialogVisible = ref(false)
const importDialogVisible = ref(false)
const exporting = ref(false)
const editingId = ref<number | null>(null)
const tableHeight = 'calc(100vh - 150px)'

const reason = ref('')
const conflictReceipt = ref<any>(null)
const resolvedState = ref('disabled')
const form = reactive({ payee_name: '', payee_bank: '', payee_account: '' })

async function fetchData() {
  const res = await window.api.crud.search('bankAccount', {manage:true})
  if (res.success) {
    allData.value = res.data
    applyFilter()
  }
}

function applyFilter() {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) { tableData.value = allData.value; return }
  tableData.value = allData.value.filter((r: any) =>
    r.payee_name?.toLowerCase().includes(kw) || r.payee_bank?.toLowerCase().includes(kw)
  )
}

function handleSearch() { applyFilter() }

function showAdd() {
  editingId.value = null;reason.value='';conflictReceipt.value=null
  Object.assign(form, { payee_name: '', payee_bank: '', payee_account: '' })
  dialogVisible.value = true
}

function showEdit(row: any) {
  editingId.value = row.id;reason.value='';conflictReceipt.value=row.directory_conflict&&row.directory_receipt?.current?row.directory_receipt:null;resolvedState.value=row.directory_receipt?.current?.state||row.directory_state
  Object.assign(form, { payee_name: row.payee_name, payee_bank: row.payee_bank, payee_account: row.payee_account })
  dialogVisible.value = true
}

async function handleSave() {
  if (!form.payee_name || !form.payee_account) { ElMessage.warning('收款人和账号不能为空'); return }
  if (editingId.value) {
    const res = await window.api.crud.update('bankAccount', editingId.value, { ...form, reason:reason.value, ...(conflictReceipt.value?{operation:'resolve',state:resolvedState.value,conflictId:conflictReceipt.value.conflictId||'',baseVersion:conflictReceipt.value.current.version,alternatives:(conflictReceipt.value.alternatives||[]).map((row:any)=>({source_uid:row.source_uid,version:row.version}))}:{}) })
    if (!res.success) { ElMessage.error('更新失败: ' + res.error); return }
    ElMessage.success('更新成功')
  } else {
    const res = await window.api.crud.insert('bankAccount', { ...form, created_at: new Date().toISOString() })
    if (!res.success) { ElMessage.error('新增失败: ' + res.error); return }
    ElMessage.success('新增成功')
  }
  dialogVisible.value = false
  fetchData()
}

async function changeState(row:any,operation:string) {
  const label=operation==='delete'?'留痕删除':operation==='disable'?'停用':'恢复'
  try {
    const {value}=await ElMessageBox.prompt(`${label} ${row.payee_name} 的账户，历史发票保持原样。请填写理由：`,'账户管理',{inputValidator:(value:string)=>Boolean(value?.trim())||'请填写理由'})
    const result=await window.api.crud.update('bankAccount',row.id,{operation,reason:value})
    if(!result.success){ElMessage.error(result.error);return}
    ElMessage.success('操作已保存，等待同步回执');await fetchData()
  } catch(error) { if(error!=='cancel'&&error!=='close')ElMessage.error(error instanceof Error?error.message:String(error)) }
}

async function handleExport() {
  exporting.value = true
  try {
    const res: any = await window.api.export.dictionary({ tableName: 'bank_account' })
    if (!res.success) {
      ElMessage.error('导出失败: ' + res.error)
      return
    }
    ElMessage.success(`已导出 ${res.data?.count ?? tableData.value.length} 条银行账号`)
    if (res.data?.filePath || res.filePath) {
      await window.api.export.openFile(res.data?.filePath || res.filePath)
    }
  } finally {
    exporting.value = false
  }
}

function handleImportFinished() {
  importDialogVisible.value = false
  void fetchData()
}

onMounted(fetchData)
</script>

<style scoped>
.dict-page { display: flex; flex-direction: column; height: 100%; }
.toolbar { display: flex; gap: 8px; margin-bottom: 10px; }
.toolbar-spacer { flex: 1; }
</style>
