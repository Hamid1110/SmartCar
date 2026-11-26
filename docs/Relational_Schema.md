# Smart Car Showroom MIS — Relational Schema

Generated from the running PostgreSQL database (information_schema / pg_constraint), so it matches the implemented tables exactly.

**51 tables · 113 foreign keys.** Notation: <u>underlined</u> = primary key, `→ table(col)` = foreign key, NN = NOT NULL, UQ = unique.

## Contents

- **1. Organisation, Security & Audit** — [branches](#branches), [roles](#roles), [role_permissions](#role_permissions), [role_features](#role_features), [users](#users), [user_features](#user_features), [user_activity](#user_activity), [audit_log](#audit_log), [backup_log](#backup_log), [company_settings](#company_settings), [benchmark_runs](#benchmark_runs)
- **2. CRM, Sales Team & Bookings** — [customers](#customers), [campaigns](#campaigns), [inquiries](#inquiries), [inquiry_status_history](#inquiry_status_history), [consultants](#consultants), [lead_assignments](#lead_assignments), [test_drives](#test_drives), [trade_ins](#trade_ins), [bookings](#bookings)
- **3. Vehicle & Parts Inventory** — [car_models](#car_models), [vehicles](#vehicles), [vehicle_transfers](#vehicle_transfers), [parts](#parts), [part_stock](#part_stock), [stock_movements](#stock_movements), [purchase_orders](#purchase_orders), [po_items](#po_items)
- **4. Service Workshop** — [service_bays](#service_bays), [mechanics](#mechanics), [job_cards](#job_cards), [job_parts](#job_parts)
- **5. Finance, Installments & Recovery** — [payments](#payments), [invoices](#invoices), [ledger_transactions](#ledger_transactions), [installment_plans](#installment_plans), [installments](#installments), [recovery_actions](#recovery_actions), [expenses](#expenses), [branch_budgets](#branch_budgets)
- **6. Approvals, Alerts & Messaging** — [approvals](#approvals), [alerts](#alerts), [message_templates](#message_templates), [messages](#messages), [daily_logs](#daily_logs)
- **7. Compliance, Tracking & Rentals** — [vehicle_registrations](#vehicle_registrations), [tax_slabs](#tax_slabs), [tracker_devices](#tracker_devices), [tracked_units](#tracked_units), [tracking_points](#tracking_points), [rentals](#rentals)

## Relational schema (compact notation)

### 1. Organisation, Security & Audit

- **branches**(<u>id</u>, code, name, city, address, phone, has_showroom, has_workshop, is_warehouse, created_at)
- **roles**(<u>id</u>, code, name, description)
- **role_permissions**(<u>role_id</u> → roles(id), <u>module</u>, can_read, can_create, can_update, can_delete, can_approve)
- **role_features**(<u>role_id</u> → roles(id), <u>feature_key</u>, allowed)
- **users**(<u>id</u>, full_name, email, password_hash, role_id → roles(id), branch_id → branches(id), phone, is_active, failed_attempts, last_login_at, created_at)
- **user_features**(<u>user_id</u> → users(id), <u>feature_key</u>, allowed)
- **user_activity**(<u>id</u>, user_id → users(id), action, details, ip, created_at)
- **audit_log**(<u>id</u>, table_name, record_id, action, old_data, new_data, changed_fields, user_id, created_at)
- **backup_log**(<u>id</u>, file_name, tables_count, rows_count, size_bytes, checksum, status, created_by → users(id), created_at, verified_at)
- **company_settings**(<u>id</u>, company_name, short_name, logo_text, logo_data, tagline, primary_color, ntn, strn, head_office, uan, email, website, whatsapp_number, whatsapp_display_name, whatsapp_about, whatsapp_hours, whatsapp_verified, message_signature, invoice_footer, kibor_rate, late_delivery_spread, late_fee_daily_pct, grace_days, updated_at)
- **benchmark_runs**(<u>id</u>, test_name, variant, dataset, exec_ms, latency_ms, plan_node, created_by → users(id), created_at)

### 2. CRM, Sales Team & Bookings

- **customers**(<u>id</u>, full_name, phone, email, cnic_enc, cnic_hash, cnic_masked, city, address, created_at, tax_status, is_blacklisted, blacklist_reason)
- **campaigns**(<u>id</u>, name, source, model_id → car_models(id), branch_id → branches(id), budget, spend, start_date, end_date, status, created_at)
- **inquiries**(<u>id</u>, inquiry_no, customer_id → customers(id), branch_id → branches(id), model_id → car_models(id), inquiry_type, source, campaign_id → campaigns(id), priority, status, consultant_id → consultants(id), budget_max, notes, lost_reason, first_response_at, created_at, updated_at)
- **inquiry_status_history**(<u>id</u>, inquiry_id → inquiries(id), from_status, to_status, changed_by → users(id), note, changed_at)
- **consultants**(<u>id</u>, user_id → users(id), full_name, phone, branch_id → branches(id), specialization, status, max_active_leads, monthly_target, discount_limit, commission_rate, joined_at)
- **lead_assignments**(<u>id</u>, inquiry_id → inquiries(id), consultant_id → consultants(id), method, status, assigned_by → users(id), assigned_at, closed_at)
- **test_drives**(<u>id</u>, inquiry_id → inquiries(id), model_id → car_models(id), vehicle_id → vehicles(id), branch_id → branches(id), consultant_id → consultants(id), scheduled_at, status, feedback, created_at)
- **trade_ins**(<u>id</u>, trade_no, inquiry_id → inquiries(id), customer_id → customers(id), branch_id → branches(id), make, model, model_year, reg_no, mileage_km, inspection_score, asking_price, offered_value, approved_value, status, evaluated_by → users(id), created_at)
- **bookings**(<u>id</u>, booking_no, inquiry_id → inquiries(id), customer_id → customers(id), vehicle_id → vehicles(id), branch_id → branches(id), consultant_id → consultants(id), price, discount, requested_discount, discount_status, trade_in_id → trade_ins(id), trade_in_credit, net_price, amount_paid, payment_mode, financier, status, promised_delivery, booked_at, sold_at, delivered_at, cancelled_at, cancel_reason, created_by → users(id))

### 3. Vehicle & Parts Inventory

- **car_models**(<u>id</u>, make, model, variant, category, body_type, engine_cc, transmission, fuel_type, base_price, is_popular, min_stock)
- **vehicles**(<u>id</u>, vin, engine_no, model_id → car_models(id), color, model_year, branch_id → branches(id), condition, status, purchase_cost, dealer_margin, list_price, mileage_km, inspection_score, refurbishment_cost, trade_in_id → trade_ins(id), received_at, reserved_at, sold_at, delivered_at, created_at, updated_at)
- **vehicle_transfers**(<u>id</u>, transfer_no, vehicle_id → vehicles(id), from_branch_id → branches(id), to_branch_id → branches(id), booking_id → bookings(id), reason, status, requested_by → users(id), dispatched_at, received_at, created_at)
- **parts**(<u>id</u>, sku, name, item_type, category, brand, is_oem, unit_cost, sale_price, compatible_with, created_at)
- **part_stock**(<u>part_id</u> → parts(id), <u>branch_id</u> → branches(id), quantity, min_threshold, bin_location, updated_at)
- **stock_movements**(<u>id</u>, part_id → parts(id), branch_id → branches(id), movement_type, quantity, job_card_id → job_cards(id), reference, balance_after, created_by → users(id), created_at)
- **purchase_orders**(<u>id</u>, po_no, branch_id → branches(id), supplier, total_amount, status, notes, created_by → users(id), created_at, received_at)
- **po_items**(<u>id</u>, po_id → purchase_orders(id), part_id → parts(id), quantity, unit_cost)

### 4. Service Workshop

- **service_bays**(<u>id</u>, branch_id → branches(id), bay_no, bay_type, status)
- **mechanics**(<u>id</u>, full_name, phone, branch_id → branches(id), skill, status)
- **job_cards**(<u>id</u>, job_no, customer_id → customers(id), vehicle_vin, reg_no, model_id → car_models(id), branch_id → branches(id), bay_id → service_bays(id), mechanic_id → mechanics(id), service_type, priority, is_warranty, status, complaint, odometer_km, labour_charges, parts_amount, promised_at, started_at, completed_at, delivered_at, escalation_level, escalated_at, created_by → users(id), created_at)
- **job_parts**(<u>id</u>, job_card_id → job_cards(id), part_id → parts(id), quantity, unit_price, status, issued_by → users(id), issued_at)

### 5. Finance, Installments & Recovery

- **payments**(<u>id</u>, receipt_no, booking_id → bookings(id), job_card_id → job_cards(id), installment_id → installments(id), customer_id → customers(id), branch_id → branches(id), amount, method, purpose, reference_no, received_by → users(id), received_at)
- **invoices**(<u>id</u>, invoice_no, invoice_type, booking_id → bookings(id), job_card_id → job_cards(id), customer_id → customers(id), branch_id → branches(id), subtotal, tax_rate, tax_amount, total, status, issued_by → users(id), issued_at)
- **ledger_transactions**(<u>id</u>, txn_no, branch_id → branches(id), category, direction, amount, ref_type, ref_id, description, created_by → users(id), created_at)
- **installment_plans**(<u>id</u>, booking_id → bookings(id), financier, total_amount, down_payment, financed_amount, markup_rate, tenure_months, monthly_amount, start_date, status, created_at, recovery_stage, recovery_officer_id → users(id))
- **installments**(<u>id</u>, plan_id → installment_plans(id), seq_no, due_date, amount, paid_amount, paid_at, status, reminder_sent_at)
- **recovery_actions**(<u>id</u>, plan_id → installment_plans(id), customer_id → customers(id), action_type, outcome, notes, promise_date, promise_amount, promise_status, officer_id → users(id), created_at)
- **expenses**(<u>id</u>, expense_no, branch_id → branches(id), category, amount, vendor, description, expense_date, receipt_ref, status, created_by → users(id), approved_by → users(id), created_at)
- **branch_budgets**(<u>id</u>, branch_id → branches(id), month, amount, alerted)

### 6. Approvals, Alerts & Messaging

- **approvals**(<u>id</u>, request_no, request_type, ref_type, ref_id, branch_id → branches(id), amount, details, reason, status, requested_by → users(id), requested_at, decided_by → users(id), decided_at, decision_note)
- **alerts**(<u>id</u>, alert_type, severity, title, message, branch_id → branches(id), ref_type, ref_id, is_read, created_at)
- **message_templates**(<u>id</u>, code, name, channel, body)
- **messages**(<u>id</u>, channel, to_phone, customer_id → customers(id), template_code, body, status, ref_type, ref_id, sent_by → users(id), created_at)
- **daily_logs**(<u>id</u>, user_id → users(id), branch_id → branches(id), log_date, title, body, tag, is_pinned, created_at)

### 7. Compliance, Tracking & Rentals

- **vehicle_registrations**(<u>id</u>, booking_id → bookings(id), vehicle_id → vehicles(id), province, excise_office, status, reg_no, tax_status, withholding_tax, registration_fee, token_tax, taxes_paid, insurance_company, insurance_policy, insurance_expiry, tracker_company, tracker_installed, file_delivered, step_dates, remarks, updated_at)
- **tax_slabs**(<u>id</u>, min_cc, max_cc, wht_filer, wht_nonfiler, token_tax, reg_fee_pct)
- **tracker_devices**(<u>id</u>, device_code, imei, sim_number, sim_network, provider, model, branch_id → branches(id), status, assigned_unit_id → tracked_units(id), installed_at, notes, created_at)
- **tracked_units**(<u>id</u>, unit_code, unit_type, label, vehicle_id → vehicles(id), transfer_id → vehicle_transfers(id), branch_id → branches(id), driver_name, driver_phone, tracker_provider, route_code, cargo, status, lat, lng, speed_kmh, heading, odometer_km, last_ping, is_active, tracker_device_id → tracker_devices(id))
- **tracking_points**(<u>id</u>, unit_id → tracked_units(id), lat, lng, speed_kmh, at)
- **rentals**(<u>id</u>, rental_no, vehicle_id → vehicles(id), customer_id → customers(id), branch_id → branches(id), tracker_device_id → tracker_devices(id), unit_id → tracked_units(id), driver_name, driver_licence, purpose, start_at, due_back, daily_rate, security_deposit, km_out, km_in, fuel_out, status, returned_at, days_charged, late_fee, damage_charge, total_charge, notes, created_by → users(id), created_at)

## Table definitions

### 1. Organisation, Security & Audit

<a id="branches"></a>
#### branches  ·  6 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| code | VARCHAR(10) | NN | UQ |  |  |
| name | VARCHAR(100) | NN |  |  |  |
| city | VARCHAR(60) | NN |  |  |  |
| address | TEXT | yes |  |  |  |
| phone | VARCHAR(20) | yes |  |  |  |
| has_showroom | BOOLEAN | NN |  |  | true |
| has_workshop | BOOLEAN | NN |  |  | true |
| is_warehouse | BOOLEAN | NN |  |  | false |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

<a id="roles"></a>
#### roles  ·  5 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| code | VARCHAR(30) | NN | UQ |  |  |
| name | VARCHAR(60) | NN |  |  |  |
| description | TEXT | yes |  |  |  |

<a id="role_permissions"></a>
#### role_permissions  ·  70 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| role_id | INT | NN | PK FK | roles(id) |  |
| module | VARCHAR(30) | NN | PK |  |  |
| can_read | BOOLEAN | NN |  |  | false |
| can_create | BOOLEAN | NN |  |  | false |
| can_update | BOOLEAN | NN |  |  | false |
| can_delete | BOOLEAN | NN |  |  | false |
| can_approve | BOOLEAN | NN |  |  | false |

<a id="role_features"></a>
#### role_features  ·  0 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| role_id | INT | NN | PK FK | roles(id) |  |
| feature_key | VARCHAR(80) | NN | PK |  |  |
| allowed | BOOLEAN | NN |  |  |  |

<a id="users"></a>
#### users  ·  33 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| full_name | VARCHAR(100) | NN |  |  |  |
| email | VARCHAR(120) | NN | UQ |  |  |
| password_hash | VARCHAR(100) | NN |  |  |  |
| role_id | INT | NN | FK | roles(id) |  |
| branch_id | INT | yes | FK | branches(id) |  |
| phone | VARCHAR(20) | yes |  |  |  |
| is_active | BOOLEAN | NN |  |  | true |
| failed_attempts | INT | NN |  |  | 0 |
| last_login_at | TIMESTAMPTZ | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

<a id="user_features"></a>
#### user_features  ·  0 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| user_id | INT | NN | PK FK | users(id) |  |
| feature_key | VARCHAR(80) | NN | PK |  |  |
| allowed | BOOLEAN | NN |  |  |  |

<a id="user_activity"></a>
#### user_activity  ·  127 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | BIGSERIAL | NN | PK |  |  |
| user_id | INT | yes | FK | users(id) |  |
| action | VARCHAR(40) | NN |  |  |  |
| details | TEXT | yes |  |  |  |
| ip | VARCHAR(45) | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

<a id="audit_log"></a>
#### audit_log  ·  412 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | BIGSERIAL | NN | PK |  |  |
| table_name | VARCHAR(40) | NN |  |  |  |
| record_id | TEXT | yes |  |  |  |
| action | VARCHAR(10) | NN |  |  |  |
| old_data | JSONB | yes |  |  |  |
| new_data | JSONB | yes |  |  |  |
| changed_fields | TEXT[] | yes |  |  |  |
| user_id | INT | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

<a id="backup_log"></a>
#### backup_log  ·  1 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| file_name | VARCHAR(120) | NN |  |  |  |
| tables_count | INT | NN |  |  |  |
| rows_count | BIGINT | NN |  |  |  |
| size_bytes | BIGINT | NN |  |  |  |
| checksum | CHAR(64) | NN |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Created' |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |
| verified_at | TIMESTAMPTZ | yes |  |  |  |

- CHECK: `status IN ('Created', 'Verified', 'Failed')`

<a id="company_settings"></a>
#### company_settings  ·  1 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | INT | NN | PK |  | 1 |
| company_name | VARCHAR(100) | NN |  |  | 'Smart Car Motors (Pvt) Ltd' |
| short_name | VARCHAR(30) | NN |  |  | 'SMART CAR' |
| logo_text | VARCHAR(4) | NN |  |  | 'SC' |
| logo_data | TEXT | yes |  |  |  |
| tagline | VARCHAR(120) | yes |  |  | 'Drive the trust' |
| primary_color | VARCHAR(7) | NN |  |  | '#2563eb' |
| ntn | VARCHAR(20) | yes |  |  | '1234567-8' |
| strn | VARCHAR(25) | yes |  |  | '32-77-8761-234-56' |
| head_office | TEXT | yes |  |  | '21 Jinnah Avenue, Blue Area, Islamabad' |
| uan | VARCHAR(20) | yes |  |  | '111-SMART-CAR' |
| email | VARCHAR(100) | yes |  |  | 'care@smartcar.pk' |
| website | VARCHAR(100) | yes |  |  | 'smartcar.bunyyad.com' |
| whatsapp_number | VARCHAR(20) | yes |  |  | '+923001112233' |
| whatsapp_display_name | VARCHAR(60) | yes |  |  | 'Smart Car Pakistan' |
| whatsapp_about | VARCHAR(140) | yes |  |  | 'Official WhatsApp of Smart Car · Sales · Service · Recovery' |
| whatsapp_hours | VARCHAR(60) | yes |  |  | 'Mon–Sat 9:00 am – 8:00 pm' |
| whatsapp_verified | BOOLEAN | NN |  |  | true |
| message_signature | VARCHAR(160) | yes |  |  | '— Smart Car Pakistan · UAN 111-SMART-CAR' |
| invoice_footer | TEXT | yes |  |  | 'Prices include GST. Goods once delivered are subject to manufacturer warranty terms.' |
| kibor_rate | NUMERIC(5,2) | NN |  |  | 11.50 |
| late_delivery_spread | NUMERIC(5,2) | NN |  |  | 3.00 |
| late_fee_daily_pct | NUMERIC(6,3) | NN |  |  | 0.050 |
| grace_days | INT | NN |  |  | 5 |
| updated_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((id = 1))`

<a id="benchmark_runs"></a>
#### benchmark_runs  ·  46 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| test_name | VARCHAR(60) | NN |  |  |  |
| variant | VARCHAR(60) | NN |  |  |  |
| dataset | INT | yes |  |  |  |
| exec_ms | NUMERIC(12,4) | NN |  |  |  |
| latency_ms | NUMERIC(12,4) | yes |  |  |  |
| plan_node | VARCHAR(60) | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

### 2. CRM, Sales Team & Bookings

<a id="customers"></a>
#### customers  ·  6,119 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| full_name | VARCHAR(100) | NN |  |  |  |
| phone | VARCHAR(20) | NN |  |  |  |
| email | VARCHAR(120) | yes |  |  |  |
| cnic_enc | TEXT | yes |  |  |  |
| cnic_hash | CHAR(64) | yes | UQ |  |  |
| cnic_masked | VARCHAR(20) | yes |  |  |  |
| city | VARCHAR(60) | yes |  |  |  |
| address | TEXT | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |
| tax_status | VARCHAR(10) | NN |  |  | 'Filer' |
| is_blacklisted | BOOLEAN | NN |  |  | false |
| blacklist_reason | TEXT | yes |  |  |  |

- CHECK: `tax_status IN ('Filer', 'Non-Filer')`

<a id="campaigns"></a>
#### campaigns  ·  8 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| name | VARCHAR(100) | NN |  |  |  |
| source | VARCHAR(20) | NN |  |  |  |
| model_id | INT | yes | FK | car_models(id) |  |
| branch_id | INT | yes | FK | branches(id) |  |
| budget | NUMERIC(12,2) | NN |  |  | 0 |
| spend | NUMERIC(12,2) | NN |  |  | 0 |
| start_date | DATE | NN |  |  |  |
| end_date | DATE | yes |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Active' |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `status IN ('Active', 'Paused', 'Ended')`

<a id="inquiries"></a>
#### inquiries  ·  6,829 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| inquiry_no | VARCHAR(20) | NN | UQ |  |  |
| customer_id | INT | NN | FK | customers(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| model_id | INT | yes | FK | car_models(id) |  |
| inquiry_type | VARCHAR(15) | NN |  |  |  |
| source | VARCHAR(15) | NN |  |  | 'Walk-in' |
| campaign_id | INT | yes | FK | campaigns(id) |  |
| priority | VARCHAR(5) | NN |  |  | 'Warm' |
| status | VARCHAR(12) | NN |  |  | 'New' |
| consultant_id | INT | yes | FK | consultants(id) |  |
| budget_max | NUMERIC(14,2) | yes |  |  |  |
| notes | TEXT | yes |  |  |  |
| lost_reason | TEXT | yes |  |  |  |
| first_response_at | TIMESTAMPTZ | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |
| updated_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `inquiry_type IN ('Test Drive', 'Purchase', 'Trade-In', 'Service')`
- CHECK: `priority IN ('Hot', 'Warm', 'Cold')`
- CHECK: `source IN ('Website', 'Mobile App', 'Call Centre', 'Walk-in', 'PakWheels', 'Facebook', 'Instagram', 'YouTube', 'Referral')`
- CHECK: `status IN ('New', 'Contacted', 'Test Drive', 'Negotiation', 'Booked', 'Delivered', 'Lost')`

<a id="inquiry_status_history"></a>
#### inquiry_status_history  ·  27,975 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| inquiry_id | INT | NN | FK | inquiries(id) |  |
| from_status | VARCHAR(12) | yes |  |  |  |
| to_status | VARCHAR(12) | NN |  |  |  |
| changed_by | INT | yes | FK | users(id) |  |
| note | TEXT | yes |  |  |  |
| changed_at | TIMESTAMPTZ | NN |  |  | now() |

<a id="consultants"></a>
#### consultants  ·  26 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| user_id | INT | yes | FK UQ | users(id) |  |
| full_name | VARCHAR(100) | NN |  |  |  |
| phone | VARCHAR(20) | yes |  |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| specialization | VARCHAR(30) | NN |  |  |  |
| status | VARCHAR(12) | NN |  |  | 'Available' |
| max_active_leads | INT | NN |  |  | 25 |
| monthly_target | INT | NN |  |  | 8 |
| discount_limit | NUMERIC(12,2) | NN |  |  | 50000 |
| commission_rate | NUMERIC(5,2) | NN |  |  | 0.50 |
| joined_at | DATE | NN |  |  | CURRENT_DATE |

- CHECK: `specialization IN ('New Cars', 'Used Cars', 'Commercial Vehicles', 'Car Financing')`
- CHECK: `status IN ('Available', 'Assigned', 'Busy', 'Off Duty')`

<a id="lead_assignments"></a>
#### lead_assignments  ·  5,809 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| inquiry_id | INT | NN | FK | inquiries(id) |  |
| consultant_id | INT | NN | FK | consultants(id) |  |
| method | VARCHAR(10) | NN |  |  | 'Auto' |
| status | VARCHAR(12) | NN |  |  | 'Assigned' |
| assigned_by | INT | yes | FK | users(id) |  |
| assigned_at | TIMESTAMPTZ | NN |  |  | now() |
| closed_at | TIMESTAMPTZ | yes |  |  |  |

- CHECK: `method IN ('Auto', 'Manual')`
- CHECK: `status IN ('Assigned', 'Busy', 'Completed', 'Released')`

<a id="test_drives"></a>
#### test_drives  ·  4,171 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| inquiry_id | INT | NN | FK | inquiries(id) |  |
| model_id | INT | yes | FK | car_models(id) |  |
| vehicle_id | INT | yes | FK | vehicles(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| consultant_id | INT | yes | FK | consultants(id) |  |
| scheduled_at | TIMESTAMPTZ | NN |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Scheduled' |
| feedback | TEXT | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `status IN ('Scheduled', 'Completed', 'No Show', 'Cancelled')`

<a id="trade_ins"></a>
#### trade_ins  ·  183 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| trade_no | VARCHAR(20) | NN | UQ |  |  |
| inquiry_id | INT | yes | FK | inquiries(id) |  |
| customer_id | INT | NN | FK | customers(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| make | VARCHAR(40) | NN |  |  |  |
| model | VARCHAR(40) | NN |  |  |  |
| model_year | INT | NN |  |  |  |
| reg_no | VARCHAR(20) | yes |  |  |  |
| mileage_km | INT | yes |  |  |  |
| inspection_score | INT | yes |  |  |  |
| asking_price | NUMERIC(14,2) | yes |  |  |  |
| offered_value | NUMERIC(14,2) | NN |  |  |  |
| approved_value | NUMERIC(14,2) | yes |  |  |  |
| status | VARCHAR(16) | NN |  |  | 'Pending Approval' |
| evaluated_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `(((inspection_score >= 0) AND (inspection_score <= 100)))`
- CHECK: `status IN ('Pending Approval', 'Approved', 'Rejected', 'Applied', 'Added to Stock')`

<a id="bookings"></a>
#### bookings  ·  1,604 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| booking_no | VARCHAR(20) | NN | UQ |  |  |
| inquiry_id | INT | yes | FK | inquiries(id) |  |
| customer_id | INT | NN | FK | customers(id) |  |
| vehicle_id | INT | NN | FK | vehicles(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| consultant_id | INT | yes | FK | consultants(id) |  |
| price | NUMERIC(14,2) | NN |  |  |  |
| discount | NUMERIC(14,2) | NN |  |  | 0 |
| requested_discount | NUMERIC(14,2) | NN |  |  | 0 |
| discount_status | VARCHAR(10) | NN |  |  | 'None' |
| trade_in_id | INT | yes | FK | trade_ins(id) |  |
| trade_in_credit | NUMERIC(14,2) | NN |  |  | 0 |
| net_price | NUMERIC(14,2) | yes |  |  | GENERATED: ((price - discount) - trade_in_credit) |
| amount_paid | NUMERIC(14,2) | NN |  |  | 0 |
| payment_mode | VARCHAR(15) | NN |  |  | 'Full Cash' |
| financier | VARCHAR(60) | yes |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Booked' |
| promised_delivery | DATE | yes |  |  |  |
| booked_at | TIMESTAMPTZ | NN |  |  | now() |
| sold_at | TIMESTAMPTZ | yes |  |  |  |
| delivered_at | TIMESTAMPTZ | yes |  |  |  |
| cancelled_at | TIMESTAMPTZ | yes |  |  |  |
| cancel_reason | TEXT | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |

- CHECK: `((discount >= (0)))`
- CHECK: `discount_status IN ('None', 'Pending', 'Approved', 'Rejected')`
- CHECK: `payment_mode IN ('Full Cash', 'Bank Leasing', 'Installments')`
- CHECK: `((price > (0)))`
- CHECK: `status IN ('Booked', 'Sold', 'Delivered', 'Cancelled')`
- Partial UNIQUE index (business rule): `bookings USING btree (vehicle_id) WHERE ((status)::text = ANY ((ARRAY['Booked'::character varying, 'Sold'::character varying])::text[]))`
- Partial UNIQUE index (business rule): `bookings USING btree (customer_id) WHERE ((status)::text = ANY ((ARRAY['Booked'::character varying, 'Sold'::character varying])::text[]))`

### 3. Vehicle & Parts Inventory

<a id="car_models"></a>
#### car_models  ·  24 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| make | VARCHAR(40) | NN |  |  |  |
| model | VARCHAR(40) | NN |  |  |  |
| variant | VARCHAR(60) | NN |  |  |  |
| category | VARCHAR(20) | NN |  |  | 'Passenger' |
| body_type | VARCHAR(20) | yes |  |  |  |
| engine_cc | INT | yes |  |  |  |
| transmission | VARCHAR(10) | yes |  |  |  |
| fuel_type | VARCHAR(12) | yes |  |  | 'Petrol' |
| base_price | NUMERIC(14,2) | NN |  |  |  |
| is_popular | BOOLEAN | NN |  |  | false |
| min_stock | INT | NN |  |  | 2 |

- CHECK: `((base_price > (0)))`
- CHECK: `category IN ('Passenger', 'Commercial')`
- CHECK: `transmission IN ('Manual', 'Auto', 'CVT')`
- UNIQUE (make, model, variant)

<a id="vehicles"></a>
#### vehicles  ·  1,881 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| vin | VARCHAR(20) | NN | UQ |  |  |
| engine_no | VARCHAR(20) | NN | UQ |  |  |
| model_id | INT | NN | FK | car_models(id) |  |
| color | VARCHAR(30) | NN |  |  |  |
| model_year | INT | NN |  |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| condition | VARCHAR(5) | NN |  |  | 'New' |
| status | VARCHAR(12) | NN |  |  | 'Available' |
| purchase_cost | NUMERIC(14,2) | NN |  |  |  |
| dealer_margin | NUMERIC(14,2) | NN |  |  | 0 |
| list_price | NUMERIC(14,2) | NN |  |  |  |
| mileage_km | INT | NN |  |  | 0 |
| inspection_score | INT | yes |  |  |  |
| refurbishment_cost | NUMERIC(12,2) | NN |  |  | 0 |
| trade_in_id | INT | yes | FK | trade_ins(id) |  |
| received_at | DATE | NN |  |  | CURRENT_DATE |
| reserved_at | TIMESTAMPTZ | yes |  |  |  |
| sold_at | TIMESTAMPTZ | yes |  |  |  |
| delivered_at | TIMESTAMPTZ | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |
| updated_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `condition IN ('New', 'Used')`
- CHECK: `status IN ('Available', 'Reserved', 'In Transit', 'Sold', 'Delivered', 'On Rent')`

<a id="vehicle_transfers"></a>
#### vehicle_transfers  ·  22 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| transfer_no | VARCHAR(20) | NN | UQ |  |  |
| vehicle_id | INT | NN | FK | vehicles(id) |  |
| from_branch_id | INT | NN | FK | branches(id) |  |
| to_branch_id | INT | NN | FK | branches(id) |  |
| booking_id | INT | yes | FK | bookings(id) |  |
| reason | TEXT | yes |  |  |  |
| status | VARCHAR(16) | NN |  |  | 'Pending Approval' |
| requested_by | INT | yes | FK | users(id) |  |
| dispatched_at | TIMESTAMPTZ | yes |  |  |  |
| received_at | TIMESTAMPTZ | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((from_branch_id <> to_branch_id))`
- CHECK: `status IN ('Pending Approval', 'In Transit', 'Received', 'Rejected')`

<a id="parts"></a>
#### parts  ·  40 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| sku | VARCHAR(30) | NN | UQ |  |  |
| name | VARCHAR(120) | NN |  |  |  |
| item_type | VARCHAR(12) | NN |  |  |  |
| category | VARCHAR(40) | NN |  |  |  |
| brand | VARCHAR(40) | yes |  |  |  |
| is_oem | BOOLEAN | NN |  |  | true |
| unit_cost | NUMERIC(12,2) | NN |  |  |  |
| sale_price | NUMERIC(12,2) | NN |  |  |  |
| compatible_with | VARCHAR(120) | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `item_type IN ('Spare Part', 'Accessory')`
- CHECK: `((sale_price >= (0)))`
- CHECK: `((unit_cost >= (0)))`

<a id="part_stock"></a>
#### part_stock  ·  240 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| part_id | INT | NN | PK FK | parts(id) |  |
| branch_id | INT | NN | PK FK | branches(id) |  |
| quantity | INT | NN |  |  | 0 |
| min_threshold | INT | NN |  |  | 5 |
| bin_location | VARCHAR(20) | yes |  |  |  |
| updated_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((quantity >= 0))`

<a id="stock_movements"></a>
#### stock_movements  ·  902 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | BIGSERIAL | NN | PK |  |  |
| part_id | INT | NN | FK | parts(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| movement_type | VARCHAR(12) | NN |  |  |  |
| quantity | INT | NN |  |  |  |
| job_card_id | INT | yes | FK | job_cards(id) |  |
| reference | VARCHAR(60) | yes |  |  |  |
| balance_after | INT | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `movement_type IN ('Receive', 'Issue', 'Return', 'Transfer Out', 'Transfer In', 'Sale', 'Adjustment')`
- CHECK: `((quantity <> 0))`

<a id="purchase_orders"></a>
#### purchase_orders  ·  16 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| po_no | VARCHAR(20) | NN | UQ |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| supplier | VARCHAR(100) | NN |  |  |  |
| total_amount | NUMERIC(14,2) | NN |  |  | 0 |
| status | VARCHAR(16) | NN |  |  | 'Pending Approval' |
| notes | TEXT | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |
| received_at | TIMESTAMPTZ | yes |  |  |  |

- CHECK: `status IN ('Pending Approval', 'Approved', 'Received', 'Rejected')`

<a id="po_items"></a>
#### po_items  ·  48 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| po_id | INT | NN | FK | purchase_orders(id) |  |
| part_id | INT | NN | FK | parts(id) |  |
| quantity | INT | NN |  |  |  |
| unit_cost | NUMERIC(12,2) | NN |  |  |  |

- CHECK: `((quantity > 0))`

### 4. Service Workshop

<a id="service_bays"></a>
#### service_bays  ·  30 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| bay_no | VARCHAR(10) | NN |  |  |  |
| bay_type | VARCHAR(15) | NN |  |  | 'General' |
| status | VARCHAR(12) | NN |  |  | 'Free' |

- CHECK: `bay_type IN ('General', 'Express', 'Body & Paint', 'Diagnostics')`
- CHECK: `status IN ('Free', 'Occupied', 'Maintenance')`
- UNIQUE (branch_id, bay_no)

<a id="mechanics"></a>
#### mechanics  ·  35 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| full_name | VARCHAR(100) | NN |  |  |  |
| phone | VARCHAR(20) | yes |  |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| skill | VARCHAR(20) | NN |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Available' |

- CHECK: `skill IN ('General', 'Engine', 'Electrical', 'Body & Paint', 'Diagnostics')`
- CHECK: `status IN ('Available', 'Busy', 'Off Duty')`

<a id="job_cards"></a>
#### job_cards  ·  3,652 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| job_no | VARCHAR(20) | NN | UQ |  |  |
| customer_id | INT | NN | FK | customers(id) |  |
| vehicle_vin | VARCHAR(20) | yes |  |  |  |
| reg_no | VARCHAR(20) | yes |  |  |  |
| model_id | INT | yes | FK | car_models(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| bay_id | INT | yes | FK | service_bays(id) |  |
| mechanic_id | INT | yes | FK | mechanics(id) |  |
| service_type | VARCHAR(20) | NN |  |  |  |
| priority | VARCHAR(6) | NN |  |  | 'Normal' |
| is_warranty | BOOLEAN | NN |  |  | false |
| status | VARCHAR(12) | NN |  |  | 'Queued' |
| complaint | TEXT | yes |  |  |  |
| odometer_km | INT | yes |  |  |  |
| labour_charges | NUMERIC(12,2) | NN |  |  | 0 |
| parts_amount | NUMERIC(12,2) | NN |  |  | 0 |
| promised_at | TIMESTAMPTZ | yes |  |  |  |
| started_at | TIMESTAMPTZ | yes |  |  |  |
| completed_at | TIMESTAMPTZ | yes |  |  |  |
| delivered_at | TIMESTAMPTZ | yes |  |  |  |
| escalation_level | INT | NN |  |  | 0 |
| escalated_at | TIMESTAMPTZ | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `priority IN ('Normal', 'Urgent')`
- CHECK: `service_type IN ('Periodic Service', 'General Repair', 'Warranty Repair', 'Body & Paint', 'Electrical', 'PDI')`
- CHECK: `status IN ('Queued', 'In Progress', 'Completed', 'Delivered', 'Cancelled')`

<a id="job_parts"></a>
#### job_parts  ·  7,155 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| job_card_id | INT | NN | FK | job_cards(id) |  |
| part_id | INT | NN | FK | parts(id) |  |
| quantity | INT | NN |  |  |  |
| unit_price | NUMERIC(12,2) | NN |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Issued' |
| issued_by | INT | yes | FK | users(id) |  |
| issued_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((quantity > 0))`
- CHECK: `status IN ('Issued', 'Consumed', 'Returned')`

### 5. Finance, Installments & Recovery

<a id="payments"></a>
#### payments  ·  6,869 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| receipt_no | VARCHAR(20) | NN | UQ |  |  |
| booking_id | INT | yes | FK | bookings(id) |  |
| job_card_id | INT | yes | FK | job_cards(id) |  |
| installment_id | INT | yes | FK | installments(id) |  |
| customer_id | INT | NN | FK | customers(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| amount | NUMERIC(14,2) | NN |  |  |  |
| method | VARCHAR(15) | NN |  |  |  |
| purpose | VARCHAR(20) | NN |  |  |  |
| reference_no | VARCHAR(40) | yes |  |  |  |
| received_by | INT | yes | FK | users(id) |  |
| received_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((amount > (0)))`
- CHECK: `(((booking_id IS NOT NULL) OR (job_card_id IS NOT NULL)))`
- CHECK: `method IN ('Cash', 'Bank Transfer', 'POS', 'Cheque', 'Bank Lease')`
- CHECK: `purpose IN ('Booking Advance', 'Part Payment', 'Full Payment', 'Lease Disbursement', 'Installment', 'Service')`

<a id="invoices"></a>
#### invoices  ·  4,702 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| invoice_no | VARCHAR(20) | NN | UQ |  |  |
| invoice_type | VARCHAR(15) | NN |  |  |  |
| booking_id | INT | yes | FK UQ | bookings(id) |  |
| job_card_id | INT | yes | FK UQ | job_cards(id) |  |
| customer_id | INT | NN | FK | customers(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| subtotal | NUMERIC(14,2) | NN |  |  |  |
| tax_rate | NUMERIC(5,2) | NN |  |  | 18 |
| tax_amount | NUMERIC(14,2) | NN |  |  |  |
| total | NUMERIC(14,2) | NN |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Issued' |
| issued_by | INT | yes | FK | users(id) |  |
| issued_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `invoice_type IN ('Vehicle Sale', 'Service')`
- CHECK: `status IN ('Issued', 'Paid', 'Cancelled')`

<a id="ledger_transactions"></a>
#### ledger_transactions  ·  7,794 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | BIGSERIAL | NN | PK |  |  |
| txn_no | VARCHAR(24) | NN | UQ |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| category | VARCHAR(12) | NN |  |  |  |
| direction | VARCHAR(3) | NN |  |  |  |
| amount | NUMERIC(14,2) | NN |  |  |  |
| ref_type | VARCHAR(20) | yes |  |  |  |
| ref_id | INT | yes |  |  |  |
| description | TEXT | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((amount > (0)))`
- CHECK: `category IN ('Sale', 'Advance', 'Installment', 'Lease', 'Service', 'Expense', 'Procurement', 'Refund', 'Commission', 'Rental')`
- CHECK: `direction IN ('In', 'Out')`

<a id="installment_plans"></a>
#### installment_plans  ·  220 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| booking_id | INT | NN | FK UQ | bookings(id) |  |
| financier | VARCHAR(60) | NN |  |  |  |
| total_amount | NUMERIC(14,2) | NN |  |  |  |
| down_payment | NUMERIC(14,2) | NN |  |  |  |
| financed_amount | NUMERIC(14,2) | NN |  |  |  |
| markup_rate | NUMERIC(5,2) | NN |  |  | 0 |
| tenure_months | INT | NN |  |  |  |
| monthly_amount | NUMERIC(14,2) | NN |  |  |  |
| start_date | DATE | NN |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Active' |
| created_at | TIMESTAMPTZ | NN |  |  | now() |
| recovery_stage | VARCHAR(16) | NN |  |  | 'Normal' |
| recovery_officer_id | INT | yes | FK | users(id) |  |

- CHECK: `recovery_stage IN ('Normal', 'Follow-up', 'Final Notice', 'Legal Notice', 'Repossession', 'Settled')`
- CHECK: `status IN ('Active', 'Completed', 'Defaulted')`
- CHECK: `(((tenure_months >= 1) AND (tenure_months <= 84)))`

<a id="installments"></a>
#### installments  ·  4,554 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| plan_id | INT | NN | FK | installment_plans(id) |  |
| seq_no | INT | NN |  |  |  |
| due_date | DATE | NN |  |  |  |
| amount | NUMERIC(14,2) | NN |  |  |  |
| paid_amount | NUMERIC(14,2) | NN |  |  | 0 |
| paid_at | TIMESTAMPTZ | yes |  |  |  |
| status | VARCHAR(8) | NN |  |  | 'Pending' |
| reminder_sent_at | TIMESTAMPTZ | yes |  |  |  |

- CHECK: `status IN ('Pending', 'Partial', 'Paid')`
- UNIQUE (plan_id, seq_no)

<a id="recovery_actions"></a>
#### recovery_actions  ·  232 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| plan_id | INT | NN | FK | installment_plans(id) |  |
| customer_id | INT | NN | FK | customers(id) |  |
| action_type | VARCHAR(20) | NN |  |  |  |
| outcome | VARCHAR(80) | yes |  |  |  |
| notes | TEXT | yes |  |  |  |
| promise_date | DATE | yes |  |  |  |
| promise_amount | NUMERIC(14,2) | yes |  |  |  |
| promise_status | VARCHAR(8) | yes |  |  |  |
| officer_id | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `action_type IN ('Call', 'SMS', 'WhatsApp', 'Visit', 'Promise to Pay', 'Final Notice', 'Legal Notice', 'Repossession', 'Payment', 'Note')`
- CHECK: `promise_status IN ('Open', 'Kept', 'Broken')`

<a id="expenses"></a>
#### expenses  ·  871 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| expense_no | VARCHAR(20) | NN | UQ |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| category | VARCHAR(30) | NN |  |  |  |
| amount | NUMERIC(14,2) | NN |  |  |  |
| vendor | VARCHAR(100) | yes |  |  |  |
| description | TEXT | yes |  |  |  |
| expense_date | DATE | NN |  |  | CURRENT_DATE |
| receipt_ref | VARCHAR(60) | yes |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Approved' |
| created_by | INT | yes | FK | users(id) |  |
| approved_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((amount > (0)))`
- CHECK: `category IN ('Manufacturer Procurement', 'Car Carrier Transport', 'Test-Drive Fuel', 'Staff Commissions', 'Workshop Consumables', 'Showroom Utilities', 'Marketing', 'Salaries', 'Maintenance', 'Other')`
- CHECK: `status IN ('Pending', 'Approved', 'Rejected')`

<a id="branch_budgets"></a>
#### branch_budgets  ·  60 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| branch_id | INT | NN | FK | branches(id) |  |
| month | DATE | NN |  |  |  |
| amount | NUMERIC(14,2) | NN |  |  |  |
| alerted | BOOLEAN | NN |  |  | false |

- CHECK: `((amount >= (0)))`
- CHECK: `((EXTRACT(day FROM month) = (1)))`
- UNIQUE (branch_id, month)

### 6. Approvals, Alerts & Messaging

<a id="approvals"></a>
#### approvals  ·  168 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| request_no | VARCHAR(20) | NN | UQ |  |  |
| request_type | VARCHAR(20) | NN |  |  |  |
| ref_type | VARCHAR(20) | NN |  |  |  |
| ref_id | INT | NN |  |  |  |
| branch_id | INT | yes | FK | branches(id) |  |
| amount | NUMERIC(14,2) | yes |  |  |  |
| details | JSONB | NN |  |  | '{}' |
| reason | TEXT | yes |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Pending' |
| requested_by | INT | yes | FK | users(id) |  |
| requested_at | TIMESTAMPTZ | NN |  |  | now() |
| decided_by | INT | yes | FK | users(id) |  |
| decided_at | TIMESTAMPTZ | yes |  |  |  |
| decision_note | TEXT | yes |  |  |  |

- CHECK: `request_type IN ('Discount', 'Vehicle Transfer', 'Booking Refund', 'Procurement', 'Trade-In Valuation', 'Expense')`
- CHECK: `status IN ('Pending', 'Approved', 'Rejected')`

<a id="alerts"></a>
#### alerts  ·  1,130 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| alert_type | VARCHAR(20) | NN |  |  |  |
| severity | VARCHAR(8) | NN |  |  | 'Warning' |
| title | VARCHAR(150) | NN |  |  |  |
| message | TEXT | yes |  |  |  |
| branch_id | INT | yes | FK | branches(id) |  |
| ref_type | VARCHAR(20) | yes |  |  |  |
| ref_id | INT | yes |  |  |  |
| is_read | BOOLEAN | NN |  |  | false |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `severity IN ('Info', 'Warning', 'Critical')`

<a id="message_templates"></a>
#### message_templates  ·  13 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| code | VARCHAR(30) | NN | UQ |  |  |
| name | VARCHAR(80) | NN |  |  |  |
| channel | VARCHAR(10) | NN |  |  | 'WhatsApp' |
| body | TEXT | NN |  |  |  |

- CHECK: `channel IN ('WhatsApp', 'SMS')`

<a id="messages"></a>
#### messages  ·  588 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | BIGSERIAL | NN | PK |  |  |
| channel | VARCHAR(10) | NN |  |  |  |
| to_phone | VARCHAR(20) | NN |  |  |  |
| customer_id | INT | yes | FK | customers(id) |  |
| template_code | VARCHAR(30) | yes |  |  |  |
| body | TEXT | NN |  |  |  |
| status | VARCHAR(8) | NN |  |  | 'Sent' |
| ref_type | VARCHAR(20) | yes |  |  |  |
| ref_id | INT | yes |  |  |  |
| sent_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `channel IN ('WhatsApp', 'SMS')`
- CHECK: `status IN ('Queued', 'Sent', 'Failed')`

<a id="daily_logs"></a>
#### daily_logs  ·  7 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| user_id | INT | NN | FK | users(id) |  |
| branch_id | INT | yes | FK | branches(id) |  |
| log_date | DATE | NN |  |  | CURRENT_DATE |
| title | VARCHAR(150) | NN |  |  |  |
| body | TEXT | yes |  |  |  |
| tag | VARCHAR(12) | NN |  |  | 'General' |
| is_pinned | BOOLEAN | NN |  |  | false |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `tag IN ('Handover', 'VIP Client', 'Issue', 'Reminder', 'General')`

### 7. Compliance, Tracking & Rentals

<a id="vehicle_registrations"></a>
#### vehicle_registrations  ·  1,421 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| booking_id | INT | NN | FK UQ | bookings(id) |  |
| vehicle_id | INT | NN | FK | vehicles(id) |  |
| province | VARCHAR(12) | NN |  |  |  |
| excise_office | VARCHAR(80) | yes |  |  |  |
| status | VARCHAR(20) | NN |  |  | 'Docs Pending' |
| reg_no | VARCHAR(20) | yes |  |  |  |
| tax_status | VARCHAR(10) | NN |  |  | 'Filer' |
| withholding_tax | NUMERIC(12,2) | NN |  |  | 0 |
| registration_fee | NUMERIC(12,2) | NN |  |  | 0 |
| token_tax | NUMERIC(12,2) | NN |  |  | 0 |
| taxes_paid | BOOLEAN | NN |  |  | false |
| insurance_company | VARCHAR(60) | yes |  |  |  |
| insurance_policy | VARCHAR(40) | yes |  |  |  |
| insurance_expiry | DATE | yes |  |  |  |
| tracker_company | VARCHAR(40) | yes |  |  |  |
| tracker_installed | BOOLEAN | NN |  |  | false |
| file_delivered | BOOLEAN | NN |  |  | false |
| step_dates | JSONB | NN |  |  | '{}' |
| remarks | TEXT | yes |  |  |  |
| updated_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `province IN ('Punjab', 'Sindh', 'ICT', 'KPK', 'Balochistan')`
- CHECK: `status IN ('Docs Pending', 'Submitted to Excise', 'Biometric Done', 'Number Issued', 'Plates Received', 'Handed Over')`

<a id="tax_slabs"></a>
#### tax_slabs  ·  9 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| min_cc | INT | NN |  |  |  |
| max_cc | INT | NN |  |  |  |
| wht_filer | NUMERIC(12,2) | NN |  |  |  |
| wht_nonfiler | NUMERIC(12,2) | NN |  |  |  |
| token_tax | NUMERIC(10,2) | NN |  |  |  |
| reg_fee_pct | NUMERIC(5,2) | NN |  |  | 1.0 |

- CHECK: `((max_cc >= min_cc))`

<a id="tracker_devices"></a>
#### tracker_devices  ·  58 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| device_code | VARCHAR(20) | NN | UQ |  |  |
| imei | VARCHAR(20) | NN | UQ |  |  |
| sim_number | VARCHAR(20) | yes |  |  |  |
| sim_network | VARCHAR(12) | yes |  |  |  |
| provider | VARCHAR(40) | NN |  |  | 'TPL Trakker' |
| model | VARCHAR(40) | yes |  |  |  |
| branch_id | INT | yes | FK | branches(id) |  |
| status | VARCHAR(10) | NN |  |  | 'Available' |
| assigned_unit_id | INT | yes | FK | tracked_units(id) |  |
| installed_at | TIMESTAMPTZ | yes |  |  |  |
| notes | TEXT | yes |  |  |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `(((imei) ~ '^[0-9]{15}$'))`
- CHECK: `sim_network IN ('Jazz', 'Zong', 'Telenor', 'Ufone', 'Onic')`
- CHECK: `status IN ('Available', 'Assigned', 'Faulty', 'Retired')`

<a id="tracked_units"></a>
#### tracked_units  ·  43 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| unit_code | VARCHAR(20) | NN | UQ |  |  |
| unit_type | VARCHAR(20) | NN |  |  |  |
| label | VARCHAR(120) | NN |  |  |  |
| vehicle_id | INT | yes | FK | vehicles(id) |  |
| transfer_id | INT | yes | FK | vehicle_transfers(id) |  |
| branch_id | INT | yes | FK | branches(id) |  |
| driver_name | VARCHAR(80) | yes |  |  |  |
| driver_phone | VARCHAR(20) | yes |  |  |  |
| tracker_provider | VARCHAR(40) | yes |  |  | 'TPL Trakker' |
| route_code | VARCHAR(30) | yes |  |  |  |
| cargo | TEXT | yes |  |  |  |
| status | VARCHAR(10) | NN |  |  | 'Moving' |
| lat | NUMERIC(9,6) | yes |  |  |  |
| lng | NUMERIC(9,6) | yes |  |  |  |
| speed_kmh | NUMERIC(5,1) | yes |  |  | 0 |
| heading | NUMERIC(5,1) | yes |  |  | 0 |
| odometer_km | NUMERIC(10,1) | yes |  |  | 0 |
| last_ping | TIMESTAMPTZ | yes |  |  | now() |
| is_active | BOOLEAN | NN |  |  | true |
| tracker_device_id | INT | yes | FK | tracker_devices(id) |  |

- CHECK: `status IN ('Moving', 'Idle', 'Stopped', 'Offline', 'Arrived')`
- CHECK: `unit_type IN ('Car Carrier', 'Test Drive', 'Customer Car', 'Workshop Van', 'Demo Car', 'Rental Car')`
- Partial UNIQUE index (business rule): `tracked_units USING btree (tracker_device_id) WHERE (is_active AND (tracker_device_id IS NOT NULL))`

<a id="tracking_points"></a>
#### tracking_points  ·  8,673 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | BIGSERIAL | NN | PK |  |  |
| unit_id | INT | NN | FK | tracked_units(id) |  |
| lat | NUMERIC(9,6) | NN |  |  |  |
| lng | NUMERIC(9,6) | NN |  |  |  |
| speed_kmh | NUMERIC(5,1) | yes |  |  |  |
| at | TIMESTAMPTZ | NN |  |  | now() |

<a id="rentals"></a>
#### rentals  ·  3 rows in demo data

| Column | Type | Null | Key | References | Default / generated |
|---|---|---|---|---|---|
| id | SERIAL | NN | PK |  |  |
| rental_no | VARCHAR(20) | NN | UQ |  |  |
| vehicle_id | INT | NN | FK | vehicles(id) |  |
| customer_id | INT | NN | FK | customers(id) |  |
| branch_id | INT | NN | FK | branches(id) |  |
| tracker_device_id | INT | NN | FK | tracker_devices(id) |  |
| unit_id | INT | yes | FK | tracked_units(id) |  |
| driver_name | VARCHAR(80) | yes |  |  |  |
| driver_licence | VARCHAR(30) | yes |  |  |  |
| purpose | VARCHAR(20) | NN |  |  | 'Self-drive' |
| start_at | TIMESTAMPTZ | NN |  |  | now() |
| due_back | TIMESTAMPTZ | NN |  |  |  |
| daily_rate | NUMERIC(12,2) | NN |  |  |  |
| security_deposit | NUMERIC(12,2) | NN |  |  | 0 |
| km_out | INT | NN |  |  | 0 |
| km_in | INT | yes |  |  |  |
| fuel_out | VARCHAR(8) | yes |  |  | 'Full' |
| status | VARCHAR(10) | NN |  |  | 'Active' |
| returned_at | TIMESTAMPTZ | yes |  |  |  |
| days_charged | INT | yes |  |  |  |
| late_fee | NUMERIC(12,2) | NN |  |  | 0 |
| damage_charge | NUMERIC(12,2) | NN |  |  | 0 |
| total_charge | NUMERIC(14,2) | yes |  |  |  |
| notes | TEXT | yes |  |  |  |
| created_by | INT | yes | FK | users(id) |  |
| created_at | TIMESTAMPTZ | NN |  |  | now() |

- CHECK: `((due_back > start_at))`
- CHECK: `((daily_rate > (0)))`
- CHECK: `purpose IN ('Self-drive', 'With driver', 'Corporate', 'Wedding / event', 'Replacement car')`
- CHECK: `((security_deposit >= (0)))`
- CHECK: `status IN ('Active', 'Returned', 'Cancelled')`
- Partial UNIQUE index (business rule): `rentals USING btree (vehicle_id) WHERE ((status)::text = 'Active'::text)`
- Partial UNIQUE index (business rule): `rentals USING btree (tracker_device_id) WHERE ((status)::text = 'Active'::text)`
