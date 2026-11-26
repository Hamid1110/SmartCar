import { Router } from 'express';
import { one, many, query, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope, loadPermissions, featureDefault, roleOverride, userOverride, permsFor, maskPhone } from '../security.js';
import { FEATURES } from '../features.js';
import { h, HttpError, where, paginate, required, num, emit, sendMessage, pkr } from '../lib.js';
import { live, trailOf, setOffline, routePath } from '../tracking.js';

const r = Router();
export const publicRoutes = Router();

// ======================== BRANDING =======================================
const SETTINGS_FIELDS = ['company_name', 'short_name', 'logo_text', 'logo_data', 'tagline', 'primary_color', 'ntn', 'strn', 'head_office', 'uan', 'email', 'website',
  'whatsapp_number', 'whatsapp_display_name', 'whatsapp_about', 'whatsapp_hours', 'whatsapp_verified', 'message_signature', 'invoice_footer',
  'kibor_rate', 'late_delivery_spread', 'late_fee_daily_pct', 'grace_days'];

publicRoutes.get('/branding', h(async (req, res) => {
  res.json((await one('select * from company_settings where id = 1')) || {});
}));

r.put('/settings', requireFeature('security.branding.edit'), h(async (req, res) => {
  const b = req.body || {};
  if (b.logo_data && b.logo_data.length > 400000) throw new HttpError(400, 'Logo image is too large (max ~300 KB)');
  if (b.primary_color && !/^#[0-9a-f]{6}$/i.test(b.primary_color)) throw new HttpError(400, 'Colour must be a hex value like #2563eb');
  const keys = SETTINGS_FIELDS.filter((k) => k in b);
  if (!keys.length) throw new HttpError(400, 'Nothing to update');
  const row = await tx((q) => q.one(`update company_settings set ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() where id = 1 returning *`,
    keys.map((k) => (b[k] === '' ? null : b[k]))), req.user.id);
  emit('branding');
  res.json(row);
}));

// ======================== FEATURE PERMISSIONS ============================
r.get('/features', requireFeature('security.features.view'), h(async (req, res) => {
  const roles = await many('select id, code, name from roles order by id');
  res.json({
    catalog: FEATURES.map(({ key, page, label, kind, module, action }) => ({ key, page, label, kind, module, action })),
    roles: roles.map((ro) => ({
      ...ro,
      moduleRead: Object.fromEntries(Object.entries(permsFor(ro.code)).map(([m, p]) => [m, ro.code === 'admin' || p.read])),
      values: Object.fromEntries(FEATURES.map((f) => {
        const def = featureDefault(ro.code, f);
        const ov = roleOverride(ro.code, f.key);
        return [f.key, { def, override: ov ?? null, effective: ro.code === 'admin' ? true : (ov ?? def) }];
      })),
    })),
  });
}));

r.put('/roles/:id/features', requireFeature('security.features.edit'), h(async (req, res) => {
  const changes = req.body?.changes || {};
  await tx(async (q) => {
    const role = await q.one('select * from roles where id = $1', [req.params.id]);
    if (!role) throw new HttpError(404, 'Role not found');
    if (role.code === 'admin') throw new HttpError(400, 'Administrator always has every feature');
    for (const [key, val] of Object.entries(changes)) {
      if (!FEATURES.some((f) => f.key === key)) continue;
      if (val === null) await q('delete from role_features where role_id = $1 and feature_key = $2', [role.id, key]);
      else await q(`insert into role_features(role_id, feature_key, allowed) values ($1,$2,$3) on conflict (role_id, feature_key) do update set allowed = excluded.allowed`, [role.id, key, !!val]);
    }
  }, req.user.id);
  await loadPermissions();
  emit('security');
  res.json({ ok: true });
}));

r.get('/users/:id/features', requireFeature('security.features.view'), h(async (req, res) => {
  const u = await one('select u.id, u.full_name, r.code as role_code, r.name as role_name from users u join roles r on r.id = u.role_id where u.id = $1', [req.params.id]);
  if (!u) throw new HttpError(404, 'User not found');
  res.json({
    user: u,
    values: Object.fromEntries(FEATURES.map((f) => [f.key, { role: u.role_code === 'admin' ? true : (roleOverride(u.role_code, f.key) ?? featureDefault(u.role_code, f)), override: userOverride(u.id, f.key) ?? null, effective: canF(u, f.key) }])),
  });
}));

r.put('/users/:id/features', requireFeature('security.features.edit'), h(async (req, res) => {
  const changes = req.body?.changes || {};
  await tx(async (q) => {
    for (const [key, val] of Object.entries(changes)) {
      if (!FEATURES.some((f) => f.key === key)) continue;
      if (val === null) await q('delete from user_features where user_id = $1 and feature_key = $2', [req.params.id, key]);
      else await q(`insert into user_features(user_id, feature_key, allowed) values ($1,$2,$3) on conflict (user_id, feature_key) do update set allowed = excluded.allowed`, [req.params.id, key, !!val]);
    }
  }, req.user.id);
  await loadPermissions();
  emit('security');
  res.json({ ok: true });
}));

// ======================== LIVE FLEET MAP =================================
r.get('/tracking/units', requireFeature('tracking.view'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const showCustomers = canF(req.user, 'tracking.customer_cars');
  const showDriver = canF(req.user, 'tracking.driver');
  const rows = await many(`select t.*, b.name as branch_name, v.vin, m.make, m.model, m.variant, v.color, td.device_code, td.imei
      from tracked_units t left join tracker_devices td on td.id = t.tracker_device_id left join branches b on b.id = t.branch_id left join vehicles v on v.id = t.vehicle_id left join car_models m on m.id = v.model_id
     where t.is_active ${b ? 'and (t.branch_id = $1 or t.unit_type = \'Car Carrier\')' : ''} order by t.unit_type, t.label`, b ? [b] : []);
  const units = rows.filter((u) => showCustomers || u.unit_type !== 'Customer Car').map((u) => {
    const x = live(u);
    if (!showDriver) { x.driver_name = null; x.driver_phone = null; } else if (x.unit_type === 'Customer Car') x.driver_phone = maskPhone(x.driver_phone);
    return x;
  });
  const branches = await many('select id, name, city from branches order by id');
  res.json({ units, branches, at: new Date().toISOString() });
}));

