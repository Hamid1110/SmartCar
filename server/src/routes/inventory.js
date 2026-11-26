import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope, can } from '../security.js';
import { h, HttpError, where, paginate, sortClause, required, num, emit, createApproval } from '../lib.js';

const r = Router();
const PO_APPROVAL_LIMIT = 500000;

/** RBAC price masking: consultants & workshop read vw_sales_stock (no cost / margin). */
const stockView = (user) => (canF(user, 'stock.vehicles.col.cost') ? 'vw_finance_stock' : 'vw_sales_stock');

// ======================== VEHICLES =======================================
r.get('/vehicles', requirePerm('inventory'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const view = stockView(req.user);
  const w = where();
  w.when(req.query.branch_id, 'branch_id = ?', req.query.branch_id);
  w.when(req.query.model_id, 'model_id = ?', req.query.model_id);
  w.when(req.query.make, 'make = ?', req.query.make);
  w.when(req.query.condition, 'condition = ?', req.query.condition);
  if (req.query.status) w.add('status = ANY(?)', String(req.query.status).split(','));
  else if (req.query.include_delivered !== '1') w.add(`status <> 'Delivered'`);
  if (req.query.aged === '1') w.add(`days_in_stock > 45 and status in ('Available','Reserved')`);
  if (req.query.q) w.add('(vin ilike ? or engine_no ilike ? or model ilike ? or variant ilike ? or color ilike ?)', ...Array(5).fill(`%${req.query.q}%`));
  const order = sortClause(req, ['received_at', 'list_price', 'days_in_stock', 'make', 'status', 'branch_name', 'expected_profit'], 'received_at desc');
  const [rows, cnt, summary] = await Promise.all([
    many(`select * from ${view} ${w.sql} order by ${order} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from ${view} ${w.sql}`, w.params),
    many(`select status, count(*) from vehicles group by status`),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize, summary, view, canSeeCost: view === 'vw_finance_stock' });
}));

r.get('/vehicles/:id', requirePerm('inventory'), h(async (req, res) => {
  const v = await one(`select * from ${stockView(req.user)} where id = $1`, [req.params.id]);
  if (!v) throw new HttpError(404, 'Vehicle not found');
  const [bookings, transfers, audit] = await Promise.all([
    many(`select k.id, k.booking_no, k.status, k.booked_at, k.delivered_at, c.full_name as customer_name, k.net_price from bookings k join customers c on c.id = k.customer_id where vehicle_id = $1 order by k.id desc`, [v.id]),
    many(`select t.*, fb.name as from_name, tb.name as to_name from vehicle_transfers t join branches fb on fb.id = t.from_branch_id join branches tb on tb.id = t.to_branch_id where vehicle_id = $1 order by t.id desc`, [v.id]),
    many(`select a.action, a.changed_fields, a.old_data->>'status' as old_status, a.new_data->>'status' as new_status, a.created_at, u.full_name
            from audit_log a left join users u on u.id = a.user_id where table_name = 'vehicles' and record_id = $1 order by a.id desc limit 30`, [String(v.id)]),
  ]);
  res.json({ ...v, bookings, transfers, audit });
}));

r.post('/vehicles', requireFeature('stock.vehicles.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['vin', 'engine_no', 'model_id', 'color', 'branch_id', 'purchase_cost', 'list_price']);
  if (!/^[A-HJ-NPR-Z0-9]{11,17}$/i.test(b.vin)) throw new HttpError(400, 'VIN must be 11–17 characters (letters I, O, Q not allowed)');
  if (num(b.list_price) <= num(b.purchase_cost)) throw new HttpError(400, 'List price must exceed purchase cost');
  const v = await tx((q) => q.one(`insert into vehicles(vin, engine_no, model_id, color, model_year, branch_id, condition, purchase_cost, dealer_margin, list_price, mileage_km, received_at)
      values (upper($1),upper($2),$3,$4,$5,$6,$7,$8,$9,$10,$11,coalesce($12::date, current_date)) returning *`,
    [b.vin, b.engine_no, b.model_id, b.color, b.model_year || new Date().getFullYear(), b.branch_id, b.condition || 'New', b.purchase_cost,
     num(b.list_price) - num(b.purchase_cost), b.list_price, b.mileage_km || 0, b.received_at || null]), req.user.id);
  emit('stock', 'dashboard');
  res.status(201).json(v);
}));

