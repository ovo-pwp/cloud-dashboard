-- 仅作为 init-handoff.mjs 的补充结构，在空开发库的同一事务内执行。
-- 主表和六个视图沿用 schema.sql 的建表部分。此文件不包含初始数据。

ALTER TABLE receivable_detail ADD COLUMN manual_reminder text;

CREATE TABLE login_log (
  id bigserial PRIMARY KEY,
  username varchar(100) NOT NULL,
  success boolean NOT NULL,
  reason varchar(100),
  ip varchar(64),
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_login_log_time ON login_log (created_at DESC);
CREATE INDEX idx_login_log_user ON login_log (username);
CREATE INDEX idx_login_log_ip_time ON login_log (ip, created_at DESC);

CREATE TABLE sync_run (
  id bigserial PRIMARY KEY,
  trigger varchar(32) NOT NULL DEFAULT 'manual',
  active boolean NOT NULL DEFAULT true,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  ok boolean,
  step varchar(32) NOT NULL DEFAULT 'pull',
  message text,
  pid integer,
  host varchar(64),
  log text
);
CREATE UNIQUE INDEX uniq_sync_run_active ON sync_run (active) WHERE active;
CREATE INDEX idx_sync_run_started ON sync_run (started_at DESC);

CREATE TABLE dept_note (
  biz_type text NOT NULL,
  department text NOT NULL,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (biz_type, department)
);

CREATE TABLE ledger_note (
  biz_type text NOT NULL,
  card_key text NOT NULL,
  department text NOT NULL,
  customer text NOT NULL,
  note text,
  source text NOT NULL DEFAULT 'manual',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (biz_type, card_key, department, customer)
);

CREATE TABLE detail_note_history (
  id bigserial PRIMARY KEY,
  biz_type text NOT NULL,
  doc_no text NOT NULL,
  note text,
  promised_date date,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by text
);
CREATE INDEX idx_detail_note_history_doc ON detail_note_history (biz_type, doc_no, id DESC);

-- 同一方案可能有多行。imported_at 必须使用事务时间，与 import_batch 的批次时间一致。
CREATE TABLE customer_invoice (
  id bigserial PRIMARY KEY,
  plan_no text,
  apply_date date,
  apply_type text,
  channel text,
  company text,
  customer text,
  salesperson text,
  invoice_date date,
  invoice_amount numeric(18,2),
  invoice_status text,
  refund_status text,
  invoice_type text,
  pay_date date,
  pay_amount numeric(18,2),
  unpaid_amount numeric(18,2),
  product text,
  sub_contract text,
  remark text,
  expect_pay_date date,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_customer_invoice_plan ON customer_invoice (plan_no);
CREATE INDEX idx_customer_invoice_pay ON customer_invoice (pay_date);
CREATE INDEX idx_customer_invoice_customer ON customer_invoice (customer);

CREATE TABLE customer_recon (
  id bigserial PRIMARY KEY,
  contract_no text,
  exec_date date,
  project_name text,
  customer text,
  salesperson text,
  product_line text,
  order_status text,
  ship_amount numeric(18,2),
  offline_amount numeric(18,2),
  platform_amount numeric(18,2),
  ltc_amount numeric(18,2),
  opening_debt numeric(18,2),
  uninvoiced_amount numeric(18,2),
  invoice_checked text,
  remark text,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_customer_recon_contract ON customer_recon (contract_no);
CREATE INDEX idx_customer_recon_customer ON customer_recon (customer);

CREATE TABLE customer_debt_daily (
  snapshot_date date NOT NULL,
  customer_name text NOT NULL,
  dept text,
  salesperson text,
  total_receivable numeric(18,2),
  uninvoiced_amount numeric(18,2),
  unpaid_amount numeric(18,2),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (snapshot_date, customer_name)
);
CREATE INDEX idx_customer_debt_daily_date ON customer_debt_daily (snapshot_date);