r.get('/tracking/units/:id', requireFeature('tracking.view'), h(async (req, res) => {
  const u = await one(`select t.*, b.name as branch_name, v.vin, v.engine_no, m.make, m.model, m.variant, v.color, v.status as vehicle_status,
        tr.transfer_no, fb.name as from_name, tb.name as to_name, td.device_code, td.imei, td.sim_number, td.sim_network, td.model as device_model,
        (select rental_no from rentals rr where rr.unit_id = t.id) as rental_no, (select due_back from rentals rr where rr.unit_id = t.id) as rental_due,
        (select k.booking_no from bookings k where k.vehicle_id = t.vehicle_id order by k.id desc limit 1) as booking_no,
        (select c.full_name from bookings k join customers c on c.id = k.customer_id where k.vehicle_id = t.vehicle_id order by k.id desc limit 1) as owner_name
      from tracked_units t left join tracker_devices td on td.id = t.tracker_device_id left join branches b on b.id = t.branch_id left join vehicles v on v.id = t.vehicle_id left join car_models m on m.id = v.model_id
      left join vehicle_transfers tr on tr.id = t.transfer_id left join branches fb on fb.id = tr.from_branch_id left join branches tb on tb.id = tr.to_branch_id
     where t.id = $1`, [req.params.id]);
  if (!u) throw new HttpError(404, 'Unit not found');
  if (u.unit_type === 'Customer Car' && !canF(req.user, 'tracking.customer_cars')) throw new HttpError(403, 'Customer car tracking is switched off for your account');
  const x = live(u);
  if (!canF(req.user, 'tracking.driver')) { x.driver_name = null; x.driver_phone = null; }
  const trail = canF(req.user, 'tracking.trail') ? trailOf(u.id) : [];
  const alerts = await many(`select * from alerts where ref_type = 'tracking' and ref_id = $1 order by created_at desc limit 10`, [u.id]);
  res.json({ ...x, trail, route: routePath(u.route_code, u.id), alerts });
}));

