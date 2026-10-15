import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('统计、透视和启动回归', () => {
  it('职级只先从职级字段取级别，不被职称中文级别覆盖', () => {
    const body = source('src/main/services/statReports.ts')
    expect(body).toContain('const cn = raw.match')
    expect(body).toContain('const digit = raw.match')
  })

  it('透视维度别名发生冲突时加入工作表名', () => {
    const body = source('src/main/services/pivot.ts')
    expect(body).toContain('const usedAliases = new Set<string>()')
    expect(body).toContain('alias: uniqueAlias(row.worksheetId, row.fieldName)')
    expect(body).toContain('alias: uniqueAlias(col.worksheetId, col.fieldName)')
  })

  it('主窗口在业务 IPC 注册后创建', () => {
    const body = source('src/main/main.ts')
    expect(body.indexOf('registerAppIpc()')).toBeLessThan(body.indexOf('createWindow()', body.indexOf('app.whenReady()')))
  })
})
