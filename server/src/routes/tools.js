import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, requireFeature, branchScope, can, maskPhone } from '../security.js';
import { h, HttpError, where, paginate, required, emit, sendMessage, render } from '../lib.js';

const r = Router();

// ======================== WHATSAPP / SMS =================================
r.get('/messages', requirePerm('tools'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 40);
  const w = where();
  w.when(req.query.channel, 'm.channel = ?', req.query.channel);
  w.when(req.query.status, 'm.status = ?', req.query.status);
  w.when(req.query.template, 'm.template_code = ?', req.query.template);
  if (req.query.q) w.add('(m.body ilike ? or m.to_phone ilike ? or c.full_name ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const base = `from messages m left join customers c on c.id = m.customer_id left join users u on u.id = m.sent_by ${w.sql}`;
  const [rows, cnt, stats] = await Promise.all([
    many(`select m.*, c.full_name as customer_name, u.full_name as sent_by_name ${base} order by m.created_at ${req.query.order === 'asc' ? 'asc' : 'desc'} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total ${base}`, w.params),
    one(`select count(*) filter (where created_at >= current_date) as today, count(*) filter (where channel='WhatsApp') as whatsapp, count(*) filter (where channel='SMS') as sms,
            count(*) filter (where status='Failed') as failed from messages`),
  ]);
  const show = can(req.user, 'crm', 'update');
  res.json({ rows: rows.map((x) => ({ ...x, to_phone: show ? x.to_phone : maskPhone(x.to_phone) })), total: cnt.total, page, pageSize, stats });
}));

r.get('/messages/templates', requirePerm('tools'), h(async (req, res) => {
  res.json({ rows: await many('select * from message_templates order by id') });
}));

r.post('/messages', requireFeature('tools.messages.send'), h(async (req, res) => {
  const b = req.body || {};
  if (!b.customer_id && !b.to_phone) throw new HttpError(400, 'Choose a customer or enter a phone number');
  if (!b.template_code && !b.body) throw new HttpError(400, 'Choose a template or write a message');
  const msg = await tx(async (q) => {
    const c = b.customer_id ? await q.one('select * from customers where id = $1', [b.customer_id]) : null;
    let body = b.body;
    if (!body) {
      const t = await q.one('select * from message_templates where code = $1', [b.template_code]);
      body = render(t.body, { name: c?.full_name || 'Customer', branch: req.user.branch_name || 'Smart Car', ...(b.vars || {}) });
    }
    return sendMessage(q, { customerId: c?.id, phone: b.to_phone || c?.phone, body, template: null, channel: b.channel || 'WhatsApp', userId: req.user.id, refType: 'manual' });
  }, req.user.id);
  const digits = msg.to_phone.replace(/\D/g, '');
  emit('tools');
  res.status(201).json({ ...msg, wa_link: `https://wa.me/${digits}?text=${encodeURIComponent(msg.body)}` });
}));

// Broadcast to a segment (e.g. all hot leads of a model) — campaign blast
r.post('/messages/broadcast', requireFeature('tools.messages.broadcast'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['body']);
  const bs = branchScope(req.user, b.branch_id);
  const w = where([`status in ('New','Contacted','Test Drive','Negotiation')`]);
  w.when(bs, 'branch_id = ?', bs);
  w.when(b.model_id, 'model_id = ?', b.model_id);
  w.when(b.priority, 'priority = ?', b.priority);
  const list = await many(`select distinct customer_id, customer_name, customer_phone from vw_inquiry_pipeline ${w.sql} limit 300`, w.params);
  await tx(async (q) => {
    for (const c of list) await sendMessage(q, { customerId: c.customer_id, phone: c.customer_phone, body: render(b.body, { name: c.customer_name }), channel: b.channel || 'WhatsApp', userId: req.user.id, refType: 'broadcast' });
  }, req.user.id);
  emit('tools');
  res.json({ sent: list.length });
}));

