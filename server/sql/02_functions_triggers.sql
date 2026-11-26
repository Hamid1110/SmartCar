-- =====================================================================
--  Smart Car Showroom MIS  ·  02_functions_triggers.sql
--  Database-level automation: business rules, stock propagation,
--  status lifecycles, financial posting and auditing.
-- =====================================================================

-- ---------- Document number sequences -----------------------------------
CREATE SEQUENCE seq_inq; CREATE SEQUENCE seq_bk;  CREATE SEQUENCE seq_rcp; CREATE SEQUENCE seq_inv;
CREATE SEQUENCE seq_txn; CREATE SEQUENCE seq_jc;  CREATE SEQUENCE seq_trf; CREATE SEQUENCE seq_po;
CREATE SEQUENCE seq_apr; CREATE SEQUENCE seq_exp; CREATE SEQUENCE seq_ti;

-- Session context helpers (set per transaction by the API with set_config)
CREATE OR REPLACE FUNCTION fn_app_user() RETURNS INT LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::int $$;

CREATE OR REPLACE FUNCTION fn_is_seeding() RETURNS BOOLEAN LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.seeding', true), '') = 'on' $$;

CREATE OR REPLACE FUNCTION fn_doc_no(p_prefix TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
  RETURN upper(p_prefix) || '-' || lpad(nextval(('seq_' || lower(p_prefix))::regclass)::text, 6, '0');
END $$;

CREATE OR REPLACE FUNCTION fn_raise_alert(p_type TEXT, p_sev TEXT, p_title TEXT, p_msg TEXT,
                                          p_branch INT, p_ref_type TEXT, p_ref_id INT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  -- de-duplicate: same unread alert for same object within 12 hours
  IF EXISTS (SELECT 1 FROM alerts WHERE alert_type = p_type AND ref_type IS NOT DISTINCT FROM p_ref_type
             AND ref_id IS NOT DISTINCT FROM p_ref_id AND branch_id IS NOT DISTINCT FROM p_branch
             AND NOT is_read AND created_at > now() - interval '12 hours') THEN
    RETURN;
  END IF;
  INSERT INTO alerts(alert_type, severity, title, message, branch_id, ref_type, ref_id)
  VALUES (p_type, p_sev, p_title, p_msg, p_branch, p_ref_type, p_ref_id);
END $$;

-- =====================================================================
--  1. Generic audit trail (INSERT / UPDATE / DELETE with old vs new JSON)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_audit() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE o JSONB; n JSONB; ch TEXT[]; rid TEXT;
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD) - 'password_hash' - 'logo_data'; END IF;
  IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW) - 'password_hash' - 'logo_data'; END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(key) INTO ch FROM jsonb_each(n) WHERE n -> key IS DISTINCT FROM o -> key AND key NOT IN ('updated_at','last_login_at','failed_attempts');
    IF ch IS NULL THEN RETURN NULL; END IF;
  END IF;
  rid := coalesce(n ->> 'id', o ->> 'id',
                  (coalesce(n, o) ->> 'part_id') || ':' || (coalesce(n, o) ->> 'branch_id'),
                  (coalesce(n, o) ->> 'role_id') || ':' || (coalesce(n, o) ->> 'module'));
  INSERT INTO audit_log(table_name, record_id, action, old_data, new_data, changed_fields, user_id)
  VALUES (TG_TABLE_NAME, rid, TG_OP, o, n, ch, fn_app_user());
  RETURN NULL;
END $$;

-- =====================================================================
--  2. Vehicle lifecycle guard  Available → Reserved → Sold → Delivered
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_vehicle_status_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IS NOT DISTINCT FROM OLD.status OR fn_is_seeding() THEN RETURN NEW; END IF;

  IF NOT (   (OLD.status = 'Available'  AND NEW.status IN ('Reserved','In Transit'))
          OR (OLD.status = 'In Transit' AND NEW.status IN ('Available','Reserved'))
          OR (OLD.status = 'Reserved'   AND NEW.status IN ('Available','Sold','In Transit'))
          OR (OLD.status = 'Sold'       AND NEW.status = 'Delivered')) THEN
    RAISE EXCEPTION 'Illegal vehicle status change % → % for VIN %', OLD.status, NEW.status, OLD.vin
      USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status = 'Sold' AND NOT EXISTS (SELECT 1 FROM bookings WHERE vehicle_id = NEW.id AND status IN ('Booked','Sold')) THEN
    RAISE EXCEPTION 'VIN % cannot be sold without an active booking', NEW.vin USING ERRCODE = 'P0001';
  END IF;

  CASE NEW.status
    WHEN 'Reserved'  THEN NEW.reserved_at := coalesce(NEW.reserved_at, now());
    WHEN 'Available' THEN NEW.reserved_at := NULL;
    WHEN 'Sold'      THEN NEW.sold_at := now();
    WHEN 'Delivered' THEN NEW.delivered_at := now();
    ELSE NULL;
  END CASE;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_vehicle_status_guard BEFORE UPDATE ON vehicles
