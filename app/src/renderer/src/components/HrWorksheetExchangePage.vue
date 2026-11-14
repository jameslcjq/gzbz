<script setup lang="ts">
import {ref} from 'vue'
const period=ref(new Date().toISOString().slice(0,7)),busy=ref(false),message=ref('')
async function perform(fn:()=>Promise<void>){if(busy.value)return;busy.value=true;try{await fn()}catch(e){message.value=e instanceof Error?e.message:String(e)}finally{busy.value=false}}
async function exportPayroll(){await perform(async()=>{const r=await window.salaryApi.exportPayrollPublication(period.value);message.value=`已导出 ${r.rowCount} 条工资：${r.filePath}。请在网页预览上传。`})}
async function importPersonnel(e:Event){await perform(async()=>{const file=(e.target as HTMLInputElement).files?.[0];if(!file)return;if(file.size>8*1024*1024)throw Error('文件过大');const r=await window.salaryApi.importPayrollPersonnelSnapshot(JSON.parse(await file.text()));message.value=`已接收 ${r.changed} 条期间人员资料，请通过同步数据传到另一台电脑。`})}
</script>
<template><section><h3>工资资料发布</h3><p>本地计算和封存工资，按月份导出后在网页预览发布。网页不会改写本地工资。</p><label>工资月份<input v-model="period" type="month"></label><button :disabled="busy" @click="exportPayroll">导出工资供网页查询</button><h3>工资办理人员快照</h3><p>只接收指定期间的人员编号及状态，供断网办理使用。相同期间资料不可被不同内容覆盖；两台电脑通过原同步数据流程交换。</p><input type="file" accept=".json" :disabled="busy" @change="importPersonnel"><p role="status">{{message}}</p></section></template>
