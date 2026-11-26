import { Router } from 'express';
import { one, many, query, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope, protectCnic, normalizeCnic, cnicHash, decrypt, maskPhone, can } from '../security.js';
import { h, HttpError, where, paginate, sortClause, required, emit, sendMessage, pkr } from '../lib.js';

const r = Router();
const ACTIVE = ['New', 'Contacted', 'Test Drive', 'Negotiation', 'Booked'];

/** Consultant can only touch own leads; branch users limited to their branch. */
async function loadInquiry(q, id, user, lock = false) {
  const inq = await q.one(`select * from inquiries where id = $1 ${lock ? 'for update' : ''}`, [id]);
  if (!inq) throw new HttpError(404, 'Inquiry not found');
  if (user.branch_id && inq.branch_id !== user.branch_id) throw new HttpError(403, 'Inquiry belongs to another branch');
  if (user.role_code === 'sales' && inq.consultant_id && inq.consultant_id !== user.consultant_id)
    throw new HttpError(403, 'This lead is assigned to another consultant');
  return inq;
}

/** Find or create the customer (CNIC is the identity key). */
export async function upsertCustomer(q, c, branchCity) {
  if (!c) throw new HttpError(400, 'Customer details required');
  if (c.id) {
    const ex = await q.one('select * from customers where id = $1', [c.id]);
    if (!ex) throw new HttpError(400, 'Customer not found');
    return ex;
  }
  required(c, ['full_name', 'phone']);
  const phone = String(c.phone).replace(/[^\d+]/g, '').replace(/^0/, '+92').replace(/^92/, '+92');
  if (!/^\+92\d{10}$/.test(phone)) throw new HttpError(400, 'Phone must be a valid Pakistani mobile number (e.g. 0300-1234567)');
  let prot = null;
  if (c.cnic) {
    if (!normalizeCnic(c.cnic)) throw new HttpError(400, 'CNIC must have 13 digits (e.g. 35202-1234567-1)');
    prot = protectCnic(c.cnic);
    const ex = await q.one('select * from customers where cnic_hash = $1', [prot.cnic_hash]);
    if (ex) {
      await q('update customers set phone = $2, email = coalesce($3, email) where id = $1', [ex.id, phone, c.email || null]);
      return ex;
    }
  } else {
    const ex = await q.one('select * from customers where phone = $1 order by id limit 1', [phone]);
    if (ex) return ex;
  }
  return q.one(`insert into customers(full_name, phone, email, cnic_enc, cnic_hash, cnic_masked, city, address)
                values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [c.full_name.trim(), phone, c.email || null, prot?.cnic_enc || null, prot?.cnic_hash || null, prot?.cnic_masked || null, c.city || branchCity || null, c.address || null]);
}

/** Dynamic lead assignment: branch + specialization + lowest workload, row-locked. */
export async function autoAssign(q, inquiry, model, userId, method = 'Auto') {
  if (inquiry.inquiry_type === 'Service') return null;
  const spec = inquiry.inquiry_type === 'Trade-In' ? 'Used Cars' : model?.category === 'Commercial' ? 'Commercial Vehicles'
    : (inquiry.budget_max && model && inquiry.budget_max < model.base_price * 0.8) ? 'Car Financing' : 'New Cars';
  const c = await q.one(`
    select c.id, c.full_name, c.specialization from consultants c
     where c.branch_id = $1 and c.status in ('Available','Assigned')
     order by (c.specialization = $2) desc,
              -- hot leads go to the best recent closer; others to the least-loaded consultant
              case when $3 = 'Hot' then -(select count(*) from bookings k where k.consultant_id = c.id and k.status = 'Delivered'
                                                                          and k.delivered_at > now() - interval '90 days') else 0 end,
              (select count(*) from inquiries i where i.consultant_id = c.id and i.status in ('New','Contacted','Test Drive','Negotiation','Booked')) asc,
              c.id
     limit 1 for update skip locked`, [inquiry.branch_id, spec, inquiry.priority]);
  if (!c) return null;
  await q('update inquiries set consultant_id = $2 where id = $1', [inquiry.id, c.id]);
  await q(`insert into lead_assignments(inquiry_id, consultant_id, method, assigned_by) values ($1,$2,$3,$4)`, [inquiry.id, c.id, method, userId]);
  return c;
}

function scorePriority(type, budget, model, source) {
  if (type === 'Purchase' && model && budget && budget >= model.base_price * 0.95) return 'Hot';
  if (type === 'Purchase' && ['Walk-in', 'Referral'].includes(source)) return 'Hot';
  if (type === 'Purchase' || type === 'Test Drive') return 'Warm';
  if (type === 'Trade-In') return 'Warm';
  return 'Cold';
}

// ======================== INQUIRIES ======================================
r.get('/inquiries', requirePerm('crm'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'branch_id = ?', b);
  if (req.user.role_code === 'sales' && req.query.scope !== 'branch') w.add('(consultant_id = ? or consultant_id is null)', req.user.consultant_id || 0);
  w.when(req.query.status, 'status = ANY(?)', String(req.query.status || '').split(','));
  w.when(req.query.priority, 'priority = ?', req.query.priority);
  w.when(req.query.type, 'inquiry_type = ?', req.query.type);
  w.when(req.query.source, 'source = ?', req.query.source);
  w.when(req.query.consultant_id, 'consultant_id = ?', req.query.consultant_id);
  w.when(req.query.model_id, 'model_id = ?', req.query.model_id);
  w.when(req.query.from, 'created_at >= ?', req.query.from);
  w.when(req.query.to, "created_at < (?::date + 1)", req.query.to);
  if (req.query.active === '1') w.add(`status = ANY(?)`, ACTIVE);
  if (req.query.q) w.add('(inquiry_no ilike ? or customer_name ilike ? or customer_phone ilike ? or model ilike ?)', ...Array(4).fill(`%${req.query.q}%`));
  const order = sortClause(req, ['created_at', 'priority', 'status', 'customer_name', 'branch_name', 'response_minutes'], req.query.order === 'asc' ? 'created_at asc' : 'created_at desc');
  const [rows, cnt] = await Promise.all([
    many(`select * from vw_inquiry_pipeline ${w.sql} order by ${order} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from vw_inquiry_pipeline ${w.sql}`, w.params),
  ]);
  const showPhone = can(req.user, 'crm', 'update');
  res.json({ rows: rows.map((x) => ({ ...x, customer_phone: showPhone ? x.customer_phone : maskPhone(x.customer_phone) })), total: cnt.total, page, pageSize });
}));

r.get('/inquiries/board', requirePerm('crm'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'branch_id = ?', b);
  if (req.user.role_code === 'sales') w.add('consultant_id = ?', req.user.consultant_id || 0);
  w.when(req.query.priority, 'priority = ?', req.query.priority);
  w.add(`(status = ANY(?) or (status in ('Delivered','Lost') and updated_at > now() - interval '7 days'))`, ACTIVE);
  const rows = await many(`select * from (select *, row_number() over (partition by status order by (priority='Hot') desc, created_at desc) rn from vw_inquiry_pipeline ${w.sql}) x where rn <= 40`, w.params);
  const counts = await many(`select status, count(*) from vw_inquiry_pipeline ${w.sql} group by status`, w.params);
  res.json({ rows, counts });
}));

r.get('/inquiries/:id', requirePerm('crm'), h(async (req, res) => {
  const inq = await loadInquiry({ one }, req.params.id, { ...req.user, role_code: req.user.role_code === 'sales' ? 'sales-read' : req.user.role_code });
  const [detail, history, drives, bookings, messages, assignments, tradeIns] = await Promise.all([
    one('select * from vw_inquiry_pipeline where id = $1', [inq.id]),
    many(`select h.*, u.full_name as changed_by_name from inquiry_status_history h left join users u on u.id = h.changed_by where inquiry_id = $1 order by changed_at, h.id`, [inq.id]),
    many(`select t.*, m.make, m.model, m.variant from test_drives t left join car_models m on m.id = t.model_id where inquiry_id = $1 order by scheduled_at desc`, [inq.id]),
    many(`select k.*, v.vin from bookings k join vehicles v on v.id = k.vehicle_id where inquiry_id = $1 order by id desc`, [inq.id]),
    many(`select * from messages where customer_id = $1 order by created_at desc limit 20`, [inq.customer_id]),
    many(`select a.*, c.full_name as consultant_name from lead_assignments a join consultants c on c.id = a.consultant_id where inquiry_id = $1 order by assigned_at`, [inq.id]),
    many(`select * from trade_ins where inquiry_id = $1 order by id desc`, [inq.id]),
  ]);
  const cust = await one('select id, full_name, phone, email, cnic_masked, city, created_at, is_blacklisted, tax_status from customers where id = $1', [inq.customer_id]);
  if (!can(req.user, 'crm', 'update')) cust.phone = maskPhone(cust.phone);
  res.json({ ...detail, customer: cust, history, drives, bookings, messages, assignments, tradeIns, editable: !(req.user.role_code === 'sales' && inq.consultant_id && inq.consultant_id !== req.user.consultant_id) });
}));

r.post('/inquiries', requireFeature('crm.inquiries.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['branch_id', 'inquiry_type']);
  if (req.user.branch_id && Number(b.branch_id) !== req.user.branch_id) throw new HttpError(403, 'You can only create inquiries for your own branch');
  if (b.inquiry_type !== 'Service' && !b.model_id) throw new HttpError(400, 'Select the car model and variant of interest');
  const result = await tx(async (q) => {
    const branch = await q.one('select * from branches where id = $1 and has_showroom', [b.branch_id]);
    if (!branch) throw new HttpError(400, 'Invalid showroom branch');
    const model = b.model_id ? await q.one('select * from car_models where id = $1', [b.model_id]) : null;
    const cust = await upsertCustomer(q, b.customer, branch.city);
    const priority = b.priority || scorePriority(b.inquiry_type, Number(b.budget_max) || null, model, b.source);
    const inq = await q.one(`insert into inquiries(inquiry_no, customer_id, branch_id, model_id, inquiry_type, source, campaign_id, priority, budget_max, notes)
       values (fn_doc_no('INQ'), $1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [cust.id, branch.id, model?.id || null, b.inquiry_type, b.source || 'Walk-in', b.campaign_id || null, priority, b.budget_max || null, b.notes || null]);
    let consultant = null;
    if (b.consultant_id) {
      consultant = await q.one(`select * from consultants where id = $1 and branch_id = $2 for update`, [b.consultant_id, branch.id]);
      if (!consultant) throw new HttpError(400, 'Consultant must belong to the selected branch');
      await q('update inquiries set consultant_id = $2 where id = $1', [inq.id, consultant.id]);
      await q(`insert into lead_assignments(inquiry_id, consultant_id, method, assigned_by) values ($1,$2,'Manual',$3)`, [inq.id, consultant.id, req.user.id]);
    } else if (req.user.role_code === 'sales' && req.user.consultant_id && b.assign_to_me) {
      consultant = { id: req.user.consultant_id, full_name: req.user.full_name };
      await q('update inquiries set consultant_id = $2 where id = $1', [inq.id, consultant.id]);
      await q(`insert into lead_assignments(inquiry_id, consultant_id, method, assigned_by) values ($1,$2,'Manual',$3)`, [inq.id, consultant.id, req.user.id]);
    } else {
      consultant = await autoAssign(q, inq, model, req.user.id);
    }
    if (model) {
      await sendMessage(q, { template: 'LEAD_WELCOME', customerId: cust.id, refType: 'inquiry', refId: inq.id, userId: req.user.id,
        vars: { name: cust.full_name, model: `${model.make} ${model.model}`, consultant: consultant?.full_name || 'Our consultant', branch: branch.name } });
    }
    return { ...inq, consultant };
  }, req.user.id);
  emit('crm', 'dashboard', 'team');
  res.status(201).json(result);
}));