FOR EACH ROW EXECUTE FUNCTION fn_vehicle_status_guard();

-- Low stock warning for popular models when a unit leaves "Available"
CREATE OR REPLACE FUNCTION fn_vehicle_low_stock() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE cnt INT; m car_models%ROWTYPE; b TEXT;
BEGIN
  IF fn_is_seeding() OR OLD.status <> 'Available' OR NEW.status = 'Available' THEN RETURN NULL; END IF;
  SELECT * INTO m FROM car_models WHERE id = NEW.model_id;
  SELECT count(*) INTO cnt FROM vehicles WHERE model_id = NEW.model_id AND branch_id = OLD.branch_id
     AND status = 'Available' AND condition = 'New';
  IF m.is_popular AND cnt < m.min_stock THEN
    SELECT name INTO b FROM branches WHERE id = OLD.branch_id;
    PERFORM fn_raise_alert('Low Vehicle Stock', CASE WHEN cnt = 0 THEN 'Critical' ELSE 'Warning' END,
      format('%s %s %s: only %s left at %s', m.make, m.model, m.variant, cnt, b),
      format('Popular model below minimum stock of %s units. Consider an inter-branch transfer or manufacturer order.', m.min_stock),
      OLD.branch_id, 'model', m.id);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_vehicle_low_stock AFTER UPDATE OF status ON vehicles
FOR EACH ROW EXECUTE FUNCTION fn_vehicle_low_stock();

-- =====================================================================
--  3. Bookings: prevent double booking, propagate vehicle/inquiry status
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_booking_validate() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v vehicles%ROWTYPE;
BEGIN
  IF fn_is_seeding() THEN RETURN NEW; END IF;
  -- Row-level lock on the chassis: concurrent bookings of the same VIN serialize here
  SELECT * INTO v FROM vehicles WHERE id = NEW.vehicle_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle % does not exist', NEW.vehicle_id USING ERRCODE = 'P0001'; END IF;
  IF v.status <> 'Available' THEN
    RAISE EXCEPTION 'Chassis % is already % — it cannot be booked again', v.vin, v.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.price IS NULL THEN NEW.price := v.list_price; END IF;
  NEW.booked_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER trg_booking_validate BEFORE INSERT ON bookings
FOR EACH ROW EXECUTE FUNCTION fn_booking_validate();

CREATE OR REPLACE FUNCTION fn_booking_after_insert() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;
  UPDATE vehicles SET status = 'Reserved' WHERE id = NEW.vehicle_id;
  IF NEW.inquiry_id IS NOT NULL THEN
    UPDATE inquiries SET status = 'Booked' WHERE id = NEW.inquiry_id AND status NOT IN ('Booked','Delivered');
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_booking_reserve_vehicle AFTER INSERT ON bookings
FOR EACH ROW EXECUTE FUNCTION fn_booking_after_insert();

CREATE OR REPLACE FUNCTION fn_booking_status_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE net NUMERIC; dp NUMERIC;
BEGIN
  IF fn_is_seeding() OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NOT (   (OLD.status = 'Booked' AND NEW.status IN ('Sold','Cancelled'))
          OR (OLD.status = 'Sold'   AND NEW.status = 'Delivered')) THEN
    RAISE EXCEPTION 'Illegal booking status change % → %', OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'Sold' THEN
    IF NEW.discount_status = 'Pending' THEN
      RAISE EXCEPTION 'Discount approval is still pending for booking %', NEW.booking_no USING ERRCODE = 'P0001';
    END IF;
    net := NEW.price - NEW.discount - NEW.trade_in_credit;   -- generated column not yet computed in BEFORE trigger
    IF NEW.payment_mode = 'Installments' THEN
      SELECT down_payment INTO dp FROM installment_plans WHERE booking_id = NEW.id;
      IF dp IS NULL THEN RAISE EXCEPTION 'Create an installment plan before completing the sale' USING ERRCODE = 'P0001'; END IF;
      IF NEW.amount_paid < dp THEN
        RAISE EXCEPTION 'Down payment incomplete: paid PKR %, required PKR %', NEW.amount_paid, dp USING ERRCODE = 'P0001';
      END IF;
    ELSIF NEW.amount_paid < net THEN
      RAISE EXCEPTION 'Outstanding balance of PKR % must be cleared before sale', net - NEW.amount_paid USING ERRCODE = 'P0001';
    END IF;
    NEW.sold_at := now();
  ELSIF NEW.status = 'Delivered' THEN
    NEW.delivered_at := now();
  ELSIF NEW.status = 'Cancelled' THEN
    NEW.cancelled_at := now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_booking_status_guard BEFORE UPDATE ON bookings
