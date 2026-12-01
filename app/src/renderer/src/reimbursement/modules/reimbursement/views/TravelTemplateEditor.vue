<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  applyTravelTemplate, collectTemplateFields, defaultFieldAdjustment, emptyTravelTemplates,
  moveTemplateField, parseTravelTemplates, MM_PX, TRAVEL_TEMPLATE_TYPES,
  type FieldAdjustment, type TravelTemplates, type TravelTemplateType, type TemplateFieldGroup
} from './travelTemplateLayout'

const props = defineProps<{
  modelValue: boolean
  templates: TravelTemplates
  preview: (type: TravelTemplateType) => string
  save: (templates: TravelTemplates) => Promise<void>
  printSample: (type: TravelTemplateType, templates: TravelTemplates) => Promise<void>
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const labels: Record<TravelTemplateType, string> = { approval: '出差登记单', reimbursement: '差旅费报销单', 'school-expense': '学校报销单', 'school-audit': '财务支出审核监督表' }
const draft = ref(emptyTravelTemplates())
const active = ref<TravelTemplateType>('approval')
const selected = ref('')
const fields = ref<Array<{ key: string; label: string; value: string }>>([])
const host = ref<HTMLElement>()
const dirty = ref(false)
const busy = ref(false)
const error = ref('')
const search = ref('')
const zoom = ref(100)
let shadow: ShadowRoot | undefined
let paper: HTMLElement | undefined
let groups: TemplateFieldGroup[] = []
let drag: { pointer: number; clientX: number; clientY: number; field: FieldAdjustment; scale: number } | undefined
const adjustment = computed(() => draft.value.forms[active.value].fields[selected.value] || defaultFieldAdjustment())
const filteredFields = computed(() => fields.value.filter(field => `${field.label} ${field.value}`.includes(search.value)))
const size = computed(() => active.value.startsWith('school') ? {width:225,height:135} : {width:230,height:140})

watch(() => props.modelValue, async visible => {
  if (!visible) { stopDrag(); return }
  draft.value = parseTravelTemplates(props.templates)
  dirty.value = false
  error.value = ''
  selected.value = ''
  await nextTick()
  renderPreview()
})
watch(active, async () => { selected.value = ''; search.value = ''; stopDrag(); await nextTick(); renderPreview() })

function renderPreview() {
  if (!props.modelValue || !host.value) return
  try {
    shadow = host.value.shadowRoot || host.value.attachShadow({ mode: 'open' })
    const css = Array.from(document.styleSheets).map(sheet => Array.from(sheet.cssRules).map(rule => rule.cssText).join('\n')).join('\n')
    shadow.replaceChildren()
    const style = document.createElement('style')
    style.textContent = css + `
      :host {display:block;position:relative;background:white;width:${size.value.width}mm;height:${size.value.height}mm;}
      .travel-print-root {display:block!important;position:relative!important;left:0!important;top:0!important;margin:0!important;}
      .travel-print-root .print-page,.school-form {margin:0!important;height:${size.value.height}mm!important;overflow:visible!important;}
      .travel-print-root td {overflow:visible!important;}
      .tv-v {cursor:move;outline:1px dashed #6aa1c5;user-select:none;touch-action:none;}
      [data-template-selected] {outline:2px solid #1767ae!important;background:#edf6ff;}
      .vte-bottom-image {position:absolute;inset:0;width:100%;height:100%;object-fit:fill;pointer-events:none;}
      :host(.vte-with-image) .print-page,:host(.vte-with-image) .school-form {background:transparent!important;}
      :host(.vte-with-image) .travel-print-root * {visibility:hidden;}
      :host(.vte-with-image) .travel-print-root .tv-v {visibility:visible;}
    `
    shadow.append(style)
    const content = document.createElement('div')
    content.innerHTML = props.preview(active.value)
    // 只显示第一张，调整按字段结构应用于同类单据的每一页。
    content.querySelectorAll('.print-page,.school-form').forEach((page, index) => { if (index) page.remove() })
    content.querySelectorAll('.sp-half').forEach((page, index) => { if (index) page.remove() })
    shadow.append(content)
    paper = content.querySelector<HTMLElement>('.travel-print-root') || undefined
    if (!paper) throw new Error('缺少模板预览区域')
    groups = collectTemplateFields(paper)
    fields.value = groups.map(group => ({ key: group.key, label: group.label, value: group.values.map(value => value.textContent).join(' ').slice(0, 35) }))
    renderAdjustments()
    shadow.addEventListener('pointerdown', startDrag)
    error.value = ''
  } catch (cause) { error.value = `模板预览失败：${cause instanceof Error ? cause.message : String(cause)}` }
}

function renderAdjustments() {
  if (!paper || !shadow) return
  applyTravelTemplate(paper, draft.value.forms[active.value])
  shadow.querySelector('.vte-bottom-image')?.remove()
  const background = draft.value.forms[active.value].background
  host.value?.classList.toggle('vte-with-image', !!background)
  if (background) {
    const image = document.createElement('img')
    image.className = 'vte-bottom-image'
    image.alt = '仅预览的空白单据底图'
    image.src = background
    shadow.insertBefore(image, paper.parentElement)
  }
  highlight()
}
function highlight() {
  if (!paper) return
  paper.querySelectorAll('[data-template-selected]').forEach(element => element.removeAttribute('data-template-selected'))
  const group = groups.find(item => item.key === selected.value)
  if (!group) return
  const outputs = Array.from(paper.querySelectorAll<HTMLElement>('[data-template-output]')).filter(element => element.getAttribute('data-template-output') === group.key)
  for (const element of outputs.length ? outputs : group.values) element.setAttribute('data-template-selected', '')
}
function select(key: string) { selected.value = key; highlight() }
function setField(patch: Partial<FieldAdjustment>) {
  if (!selected.value || busy.value) return
  draft.value.forms[active.value].fields[selected.value] = { ...adjustment.value, ...patch }
  dirty.value = true
  renderAdjustments()
}
function setNumber(key: 'x' | 'y' | 'fontPt' | 'widthMm', value: number | null | undefined) {
  if (key === 'x' || key === 'y') {
    setField({ [key]: typeof value === 'number' && Number.isFinite(value) ? value : 0 })
    return
  }
  setField({ [key]: typeof value === 'number' && Number.isFinite(value) ? value : null })
}
function startDrag(event: Event) {
  const pointer = event as PointerEvent
  if (busy.value || pointer.button !== 0) return
  const target = pointer.composedPath().find(node => node instanceof HTMLElement && node.classList.contains('tv-v')) as HTMLElement | undefined
  if (!target) return
  const key = target.getAttribute('data-template-output') || groups.find(group => group.values.includes(target))?.key
  if (!key) return
  select(key)
  pointer.preventDefault()
  drag = { pointer:pointer.pointerId, clientX:pointer.clientX, clientY:pointer.clientY, field:{...adjustment.value}, scale:host.value!.getBoundingClientRect().width / (size.value.width * MM_PX) }
  window.addEventListener('pointermove', moveDrag)
  window.addEventListener('pointerup', stopDrag)
  window.addEventListener('pointercancel', stopDrag)
  window.addEventListener('blur', stopDrag)
}
function moveDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointer) return
  setField(moveTemplateField(drag.field, (event.clientX-drag.clientX)/(MM_PX*drag.scale), (event.clientY-drag.clientY)/(MM_PX*drag.scale)))
}
function stopDrag() {
  drag = undefined
  window.removeEventListener('pointermove', moveDrag)
  window.removeEventListener('pointerup', stopDrag)
  window.removeEventListener('pointercancel', stopDrag)
  window.removeEventListener('blur', stopDrag)
}
onBeforeUnmount(stopDrag)

