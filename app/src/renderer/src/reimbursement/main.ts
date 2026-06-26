console.time('[boot] main.ts start')
import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import './styles/index.scss'
import { installTauriApiBridge } from './utils/tauriApiBridge'
console.timeEnd('[boot] main.ts start')
console.time('[boot] mount')

installTauriApiBridge()

const app = createApp(App)

// 项目里只有 InvoiceList.vue 一处显式 import 了 Document/Loading 图标，
// 没有人用全局 <Document /> / <Loading /> 模板形式，因此不需要把 308 个
// 图标全部注册成全局组件 —— 旧实现每次 dev 启动都白白做这一步。
// 如果将来要用更多图标，按需在用到的 .vue 文件里 import 即可。

app.use(createPinia())
app.use(router)
app.use(ElementPlus)

app.mount('#app')
console.timeEnd('[boot] mount')
