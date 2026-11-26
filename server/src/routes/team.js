import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, canF, requireFeature, branchScope, hashPassword } from '../security.js';
import { h, HttpError, where, required, emit } from '../lib.js';

const r = Router();

r.get('/consultants', requirePerm('sales_team'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'branch_id = ?', b);
  w.when(req.query.status, 'status = ?', req.query.status);
  w.when(req.query.specialization, 'specialization = ?', req.query.specialization);
  if (req.query.q) w.add('full_name ilike ?', `%${req.query.q}%`);
  const rows = await many(`select * from vw_consultant_performance ${w.sql} order by branch_id, full_name`, w.params);
  res.json({ rows });
}));

r.get('/consultants/leaderboard', requirePerm('sales_team'), h(async (req, res) => {
  const days = Math.min(parseInt(req.query.days) || 30, 365);
  const b = branchScope(req.user, req.query.branch_id);
  const rows = await many(`
    select s.id, s.full_name, b.name as branch_name, s.specialization, s.monthly_target,
           count(k.id) filter (where k.status <> 'Cancelled') as bookings,
           count(k.id) filter (where k.status = 'Delivered') as delivered,
           coalesce(sum(k.net_price) filter (where k.status = 'Delivered'), 0) as revenue,
           coalesce(sum(round(k.net_price * s.commission_rate / 100)) filter (where k.status = 'Delivered'), 0) as commission,
           (select count(*) from inquiries i where i.consultant_id = s.id and i.created_at >= now() - make_interval(days => $1)) as leads
      from consultants s join branches b on b.id = s.branch_id
      left join bookings k on k.consultant_id = s.id and k.booked_at >= now() - make_interval(days => $1)
     ${b ? 'where s.branch_id = $2' : ''}
     group by s.id, b.name order by delivered desc, bookings desc`, b ? [days, b] : [days]);
  res.json({ rows: rows.map((x) => ({ ...x, conversion: x.leads ? +((x.bookings / x.leads) * 100).toFixed(1) : 0 })) });
}));

r.get('/consultants/:id', requirePerm('sales_team'), h(async (req, res) => {
  const c = await one('select * from vw_consultant_performance where id = $1', [req.params.id]);
  if (!c) throw new HttpError(404, 'Consultant not found');
  const [monthly, assignments, activeLeads, user] = await Promise.all([
    many(`with m as (select generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month')::date as mo)
          select to_char(mo, 'Mon') as month,
            (select count(*) from bookings k where k.consultant_id = $1 and k.status <> 'Cancelled' and k.booked_at >= mo and k.booked_at < mo + interval '1 month') as bookings,
            (select count(*) from bookings k where k.consultant_id = $1 and k.status = 'Delivered' and k.delivered_at >= mo and k.delivered_at < mo + interval '1 month') as delivered
          from m order by mo`, [c.id]),
    many(`select a.*, i.inquiry_no, i.status as inquiry_status, cu.full_name as customer_name from lead_assignments a join inquiries i on i.id = a.inquiry_id
           join customers cu on cu.id = i.customer_id where a.consultant_id = $1 order by a.assigned_at desc limit 40`, [c.id]),
    many(`select * from vw_inquiry_pipeline where consultant_id = $1 and status in ('New','Contacted','Test Drive','Negotiation','Booked') order by (priority='Hot') desc, created_at desc limit 50`, [c.id]),
    one('select u.email, u.last_login_at from consultants c left join users u on u.id = c.user_id where c.id = $1', [c.id]),
  ]);
  res.json({ ...c, monthly, assignments, activeLeads, user });
}));

r.post('/consultants', requireFeature('team.consultants.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['full_name', 'branch_id', 'specialization']);
  const out = await tx(async (q) => {
    let userId = null;
    if (b.email) {
      const u = await q.one(`insert into users(full_name, email, password_hash, role_id, branch_id, phone)
                             values ($1,$2,$3,(select id from roles where code='sales'),$4,$5) returning id`,
        [b.full_name, b.email.toLowerCase(), hashPassword(b.password || 'Smart@123'), b.branch_id, b.phone || null]);
      userId = u.id;
    }
    return q.one(`insert into consultants(user_id, full_name, phone, branch_id, specialization, max_active_leads, monthly_target, discount_limit, commission_rate)
                  values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [userId, b.full_name, b.phone || null, b.branch_id, b.specialization, b.max_active_leads || 35, b.monthly_target || 8, b.discount_limit || 50000, b.commission_rate || 0.5]);
  }, req.user.id);
  emit('team');
  res.status(201).json(out);
}));

r.patch('/consultants/:id', requirePerm('sales_team'), h(async (req, res) => {
  const b = req.body || {};
  if (!canF(req.user, b.duty ? 'team.consultants.duty' : 'team.consultants.edit')) throw new HttpError(403, 'Switched off for your account');
  const out = await tx(async (q) => {
    const c = await q.one('select * from consultants where id = $1 for update', [req.params.id]);
    if (!c) throw new HttpError(404, 'Consultant not found');
    const row = await q.one(`update consultants set
        branch_id = coalesce($2, branch_id), specialization = coalesce($3, specialization), max_active_leads = coalesce($4, max_active_leads),
        monthly_target = coalesce($5, monthly_target), discount_limit = coalesce($6, discount_limit), commission_rate = coalesce($7, commission_rate),
        status = case when $8::text = 'Off Duty' then 'Off Duty' when $8::text = 'On Duty' then 'Available' else status end,
        phone = coalesce($9, phone)
      where id = $1 returning *`,
      [c.id, b.branch_id ?? null, b.specialization ?? null, b.max_active_leads ?? null, b.monthly_target ?? null, b.discount_limit ?? null, b.commission_rate ?? null, b.duty ?? null, b.phone ?? null]);
    if (b.duty === 'On Duty') await q('select fn_refresh_consultant_status($1)', [c.id]);
    return q.one('select * from consultants where id = $1', [c.id]);
  }, req.user.id);
  emit('team', 'crm');
  res.json(out);
}));

export default r;