FOR EACH ROW EXECUTE FUNCTION fn_booking_status_guard();

CREATE OR REPLACE FUNCTION fn_booking_status_propagate() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE rate NUMERIC; vs TEXT;
BEGIN
  IF fn_is_seeding() OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  IF NEW.status = 'Sold' THEN
    UPDATE vehicles SET status = 'Sold' WHERE id = NEW.vehicle_id;
  ELSIF NEW.status = 'Delivered' THEN
    UPDATE vehicles SET status = 'Delivered' WHERE id = NEW.vehicle_id;
    IF NEW.inquiry_id IS NOT NULL THEN
      UPDATE inquiries SET status = 'Delivered' WHERE id = NEW.inquiry_id;
    END IF;
    -- consultant commission is earned only on delivery
    SELECT commission_rate INTO rate FROM consultants WHERE id = NEW.consultant_id;
    IF rate IS NOT NULL AND rate > 0 THEN
      INSERT INTO ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by)
      VALUES (fn_doc_no('TXN'), NEW.branch_id, 'Commission', 'Out', round(NEW.net_price * rate / 100, 2),
              'booking', NEW.id, 'Consultant commission · ' || NEW.booking_no, fn_app_user());
    END IF;
  ELSIF NEW.status = 'Cancelled' THEN
    SELECT status INTO vs FROM vehicles WHERE id = NEW.vehicle_id;
    IF vs = 'Reserved' THEN UPDATE vehicles SET status = 'Available' WHERE id = NEW.vehicle_id; END IF;
    IF NEW.inquiry_id IS NOT NULL THEN
      UPDATE inquiries SET status = 'Lost', lost_reason = coalesce(NEW.cancel_reason, 'Booking cancelled') WHERE id = NEW.inquiry_id;
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_booking_status_propagate AFTER UPDATE OF status ON bookings
FOR EACH ROW EXECUTE FUNCTION fn_booking_status_propagate();