r.patch('/vehicles/:id', requireFeature('stock.vehicles.edit_price'), h(async (req, res) => {
  const b = req.body || {};
  const v = await tx(async (q) => {
    const cur = await q.one('select * from vehicles where id = $1 for update', [req.params.id]);
    if (!cur) throw new HttpError(404, 'Vehicle not found');
    if (['Sold', 'Delivered'].includes(cur.status)) throw new HttpError(400, 'Sold vehicles cannot be edited');
    const lp = b.list_price ?? cur.list_price;
    return q.one(`update vehicles set list_price = $2, dealer_margin = $2 - purchase_cost, color = coalesce($3, color), refurbishment_cost = coalesce($4, refurbishment_cost)
                  where id = $1 returning *`, [cur.id, lp, b.color || null, b.refurbishment_cost ?? null]);
  }, req.user.id);
  emit('stock');
  res.json(v);
}));

r.get('/stock/matrix', requirePerm('inventory'), h(async (req, res) => {
  const rows = await many(`select * from vw_live_branch_stock order by make, model, variant, branch_id`);
  res.json({ rows });
}));

// ======================== TRANSFERS ======================================
r.get('/transfers', requirePerm('inventory'), h(async (req, res) => {
  const w = where();
  w.when(req.query.status, 't.status = ?', req.query.status);
  const b = branchScope(req.user, req.query.branch_id);
  if (b) w.add('(t.from_branch_id = ? or t.to_branch_id = ?)', b, b);
  const rows = await many(`select t.*, v.vin, m.make, m.model, m.variant, v.color, fb.name as from_name, tb.name as to_name, u.full_name as requested_by_name, k.booking_no
      from vehicle_transfers t join vehicles v on v.id = t.vehicle_id join car_models m on m.id = v.model_id
      join branches fb on fb.id = t.from_branch_id join branches tb on tb.id = t.to_branch_id
      left join users u on u.id = t.requested_by left join bookings k on k.id = t.booking_id
      ${w.sql} order by t.created_at desc limit 200`, w.params);
  res.json({ rows });
}));

r.post('/transfers', h(async (req, res) => {
  if (!canF(req.user, 'stock.vehicles.transfer') && !canF(req.user, 'crm.bookings.transfer')) throw new HttpError(403, 'Transfer requests are switched off for your account');
  required(req.body, ['vehicle_id', 'to_branch_id']);
  const out = await tx(async (q) => {
    const v = await q.one('select * from vehicles where id = $1', [req.body.vehicle_id]);
    if (!v) throw new HttpError(404, 'Vehicle not found');
    const bk = await q.one(`select id, booking_no from bookings where vehicle_id = $1 and status in ('Booked','Sold')`, [v.id]);
    const t = await q.one(`insert into vehicle_transfers(transfer_no, vehicle_id, from_branch_id, to_branch_id, booking_id, reason, requested_by)
                           values (fn_doc_no('TRF'), $1, $2, $3, $4, $5, $6) returning *`,
      [v.id, v.branch_id, req.body.to_branch_id, bk?.id || null, req.body.reason || null, req.user.id]); // trigger validates
    const tb = await q.one('select name from branches where id = $1', [t.to_branch_id]);
    await createApproval(q, { type: 'Vehicle Transfer', refType: 'transfer', refId: t.id, branchId: t.from_branch_id, userId: req.user.id,
      details: { transfer_no: t.transfer_no, vin: v.vin, to: tb.name, booking_no: bk?.booking_no }, reason: req.body.reason || `Transfer to ${tb.name}` });
    return t;
  }, req.user.id);
  emit('stock', 'approvals');
  res.status(201).json(out);
}));

r.post('/transfers/:id/receive', requireFeature('stock.transfers.receive'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const t = await q.one('select * from vehicle_transfers where id = $1 for update', [req.params.id]);
    if (!t) throw new HttpError(404, 'Transfer not found');
    if (t.status !== 'In Transit') throw new HttpError(400, `Transfer is ${t.status}`);
    return q.one(`update vehicle_transfers set status = 'Received' where id = $1 returning *`, [t.id]); // trigger moves vehicle
  }, req.user.id);
  emit('stock', 'dashboard', 'crm');
  res.json(out);
}));