r.patch('/inquiries/:id', requireFeature('crm.inquiries.status'), h(async (req, res) => {
  const b = req.body || {};
  const row = await tx(async (q) => {
    const inq = await loadInquiry(q, req.params.id, req.user, true);
    if (b.status && b.status !== inq.status) {
      if (['Booked'].includes(b.status)) throw new HttpError(400, 'Use “Book Vehicle” to convert an inquiry — a verified advance payment is required');
      if (b.status === 'Lost' && !b.lost_reason) throw new HttpError(400, 'Please give a reason for marking the lead as lost');
      if (b.status === 'Lost' && (await q.one(`select 1 from bookings where inquiry_id = $1 and status in ('Booked','Sold')`, [inq.id])))
        throw new HttpError(400, 'This inquiry has an active booking — cancel the booking (refund approval) instead');
      await q('update inquiries set status = $2, lost_reason = coalesce($3, lost_reason) where id = $1', [inq.id, b.status, b.lost_reason || null]);
      if (b.note) await q(`update inquiry_status_history set note = $2 where id = (select max(id) from inquiry_status_history where inquiry_id = $1)`, [inq.id, b.note]);
    }
    if (b.priority && b.priority !== inq.priority) await q('update inquiries set priority = $2 where id = $1', [inq.id, b.priority]);
    if (b.notes !== undefined) await q('update inquiries set notes = $2 where id = $1', [inq.id, b.notes]);
    if (b.budget_max !== undefined) await q('update inquiries set budget_max = $2 where id = $1', [inq.id, b.budget_max || null]);
    return q.one('select * from vw_inquiry_pipeline where id = $1', [inq.id]);
  }, req.user.id);
  emit('crm', 'dashboard', 'team');
  res.json(row);
}));

