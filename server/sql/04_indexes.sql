-- =====================================================================
--  Smart Car Showroom MIS  ·  04_indexes.sql
--  Single-column and composite indexes on hot query paths
-- =====================================================================

-- Vehicles: the stock search  "model + branch + status"  (composite, most selective first)
CREATE INDEX idx_vehicles_model_branch_status ON vehicles (model_id, branch_id, status);
CREATE INDEX idx_vehicles_status              ON vehicles (status);
CREATE INDEX idx_vehicles_branch              ON vehicles (branch_id);
CREATE INDEX idx_vehicles_received            ON vehicles (received_at);

-- Catalogue: make + model lookups
CREATE INDEX idx_car_models_make_model ON car_models (make, model);

-- Inquiries: branch dashboards, pipeline filters, consultant workload, time-range analytics
CREATE INDEX idx_inquiries_branch_status   ON inquiries (branch_id, status);
CREATE INDEX idx_inquiries_consultant      ON inquiries (consultant_id, status);
CREATE INDEX idx_inquiries_created_at      ON inquiries (created_at);
CREATE INDEX idx_inquiries_priority_status ON inquiries (priority, status);
CREATE INDEX idx_inquiries_customer        ON inquiries (customer_id);
CREATE INDEX idx_inquiry_hist_inquiry      ON inquiry_status_history (inquiry_id);

-- Customers: phone lookup at walk-in desk
CREATE INDEX idx_customers_phone ON customers (phone);

-- Bookings
CREATE INDEX idx_bookings_branch_status ON bookings (branch_id, status);
CREATE INDEX idx_bookings_consultant    ON bookings (consultant_id);
CREATE INDEX idx_bookings_booked_at     ON bookings (booked_at);
CREATE INDEX idx_bookings_customer      ON bookings (customer_id);

-- Finance: transaction timestamps
CREATE INDEX idx_ledger_created_at      ON ledger_transactions (created_at);
CREATE INDEX idx_ledger_branch_category ON ledger_transactions (branch_id, category, created_at);
CREATE INDEX idx_payments_booking       ON payments (booking_id);
CREATE INDEX idx_payments_received_at   ON payments (received_at);
CREATE INDEX idx_installments_due       ON installments (status, due_date);
CREATE INDEX idx_expenses_branch_date   ON expenses (branch_id, expense_date);

-- Parts / workshop
CREATE INDEX idx_parts_item_type        ON parts (item_type, category);
CREATE INDEX idx_stock_mov_part_branch  ON stock_movements (part_id, branch_id, created_at);
CREATE INDEX idx_job_cards_branch_status ON job_cards (branch_id, status);
CREATE INDEX idx_job_cards_created_at   ON job_cards (created_at);
CREATE INDEX idx_job_parts_job          ON job_parts (job_card_id);

-- Workflow / audit
CREATE INDEX idx_approvals_status      ON approvals (status, request_type);
CREATE INDEX idx_alerts_unread         ON alerts (is_read, created_at DESC);
CREATE INDEX idx_audit_table_record    ON audit_log (table_name, record_id);
CREATE INDEX idx_audit_created_at      ON audit_log (created_at);
CREATE INDEX idx_messages_created_at   ON messages (created_at);