// ======================== PARTS & ACCESSORIES ============================
r.get('/parts', requirePerm('inventory'), h(async (req, res) => {
  const w = where();
  w.when(req.query.item_type, 'item_type = ?', req.query.item_type);
  w.when(req.query.category, 'category = ?', req.query.category);
  const b = req.query.branch_id || (req.user.role_code === 'workshop' ? req.user.branch_id : null);
  w.when(b, 'branch_id = ?', b);
  if (req.query.low === '1') w.add('is_low');
  if (req.query.q) w.add('(sku ilike ? or name ilike ? or brand ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const showCost = canF(req.user, 'stock.parts.col.cost');
  const rows = await many(`select * from vw_parts_stock ${w.sql} order by is_low desc, name, branch_id limit 1000`, w.params);
  res.json({ rows: showCost ? rows : rows.map(({ unit_cost, stock_value, ...x }) => x), showCost });
}));

r.get('/parts/catalog', requirePerm('inventory'), h(async (req, res) => {
  res.json({ rows: await many(`select p.*, (select coalesce(sum(quantity),0) from part_stock s where s.part_id = p.id) as total_qty from parts p order by item_type desc, name`) });
}));

r.post('/parts', requireFeature('stock.parts.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['sku', 'name', 'item_type', 'category', 'unit_cost', 'sale_price']);
  const out = await tx(async (q) => {
    const p = await q.one(`insert into parts(sku, name, item_type, category, brand, is_oem, unit_cost, sale_price, compatible_with)
                           values (upper($1),$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [b.sku, b.name, b.item_type, b.category, b.brand || null, !!b.is_oem, b.unit_cost, b.sale_price, b.compatible_with || null]);
    await q(`insert into part_stock(part_id, branch_id, quantity, min_threshold) select $1, id, 0, $2 from branches`, [p.id, b.min_threshold || 5]);
    return p;
  }, req.user.id);
  emit('stock');
  res.status(201).json(out);
}));

r.patch('/parts/:id/threshold', requireFeature('stock.parts.movement'), h(async (req, res) => {
  required(req.body, ['branch_id', 'min_threshold']);
  const row = await tx((q) => q.one(`update part_stock set min_threshold = $3, bin_location = coalesce($4, bin_location) where part_id = $1 and branch_id = $2 returning *`,
    [req.params.id, req.body.branch_id, req.body.min_threshold, req.body.bin_location || null]), req.user.id);
  emit('stock');
  res.json(row);
}));

// Receive / adjust / counter sale — trigger trg_parts_stock_guard updates stock & blocks negatives
r.post('/parts/movements', requireFeature('stock.parts.movement'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['part_id', 'branch_id', 'movement_type', 'quantity']);
  if (!['Receive', 'Adjustment', 'Sale'].includes(b.movement_type)) throw new HttpError(400, 'Use job cards for Issue and the transfer form for Transfer');
  if (b.movement_type === 'Adjustment' && !b.reference) throw new HttpError(400, 'Adjustments need a reason / reference');
  const row = await tx((q) => q.one(`insert into stock_movements(part_id, branch_id, movement_type, quantity, reference, created_by) values ($1,$2,$3,$4,$5,$6) returning *`,
    [b.part_id, b.branch_id, b.movement_type, parseInt(b.quantity), b.reference || null, req.user.id]), req.user.id);
  emit('stock', 'dashboard');
  res.status(201).json(row);
}));

// Inter-branch parts transfer: two movements in one atomic transaction
r.post('/parts/transfer', requireFeature('stock.parts.transfer'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['part_id', 'from_branch_id', 'to_branch_id', 'quantity']);
  if (Number(b.from_branch_id) === Number(b.to_branch_id)) throw new HttpError(400, 'Source and destination must differ');
  const ref = `PT-${Date.now().toString(36).toUpperCase()}`;
  await tx(async (q) => {
    await q(`insert into stock_movements(part_id, branch_id, movement_type, quantity, reference, created_by) values ($1,$2,'Transfer Out',$3,$4,$5)`, [b.part_id, b.from_branch_id, parseInt(b.quantity), ref, req.user.id]);
    await q(`insert into stock_movements(part_id, branch_id, movement_type, quantity, reference, created_by) values ($1,$2,'Transfer In',$3,$4,$5)`, [b.part_id, b.to_branch_id, parseInt(b.quantity), ref, req.user.id]);
  }, req.user.id);
  emit('stock');
  res.status(201).json({ ok: true, reference: ref });
}));

r.get('/parts/movements', requirePerm('inventory'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const w = where();
  w.when(req.query.part_id, 'sm.part_id = ?', req.query.part_id);
  w.when(req.query.branch_id, 'sm.branch_id = ?', req.query.branch_id);
  w.when(req.query.type, 'sm.movement_type = ?', req.query.type);
  if (req.query.q) w.add('(p.sku ilike ? or p.name ilike ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  const [rows, cnt] = await Promise.all([
    many(`select sm.*, p.sku, p.name, b.name as branch_name, j.job_no, u.full_name as user_name from stock_movements sm join parts p on p.id = sm.part_id
           join branches b on b.id = sm.branch_id left join job_cards j on j.id = sm.job_card_id left join users u on u.id = sm.created_by
           ${w.sql} order by sm.created_at desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from stock_movements sm join parts p on p.id = sm.part_id ${w.sql}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize });
}));

r.get('/parts/consumption', requirePerm('inventory'), h(async (req, res) => {
  res.json({ rows: await many(`select * from vw_parts_issue_consumption order by consumed desc nulls last limit 200`) });
}));

// ======================== TRADE-INS ======================================
r.get('/trade-ins', requirePerm('inventory'), h(async (req, res) => {
  const w = where();
  w.when(req.query.status, 't.status = ?', req.query.status);
  const b = branchScope(req.user, req.query.branch_id);
  w.when(b, 't.branch_id = ?', b);
  if (req.query.customer_id) w.add('t.customer_id = ?', req.query.customer_id);
  const rows = await many(`select t.*, c.full_name as customer_name, b.name as branch_name, i.inquiry_no, u.full_name as evaluated_by_name, v.id as vehicle_id, v.vin
      from trade_ins t join customers c on c.id = t.customer_id join branches b on b.id = t.branch_id left join inquiries i on i.id = t.inquiry_id
      left join users u on u.id = t.evaluated_by left join vehicles v on v.trade_in_id = t.id ${w.sql} order by t.created_at desc limit 300`, w.params);
  res.json({ rows });
}));

r.post('/trade-ins', requireFeature('stock.tradeins.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['make', 'model', 'model_year', 'offered_value']);
  const out = await tx(async (q) => {
    let customerId = b.customer_id, branchId = b.branch_id || req.user.branch_id;
    if (b.inquiry_id) {
      const i = await q.one('select * from inquiries where id = $1', [b.inquiry_id]);
      if (!i) throw new HttpError(404, 'Inquiry not found');
      customerId = i.customer_id; branchId = i.branch_id;
    }
    if (!customerId || !branchId) throw new HttpError(400, 'Customer and branch are required');
    const t = await q.one(`insert into trade_ins(trade_no, inquiry_id, customer_id, branch_id, make, model, model_year, reg_no, mileage_km, inspection_score, asking_price, offered_value, evaluated_by)
                           values (fn_doc_no('TI'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`,
      [b.inquiry_id || null, customerId, branchId, b.make, b.model, b.model_year, b.reg_no || null, b.mileage_km || null, b.inspection_score || null, b.asking_price || null, b.offered_value, req.user.id]);
    await createApproval(q, { type: 'Trade-In Valuation', refType: 'trade_in', refId: t.id, branchId, amount: t.offered_value, userId: req.user.id,
      details: { trade_no: t.trade_no, vehicle: `${t.make} ${t.model} ${t.model_year}`, score: t.inspection_score, asking: t.asking_price },
      reason: `Trade-in valuation of ${t.make} ${t.model} ${t.model_year}` });
    return t;
  }, req.user.id);
  emit('stock', 'approvals', 'crm');
  res.status(201).json(out);
}));

