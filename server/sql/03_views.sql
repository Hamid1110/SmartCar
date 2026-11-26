-- =====================================================================
--  Smart Car Showroom MIS  ·  03_views.sql
--  Logical abstraction, role-restricted visibility and reporting views
-- =====================================================================

-- ---------- Role-specific stock views -----------------------------------
-- Sales consultants: NO purchase cost, dealer margin or refurbishment cost
CREATE VIEW vw_sales_stock AS
SELECT v.id, v.vin, v.engine_no, v.model_id, m.make, m.model, m.variant, m.category, m.body_type, m.transmission,
       v.color, v.model_year, v.condition, v.status, v.list_price, v.mileage_km, v.inspection_score,
       v.branch_id, b.name AS branch_name, b.city, v.received_at,
       (CURRENT_DATE - v.received_at) AS days_in_stock
FROM vehicles v
JOIN car_models m ON m.id = v.model_id
JOIN branches  b ON b.id = v.branch_id;

-- Finance / admin: full cost & profitability picture
CREATE VIEW vw_finance_stock AS
SELECT s.*, v.purchase_cost, v.dealer_margin, v.refurbishment_cost,
       (v.list_price - v.purchase_cost - v.refurbishment_cost) AS expected_profit,
       round((v.list_price - v.purchase_cost - v.refurbishment_cost) / NULLIF(v.list_price, 0) * 100, 2) AS margin_pct
FROM vw_sales_stock s
JOIN vehicles v ON v.id = s.id;

-- Live stock matrix (branch × model) used by the real-time ticker
CREATE VIEW vw_live_branch_stock AS
SELECT b.id AS branch_id, b.name AS branch_name, b.city, m.id AS model_id, m.make, m.model, m.variant, m.is_popular, m.min_stock,
       count(*) FILTER (WHERE v.status = 'Available')  AS available,
       count(*) FILTER (WHERE v.status = 'Reserved')   AS reserved,
       count(*) FILTER (WHERE v.status = 'In Transit') AS in_transit,
       count(*) FILTER (WHERE v.status = 'Sold')       AS sold_pending_delivery
FROM vehicles v
JOIN branches b   ON b.id = v.branch_id
JOIN car_models m ON m.id = v.model_id
WHERE v.status IN ('Available','Reserved','In Transit','Sold') AND v.condition = 'New'
GROUP BY b.id, b.name, b.city, m.id, m.make, m.model, m.variant, m.is_popular, m.min_stock;

-- ---------- Customer privacy --------------------------------------------
CREATE VIEW vw_customers_masked AS
SELECT c.id, c.full_name, c.cnic_masked,
       regexp_replace(c.phone, '(\+92|0)(\d{3})\d{4}(\d{3})', '\1\2****\3') AS phone_masked,
       c.city, c.created_at
FROM customers c;

-- ---------- CRM pipeline (pre-joined; used by CRM grid and reports) -------
CREATE VIEW vw_inquiry_pipeline AS
SELECT i.id, i.inquiry_no, i.status, i.priority, i.inquiry_type, i.source, i.created_at, i.updated_at,
       i.first_response_at,
       round(EXTRACT(EPOCH FROM (i.first_response_at - i.created_at)) / 60.0, 1) AS response_minutes,
       i.customer_id, c.full_name AS customer_name, c.phone AS customer_phone, c.cnic_masked,
       i.branch_id, b.name AS branch_name, b.city,
       i.model_id, m.make, m.model, m.variant,
       i.consultant_id, s.full_name AS consultant_name,
       i.budget_max, i.notes
FROM inquiries i
JOIN customers c   ON c.id = i.customer_id
JOIN branches b    ON b.id = i.branch_id
LEFT JOIN car_models m  ON m.id = i.model_id
LEFT JOIN consultants s ON s.id = i.consultant_id;