-- =====================================================================
--  4. Inquiries: status history, response time, consultant workload
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_refresh_consultant_status(p_cid INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE active INT; cap INT;
BEGIN
  IF p_cid IS NULL THEN RETURN; END IF;
  SELECT count(*) INTO active FROM inquiries WHERE consultant_id = p_cid
     AND status IN ('New','Contacted','Test Drive','Negotiation','Booked');
  SELECT max_active_leads INTO cap FROM consultants WHERE id = p_cid;
  UPDATE consultants SET status = CASE
      WHEN status = 'Off Duty' THEN 'Off Duty'
      WHEN active >= cap THEN 'Busy'
      WHEN active = 0 THEN 'Available'
      ELSE 'Assigned' END
  WHERE id = p_cid;
END $$;

CREATE OR REPLACE FUNCTION fn_inquiry_before_update() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF fn_is_seeding() OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF OLD.status = 'Delivered' THEN
    RAISE EXCEPTION 'Inquiry % is already delivered and closed', OLD.inquiry_no USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'Booked' AND NOT EXISTS (SELECT 1 FROM bookings WHERE inquiry_id = NEW.id AND status IN ('Booked','Sold')) THEN
    RAISE EXCEPTION 'An inquiry becomes Booked only through a paid booking (PBO)' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'Delivered' AND NEW.inquiry_type <> 'Service'
     AND NOT EXISTS (SELECT 1 FROM bookings WHERE inquiry_id = NEW.id AND status = 'Delivered') THEN
    RAISE EXCEPTION 'Mark the booking as delivered first' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'New' AND NEW.first_response_at IS NULL THEN NEW.first_response_at := now(); END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_inquiry_before_update BEFORE UPDATE ON inquiries
FOR EACH ROW EXECUTE FUNCTION fn_inquiry_before_update();

CREATE OR REPLACE FUNCTION fn_inquiry_after_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO inquiry_status_history(inquiry_id, from_status, to_status, changed_by, note)
    VALUES (NEW.id, NULL, NEW.status, fn_app_user(), 'Inquiry received via ' || NEW.source);
    PERFORM fn_refresh_consultant_status(NEW.consultant_id);
    RETURN NULL;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO inquiry_status_history(inquiry_id, from_status, to_status, changed_by)
    VALUES (NEW.id, OLD.status, NEW.status, fn_app_user());
    UPDATE lead_assignments SET
        status    = CASE WHEN NEW.status IN ('Delivered','Lost') THEN 'Completed'
                         WHEN NEW.status IN ('Test Drive','Negotiation','Booked') THEN 'Busy' ELSE status END,
        closed_at = CASE WHEN NEW.status IN ('Delivered','Lost') THEN now() ELSE closed_at END
    WHERE inquiry_id = NEW.id AND consultant_id = NEW.consultant_id AND status IN ('Assigned','Busy');
  END IF;

  IF NEW.consultant_id IS DISTINCT FROM OLD.consultant_id THEN
    UPDATE lead_assignments SET status = 'Released', closed_at = now()
     WHERE inquiry_id = NEW.id AND consultant_id = OLD.consultant_id AND status IN ('Assigned','Busy');
    PERFORM fn_refresh_consultant_status(OLD.consultant_id);
  END IF;
  PERFORM fn_refresh_consultant_status(NEW.consultant_id);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_inquiry_after_change AFTER INSERT OR UPDATE OF status, consultant_id ON inquiries
FOR EACH ROW EXECUTE FUNCTION fn_inquiry_after_change();

-- =====================================================================
--  5. Payments → booking balance, installments, ledger (finance posting)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_payment_post() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE cat TEXT; pid INT;
BEGIN
  IF NEW.booking_id IS NOT NULL THEN
    UPDATE bookings SET amount_paid = amount_paid + NEW.amount WHERE id = NEW.booking_id;
  END IF;
  IF NEW.installment_id IS NOT NULL THEN
    UPDATE installments SET paid_amount = paid_amount + NEW.amount,
           status  = CASE WHEN paid_amount + NEW.amount >= amount THEN 'Paid' ELSE 'Partial' END,
           paid_at = NEW.received_at
     WHERE id = NEW.installment_id RETURNING plan_id INTO pid;
    IF NOT EXISTS (SELECT 1 FROM installments WHERE plan_id = pid AND status <> 'Paid') THEN
      UPDATE installment_plans SET status = 'Completed' WHERE id = pid;
    END IF;
  END IF;
  cat := CASE NEW.purpose WHEN 'Booking Advance' THEN 'Advance' WHEN 'Installment' THEN 'Installment'
                          WHEN 'Lease Disbursement' THEN 'Lease' WHEN 'Service' THEN 'Service' ELSE 'Sale' END;
  INSERT INTO ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by, created_at)
  VALUES (fn_doc_no('TXN'), NEW.branch_id, cat, 'In', NEW.amount, 'payment', NEW.id,
          NEW.purpose || ' · receipt ' || NEW.receipt_no || ' · ' || NEW.method, NEW.received_by, NEW.received_at);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_payment_post AFTER INSERT ON payments
FOR EACH ROW EXECUTE FUNCTION fn_payment_post();

-- Posted money is immutable: corrections only through Refund / credit entries
CREATE OR REPLACE FUNCTION fn_block_mutation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% records are immutable once posted — issue a refund / credit note instead', TG_TABLE_NAME
    USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER trg_ledger_immutable  BEFORE UPDATE OR DELETE ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION fn_block_mutation();
CREATE TRIGGER trg_payment_immutable BEFORE UPDATE OR DELETE ON payments            FOR EACH ROW EXECUTE FUNCTION fn_block_mutation();

-- Installment schedule generated automatically when a plan is created
CREATE OR REPLACE FUNCTION fn_generate_installments() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO installments(plan_id, seq_no, due_date, amount)
  SELECT NEW.id, g, (NEW.start_date + make_interval(months => g - 1))::date,
         CASE WHEN g = NEW.tenure_months
              THEN round(NEW.financed_amount * (1 + NEW.markup_rate / 100), 2) - NEW.monthly_amount * (NEW.tenure_months - 1)
              ELSE NEW.monthly_amount END
  FROM generate_series(1, NEW.tenure_months) g;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_generate_installments AFTER INSERT ON installment_plans
FOR EACH ROW EXECUTE FUNCTION fn_generate_installments();