// ======================== CAMPAIGNS (Advertiser) =========================
r.get('/campaigns', requirePerm('tools'), h(async (req, res) => {
  const rows = await many(`select cp.*, m.make, m.model, b.name as branch_name,
      (select count(*) from inquiries i where i.campaign_id = cp.id) as leads,
      (select count(*) from inquiries i where i.campaign_id = cp.id and i.status in ('Booked','Delivered')) as converted,
      (select coalesce(sum(k.net_price),0) from bookings k join inquiries i on i.id = k.inquiry_id where i.campaign_id = cp.id and k.status = 'Delivered') as revenue
    from campaigns cp left join car_models m on m.id = cp.model_id left join branches b on b.id = cp.branch_id order by cp.status, cp.start_date desc`);
  const sources = await many(`select source, count(*) as leads, count(*) filter (where status in ('Booked','Delivered')) as converted,
      round(count(*) filter (where status in ('Booked','Delivered'))::numeric / nullif(count(*),0) * 100, 1) as conversion
      from inquiries where created_at >= now() - interval '90 days' group by source order by leads desc`);
  res.json({ rows: rows.map((c) => ({ ...c, cpl: c.leads ? Math.round(c.spend / c.leads) : null, roi: c.spend ? +((c.revenue * 0.06) / c.spend).toFixed(1) : null })), sources });
}));

