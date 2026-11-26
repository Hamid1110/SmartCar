import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope, can } from '../security.js';
import { h, HttpError, where, paginate, sortClause, required, num, emit, sendMessage, createApproval, pkr } from '../lib.js';
import { upsertCustomer } from './crm.js';
import { ensureRegistration } from './extras.js';

const r = Router();
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

const BOOKING_SQL = `
  select k.*, c.full_name as customer_name, c.phone as customer_phone, c.cnic_masked, v.vin, v.engine_no, v.color, v.status as vehicle_status,
         v.branch_id as vehicle_branch_id, vb.name as vehicle_branch_name, m.make, m.model, m.variant, b.name as branch_name,
         s.full_name as consultant_name, (k.net_price - k.amount_paid) as balance,
         i.inquiry_no, p.id as plan_id
    from bookings k
    join customers c on c.id = k.customer_id
    join vehicles v on v.id = k.vehicle_id
    join branches vb on vb.id = v.branch_id
    join car_models m on m.id = v.model_id
    join branches b on b.id = k.branch_id
    left join consultants s on s.id = k.consultant_id
    left join inquiries i on i.id = k.inquiry_id
    left join installment_plans p on p.booking_id = k.id`;

async function loadBooking(q, id, user, lock = false) {
  const bk = await q.one(`select * from bookings where id = $1 ${lock ? 'for update' : ''}`, [id]);
  if (!bk) throw new HttpError(404, 'Booking not found');
  if (user.branch_id && bk.branch_id !== user.branch_id) throw new HttpError(403, 'Booking belongs to another branch');
  if (user.role_code === 'sales' && bk.consultant_id !== user.consultant_id) throw new HttpError(403, 'This booking belongs to another consultant');
  return bk;
}

r.get('/bookings', requirePerm('crm'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'k.branch_id = ?', b);
  if (req.user.role_code === 'sales') w.add('k.consultant_id = ?', req.user.consultant_id || 0);
  w.when(req.query.status, 'k.status = ANY(?)', String(req.query.status || '').split(','));
  w.when(req.query.payment_mode, 'k.payment_mode = ?', req.query.payment_mode);
  if (req.query.overdue === '1') w.add(`k.status in ('Booked','Sold') and k.promised_delivery < current_date`);
  if (req.query.q) w.add('(k.booking_no ilike ? or c.full_name ilike ? or v.vin ilike ? or m.model ilike ?)', ...Array(4).fill(`%${req.query.q}%`));
  const order = sortClause(req, ['booked_at', 'net_price', 'promised_delivery', 'status'], req.query.order === 'asc' ? 'k.booked_at asc' : 'k.booked_at desc');
  const [rows, cnt, sums] = await Promise.all([
    many(`${BOOKING_SQL} ${w.sql} order by ${order} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from bookings k join customers c on c.id = k.customer_id join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id ${w.sql}`, w.params),
    many(`select k.status, count(*) from bookings k ${b ? 'where k.branch_id = $1' : ''} group by 1`, b ? [b] : []),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize, counts: sums });
}));

r.get('/bookings/:id', requirePerm('crm'), h(async (req, res) => {
  await loadBooking({ one }, req.params.id, { ...req.user, role_code: req.user.role_code === 'sales' ? 'sales' : 'x' });
  const bk = await one(`${BOOKING_SQL} where k.id = $1`, [req.params.id]);
  const [payments, invoice, plan, approvals, transfers, messages] = await Promise.all([
    many(`select p.*, u.full_name as received_by_name from payments p left join users u on u.id = p.received_by where booking_id = $1 order by received_at`, [bk.id]),
    one(`select * from invoices where booking_id = $1`, [bk.id]),
    one(`select * from installment_plans where booking_id = $1`, [bk.id]),
    many(`select * from vw_approval_report where ref_type = 'booking' and ref_id = $1 order by requested_at desc`, [bk.id]),
    many(`select t.*, fb.name as from_name, tb.name as to_name from vehicle_transfers t join branches fb on fb.id = t.from_branch_id join branches tb on tb.id = t.to_branch_id where vehicle_id = $1 order by id desc`, [bk.vehicle_id]),
    many(`select * from messages where ref_type = 'booking' and ref_id = $1 order by created_at desc`, [bk.id]),
  ]);
  const compensation = await one('select days_late, rate_pct, compensation from vw_delivery_compensation where id = $1', [bk.id]);
  const registration = await one('select id, status, reg_no, province from vehicle_registrations where booking_id = $1', [bk.id]);
  if (plan) plan.schedule = await many('select * from installments where plan_id = $1 order by seq_no', [plan.id]);
  res.json({ ...bk, payments, invoice, plan, approvals, transfers, messages, compensation, registration });
}));

