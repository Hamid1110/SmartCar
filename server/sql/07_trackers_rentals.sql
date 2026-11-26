-- =====================================================================
--  Smart Car Showroom MIS  ·  07_trackers_rentals.sql
--  Tracker device register (Settings) and car rentals.
--  Giving a car out on rent REQUIRES a free tracker; the tracker then
--  appears on the Live Fleet Map until the car is returned.
-- =====================================================================

CREATE SEQUENCE IF NOT EXISTS seq_rnt;

-- ---------- Tracker devices (physical GPS units) --------------------------
CREATE TABLE tracker_devices (
  id               SERIAL PRIMARY KEY,
  device_code      VARCHAR(20) NOT NULL UNIQUE,                 -- e.g. TRK-0001
  imei             VARCHAR(20) NOT NULL UNIQUE CHECK (imei ~ '^[0-9]{15}$'),
  sim_number       VARCHAR(20),
  sim_network      VARCHAR(12) CHECK (sim_network IN ('Jazz','Zong','Telenor','Ufone','Onic')),
  provider         VARCHAR(40) NOT NULL DEFAULT 'TPL Trakker',
  model            VARCHAR(40),
  branch_id        INT REFERENCES branches(id),
  status           VARCHAR(10) NOT NULL DEFAULT 'Available' CHECK (status IN ('Available','Assigned','Faulty','Retired')),
  assigned_unit_id INT,                                          -- tracked_units.id while in use
  installed_at     TIMESTAMPTZ,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE tracked_units ADD COLUMN tracker_device_id INT REFERENCES tracker_devices(id);
ALTER TABLE tracker_devices ADD CONSTRAINT tracker_devices_unit_fk FOREIGN KEY (assigned_unit_id) REFERENCES tracked_units(id);
-- one device can only be fitted to one active unit
CREATE UNIQUE INDEX uq_active_unit_device ON tracked_units (tracker_device_id) WHERE is_active AND tracker_device_id IS NOT NULL;

ALTER TABLE tracked_units DROP CONSTRAINT tracked_units_unit_type_check;
ALTER TABLE tracked_units ADD CONSTRAINT tracked_units_unit_type_check
  CHECK (unit_type IN ('Car Carrier','Test Drive','Customer Car','Workshop Van','Demo Car','Rental Car'));

-- ---------- Rentals ------------------------------------------------------
ALTER TABLE vehicles DROP CONSTRAINT vehicles_status_check;
ALTER TABLE vehicles ADD CONSTRAINT vehicles_status_check
  CHECK (status IN ('Available','Reserved','In Transit','Sold','Delivered','On Rent'));

ALTER TABLE ledger_transactions DROP CONSTRAINT ledger_transactions_category_check;
ALTER TABLE ledger_transactions ADD CONSTRAINT ledger_transactions_category_check
  CHECK (category IN ('Sale','Advance','Installment','Lease','Service','Expense','Procurement','Refund','Commission','Rental'));

CREATE TABLE rentals (
  id                SERIAL PRIMARY KEY,
  rental_no         VARCHAR(20) NOT NULL UNIQUE,
  vehicle_id        INT NOT NULL REFERENCES vehicles(id),
  customer_id       INT NOT NULL REFERENCES customers(id),
  branch_id         INT NOT NULL REFERENCES branches(id),
  tracker_device_id INT NOT NULL REFERENCES tracker_devices(id),   -- mandatory: no tracker, no rental
  unit_id           INT REFERENCES tracked_units(id),
  driver_name       VARCHAR(80),
  driver_licence    VARCHAR(30),
  purpose           VARCHAR(20) NOT NULL DEFAULT 'Self-drive' CHECK (purpose IN ('Self-drive','With driver','Corporate','Wedding / event','Replacement car')),
  start_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_back          TIMESTAMPTZ NOT NULL,
  daily_rate        NUMERIC(12,2) NOT NULL CHECK (daily_rate > 0),
  security_deposit  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  km_out            INT NOT NULL DEFAULT 0,
  km_in             INT,
  fuel_out          VARCHAR(8) DEFAULT 'Full',
  status            VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Returned','Cancelled')),
  returned_at       TIMESTAMPTZ,
  days_charged      INT,
  late_fee          NUMERIC(12,2) NOT NULL DEFAULT 0,
  damage_charge     NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_charge      NUMERIC(14,2),
  notes             TEXT,
  created_by        INT REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (due_back > start_at)
);
-- a car and a tracker can each be on only one active rental (race-safe at storage level)
CREATE UNIQUE INDEX uq_active_rental_vehicle ON rentals (vehicle_id) WHERE status = 'Active';
CREATE UNIQUE INDEX uq_active_rental_tracker ON rentals (tracker_device_id) WHERE status = 'Active';
CREATE INDEX idx_rentals_status_due ON rentals (status, due_back);

CREATE TRIGGER trg_audit_rentals AFTER INSERT OR UPDATE OR DELETE ON rentals FOR EACH ROW EXECUTE FUNCTION fn_audit();
CREATE TRIGGER trg_audit_tracker_devices AFTER INSERT OR UPDATE OR DELETE ON tracker_devices FOR EACH ROW EXECUTE FUNCTION fn_audit();

-- Rental guard: the tracker must be free and working
CREATE OR REPLACE FUNCTION fn_rental_validate() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE t tracker_devices%ROWTYPE;
BEGIN
  IF fn_is_seeding() THEN RETURN NEW; END IF;
  SELECT * INTO t FROM tracker_devices WHERE id = NEW.tracker_device_id FOR UPDATE;
  IF t.status <> 'Available' THEN
    RAISE EXCEPTION 'Tracker % is % — choose another tracker', t.device_code, t.status USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_rental_validate BEFORE INSERT ON rentals FOR EACH ROW EXECUTE FUNCTION fn_rental_validate();

-- Vehicle lifecycle now also allows Available ↔ On Rent
CREATE OR REPLACE FUNCTION fn_vehicle_status_guard() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IS NOT DISTINCT FROM OLD.status OR fn_is_seeding() THEN RETURN NEW; END IF;

  IF NOT (   (OLD.status = 'Available'  AND NEW.status IN ('Reserved','In Transit','On Rent'))
          OR (OLD.status = 'On Rent'    AND NEW.status = 'Available')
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

-- Overdue rentals raise an alert (called by the minute scheduler)
CREATE OR REPLACE FUNCTION fn_rental_overdue_alerts() RETURNS INT LANGUAGE plpgsql AS $$
DECLARE r RECORD; n INT := 0;
BEGIN
  FOR r IN SELECT k.id, k.rental_no, k.branch_id, k.due_back, c.full_name FROM rentals k JOIN customers c ON c.id = k.customer_id
            WHERE k.status = 'Active' AND k.due_back < now()
  LOOP
    PERFORM fn_raise_alert('Rental Overdue', 'Warning', format('Rental %s not returned (%s)', r.rental_no, r.full_name),
      format('Was due back %s — locate the car on the Live Fleet Map.', to_char(r.due_back, 'DD Mon HH24:MI')), r.branch_id, 'rental', r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