-- =====================================================================
--  6. Expenses → ledger + branch budget guardrail (85 %)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_expense_post() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE spent NUMERIC; bud branch_budgets%ROWTYPE; bname TEXT;
BEGIN
  IF NEW.status <> 'Approved' OR (TG_OP = 'UPDATE' AND OLD.status = 'Approved') THEN RETURN NULL; END IF;

  INSERT INTO ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by, created_at)
  VALUES (fn_doc_no('TXN'), NEW.branch_id,
          CASE NEW.category WHEN 'Manufacturer Procurement' THEN 'Procurement' WHEN 'Staff Commissions' THEN 'Commission' ELSE 'Expense' END,
          'Out', NEW.amount, 'expense', NEW.id, NEW.category || ' · ' || coalesce(NEW.vendor, '') || ' · ' || NEW.expense_no,
          coalesce(NEW.approved_by, NEW.created_by),
          CASE WHEN NEW.expense_date = CURRENT_DATE THEN now() ELSE NEW.expense_date::timestamptz + interval '12 hours' END);

  IF fn_is_seeding() THEN RETURN NULL; END IF;
  SELECT * INTO bud FROM branch_budgets WHERE branch_id = NEW.branch_id AND month = date_trunc('month', NEW.expense_date)::date;
  IF FOUND AND bud.amount > 0 THEN
    SELECT coalesce(sum(amount), 0) INTO spent FROM expenses
     WHERE branch_id = NEW.branch_id AND status = 'Approved'
       AND category NOT IN ('Manufacturer Procurement')
       AND expense_date >= bud.month AND expense_date < bud.month + interval '1 month';
    IF spent >= bud.amount * 0.85 THEN
      SELECT name INTO bname FROM branches WHERE id = NEW.branch_id;
      PERFORM fn_raise_alert('Budget', CASE WHEN spent >= bud.amount THEN 'Critical' ELSE 'Warning' END,
        format('%s has used %s%% of its monthly budget', bname, round(spent / bud.amount * 100)),
        format('Spent PKR %s of PKR %s for %s', to_char(spent, 'FM999,999,999,990'), to_char(bud.amount, 'FM999,999,999,990'), to_char(bud.month, 'Mon YYYY')),
        NEW.branch_id, 'budget', bud.id);
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_expense_post AFTER INSERT OR UPDATE OF status ON expenses
FOR EACH ROW EXECUTE FUNCTION fn_expense_post();

-- =====================================================================
--  7. Parts: anti-pilferage stock guard, low-stock alerts
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_parts_stock_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE delta INT; cur INT; js TEXT; jb INT; psku TEXT;
BEGIN
  IF fn_is_seeding() THEN RETURN NEW; END IF;   -- historical movements imported as-is
  delta := CASE WHEN NEW.movement_type IN ('Receive','Return','Transfer In') THEN abs(NEW.quantity)
                WHEN NEW.movement_type IN ('Issue','Transfer Out','Sale')     THEN -abs(NEW.quantity)
                ELSE NEW.quantity END;

  IF NEW.movement_type = 'Issue' THEN
    IF NEW.job_card_id IS NULL THEN
      RAISE EXCEPTION 'Spare parts can only be issued against an active Job Card' USING ERRCODE = 'P0001';
    END IF;
    SELECT status, branch_id INTO js, jb FROM job_cards WHERE id = NEW.job_card_id;
    IF js NOT IN ('Queued','In Progress') THEN
      RAISE EXCEPTION 'Job card is % — parts cannot be issued', js USING ERRCODE = 'P0001';
    END IF;
    IF jb <> NEW.branch_id THEN
      RAISE EXCEPTION 'Parts must be issued from the job card''s own branch store' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO part_stock(part_id, branch_id, quantity) VALUES (NEW.part_id, NEW.branch_id, 0)
  ON CONFLICT (part_id, branch_id) DO NOTHING;
  SELECT quantity INTO cur FROM part_stock WHERE part_id = NEW.part_id AND branch_id = NEW.branch_id FOR UPDATE;

  IF cur + delta < 0 THEN
    SELECT sku INTO psku FROM parts WHERE id = NEW.part_id;
    RAISE EXCEPTION 'Insufficient stock for % — available %, requested %', psku, cur, abs(delta) USING ERRCODE = 'P0001';
  END IF;

  UPDATE part_stock SET quantity = cur + delta, updated_at = now()
   WHERE part_id = NEW.part_id AND branch_id = NEW.branch_id;
  NEW.balance_after := cur + delta;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_parts_stock_guard BEFORE INSERT ON stock_movements
FOR EACH ROW EXECUTE FUNCTION fn_parts_stock_guard();

CREATE OR REPLACE FUNCTION fn_part_low_stock() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE p parts%ROWTYPE; b TEXT;
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;
  IF NEW.quantity < NEW.min_threshold AND OLD.quantity >= OLD.min_threshold THEN
    SELECT * INTO p FROM parts WHERE id = NEW.part_id;
    SELECT name INTO b FROM branches WHERE id = NEW.branch_id;
    PERFORM fn_raise_alert('Low Stock', CASE WHEN NEW.quantity = 0 THEN 'Critical' ELSE 'Warning' END,
      format('%s (%s) low at %s', p.name, p.sku, b),
      format('Only %s left — minimum threshold is %s.', NEW.quantity, NEW.min_threshold),
      NEW.branch_id, 'part', NEW.part_id);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_part_low_stock AFTER UPDATE OF quantity ON part_stock
