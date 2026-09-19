-- 第 4 层软查重的 key 从「销方 + 开票日期 + 价税合计」换成「收款人 + 开票日期 + 金额」。
-- 见 services/invoiceDedup.ts 顶部的长注释。
--
-- 旧 key 的三列全是票面字段，只有扫码/OCR 的票才有：生产库 142 张里，
-- 价税合计 24 张有值、销方 39 张有值，手工录入和工作簿导入的 118 张一项都不满足，
-- 所以 idx_invoice_seller_date_amount 这个索引实际上建在几乎全空的列上，
-- 除了拖慢每次写入之外没有任何用处 —— 而且已经没有任何查询会用它了。

DROP INDEX IF EXISTS idx_invoice_seller_date_amount;

-- 新 key 的索引。前两列等值定位，第三列在组内做 ±0.005 的范围收窄
-- （金额是 REAL，浮点等值会漏，见 invoiceDedup.ts 的 AMOUNT_EPSILON）。
CREATE INDEX IF NOT EXISTS idx_invoice_payee_date_amount
  ON invoice(payee_name, invoice_date, pay_amount);
