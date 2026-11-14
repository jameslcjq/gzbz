import type { WorksheetMeta } from './types'
export const payrollPersonnelSnapshot: WorksheetMeta = {name:'payroll_personnel_snapshots',worksheetId:'payroll-personnel-snapshot',fields:['单位编码','所属月份','身份证号码','姓名','人员编号','人员状态','来源指纹'].map(name=>({fieldId:name,name,type:'text',controlType:2}))}