async function close() {
  if (busy.value) return
  if (dirty.value) {
    try { await ElMessageBox.confirm('有未保存的模板调整，放弃这些调整并关闭？', '关闭模板编辑', {confirmButtonText:'放弃调整',cancelButtonText:'继续编辑',type:'warning'}) }
    catch { return }
  }
  stopDrag()
  emit('update:modelValue', false)
}
async function save() {
  busy.value = true
  try {
    const templates = parseTravelTemplates(draft.value)
    await props.save(templates)
    dirty.value = false
    ElMessage.success('四张模板已保存，下次打印自动使用')
  } catch (cause) { ElMessage.error(`保存失败，调整仍保留：${cause instanceof Error ? cause.message : String(cause)}`) }
  finally { busy.value = false }
}
async function printSample() {
  busy.value = true
  try { await props.printSample(active.value, parseTravelTemplates(draft.value)) }
  catch (cause) { ElMessage.error(`试打失败：${cause instanceof Error ? cause.message : String(cause)}`) }
  finally { busy.value = false }
}
async function resetForm() {
  try { await ElMessageBox.confirm('恢复本张单据的默认排版并移除参考底图？保存后生效。', '恢复默认', {type:'warning'}) }
  catch { return }
  draft.value.forms[active.value] = { fields: {} }
  dirty.value = true
  renderAdjustments()
}
function resetField() {
  delete draft.value.forms[active.value].fields[selected.value]
  dirty.value = true
  renderAdjustments()
}
function setRowGap(value: number | null | undefined) {
  draft.value.forms[active.value].rowGapMm = typeof value === 'number' && Number.isFinite(value) ? value : 0
  dirty.value = true
  renderAdjustments()
}
async function uploadBackground(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    if (!['image/png','image/jpeg'].includes(file.type) || file.size > 5*1024*1024) throw new Error('请选择 5MB 以内的 PNG/JPEG 空白单据图片')
    const url = URL.createObjectURL(file)
    const image = new Image()
    try {
      image.src = url
      await image.decode()
      if (image.width > 10000 || image.height > 10000) throw new Error('图片尺寸过大')
      const ratio = Math.min(1,1600/Math.max(image.width,image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.width*ratio)
      canvas.height = Math.round(image.height*ratio)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法处理底图')
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height)
      const background = canvas.toDataURL('image/jpeg',0.85)
      if (background.length > 1400000) throw new Error('图片内容过大，请裁剪空白单据后重试')
      draft.value.forms[active.value].background = background
      dirty.value = true
      renderAdjustments()
    } finally { URL.revokeObjectURL(url) }
  } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : String(cause)) }
  finally { busy.value = false; input.value = '' }
}
</script>