// Assign / re-assign consultant (transaction: assignment + availability update)
r.post('/inquiries/:id/assign', requireFeature('crm.inquiries.assign'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const inq = await loadInquiry(q, req.params.id, req.user, true);
    if (['Delivered', 'Lost'].includes(inq.status)) throw new HttpError(400, 'Closed inquiries cannot be re-assigned');
    if (req.body.consultant_id) {
      const c = await q.one(`select * from consultants where id = $1 for update`, [req.body.consultant_id]);
      if (!c || c.branch_id !== inq.branch_id) throw new HttpError(400, 'Consultant must belong to the inquiry branch');
      if (c.status === 'Off Duty') throw new HttpError(400, `${c.full_name} is off duty`);
      await q('update inquiries set consultant_id = $2 where id = $1', [inq.id, c.id]);
      await q(`insert into lead_assignments(inquiry_id, consultant_id, method, assigned_by) values ($1,$2,'Manual',$3)`, [inq.id, c.id, req.user.id]);
      return c;
    }
    const model = inq.model_id ? await q.one('select * from car_models where id = $1', [inq.model_id]) : null;
    const prev = inq.consultant_id;
    await q('update inquiries set consultant_id = null where id = $1', [inq.id]);
    const c = await autoAssign(q, { ...inq, consultant_id: null }, model, req.user.id);
    if (!c) { await q('update inquiries set consultant_id = $2 where id = $1', [inq.id, prev]); throw new HttpError(409, 'No consultant with free capacity at this branch'); }
    return c;
  }, req.user.id);
  emit('crm', 'team');
  res.json(out);
}));

