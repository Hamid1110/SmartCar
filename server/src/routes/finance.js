import { Router } from 'express';
import { one, many, tx } from '../db.js';
import { requirePerm, requireFeature, canF, branchScope, can } from '../security.js';
import { h, HttpError, where, paginate, required, num, emit, sendMessage, createApproval, pkr } from '../lib.js';

const r = Router();
const EXPENSE_APPROVAL_LIMIT = 300000;

// ======================== INSTALLMENTS & RECOVERY ========================
r.get('/installments/plans', requirePerm('installments'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'k.branch_id = ?', b);
  w.when(req.query.status, 'p.status = ?', req.query.status);
  if (req.query.q) w.add('(k.booking_no ilike ? or c.full_name ilike ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  if (req.query.overdue === '1') w.add(`exists (select 1 from installments i where i.plan_id = p.id and i.status <> 'Paid' and i.due_date < current_date)`);
  const base = `from installment_plans p join bookings k on k.id = p.booking_id join customers c on c.id = k.customer_id join branches b on b.id = k.branch_id ${w.sql}`;
  const [rows, cnt] = await Promise.all([
    many(`select p.*, k.booking_no, k.branch_id, b.name as branch_name, c.full_name as customer_name, c.phone,
            (select coalesce(sum(paid_amount),0) from installments i where i.plan_id = p.id) as collected,
            (select coalesce(sum(amount - paid_amount),0) from installments i where i.plan_id = p.id) as outstanding,
            (select coalesce(sum(amount - paid_amount),0) from installments i where i.plan_id = p.id and i.status <> 'Paid' and i.due_date < current_date) as overdue_amount,
            (select count(*) from installments i where i.plan_id = p.id and i.status = 'Paid') as paid_count,
            (select min(due_date) from installments i where i.plan_id = p.id and i.status <> 'Paid') as next_due
          ${base} order by overdue_amount desc, p.id desc limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total ${base}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize });
}));

r.get('/installments/plans/:id', requirePerm('installments'), h(async (req, res) => {
  const p = await one(`select p.*, k.booking_no, k.net_price, c.full_name as customer_name, c.phone, b.name as branch_name, m.make, m.model, m.variant
                         from installment_plans p join bookings k on k.id = p.booking_id join customers c on c.id = k.customer_id join branches b on b.id = k.branch_id
                         join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id where p.id = $1`, [req.params.id]);
  if (!p) throw new HttpError(404, 'Plan not found');
  p.schedule = await many(`select i.*, (current_date - i.due_date) as days_overdue from installments i where plan_id = $1 order by seq_no`, [p.id]);
  res.json(p);
}));

r.get('/installments/aging', requirePerm('installments'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const w = where(); w.when(b, 'branch_id = ?', b);
  const buckets = await many(`select bucket, count(*) as count, sum(balance) as amount from vw_installment_aging ${w.sql} group by bucket`, w.params);
  const lw = where(); lw.when(b, 'branch_id = ?', b);
  if (req.query.bucket) lw.add('bucket = ?', req.query.bucket); else lw.add(`bucket <> 'Upcoming'`);
  const rows = await many(`select * from vw_installment_aging ${lw.sql} order by due_date limit 300`, lw.params);
  res.json({ buckets, rows });
}));

r.post('/installments/:id/pay', requireFeature('recovery.collect'), h(async (req, res) => {
  required(req.body, ['amount', 'method']);
  const amt = num(req.body.amount);
  const out = await tx(async (q) => {
    const i = await q.one(`select i.*, p.booking_id, k.customer_id, k.branch_id, k.booking_no from installments i join installment_plans p on p.id = i.plan_id
                           join bookings k on k.id = p.booking_id where i.id = $1 for update of i`, [req.params.id]);
    if (!i) throw new HttpError(404, 'Installment not found');
    if (i.status === 'Paid') throw new HttpError(400, 'Installment already paid');
    const bal = Number(i.amount) - Number(i.paid_amount);
    if (amt <= 0 || amt > bal + 0.01) throw new HttpError(400, `Amount must be between 1 and ${pkr(bal)}`);
    const pay = await q.one(`insert into payments(receipt_no, booking_id, installment_id, customer_id, branch_id, amount, method, purpose, reference_no, received_by)
                             values (fn_doc_no('RCP'), $1,$2,$3,$4,$5,$6,'Installment',$7,$8) returning *`,
      [i.booking_id, i.id, i.customer_id, i.branch_id, amt, req.body.method, req.body.reference_no || null, req.user.id]);
    await sendMessage(q, { template: 'PAYMENT_RECEIPT', customerId: i.customer_id, refType: 'installment', refId: i.id, userId: req.user.id,
      vars: { amount: pkr(amt), booking_no: i.booking_no, receipt_no: pay.receipt_no, balance: pkr(bal - amt) } });
    return pay;
  }, req.user.id);
  emit('installments', 'accounts', 'dashboard');
  res.status(201).json(out);
}));

// Automated reminders: due within 3 days + overdue → WhatsApp / SMS
r.post('/installments/reminders', requireFeature('recovery.reminders'), h(async (req, res) => {
  const out = await tx(async (q) => {
    const due = await q.many(`select a.*, c.full_name from vw_installment_aging a join customers c on c.id = a.customer_id
                               where a.bucket in ('Due in 3 days','Due Today','1-30 Days','31-60 Days','60+ Days')
                                 and not exists (select 1 from installments i where i.id = a.id and i.reminder_sent_at > now() - interval '3 days')`);
    let sent = 0;
    for (const d of due) {
      const overdue = d.days_overdue > 0;
      await sendMessage(q, { template: overdue ? 'OVERDUE_NOTICE' : 'INSTALLMENT_REMINDER', customerId: d.customer_id, refType: 'installment', refId: d.id, userId: req.user.id,
        vars: { name: d.full_name, seq: d.seq_no, amount: pkr(d.balance), booking_no: d.booking_no, date: new Date(d.due_date).toLocaleDateString('en-PK'), days: d.days_overdue } });
      await q('update installments set reminder_sent_at = now() where id = $1', [d.id]);
      sent++;
    }
    return { sent };
  }, req.user.id);
  emit('tools', 'installments');
  res.json(out);
}));

// ======================== EXPENSES & BUDGETS =============================
r.get('/expenses', requirePerm('expenses'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'e.branch_id = ?', b);
  w.when(req.query.category, 'e.category = ?', req.query.category);
  w.when(req.query.status, 'e.status = ?', req.query.status);
  w.when(req.query.from, 'e.expense_date >= ?', req.query.from);
  w.when(req.query.to, 'e.expense_date <= ?', req.query.to);
  if (req.query.q) w.add('(e.expense_no ilike ? or e.vendor ilike ? or e.description ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const base = `from expenses e join branches b on b.id = e.branch_id left join users u on u.id = e.created_by left join users a on a.id = e.approved_by ${w.sql}`;
  const [rows, cnt] = await Promise.all([
    many(`select e.*, b.name as branch_name, u.full_name as created_by_name, a.full_name as approved_by_name ${base} order by ${req.query.order === 'amount' ? 'e.amount desc' : `e.expense_date ${req.query.order === 'asc' ? 'asc' : 'desc'}, e.id`} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total, coalesce(sum(e.amount) filter (where e.status = 'Approved'),0) as approved_total ${base}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, approvedTotal: cnt.approved_total, page, pageSize, approvalLimit: EXPENSE_APPROVAL_LIMIT });
}));

