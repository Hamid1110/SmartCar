-- =====================================================================
--  Smart Car Showroom MIS  ·  06_extensions.sql
--  Branding, fine-grained feature permissions, live fleet tracking,
--  recovery management and Pakistan compliance (Excise / 231B / KIBOR).
-- =====================================================================

-- ---------- Company branding (single row) -------------------------------
CREATE TABLE company_settings (
  id                    INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name          VARCHAR(100) NOT NULL DEFAULT 'Smart Car Motors (Pvt) Ltd',
  short_name            VARCHAR(30)  NOT NULL DEFAULT 'SMART CAR',
  logo_text             VARCHAR(4)   NOT NULL DEFAULT 'SC',
  logo_data             TEXT,                                  -- optional data-URL image
  tagline               VARCHAR(120) DEFAULT 'Drive the trust',
  primary_color         VARCHAR(7)   NOT NULL DEFAULT '#2563eb',
  ntn                   VARCHAR(20)  DEFAULT '1234567-8',
  strn                  VARCHAR(25)  DEFAULT '32-77-8761-234-56',
  head_office           TEXT         DEFAULT '21 Jinnah Avenue, Blue Area, Islamabad',
  uan                   VARCHAR(20)  DEFAULT '111-SMART-CAR',
  email                 VARCHAR(100) DEFAULT 'care@smartcar.pk',
  website               VARCHAR(100) DEFAULT 'smartcar.bunyyad.com',
  whatsapp_number       VARCHAR(20)  DEFAULT '+923001112233',
  whatsapp_display_name VARCHAR(60)  DEFAULT 'Smart Car Pakistan',
  whatsapp_about        VARCHAR(140) DEFAULT 'Official WhatsApp of Smart Car · Sales · Service · Recovery',
  whatsapp_hours        VARCHAR(60)  DEFAULT 'Mon–Sat 9:00 am – 8:00 pm',
  whatsapp_verified     BOOLEAN NOT NULL DEFAULT TRUE,
  message_signature     VARCHAR(160) DEFAULT '— Smart Car Pakistan · UAN 111-SMART-CAR',
  invoice_footer        TEXT DEFAULT 'Prices include GST. Goods once delivered are subject to manufacturer warranty terms.',
  kibor_rate            NUMERIC(5,2) NOT NULL DEFAULT 11.50,   -- 6-month KIBOR %
  late_delivery_spread  NUMERIC(5,2) NOT NULL DEFAULT 3.00,    -- KIBOR + 3 % compensation
  late_fee_daily_pct    NUMERIC(6,3) NOT NULL DEFAULT 0.050,   -- late payment charity per day on overdue balance
  grace_days            INT NOT NULL DEFAULT 5,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Fine-grained feature permissions -----------------------------
CREATE TABLE role_features (
  role_id     INT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  feature_key VARCHAR(80) NOT NULL,
  allowed     BOOLEAN NOT NULL,
  PRIMARY KEY (role_id, feature_key)
);
CREATE TABLE user_features (
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key VARCHAR(80) NOT NULL,
  allowed     BOOLEAN NOT NULL,
  PRIMARY KEY (user_id, feature_key)
);

-- ---------- Live fleet tracking (GPS / tracker units) --------------------
CREATE TABLE tracked_units (
  id          SERIAL PRIMARY KEY,
  unit_code   VARCHAR(20) NOT NULL UNIQUE,
  unit_type   VARCHAR(20) NOT NULL CHECK (unit_type IN ('Car Carrier','Test Drive','Customer Car','Workshop Van','Demo Car')),
  label       VARCHAR(120) NOT NULL,
  vehicle_id  INT REFERENCES vehicles(id),
  transfer_id INT REFERENCES vehicle_transfers(id),
  branch_id   INT REFERENCES branches(id),
  driver_name VARCHAR(80),
  driver_phone VARCHAR(20),
  tracker_provider VARCHAR(40) DEFAULT 'TPL Trakker',
  route_code  VARCHAR(30),
  cargo       TEXT,
  status      VARCHAR(10) NOT NULL DEFAULT 'Moving' CHECK (status IN ('Moving','Idle','Stopped','Offline','Arrived')),
  lat         NUMERIC(9,6),
  lng         NUMERIC(9,6),
  speed_kmh   NUMERIC(5,1) DEFAULT 0,
  heading     NUMERIC(5,1) DEFAULT 0,
  odometer_km NUMERIC(10,1) DEFAULT 0,
  last_ping   TIMESTAMPTZ DEFAULT now(),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE tracking_points (
  id        BIGSERIAL PRIMARY KEY,
  unit_id   INT NOT NULL REFERENCES tracked_units(id) ON DELETE CASCADE,
  lat       NUMERIC(9,6) NOT NULL,
  lng       NUMERIC(9,6) NOT NULL,
  speed_kmh NUMERIC(5,1),
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tracking_points_unit_at ON tracking_points (unit_id, at DESC);

-- ---------- Recovery management ------------------------------------------
ALTER TABLE customers ADD COLUMN tax_status VARCHAR(10) NOT NULL DEFAULT 'Filer' CHECK (tax_status IN ('Filer','Non-Filer'));
ALTER TABLE customers ADD COLUMN is_blacklisted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE customers ADD COLUMN blacklist_reason TEXT;
ALTER TABLE installment_plans ADD COLUMN recovery_stage VARCHAR(16) NOT NULL DEFAULT 'Normal'
  CHECK (recovery_stage IN ('Normal','Follow-up','Final Notice','Legal Notice','Repossession','Settled'));
ALTER TABLE installment_plans ADD COLUMN recovery_officer_id INT REFERENCES users(id);

CREATE TABLE recovery_actions (
  id             SERIAL PRIMARY KEY,
  plan_id        INT NOT NULL REFERENCES installment_plans(id) ON DELETE CASCADE,
  customer_id    INT NOT NULL REFERENCES customers(id),
  action_type    VARCHAR(20) NOT NULL CHECK (action_type IN ('Call','SMS','WhatsApp','Visit','Promise to Pay','Final Notice','Legal Notice','Repossession','Payment','Note')),
  outcome        VARCHAR(80),
  notes          TEXT,
  promise_date   DATE,
  promise_amount NUMERIC(14,2),
  promise_status VARCHAR(8) CHECK (promise_status IN ('Open','Kept','Broken')),
  officer_id     INT REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_recovery_actions_plan ON recovery_actions (plan_id, created_at DESC);

-- Paying a promised amount marks open promises as kept (trigger)
CREATE OR REPLACE FUNCTION fn_ptp_kept() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE pid INT;
BEGIN
  IF NEW.installment_id IS NULL THEN RETURN NULL; END IF;
  SELECT plan_id INTO pid FROM installments WHERE id = NEW.installment_id;
  UPDATE recovery_actions SET promise_status = 'Kept'
   WHERE plan_id = pid AND promise_status = 'Open' AND promise_date >= NEW.received_at::date - 3;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_ptp_kept AFTER INSERT ON payments FOR EACH ROW EXECUTE FUNCTION fn_ptp_kept();

-- Customer-level recovery picture: late / very late / extra late / critical
CREATE VIEW vw_customer_recovery AS
WITH s AS (SELECT * FROM company_settings WHERE id = 1),
inst AS (
  SELECT p.id AS plan_id, k.customer_id, k.branch_id, k.booking_no, p.recovery_stage, p.recovery_officer_id, p.monthly_amount, p.status AS plan_status,
         count(*) FILTER (WHERE i.status <> 'Paid' AND i.due_date < CURRENT_DATE)                              AS overdue_count,
         coalesce(sum(i.amount - i.paid_amount) FILTER (WHERE i.status <> 'Paid' AND i.due_date < CURRENT_DATE), 0) AS overdue_amount,
         min(i.due_date) FILTER (WHERE i.status <> 'Paid' AND i.due_date < CURRENT_DATE)                       AS oldest_due,
         count(*) FILTER (WHERE i.status = 'Paid' AND i.paid_at::date > i.due_date + (SELECT grace_days FROM s)) AS paid_late_count,
         count(*) FILTER (WHERE i.status = 'Paid')                                                              AS paid_count,
         coalesce(sum(i.amount - i.paid_amount) FILTER (WHERE i.status <> 'Paid'), 0)                            AS outstanding,
         coalesce(sum((i.amount - i.paid_amount) * (CURRENT_DATE - i.due_date) * (SELECT late_fee_daily_pct FROM s) / 100)
                  FILTER (WHERE i.status <> 'Paid' AND i.due_date < CURRENT_DATE - (SELECT grace_days FROM s)), 0) AS late_charges
    FROM installment_plans p JOIN bookings k ON k.id = p.booking_id JOIN installments i ON i.plan_id = p.id
   GROUP BY p.id, k.customer_id, k.branch_id, k.booking_no
)
SELECT inst.*, c.full_name AS customer_name, c.phone, c.cnic_masked, c.is_blacklisted, c.blacklist_reason, b.name AS branch_name,
       u.full_name AS officer_name,
       coalesce(CURRENT_DATE - inst.oldest_due, 0) AS days_overdue,
       CASE WHEN inst.oldest_due IS NULL THEN 'Regular'
            WHEN CURRENT_DATE - inst.oldest_due <= 30 THEN 'Late'
            WHEN CURRENT_DATE - inst.oldest_due <= 60 THEN 'Very Late'
            WHEN CURRENT_DATE - inst.oldest_due <= 90 THEN 'Extra Late'
            ELSE 'Critical' END AS late_category,
       (SELECT max(created_at) FROM recovery_actions a WHERE a.plan_id = inst.plan_id) AS last_action_at,
       (SELECT a.action_type FROM recovery_actions a WHERE a.plan_id = inst.plan_id ORDER BY a.created_at DESC LIMIT 1) AS last_action,
       (SELECT a.promise_date FROM recovery_actions a WHERE a.plan_id = inst.plan_id AND a.promise_status = 'Open' ORDER BY a.promise_date LIMIT 1) AS open_promise_date,
       (SELECT count(*) FROM recovery_actions a WHERE a.plan_id = inst.plan_id AND a.promise_status = 'Broken') AS broken_promises,
       LEAST(100, (CASE WHEN inst.oldest_due IS NULL THEN 0 ELSE LEAST(60, (CURRENT_DATE - inst.oldest_due) / 2) END)
                  + inst.paid_late_count * 4
                  + (SELECT count(*) FROM recovery_actions a WHERE a.plan_id = inst.plan_id AND a.promise_status = 'Broken') * 10
                  + CASE WHEN c.is_blacklisted THEN 30 ELSE 0 END)::int AS risk_score
  FROM inst
  JOIN customers c ON c.id = inst.customer_id
  JOIN branches b ON b.id = inst.branch_id
  LEFT JOIN users u ON u.id = inst.recovery_officer_id;

-- ---------- Pakistan compliance: Excise registration & documents ---------
CREATE TABLE tax_slabs (
  id            SERIAL PRIMARY KEY,
  min_cc        INT NOT NULL,
  max_cc        INT NOT NULL,
  wht_filer     NUMERIC(12,2) NOT NULL,      -- advance tax u/s 231B (filer)
  wht_nonfiler  NUMERIC(12,2) NOT NULL,      -- non-filer (ATL) rate
  token_tax     NUMERIC(10,2) NOT NULL,      -- indicative annual token tax
  reg_fee_pct   NUMERIC(5,2)  NOT NULL DEFAULT 1.0,
  CHECK (max_cc >= min_cc)
);

CREATE TABLE vehicle_registrations (
  id               SERIAL PRIMARY KEY,
  booking_id       INT NOT NULL UNIQUE REFERENCES bookings(id),
  vehicle_id       INT NOT NULL REFERENCES vehicles(id),
  province         VARCHAR(12) NOT NULL CHECK (province IN ('Punjab','Sindh','ICT','KPK','Balochistan')),
  excise_office    VARCHAR(80),
  status           VARCHAR(20) NOT NULL DEFAULT 'Docs Pending'
                   CHECK (status IN ('Docs Pending','Submitted to Excise','Biometric Done','Number Issued','Plates Received','Handed Over')),
  reg_no           VARCHAR(20),
  tax_status       VARCHAR(10) NOT NULL DEFAULT 'Filer',
  withholding_tax  NUMERIC(12,2) NOT NULL DEFAULT 0,
  registration_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  token_tax        NUMERIC(12,2) NOT NULL DEFAULT 0,
  taxes_paid       BOOLEAN NOT NULL DEFAULT FALSE,
  insurance_company VARCHAR(60),
  insurance_policy VARCHAR(40),
  insurance_expiry DATE,
  tracker_company  VARCHAR(40),
  tracker_installed BOOLEAN NOT NULL DEFAULT FALSE,
  file_delivered   BOOLEAN NOT NULL DEFAULT FALSE,
  step_dates       JSONB NOT NULL DEFAULT '{}'::jsonb,
  remarks          TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_audit_vehicle_registrations AFTER INSERT OR UPDATE OR DELETE ON vehicle_registrations FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit_company_settings AFTER UPDATE ON company_settings FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit_role_features AFTER INSERT OR UPDATE OR DELETE ON role_features FOR EACH ROW EXECUTE FUNCTION fn_audit();

-- Late delivery compensation: KIBOR + spread on money held beyond the promised date
CREATE VIEW vw_delivery_compensation AS
SELECT k.id, k.booking_no, k.branch_id, b.name AS branch_name, c.full_name AS customer_name, c.phone,
       m.make, m.model, m.variant, k.status, k.booked_at, k.promised_delivery, k.amount_paid, k.net_price,
       (CURRENT_DATE - k.promised_delivery) AS days_late,
       (s.kibor_rate + s.late_delivery_spread) AS rate_pct,
       round(k.amount_paid * (s.kibor_rate + s.late_delivery_spread) / 100 * (CURRENT_DATE - k.promised_delivery) / 365.0, 0) AS compensation
  FROM bookings k
  JOIN customers c ON c.id = k.customer_id
  JOIN branches b ON b.id = k.branch_id
  JOIN vehicles v ON v.id = k.vehicle_id
  JOIN car_models m ON m.id = v.model_id
  CROSS JOIN company_settings s
 WHERE k.status IN ('Booked','Sold') AND k.promised_delivery < CURRENT_DATE;

-- "Own money" / premium hoarding watch: one phone behind several CNICs with active bookings
CREATE VIEW vw_hoarding_watch AS
SELECT c.phone, count(DISTINCT c.id) AS customers, count(k.id) AS active_bookings,
       string_agg(DISTINCT c.full_name, ', ') AS names,
       string_agg(DISTINCT k.booking_no, ', ') AS bookings,
       string_agg(DISTINCT b.name, ', ') AS branches,
       sum(k.amount_paid) AS advance_held,
       min(k.booked_at) AS first_booking
  FROM bookings k JOIN customers c ON c.id = k.customer_id JOIN branches b ON b.id = k.branch_id
 WHERE k.status IN ('Booked','Sold')
 GROUP BY c.phone
HAVING count(DISTINCT c.id) > 1;