/**
 * ACID booking (PBO):
 *  lock chassis FOR UPDATE → verify Available → insert booking (trigger re-checks, reserves vehicle,
 *  moves inquiry to Booked) → record verified advance payment (trigger posts ledger) → receipt + WhatsApp.
 *  Any failure rolls back everything; no booking can exist without a committed payment.
 */
export async function createBooking(user, b, { holdMs = 0 } = {}) {
  required(b, ['vehicle_id', 'advance_amount']);
  const advance = num(b.advance_amount, 'advance amount');
  if (advance <= 0) throw new HttpError(400, 'A verified booking advance is required to issue a PBO');
  return tx(async (q) => {
    // 1. row-level lock on the chassis
    const v = await q.one(`select v.*, m.make, m.model, m.variant from vehicles v join car_models m on m.id = v.model_id where v.id = $1 for update of v`, [b.vehicle_id]);
    if (!v) throw new HttpError(404, 'Vehicle not found');
    if (holdMs) await sleep(holdMs); // demo: widen the race window
    if (v.status !== 'Available') throw new HttpError(409, `Chassis ${v.vin} is already ${v.status} — it cannot be booked again`);

    // 2. inquiry / customer / consultant
    let inquiry = null;
    if (b.inquiry_id) {
      inquiry = await q.one('select * from inquiries where id = $1 for update', [b.inquiry_id]);
      if (!inquiry) throw new HttpError(404, 'Inquiry not found');
      if (['Booked', 'Delivered', 'Lost'].includes(inquiry.status)) throw new HttpError(400, `Inquiry is already ${inquiry.status}`);
    }
    const branchId = Number(b.branch_id || inquiry?.branch_id || user.branch_id || v.branch_id);
    if (user.branch_id && branchId !== user.branch_id) throw new HttpError(403, 'You can only book for your own branch');
    const customer = inquiry ? await q.one('select * from customers where id = $1', [inquiry.customer_id]) : await upsertCustomer(q, b.customer);
    let consultantId = inquiry?.consultant_id || b.consultant_id || user.consultant_id || null;
    if (user.role_code === 'sales' && consultantId !== user.consultant_id) throw new HttpError(403, 'You can only book your own leads');
    const consultant = consultantId ? await q.one('select * from consultants where id = $1', [consultantId]) : null;

    // 3. discount (maker-checker above consultant limit)
    const price = v.list_price;
    const reqDisc = Math.max(0, Number(b.discount) || 0);
    const limit = ['admin', 'finance'].includes(user.role_code) ? Infinity : (consultant?.discount_limit ?? 0);
    const needsApproval = reqDisc > limit;
    const discount = needsApproval ? 0 : reqDisc;

    // 4. trade-in credit
    let tradeCredit = 0, tradeId = null;
    if (b.trade_in_id) {
      const ti = await q.one('select * from trade_ins where id = $1 for update', [b.trade_in_id]);
      if (!ti || ti.customer_id !== customer.id) throw new HttpError(400, 'Trade-in does not belong to this customer');
      if (ti.status !== 'Approved') throw new HttpError(400, `Trade-in valuation is ${ti.status} — it must be approved first`);
      tradeCredit = Number(ti.approved_value); tradeId = ti.id;
      await q(`update trade_ins set status = 'Applied' where id = $1`, [ti.id]);
    }
    const net = price - discount - tradeCredit;
    if (advance > net) throw new HttpError(400, `Advance (PKR ${pkr(advance)}) exceeds the net price (PKR ${pkr(net)})`);

    // 5. booking row (trigger trg_booking_validate re-locks & re-checks the VIN)
    const bk = await q.one(`insert into bookings(booking_no, inquiry_id, customer_id, vehicle_id, branch_id, consultant_id, price, discount, requested_discount,
                               discount_status, trade_in_id, trade_in_credit, payment_mode, financier, promised_delivery, created_by)
                            values (fn_doc_no('BK'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning *`,
      [inquiry?.id || null, customer.id, v.id, branchId, consultantId, price, discount, reqDisc,
       reqDisc === 0 ? 'None' : needsApproval ? 'Pending' : 'Approved', tradeId, tradeCredit,
       b.payment_mode || 'Full Cash', b.financier || null, b.promised_delivery || new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10), user.id]);

    // 6. verified advance payment + digital receipt (trigger posts to ledger & updates amount_paid)
    const pay = await q.one(`insert into payments(receipt_no, booking_id, customer_id, branch_id, amount, method, purpose, reference_no, received_by)
                             values (fn_doc_no('RCP'), $1,$2,$3,$4,$5,'Booking Advance',$6,$7) returning *`,
      [bk.id, customer.id, branchId, advance, b.method || 'Bank Transfer', b.reference_no || null, user.id]);

    if (needsApproval) {
      await createApproval(q, { type: 'Discount', refType: 'booking', refId: bk.id, branchId, amount: reqDisc, userId: user.id,
        details: { booking_no: bk.booking_no, limit: consultant?.discount_limit, price, vehicle: `${v.make} ${v.model} ${v.variant}` },
        reason: b.discount_reason || `Discount of PKR ${pkr(reqDisc)} requested (limit PKR ${pkr(consultant?.discount_limit)})` });
    }
    const branch = await q.one('select name from branches where id = $1', [branchId]);
    await sendMessage(q, { template: 'BOOKING_CONFIRM', customerId: customer.id, refType: 'booking', refId: bk.id, userId: user.id,
      vars: { name: customer.full_name, booking_no: bk.booking_no, vehicle: `${v.make} ${v.model} ${v.variant}`, vin: v.vin, amount: pkr(advance), receipt_no: pay.receipt_no, branch: branch.name } });
    return { booking: bk, payment: pay, discountPending: needsApproval };
  }, user.id);
}

