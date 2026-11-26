// Inquiries & Bookings → Payments & Invoices
// Every payment received and invoice issued, scoped like the CRM:
//  - sales consultants see only their own bookings
//  - branch users see their branch; HQ users see all (or filter by branch)
import { Router } from 'express';
import { one, many } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope } from '../security.js';
import { h, HttpError, where, paginate } from '../lib.js';

const r = Router();

function scope(req, w, alias) {
  const b = branchScope(req.user, req.query.branch_id);
  w.when(b, `${alias}.branch_id = ?`, b);
  if (req.user.role_code === 'sales') w.add('k.consultant_id = ?', req.user.consultant_id || 0);
}

// ---------- payments ----------
r.get('/crm/payments', requirePerm('crm'), requireFeature('crm.payments.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const w = where();
  scope(req, w, 'p');
  if (req.user.role_code === 'sales' || req.query.kind === 'vehicle') w.add('p.booking_id is not null');
  if (req.query.kind === 'service') w.add('p.job_card_id is not null and p.booking_id is null');
  w.when(req.query.method, 'p.method = ?', req.query.method);
  w.when(req.query.purpose, 'p.purpose = ?', req.query.purpose);
  w.when(req.query.from, 'p.received_at >= ?', req.query.from);
  w.when(req.query.to, 'p.received_at < (?::date + 1)', req.query.to);
  if (req.query.q) w.add('(p.receipt_no ilike ? or c.full_name ilike ? or c.phone ilike ? or k.booking_no ilike ? or j.job_no ilike ? or p.reference_no ilike ?)', ...Array(6).fill(`%${req.query.q}%`));
  const base = `from payments p join customers c on c.id = p.customer_id join branches b on b.id = p.branch_id
                left join bookings k on k.id = p.booking_id left join job_cards j on j.id = p.job_card_id
                left join vehicles v on v.id = k.vehicle_id left join car_models m on m.id = v.model_id
                left join users u on u.id = p.received_by ${w.sql}`;
  const order = req.query.order === 'asc' ? 'p.received_at asc' : req.query.order === 'amount' ? 'p.amount desc' : 'p.received_at desc';
  const [rows, cnt, byPurpose] = await Promise.all([
    many(`select p.*, c.full_name as customer_name, c.phone, b.name as branch_name, k.booking_no, k.status as booking_status, j.job_no,
            m.make, m.model, u.full_name as received_by_name ${base} order by ${order} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total, coalesce(sum(p.amount),0) as amount,
            coalesce(sum(p.amount) filter (where p.received_at >= current_date),0) as today,
            coalesce(sum(p.amount) filter (where p.received_at >= date_trunc('month', now())),0) as month ${base}`, w.params),
    many(`select p.purpose, count(*) as count, sum(p.amount) as amount ${base} group by 1 order by 3 desc`, w.params),
  ]);
  res.json({ rows, total: cnt.total, amount: cnt.amount, today: cnt.today, month: cnt.month, byPurpose, page, pageSize });
}));

// ---------- invoices ----------
r.get('/crm/invoices', requirePerm('crm'), requireFeature('crm.invoices.view'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const w = where();
  scope(req, w, 'i');
  if (req.user.role_code === 'sales') w.add(`i.invoice_type = 'Vehicle Sale'`);
  else w.when(req.query.type, 'i.invoice_type = ?', req.query.type);
  w.when(req.query.status, 'i.status = ?', req.query.status);
  w.when(req.query.from, 'i.issued_at >= ?', req.query.from);
  w.when(req.query.to, 'i.issued_at < (?::date + 1)', req.query.to);
  if (req.query.q) w.add('(i.invoice_no ilike ? or c.full_name ilike ? or k.booking_no ilike ? or j.job_no ilike ?)', ...Array(4).fill(`%${req.query.q}%`));
  const base = `from invoices i join customers c on c.id = i.customer_id join branches b on b.id = i.branch_id
                left join bookings k on k.id = i.booking_id left join job_cards j on j.id = i.job_card_id
                left join vehicles v on v.id = k.vehicle_id left join car_models m on m.id = v.model_id ${w.sql}`;
  const order = req.query.order === 'asc' ? 'i.issued_at asc' : req.query.order === 'amount' ? 'i.total desc' : 'i.issued_at desc';
  const [rows, cnt] = await Promise.all([
    many(`select i.*, c.full_name as customer_name, c.phone, b.name as branch_name, k.booking_no, j.job_no, m.make, m.model, v.vin,
            (select coalesce(sum(p.amount),0) from payments p where (i.booking_id is not null and p.booking_id = i.booking_id) or (i.job_card_id is not null and p.job_card_id = i.job_card_id)) as paid
          ${base} order by ${order} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total, coalesce(sum(i.total),0) as amount, coalesce(sum(i.tax_amount),0) as tax,
            count(*) filter (where i.status = 'Paid') as paid_count, count(*) filter (where i.status = 'Issued') as unpaid_count ${base}`, w.params),
  ]);
  res.json({ rows, ...cnt, page, pageSize });
}));