// Bulk auto-assign of unassigned leads
r.post('/inquiries/auto-assign', requireFeature('crm.inquiries.auto_assign'), h(async (req, res) => {
  const b = branchScope(req.user, req.body.branch_id);
  const n = await tx(async (q) => {
    const list = await q.many(`select i.*, m.category, m.base_price from inquiries i left join car_models m on m.id = i.model_id
                                where i.consultant_id is null and i.inquiry_type <> 'Service' and i.status in ('New','Contacted') ${b ? 'and i.branch_id = $1' : ''}
                                order by (i.priority = 'Hot') desc, i.created_at limit 200`, b ? [b] : []);
    let count = 0;
    for (const i of list) { if (await autoAssign(q, i, { category: i.category, base_price: i.base_price }, req.user.id)) count++; }
    return count;
  }, req.user.id);
  emit('crm', 'team');
  res.json({ assigned: n });
}));

// Test drives
r.post('/inquiries/:id/test-drives', requireFeature('crm.inquiries.test_drive'), h(async (req, res) => {
  required(req.body, ['scheduled_at']);
  const out = await tx(async (q) => {
    const inq = await loadInquiry(q, req.params.id, req.user, true);
    const td = await q.one(`insert into test_drives(inquiry_id, model_id, vehicle_id, branch_id, consultant_id, scheduled_at)
                            values ($1,$2,$3,$4,$5,$6) returning *`,
      [inq.id, req.body.model_id || inq.model_id, req.body.vehicle_id || null, inq.branch_id, inq.consultant_id, req.body.scheduled_at]);
    if (['New', 'Contacted'].includes(inq.status)) await q(`update inquiries set status = 'Test Drive' where id = $1`, [inq.id]);
    const info = await q.one(`select c.full_name, c.id as cid, m.make || ' ' || m.model as model, b.name as branch from inquiries i join customers c on c.id = i.customer_id
                              left join car_models m on m.id = $2 join branches b on b.id = i.branch_id where i.id = $1`, [inq.id, td.model_id]);
    await sendMessage(q, { template: 'TEST_DRIVE_REMINDER', customerId: info.cid, refType: 'test_drive', refId: td.id, userId: req.user.id,
      vars: { name: info.full_name, model: info.model, branch: info.branch, date: new Date(td.scheduled_at).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }) } });
    return td;
  }, req.user.id);
  emit('crm');
  res.status(201).json(out);
}));