FOR EACH ROW EXECUTE FUNCTION fn_part_low_stock();

-- Issuing parts to a job card → stock movement + job parts total
CREATE OR REPLACE FUNCTION fn_job_parts_issue() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE jb INT;
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;
  SELECT branch_id INTO jb FROM job_cards WHERE id = NEW.job_card_id;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO stock_movements(part_id, branch_id, movement_type, quantity, job_card_id, reference, created_by)
    VALUES (NEW.part_id, jb, 'Issue', NEW.quantity, NEW.job_card_id, 'Job card issue', NEW.issued_by);
    UPDATE job_cards SET parts_amount = parts_amount + NEW.quantity * NEW.unit_price WHERE id = NEW.job_card_id;
  ELSIF NEW.status = 'Returned' AND OLD.status = 'Issued' THEN
    INSERT INTO stock_movements(part_id, branch_id, movement_type, quantity, job_card_id, reference, created_by)
    VALUES (NEW.part_id, jb, 'Return', NEW.quantity, NEW.job_card_id, 'Returned from job card', fn_app_user());
    UPDATE job_cards SET parts_amount = parts_amount - NEW.quantity * NEW.unit_price WHERE id = NEW.job_card_id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_job_parts_issue AFTER INSERT OR UPDATE OF status ON job_parts
FOR EACH ROW EXECUTE FUNCTION fn_job_parts_issue();