r.post('/bookings', requirePerm('crm', 'create'), h(async (req, res) => {
  if (!canF(req.user, req.body?.inquiry_id ? 'crm.inquiries.book' : 'crm.bookings.walkin')) throw new HttpError(403, 'Booking is switched off for your account');
  if (Number(req.body?.discount) > 0 && !canF(req.user, 'crm.bookings.discount')) throw new HttpError(403, 'Discounts are switched off for your account');
  const out = await createBooking(req.user, req.body || {});
  emit('crm', 'stock', 'dashboard', 'accounts', 'approvals', 'team');
  res.status(201).json(out);
}));

// Concurrency demonstration: two customers try to book the same chassis at the same moment
r.post('/bookings/race-test', requireFeature('crm.bookings.race_test'), h(async (req, res) => {
  required(req.body, ['vehicle_id']);
  const v = await one('select id, vin, status, branch_id from vehicles where id = $1', [req.body.vehicle_id]);
  if (!v) throw new HttpError(404, 'Vehicle not found');
  if (v.status !== 'Available') throw new HttpError(400, `Pick an Available vehicle (this one is ${v.status})`);
  const stamp = Date.now().toString().slice(-6);
  const stamp7 = Date.now().toString().slice(-7);
  const mk = (tag, digit) => ({
    vehicle_id: v.id, branch_id: v.branch_id, advance_amount: 100000, method: 'POS', reference_no: `RACE-${tag}`,
    customer: { full_name: `Race Test Customer ${tag}`, phone: `0300${stamp}${digit}`, cnic: `99999${stamp7}${digit}` },
  });
  const user = { ...req.user, branch_id: null, role_code: req.user.role_code === 'sales' ? 'admin' : req.user.role_code };
  const t0 = performance.now();
  const attempt = (tag, digit, hold) => createBooking(user, mk(tag, digit), { holdMs: hold })
    .then((r) => ({ tag, ok: true, booking_no: r.booking.booking_no, ms: +(performance.now() - t0).toFixed(1) }))
    .catch((e) => ({ tag, ok: false, error: e.message, ms: +(performance.now() - t0).toFixed(1) }));
  const results = await Promise.all([attempt('A', 1, 800), attempt('B', 2, 0)]);
  emit('crm', 'stock', 'dashboard');
  res.json({ vin: v.vin, results });
}));

