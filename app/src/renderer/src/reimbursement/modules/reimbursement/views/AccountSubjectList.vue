<template>
  <div class="dict-page">
    <div class="toolbar">
      <span class="toolbar-spacer" />
      <el-button size="small" @click="importDialogVisible = true">导入</el-button>
      <el-button size="small" :loading="exporting" @click="handleExport">导出</el-button>
      <el-button type="primary" size="small" @click="showAdd">新增</el-button>
    </div>
    <el-table :data="tableData" border size="small" :height="tableHeight" highlight-current-row>
      <el-table-column prop="sort_order" label="序号" width="60" align="center" />
      <el-table-column prop="name" label="科目名称" width="180" />
      <el-table-column label="常用" width="92" align="center">
        <template #default="{ row }">
          <el-switch
            :model-value="Number(row.is_common || 0)"
            :active-value="1"
            :inactive-value="0"
            size="small"
            inline-prompt
            active-text="是"
            inactive-text="否"
            @change="toggleCommon(row, $event)"
          />
        </template>
      </el-table-column>
      <el-table-column prop="dept_eco_class" label="部门经济分类编码" width="160" />
      <el-table-column prop="default_summary" label="默认摘要" show-overflow-tooltip />
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="showEdit(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑科目' : '新增科目'" width="500px" :close-on-click-modal="false">
      <el-form :model="form" label-width="130px">
        <el-form-item label="科目名称">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="部门经济分类编码">
          <el-input v-model="form.dept_eco_class" />
        </el-form-item>
        <el-form-item label="默认摘要">
          <el-input v-model="form.default_summary" />
        </el-form-item>
        <el-form-item label="常用科目">
          <el-switch
            v-model="form.is_common"
            :active-value="1"
            :inactive-value="0"
            inline-prompt
            active-text="是"
            inactive-text="否"
          />
        </el-form-item>
        <el-form-item label="排序号">
          <el-input-number v-model="form.sort_order" :min="1" :controls="false" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="handleSave">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="importDialogVisible" title="导入记账科目" width="920px" :close-on-click-modal="false" destroy-on-close>
      <ImportDialog
        default-table="account_subject"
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
const dialogVisible = ref(false)
const importDialogVisible = ref(false)
const exporting = ref(false)
const editingId = ref<number | null>(null)
const tableHeight = 'calc(100vh - 150px)'

const form = reactive({ name: '', dept_eco_class: '', default_summary: '', sort_order: 1, is_common: 0 })

async function fetchData() {
  const res = await window.api.crud.findAll('accountSubject')
  if (res.success) tableData.value = res.data
}

function showAdd() {
  editingId.value = null
  const nextOrder = tableData.value.length > 0 ? Math.max(...tableData.value.map((r: any) => r.sort_order || 0)) + 1 : 1
  Object.assign(form, { name: '', dept_eco_class: '', default_summary: '', sort_order: nextOrder, is_common: 0 })
  dialogVisible.value = true
}

function showEdit(row: any) {
  editingId.value = row.id
  Object.assign(form, {
    name: row.name,
    dept_eco_class: row.dept_eco_class || '',
    default_summary: row.default_summary || '',
    sort_order: row.sort_order || 1,
    is_common: Number(row.is_common || 0),
  })
  dialogVisible.value = true
}

async function handleSave() {
  if (!form.name) { ElMessage.warning('科目名称不能为空'); return }
  const payload = {
    ...form,
    default_summary: form.default_summary || defaultSubjectSummary(form.name),
  }
  if (editingId.value) {
    const res = await window.api.crud.update('accountSubject', editingId.value, payload)
    if (!res.success) { ElMessage.error('更新失败: ' + res.error); return }
    ElMessage.success('更新成功')
  } else {
    const res = await window.api.crud.insert('accountSubject', payload)
    if (!res.success) { ElMessage.error('新增失败: ' + res.error); return }
    ElMessage.success('新增成功')
  }
  dialogVisible.value = false
  fetchData()
}

async function handleDelete(row: any) {
  try {
    await ElMessageBox.confirm(`确定删除记账科目「${row.name || row.id}」吗？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  const res = await window.api.crud.delete('accountSubject', row.id)
  if (!res.success) {
    ElMessage.error('删除失败: ' + (res.error || '未知错误'))
    return
  }
  ElMessage.success('已删除')
  fetchData()
}

async function toggleCommon(row: any, value: string | number | boolean) {
  const isCommon = value ? 1 : 0
  const res = await window.api.crud.update('accountSubject', row.id, { is_common: isCommon })
  if (!res.success) {
    ElMessage.error('更新常用设置失败: ' + res.error)
    return
  }
  row.is_common = isCommon
  tableData.value = [...tableData.value].sort(sortSubjects)
}

async function handleExport() {
  exporting.value = true
  try {
    const res: any = await window.api.export.dictionary({ tableName: 'account_subject' })
    if (!res.success) {
      ElMessage.error('导出失败: ' + res.error)
      return
    }
    ElMessage.success(`已导出 ${res.data?.count ?? tableData.value.length} 条记账科目`)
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

function defaultSubjectSummary(subjectName: string) {
  const name = String(subjectName || '').trim()
  return name ? `支付${name}` : ''
}

function sortSubjects(a: any, b: any) {
  const commonDiff = Number(b.is_common || 0) - Number(a.is_common || 0)
  if (commonDiff) return commonDiff
  const orderDiff = Number(a.sort_order || 0) - Number(b.sort_order || 0)
  if (orderDiff) return orderDiff
  return String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN')
}

onMounted(fetchData)
watchSyncDataRefresh(
  () => true,
  async () => {
    if (dialogVisible.value) {
      ElMessage.info('数据已更新，请保存或关闭当前科目编辑弹窗后刷新')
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
