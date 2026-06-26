<template>
  <router-view v-if="isLoginRoute" />
  <div v-else class="md-shell">
    <header class="md-topbar">
      <div class="md-brand" @click="navigateTo('/reimbursement/invoice')">
        <span class="md-brand-mark">账</span>
        <span class="md-brand-text">
          <strong>账务辅助</strong>
          <small>独立桌面版</small>
        </span>
      </div>

      <nav class="md-modules" aria-label="主模块">
        <button
          v-for="tab in moduleTabs"
          :key="tab.key"
          type="button"
          class="md-module-tab"
          :class="{ active: activeModuleKey === tab.key }"
          @click="navigateTo(tab.path)"
        >
          {{ tab.label }}
        </button>
      </nav>

      <div class="md-topbar-actions">
        <span class="md-user-pill">
          <el-icon><User /></el-icon>
          admin
        </span>
        <el-tooltip content="退出登录" placement="bottom">
          <button type="button" class="md-icon-btn" @click="handleLogout">
            <el-icon><SwitchButton /></el-icon>
          </button>
        </el-tooltip>
      </div>
    </header>

    <div class="md-main">
      <aside v-if="activeSidebarItems.length" class="md-sidebar">
        <div class="md-sidebar-title">{{ activeModuleLabel }}</div>
        <div class="md-sidebar-list">
          <button
            v-for="item in activeSidebarItems"
            :key="item.path"
            type="button"
            class="md-sidebar-item"
            :class="{ active: isActivePath(item.path) }"
            @click="navigateTo(item.path)"
          >
            <el-icon><component :is="item.icon" /></el-icon>
            <span>{{ item.label }}</span>
          </button>
        </div>
      </aside>

      <main class="md-content">
        <IntegratedPortalPage
          v-if="hasVisitedIntegrationPage"
          v-show="isIntegrationRoute"
        />
        <router-view v-if="!isIntegrationRoute" />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CreditCard,
  Document,
  FolderOpened,
  Setting,
  SwitchButton,
  Tickets,
  User,
} from '@element-plus/icons-vue'
import { isLocalAuthenticated, logoutLocalAdmin } from '@/utils/localAuth'
import { useLicenseStore } from '@/stores/license'
import IntegratedPortalPage from '@/modules/integration/views/IntegratedPortalPage.vue'

const route = useRoute()
const router = useRouter()
const licenseStore = useLicenseStore()

const moduleTabs = [
  {
    key: 'reimbursement',
    label: '报账业务',
    path: '/reimbursement/invoice',
    paths: ['/reimbursement/invoice', '/reimbursement/archived'],
  },
  {
    key: 'integration',
    label: '一体化系统',
    path: '/reimbursement/integration',
    paths: ['/reimbursement/integration'],
  },
  {
    key: 'integrationData',
    label: '一体化数据',
    path: '/reimbursement/integration-data/entry',
    paths: ['/reimbursement/integration-data/entry', '/reimbursement/integration-data/notice'],
  },
  {
    key: 'foundation',
    label: '基础资料',
    path: '/reimbursement/bank',
    paths: ['/reimbursement/bank', '/reimbursement/subject'],
  },
  {
    key: 'settings',
    label: '系统设置',
    path: '/reimbursement/settings',
    paths: ['/reimbursement/settings'],
  },
] as const

const sidebarItemsByModule = {
  reimbursement: [
    { label: '发票登记', path: '/reimbursement/invoice', icon: Document },
    { label: '已报销档案', path: '/reimbursement/archived', icon: FolderOpened },
  ],
  foundation: [
    { label: '银行账号', path: '/reimbursement/bank', icon: CreditCard },
    { label: '记账科目', path: '/reimbursement/subject', icon: Tickets },
  ],
  integration: [],
  integrationData: [
    { label: '直接支付录入', path: '/reimbursement/integration-data/entry', icon: Tickets },
    { label: '入账通知书待登记', path: '/reimbursement/integration-data/notice', icon: Tickets },
  ],
  settings: [
    { label: '系统设置', path: '/reimbursement/settings', icon: Setting },
  ],
}

const isLoginRoute = computed(() => route.path === '/login')
const isIntegrationRoute = computed(() => isActivePath('/reimbursement/integration'))
const activeModuleKey = computed(() => {
  return moduleTabs.find((tab) => tab.paths.some((path) => isActivePath(path)))?.key ?? 'reimbursement'
})
const activeModuleLabel = computed(() => {
  return moduleTabs.find((tab) => tab.key === activeModuleKey.value)?.label ?? '报账业务'
})
const activeSidebarItems = computed(() => sidebarItemsByModule[activeModuleKey.value])
let savedUnitTrialAttempted = false
const hasVisitedIntegrationPage = ref(false)