// Additional payment (part / full / lease disbursement)
r.post('/bookings/:id/payments', requireFeature('crm.bookings.payment'), h(async (req, res) => {
  required(req.body, ['amount', 'method']);
  const amount = num(req.body.amount, 'amount');
  if (amount <= 0) throw new HttpError(400, 'Amount must be positive');
  const out = await tx(async (q) => {
    const bk = await loadBooking(q, req.params.id, req.user, true);
    if (!['Booked', 'Sold'].includes(bk.status)) throw new HttpError(400, `Booking is ${bk.status}`);
    const balance = Number(bk.net_price) - Number(bk.amount_paid);
    if (amount > balance + 0.01) throw new HttpError(400, `Payment exceeds the outstanding balance of PKR ${pkr(balance)}`);
    const purpose = req.body.purpose || (req.body.method === 'Bank Lease' ? 'Lease Disbursement' : amount >= balance ? 'Full Payment' : 'Part Payment');
    const pay = await q.one(`insert into payments(receipt_no, booking_id, customer_id, branch_id, amount, method, purpose, reference_no, received_by)
                             values (fn_doc_no('RCP'), $1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [bk.id, bk.customer_id, bk.branch_id, amount, req.body.method, purpose, req.body.reference_no || null, req.user.id]);
    await sendMessage(q, { template: 'PAYMENT_RECEIPT', customerId: bk.customer_id, refType: 'booking', refId: bk.id, userId: req.user.id,
      vars: { amount: pkr(amount), booking_no: bk.booking_no, receipt_no: pay.receipt_no, balance: pkr(balance - amount) } });
    return pay;
  }, req.user.id);
  emit('crm', 'accounts', 'dashboard');
  res.status(201).json(out);
}));

/**
 * Complete sale: [optional final payment] + status Sold + FBR invoice, as ONE transaction.
 * The booking trigger refuses if any balance / discount approval is outstanding.
 */
r.post('/bookings/:id/complete-sale', requireFeature('crm.bookings.complete_sale'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const bk = await loadBooking(q, req.params.id, req.user, true);
    if (bk.status !== 'Booked') throw new HttpError(400, `Booking is already ${bk.status}`);
    const v = await q.one('select * from vehicles where id = $1 for update', [bk.vehicle_id]);
    if (v.status === 'In Transit') throw new HttpError(400, 'Vehicle is still in transit — receive it first');
    let pay = null;
    const fp = req.body?.final_payment;
    if (fp && Number(fp.amount) > 0) {
      pay = await q.one(`insert into payments(receipt_no, booking_id, customer_id, branch_id, amount, method, purpose, reference_no, received_by)
                         values (fn_doc_no('RCP'), $1,$2,$3,$4,$5,$6,$7,$8) returning *`,
        [bk.id, bk.customer_id, bk.branch_id, num(fp.amount), fp.method || 'Bank Transfer', fp.method === 'Bank Lease' ? 'Lease Disbursement' : 'Full Payment', fp.reference_no || null, req.user.id]);
    }
    const sold = await q.one(`update bookings set status = 'Sold' where id = $1 returning *`, [bk.id]); // trigger validates balance
    await ensureRegistration(q, bk.id);
    const net = Number(sold.net_price);
    const sub = Math.round((net / 1.18) * 100) / 100;
    const inv = await q.one(`insert into invoices(invoice_no, invoice_type, booking_id, customer_id, branch_id, subtotal, tax_rate, tax_amount, total, status, issued_by)
                             values (fn_doc_no('INV'), 'Vehicle Sale', $1,$2,$3,$4,18,$5,$6,$7,$8) returning *`,
      [bk.id, bk.customer_id, bk.branch_id, sub, +(net - sub).toFixed(2), net, Number(sold.amount_paid) >= net ? 'Paid' : 'Issued', req.user.id]);
    const info = await q.one(`select c.full_name, b.name as branch, b.phone, m.make || ' ' || m.model || ' ' || m.variant as vehicle from customers c, branches b, vehicles v join car_models m on m.id = v.model_id
                              where c.id = $1 and b.id = $2 and v.id = $3`, [bk.customer_id, bk.branch_id, bk.vehicle_id]);
    if (v.branch_id === bk.branch_id) await sendMessage(q, { template: 'CAR_READY', customerId: bk.customer_id, refType: 'booking', refId: bk.id, userId: req.user.id,
      vars: { name: info.full_name, vehicle: info.vehicle, branch: info.branch, phone: info.phone } });
    return { booking: sold, invoice: inv, payment: pay };
  }, req.user.id);
  emit('crm', 'stock', 'accounts', 'dashboard');
  res.json(out);
}));

r.post('/bookings/:id/deliver', requireFeature('crm.bookings.deliver'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const bk = await loadBooking(q, req.params.id, req.user, true);
    if (bk.status !== 'Sold') throw new HttpError(400, 'Only sold (invoiced) bookings can be delivered');
    const v = await q.one('select * from vehicles where id = $1', [bk.vehicle_id]);
    if (v.branch_id !== bk.branch_id) throw new HttpError(400, 'Vehicle is at another branch — complete the inter-branch transfer before delivery');
    return q.one(`update bookings set status = 'Delivered' where id = $1 returning *`, [bk.id]); // trigger: vehicle Delivered, inquiry Delivered, commission
  }, req.user.id);
  emit('crm', 'stock', 'dashboard', 'team', 'accounts');
  res.json(out);
}));

// Cancellation → Booking Refund approval (money leaves only after Finance approves)
r.post('/bookings/:id/cancel', requireFeature('crm.bookings.cancel'), h(async (req, res) => {
  required(req.body, ['reason']);
  const out = await tx(async (q) => {
    const bk = await loadBooking(q, req.params.id, req.user, true);
    if (bk.status !== 'Booked') throw new HttpError(400, 'Only bookings that are not yet sold can be cancelled');
    const pending = await q.one(`select 1 from approvals where ref_type = 'booking' and ref_id = $1 and request_type = 'Booking Refund' and status = 'Pending'`, [bk.id]);
    if (pending) throw new HttpError(400, 'A refund request is already pending for this booking');
    return createApproval(q, { type: 'Booking Refund', refType: 'booking', refId: bk.id, branchId: bk.branch_id, amount: bk.amount_paid, userId: req.user.id,
      details: { booking_no: bk.booking_no, refund_amount: bk.amount_paid }, reason: req.body.reason });
  }, req.user.id);
  emit('approvals', 'crm');
  res.status(201).json(out);
}));

// Installment plan (in-house) or bank lease plan
r.post('/bookings/:id/installment-plan', requireFeature('crm.bookings.installment_plan'), h(async (req, res) => {
  required(req.body, ['tenure_months']);
  const out = await tx(async (q) => {
    const bk = await loadBooking(q, req.params.id, req.user, true);
    if (bk.payment_mode !== 'Installments') throw new HttpError(400, 'Booking payment mode is not Installments');
    if (await q.one('select 1 from installment_plans where booking_id = $1', [bk.id])) throw new HttpError(400, 'Plan already exists');
    const tenure = parseInt(req.body.tenure_months);
    const markup = Number(req.body.markup_rate ?? 14);
    const down = Number(req.body.down_payment ?? bk.amount_paid);
    const financed = Number(bk.net_price) - down;
    if (financed <= 0) throw new HttpError(400, 'Nothing left to finance');
    const monthly = Math.round((financed * (1 + markup / 100)) / tenure);
    const start = req.body.start_date || new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    return q.one(`insert into installment_plans(booking_id, financier, total_amount, down_payment, financed_amount, markup_rate, tenure_months, monthly_amount, start_date)
                  values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [bk.id, req.body.financier || 'In-house Installments', bk.net_price, down, financed, markup, tenure, monthly, start]);
  }, req.user.id);
  emit('installments', 'crm');
  res.status(201).json(out);
}));

export default r;
