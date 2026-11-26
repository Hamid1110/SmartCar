// Settings → Tracker devices, and Car Rentals (give out with a mandatory tracker / return).
import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requireFeature, branchScope } from '../security.js';
import { h, HttpError, where, paginate, required, num, emit, sendMessage, pkr } from '../lib.js';
import { upsertCustomer } from './crm.js';
import { addUnit, removeUnit } from '../tracking.js';

const r = Router();
const LOOP = { 1: 'ISB', 2: 'LHR', 3: 'LHRD', 4: 'KHI', 5: 'KHIC', 6: 'LHR' };
const PROVIDERS = ['TPL Trakker', 'Trakking Pakistan', 'Ezi Tracker', 'Mutual Tracker', 'In-house GPS'];

// ======================== TRACKER DEVICES ================================
r.get('/trackers', requireFeature('settings.trackers.view'), h(async (req, res) => {
  const w = where();
  if (req.query.status) w.add('t.status = ?', req.query.status);
  else if (req.query.include_retired !== '1') w.add("t.status <> 'Retired'");
  w.when(req.query.provider, 't.provider = ?', req.query.provider);
  w.when(req.query.branch_id, 't.branch_id = ?', req.query.branch_id);
  if (req.query.q) w.add('(t.device_code ilike ? or t.imei ilike ? or t.sim_number ilike ? or u.label ilike ?)', ...Array(4).fill(`%${req.query.q}%`));
  const rows = await many(`select t.*, b.name as branch_name, u.label as unit_label, u.unit_type, u.status as unit_status, u.last_ping,
        k.rental_no, k.id as rental_id
      from tracker_devices t left join branches b on b.id = t.branch_id
      left join tracked_units u on u.id = t.assigned_unit_id
      left join rentals k on k.tracker_device_id = t.id and k.status = 'Active'
      ${w.sql} order by t.status = 'Available' desc, t.device_code`, w.params);
  const counts = await many('select status, count(*) from tracker_devices group by 1');
  res.json({ rows, counts, providers: PROVIDERS });
}));

r.post('/trackers', requireFeature('settings.trackers.edit'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['imei', 'provider']);
  const imei = String(b.imei).replace(/\D/g, '');
  if (imei.length !== 15) throw new HttpError(400, 'IMEI must be exactly 15 digits (printed on the tracker / dial *#06# on its SIM)');
  const row = await tx(async (q) => {
    const code = b.device_code?.trim() || `TRK-${String((await q.one('select coalesce(max(id),0)+1 as n from tracker_devices')).n).padStart(4, '0')}`;
    return q.one(`insert into tracker_devices(device_code, imei, sim_number, sim_network, provider, model, branch_id, notes)
                  values (upper($1),$2,$3,$4,$5,$6,$7,$8) returning *`,
      [code, imei, b.sim_number || null, b.sim_network || null, b.provider, b.model || null, b.branch_id || null, b.notes || null]);
  }, req.user.id);
  emit('trackers');
  res.status(201).json(row);
}));

r.patch('/trackers/:id', requireFeature('settings.trackers.edit'), h(async (req, res) => {
  const b = req.body || {};
  const row = await tx(async (q) => {
    const t = await q.one('select * from tracker_devices where id = $1 for update', [req.params.id]);
    if (!t) throw new HttpError(404, 'Tracker not found');
    if (b.status && b.status !== t.status) {
      if (t.status === 'Assigned') throw new HttpError(400, 'Tracker is fitted to a vehicle — return the rental / remove it from the vehicle first');
      if (!['Available', 'Faulty', 'Retired'].includes(b.status)) throw new HttpError(400, 'Status can be set to Available, Faulty or Retired');
    }
    if (b.imei && String(b.imei).replace(/\D/g, '').length !== 15) throw new HttpError(400, 'IMEI must be exactly 15 digits');
    return q.one(`update tracker_devices set status = coalesce($2, status), sim_number = coalesce($3, sim_number), sim_network = coalesce($4, sim_network),
        provider = coalesce($5, provider), model = coalesce($6, model), branch_id = coalesce($7, branch_id), notes = coalesce($8, notes), imei = coalesce($9, imei)
      where id = $1 returning *`,
      [t.id, b.status || null, b.sim_number || null, b.sim_network || null, b.provider || null, b.model || null, b.branch_id || null, b.notes ?? null, b.imei ? String(b.imei).replace(/\D/g, '') : null]);
  }, req.user.id);
  emit('trackers');
  res.json(row);
}));

/** Trackers that can be fitted right now (shown in the give-out form). */
r.get('/trackers/available', requireFeature('rentals.create'), h(async (req, res) => {
  const b = req.query.branch_id;
  const rows = await many(`select t.id, t.device_code, t.imei, t.provider, t.model, t.sim_network, t.branch_id, br.name as branch_name
      from tracker_devices t left join branches br on br.id = t.branch_id where t.status = 'Available'
      order by (t.branch_id = $1::int) desc nulls last, t.device_code`, [b || null]);
  res.json({ rows });
}));