-- ---------- Consultant performance --------------------------------------
CREATE VIEW vw_consultant_performance AS
SELECT s.id, s.full_name, s.branch_id, b.name AS branch_name, s.specialization, s.status,
       s.monthly_target, s.max_active_leads, s.discount_limit, s.commission_rate,
       (SELECT count(*) FROM inquiries i WHERE i.consultant_id = s.id
           AND i.status IN ('New','Contacted','Test Drive','Negotiation','Booked'))                  AS active_leads,
       (SELECT count(*) FROM inquiries i WHERE i.consultant_id = s.id)                                AS total_leads,
       (SELECT count(*) FROM bookings k WHERE k.consultant_id = s.id AND k.status <> 'Cancelled')    AS total_bookings,
       (SELECT count(*) FROM bookings k WHERE k.consultant_id = s.id AND k.status = 'Delivered')     AS delivered,
       (SELECT count(*) FROM bookings k WHERE k.consultant_id = s.id AND k.status <> 'Cancelled'
           AND k.booked_at >= date_trunc('month', now()))                                            AS bookings_this_month,
       (SELECT coalesce(sum(k.net_price), 0) FROM bookings k WHERE k.consultant_id = s.id AND k.status = 'Delivered') AS revenue,
       (SELECT coalesce(sum(round(k.net_price * s.commission_rate / 100, 2)), 0) FROM bookings k
         WHERE k.consultant_id = s.id AND k.status = 'Delivered')                                     AS commission_earned,
       (SELECT round(avg(EXTRACT(EPOCH FROM (i.first_response_at - i.created_at)) / 60.0)::numeric, 1)
          FROM inquiries i WHERE i.consultant_id = s.id AND i.first_response_at IS NOT NULL)         AS avg_response_min
FROM consultants s
JOIN branches b ON b.id = s.branch_id;

-- ---------- Stock ageing (unsold > 45 days flagged) ----------------------
CREATE VIEW vw_stock_ageing AS
SELECT v.id, v.vin, v.model_id, m.make, m.model, m.variant, v.color, v.condition, v.status, b.name AS branch_name, v.branch_id,
       v.received_at, (CURRENT_DATE - v.received_at) AS days_in_stock,
       CASE WHEN CURRENT_DATE - v.received_at <= 15 THEN '0-15 days'
            WHEN CURRENT_DATE - v.received_at <= 30 THEN '16-30 days'
            WHEN CURRENT_DATE - v.received_at <= 45 THEN '31-45 days'
            WHEN CURRENT_DATE - v.received_at <= 90 THEN '46-90 days'
            ELSE '90+ days' END AS age_bucket,
       v.list_price, v.purchase_cost
FROM vehicles v
JOIN car_models m ON m.id = v.model_id
JOIN branches b   ON b.id = v.branch_id
WHERE v.status IN ('Available','Reserved','In Transit');

-- ---------- Parts -------------------------------------------------------
CREATE VIEW vw_parts_stock AS
SELECT p.id AS part_id, p.sku, p.name, p.item_type, p.category, p.brand, p.is_oem, p.unit_cost, p.sale_price,
       ps.branch_id, b.name AS branch_name, ps.quantity, ps.min_threshold, ps.bin_location,
       (ps.quantity < ps.min_threshold) AS is_low,
       ps.quantity * p.unit_cost AS stock_value
FROM part_stock ps
JOIN parts p    ON p.id = ps.part_id
JOIN branches b ON b.id = ps.branch_id;

CREATE VIEW vw_low_stock_parts AS
SELECT * FROM vw_parts_stock WHERE is_low;

-- Issued vs consumed parts per job card
CREATE VIEW vw_parts_issue_consumption AS
SELECT j.branch_id, b.name AS branch_name, p.sku, p.name,
       sum(jp.quantity) FILTER (WHERE jp.status = 'Issued')   AS issued_open,
       sum(jp.quantity) FILTER (WHERE jp.status = 'Consumed') AS consumed,
       sum(jp.quantity) FILTER (WHERE jp.status = 'Returned') AS returned
FROM job_parts jp
JOIN job_cards j ON j.id = jp.job_card_id
JOIN parts p     ON p.id = jp.part_id
JOIN branches b  ON b.id = j.branch_id
GROUP BY j.branch_id, b.name, p.sku, p.name;

