import { Router } from 'express';
import { one, many, query, tx, dbMode } from '../db.js';
import { checkPassword, signToken, authenticate, permsFor, can, canF, featureMap, branchScope } from '../security.js';
import { h, HttpError, where, sseHandler } from '../lib.js';

const r = Router();

// ---------------- auth ---------------------------------------------------
r.post('/auth/login', h(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new HttpError(400, 'Email and password are required');
  const u = await one(`select u.*, r.code as role_code from users u join roles r on r.id = u.role_id where lower(u.email) = lower($1)`, [email.trim()]);
  if (!u) throw new HttpError(401, 'Invalid email or password');
  if (!u.is_active) throw new HttpError(403, 'This account has been disabled by the administrator');
  if (u.failed_attempts >= 5) throw new HttpError(423, 'Account locked after 5 failed attempts — ask an administrator to reset your password');
  if (!checkPassword(password, u.password_hash)) {
    await query('update users set failed_attempts = failed_attempts + 1 where id = $1', [u.id]);
    await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'LOGIN_FAILED', 'Wrong password', $2)`, [u.id, req.ip]);
    throw new HttpError(401, `Invalid email or password (${4 - u.failed_attempts} attempts left)`);
  }
  await query('update users set failed_attempts = 0, last_login_at = now() where id = $1', [u.id]);
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'LOGIN', 'Signed in', $2)`, [u.id, req.ip]);
  res.json({ token: signToken(u) });
}));

r.get('/events', authenticate, sseHandler);

r.use(authenticate);

r.get('/auth/me', h(async (req, res) => {
  res.json({ user: req.user, permissions: req.user.role_code === 'admin' ? 'all' : permsFor(req.user.role_code), features: featureMap(req.user), dbMode: dbMode() });
}));

