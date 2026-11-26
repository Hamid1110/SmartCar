-- =====================================================================
--  Smart Car Showroom MIS  ·  01_schema.sql
--  Core relational schema (PostgreSQL 15+)
-- =====================================================================

-- ---------- Organisation & security --------------------------------------
CREATE TABLE branches (
  id            SERIAL PRIMARY KEY,
  code          VARCHAR(10)  NOT NULL UNIQUE,
  name          VARCHAR(100) NOT NULL,
  city          VARCHAR(60)  NOT NULL,
  address       TEXT,
  phone         VARCHAR(20),
  has_showroom  BOOLEAN NOT NULL DEFAULT TRUE,
  has_workshop  BOOLEAN NOT NULL DEFAULT TRUE,
  is_warehouse  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id          SERIAL PRIMARY KEY,
  code        VARCHAR(30) NOT NULL UNIQUE,
  name        VARCHAR(60) NOT NULL,
  description TEXT
);

-- Fine-grained CRUD + approve permissions per role per module
CREATE TABLE role_permissions (
  role_id     INT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module      VARCHAR(30) NOT NULL,
  can_read    BOOLEAN NOT NULL DEFAULT FALSE,
  can_create  BOOLEAN NOT NULL DEFAULT FALSE,
  can_update  BOOLEAN NOT NULL DEFAULT FALSE,
  can_delete  BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (role_id, module)
);