<template>
  <el-dialog :model-value="modelValue" title="四种单据模板编辑" width="96%" top="3vh" :before-close="close" :close-on-click-modal="false" :close-on-press-escape="!busy" destroy-on-close class="travel-template-dialog" @opened="renderPreview">
    <div class="template-tools">
      <el-radio-group v-model="active" :disabled="busy">
        <el-radio-button v-for="type in TRAVEL_TEMPLATE_TYPES" :key="type" :value="type">{{ labels[type] }}</el-radio-button>
      </el-radio-group>
      <label>显示比例 <select v-model.number="zoom"><option :value="75">75%</option><option :value="100">100%</option><option :value="125">125%</option></select></label>
      <el-button :disabled="busy" @click="resetForm">恢复本张默认</el-button>
    </div>
    <p class="template-note">拖动蓝框内容，或选中后输入毫米数。这里调整相对当前默认版式的位置；打印机整体偏移仍用“打印设置”。示例不入库，计算与分页不变。</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <div class="template-workspace">
      <div class="template-canvas-scroll">
        <div class="template-paper-space" :style="{width:`${size.width*zoom/100+30}mm`,height:`${size.height*zoom/100+30}mm`}">
          <div ref="host" class="template-paper" :style="{width:`${size.width}mm`,height:`${size.height}mm`,transform:`scale(${zoom/100})`}"></div>
        </div>
      </div>
      <aside class="template-properties">
        <el-input v-model="search" placeholder="查找字段或示例内容" clearable />
        <select class="template-field-list" :value="selected" size="7" aria-label="模板字段" @change="select(($event.target as HTMLSelectElement).value)">
          <option v-for="field in filteredFields" :key="field.key" :value="field.key">{{ field.label }} · {{ field.value }}</option>
        </select>
        <el-form label-width="90px" :disabled="busy || !selected">
          <el-form-item label="左右 mm"><el-input-number :model-value="adjustment.x" :min="-50" :max="50" :step="0.5" :precision="1" @update:model-value="setNumber('x',$event)" /></el-form-item>
          <el-form-item label="上下 mm"><el-input-number :model-value="adjustment.y" :min="-50" :max="50" :step="0.5" :precision="1" @update:model-value="setNumber('y',$event)" /></el-form-item>
          <el-form-item label="字号 pt"><el-input-number :model-value="adjustment.fontPt ?? undefined" :min="6" :max="24" :step="0.5" placeholder="原字号" @update:model-value="setNumber('fontPt',$event)" /></el-form-item>
          <el-form-item label="宽度 mm"><el-input-number :model-value="adjustment.widthMm ?? undefined" :min="1" :max="220" :step="0.5" placeholder="原宽度" @update:model-value="setNumber('widthMm',$event)" /></el-form-item>
          <el-form-item label="对齐"><el-select :model-value="adjustment.align" @update:model-value="setField({align:$event})"><el-option label="保持原样" value="original"/><el-option label="左对齐" value="left"/><el-option label="居中" value="center"/><el-option label="右对齐" value="right"/></el-select></el-form-item>
          <el-button :disabled="!selected || busy" @click="resetField">恢复选中字段</el-button>
        </el-form>
        <p class="template-note">正数向右／向下；字号、宽度留空沿用原值。签字空栏不自动填字。</p>
        <template v-if="active === 'reimbursement' || active === 'school-expense'">
          <label>明细行距增量 mm</label>
          <el-input-number :model-value="draft.forms[active].rowGapMm || 0" :min="-3" :max="8" :step="0.5" :disabled="busy" @update:model-value="setRowGap" />
          <p class="template-note">第一行不动，后续各行逐行增加间距；不增加明细行数，合计位置单独调。</p>
        </template>
        <label class="template-image-label">参考底图（仅预览）<input type="file" accept="image/png,image/jpeg" :disabled="busy" @change="uploadBackground" /></label>
        <p class="template-note">请使用裁剪好的空白单据图片，按本张纸张比例铺满。不要上传已填人员资料的单据。</p>
      </aside>
    </div>
    <template #footer>
      <span class="template-note">{{ dirty ? '有未保存调整' : '已保存状态' }} · 仅本机生效</span>
      <el-button :disabled="busy || !!error" @click="printSample">试打当前草稿（虚构数据）</el-button>
      <el-button :disabled="busy" @click="close">关闭</el-button>
      <el-button type="primary" :loading="busy" :disabled="!!error" @click="save">保存全部四张模板</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.template-tools {display:flex;gap:16px;align-items:center;flex-wrap:wrap;}
.template-note {font-size:12px;color:#667085;line-height:1.6;margin:8px 0;}
.template-workspace {display:grid;grid-template-columns:minmax(0,1fr) 305px;gap:18px;height:65vh;min-height:430px;}
.template-canvas-scroll {overflow:auto;background:#e8edf2;border:1px solid #d0d7df;border-radius:6px;}
.template-paper-space {padding:15mm;box-sizing:border-box;}
.template-paper {transform-origin:top left;box-shadow:0 2px 10px #0002;}
.template-properties {overflow:auto;padding:4px 8px;}
.template-field-list {width:100%;margin:10px 0;border:1px solid #d0d7df;border-radius:4px;font-size:12px;}
.template-field-list option {padding:5px;}
.template-image-label {display:block;font-size:13px;margin-top:16px;}
.template-image-label input {display:block;width:100%;margin-top:8px;}
@media print {.travel-template-dialog {display:none!important;}}
</style>