r.post('/auth/logout', h(async (req, res) => {
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'LOGOUT', 'Signed out', $2)`, [req.user.id, req.ip]);
  res.json({ ok: true });
}));

// ---------------- lookups for forms --------------------------------------
r.get('/meta', h(async (req, res) => {
  const [branches, models, consultants, roles, templates, mechanics] = await Promise.all([
    many('select id, code, name, city, has_showroom, has_workshop, is_warehouse from branches order by id'),
    many('select id, make, model, variant, category, body_type, base_price, is_popular, transmission, engine_cc from car_models order by make, model, base_price'),
    many('select id, full_name, branch_id, specialization, status, discount_limit from consultants order by full_name'),
    many('select id, code, name from roles order by id'),
    many('select code, name, channel, body from message_templates order by id'),
    many('select id, full_name, branch_id, skill, status from mechanics order by full_name'),
  ]);
  res.json({
    branches, models, consultants, roles, templates, mechanics,
    banks: ['Meezan Bank – Car Ijarah', 'HBL CarLoan', 'Bank Alfalah – Alfalah Auto', 'MCB Car4U', 'UBL Drive', 'Faysal Bank – Car Ijarah'],
    enums: {
      inquiryTypes: ['Test Drive', 'Purchase', 'Trade-In', 'Service'],
      inquiryStatus: ['New', 'Contacted', 'Test Drive', 'Negotiation', 'Booked', 'Delivered', 'Lost'],
      sources: ['Walk-in', 'Website', 'Mobile App', 'Call Centre', 'PakWheels', 'Facebook', 'Instagram', 'YouTube', 'Referral'],
      priorities: ['Hot', 'Warm', 'Cold'],
      paymentModes: ['Full Cash', 'Bank Leasing', 'Installments'],
      paymentMethods: ['Cash', 'Bank Transfer', 'POS', 'Cheque', 'Bank Lease'],
      specializations: ['New Cars', 'Used Cars', 'Commercial Vehicles', 'Car Financing'],
      serviceTypes: ['Periodic Service', 'General Repair', 'Warranty Repair', 'Body & Paint', 'Electrical', 'PDI'],
      expenseCategories: ['Manufacturer Procurement', 'Car Carrier Transport', 'Test-Drive Fuel', 'Staff Commissions', 'Workshop Consumables', 'Showroom Utilities', 'Marketing', 'Salaries', 'Maintenance', 'Other'],
      colors: ['Super White', 'Pearl White', 'Silver Metallic', 'Grey Metallic', 'Graphite Grey', 'Attitude Black', 'Crimson Red', 'Blue Mica', 'Meteoroid Grey'],
      skills: ['General', 'Engine', 'Electrical', 'Body & Paint', 'Diagnostics'],
    },
  });
}));

// ---------------- alerts -------------------------------------------------
r.get('/alerts', h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, '(branch_id = ? or branch_id is null)', b);
  if (req.query.unread === '1') w.add('not is_read');
  w.when(req.query.type, 'alert_type = ?', req.query.type);
  const rows = await many(`select * from alerts ${w.sql} order by is_read, created_at desc limit 200`, w.params);
  const counts = await one(`select count(*) filter (where not is_read) as unread from alerts ${w.sql}`, w.params);
  res.json({ rows, unread: counts.unread });
}));
r.post('/alerts/:id/read', h(async (req, res) => {
  await query('update alerts set is_read = true where id = $1', [req.params.id]);
  res.json({ ok: true });
}));
r.post('/alerts/read-all', h(async (req, res) => {
  const b = branchScope(req.user);
  await query(`update alerts set is_read = true where not is_read ${b ? 'and (branch_id = $1 or branch_id is null)' : ''}`, b ? [b] : []);
  res.json({ ok: true });
}));

// ---------------- dashboard ----------------------------------------------
r.get('/dashboard', h(async (req, res) => {
  const u = req.user;
  const b = branchScope(u, req.query.branch_id);
  const bf = (col = 'branch_id') => (b ? `and ${col} = ${Number(b)}` : '');
  const mine = u.role_code === 'sales' && u.consultant_id ? `and consultant_id = ${Number(u.consultant_id)}` : '';

  const kpi = await one(`
    select
      (select count(*) from inquiries where created_at >= current_date ${bf()} ${mine}) as inquiries_today,
      (select count(*) from inquiries where created_at >= current_date - 1 and created_at < current_date ${bf()} ${mine}) as inquiries_yesterday,
      (select count(*) from inquiries where status = 'New' ${bf()} ${mine}) as new_leads,
      (select count(*) from inquiries where priority = 'Hot' and status in ('New','Contacted','Test Drive','Negotiation') ${bf()} ${mine}) as hot_leads,
      (select count(*) from bookings where status in ('Booked','Sold') ${bf()} ${mine}) as active_bookings,
      (select count(*) from bookings where status = 'Booked' and promised_delivery < current_date ${bf()} ${mine}) as overdue_deliveries,
      (select count(*) from bookings where delivered_at >= date_trunc('month', now()) ${bf()} ${mine}) as delivered_mtd,
      (select count(*) from vehicles where status = 'Available' ${bf()}) as available_vehicles,
      (select count(*) from vehicles where status = 'Reserved' ${bf()}) as reserved_vehicles,
      (select count(*) from vehicles where status = 'In Transit') as in_transit,
      (select count(*) from service_bays where status = 'Free' ${bf()}) as free_bays,
      (select count(*) from service_bays where status = 'Occupied' ${bf()}) as occupied_bays,
      (select count(*) from service_bays where 1=1 ${bf()}) as total_bays,
      (select count(*) from job_cards where status in ('Queued','In Progress') ${bf()}) as open_jobs,
      (select count(*) from job_cards where status = 'Queued' ${bf()}) as queued_jobs,
      (select count(*) from job_cards where status in ('Queued','In Progress') and promised_at < now() ${bf()}) as overdue_jobs,
      (select count(*) from approvals where status = 'Pending' ${bf()}) as pending_approvals,
      (select count(*) from vw_low_stock_parts where 1=1 ${bf()}) as low_stock_parts,
      (select coalesce(sum(amount),0) from ledger_transactions where direction='In'  and created_at >= date_trunc('month', now()) ${bf()}) as revenue_mtd,
      (select coalesce(sum(amount),0) from ledger_transactions where direction='Out' and created_at >= date_trunc('month', now()) ${bf()}) as outflow_mtd,
      (select coalesce(sum(amount),0) from ledger_transactions where direction='In'  and created_at >= date_trunc('month', now()) - interval '1 month' and created_at < now() - interval '1 month' ${bf()}) as revenue_prev_mtd
  `);

  const money = await one(`
    select coalesce(sum(amount) filter (where category = 'Advance'), 0) as advances,
           coalesce(sum(amount) filter (where category in ('Sale','Lease')), 0) as sales,
           coalesce(sum(amount) filter (where category = 'Installment'), 0) as installments,
           coalesce(sum(amount) filter (where category = 'Service'), 0) as service,
           coalesce(sum(amount) filter (where direction = 'Out'), 0) as outflow,
           coalesce(sum(case when direction = 'In' then amount else -amount end), 0) as net
      from ledger_transactions where created_at >= current_date ${bf()}`);

  const trend = await many(`
    with days as (select generate_series(current_date - 29, current_date, interval '1 day')::date as d)
    select to_char(d, 'DD Mon') as day,
      (select count(*) from inquiries i where i.created_at >= d and i.created_at < d + 1 ${bf('i.branch_id')} ${mine.replace('consultant_id', 'i.consultant_id')}) as inquiries,
      (select count(*) from bookings k where k.booked_at >= d and k.booked_at < d + 1 ${bf('k.branch_id')} ${mine.replace('consultant_id', 'k.consultant_id')}) as bookings,
      (select count(*) from bookings k where k.delivered_at >= d and k.delivered_at < d + 1 ${bf('k.branch_id')} ${mine.replace('consultant_id', 'k.consultant_id')}) as deliveries
    from days order by d`);

  const cashflow = await many(`
    with m as (select generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month')::date as mo)
    select to_char(mo, 'Mon YY') as month,
      (select coalesce(sum(amount),0) from ledger_transactions l where l.direction='In'  and l.created_at >= mo and l.created_at < mo + interval '1 month' ${bf('l.branch_id')}) as inflow,
      (select coalesce(sum(amount),0) from ledger_transactions l where l.direction='Out' and l.created_at >= mo and l.created_at < mo + interval '1 month' ${bf('l.branch_id')}) as outflow
    from m order by mo`);

  const pipeline = await many(`select status, count(*) as count from inquiries where created_at >= now() - interval '90 days' ${bf()} ${mine} group by status`);
  const sources = await many(`select source, count(*) as count from inquiries where created_at >= now() - interval '30 days' ${bf()} ${mine} group by source order by 2 desc`);
  const topModels = await many(`
    select m.make || ' ' || m.model as model, count(*) as bookings from bookings k join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id
     where k.booked_at >= now() - interval '30 days' and k.status <> 'Cancelled' ${bf('k.branch_id')} group by 1 order by 2 desc limit 8`);
  const branchStock = await many(`
    select b.id, b.name, b.city,
       count(v.id) filter (where v.status = 'Available' and v.condition = 'New') as new_available,
       count(v.id) filter (where v.status = 'Available' and v.condition = 'Used') as used_available,
       count(v.id) filter (where v.status = 'Reserved') as reserved,
       count(v.id) filter (where v.status = 'Sold') as ready_for_delivery
      from branches b left join vehicles v on v.branch_id = b.id
     where b.has_showroom group by b.id order by b.id`);
  const alerts = await many(`select * from alerts where not is_read ${b ? `and (branch_id = ${Number(b)} or branch_id is null)` : ''} order by case severity when 'Critical' then 0 when 'Warning' then 1 else 2 end, created_at desc limit 8`);
  const recent = await many(`select id, inquiry_no, customer_name, make, model, inquiry_type, status, priority, branch_name, created_at, consultant_name
                               from vw_inquiry_pipeline where 1=1 ${bf()} ${mine} order by created_at desc limit 8`);
  let me = null;
  if (u.consultant_id) {
    me = await one(`select * from vw_consultant_performance where id = $1`, [u.consultant_id]);
    me.upcoming = await many(`select t.*, c.full_name as customer_name, m.make, m.model from test_drives t join inquiries i on i.id = t.inquiry_id join customers c on c.id = i.customer_id
                                left join car_models m on m.id = t.model_id where t.consultant_id = $1 and t.status = 'Scheduled' order by scheduled_at limit 6`, [u.consultant_id]);
  }
  res.json({ kpi, money, trend, cashflow, pipeline, sources, topModels, branchStock, alerts, recent, me, scope: b });
}));

// live stock ticker
r.get('/stock/live', h(async (req, res) => {
  const rows = await many(`select * from vw_live_branch_stock order by branch_id, make, model, variant`);
  res.json({ rows, at: new Date().toISOString() });
}));

// global search (topbar)
r.get('/search', h(async (req, res) => {
  const s = `%${(req.query.q || '').trim()}%`;
  if (s.length < 4) return res.json({ results: [] });
  const b = branchScope(req.user);
  const bf = b ? `and branch_id = ${Number(b)}` : '';
  const [inq, bk, veh, jobs] = await Promise.all([
    can(req.user, 'crm') ? many(`select id, inquiry_no as title, customer_name || ' · ' || coalesce(make || ' ' || model, inquiry_type) as subtitle from vw_inquiry_pipeline where (inquiry_no ilike $1 or customer_name ilike $1 or customer_phone ilike $1) ${bf} order by id desc limit 5`, [s]) : [],
    can(req.user, 'crm') ? many(`select k.id, k.booking_no as title, c.full_name || ' · ' || k.status as subtitle from bookings k join customers c on c.id = k.customer_id where (k.booking_no ilike $1 or c.full_name ilike $1) ${bf.replace('branch_id', 'k.branch_id')} order by k.id desc limit 5`, [s]) : [],
    can(req.user, 'inventory') ? many(`select id, vin as title, make || ' ' || model || ' ' || variant || ' · ' || status || ' · ' || branch_name as subtitle from vw_sales_stock where (vin ilike $1 or engine_no ilike $1 or model ilike $1) and status <> 'Delivered' ${bf} limit 5`, [s]) : [],
    can(req.user, 'workshop') ? many(`select j.id, j.job_no as title, coalesce(j.reg_no,'') || ' · ' || j.status as subtitle from job_cards j where (j.job_no ilike $1 or j.reg_no ilike $1) ${bf.replace('branch_id', 'j.branch_id')} order by j.id desc limit 5`, [s]) : [],
  ]);
  res.json({ results: [
    ...inq.map((x) => ({ ...x, type: 'Inquiry', link: `/crm/inquiries?open=${x.id}` })),
    ...bk.map((x) => ({ ...x, type: 'Booking', link: `/crm/bookings?open=${x.id}` })),
    ...veh.map((x) => ({ ...x, type: 'Vehicle', link: `/stock/vehicles?open=${x.id}` })),
    ...jobs.map((x) => ({ ...x, type: 'Job Card', link: `/workshop/jobs?open=${x.id}` })),
  ] });
}));

export default r;