r.get('/expenses/summary', requirePerm('expenses'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const month = req.query.month || new Date().toISOString().slice(0, 7) + '-01';
  const bf = b ? `and branch_id = ${Number(b)}` : '';
  const [byCategory, trend, budgets] = await Promise.all([
    many(`select category, sum(amount) as total, count(*) from expenses where status = 'Approved' and expense_date >= $1::date and expense_date < $1::date + interval '1 month' ${bf} group by 1 order by 2 desc`, [month]),
    many(`with m as (select generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month')::date as mo)
          select to_char(mo, 'Mon YY') as month,
            (select coalesce(sum(amount),0) from expenses e where e.status='Approved' and e.category <> 'Manufacturer Procurement' and e.expense_date >= mo and e.expense_date < mo + interval '1 month' ${bf}) as operating,
            (select coalesce(sum(amount),0) from expenses e where e.status='Approved' and e.category = 'Manufacturer Procurement' and e.expense_date >= mo and e.expense_date < mo + interval '1 month' ${bf}) as procurement
          from m order by mo`),
    many(`select *, round(spent / nullif(budget,0) * 100, 1) as used_pct from vw_branch_budget_status where month = $1::date ${bf} order by branch_id`, [month]),
  ]);
  res.json({ month, byCategory, trend, budgets });
}));