CREATE TABLE users (
  id              SERIAL PRIMARY KEY,
  full_name       VARCHAR(100) NOT NULL,
  email           VARCHAR(120) NOT NULL UNIQUE,
  password_hash   VARCHAR(100) NOT NULL,          -- bcrypt
  role_id         INT NOT NULL REFERENCES roles(id),
  branch_id       INT REFERENCES branches(id),    -- NULL = all branches (HQ)
  phone           VARCHAR(20),
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts INT NOT NULL DEFAULT 0,
  last_login_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Catalogue ----------------------------------------------------
CREATE TABLE car_models (
  id            SERIAL PRIMARY KEY,
  make          VARCHAR(40) NOT NULL,
  model         VARCHAR(40) NOT NULL,
  variant       VARCHAR(60) NOT NULL,
  category      VARCHAR(20) NOT NULL DEFAULT 'Passenger' CHECK (category IN ('Passenger','Commercial')),
  body_type     VARCHAR(20),
  engine_cc     INT,
  transmission  VARCHAR(10) CHECK (transmission IN ('Manual','Auto','CVT')),
  fuel_type     VARCHAR(12) DEFAULT 'Petrol',
  base_price    NUMERIC(14,2) NOT NULL CHECK (base_price > 0),
  is_popular    BOOLEAN NOT NULL DEFAULT FALSE,
  min_stock     INT NOT NULL DEFAULT 2,           -- low-stock threshold per branch
  UNIQUE (make, model, variant)
);

-- ---------- CRM ----------------------------------------------------------
CREATE TABLE customers (
  id           SERIAL PRIMARY KEY,
  full_name    VARCHAR(100) NOT NULL,
  phone        VARCHAR(20)  NOT NULL,
  email        VARCHAR(120),
  cnic_enc     TEXT,                 -- AES-256-GCM ciphertext
  cnic_hash    CHAR(64) UNIQUE,      -- SHA-256 for uniqueness / lookup
  cnic_masked  VARCHAR(20),          -- 35202-*******-1
  city         VARCHAR(60),
  address      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE consultants (
  id               SERIAL PRIMARY KEY,
  user_id          INT UNIQUE REFERENCES users(id),
  full_name        VARCHAR(100) NOT NULL,
  phone            VARCHAR(20),
  branch_id        INT NOT NULL REFERENCES branches(id),
  specialization   VARCHAR(30) NOT NULL CHECK (specialization IN ('New Cars','Used Cars','Commercial Vehicles','Car Financing')),
  status           VARCHAR(12) NOT NULL DEFAULT 'Available' CHECK (status IN ('Available','Assigned','Busy','Off Duty')),
  max_active_leads INT NOT NULL DEFAULT 25,
  monthly_target   INT NOT NULL DEFAULT 8,
  discount_limit   NUMERIC(12,2) NOT NULL DEFAULT 50000,
  commission_rate  NUMERIC(5,2)  NOT NULL DEFAULT 0.50,   -- % of net price
  joined_at        DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE campaigns (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  source      VARCHAR(20) NOT NULL,
  model_id    INT REFERENCES car_models(id),
  branch_id   INT REFERENCES branches(id),
  budget      NUMERIC(12,2) NOT NULL DEFAULT 0,
  spend       NUMERIC(12,2) NOT NULL DEFAULT 0,
  start_date  DATE NOT NULL,
  end_date    DATE,
  status      VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Paused','Ended')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE inquiries (
  id                SERIAL PRIMARY KEY,
  inquiry_no        VARCHAR(20) NOT NULL UNIQUE,
  customer_id       INT NOT NULL REFERENCES customers(id),
  branch_id         INT NOT NULL REFERENCES branches(id),
  model_id          INT REFERENCES car_models(id),
  inquiry_type      VARCHAR(15) NOT NULL CHECK (inquiry_type IN ('Test Drive','Purchase','Trade-In','Service')),
  source            VARCHAR(15) NOT NULL DEFAULT 'Walk-in'
                    CHECK (source IN ('Website','Mobile App','Call Centre','Walk-in','PakWheels','Facebook','Instagram','YouTube','Referral')),
  campaign_id       INT REFERENCES campaigns(id),
  priority          VARCHAR(5)  NOT NULL DEFAULT 'Warm' CHECK (priority IN ('Hot','Warm','Cold')),
  status            VARCHAR(12) NOT NULL DEFAULT 'New'
                    CHECK (status IN ('New','Contacted','Test Drive','Negotiation','Booked','Delivered','Lost')),
  consultant_id     INT REFERENCES consultants(id),
  budget_max        NUMERIC(14,2),
  notes             TEXT,
  lost_reason       TEXT,
  first_response_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE inquiry_status_history (
  id          SERIAL PRIMARY KEY,
  inquiry_id  INT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  from_status VARCHAR(12),
  to_status   VARCHAR(12) NOT NULL,
  changed_by  INT REFERENCES users(id),
  note        TEXT,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE lead_assignments (
  id            SERIAL PRIMARY KEY,
  inquiry_id    INT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  consultant_id INT NOT NULL REFERENCES consultants(id),
  method        VARCHAR(10) NOT NULL DEFAULT 'Auto' CHECK (method IN ('Auto','Manual')),
  status        VARCHAR(12) NOT NULL DEFAULT 'Assigned' CHECK (status IN ('Assigned','Busy','Completed','Released')),
  assigned_by   INT REFERENCES users(id),
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at     TIMESTAMPTZ
);

-- ---------- Inventory: vehicles -----------------------------------------
CREATE TABLE trade_ins (
  id               SERIAL PRIMARY KEY,
  trade_no         VARCHAR(20) NOT NULL UNIQUE,
  inquiry_id       INT REFERENCES inquiries(id),
  customer_id      INT NOT NULL REFERENCES customers(id),
  branch_id        INT NOT NULL REFERENCES branches(id),
  make             VARCHAR(40) NOT NULL,
  model            VARCHAR(40) NOT NULL,
  model_year       INT NOT NULL,
  reg_no           VARCHAR(20),
  mileage_km       INT,
  inspection_score INT CHECK (inspection_score BETWEEN 0 AND 100),
  asking_price     NUMERIC(14,2),
  offered_value    NUMERIC(14,2) NOT NULL,
  approved_value   NUMERIC(14,2),
  status           VARCHAR(16) NOT NULL DEFAULT 'Pending Approval'
                   CHECK (status IN ('Pending Approval','Approved','Rejected','Applied','Added to Stock')),
  evaluated_by     INT REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vehicles (
  id                 SERIAL PRIMARY KEY,
  vin                VARCHAR(20) NOT NULL UNIQUE,
  engine_no          VARCHAR(20) NOT NULL UNIQUE,
  model_id           INT NOT NULL REFERENCES car_models(id),
  color              VARCHAR(30) NOT NULL,
  model_year         INT NOT NULL,
  branch_id          INT NOT NULL REFERENCES branches(id),
  condition          VARCHAR(5)  NOT NULL DEFAULT 'New' CHECK (condition IN ('New','Used')),
  status             VARCHAR(12) NOT NULL DEFAULT 'Available'
                     CHECK (status IN ('Available','Reserved','In Transit','Sold','Delivered')),
  purchase_cost      NUMERIC(14,2) NOT NULL,     -- hidden from consultants
  dealer_margin      NUMERIC(14,2) NOT NULL DEFAULT 0,
  list_price         NUMERIC(14,2) NOT NULL,
  mileage_km         INT NOT NULL DEFAULT 0,
  inspection_score   INT,
  refurbishment_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
  trade_in_id        INT REFERENCES trade_ins(id),
  received_at        DATE NOT NULL DEFAULT CURRENT_DATE,
  reserved_at        TIMESTAMPTZ,
  sold_at            TIMESTAMPTZ,
  delivered_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE test_drives (
  id            SERIAL PRIMARY KEY,
  inquiry_id    INT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
  model_id      INT REFERENCES car_models(id),
  vehicle_id    INT REFERENCES vehicles(id),
  branch_id     INT NOT NULL REFERENCES branches(id),
  consultant_id INT REFERENCES consultants(id),
  scheduled_at  TIMESTAMPTZ NOT NULL,
  status        VARCHAR(10) NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled','Completed','No Show','Cancelled')),
  feedback      TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Bookings (PBO) ----------------------------------------------
CREATE TABLE bookings (
  id                 SERIAL PRIMARY KEY,
  booking_no         VARCHAR(20) NOT NULL UNIQUE,
  inquiry_id         INT REFERENCES inquiries(id),
  customer_id        INT NOT NULL REFERENCES customers(id),
  vehicle_id         INT NOT NULL REFERENCES vehicles(id),
  branch_id          INT NOT NULL REFERENCES branches(id),
  consultant_id      INT REFERENCES consultants(id),
  price              NUMERIC(14,2) NOT NULL CHECK (price > 0),
  discount           NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  requested_discount NUMERIC(14,2) NOT NULL DEFAULT 0,
  discount_status    VARCHAR(10) NOT NULL DEFAULT 'None' CHECK (discount_status IN ('None','Pending','Approved','Rejected')),
  trade_in_id        INT REFERENCES trade_ins(id),
  trade_in_credit    NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_price          NUMERIC(14,2) GENERATED ALWAYS AS (price - discount - trade_in_credit) STORED,
  amount_paid        NUMERIC(14,2) NOT NULL DEFAULT 0,   -- maintained by trigger on payments
  payment_mode       VARCHAR(15) NOT NULL DEFAULT 'Full Cash' CHECK (payment_mode IN ('Full Cash','Bank Leasing','Installments')),
  financier          VARCHAR(60),
  status             VARCHAR(10) NOT NULL DEFAULT 'Booked' CHECK (status IN ('Booked','Sold','Delivered','Cancelled')),
  promised_delivery  DATE,
  booked_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  sold_at            TIMESTAMPTZ,
  delivered_at       TIMESTAMPTZ,
  cancelled_at       TIMESTAMPTZ,
  cancel_reason      TEXT,
  created_by         INT REFERENCES users(id)
);
-- Race-condition guard at storage level: a chassis can be in only ONE active booking
CREATE UNIQUE INDEX uq_active_booking_vehicle  ON bookings(vehicle_id)  WHERE status IN ('Booked','Sold');
-- Anti-hoarding ("own money") rule: one active, undelivered booking per CNIC
CREATE UNIQUE INDEX uq_active_booking_customer ON bookings(customer_id) WHERE status IN ('Booked','Sold');

-- ---------- Workshop -----------------------------------------------------
CREATE TABLE service_bays (
  id         SERIAL PRIMARY KEY,
  branch_id  INT NOT NULL REFERENCES branches(id),
  bay_no     VARCHAR(10) NOT NULL,
  bay_type   VARCHAR(15) NOT NULL DEFAULT 'General' CHECK (bay_type IN ('General','Express','Body & Paint','Diagnostics')),
  status     VARCHAR(12) NOT NULL DEFAULT 'Free' CHECK (status IN ('Free','Occupied','Maintenance')),
  UNIQUE (branch_id, bay_no)
);

CREATE TABLE mechanics (
  id         SERIAL PRIMARY KEY,
  full_name  VARCHAR(100) NOT NULL,
  phone      VARCHAR(20),
  branch_id  INT NOT NULL REFERENCES branches(id),
  skill      VARCHAR(20) NOT NULL CHECK (skill IN ('General','Engine','Electrical','Body & Paint','Diagnostics')),
  status     VARCHAR(10) NOT NULL DEFAULT 'Available' CHECK (status IN ('Available','Busy','Off Duty'))
);

CREATE TABLE job_cards (
  id               SERIAL PRIMARY KEY,
  job_no           VARCHAR(20) NOT NULL UNIQUE,
  customer_id      INT NOT NULL REFERENCES customers(id),
  vehicle_vin      VARCHAR(20),
  reg_no           VARCHAR(20),
  model_id         INT REFERENCES car_models(id),
  branch_id        INT NOT NULL REFERENCES branches(id),
  bay_id           INT REFERENCES service_bays(id),
  mechanic_id      INT REFERENCES mechanics(id),
  service_type     VARCHAR(20) NOT NULL CHECK (service_type IN ('Periodic Service','General Repair','Warranty Repair','Body & Paint','Electrical','PDI')),
  priority         VARCHAR(6)  NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal','Urgent')),
  is_warranty      BOOLEAN NOT NULL DEFAULT FALSE,
  status           VARCHAR(12) NOT NULL DEFAULT 'Queued' CHECK (status IN ('Queued','In Progress','Completed','Delivered','Cancelled')),
  complaint        TEXT,
  odometer_km      INT,
  labour_charges   NUMERIC(12,2) NOT NULL DEFAULT 0,
  parts_amount     NUMERIC(12,2) NOT NULL DEFAULT 0,    -- maintained by trigger
  promised_at      TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  delivered_at     TIMESTAMPTZ,
  escalation_level INT NOT NULL DEFAULT 0,
  escalated_at     TIMESTAMPTZ,
  created_by       INT REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Parts & accessories -----------------------------------------
CREATE TABLE parts (
  id              SERIAL PRIMARY KEY,
  sku             VARCHAR(30) NOT NULL UNIQUE,
  name            VARCHAR(120) NOT NULL,
  item_type       VARCHAR(12) NOT NULL CHECK (item_type IN ('Spare Part','Accessory')),
  category        VARCHAR(40) NOT NULL,
  brand           VARCHAR(40),
  is_oem          BOOLEAN NOT NULL DEFAULT TRUE,
  unit_cost       NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  sale_price      NUMERIC(12,2) NOT NULL CHECK (sale_price >= 0),
  compatible_with VARCHAR(120),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE part_stock (
  part_id       INT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
  branch_id     INT NOT NULL REFERENCES branches(id),
  quantity      INT NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_threshold INT NOT NULL DEFAULT 5,
  bin_location  VARCHAR(20),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (part_id, branch_id)
);

CREATE TABLE job_parts (
  id          SERIAL PRIMARY KEY,
  job_card_id INT NOT NULL REFERENCES job_cards(id),
  part_id     INT NOT NULL REFERENCES parts(id),
  quantity    INT NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(12,2) NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued','Consumed','Returned')),
  issued_by   INT REFERENCES users(id),
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stock_movements (
  id            BIGSERIAL PRIMARY KEY,
  part_id       INT NOT NULL REFERENCES parts(id),
  branch_id     INT NOT NULL REFERENCES branches(id),
  movement_type VARCHAR(12) NOT NULL CHECK (movement_type IN ('Receive','Issue','Return','Transfer Out','Transfer In','Sale','Adjustment')),
  quantity      INT NOT NULL CHECK (quantity <> 0),  -- signed for Adjustment, positive otherwise
  job_card_id   INT REFERENCES job_cards(id),
  reference     VARCHAR(60),
  balance_after INT,
  created_by    INT REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE purchase_orders (
  id           SERIAL PRIMARY KEY,
  po_no        VARCHAR(20) NOT NULL UNIQUE,
  branch_id    INT NOT NULL REFERENCES branches(id),
  supplier     VARCHAR(100) NOT NULL,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  status       VARCHAR(16) NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval','Approved','Received','Rejected')),
  notes        TEXT,
  created_by   INT REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at  TIMESTAMPTZ
);

CREATE TABLE po_items (
  id        SERIAL PRIMARY KEY,
  po_id     INT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  part_id   INT NOT NULL REFERENCES parts(id),
  quantity  INT NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL
);

CREATE TABLE vehicle_transfers (
  id             SERIAL PRIMARY KEY,
  transfer_no    VARCHAR(20) NOT NULL UNIQUE,
  vehicle_id     INT NOT NULL REFERENCES vehicles(id),
  from_branch_id INT NOT NULL REFERENCES branches(id),
  to_branch_id   INT NOT NULL REFERENCES branches(id),
  booking_id     INT REFERENCES bookings(id),
  reason         TEXT,
  status         VARCHAR(16) NOT NULL DEFAULT 'Pending Approval' CHECK (status IN ('Pending Approval','In Transit','Received','Rejected')),
  requested_by   INT REFERENCES users(id),
  dispatched_at  TIMESTAMPTZ,
  received_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);

-- ---------- Finance ------------------------------------------------------
CREATE TABLE installment_plans (
  id              SERIAL PRIMARY KEY,
  booking_id      INT NOT NULL UNIQUE REFERENCES bookings(id),
  financier       VARCHAR(60) NOT NULL,          -- 'In-house' or bank name
  total_amount    NUMERIC(14,2) NOT NULL,
  down_payment    NUMERIC(14,2) NOT NULL,
  financed_amount NUMERIC(14,2) NOT NULL,
  markup_rate     NUMERIC(5,2)  NOT NULL DEFAULT 0,
  tenure_months   INT NOT NULL CHECK (tenure_months BETWEEN 1 AND 84),
  monthly_amount  NUMERIC(14,2) NOT NULL,
  start_date      DATE NOT NULL,
  status          VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Completed','Defaulted')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE installments (
  id          SERIAL PRIMARY KEY,
  plan_id     INT NOT NULL REFERENCES installment_plans(id) ON DELETE CASCADE,
  seq_no      INT NOT NULL,
  due_date    DATE NOT NULL,
  amount      NUMERIC(14,2) NOT NULL,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_at     TIMESTAMPTZ,
  status      VARCHAR(8) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Partial','Paid')),
  reminder_sent_at TIMESTAMPTZ,
  UNIQUE (plan_id, seq_no)
);

CREATE TABLE payments (
  id             SERIAL PRIMARY KEY,
  receipt_no     VARCHAR(20) NOT NULL UNIQUE,
  booking_id     INT REFERENCES bookings(id),
  job_card_id    INT REFERENCES job_cards(id),
  installment_id INT REFERENCES installments(id),
  customer_id    INT NOT NULL REFERENCES customers(id),
  branch_id      INT NOT NULL REFERENCES branches(id),
  amount         NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  method         VARCHAR(15) NOT NULL CHECK (method IN ('Cash','Bank Transfer','POS','Cheque','Bank Lease')),
  purpose        VARCHAR(20) NOT NULL CHECK (purpose IN ('Booking Advance','Part Payment','Full Payment','Lease Disbursement','Installment','Service')),
  reference_no   VARCHAR(40),
  received_by    INT REFERENCES users(id),
  received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (booking_id IS NOT NULL OR job_card_id IS NOT NULL)
);

CREATE TABLE invoices (
  id           SERIAL PRIMARY KEY,
  invoice_no   VARCHAR(20) NOT NULL UNIQUE,
  invoice_type VARCHAR(15) NOT NULL CHECK (invoice_type IN ('Vehicle Sale','Service')),
  booking_id   INT UNIQUE REFERENCES bookings(id),
  job_card_id  INT UNIQUE REFERENCES job_cards(id),
  customer_id  INT NOT NULL REFERENCES customers(id),
  branch_id    INT NOT NULL REFERENCES branches(id),
  subtotal     NUMERIC(14,2) NOT NULL,
  tax_rate     NUMERIC(5,2)  NOT NULL DEFAULT 18,
  tax_amount   NUMERIC(14,2) NOT NULL,
  total        NUMERIC(14,2) NOT NULL,
  status       VARCHAR(10) NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued','Paid','Cancelled')),
  issued_by    INT REFERENCES users(id),
  issued_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- General ledger: append-only (see trg_ledger_immutable)
CREATE TABLE ledger_transactions (
  id          BIGSERIAL PRIMARY KEY,
  txn_no      VARCHAR(24) NOT NULL UNIQUE,
  branch_id   INT NOT NULL REFERENCES branches(id),
  category    VARCHAR(12) NOT NULL CHECK (category IN ('Sale','Advance','Installment','Lease','Service','Expense','Procurement','Refund','Commission')),
  direction   VARCHAR(3)  NOT NULL CHECK (direction IN ('In','Out')),
  amount      NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  ref_type    VARCHAR(20),
  ref_id      INT,
  description TEXT,
  created_by  INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE branch_budgets (
  id        SERIAL PRIMARY KEY,
  branch_id INT NOT NULL REFERENCES branches(id),
  month     DATE NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  amount    NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  alerted   BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (branch_id, month)
);

CREATE TABLE expenses (
  id           SERIAL PRIMARY KEY,
  expense_no   VARCHAR(20) NOT NULL UNIQUE,
  branch_id    INT NOT NULL REFERENCES branches(id),
  category     VARCHAR(30) NOT NULL CHECK (category IN ('Manufacturer Procurement','Car Carrier Transport','Test-Drive Fuel','Staff Commissions',
                                                        'Workshop Consumables','Showroom Utilities','Marketing','Salaries','Maintenance','Other')),
  amount       NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  vendor       VARCHAR(100),
  description  TEXT,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  receipt_ref  VARCHAR(60),
  status       VARCHAR(10) NOT NULL DEFAULT 'Approved' CHECK (status IN ('Pending','Approved','Rejected')),
  created_by   INT REFERENCES users(id),
  approved_by  INT REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Workflow, alerts, audit --------------------------------------
CREATE TABLE approvals (
  id            SERIAL PRIMARY KEY,
  request_no    VARCHAR(20) NOT NULL UNIQUE,
  request_type  VARCHAR(20) NOT NULL CHECK (request_type IN ('Discount','Vehicle Transfer','Booking Refund','Procurement','Trade-In Valuation','Expense')),
  ref_type      VARCHAR(20) NOT NULL,
  ref_id        INT NOT NULL,
  branch_id     INT REFERENCES branches(id),
  amount        NUMERIC(14,2),
  details       JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason        TEXT,
  status        VARCHAR(10) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Rejected')),
  requested_by  INT REFERENCES users(id),
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by    INT REFERENCES users(id),
  decided_at    TIMESTAMPTZ,
  decision_note TEXT
);

CREATE TABLE alerts (
  id         SERIAL PRIMARY KEY,
  alert_type VARCHAR(20) NOT NULL,
  severity   VARCHAR(8)  NOT NULL DEFAULT 'Warning' CHECK (severity IN ('Info','Warning','Critical')),
  title      VARCHAR(150) NOT NULL,
  message    TEXT,
  branch_id  INT REFERENCES branches(id),
  ref_type   VARCHAR(20),
  ref_id     INT,
  is_read    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id             BIGSERIAL PRIMARY KEY,
  table_name     VARCHAR(40) NOT NULL,
  record_id      TEXT,
  action         VARCHAR(10) NOT NULL,
  old_data       JSONB,
  new_data       JSONB,
  changed_fields TEXT[],
  user_id        INT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_activity (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INT REFERENCES users(id),
  action     VARCHAR(40) NOT NULL,
  details    TEXT,
  ip         VARCHAR(45),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Smart tools --------------------------------------------------
CREATE TABLE message_templates (
  id      SERIAL PRIMARY KEY,
  code    VARCHAR(30) NOT NULL UNIQUE,
  name    VARCHAR(80) NOT NULL,
  channel VARCHAR(10) NOT NULL DEFAULT 'WhatsApp' CHECK (channel IN ('WhatsApp','SMS')),
  body    TEXT NOT NULL
);

CREATE TABLE messages (
  id            BIGSERIAL PRIMARY KEY,
  channel       VARCHAR(10) NOT NULL CHECK (channel IN ('WhatsApp','SMS')),
  to_phone      VARCHAR(20) NOT NULL,
  customer_id   INT REFERENCES customers(id),
  template_code VARCHAR(30),
  body          TEXT NOT NULL,
  status        VARCHAR(8) NOT NULL DEFAULT 'Sent' CHECK (status IN ('Queued','Sent','Failed')),
  ref_type      VARCHAR(20),
  ref_id        INT,
  sent_by       INT REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE daily_logs (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id),
  branch_id  INT REFERENCES branches(id),
  log_date   DATE NOT NULL DEFAULT CURRENT_DATE,
  title      VARCHAR(150) NOT NULL,
  body       TEXT,
  tag        VARCHAR(12) NOT NULL DEFAULT 'General' CHECK (tag IN ('Handover','VIP Client','Issue','Reminder','General')),
  is_pinned  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE backup_log (
  id          SERIAL PRIMARY KEY,
  file_name   VARCHAR(120) NOT NULL,
  tables_count INT NOT NULL,
  rows_count  BIGINT NOT NULL,
  size_bytes  BIGINT NOT NULL,
  checksum    CHAR(64) NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'Created' CHECK (status IN ('Created','Verified','Failed')),
  created_by  INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

CREATE TABLE benchmark_runs (
  id         SERIAL PRIMARY KEY,
  test_name  VARCHAR(60) NOT NULL,
  variant    VARCHAR(60) NOT NULL,
  dataset    INT,
  exec_ms    NUMERIC(12,4) NOT NULL,
  latency_ms NUMERIC(12,4),
  plan_node  VARCHAR(60),
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