r.post('/tracking/units/:id/toggle', requireFeature('tracking.manage'), h(async (req, res) => {
  const u = await one('select * from tracked_units where id = $1', [req.params.id]);
  if (!u) throw new HttpError(404, 'Unit not found');
  const off = req.body?.offline !== false;
  setOffline(u.id, off);
  await query(`update tracked_units set status = $2 where id = $1`, [u.id, off ? 'Offline' : 'Moving']);
  res.json({ ok: true });
}));

// ======================== RECOVERY =======================================
const CATS = ['Regular', 'Late', 'Very Late', 'Extra Late', 'Critical'];
r.get('/recovery/customers', requireFeature('recovery.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 30);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where(["plan_status <> 'Completed'"]);
  w.when(b, 'branch_id = ?', b);
  if (req.query.category) w.add('late_category = ?', req.query.category); else if (req.query.all !== '1') w.add(`late_category <> 'Regular'`);
  w.when(req.query.stage, 'recovery_stage = ?', req.query.stage);
  w.when(req.query.officer_id, 'recovery_officer_id = ?', req.query.officer_id);
  if (req.query.blacklisted === '1') w.add('is_blacklisted');
  if (req.query.q) w.add('(customer_name ilike ? or booking_no ilike ? or phone ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const order = req.query.order === 'asc' ? 'days_overdue asc' : req.query.order === 'risk' ? 'risk_score desc' : 'days_overdue desc';
  const cw = where(["plan_status <> 'Completed'"]); cw.when(b, 'branch_id = ?', b);
  const [rows, cnt, cats] = await Promise.all([
    many(`select * from vw_customer_recovery ${w.sql} order by ${order}, overdue_amount desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total, coalesce(sum(overdue_amount),0) as overdue, coalesce(sum(late_charges),0) as charges from vw_customer_recovery ${w.sql}`, w.params),
    many(`select late_category, count(*), sum(overdue_amount) as amount from vw_customer_recovery ${cw.sql} group by 1`, cw.params),
  ]);
  const showCharges = canF(req.user, 'recovery.late_charges');
  res.json({ rows: rows.map((x) => (showCharges ? x : { ...x, late_charges: null })), total: cnt.total, overdue: cnt.overdue, charges: showCharges ? cnt.charges : null, page, pageSize,
    categories: CATS.map((c) => ({ category: c, count: Number(cats.find((x) => x.late_category === c)?.count || 0), amount: Number(cats.find((x) => x.late_category === c)?.amount || 0) })) });
}));

r.get('/recovery/plans/:id', requireFeature('recovery.view'), h(async (req, res) => {
  const p = await one('select * from vw_customer_recovery where plan_id = $1', [req.params.id]);
  if (!p) throw new HttpError(404, 'Plan not found');
  const [actions, schedule, other] = await Promise.all([
    many(`select a.*, u.full_name as officer_name from recovery_actions a left join users u on u.id = a.officer_id where plan_id = $1 order by a.created_at desc`, [p.plan_id]),
    many(`select i.*, (current_date - i.due_date) as days_overdue, (i.paid_at::date - i.due_date) as paid_days_late from installments i where plan_id = $1 order by seq_no`, [p.plan_id]),
    many(`select booking_no, late_category, overdue_amount from vw_customer_recovery where customer_id = $1 and plan_id <> $2`, [p.customer_id, p.plan_id]),
  ]);
  res.json({ ...p, actions, schedule, otherPlans: other });
}));