r.post('/expenses', requireFeature('expenses.create'), h(async (req, res) => {
  const b = req.body || {};
  required(b, ['branch_id', 'category', 'amount']);
  const amount = num(b.amount, 'amount');
  if (amount <= 0) throw new HttpError(400, 'Amount must be positive');
  if (req.user.branch_id && Number(b.branch_id) !== req.user.branch_id) throw new HttpError(403, 'You can only record expenses for your own branch');
  const needs = amount > EXPENSE_APPROVAL_LIMIT;
  const out = await tx(async (q) => {
    const e = await q.one(`insert into expenses(expense_no, branch_id, category, amount, vendor, description, expense_date, receipt_ref, status, created_by, approved_by)
                           values (fn_doc_no('EXP'), $1,$2,$3,$4,$5,coalesce($6::date, current_date),$7,$8,$9,$10) returning *`,
      [b.branch_id, b.category, amount, b.vendor || null, b.description || null, b.expense_date || null, b.receipt_ref || null,
       needs ? 'Pending' : 'Approved', req.user.id, needs ? null : req.user.id]);
    if (needs) await createApproval(q, { type: 'Expense', refType: 'expense', refId: e.id, branchId: e.branch_id, amount, userId: req.user.id,
      details: { expense_no: e.expense_no, category: e.category, vendor: e.vendor }, reason: b.description || `${b.category} above PKR ${pkr(EXPENSE_APPROVAL_LIMIT)}` });
    return e;
  }, req.user.id);
  emit('expenses', 'accounts', 'approvals', 'dashboard', 'alerts');
  res.status(201).json(out);
}));

r.put('/expenses/budgets', requireFeature('expenses.budget_edit'), h(async (req, res) => {
  required(req.body, ['branch_id', 'month', 'amount']);
  const month = String(req.body.month).slice(0, 7) + '-01';
  const row = await tx((q) => q.one(`insert into branch_budgets(branch_id, month, amount) values ($1,$2,$3)
                                     on conflict (branch_id, month) do update set amount = excluded.amount, alerted = false returning *`,
    [req.body.branch_id, month, num(req.body.amount)]), req.user.id);
  emit('expenses');
  res.json(row);
}));

// ======================== ACCOUNTS & LEDGER ==============================
r.get('/ledger', requireFeature('accounts.ledger'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'l.branch_id = ?', b);
  w.when(req.query.category, 'l.category = ?', req.query.category);
  w.when(req.query.direction, 'l.direction = ?', req.query.direction);
  w.when(req.query.from, 'l.created_at >= ?', req.query.from);
  w.when(req.query.to, 'l.created_at < (?::date + 1)', req.query.to);
  if (req.query.q) w.add('(l.txn_no ilike ? or l.description ilike ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  const base = `from ledger_transactions l join branches b on b.id = l.branch_id left join users u on u.id = l.created_by ${w.sql}`;
  const [rows, cnt] = await Promise.all([
    many(`select l.*, b.name as branch_name, u.full_name as user_name ${base} order by l.created_at ${req.query.order === 'asc' ? 'asc' : 'desc'}, l.id ${req.query.order === 'asc' ? 'asc' : 'desc'} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total, coalesce(sum(amount) filter (where direction='In'),0) as total_in, coalesce(sum(amount) filter (where direction='Out'),0) as total_out ${base}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, totalIn: cnt.total_in, totalOut: cnt.total_out, page, pageSize });
}));

r.get('/accounts/summary', requirePerm('accounts'), h(async (req, res) => {
  const b = branchScope(req.user, req.query.branch_id);
  const from = req.query.from || new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
  const to = req.query.to || new Date().toISOString().slice(0, 10);
  const bf = b ? `and branch_id = ${Number(b)}` : '';
  const [byCategory, byBranch, monthly, receivables] = await Promise.all([
    many(`select category, direction, count(*), sum(amount) as total from ledger_transactions where created_at >= $1 and created_at < $2::date + 1 ${bf} group by 1,2 order by 4 desc`, [from, to]),
    many(`select branch_id, branch_name, sum(total) filter (where direction='In') as inflow, sum(total) filter (where direction='Out') as outflow
            from vw_financial_summary where month >= date_trunc('month', $1::date) and month <= $2::date ${bf} group by 1,2 order by 1`, [from, to]),
    many(`select to_char(month, 'Mon YY') as label, month, sum(total) filter (where direction='In') as inflow, sum(total) filter (where direction='Out') as outflow
            from vw_financial_summary where month >= date_trunc('month', $1::date) and month <= $2::date ${bf} group by month order by month`, [from, to]),
    one(`select coalesce(sum(net_price - amount_paid),0) as booking_receivable, count(*) as open_bookings from bookings where status in ('Booked','Sold') and net_price > amount_paid ${bf}`),
  ]);
  res.json({ from, to, byCategory, byBranch, monthly, receivables });
}));

r.get('/payments', requireFeature('accounts.payments'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'p.branch_id = ?', b);
  w.when(req.query.method, 'p.method = ?', req.query.method);
  w.when(req.query.purpose, 'p.purpose = ?', req.query.purpose);
  if (req.query.q) w.add('(p.receipt_no ilike ? or c.full_name ilike ? or k.booking_no ilike ?)', ...Array(3).fill(`%${req.query.q}%`));
  const base = `from payments p join customers c on c.id = p.customer_id join branches b on b.id = p.branch_id left join bookings k on k.id = p.booking_id
                left join job_cards j on j.id = p.job_card_id left join users u on u.id = p.received_by ${w.sql}`;
  const [rows, cnt] = await Promise.all([
    many(`select p.*, c.full_name as customer_name, b.name as branch_name, k.booking_no, j.job_no, u.full_name as received_by_name ${base} order by p.received_at ${req.query.order === 'asc' ? 'asc' : 'desc'} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total, coalesce(sum(p.amount),0) as amount ${base}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, amount: cnt.amount, page, pageSize });
}));