watch(() => route.path, (path) => {
  if (path !== '/login' && isLocalAuthenticated()) void claimTrialFromSavedUnitInfo()
})

watch(isIntegrationRoute, (active) => {
  if (active) hasVisitedIntegrationPage.value = true
}, { immediate: true })

function isActivePath(path: string) {
  return route.path === path || route.path.startsWith(`${path}/`)
}

function navigateTo(path: string) {
  if (route.path !== path) void router.push(path)
}

function handleLogout() {
  logoutLocalAdmin()
  router.replace('/login')
}

async function claimTrialFromSavedUnitInfo() {
  if (savedUnitTrialAttempted || licenseStore.valid) return
  savedUnitTrialAttempted = true

  try {
    await licenseStore.loadCachedStatus()
    if (licenseStore.valid) return

    const res = await window.api.settings.getBatch(['unit_name', 'unit_code'])
    const unitName = String(res.data?.unit_name || '').trim()
    if (res.success && unitName) {
      await licenseStore.claimTrial(unitName, String(res.data?.unit_code || '').trim())
    }
  } catch {
    // 自动试用失败不阻塞进入系统，授权管理页会显示当前状态。
  }
}

onMounted(() => {
  if (!isLoginRoute.value && isLocalAuthenticated()) void claimTrialFromSavedUnitInfo()
})
</script>

<style lang="scss">
.md-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-width: 1100px;
  overflow: hidden;
  background: var(--bg);
}

.md-topbar {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-shrink: 0;
  height: 52px;
  padding: 0 20px;
  color: #fff;
  background: var(--primary);
  box-shadow: 0 1px 0 rgba(15, 23, 42, 0.12);
}

.md-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  min-width: 180px;
  height: 100%;
  cursor: pointer;
  user-select: none;
}

.md-brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 5px;
  color: #fff;
  background: rgba(255, 255, 255, 0.18);
  font-size: 16px;
  font-weight: 700;
}

.md-brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.1;

  strong {
    font-size: 15px;
    font-weight: 700;
  }

  small {
    margin-top: 3px;
    color: rgba(255, 255, 255, 0.72);
    font-size: 11px;
  }
}

.md-modules {
  display: flex;
  align-items: stretch;
  flex: 1;
  align-self: stretch;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.md-module-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  min-width: 96px;
  height: 52px;
  padding: 0 18px;
  border: 0;
  border-bottom: 2px solid transparent;
  color: rgba(255, 255, 255, 0.82);
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.16s ease,
    color 0.16s ease,
    border-color 0.16s ease;

  &:hover {
    color: #fff;
    background: rgba(255, 255, 255, 0.08);
  }

  &.active {
    color: #fff;
    border-bottom-color: #fff;
    background: rgba(255, 255, 255, 0.14);
  }
}

.md-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.md-user-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 5px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.1);
  font-size: 12px;
  white-space: nowrap;
}

.md-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 5px;
  color: #fff;
  background: rgba(255, 255, 255, 0.12);
  cursor: pointer;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease;

  &:hover {
    border-color: rgba(255, 255, 255, 0.38);
    background: rgba(255, 255, 255, 0.2);
  }
}

.md-main {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: var(--bg);
}

.md-sidebar {
  flex: 0 0 200px;
  width: 200px;
  padding: 14px 12px;
  border-right: 1px solid var(--border);
  background: var(--surface);
  overflow-y: auto;
}

.md-sidebar-title {
  padding: 0 8px 9px;
  color: var(--text-3);
  font-size: 12px;
  font-weight: 600;
}

.md-sidebar-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.md-sidebar-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-left: 3px solid transparent;
  border-radius: 5px;
  color: var(--text-2);
  background: transparent;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    color 0.16s ease;

  .el-icon {
    color: var(--text-3);
    font-size: 16px;
  }

  &:hover {
    color: var(--primary);
    background: var(--surface-2);
  }

  &.active {
    color: var(--primary);
    border-left-color: var(--primary);
    background: var(--primary-soft);
    font-weight: 600;

    .el-icon {
      color: var(--primary);
    }
  }
}

.md-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  padding: 18px;
  overflow: auto;
  background: var(--surface);
}
</style>
