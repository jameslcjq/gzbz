const crypto = require('node:crypto');
const express = require('express');

function loadEnvFile(file) {
  if (!file) return;
  try {
    const fs = require('node:fs');
    const text = fs.readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      if (!process.env[key]) process.env[key] = trimmed.slice(idx + 1).trim();
    }
  } catch {
    // Optional env file.
  }
}

loadEnvFile(process.env.PORTAL_ENV_FILE || '.env');

const config = {
  host: process.env.PORTAL_HOST || '127.0.0.1',
  port: Number(process.env.PORTAL_PORT || 3990),
  basePath: (process.env.PORTAL_BASE_PATH || '/admin-portal').replace(/\/+$/, ''),
  sessionCookie: process.env.PORTAL_SESSION_COOKIE || 'jyj_super_admin_session',
  sessionSecret: process.env.PORTAL_SESSION_SECRET || '',
  sessionTtlSeconds: Number(process.env.PORTAL_SESSION_TTL_SECONDS || 12 * 60 * 60),
  username: process.env.SUPER_ADMIN_USERNAME || 'admin',
  bureauJwtSecret: process.env.BUREAU_JWT_SECRET || '',
  bureauUserId: Number(process.env.BUREAU_USER_ID || 1),
  bureauUsername: process.env.BUREAU_USERNAME || 'admin',
  bureauDisplayName: process.env.BUREAU_DISPLAY_NAME || '教育局管理员',
  licenseServiceUsername: process.env.LICENSE_SERVICE_USERNAME || 'admin',
  licenseServicePassword: process.env.LICENSE_SERVICE_PASSWORD || '',
  collectAdminToken: process.env.COLLECT_ADMIN_TOKEN || '',
  licenseLoginUrl: process.env.LICENSE_LOGIN_URL || 'http://127.0.0.1:3800/api/license/admin/login',
  travelLoginUrl: process.env.TRAVEL_LOGIN_URL || 'http://127.0.0.1:8788/api/auth/login',
  fpglApiBase: (process.env.FPGL_ADMIN_API_BASE || 'http://127.0.0.1:8787').replace(/\/+$/, ''),
  fpglAdminToken: process.env.FPGL_ADMIN_TOKEN || '',
};

function required(name, value) {
  if (!value) throw new Error(`${name} is required`);
}