-- ---------- Workshop ----------------------------------------------------
CREATE VIEW vw_workshop_board AS
SELECT sb.id AS bay_id, sb.branch_id, b.name AS branch_name, b.city, sb.bay_no, sb.bay_type, sb.status AS bay_status,
       j.id AS job_id, j.job_no, j.service_type, j.priority, j.is_warranty, j.started_at, j.promised_at,
       j.escalation_level, (j.promised_at < now()) AS is_overdue,
       c.full_name AS customer_name, j.reg_no, m.make, m.model,
       mc.full_name AS mechanic_name
FROM service_bays sb
JOIN branches b ON b.id = sb.branch_id
LEFT JOIN job_cards j   ON j.bay_id = sb.id AND j.status = 'In Progress'
LEFT JOIN customers c   ON c.id = j.customer_id
LEFT JOIN car_models m  ON m.id = j.model_id
LEFT JOIN mechanics mc  ON mc.id = j.mechanic_id;

CREATE VIEW vw_workshop_load AS
SELECT b.id AS branch_id, b.name AS branch_name, b.city,
       count(DISTINCT sb.id)                                           AS total_bays,
       count(DISTINCT sb.id) FILTER (WHERE sb.status = 'Occupied')     AS occupied,
       count(DISTINCT sb.id) FILTER (WHERE sb.status = 'Free')         AS free,
       count(DISTINCT sb.id) FILTER (WHERE sb.status = 'Maintenance')  AS maintenance,
       (SELECT count(*) FROM job_cards j WHERE j.branch_id = b.id AND j.status = 'Queued')  AS queued,
       (SELECT count(*) FROM job_cards j WHERE j.branch_id = b.id AND j.status IN ('Queued','In Progress') AND j.promised_at < now()) AS overdue,
       (SELECT count(*) FROM mechanics mc WHERE mc.branch_id = b.id AND mc.status = 'Available') AS mechanics_free,
       round(((count(DISTINCT sb.id) FILTER (WHERE sb.status = 'Occupied'))
              + (SELECT count(*) FROM job_cards j WHERE j.branch_id = b.id AND j.status = 'Queued'))::numeric
             / NULLIF(count(DISTINCT sb.id) FILTER (WHERE sb.status <> 'Maintenance'), 0) * 100, 0) AS load_pct
FROM branches b
JOIN service_bays sb ON sb.branch_id = b.id
WHERE b.has_workshop
GROUP BY b.id, b.name, b.city;

-- ---------- Recovery / installments -------------------------------------
CREATE VIEW vw_installment_aging AS
SELECT i.id, i.plan_id, i.seq_no, i.due_date, i.amount, i.paid_amount, (i.amount - i.paid_amount) AS balance, i.status,
       p.financier, p.booking_id, k.booking_no, k.branch_id, br.name AS branch_name,
       c.id AS customer_id, c.full_name AS customer_name, c.phone,
       (CURRENT_DATE - i.due_date) AS days_overdue,
       CASE WHEN i.due_date > CURRENT_DATE + 3 THEN 'Upcoming'
            WHEN i.due_date > CURRENT_DATE THEN 'Due in 3 days'
            WHEN i.due_date = CURRENT_DATE THEN 'Due Today'
            WHEN CURRENT_DATE - i.due_date <= 30 THEN '1-30 Days'
            WHEN CURRENT_DATE - i.due_date <= 60 THEN '31-60 Days'
            ELSE '60+ Days' END AS bucket
FROM installments i
JOIN installment_plans p ON p.id = i.plan_id
JOIN bookings k  ON k.id = p.booking_id
JOIN customers c ON c.id = k.customer_id
JOIN branches br ON br.id = k.branch_id
WHERE i.status <> 'Paid';

-- ---------- Finance -----------------------------------------------------
CREATE VIEW vw_financial_summary AS
SELECT date_trunc('month', l.created_at)::date AS month, l.branch_id, b.name AS branch_name, l.category, l.direction,
       count(*) AS txn_count, sum(l.amount) AS total
