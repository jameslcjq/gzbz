// Render the current server's presentation functions with synthetic records only.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
module.exports = function render(sourceDirectory) {
  const source = fs.readFileSync(path.join(sourceDirectory, 'portal.js'), 'utf8')
  const start = source.indexOf('function html('), end = source.indexOf('const app = express();')
  if (start < 0 || end < start) throw Error('Portal renderer boundaries changed')
  const context = vm.createContext({ config: { basePath: '/admin-portal', username: '虚构管理员' }, URLSearchParams })
  vm.runInContext(source.slice(start, end), context)
  const invoice = { id: 'fixture-invoice', tenant_id: 'fixture-school', tenant_name: '虚构验收学校', tenant_code: '999991', invoice_no: '99999100000000000001', total_amount: 123.45, status: 'pending', seller_name: '虚构供应商', buyer_name: '虚构验收学校', created_by_name: '虚构登记员', created_at: '2026-11-13T10:00:00Z', attachments: [] }
  const query = { page: 1, tenant_id: '', status: '', keyword: '', from: '', to: '', date_field: 'created' }
  const collect = require(path.join(sourceDirectory, 'collect-render.js'))
  const school = { id: 1, unit_name: '虚构验收学校', stage: '小学', collect_enabled: 1 }
  return {
    '/fixture/portal': context.dashboardPage(),
    '/fixture/invoices': context.invoiceListPage(query, [{ id: invoice.tenant_id, name: invoice.tenant_name }], { total: 1, total_amount: 123.45, items: [invoice] }),
    '/fixture/invoice-detail': context.invoiceDetailPage(invoice, ''),
    '/fixture/collect-dashboard': collect.adminDashboard({ year: 2025, groups: [], independents: [{ school, submission: null }], stats: { total: 1, filled: 0 } }),
    '/fixture/collect-form': collect.schoolFormPage({ year: 2025, school, values: {}, errors: {} }),
  }
}