r.patch('/test-drives/:id', requireFeature('crm.test_drives.update'), h(async (req, res) => {
  const td = await tx(async (q) => {
    const t = await q.one('select * from test_drives where id = $1 for update', [req.params.id]);
    if (!t) throw new HttpError(404, 'Test drive not found');
    await loadInquiry(q, t.inquiry_id, req.user);
    const row = await q.one('update test_drives set status = coalesce($2, status), feedback = coalesce($3, feedback) where id = $1 returning *', [t.id, req.body.status || null, req.body.feedback || null]);
    if (req.body.status === 'Completed') await q(`update inquiries set status = 'Negotiation' where id = $1 and status = 'Test Drive'`, [t.inquiry_id]);
    return row;
  }, req.user.id);
  emit('crm');
  res.json(td);
}));

r.get('/test-drives', requirePerm('crm'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 't.branch_id = ?', b);
  if (req.user.role_code === 'sales') w.add('t.consultant_id = ?', req.user.consultant_id || 0);
  w.when(req.query.status, 't.status = ?', req.query.status);
  if (req.query.upcoming === '1') w.add(`t.scheduled_at >= now() - interval '2 hours'`);
  const rows = await many(`select t.*, i.inquiry_no, c.full_name as customer_name, c.phone, m.make, m.model, m.variant, s.full_name as consultant_name, b.name as branch_name
     from test_drives t join inquiries i on i.id = t.inquiry_id join customers c on c.id = i.customer_id
     left join car_models m on m.id = t.model_id left join consultants s on s.id = t.consultant_id join branches b on b.id = t.branch_id
     ${w.sql} order by t.scheduled_at ${req.query.upcoming === '1' ? 'asc' : 'desc'} limit 100`, w.params);
  res.json({ rows });
}));

