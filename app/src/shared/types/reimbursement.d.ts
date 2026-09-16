export interface Invoice {
  id?: number;
  invoice_code?: string;
  invoice_no?: string;
  invoice_date?: string;
  check_code?: string;
  amount?: number;
  tax_amount?: number;
  total_amount?: number;
  seller_name?: string;
  seller_tax_no?: string;
  buyer_name?: string;
  buyer_tax_no?: string;
  invoice_type?: string;
  status?: string;
  remark?: string;        // 发票内容（OCR 识别的明细行）
  notes?: string;         // 人工备注（银行账号核对提醒等）
  file_path?: string;
  file_hash?: string;
  dup_warning_id?: number | null;
  payee_name?: string;
  payee_type?: string;
  reimburser_name?: string;
  pay_amount?: number;
  reimbursed_amount?: number;
  remaining_amount?: number;
  payee_account?: string;
  payee_bank?: string;
  subject_id?: number;
  budget_project?: string;
  gov_eco_class?: string;
  dept_eco_class?: string;
  indicator_source?: string;
  school?: string;
  school_short?: string;
  school_code?: string;
  budget_unit?: string;
  reimbursement_date?: string;
  reimbursement_subject?: string;
  batch_no?: string;
  summary?: string;
  qr_raw?: string;
  total_amount_cn?: string;
  drawer?: string;
  verify_status?: 'pending' | 'auto' | 'manual' | 'conflict' | string;
  verify_source?: string;
  amount_source?: string;
  amount_kind?: string;
  payee_match_status?: string;
  import_status?: string;
  mismatch_fields?: string;
  confidence?: number;
  ocr_raw?: string;       // OCR 识别到的所有原始字段（JSON）
  archived?: number;
  created_at?: string;
}

export interface Integration {
  id?: number;
  pay_amount?: number;
  summary?: string;
  budget_unit?: string;
  budget_project?: string;
  gov_eco_class?: string;
  dept_eco_class?: string;
  payee_name?: string;
  payee_account?: string;
  payee_bank?: string;
  indicator_source?: string;
  balance_id?: number;
  archived?: number;
  created_at?: string;
}

export interface Balance {
  id?: number;
  unit_name?: string;
  dept_eco_class?: string;
  indicator_source?: string;
  plan_available?: number;
  reimbursed_this_time?: number;
  remaining?: number;
  is_public_fund?: number;
}
