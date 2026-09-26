<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'

/**
 * 工资表格工具栏上的调整入口：在职工资「调资」、退休工资「调整房补」。
 * 点按钮 → 先提示该选哪份表格 → 选对应的 Excel（默认打开导入目录）→ 右侧抽屉里直接出比对结果 → 勾选写入。
 */
const SalaryBriefPanel = defineAsyncComponent(() => import('./SalaryBriefPanel.vue'))
const RetireeHousingPanel = defineAsyncComponent(() => import('./RetireeHousingPanel.vue'))

const props = defineProps<{ worksheetName: string }>()
const emit = defineEmits<{ changed: [] }>()

const kind = computed(() =>
  props.worksheetName === '在职工资' ? 'brief' : props.worksheetName === '退休工资' ? 'housing' : null
)
const label = computed(() => (kind.value === 'brief' ? '调资' : '调整房补'))
const pickTitle = computed(() =>
  kind.value === 'brief' ? '选择调资简表（人社导出的工资简表）' : '选择人员明细导出（退休人员待遇明细）'
)
const pickHint = computed(() =>
  kind.value === 'brief'
    ? '请选择人社导出的「调资简表」（工资简表）。选好后右侧列出与在职工资不一致的人，勾选后再写入。'
    : '请选择「人员明细导出」表格（退休人员待遇明细）。选好后右侧列出新的住房补贴核算结果，勾选后再写入。'
)
const drawerTitle = computed(() => (kind.value === 'brief' ? '调资简表比对' : '调整退休房补'))

const hintVisible = ref(false)
const visible = ref(false)
const filePath = ref('')
const picking = ref(false)

async function start(): Promise<void> {
  hintVisible.value = false
  picking.value = true
  try {
    const picked = await window.salaryApi.chooseAnnualAdjustmentFiles({ title: pickTitle.value, multi: false })
    if (!picked?.length) return
    filePath.value = picked[0].filePath
    visible.value = true
  } finally {
    picking.value = false
  }
}
</script>

<template>
  <template v-if="kind">
    <el-popover v-model:visible="hintVisible" trigger="click" placement="bottom-start" :width="340">
      <template #reference>
        <el-button type="primary" plain :loading="picking">{{ label }}</el-button>
      </template>
      <p class="pick-hint">{{ pickHint }}</p>
      <div class="pick-hint-actions">
        <el-button size="small" @click="hintVisible = false">取消</el-button>
        <el-button size="small" type="primary" @click="start">选择文件</el-button>
      </div>
    </el-popover>
    <el-drawer v-model="visible" :title="drawerTitle" size="72%" append-to-body destroy-on-close>
      <SalaryBriefPanel v-if="kind === 'brief'" :file-path="filePath" @changed="emit('changed')" />
      <RetireeHousingPanel v-else :file-path="filePath" @changed="emit('changed')" />
    </el-drawer>
  </template>
</template>

<style scoped>
.pick-hint {
  margin: 0 0 10px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}
.pick-hint-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