-- =====================================================================
--  8. Workshop: job lifecycle, bay/mechanic status, automatic assignment
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_assign_queued_jobs(p_branch INT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE j RECORD; b INT; m INT; n INT := 0; want_bay TEXT; want_skill TEXT;
BEGIN
  LOOP
    SELECT id, service_type INTO j FROM job_cards
     WHERE branch_id = p_branch AND status = 'Queued'
     ORDER BY (priority = 'Urgent') DESC, is_warranty DESC, created_at
     LIMIT 1 FOR UPDATE SKIP LOCKED;
    EXIT WHEN NOT FOUND;

    want_bay   := CASE j.service_type WHEN 'Body & Paint' THEN 'Body & Paint' WHEN 'Electrical' THEN 'Diagnostics'
                                      WHEN 'Periodic Service' THEN 'Express' ELSE 'General' END;
    want_skill := CASE j.service_type WHEN 'Body & Paint' THEN 'Body & Paint' WHEN 'Electrical' THEN 'Electrical'
                                      WHEN 'General Repair' THEN 'Engine' WHEN 'Warranty Repair' THEN 'Engine' ELSE 'General' END;

    SELECT id INTO b FROM service_bays WHERE branch_id = p_branch AND status = 'Free'
     ORDER BY (bay_type = want_bay) DESC, bay_no LIMIT 1 FOR UPDATE SKIP LOCKED;
    EXIT WHEN NOT FOUND;
    SELECT id INTO m FROM mechanics WHERE branch_id = p_branch AND status = 'Available'
     ORDER BY (skill = want_skill) DESC, id LIMIT 1 FOR UPDATE SKIP LOCKED;
    EXIT WHEN NOT FOUND;

    UPDATE job_cards SET bay_id = b, mechanic_id = m, status = 'In Progress' WHERE id = j.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION fn_job_card_lifecycle() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.service_type = 'Warranty Repair' THEN NEW.is_warranty := TRUE; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.promised_at IS NULL THEN
      NEW.promised_at := NEW.created_at + CASE WHEN NEW.priority = 'Urgent' THEN interval '4 hours'
                                               WHEN NEW.service_type = 'Periodic Service' THEN interval '6 hours'
                                               WHEN NEW.service_type = 'Body & Paint' THEN interval '72 hours'
                                               ELSE interval '24 hours' END;
    END IF;
    RETURN NEW;
  END IF;
  IF fn_is_seeding() OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NOT (   (OLD.status = 'Queued'      AND NEW.status IN ('In Progress','Cancelled'))
          OR (OLD.status = 'In Progress' AND NEW.status IN ('Completed','Cancelled','Queued'))
          OR (OLD.status = 'Completed'   AND NEW.status = 'Delivered')) THEN
    RAISE EXCEPTION 'Illegal job status change % → %', OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  CASE NEW.status
    WHEN 'In Progress' THEN
      IF NEW.bay_id IS NULL OR NEW.mechanic_id IS NULL THEN
        RAISE EXCEPTION 'A bay and a mechanic are required to start the job' USING ERRCODE = 'P0001';
      END IF;
      NEW.started_at := coalesce(NEW.started_at, now());
    WHEN 'Completed' THEN NEW.completed_at := now();
    WHEN 'Delivered' THEN NEW.delivered_at := now();
    WHEN 'Queued'    THEN NEW.bay_id := NULL; NEW.mechanic_id := NULL;
    ELSE NULL;
  END CASE;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_job_card_lifecycle BEFORE INSERT OR UPDATE ON job_cards
FOR EACH ROW EXECUTE FUNCTION fn_job_card_lifecycle();

CREATE OR REPLACE FUNCTION fn_job_card_resources() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;

  IF NEW.status = 'In Progress' AND (TG_OP = 'INSERT' OR OLD.status <> 'In Progress') THEN
    UPDATE service_bays SET status = 'Occupied' WHERE id = NEW.bay_id;
    UPDATE mechanics    SET status = 'Busy'     WHERE id = NEW.mechanic_id;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'In Progress' AND NEW.status <> 'In Progress' THEN
    UPDATE service_bays SET status = 'Free' WHERE id = OLD.bay_id AND status = 'Occupied';
    UPDATE mechanics SET status = 'Available' WHERE id = OLD.mechanic_id AND status = 'Busy'
       AND NOT EXISTS (SELECT 1 FROM job_cards WHERE mechanic_id = OLD.mechanic_id AND status = 'In Progress' AND id <> NEW.id);
    IF NEW.status = 'Completed' THEN
      UPDATE job_parts SET status = 'Consumed' WHERE job_card_id = NEW.id AND status = 'Issued';
    END IF;
    PERFORM fn_assign_queued_jobs(NEW.branch_id);     -- freed bay picks next job automatically
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.priority = 'Urgent' THEN
      PERFORM fn_raise_alert('Urgent Job', 'Warning', 'Urgent job ' || NEW.job_no || ' received',
        coalesce(NEW.complaint, NEW.service_type), NEW.branch_id, 'job', NEW.id);
    END IF;
    IF NEW.status = 'Queued' THEN PERFORM fn_assign_queued_jobs(NEW.branch_id); END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_job_card_resources AFTER INSERT OR UPDATE OF status ON job_cards
FOR EACH ROW EXECUTE FUNCTION fn_job_card_resources();

CREATE OR REPLACE FUNCTION fn_bay_freed() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NOT fn_is_seeding() AND OLD.status = 'Maintenance' AND NEW.status = 'Free' THEN
    PERFORM fn_assign_queued_jobs(NEW.branch_id);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_bay_freed AFTER UPDATE OF status ON service_bays
FOR EACH ROW EXECUTE FUNCTION fn_bay_freed();

-- =====================================================================
--  9. Inter-branch vehicle transfers
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_transfer_validate() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v vehicles%ROWTYPE;
BEGIN
  IF fn_is_seeding() THEN RETURN NEW; END IF;
  SELECT * INTO v FROM vehicles WHERE id = NEW.vehicle_id FOR UPDATE;
  IF v.status NOT IN ('Available','Reserved') THEN
    RAISE EXCEPTION 'VIN % is % and cannot be transferred', v.vin, v.status USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM vehicle_transfers WHERE vehicle_id = NEW.vehicle_id AND status IN ('Pending Approval','In Transit')) THEN
    RAISE EXCEPTION 'VIN % already has an open transfer request', v.vin USING ERRCODE = 'P0001';
  END IF;
  NEW.from_branch_id := v.branch_id;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_transfer_validate BEFORE INSERT ON vehicle_transfers
FOR EACH ROW EXECUTE FUNCTION fn_transfer_validate();

CREATE OR REPLACE FUNCTION fn_transfer_propagate() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NULL; END IF;
  IF NEW.status = 'In Transit' THEN
    UPDATE vehicles SET status = 'In Transit' WHERE id = NEW.vehicle_id;
    UPDATE vehicle_transfers SET dispatched_at = now() WHERE id = NEW.id AND dispatched_at IS NULL;
  ELSIF NEW.status = 'Received' THEN
    UPDATE vehicles SET branch_id = NEW.to_branch_id,
           status = CASE WHEN EXISTS (SELECT 1 FROM bookings WHERE vehicle_id = NEW.vehicle_id AND status = 'Booked')
                         THEN 'Reserved' ELSE 'Available' END
     WHERE id = NEW.vehicle_id;
    UPDATE vehicle_transfers SET received_at = now() WHERE id = NEW.id AND received_at IS NULL;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER trg_transfer_propagate AFTER UPDATE OF status ON vehicle_transfers