// ======================== CUSTOMERS ======================================
r.get('/customers', requirePerm('crm'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const w = where();
  if (req.query.q) {
    const cn = normalizeCnic(req.query.q);
    if (cn) w.add('cnic_hash = ?', cnicHash(cn));
    else w.add('(full_name ilike ? or phone ilike ? or email ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  }
  const b = branchScope(req.user, req.query.branch_id);
  if (b) w.add('exists (select 1 from inquiries i where i.customer_id = c.id and i.branch_id = ?)', b);
  const [rows, cnt] = await Promise.all([
    many(`select c.id, c.full_name, c.phone, c.email, c.cnic_masked, c.city, c.created_at,
            (select count(*) from inquiries i where i.customer_id = c.id) as inquiries,
            (select count(*) from bookings k where k.customer_id = c.id and k.status <> 'Cancelled') as bookings,
            (select coalesce(sum(amount),0) from payments p where p.customer_id = c.id) as total_paid,
            (select max(created_at) from inquiries i where i.customer_id = c.id) as last_activity
           from customers c ${w.sql} order by c.id desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from customers c ${w.sql}`, w.params),
  ]);
  const showPhone = can(req.user, 'crm', 'update');
  res.json({ rows: rows.map((x) => ({ ...x, phone: showPhone ? x.phone : maskPhone(x.phone) })), total: cnt.total, page, pageSize });
}));

r.get('/customers/:id', requirePerm('crm'), h(async (req, res) => {
  const c = await one('select id, full_name, phone, email, cnic_masked, city, address, created_at from customers where id = $1', [req.params.id]);
  if (!c) throw new HttpError(404, 'Customer not found');
  if (!can(req.user, 'crm', 'update')) c.phone = maskPhone(c.phone);
  const [inquiries, bookings, jobs, payments] = await Promise.all([
    many('select id, inquiry_no, inquiry_type, status, priority, make, model, branch_name, created_at from vw_inquiry_pipeline where customer_id = $1 order by id desc', [c.id]),
    many(`select k.id, k.booking_no, k.status, k.net_price, k.amount_paid, k.booked_at, v.vin, m.make, m.model, m.variant from bookings k join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id where customer_id = $1 order by k.id desc`, [c.id]),
    many(`select id, job_no, service_type, status, reg_no, created_at, labour_charges + parts_amount as total from job_cards where customer_id = $1 order by id desc limit 20`, [c.id]),
    many(`select receipt_no, amount, method, purpose, received_at from payments where customer_id = $1 order by received_at desc limit 30`, [c.id]),
  ]);
  res.json({ ...c, inquiries, bookings, jobs, payments, canReveal: canF(req.user, 'crm.customers.reveal_cnic') });
}));

// Reveal encrypted CNIC — restricted & logged
r.post('/customers/:id/reveal', requireFeature('crm.customers.reveal_cnic'), h(async (req, res) => {
  const c = await one('select id, full_name, cnic_enc from customers where id = $1', [req.params.id]);
  if (!c) throw new HttpError(404, 'Customer not found');
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'REVEAL_CNIC', $2, $3)`, [req.user.id, `Viewed CNIC of customer #${c.id} (${c.full_name})`, req.ip]);
  res.json({ cnic: decrypt(c.cnic_enc) });
}));

// Google Contacts export (vCard) of verified buyers
r.get('/customers-export.vcf', requireFeature('crm.customers.export_vcf'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const rows = await many(`select distinct c.id, c.full_name, c.phone, c.email, c.city from customers c join bookings k on k.customer_id = c.id
                            where k.status <> 'Cancelled' ${b ? 'and k.branch_id = $1' : ''} order by c.id desc limit 2000`, b ? [b] : []);
  await query(`insert into user_activity(user_id, action, details, ip) values ($1, 'EXPORT_CONTACTS', $2, $3)`, [req.user.id, `${rows.length} contacts exported to vCard`, req.ip]);
  const vcf = rows.map((c) => ['BEGIN:VCARD', 'VERSION:3.0', `FN:${c.full_name}`, `N:${c.full_name.split(' ').slice(1).join(' ')};${c.full_name.split(' ')[0]};;;`,
    `TEL;TYPE=CELL:${c.phone}`, c.email ? `EMAIL:${c.email}` : null, `ORG:Smart Car Customer`, c.city ? `ADR;TYPE=HOME:;;;${c.city};;;Pakistan` : null, 'CATEGORIES:Smart Car Buyers', 'END:VCARD'].filter(Boolean).join('\r\n')).join('\r\n');
  res.setHeader('Content-Type', 'text/vcard');
  res.setHeader('Content-Disposition', 'attachment; filename="smartcar-buyers.vcf"');
  res.send(vcf);
}));

export default r;
