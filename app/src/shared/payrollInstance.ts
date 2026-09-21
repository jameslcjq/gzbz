export type PayrollInstanceId = 'main' | 'copy2'

export type PayrollInstanceSummary = {
  id: PayrollInstanceId
  displayName: string
  isSecondary: boolean
  dataRoot: string
  installRoot: string
  businessImportRoot: string
  importFolder: string
  /** 顶层「工资数据」：只放每月工资报账月结归档（保留 YYYY-MM 结构）。 */
  salaryOutputRoot: string
  /** 顶层「数据输出」：除工资报账外的一切输出，平铺不建子目录。 */
  dataOutputRoot: string
  /** 旧输出位置 gzbzdata\工资数据：只读回退，不再写入。 */
  legacySalaryOutputRoot: string
  tempRoot: string
  userDataRoot: string | null
  portalPartitionPrefix: string
  shortcutSuffix: string
}

type ResolveInput = {
  env?: Record<string, string | undefined>
  argv?: string[]
  execPath?: string
  appName?: string
}

type BuildInput = {
  id: PayrollInstanceId
  isDevelopment: boolean
  env?: Record<string, string | undefined>
  /**
   * 业务根覆盖：只有 config/paths 的盘符兜底探测会传。
   * 传入时路径形态不变（仍是 <根>\laojiu\gzbz[2] 那一套子目录），只换最前面的盘符/家目录。
   */
  baseRootOverride?: string
}

const mainRoot = 'D:\\laojiu\\gzbz'
const copy2Root = 'D:\\laojiu\\gzbz2'
const dataRootName = 'gzbzdata'
const installRootName = 'gongzibaozhang'
const copy2InstallRootName = 'gongzibaozhang2'
const businessImportRootName = '数据导入'
const copy2BusinessImportRootName = '数据导入2'
const salaryOutputRootName = '工资数据'
const copy2SalaryOutputRootName = '工资数据2'
const dataOutputRootName = '数据输出'
const copy2DataOutputRootName = '数据输出2'

export function resolvePayrollInstanceId(input: ResolveInput = {}): PayrollInstanceId {
  const execPath = String(input.execPath || '').toLowerCase()
  const appName = String(input.appName || '').toLowerCase()
  if (
    execPath.includes('\\gongzibaozhang2\\') ||
    execPath.includes('/gongzibaozhang2/') ||
    execPath.includes('\\gongzibaozhang\\实例2\\') ||
    execPath.includes('/gongzibaozhang/实例2/') ||
    execPath.includes('\\gzbz2\\') ||
    execPath.includes('/gzbz2/') ||
    execPath.includes('\\gzxt2\\') ||
    execPath.includes('/gzxt2/') ||
    execPath.includes('工资报账系统2') ||
    execPath.includes('工资系统2') ||
    appName.includes('工资报账系统2') ||
    appName.includes('工资系统2')
  ) {
    return 'copy2'
  }
  return 'main'
}

/**
 * 盘符兜底候选：`D:\laojiu\gzbz` → `C:\laojiu\gzbz` → `<家目录>\laojiu\gzbz`。
 *
 * 学校机器可能没有 D 盘，或者入域后无权写 `D:\` 根。路径形态保持 `laojiu\gzbz`
 * 不变（品牌考虑，见干净版拆分方案 §7.2），只替换最前面的盘符/家目录。
 * 选哪一个由 config/paths 决定，这里只负责给出候选。
 */
export function buildBusinessRootCandidates(
  id: PayrollInstanceId,
  homeDir?: string
): string[] {
  const primary = id === 'copy2' ? copy2Root : mainRoot
  // 'D:\laojiu\gzbz' → 'laojiu\gzbz'
  const tail = primary.slice(primary.indexOf('\\') + 1)
  const candidates = [primary, joinWin('C:', tail)]
  if (homeDir) candidates.push(joinWin(homeDir, tail))
  return candidates.filter((item, index) => candidates.indexOf(item) === index)
}

export function buildPayrollInstanceSummary(input: BuildInput): PayrollInstanceSummary {
  const isCopy2 = input.id === 'copy2'
  const businessRoot = input.baseRootOverride || (isCopy2 ? copy2Root : mainRoot)
  const dataRoot = joinWin(businessRoot, dataRootName)
  // 两个实例的目录结构完全对称，只差一个「2」：程序都装在业务根下的子目录，
  // 数据目录（gzbzdata / 数据导入 / 工资数据 / 数据输出）与它同级。
  // 实例2 早期误装在业务根本身，导致程序文件和数据目录混在一层——
  // 卸载脚本的"只删程序、保留数据"白名单一旦漏项就会连数据一起递归删掉，
  // 已经因此漏掉过工资数据2/数据输出2。改回子目录后，数据目录在上一级、根本扫不到。
  const installRoot = joinWin(businessRoot, isCopy2 ? copy2InstallRootName : installRootName)
  const businessImportRoot = joinWin(
    businessRoot,
    isCopy2 ? copy2BusinessImportRootName : businessImportRootName
  )
  const importFolder = businessImportRoot
  const salaryOutputRoot = joinWin(
    businessRoot,
    isCopy2 ? copy2SalaryOutputRootName : salaryOutputRootName
  )
  const dataOutputRoot = joinWin(
    businessRoot,
    isCopy2 ? copy2DataOutputRootName : dataOutputRootName
  )
  // 旧输出位置：gzbzdata\工资数据。改造前的历史文件留在这里，只读回退，不再写入。
  const legacySalaryOutputRoot = joinWin(dataRoot, '工资数据')
  const tempRoot = joinWin(dataRoot, 'temp')
  const userDataRoot = joinWin(dataRoot, 'userData')

  return {
    id: input.id,
    displayName: isCopy2 ? '老九工资报账系统2' : '老九工资报账系统',
    isSecondary: isCopy2,
    dataRoot,
    installRoot,
    businessImportRoot,
    importFolder,
    salaryOutputRoot,
    dataOutputRoot,
    legacySalaryOutputRoot,
    tempRoot,
    userDataRoot,
    portalPartitionPrefix: isCopy2 ? 'integrated-portal2' : 'integrated-portal',
    shortcutSuffix: isCopy2 ? '2' : ''
  }
}

function joinWin(...segments: string[]): string {
  return segments
    .map((segment, index) =>
      index === 0
        ? segment.replace(/[\\/]+$/, '')
        : segment.replace(/^[\\/]+|[\\/]+$/g, '')
    )
    .filter(Boolean)
    .join('\\')
}
