import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import electron from 'vite-plugin-electron'
import renderer from 'vite-plugin-electron-renderer'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import ElementPlusStyle from 'unplugin-element-plus/vite'
import { builtinModules } from 'node:module'
import { resolve } from 'node:path'

// 构建期应用变体：APP_FLAVOR=runner 产出内网执行端版，否则完整版。
// 注入为全局常量 __APP_FLAVOR__，供 src/shared/appFlavor.ts 读取。
const appFlavor = process.env.APP_FLAVOR === 'runner' ? 'runner' : 'full'
// 一体化门户主机：构建期可用 PAYROLL_PORTAL_HOST 覆盖（见 src/shared/portalHost.ts）。
const portalHost = process.env.PAYROLL_PORTAL_HOST || '172.24.147.202'
const envFlag = (name: string, fallback = true) => {
  const value = process.env[name]
  if (value === undefined || value === '') return fallback
  return !/^(0|false|no|off)$/i.test(value)
}
const flavorDefine = {
  __APP_FLAVOR__: JSON.stringify(appFlavor),
  __PORTAL_HOST__: JSON.stringify(portalHost),
  __PAYROLL_MODULE_ENABLED__: JSON.stringify(envFlag('PAYROLL_MODULE_ENABLED')),
  __REIMBURSEMENT_MODULE_ENABLED__: JSON.stringify(envFlag('REIMBURSEMENT_MODULE_ENABLED')),
  __PAYROLL_AUTOMATION_ENABLED__: JSON.stringify(envFlag('PAYROLL_AUTOMATION_ENABLED')),
  __REIMBURSEMENT_AUTOMATION_ENABLED__: JSON.stringify(envFlag('REIMBURSEMENT_AUTOMATION_ENABLED')),
}

export default defineConfig({
  define: flavorDefine,
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src/renderer/src/reimbursement'),
      '@renderer': resolve(__dirname, 'src/renderer/src'),
      '@shared': resolve(__dirname, 'src/shared'),
      '~': resolve(__dirname, 'src/shared')
    }
  },
  plugins: [
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag === 'webview'
        }
      }
    }),
    // 模板里用到的 <el-*> 组件按需自动注册并按需引入各自样式（替代全量 element-plus + 全量 CSS）。
    Components({
      dts: false,
      resolvers: [ElementPlusResolver({ importStyle: 'css' })]
    }),
    // 脚本里显式 import { ElMessage, ElMessageBox, ElLoadingDirective } from 'element-plus' 的样式自动注入。
    ElementPlusStyle({ useSource: false }),
    electron([
      {
        entry: 'src/main/main.ts',
        onstart(options) {
          // ELECTRON_REMOTE_DEBUG_PORT=9223 npm run dev → 开放 CDP 端口，
          // 供自动化驱动（截图、UI 巡检）附加到开发版应用。默认不开。
          const debugPort = process.env.ELECTRON_REMOTE_DEBUG_PORT
          options.startup(debugPort ? ['.', `--remote-debugging-port=${debugPort}`] : undefined)
        },
        vite: {
          define: flavorDefine,
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: [
                'better-sqlite3',
                'pdf-parse',
                'pdf-parse/lib/pdf-parse.js',
                'jimp',
                'exceljs',
                'chokidar',
                'adm-zip',
                'fast-xml-parser',
                'jsqr',
                '@zxing/library',
                'imapflow',
                'mailparser',
                ...builtinModules,
                ...builtinModules.map((name) => `node:${name}`)
              ]
            }
          }
        }
      },
      {
        entry: 'src/main/reimbursement/workers/invoiceProcessorWorker.ts',
        vite: {
          define: flavorDefine,
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: [
                'better-sqlite3',
                'pdf-parse',
                'pdf-parse/lib/pdf-parse.js',
                'jimp',
                'exceljs',
                'chokidar',
                'adm-zip',
                'fast-xml-parser',
                'jsqr',
                '@zxing/library',
                ...builtinModules,
                ...builtinModules.map((name) => `node:${name}`)
              ],
              output: {
                entryFileNames: 'invoiceProcessorWorker.js'
              }
            }
          }
        }
      },
      {
        entry: 'src/preload/preload.ts',
        onstart(options) {
          options.reload()
        },
        vite: {
          define: flavorDefine,
          build: {
            outDir: 'dist-electron'
          }
        }
      }
    ]),
    renderer()
  ]
})