r.post('/recovery/plans/:id/actions', requireFeature('recovery.log_action'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['action_type']);
  const out = await tx(async (q) => {
    const p = await q.one(`select p.id, k.customer_id, k.booking_no from installment_plans p join bookings k on k.id = p.booking_id where p.id = $1`, [req.params.id]);
    if (!p) throw new HttpError(404, 'Plan not found');
    const isPtp = b.action_type === 'Promise to Pay';
    if (isPtp && (!b.promise_date || !(Number(b.promise_amount) > 0))) throw new HttpError(400, 'Promise to pay needs a date and an amount');
    const a = await q.one(`insert into recovery_actions(plan_id, customer_id, action_type, outcome, notes, promise_date, promise_amount, promise_status, officer_id)
                           values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [p.id, p.customer_id, b.action_type, b.outcome || null, b.notes || null, isPtp ? b.promise_date : null, isPtp ? b.promise_amount : null, isPtp ? 'Open' : null, req.user.id]);
    if (['WhatsApp', 'SMS'].includes(b.action_type) && b.notes) await sendMessage(q, { customerId: p.customer_id, body: b.notes, channel: b.action_type, refType: 'recovery', refId: p.id, userId: req.user.id });
    const stageFor = { 'Final Notice': 'Final Notice', 'Legal Notice': 'Legal Notice', Repossession: 'Repossession' }[b.action_type];
    if (stageFor && canF({ ...req.user }, 'recovery.stage')) await q('update installment_plans set recovery_stage = $2 where id = $1', [p.id, stageFor]);
    else await q(`update installment_plans set recovery_stage = 'Follow-up' where id = $1 and recovery_stage = 'Normal'`, [p.id]);
    return a;
  }, req.user.id);
  emit('installments');
  res.status(201).json(out);
}));

r.patch('/recovery/plans/:id', requireFeature('recovery.view'), h(async (req, res) => {
  const b = req.body || {};
  if (b.recovery_stage && !canF(req.user, 'recovery.stage')) throw new HttpError(403, 'Changing recovery stage is switched off for your account');
  if ('recovery_officer_id' in b && !canF(req.user, 'recovery.assign_officer')) throw new HttpError(403, 'Assigning officers is switched off for your account');
  const row = await tx((q) => q.one(`update installment_plans set recovery_stage = coalesce($2, recovery_stage),
      recovery_officer_id = case when $3::boolean then $4::int else recovery_officer_id end where id = $1 returning *`,
    [req.params.id, b.recovery_stage || null, 'recovery_officer_id' in b, b.recovery_officer_id || null]), req.user.id);
  emit('installments');
  res.json(row);
}));

r.post('/recovery/customers/:id/blacklist', requireFeature('recovery.blacklist'), h(async (req, res) => {
  const on = req.body?.blacklisted !== false;
  if (on && !req.body?.reason) throw new HttpError(400, 'Give a reason for blacklisting');
  const row = await tx((q) => q.one(`update customers set is_blacklisted = $2, blacklist_reason = $3 where id = $1 returning id, full_name, is_blacklisted`,
    [req.params.id, on, on ? req.body.reason : null]), req.user.id);
  emit('installments', 'crm');
  res.json(row);
}));

r.get('/recovery/promises', requireFeature('recovery.promises.view'), h(async (req, res) => {
  await query(`update recovery_actions set promise_status = 'Broken' where promise_status = 'Open' and promise_date < current_date`);
  const b = branchScope(req.user, req.query.branch_id);
  const rows = await many(`select a.*, c.full_name as customer_name, c.phone, k.booking_no, k.branch_id, br.name as branch_name, u.full_name as officer_name,
        (a.promise_date - current_date) as days_to_promise
      from recovery_actions a join installment_plans p on p.id = a.plan_id join bookings k on k.id = p.booking_id join customers c on c.id = a.customer_id
      join branches br on br.id = k.branch_id left join users u on u.id = a.officer_id
     where a.action_type = 'Promise to Pay' ${req.query.status ? 'and a.promise_status = $1' : ''} ${b ? `and k.branch_id = ${Number(b)}` : ''}
     order by (a.promise_status = 'Open') desc, a.promise_date ${req.query.order === 'desc' ? 'desc' : 'asc'} limit 300`, req.query.status ? [req.query.status] : []);
  res.json({ rows });
}));

r.get('/recovery/officers', requireFeature('recovery.view'), h(async (req, res) => {
  res.json({ rows: await many(`select u.id, u.full_name, b.name as branch_name from users u join roles r on r.id = u.role_id left join branches b on b.id = u.branch_id where r.code in ('finance','admin') and u.is_active order by u.full_name`) });
}));

// ======================== REGISTRATION & COMPLIANCE ======================
export async function taxFor(q, cc, price, status) {
  const s = await q.one('select * from tax_slabs where $1 between min_cc and max_cc order by min_cc limit 1', [cc || 1000]);
  if (!s) return { wht: 0, token: 0, reg: 0 };
  return { slab: s, wht: Number(status === 'Non-Filer' ? s.wht_nonfiler : s.wht_filer), token: Number(s.token_tax), reg: Math.round((Number(price) * Number(s.reg_fee_pct)) / 100) };
}
const PROVINCE = { Islamabad: ['ICT', 'Excise & Taxation Office, ICT (Islamabad)'], Lahore: ['Punjab', 'Excise & Taxation, MRA Lahore'], Karachi: ['Sindh', 'Excise & Taxation, Civic Centre Karachi'] };

/** Opens a registration file when a sale is completed (called inside the sale transaction). */
export async function ensureRegistration(q, bookingId) {
  const k = await q.one(`select k.*, b.city, m.engine_cc, c.tax_status from bookings k join branches b on b.id = k.branch_id join vehicles v on v.id = k.vehicle_id
                           join car_models m on m.id = v.model_id join customers c on c.id = k.customer_id where k.id = $1`, [bookingId]);
  if (!k || (await q.one('select 1 from vehicle_registrations where booking_id = $1', [bookingId]))) return;
  const t = await taxFor(q, k.engine_cc, k.net_price, k.tax_status);
  const [prov, office] = PROVINCE[k.city] || ['Punjab', 'Excise & Taxation Office'];
  await q(`insert into vehicle_registrations(booking_id, vehicle_id, province, excise_office, tax_status, withholding_tax, registration_fee, token_tax, tracker_company, step_dates)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [k.id, k.vehicle_id, prov, office, k.tax_status, t.wht, t.reg, t.token, k.payment_mode !== 'Full Cash' ? 'TPL Trakker' : null, JSON.stringify({ 'Docs Pending': new Date().toISOString() })]);
}

const REG_STEPS = ['Docs Pending', 'Submitted to Excise', 'Biometric Done', 'Number Issued', 'Plates Received', 'Handed Over'];
r.get('/registrations', requireFeature('registration.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'k.branch_id = ?', b);
  w.when(req.query.status, 'r.status = ?', req.query.status);
  w.when(req.query.province, 'r.province = ?', req.query.province);
  if (req.query.pending === '1') w.add(`r.status <> 'Handed Over'`);
  if (req.query.q) w.add('(k.booking_no ilike ? or c.full_name ilike ? or v.vin ilike ? or r.reg_no ilike ?)', ...Array(4).fill(`%${req.query.q}%`));
  const base = `from vehicle_registrations r join bookings k on k.id = r.booking_id join customers c on c.id = k.customer_id join vehicles v on v.id = r.vehicle_id
                join car_models m on m.id = v.model_id join branches br on br.id = k.branch_id ${w.sql}`;
  const [rows, cnt, counts] = await Promise.all([
    many(`select r.*, k.booking_no, k.status as booking_status, k.payment_mode, c.full_name as customer_name, c.cnic_masked, c.phone, v.vin, v.engine_no, m.make, m.model, m.variant, m.engine_cc, br.name as branch_name,
            (now() - r.updated_at) > interval '7 days' and r.status <> 'Handed Over' as is_stuck
          ${base} order by r.updated_at ${req.query.order === 'asc' ? 'asc' : 'desc'} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total ${base}`, w.params),
    many(`select r.status, count(*) from vehicle_registrations r join bookings k on k.id = r.booking_id ${b ? 'where k.branch_id = $1' : ''} group by 1`, b ? [b] : []),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize, steps: REG_STEPS, counts });
}));

r.patch('/registrations/:id', requireFeature('registration.update'), h(async (req, res) => {
  const b = req.body || {};
  const out = await tx(async (q) => {
    const cur = await q.one('select * from vehicle_registrations where id = $1 for update', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Registration not found');
    if (b.status && REG_STEPS.indexOf(b.status) < 0) throw new HttpError(400, 'Unknown step');
    if (b.status === 'Number Issued' && !(b.reg_no || cur.reg_no)) throw new HttpError(400, 'Enter the registration number issued by Excise');
    if (b.status && REG_STEPS.indexOf(b.status) >= REG_STEPS.indexOf('Submitted to Excise') && !(b.taxes_paid ?? cur.taxes_paid))
      throw new HttpError(400, 'Advance tax (231B), registration fee and token tax must be paid before submitting to Excise');
    const steps = { ...cur.step_dates };
    if (b.status && b.status !== cur.status) steps[b.status] = new Date().toISOString();
    const fields = ['status', 'reg_no', 'taxes_paid', 'insurance_company', 'insurance_policy', 'insurance_expiry', 'tracker_company', 'tracker_installed', 'file_delivered', 'remarks', 'excise_office'];
    const keys = fields.filter((k) => k in b);
    const vals = keys.map((k) => (b[k] === '' ? null : k === 'reg_no' && b[k] ? String(b[k]).toUpperCase() : b[k]));
    return q.one(`update vehicle_registrations set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}${keys.length ? ',' : ''} step_dates = $${keys.length + 2}, updated_at = now() where id = $1 returning *`,
      [cur.id, ...vals, JSON.stringify(steps)]);
  }, req.user.id);
  emit('registration');
  res.json(out);
}));

r.get('/tax/slabs', requireFeature('registration.view'), h(async (req, res) => {
  res.json({ rows: await many('select * from tax_slabs order by min_cc') });
}));
r.put('/tax/slabs/:id', requireFeature('registration.tax_edit'), h(async (req, res) => {
  const b = req.body || {};
  const row = await tx((q) => q.one(`update tax_slabs set wht_filer = $2, wht_nonfiler = $3, token_tax = $4, reg_fee_pct = $5 where id = $1 returning *`,
    [req.params.id, num(b.wht_filer), num(b.wht_nonfiler), num(b.token_tax), num(b.reg_fee_pct)]), req.user.id);
  res.json(row);
}));
r.get('/tax/calc', requireFeature('registration.tax_calc'), h(async (req, res) => {
  const t = await taxFor({ one }, Number(req.query.cc), Number(req.query.price || 0), req.query.tax_status);
  res.json(t);
}));
r.get('/compliance/compensation', requireFeature('registration.compensation'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const rows = await many(`select * from vw_delivery_compensation ${b ? 'where branch_id = $1' : ''} order by compensation desc`, b ? [b] : []);
  const s = await one('select kibor_rate, late_delivery_spread from company_settings where id = 1');
  res.json({ rows, settings: s, total: rows.reduce((a, x) => a + Number(x.compensation), 0) });
}));
r.get('/compliance/hoarding', requireFeature('registration.hoarding'), h(async (req, res) => {
  res.json({ rows: await many('select * from vw_hoarding_watch order by active_bookings desc, advance_held desc') });
}));

// ======================== TEMPLATES ======================================
r.put('/messages/templates/:code', requireFeature('tools.templates.edit'), h(async (req, res) => {
  required(req.body, ['body']);
  const row = await tx((q) => q.one('update message_templates set body = $2, name = coalesce($3, name) where code = $1 returning *', [req.params.code, req.body.body, req.body.name || null]), req.user.id);
  if (!row) throw new HttpError(404, 'Template not found');
  emit('tools');
  res.json(row);
}));

export default r;
