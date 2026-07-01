import { createRouter, createWebHashHistory } from 'vue-router'
import { defineComponent } from 'vue'
import { isLocalAuthenticated } from '@/utils/localAuth'

const IntegrationRoutePlaceholder = defineComponent({
  name: 'IntegrationRoutePlaceholder',
  render: () => null,
})

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/reimbursement/invoice' },
    { path: '/login', component: () => import('@/views/Login.vue'), meta: { public: true } },
    { path: '/payment/:pathMatch(.*)*', redirect: '/reimbursement/invoice' },
    {
      path: '/reimbursement',
      redirect: '/reimbursement/invoice',
      children: [
        { path: 'invoice', component: () => import('@/modules/reimbursement/views/InvoiceList.vue') },
        { path: 'risk', redirect: '/reimbursement/invoice' },
        { path: 'archived', component: () => import('@/modules/reimbursement/views/ArchivedInvoiceList.vue') },
        { path: 'travel', component: () => import('@/modules/reimbursement/views/TravelReimbursementList.vue') },
        { path: 'integration', component: IntegrationRoutePlaceholder },
        {
          path: 'integration-data/entry',
          component: () => import('@/modules/integration/views/IntegratedDirectPaymentDataPage.vue'),
          props: { kind: 'entry' },
        },
        {
          path: 'integration-data/notice',
          component: () => import('@/modules/integration/views/IntegratedDirectPaymentDataPage.vue'),
          props: { kind: 'notice' },
        },
        { path: 'balance', redirect: '/reimbursement/invoice' },
        { path: 'bank', component: () => import('@/modules/reimbursement/views/BankAccountList.vue') },
        { path: 'subject', component: () => import('@/modules/reimbursement/views/AccountSubjectList.vue') },

        { path: 'report', redirect: '/reimbursement/invoice' },
        { path: 'settings', component: () => import('@/modules/system/views/Settings.vue') }
      ]
    }
  ]
})

router.beforeEach(async (to) => {
  if (to.meta.public) {
    if (to.path === '/login' && isLocalAuthenticated()) {
      return '/reimbursement/invoice'
    }
    return true
  }

  if (!isLocalAuthenticated()) {
    return {
      path: '/login',
      query: { redirect: to.fullPath },
    }
  }

  return true
})

export default router;
