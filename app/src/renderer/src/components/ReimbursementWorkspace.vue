<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  CreditCard,
  Document,
  FolderOpened,
  Tickets,
  Van
} from '@element-plus/icons-vue'
import InvoiceList from '../reimbursement/modules/reimbursement/views/InvoiceList.vue'
import ArchivedInvoiceList from '../reimbursement/modules/reimbursement/views/ArchivedInvoiceList.vue'
import TravelReimbursementList from '../reimbursement/modules/reimbursement/views/TravelReimbursementList.vue'
import IntegratedDirectPaymentDataPage from '../reimbursement/modules/integration/views/IntegratedDirectPaymentDataPage.vue'
import BankAccountList from '../reimbursement/modules/reimbursement/views/BankAccountList.vue'
import AccountSubjectList from '../reimbursement/modules/reimbursement/views/AccountSubjectList.vue'

type ReimbursementViewKey =
  | 'invoice'
  | 'archived'
  | 'travel'
  | 'directPayEntry'
  | 'directPayNotice'
  | 'bank'
  | 'subject'

type ReimbursementNavItem = {
  key: ReimbursementViewKey
  label: string
  path: string
  icon: unknown
}

const route = useRoute()
const router = useRouter()

const navItems: ReimbursementNavItem[] = [
  { key: 'invoice', label: '发票登记', path: '/reimbursement/invoice', icon: Document },
  { key: 'archived', label: '已报销档案', path: '/reimbursement/archived', icon: FolderOpened },
  { key: 'travel', label: '差旅报账', path: '/reimbursement/travel', icon: Van },
  { key: 'directPayEntry', label: '直接支付录入', path: '/reimbursement/integration-data/entry', icon: Tickets },
  { key: 'directPayNotice', label: '入账通知书', path: '/reimbursement/integration-data/notice', icon: Tickets },
  { key: 'bank', label: '银行账号', path: '/reimbursement/bank', icon: CreditCard },
  { key: 'subject', label: '记账科目', path: '/reimbursement/subject', icon: Tickets }
]

const activeKey = ref<ReimbursementViewKey>('invoice')
const visited = reactive<Record<ReimbursementViewKey, boolean>>({
  invoice: true,
  archived: false,
  travel: false,
  directPayEntry: false,
  directPayNotice: false,
  bank: false,
  subject: false
})

watch(
  () => route.path,
  (path) => {
    const matched = navItems.find((item) => path === item.path || path.startsWith(`${item.path}/`))
    if (!matched) return
    activeKey.value = matched.key
    visited[matched.key] = true
  },
  { immediate: true }
)

function navigate(item: ReimbursementNavItem): void {
  activeKey.value = item.key
  visited[item.key] = true
  if (route.path !== item.path) void router.push(item.path)
}
</script>

<template>
  <div class="reimbursement-workspace">
    <aside class="md-sidebar reimbursement-sidebar">
      <div class="md-sidebar-list">
        <button
          v-for="item in navItems"
          :key="item.key"
          type="button"
          class="md-sidebar-item reimbursement-sidebar-item"
          :class="{ active: activeKey === item.key }"
          @click="navigate(item)"
        >
          <el-icon><component :is="item.icon" /></el-icon>
          <span>{{ item.label }}</span>
        </button>
      </div>
    </aside>

    <main class="md-content reimbursement-content">
      <InvoiceList v-if="visited.invoice" v-show="activeKey === 'invoice'" />
      <ArchivedInvoiceList v-if="visited.archived" v-show="activeKey === 'archived'" :active="activeKey === 'archived'" />
      <TravelReimbursementList v-if="visited.travel" v-show="activeKey === 'travel'" />
      <IntegratedDirectPaymentDataPage
        v-if="visited.directPayEntry"
        v-show="activeKey === 'directPayEntry'"
        kind="entry"
      />
      <IntegratedDirectPaymentDataPage
        v-if="visited.directPayNotice"
        v-show="activeKey === 'directPayNotice'"
        kind="notice"
      />
      <BankAccountList v-if="visited.bank" v-show="activeKey === 'bank'" />
      <AccountSubjectList v-if="visited.subject" v-show="activeKey === 'subject'" />
    </main>
  </div>
</template>

<style scoped>
.reimbursement-workspace {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: var(--bg);
}

.reimbursement-sidebar {
  flex: 0 0 200px;
  width: 200px;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  border-right: 1px solid var(--border);
  background: var(--surface);
}

.reimbursement-sidebar .md-sidebar-list {
  flex: 1;
  padding: 8px 0;
}

.reimbursement-sidebar-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 38px;
  padding: 9px 14px;
  border: 0;
  border-left: 3px solid transparent;
  appearance: none;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  user-select: none;
  text-align: left;
  font: inherit;
  font-size: 13px;
  transition: background 0.1s;
}

.reimbursement-sidebar-item:hover {
  background: var(--surface-2);
  color: var(--text);
}

.reimbursement-sidebar-item.active {
  background: var(--primary-soft);
  color: var(--primary-text);
  font-weight: 500;
  border-left-color: var(--primary);
}

.reimbursement-sidebar-item .el-icon {
  flex: 0 0 auto;
  font-size: 15px;
}

.reimbursement-sidebar-item span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reimbursement-content {
  min-height: 0;
  overflow: auto;
  padding: 12px;
  background: var(--surface);
}

.reimbursement-content :deep(.invoice-page),
.reimbursement-content :deep(.archived-page),
.reimbursement-content :deep(.integrated-data-page),
.reimbursement-content :deep(.dict-page) {
  min-height: 100%;
  background: var(--surface);
}
</style>
