ALTER TABLE invoice ADD COLUMN reimbursement_entries TEXT NOT NULL DEFAULT '[]';

-- 升级只为原有已报发票建立一笔历史明细，沿用原支付总额与归档状态。
UPDATE invoice SET reimbursement_entries = json_array(json_object(
  'batchNo', COALESCE(batch_no, ''), 'date', COALESCE(reimbursement_date, ''),
  'cents', CAST(ROUND(COALESCE(pay_amount, total_amount, 0) * 100) AS INTEGER),
  'snapshot', json_object(
    'invoiceNo', COALESCE(invoice_no, ''), 'payeeName', COALESCE(payee_name, ''),
    'payeeBank', COALESCE(payee_bank, ''), 'payeeAccount', COALESCE(payee_account, ''),
    'reimbursementSubject', COALESCE(reimbursement_subject, ''), 'summary', COALESCE(summary, ''),
    'deptEcoClass', COALESCE(dept_eco_class, ''), 'remark', COALESCE(remark, '')
  )
)) WHERE status = '已报销' AND reimbursement_entries = '[]';