// ---------- outstanding balances (money still to collect on bookings) ----------
r.get('/crm/outstanding', requirePerm('crm'), requireFeature('crm.payments.outstanding'), h(async (req, res) => {
  const w = where([`k.status in ('Booked','Sold')`, 'k.net_price > k.amount_paid']);
  scope(req, w, 'k');
  if (req.query.q) w.add('(k.booking_no ilike ? or c.full_name ilike ? or c.phone ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const rows = await many(`select k.id, k.booking_no, k.status, k.payment_mode, k.financier, k.net_price, k.amount_paid, (k.net_price - k.amount_paid) as balance,
        k.booked_at, k.promised_delivery, c.full_name as customer_name, c.phone, b.name as branch_name, m.make, m.model, m.variant, s.full_name as consultant_name,
        (select max(received_at) from payments p where p.booking_id = k.id) as last_payment_at,
        exists (select 1 from installment_plans ip where ip.booking_id = k.id) as has_plan
      from bookings k join customers c on c.id = k.customer_id join branches b on b.id = k.branch_id join vehicles v on v.id = k.vehicle_id
      join car_models m on m.id = v.model_id left join consultants s on s.id = k.consultant_id ${w.sql}
      order by ${req.query.order === 'asc' ? 'k.booked_at asc' : req.query.order === 'amount' ? 'balance desc' : 'k.booked_at desc'} limit 500`, w.params);
  res.json({ rows, total: rows.length, amount: rows.reduce((s, x) => s + Number(x.balance), 0) });
}));

// ---------- printable payment receipt ----------
r.get('/payments/:id/receipt', h(async (req, res) => {
  if (!canF(req.user, 'crm.payments.receipt') && !canF(req.user, 'accounts.payments')) throw new HttpError(403, 'Receipt printing is switched off for your account');
  const p = await one(`select p.*, c.full_name as customer_name, c.phone, c.cnic_masked, b.name as branch_name, b.address as branch_address, b.phone as branch_phone,
        k.booking_no, k.net_price, k.consultant_id, j.job_no, j.reg_no, m.make, m.model, m.variant, v.vin, u.full_name as received_by_name, i.seq_no as installment_no,
        (select coalesce(sum(x.amount),0) from payments x where x.booking_id = p.booking_id and x.received_at <= p.received_at) as paid_to_date
      from payments p join customers c on c.id = p.customer_id join branches b on b.id = p.branch_id
      left join bookings k on k.id = p.booking_id left join job_cards j on j.id = p.job_card_id left join vehicles v on v.id = k.vehicle_id
      left join car_models m on m.id = v.model_id left join users u on u.id = p.received_by left join installments i on i.id = p.installment_id
     where p.id = $1`, [req.params.id]);
  if (!p) throw new HttpError(404, 'Receipt not found');
  if (req.user.branch_id && p.branch_id !== req.user.branch_id) throw new HttpError(403, 'Receipt belongs to another branch');
  if (req.user.role_code === 'sales' && p.consultant_id !== req.user.consultant_id) throw new HttpError(403, 'This receipt belongs to another consultant');
  res.json(p);
}));

export default r;
