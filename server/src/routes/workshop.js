import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope } from '../security.js';
import { h, HttpError, where, paginate, required, num, emit, sendMessage, pkr } from '../lib.js';
import { upsertCustomer } from './crm.js';

const r = Router();

async function loadJob(q, id, user, lock = false) {
  const j = await q.one(`select * from job_cards where id = $1 ${lock ? 'for update' : ''}`, [id]);
  if (!j) throw new HttpError(404, 'Job card not found');
  if (user.branch_id && j.branch_id !== user.branch_id) throw new HttpError(403, 'Job card belongs to another workshop');
  return j;
}

r.get('/workshop/board', requirePerm('workshop'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const w = where(); w.when(b, 'branch_id = ?', b);
  const [bays, queue, load, completed] = await Promise.all([
    many(`select * from vw_workshop_board ${w.sql} order by branch_id, bay_no`, w.params),
    many(`select j.*, c.full_name as customer_name, m.make, m.model, b.name as branch_name from job_cards j join customers c on c.id = j.customer_id
            left join car_models m on m.id = j.model_id join branches b on b.id = j.branch_id where j.status = 'Queued' ${b ? 'and j.branch_id = $1' : ''}
            order by (j.priority='Urgent') desc, j.is_warranty desc, j.created_at`, b ? [b] : []),
    many(`select * from vw_workshop_load order by branch_id`),
    many(`select j.*, c.full_name as customer_name, m.make, m.model, b.name as branch_name, (j.labour_charges + j.parts_amount) as total from job_cards j join customers c on c.id = j.customer_id
            left join car_models m on m.id = j.model_id join branches b on b.id = j.branch_id where j.status = 'Completed' ${b ? 'and j.branch_id = $1' : ''} order by j.completed_at`, b ? [b] : []),
  ]);
  res.json({ bays, queue, load, completed });
}));

r.get('/workshop/jobs', requirePerm('workshop'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'j.branch_id = ?', b);
  w.when(req.query.status, 'j.status = ANY(?)', String(req.query.status || '').split(','));
  w.when(req.query.service_type, 'j.service_type = ?', req.query.service_type);
  w.when(req.query.priority, 'j.priority = ?', req.query.priority);
  if (req.query.warranty === '1') w.add('j.is_warranty');
  if (req.query.overdue === '1') w.add(`j.status in ('Queued','In Progress') and j.promised_at < now()`);
  if (req.query.q) w.add('(j.job_no ilike ? or j.reg_no ilike ? or c.full_name ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const base = `from job_cards j join customers c on c.id = j.customer_id left join car_models m on m.id = j.model_id join branches b on b.id = j.branch_id
                left join service_bays sb on sb.id = j.bay_id left join mechanics mc on mc.id = j.mechanic_id ${w.sql}`;
  const [rows, cnt] = await Promise.all([
    many(`select j.*, c.full_name as customer_name, m.make, m.model, b.name as branch_name, sb.bay_no, mc.full_name as mechanic_name,
            (j.labour_charges + j.parts_amount) as total, (j.status in ('Queued','In Progress') and j.promised_at < now()) as is_overdue
          ${base} order by j.created_at ${req.query.order === 'asc' ? 'asc' : 'desc'} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total ${base}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize });
}));

r.get('/workshop/jobs/:id', requirePerm('workshop'), h(async (req, res) => {
  const j = await loadJob({ one }, req.params.id, req.user);
  const [detail, parts, invoice, payments, audit] = await Promise.all([
    one(`select j.*, c.full_name as customer_name, c.phone, m.make, m.model, m.variant, b.name as branch_name, sb.bay_no, sb.bay_type, mc.full_name as mechanic_name, mc.skill
           from job_cards j join customers c on c.id = j.customer_id left join car_models m on m.id = j.model_id join branches b on b.id = j.branch_id
           left join service_bays sb on sb.id = j.bay_id left join mechanics mc on mc.id = j.mechanic_id where j.id = $1`, [j.id]),
    many(`select jp.*, p.sku, p.name, p.is_oem from job_parts jp join parts p on p.id = jp.part_id where job_card_id = $1 order by jp.id`, [j.id]),
    one(`select * from invoices where job_card_id = $1`, [j.id]),
    many(`select * from payments where job_card_id = $1`, [j.id]),
    many(`select a.changed_fields, a.old_data->>'status' as old_status, a.new_data->>'status' as new_status, a.created_at, u.full_name from audit_log a left join users u on u.id = a.user_id
            where table_name = 'job_cards' and record_id = $1 order by a.id`, [String(j.id)]),
  ]);
  res.json({ ...detail, parts, invoice, payments, audit, total: Number(detail.labour_charges) + Number(detail.parts_amount) });
}));

