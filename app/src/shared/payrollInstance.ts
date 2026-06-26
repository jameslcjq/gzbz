export type PayrollInstanceId = 'main' | 'copy2'

export type PayrollInstanceSummary = {
  id: PayrollInstanceId
  displayName: string
  isSecondary: boolean
  dataRoot: string
  installRoot: string
  businessImportRoot: string
  importFolder: string
  outputRoot: string
  tempRoot: string
  exchangeRoot: string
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
}

const laojiuRoot = 'D:\\laojiu\\gzbz'
const dataRootName = 'gzbzdata'
const installRootName = 'gongzibaozhang'
const businessImportRootName = '数据导入'

export function resolvePayrollInstanceId(input: ResolveInput = {}): PayrollInstanceId {
  const execPath = String(input.execPath || '').toLowerCase()
  const appName = String(input.appName || '').toLowerCase()
  if (
    execPath.includes('\\gongzibaozhang2\\') ||
    execPath.includes('/gongzibaozhang2/') ||
    execPath.includes('\\gongzibaozhang\\实例2\\') ||
    execPath.includes('/gongzibaozhang/实例2/') ||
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

export function buildPayrollInstanceSummary(input: BuildInput): PayrollInstanceSummary {
  const isCopy2 = input.id === 'copy2'
  const instanceSubdir = isCopy2 ? '实例2' : ''
  const appendInstanceSubdir = (root: string) => instanceSubdir ? joinWin(root, instanceSubdir) : root
  const dataRoot = appendInstanceSubdir(joinWin(laojiuRoot, dataRootName))
  const installRoot = appendInstanceSubdir(joinWin(laojiuRoot, installRootName))
  const businessImportRoot = joinWin(laojiuRoot, businessImportRootName)
  const importFolder = businessImportRoot
  const outputRoot = joinWin(dataRoot, '工资数据')
  const tempRoot = joinWin(dataRoot, 'temp')
  const exchangeRoot = joinWin(dataRoot, '交换包')
  const userDataRoot = joinWin(dataRoot, 'userData')

  return {
    id: input.id,
    displayName: isCopy2 ? '老九工资报账系统2' : '老九工资报账系统',
    isSecondary: isCopy2,
    dataRoot,
    installRoot,
    businessImportRoot,
    importFolder,
    outputRoot,
    tempRoot,
    exchangeRoot,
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