r.post('/trade-ins/:id/add-to-stock', requireFeature('stock.tradeins.add_stock'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['vin', 'engine_no', 'model_id', 'color', 'list_price']);
  const out = await tx(async (q) => {
    const t = await q.one('select * from trade_ins where id = $1 for update', [req.params.id]);
    if (!t) throw new HttpError(404, 'Trade-in not found');
    if (!['Approved', 'Applied'].includes(t.status)) throw new HttpError(400, `Trade-in is ${t.status}`);
    const cost = Number(t.approved_value);
    const refurb = Number(b.refurbishment_cost || 0);
    const v = await q.one(`insert into vehicles(vin, engine_no, model_id, color, model_year, branch_id, condition, purchase_cost, dealer_margin, list_price, mileage_km, inspection_score, refurbishment_cost, trade_in_id)
                           values (upper($1),upper($2),$3,$4,$5,$6,'Used',$7,$8,$9,$10,$11,$12,$13) returning *`,
      [b.vin, b.engine_no, b.model_id, b.color, t.model_year, t.branch_id, cost, num(b.list_price) - cost, b.list_price, t.mileage_km || 0, t.inspection_score, refurb, t.id]);
    await q(`update trade_ins set status = 'Added to Stock' where id = $1`, [t.id]);
    return v;
  }, req.user.id);
  emit('stock');
  res.status(201).json(out);
}));