FOR EACH ROW EXECUTE FUNCTION fn_transfer_propagate();

-- =====================================================================
-- 10. Maker-checker approvals
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_approval_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'Pending' THEN
    RAISE EXCEPTION 'Request % was already %', OLD.request_no, lower(OLD.status) USING ERRCODE = 'P0001';
  END IF;
  IF NEW.decided_by IS NOT NULL AND NEW.decided_by = OLD.requested_by THEN
    RAISE EXCEPTION 'Maker-checker rule: you cannot approve your own request' USING ERRCODE = 'P0001';
  END IF;
  NEW.decided_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER trg_approval_guard BEFORE UPDATE ON approvals
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION fn_approval_guard();

CREATE OR REPLACE FUNCTION fn_approval_alert() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF fn_is_seeding() THEN RETURN NULL; END IF;
  PERFORM fn_raise_alert('Approval', 'Info', NEW.request_type || ' approval requested · ' || NEW.request_no,
    coalesce(NEW.reason, ''), NEW.branch_id, 'approval', NEW.id);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_approval_alert AFTER INSERT ON approvals
FOR EACH ROW EXECUTE FUNCTION fn_approval_alert();

-- =====================================================================
-- 11. Scheduled escalations (called by the API scheduler every minute)
-- =====================================================================
CREATE OR REPLACE FUNCTION fn_run_escalations() RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE r RECORD; jobs INT := 0; dels INT := 0; inst INT := 0;
BEGIN
  FOR r IN SELECT j.id, j.job_no, j.branch_id, j.escalation_level, j.priority, j.status, j.promised_at
             FROM job_cards j
            WHERE j.status IN ('Queued','In Progress') AND j.promised_at < now()
              AND (j.escalated_at IS NULL OR j.escalated_at < now() - interval '4 hours')
  LOOP
    UPDATE job_cards SET escalation_level = escalation_level + 1, escalated_at = now() WHERE id = r.id;
    PERFORM fn_raise_alert('Overdue Job', CASE WHEN r.escalation_level >= 1 OR r.priority = 'Urgent' THEN 'Critical' ELSE 'Warning' END,
      format('Job %s overdue (%s) · escalation L%s', r.job_no, r.status, r.escalation_level + 1),
      format('Promised by %s. Escalated to Workshop Manager.', to_char(r.promised_at, 'DD Mon HH24:MI')),
      r.branch_id, 'job', r.id);
    jobs := jobs + 1;
  END LOOP;

  FOR r IN SELECT b.id, b.booking_no, b.branch_id, b.promised_delivery FROM bookings b
            WHERE b.status IN ('Booked','Sold') AND b.promised_delivery < CURRENT_DATE
  LOOP
    PERFORM fn_raise_alert('Overdue Delivery', 'Warning',
      format('Booking %s delivery overdue by %s days', r.booking_no, CURRENT_DATE - r.promised_delivery),
      'Promised delivery date has passed. Late-delivery compensation may apply.', r.branch_id, 'booking', r.id);
    dels := dels + 1;
  END LOOP;

  FOR r IN SELECT i.id, i.due_date, p.booking_id, b.branch_id, b.booking_no FROM installments i
             JOIN installment_plans p ON p.id = i.plan_id JOIN bookings b ON b.id = p.booking_id
            WHERE i.status <> 'Paid' AND i.due_date < CURRENT_DATE - 30
  LOOP
    PERFORM fn_raise_alert('Installment Overdue', 'Critical',
      format('Installment for %s overdue %s days', r.booking_no, CURRENT_DATE - r.due_date),
      'Move to recovery follow-up.', r.branch_id, 'installment', r.id);
    inst := inst + 1;
  END LOOP;
  RETURN jsonb_build_object('jobs', jobs, 'deliveries', dels, 'installments', inst);
END $$;

-- =====================================================================
-- 12. Audit triggers on business tables (trg_finance_audit on money)
-- =====================================================================
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','role_permissions','customers','consultants','inquiries','vehicles','bookings',
                           'trade_ins','vehicle_transfers','job_cards','part_stock','purchase_orders','expenses',
                           'installment_plans','invoices','approvals','branch_budgets','service_bays','mechanics','parts']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_audit_%1$s AFTER INSERT OR UPDATE OR DELETE ON %1$I FOR EACH ROW EXECUTE FUNCTION fn_audit()', t);
  END LOOP;
END $$;

CREATE TRIGGER trg_finance_audit_ledger   AFTER INSERT ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_finance_audit_payments AFTER INSERT ON payments            FOR EACH ROW EXECUTE FUNCTION fn_audit();