required('PORTAL_SESSION_SECRET', config.sessionSecret);
required('BUREAU_JWT_SECRET', config.bureauJwtSecret);
required('COLLECT_ADMIN_TOKEN', config.collectAdminToken);

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function signPortalSession(username) {
  const payload = base64url(JSON.stringify({
    username,
    exp: Date.now() + config.sessionTtlSeconds * 1000,
    nonce: crypto.randomBytes(12).toString('hex'),
  }));
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function readPortalSession(req) {
  const token = parseCookies(req)[config.sessionCookie];
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof decoded.username !== 'string' || !decoded.username || decoded.exp <= Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

function cookie(name, value, options = {}) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path || '/'}`,
    `Max-Age=${options.maxAge ?? config.sessionTtlSeconds}`,
    'HttpOnly',
    `SameSite=${options.sameSite || 'Lax'}`,
    'Secure',
  ];
  return parts.join('; ');
}

function clearCookie(name, path) {
  return `${name}=; Path=${path}; Max-Age=0; HttpOnly; SameSite=Lax; Secure`;
}

function rewriteCookiePath(setCookie, nextPath) {
  if (!setCookie) return '';
  let value = String(setCookie).replace(/;\s*Path=[^;]*/i, `; Path=${nextPath}`);
  if (!/;\s*Path=/i.test(value)) value += `; Path=${nextPath}`;
  if (!/;\s*Secure/i.test(value)) value += '; Secure';
  return value;
}

function jwtSign(payload, secret, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

async function nativeLogin(url, username, password, cookiePath) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`授权服务登录失败（${response.status}）`);
  }
  const rawCookie = response.headers.get('set-cookie');
  if (!rawCookie) throw new Error('授权服务未返回登录会话');
  return rewriteCookiePath(rawCookie, cookiePath);
}

function html(title, body) {
  return `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
body{margin:0;background:#f5f7fb;color:#172033;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:960px;margin:0 auto;padding:24px}.card{background:#fff;border:1px solid #e6eaf2;border-radius:10px;padding:22px;margin:16px 0}
h1{font-size:24px;margin:0 0 8px}h2{font-size:17px;margin:0 0 8px}.muted{color:#687386}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}
a.btn,button{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 14px;border:0;border-radius:8px;background:#2468f2;color:#fff;text-decoration:none;font-weight:600;cursor:pointer}
a.btn.secondary{background:#eef2f8;color:#172033}input{width:100%;height:40px;border:1px solid #d8deea;border-radius:8px;padding:0 10px;font:inherit}label{display:block;margin:12px 0}.error{color:#b42318}
.top{display:flex;justify-content:space-between;gap:12px;align-items:center}.tile{border:1px solid #e6eaf2;border-radius:10px;padding:16px;background:#fff}.tile p{min-height:44px}
.wrap.wide{max-width:1440px}
.filters{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}.filters label{margin:0;min-width:150px;flex:1 1 150px}.filters .actions{display:flex;gap:8px}
select{width:100%;height:40px;border:1px solid #d8deea;border-radius:8px;padding:0 8px;font:inherit;background:#fff}
.tablewrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{border-bottom:1px solid #eef1f6;padding:8px 10px;text-align:left;vertical-align:top;white-space:nowrap}
th{background:#f7f9fc;font-weight:600;position:sticky;top:0}td.wrapcell{white-space:normal;min-width:180px}
td.num{text-align:right;font-variant-numeric:tabular-nums}
.tag{display:inline-block;padding:1px 8px;border-radius:999px;background:#eef2f8;color:#3a4658;font-size:12px}
.tag.pending{background:#fff4e5;color:#a45b00}.tag.imported{background:#e7f6ec;color:#12683a}.tag.pulled{background:#e8f0ff;color:#1d4ed8}
.tag.duplicate{background:#f3eaff;color:#6b21a8}.tag.rejected,.tag.error{background:#fdecea;color:#b42318}
.stats{display:flex;flex-wrap:wrap;gap:18px;align-items:baseline}.stats b{font-size:20px}
.pager{display:flex;gap:10px;align-items:center;margin-top:14px}
</style></head><body>${body}</body></html>`;
}

function loginPage(error = '') {
  return html('教育局统一管理入口', `<main class="wrap">
    <section class="card" style="max-width:420px;margin:56px auto">
      <h1>教育局统一管理入口</h1>
      <p class="muted">使用自己的系统管理或学校岗位账号，登录后按权限显示业务入口。</p>
      ${error ? `<p class="error">${error}</p>` : ''}
      <form method="post" action="${config.basePath}/login">
        <label>用户名<input name="username" autocomplete="username" required></label>
        <label>密码<input name="password" type="password" autocomplete="current-password" required></label>
        <button type="submit" style="width:100%">登录</button>
      </form>
    </section>
  </main>`);
}

function dashboardPage() {
  const services = [
    ['jyj 主站', '教育局主站、报表与学校状态总览。', `${config.basePath}/sso/bureau`],
    ['授权服务', '管理产品授权、有效期、设备席位和离线授权文件。', `${config.basePath}/license`],
    ['差旅登记打印', '差旅登记、查询与打印。', `${config.basePath}/sso/travel`],
    ['人事工资协作', '按单位填报岗位依据、财务核对和桌面采纳。', `${config.basePath}/sso/travel?target=hr`],
    ['经费年报', '经费年报关键数采集进度与催报。', `${config.basePath}/sso/collect`],
    ['扫码发票', '查询各学校小程序扫码上传的发票记录与附件。', `${config.basePath}/invoices`],
  ];
  return html('教育局统一管理入口', `<main class="wrap">
    <div class="top">
      <div><h1>教育局统一管理入口</h1><div class="muted">已登录：${config.username}</div></div>
      <a class="btn secondary" href="${config.basePath}/logout">退出</a>
    </div>
    <section class="grid">
      ${services.map(([name, desc, href]) => `<div class="tile"><h2>${name}</h2><p class="muted">${desc}</p><a class="btn" href="${href}">进入</a></div>`).join('')}
    </section>
    <section class="card"><h2>说明</h2><p class="muted">从这里登录后会同步写入主站、差旅登记打印、经费年报和授权中心的管理会话。授权中心旧管理台已关闭公网入口。若某个平台会话过期，退出后重新登录一次即可刷新。</p></section>
  </main>`);
}

const STATUS_LABELS = {
  pending: '待下载',
  pulled: '已下发',
  imported: '已入库',
  duplicate: '重复',
  rejected: '已拒绝',
  error: '异常',
};

const PAGE_SIZE = 50;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

function formatMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date).reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function readInvoiceQuery(req) {
  const page = Math.max(1, Math.floor(Number(req.query.page || 1)) || 1);
  return {
    tenant_id: String(req.query.tenant_id || '').trim(),
    status: String(req.query.status || '').trim(),
    keyword: String(req.query.keyword || '').trim(),
    date_field: req.query.date_field === 'issue' ? 'issue' : 'created',
    from: String(req.query.from || '').trim(),
    to: String(req.query.to || '').trim(),
    page,
  };
}

function invoiceQueryString(query, overrides = {}) {
  const merged = { ...query, ...overrides };
  const params = new URLSearchParams();
  for (const key of ['tenant_id', 'status', 'keyword', 'date_field', 'from', 'to']) {
    if (merged[key]) params.set(key, merged[key]);
  }
  if (merged.page && merged.page > 1) params.set('page', String(merged.page));
  const text = params.toString();
  return text ? `?${text}` : '';
}

async function fpglAdminFetch(pathname, searchParams) {
  if (!config.fpglAdminToken) throw new Error('未配置 FPGL_ADMIN_TOKEN');
  const url = new URL(pathname, config.fpglApiBase);
  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
  }
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${config.fpglAdminToken}` },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const error = new Error(`发票服务返回 ${response.status} ${text.slice(0, 160)}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function invoiceNotConfiguredPage(message) {
  return html('扫码发票 · 教育局统一管理入口', `<main class="wrap">
    <div class="top">
      <div><h1>扫码发票</h1><div class="muted">各学校小程序扫码上传的发票记录</div></div>
      <a class="btn secondary" href="${config.basePath}/">返回入口</a>
    </div>
    <section class="card">
      <h2>暂时无法查询</h2>
      <p class="error">${escapeHtml(message)}</p>
      <p class="muted">请在 /etc/jyj-admin-portal.env 配置 <code>FPGL_ADMIN_API_BASE</code> 与 <code>FPGL_ADMIN_TOKEN</code>，
      并在发票同步服务上配置同一个 <code>FPGL_ADMIN_TOKEN</code> 后重启两个服务。</p>
    </section>
  </main>`);
}

function invoiceNotFoundPage(backQuery) {
  return html('发票详情 · 教育局统一管理入口', `<main class="wrap">
    <div class="top">
      <div><h1>发票详情</h1></div>
      <a class="btn secondary" href="${config.basePath}/invoices${backQuery}">返回列表</a>
    </div>
    <section class="card"><p class="muted">这条扫码记录不存在，可能已被删除。</p></section>
  </main>`);
}

function invoiceFilters(query, tenants) {
  const statusOptions = ['', ...Object.keys(STATUS_LABELS)];
  return `<form class="card filters" method="get" action="${config.basePath}/invoices">
    <label>学校（单位）
      <select name="tenant_id">
        <option value="">全部学校</option>
        ${tenants.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === query.tenant_id ? ' selected' : ''}>${escapeHtml(item.name || item.id)}${item.code ? `（${escapeHtml(item.code)}）` : ''} · ${Number(item.capture_count || 0)}</option>`).join('')}
      </select>
    </label>
    <label>状态
      <select name="status">
        ${statusOptions.map((value) => `<option value="${value}"${value === query.status ? ' selected' : ''}>${value ? STATUS_LABELS[value] : '全部状态'}</option>`).join('')}
      </select>
    </label>
    <label>日期口径
      <select name="date_field">
        <option value="created"${query.date_field === 'created' ? ' selected' : ''}>按扫码时间</option>
        <option value="issue"${query.date_field === 'issue' ? ' selected' : ''}>按开票日期</option>
      </select>
    </label>
    <label>起<input type="date" name="from" value="${escapeHtml(query.from)}"></label>
    <label>止<input type="date" name="to" value="${escapeHtml(query.to)}"></label>
    <label style="flex:2 1 240px">关键字（发票号/销方/购方/科目/备注）
      <input name="keyword" value="${escapeHtml(query.keyword)}" placeholder="模糊匹配">
    </label>
    <div class="actions">
      <button type="submit">查询</button>
      <a class="btn secondary" href="${config.basePath}/invoices">重置</a>
    </div>
  </form>`;
}

function invoiceListPage(query, tenants, data) {
  const offset = (query.page - 1) * PAGE_SIZE;
  const total = Number(data.total || 0);
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const statusSummary = (data.status_counts || [])
    .map((row) => `${STATUS_LABELS[row.status] || row.status} ${row.count}`)
    .join(' · ');

  const rows = (data.items || []).map((item) => {
    const attachments = (item.attachments || [])
      .map((att, index) => `<a href="${config.basePath}/invoices/${encodeURIComponent(item.id)}/attachments/${encodeURIComponent(att.id)}" target="_blank" rel="noopener">附${index + 1}</a>`)
      .join(' ');
    return `<tr>
      <td>${escapeHtml(formatDateTime(item.created_at))}</td>
      <td class="wrapcell">${escapeHtml(item.tenant_name || item.tenant_id)}</td>
      <td><span class="tag ${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status] || item.status)}</span></td>
      <td>${escapeHtml(item.invoice_no || '')}</td>
      <td>${escapeHtml(item.issue_date || '')}</td>
      <td class="num">${escapeHtml(formatMoney(item.total_amount))}</td>
      <td class="wrapcell">${escapeHtml(item.seller_name || '')}</td>
      <td class="wrapcell">${escapeHtml(item.buyer_name || '')}</td>
      <td>${escapeHtml(item.reimburser_name || item.created_by_name || '')}</td>
      <td class="wrapcell">${escapeHtml(item.account_subject || '')}</td>
      <td>${escapeHtml(item.verify_status || '')}</td>
      <td>${attachments || ''}</td>
      <td><a href="${config.basePath}/invoices/${encodeURIComponent(item.id)}">详情</a></td>
    </tr>`;
  }).join('');

  return html('扫码发票 · 教育局统一管理入口', `<main class="wrap wide">
    <div class="top">
      <div><h1>扫码发票</h1><div class="muted">各学校小程序扫码上传的发票记录（只读）</div></div>
      <div class="actions" style="display:flex;gap:8px">
        <a class="btn secondary" href="${config.basePath}/invoices.csv${invoiceQueryString(query, { page: 1 })}">导出 CSV</a>
        <a class="btn secondary" href="${config.basePath}/">返回入口</a>
      </div>
    </div>
    ${invoiceFilters(query, tenants)}
    <section class="card">
      <div class="stats">
        <div>共 <b>${total}</b> 条</div>
        <div>合计金额 <b>${escapeHtml(formatMoney(data.total_amount || 0))}</b> 元</div>
        <div class="muted">${escapeHtml(statusSummary)}</div>
      </div>
    </section>
    <section class="card">
      <div class="tablewrap"><table>
        <thead><tr>
          <th>扫码时间</th><th>学校</th><th>状态</th><th>发票号码</th><th>开票日期</th><th>价税合计</th>
          <th>销方</th><th>购方</th><th>报销人/上传人</th><th>科目</th><th>查验</th><th>附件</th><th></th>
        </tr></thead>
        <tbody>${rows || '<tr><td colspan="13" class="muted">没有符合条件的记录</td></tr>'}</tbody>
      </table></div>
      <div class="pager">
        ${query.page > 1 ? `<a class="btn secondary" href="${config.basePath}/invoices${invoiceQueryString(query, { page: query.page - 1 })}">上一页</a>` : ''}
        <span class="muted">第 ${query.page} / ${lastPage} 页${total ? `（第 ${offset + 1}-${Math.min(offset + PAGE_SIZE, total)} 条）` : ''}</span>
        ${query.page < lastPage ? `<a class="btn secondary" href="${config.basePath}/invoices${invoiceQueryString(query, { page: query.page + 1 })}">下一页</a>` : ''}
      </div>
    </section>
  </main>`);
}

// 查验结果原文里的开户行、地址电话、货物明细：数联云返回 { data: { info: {...} } }，
// 换查验渠道时可能直接是 { info: {...} }，两种都兼容，取不到就当没有。
function verifyInfo(capture) {
  const result = capture && capture.verify_result;
  if (!result || typeof result !== 'object') return {};
  return (result.data && result.data.info) || result.info || {};
}

function invoiceItemsTable(info) {
  const items = Array.isArray(info.itemList) ? info.itemList : [];
  if (!items.length) return '';
  const rows = items.map((item) => `<tr>
    <td class="wrapcell">${escapeHtml(item.name || '')}</td>
    <td>${escapeHtml(item.spec || '')}</td>
    <td>${escapeHtml(item.unit || '')}</td>
    <td class="num">${escapeHtml(item.amount ?? '')}</td>
    <td class="num">${escapeHtml(formatMoney(item.priceUnit))}</td>
    <td class="num">${escapeHtml(formatMoney(item.priceAmt))}</td>
    <td class="num">${escapeHtml(item.taxRate ?? '')}</td>
    <td class="num">${escapeHtml(formatMoney(item.taxAmt))}</td>
  </tr>`).join('');
  return `<section class="card"><h2>货物或应税劳务、服务明细</h2><div class="tablewrap"><table>
    <thead><tr><th>项目名称</th><th>规格型号</th><th>单位</th><th>数量</th><th>单价</th><th>金额</th><th>税率</th><th>税额</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div></section>`;
}

function invoiceDetailPage(capture, backQuery) {
  const info = verifyInfo(capture);
  const fields = [
    ['学校', `${capture.tenant_name || ''}${capture.tenant_code ? `（${capture.tenant_code}）` : ''}`],
    ['状态', STATUS_LABELS[capture.status] || capture.status],
    ['扫码时间', formatDateTime(capture.created_at)],
    ['更新时间', formatDateTime(capture.updated_at)],
    ['上传人', capture.created_by_name || capture.created_by],
    ['扫码来源', capture.source],
    ['发票类型', capture.invoice_type],
    ['发票代码', capture.invoice_code],
    ['发票号码', capture.invoice_no],
    ['开票日期', capture.issue_date],
    ['校验码', capture.check_code],
    ['价税合计', formatMoney(capture.total_amount)],
    ['不含税金额', formatMoney(capture.amount_without_tax)],
    ['税额', formatMoney(capture.tax_amount)],
    ['销方', `${capture.seller_name || ''} ${capture.seller_tax_no || ''}`],
    ['销方开户行及账号', info.salerBank],
    ['销方地址电话', info.salerContact],
    ['购方', `${capture.buyer_name || ''} ${capture.buyer_tax_no || ''}`],
    ['购方开户行及账号', info.buyerBank],
    ['购方地址电话', info.buyerContact],
    ['报销人', capture.reimburser_name],
    ['记账科目', capture.account_subject],
    ['备注', capture.remark],
    ['查验状态', `${capture.verify_status || ''} ${capture.verify_message || ''}`],
    ['查验时间', formatDateTime(capture.verified_at)],
    ['电脑端发票 ID', capture.desktop_invoice_id],
    ['重复原因', capture.duplicate_reason],
    ['二维码原文', capture.qr_raw],
  ];
  const attachments = (capture.attachments || []).map((att) => {
    const href = `${config.basePath}/invoices/${encodeURIComponent(capture.id)}/attachments/${encodeURIComponent(att.id)}`;
    const isImage = String(att.mime_type || '').startsWith('image/');
    return `<div class="tile">
      <p class="muted">${escapeHtml(att.file_name || att.id)}<br>${escapeHtml(att.mime_type || '')} · ${(Number(att.file_size || 0) / 1024).toFixed(1)} KB</p>
      ${isImage ? `<a href="${href}" target="_blank" rel="noopener"><img src="${href}" alt="" style="max-width:100%;border-radius:8px"></a>` : `<a class="btn" href="${href}" target="_blank" rel="noopener">打开</a>`}
    </div>`;
  }).join('');

  return html('发票详情 · 教育局统一管理入口', `<main class="wrap">
    <div class="top">
      <div><h1>发票详情</h1><div class="muted">${escapeHtml(capture.id)}</div></div>
      <a class="btn secondary" href="${config.basePath}/invoices${backQuery}">返回列表</a>
    </div>
    <section class="card"><div class="tablewrap"><table><tbody>
      ${fields.filter(([, value]) => String(value || '').trim()).map(([label, value]) => `<tr><th style="width:130px">${escapeHtml(label)}</th><td class="wrapcell">${escapeHtml(value)}</td></tr>`).join('')}
    </tbody></table></div></section>
    ${invoiceItemsTable(info)}
    ${attachments ? `<section class="card"><h2>附件</h2><div class="grid">${attachments}</div></section>` : ''}
  </main>`);
}

function csvAmount(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(2) : '';
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
require('./unified-entry').registerUnifiedEntry(app,{config,readPortalSession,rewriteCookiePath,clearCookie,signPortalSession,cookie});

app.get('/healthz', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/manage', (req, res) => {
  if (!readPortalSession(req)) return res.send(loginPage());
  return res.send(dashboardPage());
});

app.get('/license', async (req, res) => {
  try {
    if (!config.licenseServicePassword) return res.status(503).send('授权服务尚未配置，请联系管理员；其他业务仍可使用。');
    const session = await nativeLogin(config.licenseLoginUrl, config.licenseServiceUsername, config.licenseServicePassword, '/api/license/admin');
    res.setHeader('Set-Cookie', session);
    return res.redirect('/api/license/admin/center');
  } catch (error) {
    return res.status(502).send('授权服务暂时不可用，请稍后重试；其他业务仍可使用。');
  }
});

app.get('/invoices', async (req, res) => {
  if (!readPortalSession(req)) return res.redirect(`${config.basePath}/`);
  const query = readInvoiceQuery(req);
  try {
    const [tenants, data] = await Promise.all([
      fpglAdminFetch('/api/fpgl/admin/tenants'),
      fpglAdminFetch('/api/fpgl/admin/invoice-captures', {
        tenant_id: query.tenant_id,
        status: query.status,
        keyword: query.keyword,
        date_field: query.date_field,
        from: query.from,
        to: query.to,
        limit: PAGE_SIZE,
        offset: (query.page - 1) * PAGE_SIZE,
      }),
    ]);
    return res.send(invoiceListPage(query, tenants.items || [], data));
  } catch (error) {
    return res.status(502).send(invoiceNotConfiguredPage(String(error.message || error)));
  }
});

app.get('/invoices.csv', async (req, res) => {
  if (!readPortalSession(req)) return res.redirect(`${config.basePath}/`);
  const query = readInvoiceQuery(req);
  try {
    const data = await fpglAdminFetch('/api/fpgl/admin/invoice-captures', {
      tenant_id: query.tenant_id,
      status: query.status,
      keyword: query.keyword,
      date_field: query.date_field,
      from: query.from,
      to: query.to,
      limit: 500,
      offset: 0,
    });
    const header = ['扫码时间', '学校', '单位编码', '状态', '发票类型', '发票代码', '发票号码', '开票日期',
      '价税合计', '不含税金额', '税额', '销方', '销方税号', '销方开户行及账号', '销方地址电话',
      '购方', '购方税号', '购方开户行及账号', '报销人/上传人', '记账科目', '查验状态', '备注', '附件数'];
    const lines = [header.join(',')];
    for (const item of data.items || []) {
      const info = verifyInfo(item);
      lines.push([
        formatDateTime(item.created_at), item.tenant_name || item.tenant_id, item.tenant_code || '',
        STATUS_LABELS[item.status] || item.status, item.invoice_type || '', item.invoice_code || '',
        item.invoice_no || '', item.issue_date || '', csvAmount(item.total_amount), csvAmount(item.amount_without_tax),
        csvAmount(item.tax_amount), item.seller_name || '', item.seller_tax_no || '', info.salerBank || '',
        info.salerContact || '', item.buyer_name || '', item.buyer_tax_no || '', info.buyerBank || '',
        item.reimburser_name || item.created_by_name || '', item.account_subject || '', item.verify_status || '',
        item.remark || '', item.attachment_count ?? 0,
      ].map(csvCell).join(','));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="invoice-captures-${stamp}.csv"`);
    // BOM 让 Excel 正确识别 UTF-8。
    return res.send(`﻿${lines.join('\r\n')}\r\n`);
  } catch (error) {
    return res.status(502).send(invoiceNotConfiguredPage(String(error.message || error)));
  }
});

app.get('/invoices/:id/attachments/:attachmentId', async (req, res) => {
  if (!readPortalSession(req)) return res.redirect(`${config.basePath}/`);
  try {
    const url = new URL(
      `/api/fpgl/admin/invoice-captures/${encodeURIComponent(req.params.id)}/attachments/${encodeURIComponent(req.params.attachmentId)}`,
      config.fpglApiBase,
    );
    const upstream = await fetch(url, { headers: { authorization: `Bearer ${config.fpglAdminToken}` } });
    if (!upstream.ok) return res.status(upstream.status).type('text/plain; charset=utf-8').send('附件不可用');
    res.setHeader('content-type', upstream.headers.get('content-type') || 'application/octet-stream');
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) res.setHeader('content-disposition', disposition);
    return res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    return res.status(502).type('text/plain; charset=utf-8').send(String(error.message || error));
  }
});

app.get('/invoices/:id', async (req, res) => {
  if (!readPortalSession(req)) return res.redirect(`${config.basePath}/`);
  const backQuery = invoiceQueryString(readInvoiceQuery(req));
  try {
    const data = await fpglAdminFetch(`/api/fpgl/admin/invoice-captures/${encodeURIComponent(req.params.id)}`);
    return res.send(invoiceDetailPage(data.capture, backQuery));
  } catch (error) {
    if (error.status === 404) return res.status(404).send(invoiceNotFoundPage(backQuery));
    return res.status(502).send(invoiceNotConfiguredPage(String(error.message || error)));
  }
});

app.get('/sso/bureau', (req, res) => {
  if (!readPortalSession(req)) return res.redirect(`${config.basePath}/`);
  const token = jwtSign({
    id: config.bureauUserId,
    username: config.bureauUsername,
    display_name: config.bureauDisplayName,
  }, config.bureauJwtSecret, 7 * 24 * 60 * 60);
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>正在进入主站</title></head>
<body><script>
localStorage.setItem('bureau_token', ${JSON.stringify(token)});
location.replace('/screen');
</script><noscript>请启用 JavaScript 后进入主站。</noscript></body></html>`);
});

app.get('/sso/travel', (req, res) => {
  res.redirect(req.query.target === 'hr' ? '/travel/hr.html' : '/travel/');
});

app.get('/sso/collect', (req, res) => {
  if (!readPortalSession(req)) return res.redirect(`${config.basePath}/`);
  res.setHeader('Set-Cookie', cookie('admin_token', config.collectAdminToken, { path: '/collect/' }));
  res.redirect('/collect/admin');
});

app.get('/logout', (_req, res) => {
  res.setHeader('Set-Cookie', [
    clearCookie(config.sessionCookie, '/'),
    clearCookie('admin_token', '/collect/'),
    clearCookie('travel_session', '/travel/'),
    clearCookie('travel_session', '/'),
    clearCookie('stcw_license_admin_session', '/api/license/admin'),
  ]);
  res.type('html').send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>退出登录</title></head>
<body><script>localStorage.removeItem('bureau_token');location.replace('${config.basePath}/');</script></body></html>`);
});

app.listen(config.port, config.host, () => {
  console.log(`jyj admin portal listening on http://${config.host}:${config.port}${config.basePath}`);
});