// ======================== PURCHASE ORDERS ================================
r.get('/purchase-orders', requirePerm('inventory'), h(async (req, res) => {
  const rows = await many(`select po.*, b.name as branch_name, u.full_name as created_by_name,
        (select json_agg(json_build_object('part_id', i.part_id, 'sku', p.sku, 'name', p.name, 'quantity', i.quantity, 'unit_cost', i.unit_cost))
           from po_items i join parts p on p.id = i.part_id where i.po_id = po.id) as items
      from purchase_orders po join branches b on b.id = po.branch_id left join users u on u.id = po.created_by order by po.created_at desc limit 200`);
  res.json({ rows, approvalLimit: PO_APPROVAL_LIMIT });
}));

r.post('/purchase-orders', requireFeature('stock.po.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['branch_id', 'supplier']);
  if (!Array.isArray(b.items) || !b.items.length) throw new HttpError(400, 'Add at least one item');
  const out = await tx(async (q) => {
    const total = b.items.reduce((s, i) => s + num(i.quantity) * num(i.unit_cost), 0);
    const needs = total > PO_APPROVAL_LIMIT;
    const po = await q.one(`insert into purchase_orders(po_no, branch_id, supplier, total_amount, status, notes, created_by) values (fn_doc_no('PO'), $1,$2,$3,$4,$5,$6) returning *`,
      [b.branch_id, b.supplier, total, needs ? 'Pending Approval' : 'Approved', b.notes || null, req.user.id]);
    for (const i of b.items) await q('insert into po_items(po_id, part_id, quantity, unit_cost) values ($1,$2,$3,$4)', [po.id, i.part_id, parseInt(i.quantity), num(i.unit_cost)]);
    if (needs) await createApproval(q, { type: 'Procurement', refType: 'purchase_order', refId: po.id, branchId: po.branch_id, amount: total, userId: req.user.id,
      details: { po_no: po.po_no, supplier: po.supplier, items: b.items.length }, reason: `PO above PKR ${PO_APPROVAL_LIMIT.toLocaleString()} threshold` });
    return po;
  }, req.user.id);
  emit('stock', 'approvals');
  res.status(201).json(out);
}));

r.post('/purchase-orders/:id/receive', requireFeature('stock.po.receive'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const po = await q.one('select * from purchase_orders where id = $1 for update', [req.params.id]);
    if (!po) throw new HttpError(404, 'PO not found');
    if (po.status !== 'Approved') throw new HttpError(400, `PO is ${po.status} — only approved POs can be received`);
    const items = await q.many('select * from po_items where po_id = $1', [po.id]);
    for (const i of items) await q(`insert into stock_movements(part_id, branch_id, movement_type, quantity, reference, created_by) values ($1,$2,'Receive',$3,$4,$5)`, [i.part_id, po.branch_id, i.quantity, po.po_no, req.user.id]);
    await q(`insert into ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by)
             values (fn_doc_no('TXN'), $1, 'Procurement', 'Out', $2, 'purchase_order', $3, $4, $5)`, [po.branch_id, po.total_amount, po.id, `Parts procurement · ${po.po_no} · ${po.supplier}`, req.user.id]);
    return q.one(`update purchase_orders set status = 'Received', received_at = now() where id = $1 returning *`, [po.id]);
  }, req.user.id);
  emit('stock', 'accounts');
  res.json(out);
}));

export default r;
