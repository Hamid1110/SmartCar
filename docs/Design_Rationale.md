# Smart Car Showroom MIS — Database Design & Design Rationale

Covers project requirements **16 (database design)**, **17 (design rationale)**, **18 (full-fledged system)** and **19 (advanced rationale)**.

| Deliverable | File |
|---|---|
| ERD (entities, relationships, PK/FK) | `docs/ERD_SmartCar.drawio` — open in draw.io / app.diagrams.net |
| Relational schema (tables, attributes, PK, FK, constraints) | `docs/Relational_Schema.md` |
| SQL implementation | `server/sql/01_schema.sql` … `07_trackers_rentals.sql` |
| Design rationale | this document |

The ERD file has 11 pages: an overview of all entities, 7 detailed module pages (every column, PK/FK marked, crow's-foot notation), the system architecture, the end-to-end workflow, and the booking transaction / concurrency sequence.

**Size of the implemented database:** 51 tables · 113 foreign keys · 52 triggers · 33 PL/pgSQL functions · 20 views + 1 materialized view · 124 indexes.

---

## 16. Database design

### 16.1 Entities (grouped by module)

| Module | Entities |
|---|---|
| Organisation, security & audit | branches, roles, role_permissions, role_features, users, user_features, user_activity, audit_log, backup_log, company_settings, benchmark_runs |
| CRM, sales team & bookings | customers, campaigns, inquiries, inquiry_status_history, consultants, lead_assignments, test_drives, trade_ins, bookings |
| Vehicle & parts inventory | car_models, vehicles, vehicle_transfers, parts, part_stock, stock_movements, purchase_orders, po_items |
| Service workshop | service_bays, mechanics, job_cards, job_parts |
| Finance, installments & recovery | payments, invoices, ledger_transactions, installment_plans, installments, recovery_actions, expenses, branch_budgets |
| Approvals, alerts & messaging | approvals, alerts, message_templates, messages, daily_logs |
| Compliance, tracking & rentals | vehicle_registrations, tax_slabs, tracker_devices, tracked_units, tracking_points, rentals |

### 16.2 Key relationships

| Relationship | Cardinality | Implemented by |
|---|---|---|
| Branch → vehicles, inquiries, bookings, bays, staff | 1 : N | `branch_id` FK in each table |
| Customer → inquiries → bookings | 1 : N : N | `inquiries.customer_id`, `bookings.inquiry_id` |
| Car model → vehicles (VIN-level units) | 1 : N | `vehicles.model_id` |
| Vehicle → bookings (history) | 1 : N, but **at most one active** | partial unique index `uq_active_booking_vehicle` |
| Booking → installment plan | 1 : 0..1 | `installment_plans.booking_id UNIQUE` |
| Installment plan → installments | 1 : N | `installments.plan_id`, `UNIQUE(plan_id, seq_no)` |
| Booking → invoice | 1 : 0..1 | `invoices.booking_id UNIQUE` |
| User → consultant profile | 1 : 0..1 | `consultants.user_id UNIQUE` |
| Part × branch → stock level | M : N with attributes | `part_stock` (composite PK `part_id, branch_id`) |
| Role × module → CRUD rights | M : N with attributes | `role_permissions` (composite PK `role_id, module`) |
| Job card → parts issued | 1 : N | `job_parts.job_card_id` |
| Tracker device → tracked unit → rental | 1 : 0..1 active | `uq_active_unit_device`, `uq_active_rental_tracker` |

### 16.3 Relational schema

`docs/Relational_Schema.md` lists every table in compact notation, for example:

`bookings(`<u>id</u>`, booking_no, inquiry_id → inquiries(id), customer_id → customers(id), vehicle_id → vehicles(id), branch_id → branches(id), consultant_id → consultants(id), price, discount, …, status, …)`

It also has a full attribute table per relation: column, type, NULL/NOT NULL, PK/FK/UQ, referenced table, defaults, CHECK constraints and partial unique indexes. It is generated from the running database (`information_schema`, `pg_constraint`), so it cannot drift from the implementation.

---

## 17. Design rationale

### 17.1 Database design decisions

1. **Normalised to 3NF.** Every non-key attribute depends only on its table's key. Car specifications live once in `car_models`; each physical car in `vehicles` refers to it. Customer details live once in `customers` and are referenced by inquiries, bookings, job cards and rentals.
2. **One row per physical car (VIN), not a quantity counter.** The core business risk is selling the same chassis twice. A row per VIN gives each car its own status lifecycle (Available → Reserved → Sold → Delivered, plus In Transit and On Rent) and lets the database lock exactly that car.
3. **Surrogate integer keys plus natural unique keys.** `SERIAL` primary keys keep joins small and stable. Business identifiers (`vin`, `engine_no`, `booking_no`, `receipt_no`, `invoice_no`, `imei`) are separate `UNIQUE` columns, so they can be shown to users without being used as join keys.
4. **History tables instead of overwriting.** `inquiry_status_history`, `lead_assignments`, `stock_movements`, `recovery_actions` and `audit_log` are append-only. Status is stored on the main row for fast reads; the history table explains how it got there.
5. **Money is append-only.** `payments` and `ledger_transactions` can never be updated or deleted (`trg_payment_immutable`, `trg_ledger_immutable`). A correction is a new Refund entry, which is how real accounting works and gives a complete audit trail.
6. **Constraints enforce domain rules.** Every status column has a `CHECK (status IN (…))`. Amounts have `CHECK (amount > 0)`, the tracker IMEI must be 15 digits, and stock has `CHECK (quantity >= 0)`. Invalid data is rejected even if application code has a bug.
7. **Controlled denormalisation (read speed for frequent screens).**

   | Column | Why stored | Kept correct by |
   |---|---|---|
   | `bookings.amount_paid` | balance shown on every booking list | `trg_payment_post` adds each payment |
   | `bookings.net_price` | used in reports and invoices | `GENERATED ALWAYS AS (price − discount − trade_in_credit)` |
   | `job_cards.parts_amount` | job bill shown live | `trg_job_parts_issue` |
   | `part_stock.quantity` | stock check on every issue | `trg_parts_stock_guard` from `stock_movements` |
   | `customers.cnic_masked`, `cnic_hash` | show / search CNIC without decrypting it | written once by the API at insert time |

8. **Sensitive data protection.** CNIC is stored AES-256-GCM encrypted (`cnic_enc`), with a SHA-256 hash (`cnic_hash`, UNIQUE) for exact search and duplicate detection. A masked copy (`35202-*******-1`) is kept for display. Passwords are bcrypt hashes; `fn_audit()` strips `password_hash` from audit records.
9. **Business rules expressed as partial unique indexes.** `uq_active_booking_vehicle (vehicle_id) WHERE status IN ('Booked','Sold')` allows a car to have many historical bookings but only one live one. `uq_active_booking_customer` enforces one active booking per CNIC, the anti-"own money" rule. `uq_active_rental_vehicle` and `uq_active_rental_tracker` apply the same idea to rentals.
10. **Polymorphic references where a real FK is impossible.** `approvals (ref_type, ref_id)`, `alerts (ref_type, ref_id)` and `ledger_transactions (ref_type, ref_id)` can point at bookings, transfers, purchase orders, trade-ins or expenses. A single FK cannot reference several tables. The trade-off: these links are checked by the API and triggers, not by an FK. The alternative, one nullable FK column per target table, would have produced many mostly-empty columns.

### 17.2 Choice of entities and relationships

- **Inquiry is separate from Booking.** Most inquiries never become sales; the 1 : N link lets one lead produce a booking, and a cancelled booking can be followed by a new one.
- **Consultant is separate from User.** Not every consultant needs a login, and sales-only attributes (specialisation, discount limit, commission, target) do not belong in `users`.
- **Trade-in is its own entity.** It has its own valuation and approval lifecycle, can become a credit on a booking (`bookings.trade_in_id`) and later a used car in stock (`vehicles.trade_in_id`).
- **Installment plan → installments (1 : N).** Each monthly installment needs its own due date, paid amount and status for aging buckets and recovery.
- **Stock movements, not just stock levels.** Every receive, issue, transfer, sale or adjustment is a row, so pilferage can be traced to a job card and user.
- **Approvals is one generic table** for six request types (discount, transfer, refund, procurement, trade-in valuation, expense). The reporting and history screens work the same for all of them.
- **Tracker device is separate from tracked unit.** A physical tracker is reused across many rentals; `tracked_units` is the "trip"/assignment shown on the map.

### 17.3 Transaction handling approach

Every multi-step operation runs inside one database transaction through the API helper `tx()` (`server/src/db.js`). It issues `BEGIN`, publishes the acting user to triggers with `set_config('app.user_id', …, true)`, then `COMMIT`s, or `ROLLBACK`s on any error.

| Operation (requirement 7) | Steps executed atomically |
|---|---|
| Booking a vehicle | lock vehicle `FOR UPDATE` → check Available → `INSERT bookings` → vehicle Reserved (trigger) → inquiry Booked (trigger) → `INSERT payments` (advance) → ledger (trigger) → receipt message |
| Assigning a consultant | lock consultant rows `FOR UPDATE SKIP LOCKED` → update inquiry → `INSERT lead_assignments` → consultant availability recalculated (trigger) |
| Payment + invoice | final payment → booking Sold (trigger checks balance) → `INSERT invoices` → registration file opened |
| Approval decision | approval row updated **and** its business effect (apply discount, dispatch transfer, cancel + refund, post expense) in the same transaction |
| Rent out a car | lock vehicle and tracker → `INSERT rentals` → vehicle On Rent → tracker Assigned → map unit created |

**Concurrency control.** The default `READ COMMITTED` isolation is combined with explicit row locks on the contested row (`SELECT … FOR UPDATE`). This serialises only transactions that touch the same car, so bookings of different cars run in parallel. `SERIALIZABLE` was rejected: it would abort many unrelated transactions under load and force retries.

**Race demonstration.** *Bookings → Concurrency test* starts two booking transactions for the same chassis at the same moment. Transaction A holds the lock for 800 ms. Transaction B waits, re-reads the row as Reserved, gets "Chassis … is already Reserved" and rolls back. The partial unique index is a second safety net, even for code paths that forget to lock.

**Queue-style allocation.** Workshop job assignment uses `FOR UPDATE SKIP LOCKED`, so two workers never take the same free bay or mechanic, and neither waits for the other.

**Logging.** Committed changes are written to `audit_log` by triggers inside the same transaction. If the transaction rolls back, its audit rows disappear too, so the log never shows changes that did not happen.

### 17.4 RBAC implementation strategy

RBAC is applied in four layers, from coarse to fine:

1. **Module CRUD permissions** — `role_permissions (role_id, module, can_read, can_create, can_update, can_delete, can_approve)` for the 5 roles × 14 modules. The API middleware `requirePerm(module, action)` runs before every endpoint.
2. **Feature permissions** — every page, tab, button, column and widget has a key (e.g. `crm.bookings.deliver`). The rules live in `role_features` (per role) and `user_features` (per-user override), and the admin edits them in *Users, Roles & Security → Feature permissions*. The frontend hides a switched-off element **and** the API refuses the call (`requireFeature`), so hiding a button is never the only protection. Admins can never lose security settings.
3. **Row-level scoping** — branch users only see their branch's data; sales consultants only see their own leads, bookings, payments and receipts. Applied in the SQL `WHERE` clause of every list query.
4. **Column-level protection with views** — consultants read stock through `vw_sales_stock`, which has no `purchase_cost`, `dealer_margin` or `refurbishment_cost` columns; finance reads `vw_finance_stock`. `vw_customers_masked` hides CNIC and phone digits. Revealing a full CNIC is a separate, logged action.

Defence in depth: `05_db_roles.sql` mirrors the five business roles as PostgreSQL roles with `GRANT`s on views and tables. A user connecting to the database directly is limited in the same way. Authentication uses bcrypt password hashes, JWT sessions with a 10-hour expiry, and a lock after 5 failed logins.

### 17.5 Indexing and performance considerations

Indexes were chosen from the queries the screens actually run (124 in total, including PK/unique ones):

| Query pattern | Index |
|---|---|
| Stock search by model + branch + status | composite `idx_vehicles_model_branch_status (model_id, branch_id, status)` |
| Vehicle status counts, branch stock | `idx_vehicles_status`, `idx_vehicles_branch` |
| Car make + model lookup | `idx_car_models_make_model (make, model)` |
| CRM lists by branch + status, consultant workload | `idx_inquiries_branch_status`, `idx_inquiries_consultant (consultant_id, status)` |
| Hot-lead filter | `idx_inquiries_priority_status` |
| Time-range reports on transaction timestamps | `idx_ledger_created_at`, `idx_payments_received_at`, `idx_inquiries_created_at`, `idx_bookings_booked_at`, `idx_job_cards_created_at` |
| Branch financial summaries | `idx_ledger_branch_category (branch_id, category, created_at)` |
| Installments due / overdue | `idx_installments_due (status, due_date)` |
| VIN / chassis search | unique index on `vehicles.vin` |
| Map trail history | `idx_tracking_points_unit_at (unit_id, at DESC)` |

**Composite column order** follows selectivity and the query: `model_id` (24 values) narrows most, then `branch_id`, then `status`. The same index also serves queries on `model_id` alone or `model_id + branch_id` (leftmost-prefix rule).

---

## 18. Full-fledged system

### 18.1 Integration of frontend + backend + database
See ERD page *8. System architecture*.
- **Frontend:** React (Vite, Tailwind) with role-aware navigation, forms, tables, charts and a live map (Leaflet).
- **Backend:** Node.js + Express REST API with JWT authentication, permission middleware, validation and transactions.
- **Database:** PostgreSQL. By default it is embedded (PGlite); set `DATABASE_URL` to use a normal server, with identical SQL.
- **Real-time:** Server-Sent Events push "data changed" topics, so open screens such as the live stock, bay board and dashboard refresh without polling.

### 18.2 Realistic end-to-end workflow
See ERD page *9. End-to-end workflow*:

1. Inquiry, auto-assigned to a consultant
2. Contact / test drive, with a WhatsApp reminder
3. Booking (PBO), with a verified advance payment
4. Discount approval
5. Final payment and FBR-style invoice
6. Delivery, with commission posted
7. Excise registration
8. After-sales service job card, parts issue and service invoice
9. Installment collection and recovery

Each step changes status through triggers, so downstream tables stay consistent automatically.

### 18.3 Handling of concurrent operations
- Row locks: `FOR UPDATE` on vehicles, trackers, approvals and job cards.
- Queue-style allocation: `FOR UPDATE SKIP LOCKED` for bays, mechanics and consultants.
- Storage-level safety nets: partial unique indexes.
- A live race test is built into the Bookings screen (see section 17.3).

### 18.4 Error handling and validation
- **Database layer:** CHECK, NOT NULL, UNIQUE and FK constraints, plus triggers that raise readable errors, e.g. "Insufficient stock for OF-TOY-90915 — available 11, requested 9999" or "Maker-checker rule: you cannot approve your own request".
- **API layer:** validates input (required fields, Pakistani mobile format, 13-digit CNIC, 17-character VIN, 15-digit IMEI) and maps PostgreSQL error codes (`23505` unique, `23514` check, `23503` FK, `P0001` trigger) to HTTP 400/409 with a friendly message.
- **Frontend:** shows each message in a toast without losing the form.

### 18.5 Modular and scalable design
- **Code:** one route file per module (`crm`, `bookings`, `inventory`, `workshop`, `finance`, `approvals`, `reports`, `extras`, `payrecords`, `trackers`, …) and one page file per module on the frontend.
- **Schema migrations:** numbered SQL files are applied once and recorded in `schema_migrations`. New features (06 extensions, 07 trackers and rentals) were added to a live database without losing data.
- **Feature catalogue:** adding a button to the permission system is one line in `features.js`.
- **Scaling:** the API is stateless (JWT), so it can run as several instances behind a load balancer. Reporting views and the materialised sales cube keep dashboard reads cheap.

---

## 19. Advanced design rationale

### 19.1 Use of triggers and their impact on automation

52 triggers: 27 business triggers and 25 generic audit triggers (`fn_audit` on every business table).

| Purpose | Triggers |
|---|---|
| Enforce business rules (cannot be bypassed by any client) | `trg_vehicle_status_guard` (legal status changes only; no "Sold" without a booking) · `trg_booking_validate` (locks the VIN; refuses a Reserved/Sold car) · `trg_booking_status_guard` (no sale with an unpaid balance or pending discount) · `trg_parts_stock_guard` (parts issued only against an open job card; never negative stock) · `trg_transfer_validate` · `trg_rental_validate` · `trg_approval_guard` (maker ≠ checker; decide only once) |
| Propagate changes across tables | `trg_booking_reserve_vehicle`, `trg_booking_status_propagate` (vehicle + inquiry status, commission on delivery) · `trg_transfer_propagate` · `trg_inquiry_after_change` (status history, assignment status, consultant availability) · `trg_job_card_resources` (bay / mechanic Occupied ↔ Free; next queued job auto-assigned) · `trg_job_parts_issue` · `trg_bay_freed` · `trg_generate_installments` (whole schedule from one plan row) · `trg_ptp_kept` |
| Financial posting & audit | `trg_payment_post` (booking balance, installment status, ledger entry) · `trg_expense_post` (ledger + 85 % budget alert) · `trg_ledger_immutable`, `trg_payment_immutable` · `trg_finance_audit_ledger`, `trg_finance_audit_payments` |
| Alerts | `trg_vehicle_low_stock`, `trg_part_low_stock`, `trg_approval_alert`; plus scheduled functions `fn_run_escalations()` (overdue jobs / deliveries / installments) and `fn_rental_overdue_alerts()` |

**Impact.**
- *Consistency without relying on the application:* the same rules hold for the API, the seed script, an admin with psql, or a future mobile app.
- *Less application code:* booking a car is one INSERT; the trigger reserves the car, moves the lead and posts nothing it shouldn't.
- *Fewer round-trips:* propagation happens inside the database.
- *Reliable audit:* audit rows are written in the same transaction as the change.

**Costs, and how they were managed:**
- Triggers are less visible than application code. Each one has a single purpose, the naming is `trg_<table>_<purpose>`, and *MIS Reports → Database Objects* lists every trigger and shows its source.
- They add write latency (see 19.5).
- Bulk loading the 12-month demo history would fire thousands of triggers, so the seeder sets `app.seeding = on`, which business triggers skip; the ledger is still posted.

### 19.2 Use of views for abstraction and security

20 views and 1 materialised view, in three groups:

- **Security / role-specific visibility:** `vw_sales_stock` (no cost or margin) vs `vw_finance_stock` (adds `purchase_cost`, `refurbishment_cost`, `expected_profit`, `margin_pct`); `vw_customers_masked`. The consultant's API code only ever queries the masked view, and `05_db_roles.sql` grants that role the view, not the base table.
- **Abstraction of complex joins for screens:** `vw_inquiry_pipeline` (5 tables), `vw_workshop_board`, `vw_workshop_load`, `vw_parts_stock`, `vw_live_branch_stock`, `vw_consultant_performance`, `vw_branch_kpis`.
- **Reporting / compliance:** `vw_stock_ageing`, `vw_installment_aging`, `vw_customer_recovery` (late categories + risk score), `vw_financial_summary`, `vw_branch_budget_status`, `vw_approval_report`, `vw_delivery_compensation` (KIBOR + 3 %), `vw_hoarding_watch`, `vw_parts_issue_consumption`.

Views give one definition of a business concept (e.g. what "overdue" means) used by the API, reports and the AI assistant alike. Changing the definition changes it everywhere.

### 19.3 Performance comparison: views vs tables

Measured with `EXPLAIN ANALYZE` from *MIS Reports → Speed Test*. Exec = server execution time; latency = average client round-trip over 15 runs.

| Test | Baseline | With view | Result |
|---|---|---|---|
| CRM pipeline, Hot leads in Lahore — 5-table join vs `vw_inquiry_pipeline` (6,800 inquiries) | 13.8 ms exec / 9.9 ms latency | 12.1 ms / 11.1 ms | **≈ same (1.1×)** |
| Same test, second run | 7.5 ms / 9.5 ms | 9.7 ms / 10.7 ms | ≈ same (0.8×) |
| Monthly sales cube — live joins + GROUP BY vs **materialised** `mv_monthly_sales` | 17.9 ms exec | 0.84 ms exec | **21× faster** |
| Same test, second run | 16.2 ms | 0.93 ms | 17.5× faster |

**Interpretation.**
- A plain view is a stored query. PostgreSQL inlines it into the outer query and produces the same Hash-Join plan as the hand-written join, so the speed is the same within measurement noise.
- The benefit of a plain view is **security and abstraction, not speed**: fewer chances to write a wrong join, and columns a role must not see simply do not exist in it.
- A **materialised** view stores the pre-computed result, so reads become a tiny sequential scan, 17–21× faster here. The price is freshness: it is only as current as the last `REFRESH MATERIALIZED VIEW`. It is therefore used for monthly sales analytics, never for live stock or balances.

### 19.4 Indexing strategy and observed latency improvements

Synthetic table `bench_vehicles` (with 4 indexes) vs an identical copy `bench_vehicles_noidx` (no indexes), measured at two data sizes:

| Query | 100,000 rows: no index → index | Speed-up | 400,000 rows: no index → index | Speed-up | Plan with index |
|---|---|---|---|---|---|
| Composite: `model_id = 6 AND branch_id = 2 AND status = 'Available'` | 31.2 ms → 0.43 ms | **72×** | 267.5 ms → 0.27 ms | **984×** | index on (model, branch, status) |
| Point lookup by VIN | 33.5 ms → 0.25 ms | **132×** | 127.5 ms → 0.21 ms | **616×** | Index Scan `bidx_vin` |
| Timestamp range (last 7 days) | 36.5 ms → 1.54 ms | **24×** | 120.9 ms → 5.74 ms | **21×** | index on `received_at` |
| Low-selectivity `status = 'In Transit'` + `LIMIT 200` | 1.7 ms → 0.87 ms | 2× | 0.69 ms → 0.96 ms | **0.7× (slower)** | planner prefers a scan |

**Observations.**
1. **Indexes help most when the result is a small fraction of the table.** Without an index the cost grows with table size (31 → 268 ms when rows ×4). With the index it stays flat (≈ 0.3 ms), so the advantage grows with data volume: 72× became 984×.
2. **Not every column deserves an index.** For a low-selectivity predicate with `LIMIT`, a sequential scan finds 200 matches almost immediately, so the index gives nothing (0.7× at 400k rows). `idx_vehicles_status` is kept because it serves small statuses (Reserved, In Transit), not because every status query benefits.
3. **Composite beats several single-column indexes** for the main stock search: one B-tree descent instead of combining bitmaps.

### 19.5 Trade-offs between read and write performance

| Write test (5,000 inserts) | Un-indexed table | Table with 4 indexes | Cost |
|---|---|---|---|
| 100,000-row table | 30.8 ms | 180.7 ms | **5.9× slower** |
| 400,000-row table | 22.7 ms | 134.7 ms | **5.9× slower** |

Every index is another B-tree to update on each INSERT and on UPDATEs of indexed columns. Triggers add further work per write (audit row, ledger row, status propagation).

**How the trade-off was resolved for this workload:**
- **Read-heavy tables** (vehicles, inquiries, bookings, ledger) are read by dashboards, lists and reports far more often than they are written, so they are indexed on every filter the screens use.
- **High-insert tables** (`audit_log`, `tracking_points`, `messages`, `user_activity`) get only one or two indexes, on the columns actually used for lookups (`created_at`, `(table_name, record_id)`, `(unit_id, at DESC)`), to keep inserts cheap.
- **Partial indexes** (`… WHERE status IN ('Booked','Sold')`, `… WHERE status = 'Active'`) only contain live rows, so they stay small and cost little to maintain even as history grows.
- **Expensive aggregations** go into a materialised view refreshed on demand instead of extra indexes on hot write paths.
- **Trigger cost** is accepted on business-critical writes (correctness over raw speed) but bypassed for bulk historical loads (`app.seeding`).
- Writes still complete in single-digit milliseconds per row, well within the needs of thousands of inquiries per day.

*Measurement environment: embedded PostgreSQL 18 (PGlite 0.5) on a Windows laptop, warm cache. Absolute timings vary by machine; the ratios and plan changes are the meaningful result. All figures can be re-measured live in MIS Reports → Speed Test.*
