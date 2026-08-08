/** 月结归档文件命名：保留用途、归档日期和原文件名，不再加“工资报账月结_”前缀。 */
export function buildMonthlyPayrollArchiveFileName(
  label: string,
  archiveDate: string,
  sourceName: string
): string {
  return `${label}_${archiveDate}_${sourceName}`
}

/**
 * 识别新旧两种归档名。旧版本已经归档的文件仍要能用于打印、反月结和源文件恢复。
 */
export function isMonthlyPayrollArchivedFileForLabel(
  name: string,
  label: string,
  originalName: string
): boolean {
  return (
    name === `${label}_${originalName}` ||
    (name.startsWith(`${label}_`) && name.endsWith(`_${originalName}`)) ||
    (name.startsWith(`工资报账月结_${label}_`) && name.endsWith(`_${originalName}`))
  )
}
