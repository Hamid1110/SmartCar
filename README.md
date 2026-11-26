# Smart Car Showroom MIS — Enterprise ERP

Showroom, workshop and finance ERP for a multi-city car dealership chain (Islamabad, Lahore, Karachi).
Built on **PostgreSQL** (triggers, views, row locking, ACID transactions), a **Node/Express** API and a **React** frontend in the Bunyyad ERP design language.

## Quick start

```bash
npm run setup      # installs server + client dependencies
npm run dev        # API on :4000 + web on :5173  → open http://localhost:5173
```

On first start the API builds the database automatically (schema → triggers → views → indexes → roles → 12 months of demo data, ~8 s).

| Role | Email | Password |
|---|---|---|
| Administrator | admin@smartcar.pk | Smart@123 |
| Sales Consultant (Islamabad) | sales@smartcar.pk | Smart@123 |
| Workshop Manager (Islamabad) | workshop@smartcar.pk | Smart@123 |
| Inventory Manager (HQ) | inventory@smartcar.pk | Smart@123 |
| Finance Officer (HQ) | finance@smartcar.pk | Smart@123 |

Other commands:

```bash
npm start          # production: build frontend, serve everything from :4000
npm run reset-db   # drop & rebuild the database with fresh demo data
```

### Database engine

By default the API runs **embedded PostgreSQL** (PGlite, real Postgres 17 compiled to WASM), stored in `server/data/pgdata` — so nothing has to be installed.
To use a normal PostgreSQL server instead:

```bash
createdb smartcar
set DATABASE_URL=postgres://postgres:password@localhost:5432/smartcar   # PowerShell: $env:DATABASE_URL="..."
npm run dev
```

The SQL is identical in both modes. Stop the API before running `reset-db` (only one process may open the embedded data directory).

## Design documents

- `docs/ERD_SmartCar.drawio` — ERD (overview + 7 module pages with PK/FK), architecture, workflow and transaction diagrams. Open in draw.io / app.diagrams.net.
- `docs/Relational_Schema.md` — every table with attributes, PK, FK and constraints (generated from the live database).
- `docs/Design_Rationale.md` — design decisions, transactions, RBAC, triggers, views, indexing benchmarks and read/write trade-offs.

## Project layout

```
server/
  sql/01_schema.sql              tables, PK/FK, CHECK constraints, partial unique indexes
  sql/02_functions_triggers.sql  business-rule triggers, stock guard, audit, escalations, auto-assignment
  sql/03_views.sql               role-specific & reporting views, materialized sales cube
  sql/04_indexes.sql             single-column + composite indexes
  sql/05_db_roles.sql            PostgreSQL roles + GRANTs mirroring the 5 business roles
  src/routes/*.js                REST API per module (transactions in tx())
  src/seed.js                    deterministic 12-month demo data
client/src/pages/*.jsx           12 modules
```

## Modules

1. **Dashboard** — role-aware KPIs, money today, live branch stock, alerts
2. **Inquiries & Bookings** — lead capture, auto-assignment, pipeline board, PBO bookings, test drives, customers
3. **Sales Team** — consultant workload/status, leaderboard, commission on delivery
4. **Car & Parts Stock** — VIN-level vehicles, live matrix, transfers, spare parts, accessories, trade-ins, POs, movements
5. **Service Workshop** — bay board, auto job assignment, escalations, parts issue against job cards
6. **Installments & Recovery** — plans, aging buckets, reminders
7. **Showroom Expenses** — kharcha with 85 % budget guardrail
8. **Accounts & Ledger** — immutable ledger, payments, FBR-style invoices
9. **MIS Reports & Speed Test** — drill-down analytics + live `EXPLAIN ANALYZE` benchmarks (index vs none, view vs join, materialized view, write overhead)
10. **Approvals Center** — maker-checker for discounts, transfers, refunds, procurement, trade-ins, expenses
11. **Users, Roles & Security** — users, permission matrix, audit log (old/new JSON), activity, backups
12. **Smart Tools** — branded company WhatsApp (business profile, editable templates, signature), campaigns, daily log, read-only MIS assistant
13. **Live Fleet Map** — car carriers on M-9 / N-5 / M-4 / M-2, test-drive cars (6 km geofence), tracker-fitted leased cars, workshop vans; over-speed & geofence alerts
14. **Registration & Docs** — Excise registration steps, 231B advance tax (filer / non-filer), token tax, insurance & tracker, KIBOR + 3 % late-delivery compensation, "own money" hoarding watch
15. **Help & Glossary** — colour legend and plain-language definitions of every key term

### Colour language
Green = money in / latest · Red = money out, overdue or oldest · Amber = pending / due soon · Blue = totals.
Recovery: Late (1–30 d) · Very Late (31–60) · Extra Late (61–90) · Critical (90+).

### Switching any element on/off
Users, Roles & Security → **Feature permissions**: 183 switches (pages, tabs, buttons, columns, widgets) per role, with per-user overrides. A switched-off element is hidden **and** the API refuses the action. Company name, logo, colour, NTN/STRN, UAN and WhatsApp profile are set in **Company branding**.

New SQL is added as numbered files in `server/sql/` (e.g. `06_extensions.sql`); on start the API applies any file not yet applied, so existing data is kept.

## Key database mechanisms

| Requirement | Where |
|---|---|
| Two customers booking the same chassis | `SELECT … FOR UPDATE` in `createBooking` + `trg_booking_validate` + partial unique index `uq_active_booking_vehicle` (demo: *Bookings → Concurrency test*) |
| One active booking per CNIC (anti-hoarding) | `uq_active_booking_customer` |
| Booking + reserve vehicle / payment + invoice atomically | `tx()` in `server/src/db.js`, routes `bookings.js` |
| Vehicle lifecycle Available → Reserved → Sold → Delivered | `trg_vehicle_status_guard`, `trg_booking_status_propagate` |
| No negative parts stock; issue only against job cards | `trg_parts_stock_guard` |
| Consultant status on assignment/completion | `trg_inquiry_after_change` → `fn_refresh_consultant_status` |
| Financial audit / immutability | `trg_payment_post`, `trg_ledger_immutable`, `trg_finance_audit_*` |
| Audit of every data change | `fn_audit()` on 22 tables |
| Hidden cost/margin for consultants | `vw_sales_stock` vs `vw_finance_stock` |