r.post('/campaigns', requireFeature('tools.campaigns.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['name', 'source', 'start_date']);
  const row = await tx((q) => q.one(`insert into campaigns(name, source, model_id, branch_id, budget, spend, start_date, end_date) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [b.name, b.source, b.model_id || null, b.branch_id || null, b.budget || 0, b.spend || 0, b.start_date, b.end_date || null]), req.user.id);
  emit('tools');
  res.status(201).json(row);
}));

r.patch('/campaigns/:id', requireFeature('tools.campaigns.toggle'), h(async (req, res) => {
  const b = req.body || {};
  const row = await tx((q) => q.one(`update campaigns set status = coalesce($2, status), spend = coalesce($3, spend), budget = coalesce($4, budget), end_date = coalesce($5, end_date) where id = $1 returning *`,
    [req.params.id, b.status || null, b.spend ?? null, b.budget ?? null, b.end_date || null]), req.user.id);
  emit('tools');
  res.json(row);
}));

// ======================== MANAGER DAILY LOG (Personal Book) ==============
r.get('/daily-logs', requirePerm('tools'), h(async (req, res) => {
  const w = where();
  w.add('(l.user_id = ? or (l.tag = ? and (l.branch_id is null or l.branch_id = ?::int or ?::int is null)))', req.user.id, 'Handover', req.user.branch_id, req.user.branch_id);
  w.when(req.query.tag, 'l.tag = ?', req.query.tag);
  if (req.query.q) w.add('(l.title ilike ? or l.body ilike ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  const rows = await many(`select l.*, u.full_name as author, b.name as branch_name from daily_logs l join users u on u.id = l.user_id left join branches b on b.id = l.branch_id
                           ${w.sql} order by l.is_pinned desc, l.log_date desc, l.id desc limit 200`, w.params);
  res.json({ rows: rows.map((x) => ({ ...x, mine: x.user_id === req.user.id })) });
}));

r.post('/daily-logs', requireFeature('tools.dailylog.create'), h(async (req, res) => {
  required(req.body, ['title']);
  const b = req.body;
  const row = await one(`insert into daily_logs(user_id, branch_id, log_date, title, body, tag, is_pinned) values ($1,$2,coalesce($3::date, current_date),$4,$5,$6,$7) returning *`,
    [req.user.id, req.user.branch_id, b.log_date || null, b.title, b.body || null, b.tag || 'General', !!b.is_pinned]);
  res.status(201).json(row);
}));

r.patch('/daily-logs/:id', requireFeature('tools.dailylog.create'), h(async (req, res) => {
  const b = req.body || {};
  const row = await one(`update daily_logs set title = coalesce($3, title), body = coalesce($4, body), tag = coalesce($5, tag), is_pinned = coalesce($6, is_pinned)
                         where id = $1 and user_id = $2 returning *`, [req.params.id, req.user.id, b.title || null, b.body ?? null, b.tag || null, b.is_pinned ?? null]);
  if (!row) throw new HttpError(404, 'Note not found (you can only edit your own notes)');
  res.json(row);
}));

r.delete('/daily-logs/:id', requireFeature('tools.dailylog.create'), h(async (req, res) => {
  const row = await one('delete from daily_logs where id = $1 and user_id = $2 returning id', [req.params.id, req.user.id]);
  if (!row) throw new HttpError(404, 'Note not found');
  res.json({ ok: true });
}));

// ======================== SMART MIS ASSISTANT ============================
// Read-only natural-language → parameterised queries over role-safe views.
const CITY = { islamabad: 'Islamabad', isb: 'Islamabad', lahore: 'Lahore', lhr: 'Lahore', karachi: 'Karachi', khi: 'Karachi' };
const BRANCH_WORDS = { gulberg: 'Gulberg', dha: 'DHA', clifton: 'Clifton', 'blue area': 'Blue Area', faisal: 'Faisal' };

r.post('/assistant', requireFeature('tools.assistant.view'), h(async (req, res) => {
  const raw = String(req.body?.question || '').trim();
  if (!raw) throw new HttpError(400, 'Ask a question');
  const qs = raw.toLowerCase();
  const models = await many('select id, make, model, variant from car_models');
  const scope = branchScope(req.user);

  // ---- entity extraction ----
  const city = Object.entries(CITY).find(([k]) => new RegExp(`\\b${k}\\b`).test(qs))?.[1];
  const branchWord = Object.entries(BRANCH_WORDS).find(([k]) => qs.includes(k))?.[1];
  let modelIds = [];
  for (const m of models) {
    if (qs.includes(m.model.toLowerCase())) {
      const vtoks = m.variant.toLowerCase().split(/[\s/]+/).filter((t) => t.length >= 2 && !/^\d/.test(t));
      const variantHit = vtoks.some((t) => new RegExp(`\\b${t.replace(/[-.]/g, '\\$&')}\\b`).test(qs));
      modelIds.push({ id: m.id, variantHit });
    } else if (new RegExp(`\\b${m.make.toLowerCase()}\\b`).test(qs) && !models.some((x) => qs.includes(x.model.toLowerCase()))) {
      modelIds.push({ id: m.id, variantHit: false });
    }
  }
  if (modelIds.some((x) => x.variantHit)) modelIds = modelIds.filter((x) => x.variantHit);
  const ids = modelIds.map((x) => x.id);
  const today = /\btoday\b/.test(qs), week = /\bweek\b/.test(qs);
  const since = today ? `current_date` : week ? `current_date - 7` : /last month/.test(qs) ? `date_trunc('month', now()) - interval '1 month'` : `date_trunc('month', now())`;
  const periodLabel = today ? 'today' : week ? 'in the last 7 days' : /last month/.test(qs) ? 'since last month' : 'this month';

  const w = where();
  if (scope) w.add('branch_id = ?', scope);
  if (city) w.add('city = ?', city);
  if (branchWord) w.add('branch_name ilike ?', `%${branchWord}%`);
  if (ids.length) w.add('model_id = ANY(?)', ids);
  const filters = [city, branchWord, ids.length ? models.filter((m) => ids.includes(m.id)).map((m) => `${m.model} ${m.variant}`).slice(0, 3).join(', ') + (ids.length > 3 ? '…' : '') : null].filter(Boolean).join(' · ');

  let intent, sql, params = w.params, answer;
  const need = (mod) => { if (!can(req.user, mod)) throw new HttpError(403, `Your role cannot query ${mod} data`); };

  if (/overdue|late|default|recover/.test(qs) && /install|emi|recover|lease|default/.test(qs)) {
    need('installments'); intent = 'Overdue installments';
    const ww = where(); if (scope) ww.add('branch_id = ?', scope); if (city) ww.add('branch_name ilike ?', `%${city}%`); ww.add('days_overdue > 0');
    sql = `select booking_no, customer_name, branch_name, seq_no, due_date, balance, days_overdue, bucket from vw_installment_aging ${ww.sql} order by days_overdue desc limit 50`; params = ww.params;
  } else if (/overdue|late|delay/.test(qs) && /deliver/.test(qs)) {
    need('crm'); intent = 'Overdue deliveries';
    const ww = where([`k.status in ('Booked','Sold')`, 'k.promised_delivery < current_date']); if (scope) ww.add('k.branch_id = ?', scope); if (city) ww.add('b.city = ?', city);
    sql = `select k.booking_no, c.full_name as customer, b.name as branch, m.make || ' ' || m.model as model, k.promised_delivery, current_date - k.promised_delivery as days_late
           from bookings k join customers c on c.id = k.customer_id join branches b on b.id = k.branch_id join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id ${ww.sql} order by days_late desc limit 50`; params = ww.params;
  } else if (/job|workshop|bay|service|mechanic/.test(qs)) {
    need('workshop'); intent = /overdue|late|escalat/.test(qs) ? 'Overdue workshop jobs' : 'Workshop load';
    if (intent === 'Overdue workshop jobs') {
      const ww = where([`j.status in ('Queued','In Progress')`, 'j.promised_at < now()']); if (scope) ww.add('j.branch_id = ?', scope); if (city) ww.add('b.city = ?', city);
      sql = `select j.job_no, b.name as branch, j.service_type, j.priority, j.status, j.promised_at, j.escalation_level from job_cards j join branches b on b.id = j.branch_id ${ww.sql} order by j.promised_at limit 50`; params = ww.params;
    } else {
      const ww = where(); if (scope) ww.add('branch_id = ?', scope); if (city) ww.add('city = ?', city);
      sql = `select branch_name, total_bays, occupied, free, maintenance, queued, overdue, mechanics_free, load_pct from vw_workshop_load ${ww.sql} order by load_pct desc`; params = ww.params;
    }
  } else if (/part|spare|filter|brake|oil|accessor|low stock|threshold/.test(qs)) {
    need('inventory'); intent = 'Low-stock parts';
    const ww = where(); if (scope) ww.add('branch_id = ?', scope);
    const kw = qs.match(/(filter|brake|oil|battery|wiper|mat|rim|dash cam|coating)/)?.[1];
    if (kw) ww.add('name ilike ?', `%${kw}%`);
    if (/low|threshold|short/.test(qs) || !kw) ww.add('is_low');
    sql = `select sku, name, item_type, branch_name, quantity, min_threshold, bin_location from vw_parts_stock ${ww.sql} order by quantity limit 60`; params = ww.params;
  } else if (/approv|pending request/.test(qs)) {
    need('approvals'); intent = 'Pending approvals';
    const ww = where([`status = 'Pending'`]); if (scope) ww.add('branch_id = ?', scope);
    sql = `select request_no, request_type, branch_name, amount, requested_by_name, requested_at, reason from vw_approval_report ${ww.sql} order by requested_at limit 50`; params = ww.params;
  } else if (/consultant|agent|salesm|top|best|leader|perform/.test(qs)) {
    need('sales_team'); intent = 'Top consultants';
    const ww = where(); if (scope) ww.add('branch_id = ?', scope);
    sql = `select full_name, branch_name, specialization, status, active_leads, bookings_this_month, delivered, revenue, avg_response_min from vw_consultant_performance ${ww.sql} order by bookings_this_month desc, delivered desc limit 15`; params = ww.params;
  } else if (/aged|ageing|aging|old stock|unsold|sitting/.test(qs)) {
    need('inventory'); intent = 'Aged stock (> 45 days)';
    const ww = where(['days_in_stock > 45']); if (scope) ww.add('branch_id = ?', scope); if (ids.length) ww.add('model_id = ANY(?)', ids);
    sql = `select vin, make, model, variant, color, branch_name, status, days_in_stock from vw_stock_ageing ${ww.sql} order by days_in_stock desc limit 60`; params = ww.params;
  } else if (/lead|inquir|hot|prospect|walk/.test(qs)) {
    need('crm'); intent = /hot/.test(qs) ? 'Hot leads' : 'Leads';
    const ww = where([`created_at >= ${since}`]); if (scope) ww.add('branch_id = ?', scope); if (city) ww.add('city = ?', city); if (ids.length) ww.add('model_id = ANY(?)', ids);
    if (/hot/.test(qs)) { ww.add(`priority = ?`, 'Hot'); ww.add(`status in ('New','Contacted','Test Drive','Negotiation')`); }
    if (req.user.role_code === 'sales') ww.add('consultant_id = ?', req.user.consultant_id || 0);
    sql = /how many|count|number/.test(qs)
      ? `select branch_name, status, count(*) as leads from vw_inquiry_pipeline ${ww.sql} group by 1,2 order by 1,2`
      : `select inquiry_no, customer_name, make, model, inquiry_type, priority, status, branch_name, consultant_name, created_at from vw_inquiry_pipeline ${ww.sql} order by created_at desc limit 50`;
    params = ww.params;
  } else if (/sale|sold|revenue|booking|book|deliver/.test(qs)) {
    need('crm'); intent = `Sales ${periodLabel}`;
    const ww = where([`k.booked_at >= ${since}`, `k.status <> 'Cancelled'`]); if (scope) ww.add('k.branch_id = ?', scope); if (city) ww.add('b.city = ?', city); if (ids.length) ww.add('v.model_id = ANY(?)', ids);
    if (req.user.role_code === 'sales') ww.add('k.consultant_id = ?', req.user.consultant_id || 0);
    sql = `select b.name as branch, m.make || ' ' || m.model as model, count(*) as bookings, count(*) filter (where k.status='Delivered') as delivered, sum(k.net_price) as value
           from bookings k join branches b on b.id = k.branch_id join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id ${ww.sql} group by 1,2 order by bookings desc limit 40`;
    params = ww.params;
  } else {
    need('inventory'); intent = 'Available stock';
    w.add(`status = 'Available'`);
    if (/used|trade/.test(qs)) w.add(`condition = 'Used'`); else if (/new\b/.test(qs)) w.add(`condition = 'New'`);
    const color = qs.match(/\b(white|black|silver|grey|gray|red|blue)\b/)?.[1];
    if (color) w.add('color ilike ?', `%${color === 'gray' ? 'grey' : color}%`);
    sql = /how many|count|number/.test(qs)
      ? `select branch_name, make, model, variant, count(*) as units from vw_sales_stock ${w.sql} group by 1,2,3,4 order by units desc`
      : `select vin, make, model, variant, color, condition, branch_name, list_price, days_in_stock from vw_sales_stock ${w.sql} order by branch_name, model, days_in_stock desc limit 60`;
    params = w.params;
  }

  const rows = await many(sql, params);
  const n = rows.length;
  const total = rows.reduce((s, x) => s + Number(x.units || x.leads || x.bookings || 0), 0);
  answer = n === 0 ? `No ${intent.toLowerCase()} found${filters ? ` for ${filters}` : ''}.`
    : intent === 'Available stock' ? (total ? `${total} available unit(s)${filters ? ` for ${filters}` : ''} across ${new Set(rows.map((x) => x.branch_name)).size} branch(es).` : `${n} available unit(s)${filters ? ` for ${filters}` : ''}${n === 60 ? ' (showing first 60)' : ''}.`)
    : intent.startsWith('Sales') ? `${total} booking(s) ${periodLabel}${filters ? ` for ${filters}` : ''}, worth PKR ${rows.reduce((s, x) => s + Number(x.value), 0).toLocaleString()}.`
    : `${intent}: ${total || n} record(s)${filters ? ` · ${filters}` : ''}.`;
  res.json({ question: raw, intent, answer, columns: n ? Object.keys(rows[0]) : [], rows, sql: sql.replace(/\s+/g, ' ').trim(), params });
}));

export default r;
