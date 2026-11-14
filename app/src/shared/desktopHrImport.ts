import { hrTableNames } from './hrWorksheets'

const webManagedTables = new Set<string>(hrTableNames)
export const desktopHrImportMessage = '人事七表已改为网页端导入和维护，本地不再导入；原文件保留，请到网页端上传。'
export function isWebManagedHrTable(name: string): boolean {
  return webManagedTables.has(name)
}
