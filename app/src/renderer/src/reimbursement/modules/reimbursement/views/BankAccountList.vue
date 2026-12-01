<template>
  <div class="dict-page">
    <div class="toolbar">
      <el-input v-model="keyword" placeholder="搜索收款人" clearable style="width: 220px" size="small" @input="handleSearch" />
      <span class="toolbar-spacer" />
      <el-button size="small" @click="importDialogVisible = true">导入</el-button>
      <el-button size="small" :loading="exporting" @click="handleExport">导出</el-button>
      <el-button type="primary" size="small" @click="showAdd">新增</el-button>
    </div>
    <el-table :data="tableData" border size="small" :height="tableHeight" highlight-current-row>
      <el-table-column prop="payee_name" label="收款人" width="200" show-overflow-tooltip />
      <el-table-column prop="payee_bank" label="开户行" width="300" show-overflow-tooltip />
      <el-table-column prop="payee_account" label="账号" show-overflow-tooltip />
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="showEdit(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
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
import { watchSyncDataRefresh } from '@renderer/syncDataRefresh'
import ImportDialog from '@/components/ImportDialog.vue'

const tableData = ref<any[]>([])
const allData = ref<any[]>([])
const keyword = ref('')
const dialogVisible = ref(false)
const importDialogVisible = ref(false)
const exporting = ref(false)
const editingId = ref<number | null>(null)
const tableHeight = 'calc(100vh - 150px)'

const form = reactive({ payee_name: '', payee_bank: '', payee_account: '' })

async function fetchData() {
  const res = await window.api.crud.findAll('bankAccount')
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
  editingId.value = null
  Object.assign(form, { payee_name: '', payee_bank: '', payee_account: '' })
  dialogVisible.value = true
}

function showEdit(row: any) {
  editingId.value = row.id
  Object.assign(form, { payee_name: row.payee_name, payee_bank: row.payee_bank, payee_account: row.payee_account })
  dialogVisible.value = true
}

async function handleSave() {
  if (!form.payee_name || !form.payee_account) { ElMessage.warning('收款人和账号不能为空'); return }
  if (editingId.value) {
    const res = await window.api.crud.update('bankAccount', editingId.value, { ...form })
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

async function handleDelete(row: any) {
  try {
    await ElMessageBox.confirm(`确定删除收款人「${row.payee_name || row.payee_account || row.id}」的银行账号吗？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  const res = await window.api.crud.delete('bankAccount', row.id)
  if (!res.success) {
    ElMessage.error('删除失败: ' + (res.error || '未知错误'))
    return
  }
  ElMessage.success('已删除')
  fetchData()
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
watchSyncDataRefresh(
  () => true,
  async () => {
    if (dialogVisible.value) {
      ElMessage.info('数据已更新，请保存或关闭当前银行账号编辑弹窗后刷新')
      return
    }
    await fetchData()
  },
  () => undefined
)
</script>

<style scoped>
.dict-page { display: flex; flex-direction: column; height: 100%; }
.toolbar { display: flex; gap: 8px; margin-bottom: 10px; }
.toolbar-spacer { flex: 1; }
</style>
