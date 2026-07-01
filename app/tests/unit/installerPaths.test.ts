import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readInstaller = (filename: string) =>
  readFileSync(resolve(process.cwd(), 'installer', filename), 'utf-8')

const readProjectFile = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf-8')

const sha256File = (path: string) =>
  createHash('sha256').update(readFileSync(resolve(process.cwd(), path))).digest('hex').toUpperCase()

describe('installer fixed paths', () => {
  it('creates the main program, data, and import directories under D:\\laojiu\\gzbz', () => {
    const script = readInstaller('installer.nsh')

    expect(script).toContain('InstallLocation "D:\\laojiu\\gzbz\\gongzibaozhang"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz\\gzbzdata"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz\\gzbzdata\\工资数据"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\已导入"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\导入失败"')
    expect(script).toContain('CreateShortcut "$DESKTOP\\数据导入.lnk" "D:\\laojiu\\gzbz\\数据导入"')
    expect(script).toContain('Delete "$DESKTOP\\数据导入 (*).lnk"')
    expect(script).toContain('Delete "$DESKTOP\\工资数据.lnk"')
    expect(script).toContain('Delete "$DESKTOP\\老九工资报账系统 (*).lnk"')
    expect(script).not.toContain('CreateShortcut "$DESKTOP\\工资数据.lnk"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\工资导入"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\发票管理"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\imported"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\failed"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzdata"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\业务导入"')
  })

  it('creates copy2 under D:\\laojiu\\gzbz2 with its own import root', () => {
    const script = readInstaller('installer.copy2.nsh')

    expect(script).toContain('InstallLocation "D:\\laojiu\\gzbz2"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz2\\gzbzdata"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz2\\数据导入2"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz2\\数据导入2\\已导入"')
    expect(script).toContain('CreateDirectory "D:\\laojiu\\gzbz2\\数据导入2\\导入失败"')
    expect(script).toContain('CreateShortcut "$DESKTOP\\数据导入2.lnk" "D:\\laojiu\\gzbz2\\数据导入2"')
    expect(script).toContain('Delete "$DESKTOP\\数据导入2 (*).lnk"')
    expect(script).toContain('Delete "$DESKTOP\\工资数据2.lnk"')
    expect(script).toContain('Delete "$DESKTOP\\老九工资报账系统2 (*).lnk"')
    expect(script).not.toContain('CreateShortcut "$DESKTOP\\工资数据2.lnk"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\gzbzdata\\实例2"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\实例2"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\实例2\\工资导入2"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzbz\\数据导入\\实例2\\发票管理2"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\gzdata2"')
    expect(script).not.toContain('CreateDirectory "D:\\laojiu\\业务导入\\实例2"')
  })

  it('preserves data and import directories during uninstall or upgrade cleanup', () => {
    const mainScript = readInstaller('installer.nsh')
    const copy2Script = readInstaller('installer.copy2.nsh')

    expect(mainScript).toContain('StrCmp $R1 "gzbzdata" remove_next')
    expect(mainScript).toContain('StrCmp $R1 "数据导入" remove_next')
    expect(copy2Script).toContain('StrCmp $R1 "gzbzdata" remove_next')
    expect(copy2Script).toContain('StrCmp $R1 "数据导入2" remove_next')
    expect(mainScript).toContain('StrCmp $R1 "gzbz" remove_next')
    expect(copy2Script).toContain('StrCmp $R1 "gzbz" remove_next')
  })

  it('uses the original reimbursement icon for exe, installer, and runtime resources', () => {
    const packageJson = JSON.parse(readProjectFile('package.json'))
    const copy2Config = readProjectFile('installer/electron-builder.copy2.yml')
    const runnerConfig = readProjectFile('installer/electron-builder.runner.yml')
    const runnerCopy2Config = readProjectFile('installer/electron-builder.runner.copy2.yml')

    expect(sha256File('installer/assets/app-icon.ico')).toBe(
      'EA1C117D3C09363A7DCD1D4733952B3708CCE83D53E7890050D084228FF5910D'
    )
    expect(packageJson.build.win.icon).toBe('installer/assets/app-icon.ico')
    expect(packageJson.build.nsis.installerIcon).toBe('installer/assets/app-icon.ico')
    expect(packageJson.build.nsis.uninstallerIcon).toBe('installer/assets/app-icon.ico')
    expect(packageJson.build.extraResources).toContainEqual({
      from: 'installer/assets/app-icon.ico',
      to: 'app-icon.ico',
    })
    for (const config of [copy2Config, runnerConfig, runnerCopy2Config]) {
      expect(config).toContain('icon: installer/assets/app-icon.ico')
      expect(config).toContain('installerIcon: installer/assets/app-icon.ico')
      expect(config).toContain('uninstallerIcon: installer/assets/app-icon.ico')
      expect(config).toContain('from: installer/assets/app-icon.ico')
      expect(config).toContain('to: app-icon.ico')
    }
  })
})
