-- =====================================================================
--  Smart Car Showroom MIS  ·  05_db_roles.sql
--  Database-level RBAC: one PostgreSQL role per business role.
--  The API enforces permissions per request (role_permissions table);
--  these grants are the defence-in-depth layer when connecting directly.
-- =====================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_sales')     THEN CREATE ROLE scm_sales NOLOGIN;     END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_workshop')  THEN CREATE ROLE scm_workshop NOLOGIN;  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_inventory') THEN CREATE ROLE scm_inventory NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_finance')   THEN CREATE ROLE scm_finance NOLOGIN;   END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scm_admin')     THEN CREATE ROLE scm_admin NOLOGIN;     END IF;

  -- Sales consultants: never touch base vehicle table (cost/margin hidden) – only the masked view
  GRANT SELECT ON vw_sales_stock, vw_live_branch_stock, vw_inquiry_pipeline, vw_customers_masked TO scm_sales;
  GRANT SELECT, INSERT, UPDATE ON inquiries, test_drives, lead_assignments, bookings TO scm_sales;
  GRANT INSERT ON payments, approvals TO scm_sales;

  GRANT SELECT ON vw_workshop_board, vw_workshop_load, vw_parts_stock TO scm_workshop;
  GRANT SELECT, INSERT, UPDATE ON job_cards, job_parts, service_bays, mechanics TO scm_workshop;

  GRANT SELECT ON vw_finance_stock, vw_parts_stock, vw_low_stock_parts, vw_stock_ageing TO scm_inventory;
  GRANT SELECT, INSERT, UPDATE ON vehicles, parts, part_stock, vehicle_transfers, purchase_orders, po_items, trade_ins TO scm_inventory;
  GRANT INSERT ON stock_movements TO scm_inventory;

  GRANT SELECT ON vw_finance_stock, vw_financial_summary, vw_installment_aging, vw_branch_budget_status, vw_approval_report TO scm_finance;
  GRANT SELECT, INSERT ON payments, invoices, ledger_transactions, expenses, installment_plans TO scm_finance;
  GRANT UPDATE ON approvals, expenses, installments TO scm_finance;

  GRANT ALL ON ALL TABLES IN SCHEMA public TO scm_admin;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'DB role setup skipped: %', SQLERRM;
END $$;