FROM ledger_transactions l
JOIN branches b ON b.id = l.branch_id
GROUP BY 1, 2, 3, 4, 5;

CREATE VIEW vw_branch_budget_status AS
SELECT bb.id, bb.branch_id, b.name AS branch_name, bb.month, bb.amount AS budget,
       coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.branch_id = bb.branch_id AND e.status = 'Approved'
                   AND e.category <> 'Manufacturer Procurement'
                   AND e.expense_date >= bb.month AND e.expense_date < bb.month + interval '1 month'), 0) AS spent
FROM branch_budgets bb
JOIN branches b ON b.id = bb.branch_id;

-- ---------- Approvals report ----------------------------------------------
CREATE VIEW vw_approval_report AS
SELECT a.id, a.request_no, a.request_type, a.status, a.amount, a.reason, a.details, a.ref_type, a.ref_id,
       a.branch_id, b.name AS branch_name,
       a.requested_by, ru.full_name AS requested_by_name, a.requested_at,
       a.decided_by, du.full_name AS decided_by_name, a.decided_at, a.decision_note,
       round(EXTRACT(EPOCH FROM (coalesce(a.decided_at, now()) - a.requested_at)) / 3600.0, 1) AS hours_open
FROM approvals a
LEFT JOIN branches b ON b.id = a.branch_id
LEFT JOIN users ru   ON ru.id = a.requested_by
LEFT JOIN users du   ON du.id = a.decided_by;

-- ---------- Branch KPI view (dashboard cards) ----------------------------
CREATE VIEW vw_branch_kpis AS
SELECT b.id AS branch_id, b.name AS branch_name, b.city,
       (SELECT count(*) FROM inquiries i WHERE i.branch_id = b.id AND i.created_at >= CURRENT_DATE)                     AS inquiries_today,
       (SELECT count(*) FROM inquiries i WHERE i.branch_id = b.id AND i.status = 'New')                                  AS new_leads,
       (SELECT count(*) FROM inquiries i WHERE i.branch_id = b.id AND i.priority = 'Hot'
           AND i.status IN ('New','Contacted','Test Drive','Negotiation'))                                              AS hot_leads,
       (SELECT count(*) FROM bookings k WHERE k.branch_id = b.id AND k.status IN ('Booked','Sold'))                     AS active_bookings,
       (SELECT count(*) FROM vehicles v WHERE v.branch_id = b.id AND v.status = 'Available')                            AS available_vehicles,
       (SELECT count(*) FROM service_bays sb WHERE sb.branch_id = b.id AND sb.status = 'Free')                          AS free_bays,
       (SELECT count(*) FROM job_cards j WHERE j.branch_id = b.id AND j.status IN ('Queued','In Progress'))             AS open_jobs,
       (SELECT coalesce(sum(l.amount), 0) FROM ledger_transactions l WHERE l.branch_id = b.id AND l.direction = 'In'
           AND l.created_at >= date_trunc('month', now()))                                                              AS revenue_mtd,
       (SELECT coalesce(sum(l.amount), 0) FROM ledger_transactions l WHERE l.branch_id = b.id AND l.direction = 'Out'
           AND l.created_at >= date_trunc('month', now()))                                                              AS outflow_mtd
FROM branches b
WHERE b.has_showroom;

-- ---------- Materialised sales cube (used in views-vs-tables benchmark) ---
CREATE MATERIALIZED VIEW mv_monthly_sales AS
SELECT date_trunc('month', k.booked_at)::date AS month, k.branch_id, m.make, m.model,
       count(*) AS bookings,
       count(*) FILTER (WHERE k.status = 'Delivered') AS delivered,
       sum(k.net_price) AS booking_value
FROM bookings k
JOIN vehicles v   ON v.id = k.vehicle_id
JOIN car_models m ON m.id = v.model_id
WHERE k.status <> 'Cancelled'
GROUP BY 1, 2, 3, 4;
