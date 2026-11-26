import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope, can } from '../security.js';
import { h, HttpError, where, paginate, emit, sendMessage, pkr } from '../lib.js';

const r = Router();

// who may decide which request type (on top of approvals.approve permission)
const DECIDERS = {
  Discount: ['admin', 'finance'],
  'Vehicle Transfer': ['admin'],
  'Booking Refund': ['admin', 'finance'],
  Procurement: ['admin', 'finance'],
  'Trade-In Valuation': ['admin', 'finance'],
  Expense: ['admin', 'finance'],
};

r.get('/approvals', requirePerm('approvals'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 30);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'branch_id = ?', b);
  w.when(req.query.status, 'status = ?', req.query.status);
  w.when(req.query.type, 'request_type = ?', req.query.type);
  if (req.query.mine === '1') w.add('requested_by = ?', req.user.id);
  if (!can(req.user, 'approvals', 'approve') && req.query.mine !== '0') w.add('requested_by = ?', req.user.id);
  if (req.query.q) w.add('(request_no ilike ? or reason ilike ? or requested_by_name ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const [rows, cnt, counts] = await Promise.all([
    many(`select * from vw_approval_report ${w.sql} order by (status = 'Pending') desc, requested_at desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total from vw_approval_report ${w.sql}`, w.params),
    many(`select request_type, status, count(*) from approvals ${b ? 'where branch_id = $1' : ''} group by 1,2`, b ? [b] : []),
  ]);
  res.json({ rows: rows.map((x) => ({ ...x, canDecide: x.status === 'Pending' && x.requested_by !== req.user.id && canF(req.user, 'approvals.decide') && (DECIDERS[x.request_type] || []).includes(req.user.role_code) })),
    total: cnt.total, page, pageSize, counts });
}));

/**
 * Decide a request. The decision and its business effect run in ONE transaction:
 * if executing the effect fails (e.g. vehicle no longer available) the decision rolls back too.
 */
r.post('/approvals/:id/decide', requireFeature('approvals.decide'), h(async (req, res) => {
  const { decision, note } = req.body || {};
  if (!['Approved', 'Rejected'].includes(decision)) throw new HttpError(400, 'Decision must be Approved or Rejected');
  if (decision === 'Rejected' && !note) throw new HttpError(400, 'Please give a reason for rejection');
  const out = await tx(async (q) => {
    const a = await q.one('select * from approvals where id = $1 for update', [req.params.id]);
    if (!a) throw new HttpError(404, 'Request not found');
    if (!(DECIDERS[a.request_type] || []).includes(req.user.role_code)) throw new HttpError(403, `${req.user.role_name} cannot decide ${a.request_type} requests`);
    if (req.user.branch_id && a.branch_id && a.branch_id !== req.user.branch_id) throw new HttpError(403, 'Request belongs to another branch');
    // trigger trg_approval_guard enforces Pending-only and maker ≠ checker
    const row = await q.one(`update approvals set status = $2, decided_by = $3, decision_note = $4 where id = $1 returning *`, [a.id, decision, req.user.id, note || null]);
    const ok = decision === 'Approved';

    switch (a.request_type) {
      case 'Discount': {
        if (ok) await q(`update bookings set discount = requested_discount, discount_status = 'Approved' where id = $1`, [a.ref_id]);
        else await q(`update bookings set discount_status = 'Rejected' where id = $1`, [a.ref_id]);
        break;
      }
      case 'Vehicle Transfer': {
        await q(`update vehicle_transfers set status = $2 where id = $1`, [a.ref_id, ok ? 'In Transit' : 'Rejected']); // trigger marks vehicle In Transit
        break;
      }
      case 'Booking Refund': {
        if (ok) {
          const bk = await q.one('select * from bookings where id = $1 for update', [a.ref_id]);
          if (bk.status !== 'Booked') throw new HttpError(400, `Booking is ${bk.status} — refund no longer applicable`);
          await q(`update bookings set status = 'Cancelled', cancel_reason = $2 where id = $1`, [bk.id, a.reason]); // trigger frees vehicle, marks lead Lost
          if (Number(bk.amount_paid) > 0) {
            await q(`insert into ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by)
                     values (fn_doc_no('TXN'), $1, 'Refund', 'Out', $2, 'booking', $3, $4, $5)`, [bk.branch_id, bk.amount_paid, bk.id, `Booking refund · ${bk.booking_no} · ${a.request_no}`, req.user.id]);
          }
          if (bk.trade_in_id) await q(`update trade_ins set status = 'Approved' where id = $1 and status = 'Applied'`, [bk.trade_in_id]);
          await sendMessage(q, { customerId: bk.customer_id, refType: 'booking', refId: bk.id, userId: req.user.id, channel: 'SMS',
            body: `Smart Car: your booking ${bk.booking_no} has been cancelled. Refund of PKR ${pkr(bk.amount_paid)} will be credited within 5 working days.` });
        }
        break;
      }
      case 'Procurement': {
        await q(`update purchase_orders set status = $2 where id = $1`, [a.ref_id, ok ? 'Approved' : 'Rejected']);
        break;
      }
      case 'Trade-In Valuation': {
        const v = req.body.approved_value ? Number(req.body.approved_value) : a.amount;
        await q(`update trade_ins set status = $2, approved_value = $3 where id = $1`, [a.ref_id, ok ? 'Approved' : 'Rejected', ok ? v : null]);
        break;
      }
      case 'Expense': {
        await q(`update expenses set status = $2, approved_by = $3 where id = $1`, [a.ref_id, ok ? 'Approved' : 'Rejected', req.user.id]); // trigger posts ledger
        break;
      }
    }
    await q(`update alerts set is_read = true where ref_type = 'approval' and ref_id = $1`, [a.id]);
    return row;
  }, req.user.id);
  emit('approvals', 'crm', 'stock', 'accounts', 'expenses', 'dashboard', 'alerts');
  res.json(out);
}));

export default r;
