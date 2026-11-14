import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { ref } from 'vue'
import { expect, it, vi } from 'vitest'
import * as helpers from '../../src/renderer/src/syncDiffHelpers'
import { displayWorksheetName } from '../../src/renderer/src/appModules'
import { crossDepartmentPreview } from '../fixtures/crossDepartmentPreview'

const source = readFileSync('src/renderer/src/App.vue', 'utf8')
const script = parse(source).descriptor.scriptSetup!.content
const ast = ts.createSourceFile('App.ts', script, ts.ScriptTarget.ES2022, true)
const names = ['handleImportedWorksheetName', 'promptHrMasterSync', 'promptTeacherDetailMasterSync', 'handleTownshipImported', 'openSyncDiffDialog', 'cancelSyncDiffDialog', 'showIdCardLookupNotice', 'escapeHtml']
const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name!.text)).map(node => node.getText(ast)).join('\n')

function page(emptyMaster = false) {
  const preview = crossDepartmentPreview(emptyMaster)
  const api = {
    previewHrMasterSyncFromIntegrated: vi.fn().mockResolvedValue(preview),
    previewTeacherDetailMasterSync: vi.fn().mockResolvedValue(preview),
    previewTownshipMasterSync: vi.fn().mockResolvedValue(preview),
    fillTownshipIdCardsByHrName: vi.fn().mockResolvedValue({ updatedRows: 1, issues: [] }),
    applyHrMasterSyncFromIntegrated: vi.fn(), applyTeacherDetailMasterSync: vi.fn(), applyTownshipMasterSync: vi.fn()
  }
  const state = { syncDiffDialogVisible: ref(false), syncDiffDialogTitle: ref(''), syncDiffDialogSummary: ref(''), syncDiffRows: ref<any[]>([]) }
  const deps = { ...helpers, ...state, window: { salaryApi: api }, displayWorksheetName,
    ElMessage: { error: vi.fn(), success: vi.fn() }, ElMessageBox: { alert: vi.fn() }, loadRecords: vi.fn() }
  const compiled = ts.transpileModule(`let hrMasterSyncPrompting=false, teacherDetailSyncPrompting=false, townshipSyncPrompting=false, syncDiffResolver;\n${functions}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText
  // 执行App.vue原函数，只替换IPC及消息弹窗边界。
  const actions = new Function(...Object.keys(deps), compiled + '\nreturn {handleImportedWorksheetName,cancelSyncDiffDialog};')(...Object.values(deps))
  return { api, state, deps, actions }
}

it.each([
  ['乡镇补贴', false]
] as const)('R-GZ-20261114-CROSS: importing %s (empty=%s) opens actual read-only comparison without applying', async (name, empty) => {
  const p = page(empty)
  const running = p.actions.handleImportedWorksheetName(name)
  for (let i = 0; i < 12; i++) await Promise.resolve()
  expect(p.deps.ElMessage.error).not.toHaveBeenCalled()
  expect(p.state.syncDiffDialogVisible.value).toBe(true)
  expect(p.state.syncDiffDialogTitle.value).toContain('只读')
  expect(p.state.syncDiffRows.value[0]).toMatchObject({ name: '虚构核对甲', currentValue: empty ? '' : '虚构原单位', nextValue: '虚构新单位', selected: false })
  p.actions.cancelSyncDiffDialog(); await running
  expect(p.state.syncDiffDialogVisible.value).toBe(false)
  for (const method of ['applyHrMasterSyncFromIntegrated', 'applyTeacherDetailMasterSync', 'applyTownshipMasterSync'] as const) expect(p.api[method]).not.toHaveBeenCalled()
  if (name === '乡镇补贴') {
    expect(p.api.fillTownshipIdCardsByHrName).toHaveBeenCalledOnce()
    expect(p.deps.loadRecords).toHaveBeenCalledOnce()
  }
})

it('R-GZ-20261114-CROSS: preview failure explains failure and allows retry', async () => {
  const p = page()
  p.api.previewTownshipMasterSync.mockRejectedValueOnce(new Error('虚构读取失败'))
  await p.actions.handleImportedWorksheetName('乡镇补贴')
  expect(p.deps.ElMessage.error).toHaveBeenCalledWith('虚构读取失败')
  expect(p.state.syncDiffDialogVisible.value).toBe(false)
  const retry = p.actions.handleImportedWorksheetName('乡镇补贴')
  for (let i = 0; i < 12; i++) await Promise.resolve()
  expect(p.state.syncDiffDialogVisible.value).toBe(true)
  p.actions.cancelSyncDiffDialog(); await retry
})

it('R-GZ-20261114-CROSS: templates explain the replacement route and expose no old apply action', () => {
  const appTemplate = parse(source).descriptor.template!.content
  expect(appTemplate).toContain('人事七表交换预览并采纳')
  expect(appTemplate).not.toContain('confirmSyncDiffDialog')
  const audit = parse(readFileSync('src/renderer/src/components/ConsistencyAuditPage.vue', 'utf8')).descriptor
  expect(audit.template!.content).toContain('来源业务由负责部门在原业务入口办理')
  expect(audit.template!.content).toContain('@click="runAudit"')
  expect(audit.scriptSetup!.content).not.toContain('applyConsistencyAudit')
  expect(audit.template!.content).not.toContain('applySelected')
})

it.each(['在职工资','在编教职工基本信息'])('R-HR-EXIT-20261115: import %s does not read retired HR services',async name=>{
 const p=page();await p.actions.handleImportedWorksheetName(name);
 expect(p.api.previewHrMasterSyncFromIntegrated).not.toHaveBeenCalled();
 expect(p.api.previewTeacherDetailMasterSync).not.toHaveBeenCalled();
 expect(p.state.syncDiffDialogVisible.value).toBe(false);expect(p.deps.ElMessage.error).not.toHaveBeenCalled();
});
it('R-HR-EXIT-20261115: startup does not invoke retired HR compensation',()=>{
 const calls:string[]=[];function visit(node:ts.Node){if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression))calls.push(node.expression.text);ts.forEachChild(node,visit)}visit(ast);
 expect(calls).not.toContain('promptPendingMasterSyncs');
});