r.get('/invoices', requireFeature('accounts.invoices'), h(async (req, res) => {
  const { pageSize, offset, page } = paginate(req, 50);
  const b = branchScope(req.user, req.query.branch_id);
  const w = where();
  w.when(b, 'i.branch_id = ?', b);
  w.when(req.query.type, 'i.invoice_type = ?', req.query.type);
  if (req.query.q) w.add('(i.invoice_no ilike ? or c.full_name ilike ?)', `%${req.query.q}%`, `%${req.query.q}%`);
  const base = `from invoices i join customers c on c.id = i.customer_id join branches b on b.id = i.branch_id left join bookings k on k.id = i.booking_id left join job_cards j on j.id = i.job_card_id ${w.sql}`;
  const [rows, cnt] = await Promise.all([
    many(`select i.*, c.full_name as customer_name, b.name as branch_name, k.booking_no, j.job_no ${base} order by i.issued_at ${req.query.order === 'asc' ? 'asc' : 'desc'} limit ${pageSize} offset ${offset}`, w.params),
    one(`select count(*) as total ${base}`, w.params),
  ]);
  res.json({ rows, total: cnt.total, page, pageSize });
}));

// Invoice detail (printable). Allowed for accounts readers and CRM users on their own bookings.
r.get('/invoices/:id', h(async (req, res) => {
  if (!can(req.user, 'accounts') && !can(req.user, 'crm') && !can(req.user, 'workshop')) throw new HttpError(403, 'Not allowed');
  const inv = await one(`select i.*, c.full_name as customer_name, c.phone, c.cnic_masked, c.city as customer_city, b.name as branch_name, b.address as branch_address, b.phone as branch_phone,
       k.booking_no, k.price, k.discount, k.trade_in_credit, k.payment_mode, k.financier, v.vin, v.engine_no, v.color, v.model_year,
       coalesce(m.make, jm.make) as make, coalesce(m.model, jm.model) as model, m.variant, j.job_no, j.reg_no, j.service_type, j.labour_charges, j.parts_amount, u.full_name as issued_by_name
     from invoices i join customers c on c.id = i.customer_id join branches b on b.id = i.branch_id
     left join bookings k on k.id = i.booking_id left join vehicles v on v.id = k.vehicle_id left join car_models m on m.id = v.model_id
     left join job_cards j on j.id = i.job_card_id left join car_models jm on jm.id = j.model_id left join users u on u.id = i.issued_by where i.id = $1`, [req.params.id]);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  if (req.user.branch_id && inv.branch_id !== req.user.branch_id) throw new HttpError(403, 'Invoice belongs to another branch');
  inv.lines = inv.job_card_id ? await many(`select p.sku, p.name, jp.quantity, jp.unit_price, jp.status from job_parts jp join parts p on p.id = jp.part_id where job_card_id = $1 and jp.status <> 'Returned'`, [inv.job_card_id]) : [];
  inv.payments = await many(`select receipt_no, amount, method, purpose, received_at from payments where ${inv.booking_id ? 'booking_id' : 'job_card_id'} = $1 order by received_at`, [inv.booking_id || inv.job_card_id]);
  res.json(inv);
}));

export default r;