// ======================== RENTALS ========================================
r.get('/rentals', requireFeature('rentals.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 30);
  const bs = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(bs, 'k.branch_id = ?', bs);
  if (req.query.status === 'Overdue') w.add(`k.status = 'Active' and k.due_back < now()`);
  else w.when(req.query.status, 'k.status = ?', req.query.status);
  if (req.query.q) w.add('(k.rental_no ilike ? or c.full_name ilike ? or c.phone ilike ? or v.vin ilike ? or t.device_code ilike ?)', ...Array(5).fill(`%${req.query.q}%`));
  const base = `from rentals k join customers c on c.id = k.customer_id join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id
                join branches b on b.id = k.branch_id join tracker_devices t on t.id = k.tracker_device_id left join users u on u.id = k.created_by ${w.sql}`;
  const order = req.query.order === 'asc' ? 'k.start_at asc' : req.query.order === 'due' ? "(k.status = 'Active') desc, k.due_back asc" : 'k.start_at desc';
  const [rows, cnt, stats] = await Promise.all([
    many(`select k.*, c.full_name as customer_name, c.phone, v.vin, v.color, m.make, m.model, m.variant, b.name as branch_name,
            t.device_code, t.imei, t.provider, u.full_name as created_by_name,
            (k.status = 'Active' and k.due_back < now()) as is_overdue,
            greatest(1, ceil(extract(epoch from (coalesce(k.returned_at, now()) - k.start_at)) / 86400))::int as days_so_far
          ${base} order by ${order} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total ${base}`, w.params),
    one(`select count(*) filter (where status = 'Active') as active, count(*) filter (where status = 'Active' and due_back < now()) as overdue,
            count(*) filter (where status = 'Active' and due_back::date = current_date) as due_today,
            coalesce(sum(total_charge) filter (where returned_at >= date_trunc('month', now())), 0) as income_month
          from rentals k ${bs ? 'where k.branch_id = $1' : ''}`, bs ? [bs] : []),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize, stats });
}));

r.get('/rentals/vehicles', requireFeature('rentals.create'), h(async (req, res) => {
  const bs = branchScope(req.user, req.query.branch_id);
  const rows = await many(`select v.id, v.vin, v.color, v.condition, v.model_year, v.mileage_km, v.branch_id, b.name as branch_name, m.make, m.model, m.variant, m.base_price
      from vehicles v join car_models m on m.id = v.model_id join branches b on b.id = v.branch_id
     where v.status = 'Available' ${bs ? 'and v.branch_id = $1' : ''} order by (v.condition = 'Used') desc, m.make, m.model limit 400`, bs ? [bs] : []);
  res.json({ rows });
}));

/**
 * Give a car out on rent — ONE transaction:
 * lock car + tracker → rental row → car 'On Rent' → tracker 'Assigned' → live map unit → WhatsApp.
 */
