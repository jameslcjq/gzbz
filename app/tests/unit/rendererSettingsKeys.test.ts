import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RENDERER_SETTING_KEYS } from '../../src/main/reimbursement/security/settingsAccess'

/**
 * 渲染层读写普通设置走 `window.api.settings`，主进程按允许清单放行。
 * 清单是安全边界（凭据和服务端配置不能从这个口出去），但它同时也是个容易漏的地方：
 *
 * 差旅打印那次加了「套打版面」的键、漏了「用哪台打印机」的键，结果是保存时报
 * 「该设置不允许通过通用接口访问」，而读取那一侧写的是 `if (res.success)`，
 * 失败被静默吞掉 —— 于是打印机选择从来就没存住过，每次都退回默认打印机。
 *
 * 这条测试把渲染层实际用到的键扫出来，和清单对一遍。新增键时忘了登记就会红，
 * 而不是等用户在打印时撞上。
 */

const RENDERER_DIR = resolve(process.cwd(), 'src/renderer')

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full))
    } else if (['.ts', '.vue'].includes(extname(entry))) {
      out.push(full)
    }
  }
  return out
}

/**
 * 只认真正流进 `window.api.settings` 的键，别把同样叫 `*_KEY` 的
 * localStorage 键（例如 internalToolsMode 的 STORAGE_KEY）也算进来。
 *
 * 做法：先把渲染层所有 `const NAME = '字面量'` 收成一张表；然后只在**确实调用了
 * settings.get/set 的文件**里，取直接写的字面量参数，以及该文件引用到的 `*_KEY`
 * 标识符（键常量通常定义在别处再 import 进来，所以名字表是全局的）。
 */
function collectSettingKeys(): Array<{ key: string; where: string }> {
  const files = sourceFiles(RENDERER_DIR)
  const literalByName = new Map<string, string>()
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*'([^']+)'/g)) {
      literalByName.set(match[1], match[2])
    }
  }

  const found: Array<{ key: string; where: string }> = []
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    if (!/settings\.(?:get|set)\(/.test(text)) continue
    const where = relative(process.cwd(), file).replace(/\\/g, '/')
    for (const match of text.matchAll(/settings\.(?:get|set)\(\s*'([^']+)'/g)) {
      found.push({ key: match[1], where })
    }
    for (const match of text.matchAll(/\b(\w*_KEY)\b/g)) {
      const literal = literalByName.get(match[1])
      if (literal) found.push({ key: literal, where })
    }
  }
  return found
}

describe('渲染层设置键与主进程允许清单', () => {
  it('扫得到键，别因为正则失配而空跑通过', () => {
    const keys = collectSettingKeys()
    expect(keys.length).toBeGreaterThan(5)
    expect(keys.map((one) => one.key)).toContain('reimbursement.print.travel.printer')
  })

  it('渲染层用到的每个设置键都已登记，否则保存/读取会被拒', () => {
    const missing = collectSettingKeys().filter((one) => !RENDERER_SETTING_KEYS.has(one.key))
    expect(
      missing,
      `这些键渲染层在用、但没登记进 settingsAccess 的允许清单：\n` +
        missing.map((one) => `  ${one.key}  (${one.where})`).join('\n')
    ).toEqual([])
  })
})
