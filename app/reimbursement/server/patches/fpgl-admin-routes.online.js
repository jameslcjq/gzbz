    // ADMIN-INVOICE-QUERY-V1 教育局统一管理入口「扫码发票」页用的跨单位只读接口。
    // 未配置 FPGL_ADMIN_TOKEN 时整组接口返回 404（默认关闭，无默认口令）。
    const adminInvoiceToken = String(process.env.FPGL_ADMIN_TOKEN || "");
    const requireAdminClient = (req) => {
        if (!adminInvoiceToken) {
            throw Object.assign(new Error("Not found"), { statusCode: 404 });
        }
        const left = Buffer.from(String(getBearer(req) || ""));
        const right = Buffer.from(adminInvoiceToken);
        if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
            throw Object.assign(new Error("Invalid admin token"), { statusCode: 401 });
        }
    };
    const ADMIN_LOCAL_DATE = "substr(datetime(c.created_at, '+8 hours'), 1, 10)";
    const ADMIN_ISSUE_DATE = "replace(replace(replace(ifnull(c.issue_date, ''), '-', ''), '/', ''), '.', '')";
    const adminNormalizeDate = (value) => {
        const digits = String(value || "").replace(/[^0-9]/g, "");
        if (digits.length !== 8) {
            return null;
        }
        return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
    };
    const buildAdminCaptureFilter = (query) => {
        const values = [];
        const clauses = [];
        const tenantId = normalizeText(query?.tenant_id, 80);
        if (tenantId) {
            clauses.push("c.tenant_id = ?");
            values.push(tenantId);
        }
        const statusParam = normalizeText(query?.status, 200);
        if (statusParam) {
            const statuses = statusParam.split(",").map(item => item.trim()).filter(Boolean).map(item => normalizeStatus(item));
            if (statuses.length) {
                clauses.push(`c.status IN (${statuses.map(() => "?").join(", ")})`);
                values.push(...statuses);
            }
        }
        const keyword = normalizeText(query?.keyword, 80);
        if (keyword) {
            const like = `%${keyword.replace(/[%_]/g, ch => `\\${ch}`)}%`;
            clauses.push(`(
        ifnull(c.invoice_no, '') LIKE ? ESCAPE '\\'
        OR ifnull(c.invoice_code, '') LIKE ? ESCAPE '\\'
        OR ifnull(c.seller_name, '') LIKE ? ESCAPE '\\'
        OR ifnull(c.buyer_name, '') LIKE ? ESCAPE '\\'
        OR ifnull(c.account_subject, '') LIKE ? ESCAPE '\\'
        OR ifnull(c.remark, '') LIKE ? ESCAPE '\\'
      )`);
            values.push(like, like, like, like, like, like);
        }
        const byIssueDate = query?.date_field === "issue";
        const from = adminNormalizeDate(query?.from);
        const to = adminNormalizeDate(query?.to);
        if (from) {
            clauses.push(byIssueDate ? `${ADMIN_ISSUE_DATE} >= ?` : `${ADMIN_LOCAL_DATE} >= ?`);
            values.push(byIssueDate ? from.replace(/-/g, "") : from);
        }
        if (to) {
            clauses.push(byIssueDate ? `${ADMIN_ISSUE_DATE} <= ?` : `${ADMIN_LOCAL_DATE} <= ?`);
            values.push(byIssueDate ? to.replace(/-/g, "") : to);
        }
        return { where: clauses.length ? clauses.join(" AND ") : "1 = 1", values };
    };
    const adminCaptureRow = (row) => ({
        ...captureView(row),
        tenant_name: row.tenant_name,
        tenant_code: row.tenant_code,
        created_by_name: row.created_by_name,
        attachments: listAttachments(db, row.id),
    });
    app.get("/api/fpgl/admin/tenants", asyncRoute(async (req, res) => {
        requireAdminClient(req);
        res.json({
            items: db.prepare(`
        SELECT u.id, u.name, u.code, u.status,
          (SELECT COUNT(1) FROM fpgl_invoice_captures c WHERE c.tenant_id = u.id) AS capture_count,
          (SELECT MAX(c.created_at) FROM fpgl_invoice_captures c WHERE c.tenant_id = u.id) AS last_capture_at
        FROM fpgl_units u
        ORDER BY capture_count DESC, u.name ASC
      `).all(),
        });
    }));
    app.get("/api/fpgl/admin/invoice-captures", asyncRoute(async (req, res) => {
        requireAdminClient(req);
        const { where, values } = buildAdminCaptureFilter(req.query || {});
        const limit = Math.max(1, Math.min(500, Number(req.query?.limit || 50)));
        const rawOffset = Number(req.query?.offset || 0);
        const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;
        const summary = db.prepare(`
      SELECT COUNT(1) AS total, ifnull(SUM(c.total_amount), 0) AS total_amount
      FROM fpgl_invoice_captures c
      WHERE ${where}
    `).get(...values);
        const statusCounts = db.prepare(`
      SELECT c.status, COUNT(1) AS count
      FROM fpgl_invoice_captures c
      WHERE ${where}
      GROUP BY c.status
      ORDER BY count DESC
    `).all(...values);
        const rows = db.prepare(`
      SELECT c.*, t.name AS tenant_name, t.code AS tenant_code,
        COALESCE(ma.display_name, u.name, ma.username) AS created_by_name,
        (SELECT COUNT(1) FROM fpgl_invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
      FROM fpgl_invoice_captures c
      LEFT JOIN fpgl_units t ON t.id = c.tenant_id
      LEFT JOIN fpgl_users u ON u.id = c.created_by
      LEFT JOIN fpgl_mobile_accounts ma ON ma.id = u.account_id
      WHERE ${where}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ? OFFSET ?
    `).all(...values, limit, offset);
        res.json({
            total: Number(summary?.total || 0),
            total_amount: Number(summary?.total_amount || 0),
            status_counts: statusCounts,
            limit,
            offset,
            items: rows.map(adminCaptureRow),
        });
    }));
    app.get("/api/fpgl/admin/invoice-captures/:id", asyncRoute(async (req, res) => {
        requireAdminClient(req);
        const row = db.prepare(`
      SELECT c.*, t.name AS tenant_name, t.code AS tenant_code,
        COALESCE(ma.display_name, u.name, ma.username) AS created_by_name,
        (SELECT COUNT(1) FROM fpgl_invoice_attachments a WHERE a.capture_id = c.id) AS attachment_count
      FROM fpgl_invoice_captures c
      LEFT JOIN fpgl_units t ON t.id = c.tenant_id
      LEFT JOIN fpgl_users u ON u.id = c.created_by
      LEFT JOIN fpgl_mobile_accounts ma ON ma.id = u.account_id
      WHERE c.id = ?
    `).get(req.params.id);
        if (!row) {
            throw Object.assign(new Error("Capture not found"), { statusCode: 404 });
        }
        res.json({ capture: adminCaptureRow(row) });
    }));
    app.get("/api/fpgl/admin/invoice-captures/:captureId/attachments/:attachmentId", asyncRoute(async (req, res) => {
        requireAdminClient(req);
        const row = db.prepare(`
      SELECT a.* FROM fpgl_invoice_attachments a
      WHERE a.id = ? AND a.capture_id = ?
    `).get(req.params.attachmentId, req.params.captureId);
        if (!row) {
            throw Object.assign(new Error("附件不存在"), { statusCode: 404 });
        }
        const filePath = attachmentAbsolutePath(options, row.storage_key);
        if (!fs.existsSync(filePath)) {
            throw Object.assign(new Error("附件文件不存在"), { statusCode: 404 });
        }
        const ext = path.extname(filePath).toLowerCase();
        const safeInline = [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".bmp"].includes(ext);
        res.setHeader("content-type", safeInline ? (row.mime_type || "application/octet-stream") : "application/octet-stream");
        res.setHeader("content-length", fs.statSync(filePath).size);
        res.setHeader("x-content-type-options", "nosniff");
        res.setHeader("content-disposition", `${safeInline ? "inline" : "attachment"}; filename="${encodeURIComponent(row.file_name || row.id)}"`);
        const stream = fs.createReadStream(filePath);
        stream.on("error", () => {
            if (!res.headersSent) res.status(500).json({ ok: false, error: "附件读取失败" });
            else res.destroy();
        });
        stream.pipe(res);
    }));