r.post('/rentals', requireFeature('rentals.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['vehicle_id', 'tracker_device_id', 'due_back', 'daily_rate']);
  const out = await tx(async (q) => {
    const v = await q.one(`select v.*, m.make, m.model, m.variant from vehicles v join car_models m on m.id = v.model_id where v.id = $1 for update of v`, [b.vehicle_id]);
    if (!v) throw new HttpError(404, 'Vehicle not found');
    if (v.status !== 'Available') throw new HttpError(409, `${v.make} ${v.model} (${v.vin}) is ${v.status} — pick another car`);
    if (req.user.branch_id && v.branch_id !== req.user.branch_id) throw new HttpError(403, 'You can only rent out cars from your own branch');
    const t = await q.one('select * from tracker_devices where id = $1 for update', [b.tracker_device_id]);
    if (!t) throw new HttpError(400, 'Choose a tracker');
    if (t.status !== 'Available') throw new HttpError(409, `Tracker ${t.device_code} is ${t.status} — choose another tracker`);
    const due = new Date(b.due_back);
    if (!(due > new Date())) throw new HttpError(400, 'Return date must be in the future');
    const cust = await upsertCustomer(q, b.customer_id ? { id: b.customer_id } : b.customer);
    if (cust.is_blacklisted) throw new HttpError(400, `${cust.full_name} is blacklisted in Recovery — cannot rent a car`);

    const rent = await q.one(`insert into rentals(rental_no, vehicle_id, customer_id, branch_id, tracker_device_id, driver_name, driver_licence, purpose, due_back, daily_rate,
                                security_deposit, km_out, fuel_out, notes, created_by)
                              values (fn_doc_no('RNT'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`,
      [v.id, cust.id, v.branch_id, t.id, b.driver_name || cust.full_name, b.driver_licence || null, b.purpose || 'Self-drive', due.toISOString(), num(b.daily_rate, 'daily rate'),
       num(b.security_deposit || 0), parseInt(b.km_out ?? v.mileage_km) || 0, b.fuel_out || 'Full', b.notes || null, req.user.id]);
    await q(`update vehicles set status = 'On Rent' where id = $1`, [v.id]);
    const unit = await q.one(`insert into tracked_units(unit_code, unit_type, label, vehicle_id, branch_id, driver_name, driver_phone, tracker_provider, route_code, cargo, status, odometer_km, tracker_device_id)
                              values ($1,'Rental Car',$2,$3,$4,$5,$6,$7,$8,$9,'Moving',$10,$11) returning *`,
      [rent.rental_no, `${v.make} ${v.model} · on rent to ${cust.full_name}`, v.id, v.branch_id, b.driver_name || cust.full_name, cust.phone, t.provider,
       `LOOP:${LOOP[v.branch_id] || 'LHR'}:${(8 + Math.random() * 10).toFixed(1)}`, `${rent.rental_no} · due back ${due.toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' })}`,
       parseInt(b.km_out ?? v.mileage_km) || 0, t.id]);
    await q(`update tracker_devices set status = 'Assigned', assigned_unit_id = $2, installed_at = now() where id = $1`, [t.id, unit.id]);
    await q('update rentals set unit_id = $2 where id = $1', [rent.id, unit.id]);
    await sendMessage(q, { customerId: cust.id, refType: 'rental', refId: rent.id, userId: req.user.id,
      body: `Dear ${cust.full_name}, your rental ${rent.rental_no} for ${v.make} ${v.model} is confirmed at PKR ${pkr(rent.daily_rate)}/day. Please return it by ${due.toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' })}. The car is fitted with a GPS tracker for your safety.` });
    return { rental: { ...rent, unit_id: unit.id }, unit, tracker: t };
  }, req.user.id);
  addUnit(out.unit);
  emit('rentals', 'trackers', 'stock', 'tracking', 'dashboard');
  res.status(201).json(out);
}));

/** Return: charge days + late fee + damage, free the car and the tracker, remove from map, post to ledger. */
r.post('/rentals/:id/return', requireFeature('rentals.return'), h(async (req, res) => {
  const b = req.body || {};
  const out = await tx(async (q) => {
    const k = await q.one('select * from rentals where id = $1 for update', [req.params.id]);
    if (!k) throw new HttpError(404, 'Rental not found');
    if (k.status !== 'Active') throw new HttpError(400, `Rental is already ${k.status}`);
    if (req.user.branch_id && k.branch_id !== req.user.branch_id) throw new HttpError(403, 'Rental belongs to another branch');
    const now = new Date();
    const days = Math.max(1, Math.ceil((now - new Date(k.start_at)) / 864e5));
    const lateDays = Math.max(0, Math.ceil((now - new Date(k.due_back)) / 864e5));
    const lateFee = b.late_fee !== undefined ? num(b.late_fee) : Math.round(lateDays * Number(k.daily_rate) * 0.5);
    const damage = num(b.damage_charge || 0);
    const kmIn = parseInt(b.km_in);
    if (kmIn && kmIn < k.km_out) throw new HttpError(400, `Odometer in (${kmIn}) cannot be less than odometer out (${k.km_out})`);
    const total = days * Number(k.daily_rate) + lateFee + damage;
    const row = await q.one(`update rentals set status = 'Returned', returned_at = now(), km_in = $2, days_charged = $3, late_fee = $4, damage_charge = $5, total_charge = $6,
                               notes = coalesce($7, notes) where id = $1 returning *`, [k.id, kmIn || null, days, lateFee, damage, total, b.notes || null]);
    await q(`update vehicles set status = 'Available', mileage_km = greatest(mileage_km, coalesce($2, mileage_km)) where id = $1`, [k.vehicle_id, kmIn || null]);
    await q(`update tracked_units set is_active = false, status = 'Arrived' where id = $1`, [k.unit_id]);
    await q(`update tracker_devices set status = $2, assigned_unit_id = null where id = $1`, [k.tracker_device_id, b.tracker_faulty ? 'Faulty' : 'Available']);
    await q(`insert into ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by)
             values (fn_doc_no('TXN'), $1, 'Rental', 'In', $2, 'rental', $3, $4, $5)`,
      [k.branch_id, total, k.id, `Car rental · ${k.rental_no} · ${days} day(s)${lateFee ? ` + late ${pkr(lateFee)}` : ''}${damage ? ` + damage ${pkr(damage)}` : ''}`, req.user.id]);
    return row;
  }, req.user.id);
  removeUnit(out.unit_id);
  emit('rentals', 'trackers', 'stock', 'tracking', 'accounts', 'dashboard');
  res.json(out);
}));

export default r;
