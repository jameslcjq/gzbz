import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import ts from 'typescript'

// 仅在测试内暴露保留的私有旧实现；不改函数体，不为生产增加绕过停用入口的导出。
export async function loadRetainedService(file: string, privateName: string) {
  const filename = resolve('src/main/services', file)
  const source = readFileSync(filename, 'utf8') + `\nexport { ${privateName} };\n`
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText
  const dependencies = new Map<string, unknown>()
  for (const match of compiled.matchAll(/require\("([^"]+)"\)/g)) {
    const id = match[1]
    if (!dependencies.has(id)) dependencies.set(id, await import(resolve(dirname(filename), id) + '.ts'))
  }
  const module = { exports: {} as Record<string, (...args: any[]) => Promise<any>> }
  new Function('require', 'module', 'exports', compiled)((id: string) => {
    if (!dependencies.has(id)) throw new Error(`Unresolved test dependency: ${id}`)
    return dependencies.get(id)
  }, module, module.exports)
  return module.exports[privateName]
}