/** Load balancing: choose the least-loaded workshop in the same city. */
async function pickWorkshop(q, preferredBranch) {
  const pref = await q.one('select * from branches where id = $1', [preferredBranch]);
  const rows = await q.many(`select * from vw_workshop_load where city = $1 order by load_pct asc nulls last, queued asc`, [pref.city]);
  return rows[0]?.branch_id || preferredBranch;
}

r.post('/workshop/jobs', requireFeature('workshop.jobs.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['service_type', 'branch_id']);
  const out = await tx(async (q) => {
    let branchId = Number(b.branch_id);
    if (req.user.branch_id && branchId !== req.user.branch_id && !b.load_balance) throw new HttpError(403, 'You can only create jobs for your own workshop');
    if (b.load_balance) branchId = await pickWorkshop(q, branchId);
    const cust = await upsertCustomer(q, b.customer);
    const j = await q.one(`insert into job_cards(job_no, customer_id, vehicle_vin, reg_no, model_id, branch_id, service_type, priority, complaint, odometer_km, labour_charges, created_by)
                           values (fn_doc_no('JC'), $1,$2,upper($3),$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [cust.id, b.vehicle_vin || null, b.reg_no || null, b.model_id || null, branchId, b.service_type, b.priority || 'Normal', b.complaint || null, b.odometer_km || null,
       b.service_type === 'Warranty Repair' ? 0 : (b.labour_charges || 0), req.user.id]);
    // trigger trg_job_card_resources already tried to assign a free bay + mechanic
    return q.one(`select j.*, sb.bay_no, mc.full_name as mechanic_name, br.name as branch_name from job_cards j left join service_bays sb on sb.id = j.bay_id
                  left join mechanics mc on mc.id = j.mechanic_id join branches br on br.id = j.branch_id where j.id = $1`, [j.id]);
  }, req.user.id);
  emit('workshop', 'dashboard');
  res.status(201).json(out);
}));

r.patch('/workshop/jobs/:id', requirePerm('workshop'), h(async (req, res) => {
  const b = req.body || {};
  const need = b.status === 'In Progress' ? 'workshop.jobs.start' : b.status === 'Cancelled' ? 'workshop.jobs.cancel' : 'workshop.jobs.complete';
  if (!canF(req.user, need)) throw new HttpError(403, 'Switched off for your account');
  const out = await tx(async (q) => {
    const j = await loadJob(q, req.params.id, req.user, true);
    if (b.status === 'In Progress' && j.status === 'Queued') {
      const bay = b.bay_id ? await q.one(`select * from service_bays where id = $1 and branch_id = $2 and status = 'Free' for update`, [b.bay_id, j.branch_id]) : null;
      const mech = b.mechanic_id ? await q.one(`select * from mechanics where id = $1 and branch_id = $2 and status = 'Available' for update`, [b.mechanic_id, j.branch_id]) : null;
      if (!bay) throw new HttpError(400, 'Select a free bay at this workshop');
      if (!mech) throw new HttpError(400, 'Select an available mechanic at this workshop');
      await q(`update job_cards set bay_id = $2, mechanic_id = $3, status = 'In Progress' where id = $1`, [j.id, bay.id, mech.id]);
    } else if (b.status && b.status !== j.status) {
      await q(`update job_cards set status = $2 where id = $1`, [j.id, b.status]);
    }
    if (b.labour_charges !== undefined && !j.is_warranty) await q('update job_cards set labour_charges = $2 where id = $1', [j.id, num(b.labour_charges)]);
    if (b.priority) await q('update job_cards set priority = $2 where id = $1', [j.id, b.priority]);
    if (b.complaint !== undefined) await q('update job_cards set complaint = $2 where id = $1', [j.id, b.complaint]);
    return q.one('select * from job_cards where id = $1', [j.id]);
  }, req.user.id);
  emit('workshop', 'dashboard');
  res.json(out);
}));

// Issue parts against job card → trigger chain: job_parts → stock_movements → part_stock guard
r.post('/workshop/jobs/:id/parts', requireFeature('workshop.jobs.issue_parts'), h(async (req, res) => {
  required(req.body, ['part_id', 'quantity']);
  const out = await tx(async (q) => {
    const j = await loadJob(q, req.params.id, req.user, true);
    const p = await q.one('select * from parts where id = $1', [req.body.part_id]);
    if (!p) throw new HttpError(404, 'Part not found');
    return q.one(`insert into job_parts(job_card_id, part_id, quantity, unit_price, issued_by) values ($1,$2,$3,$4,$5) returning *`,
      [j.id, p.id, parseInt(req.body.quantity), j.is_warranty ? 0 : p.sale_price, req.user.id]);
  }, req.user.id);
  emit('workshop', 'stock');
  res.status(201).json(out);
}));

r.post('/workshop/jobs/:id/parts/:jp/return', requireFeature('workshop.jobs.return_parts'), h(async (req, res) => {
  await tx(async (q) => {
    const j = await loadJob(q, req.params.id, req.user, true);
    if (!['Queued', 'In Progress'].includes(j.status)) throw new HttpError(400, 'Parts can only be returned from open jobs');
    const jp = await q.one(`update job_parts set status = 'Returned' where id = $1 and job_card_id = $2 and status = 'Issued' returning *`, [req.params.jp, j.id]);
    if (!jp) throw new HttpError(400, 'Part line not returnable');
  }, req.user.id);
  emit('workshop', 'stock');
  res.json({ ok: true });
}));

// Deliver: service invoice + payment + status as one transaction
r.post('/workshop/jobs/:id/deliver', requireFeature('workshop.jobs.deliver'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const j = await loadJob(q, req.params.id, req.user, true);
    if (j.status !== 'Completed') throw new HttpError(400, 'Complete the job before delivery');
    const total = Number(j.labour_charges) + Number(j.parts_amount);
    let inv = null, pay = null;
    if (total > 0) {
      const sub = Math.round((total / 1.18) * 100) / 100;
      inv = await q.one(`insert into invoices(invoice_no, invoice_type, job_card_id, customer_id, branch_id, subtotal, tax_rate, tax_amount, total, status, issued_by)
                         values (fn_doc_no('INV'), 'Service', $1,$2,$3,$4,18,$5,$6,'Paid',$7) returning *`, [j.id, j.customer_id, j.branch_id, sub, +(total - sub).toFixed(2), total, req.user.id]);
      pay = await q.one(`insert into payments(receipt_no, job_card_id, customer_id, branch_id, amount, method, purpose, received_by)
                         values (fn_doc_no('RCP'), $1,$2,$3,$4,$5,'Service',$6) returning *`, [j.id, j.customer_id, j.branch_id, total, req.body?.method || 'Cash', req.user.id]);
    }
    await q(`update job_cards set status = 'Delivered' where id = $1`, [j.id]);
    await sendMessage(q, { template: 'SERVICE_READY', customerId: j.customer_id, refType: 'job', refId: j.id, userId: req.user.id,
      vars: { job_no: j.job_no, reg_no: j.reg_no || '', amount: pkr(total) } });
    return { invoice: inv, payment: pay };
  }, req.user.id);
  emit('workshop', 'accounts', 'dashboard');
  res.json(out);
}));

r.post('/workshop/auto-assign', requireFeature('workshop.board.auto_assign'), h(async (req, res) => {
  const b = branchScope(req.user, req.body.branch_id);
  const n = await tx(async (q) => {
    const branches = b ? [{ id: b }] : await q.many('select id from branches where has_workshop');
    let total = 0;
    for (const br of branches) total += (await q.one('select fn_assign_queued_jobs($1) as n', [br.id])).n;
    return total;
  }, req.user.id);
  emit('workshop');
  res.json({ assigned: n });
}));

r.post('/workshop/escalate', requireFeature('workshop.board.escalate'), h(async (req, res) => {
  const out = await tx((q) => q.one('select fn_run_escalations() as r'), req.user.id);
  emit('workshop', 'alerts', 'dashboard');
  res.json(out.r);
}));

r.get('/workshop/load', requirePerm('workshop'), h(async (req, res) => {
  res.json({ rows: await many('select * from vw_workshop_load order by city, branch_id') });
}));

r.get('/workshop/mechanics', requirePerm('workshop'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const rows = await many(`select mc.*, b.name as branch_name,
       (select job_no from job_cards j where j.mechanic_id = mc.id and j.status = 'In Progress' limit 1) as current_job,
       (select count(*) from job_cards j where j.mechanic_id = mc.id and j.completed_at >= now() - interval '30 days') as jobs_30d,
       (select round(avg(extract(epoch from (j.completed_at - j.started_at))/3600)::numeric, 1) from job_cards j where j.mechanic_id = mc.id and j.completed_at >= now() - interval '90 days') as avg_hours
     from mechanics mc join branches b on b.id = mc.branch_id ${b ? 'where mc.branch_id = $1' : ''} order by mc.branch_id, mc.full_name`, b ? [b] : []);
  res.json({ rows });
}));

r.post('/workshop/mechanics', requireFeature('workshop.mechanics.create'), h(async (req, res) => {
  required(req.body, ['full_name', 'branch_id', 'skill']);
  const m = await tx((q) => q.one('insert into mechanics(full_name, phone, branch_id, skill) values ($1,$2,$3,$4) returning *',
    [req.body.full_name, req.body.phone || null, req.body.branch_id, req.body.skill]), req.user.id);
  await tx((q) => q('select fn_assign_queued_jobs($1)', [m.branch_id]), req.user.id);
  emit('workshop');
  res.status(201).json(m);
}));

r.patch('/workshop/mechanics/:id', requireFeature('workshop.mechanics.clock'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const m = await q.one('select * from mechanics where id = $1 for update', [req.params.id]);
    if (!m) throw new HttpError(404, 'Mechanic not found');
    if (req.body.status === 'Off Duty' && m.status === 'Busy') throw new HttpError(400, 'Mechanic is on a job — complete or re-queue it first');
    const row = await q.one('update mechanics set status = coalesce($2, status), skill = coalesce($3, skill) where id = $1 returning *', [m.id, req.body.status || null, req.body.skill || null]);
    if (row.status === 'Available') await q('select fn_assign_queued_jobs($1)', [m.branch_id]);
    return row;
  }, req.user.id);
  emit('workshop');
  res.json(out);
}));

r.patch('/workshop/bays/:id', requireFeature('workshop.board.bay_toggle'), h(async (req, res) => {
  required(req.body, ['status']);
  if (!['Free', 'Maintenance'].includes(req.body.status)) throw new HttpError(400, 'Bays can only be set Free or Maintenance manually');
  const out = await tx(async (q) => {
    const bay = await q.one('select * from service_bays where id = $1 for update', [req.params.id]);
    if (!bay) throw new HttpError(404, 'Bay not found');
    if (bay.status === 'Occupied') throw new HttpError(400, 'Bay is occupied by an active job');
    return q.one('update service_bays set status = $2 where id = $1 returning *', [bay.id, req.body.status]); // trigger assigns queued job if freed
  }, req.user.id);
  emit('workshop');
  res.json(out);
}));

export default r;
