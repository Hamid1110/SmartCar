import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Plus, Send, Wallet, Receipt, Printer, Landmark, AlertTriangle, CalendarClock, Lock, PiggyBank, ArrowDownLeft, ArrowUpRight, FileText } from 'lucide-react';
import { api, useApi } from '../lib/api.js';
import { useAuth, useMeta, useBrand } from '../lib/auth.jsx';
import { pkr, num, date, dt, today, daysAgo } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Modal, Drawer, Field, Input, Textarea, KV, Section, Loading, Stat, Note, useAction, cx, Tabs, Progress, Empty, Money, When, Term, SortToggle, ExportButton } from '../components/ui.jsx';
import { Bars, Donut, Lines } from '../components/charts.jsx';
import { useList } from './crm.jsx';

const showrooms = (meta) => meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }));

// ======================== EXPENSES =======================================
export function NewExpenseModal({ open, onClose, onCreated }) {
  const meta = useMeta();
  const { user } = useAuth();
  const [run, busy] = useAction();
  const [f, setF] = useState({});
  useEffect(() => { if (open) setF({ branch_id: user.branch_id || '', category: 'Test-Drive Fuel', expense_date: today() }); }, [open, user.branch_id]);
  return (
    <Modal open={open} onClose={onClose} title="Add expense (kharcha)" subtitle="Expenses above PKR 300,000 go to Finance for approval; approved expenses post to the ledger automatically"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/expenses', { method: 'POST', body: f }), (e) => `${e.expense_no} · ${e.status}`).then((r) => { if (r) { onCreated?.(r); onClose(); } })}>Save expense</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Branch" required><Select value={f.branch_id || ''} disabled={!!user.branch_id} onChange={(e) => setF({ ...f, branch_id: e.target.value })} placeholder="Select" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} /></Field>
        <Field label="Category" required><Select value={f.category || ''} onChange={(e) => setF({ ...f, category: e.target.value })} options={meta.enums.expenseCategories || []} /></Field>
        <Field label="Amount (PKR)" required><Input type="number" value={f.amount || ''} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Date"><Input type="date" value={f.expense_date || ''} onChange={(e) => setF({ ...f, expense_date: e.target.value })} /></Field>
        <Field label="Vendor / paid to"><Input value={f.vendor || ''} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></Field>
        <Field label="Receipt / bill no."><Input value={f.receipt_ref || ''} onChange={(e) => setF({ ...f, receipt_ref: e.target.value })} /></Field>
        <Field label="Description" className="col-span-2"><Textarea value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function Expenses() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [f, set] = useList();
  const [add, setAdd] = useState(false);
  const [bud, setBud] = useState(null);
  const [run, busy] = useAction();
  const { data, loading, reload } = useApi('/expenses', f, { topics: ['expenses'] });
  const { data: sum, reload: reloadSum } = useApi('/expenses/summary', { branch_id: f.branch_id }, { topics: ['expenses'] });
  return (
    <div>
      <PageHeader title="Showroom Expenses" subtitle="Kharcha, transport and procurement against monthly branch budgets — 85% guardrail alert by trigger"
        actions={<Button perm="expenses.create" variant="primary" icon={Plus} onClick={() => setAdd(true)}>Add expense</Button>} />
      {sum && can('expenses.summary') && (
        <div className="grid xl:grid-cols-3 gap-4 mb-5">
          <Card title="Budget utilisation · this month" subtitle="Operating spend (excl. manufacturer procurement)" className="xl:col-span-1">
            <div className="space-y-3">
              {sum.budgets.map((b) => (
                <div key={b.id}>
                  <div className="flex justify-between text-[12.5px]"><span className="font-semibold text-slate-700">{b.branch_name}</span>
                    <span className={cx('font-bold', b.used_pct >= 100 ? 'text-rose-600' : b.used_pct >= 85 ? 'text-amber-600' : 'text-slate-700')}>{b.used_pct}%</span></div>
                  <Progress className="mt-1" value={b.used_pct} tone={b.used_pct >= 100 ? 'rose' : b.used_pct >= 85 ? 'amber' : 'green'} />
                  <div className="flex justify-between text-[11px] text-slate-400 mt-0.5"><span>{pkr(b.spent, { compact: true })} of {pkr(b.budget, { compact: true })}</span>
                    {can('expenses.budget_edit') && <button className="text-brand-600 font-semibold" onClick={() => setBud({ branch_id: b.branch_id, month: sum.month, amount: b.budget })}>Edit budget</button>}</div>
                </div>
              ))}
            </div>
          </Card>
          <Card title="By category · this month"><Donut data={sum.byCategory.map((c) => ({ ...c, total: Number(c.total) }))} nameKey="category" valueKey="total" isMoney height={200} /></Card>
          <Card title="12-month trend"><Bars data={sum.trend} x="month" isMoney stacked height={230} series={[{ key: 'operating', label: 'Operating', color: '#f59e0b' }, { key: 'procurement', label: 'Procurement', color: '#2563eb' }]} /></Card>
        </div>
      )}
      <Card pad={false}>
        <Toolbar>
          <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Expense no, vendor, description" />
          <Select className="w-52" value={f.category || ''} onChange={(e) => set('category', e.target.value)} placeholder="All categories" options={meta.enums.expenseCategories || []} />
          <Select className="w-32" value={f.status || ''} onChange={(e) => set('status', e.target.value)} placeholder="Status" options={['Approved', 'Pending', 'Rejected']} />
          {!user.branch_id && <Select className="w-48" value={f.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)} placeholder="All branches" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} />}
          <Input type="date" className="w-40" value={f.from || ''} onChange={(e) => set('from', e.target.value)} /><Input type="date" className="w-40" value={f.to || ''} onChange={(e) => set('to', e.target.value)} />
          <Select className="w-40" value={f.order || 'desc'} onChange={(e) => set('order', e.target.value)} options={[{ value: 'desc', label: 'Latest first' }, { value: 'asc', label: 'Oldest first' }, { value: 'amount', label: 'Biggest first' }]} />
          <span className="ml-auto text-[12.5px] text-slate-500">Approved total: <Money v={data?.approvedTotal} kind="out" bold /></span>
          <ExportButton path="/expenses" query={f} name="expenses" perm="expenses.export" columns={[{ key: 'expense_no', label: 'No' }, { key: 'expense_date', label: 'Date' }, { key: 'branch_name', label: 'Branch' }, { key: 'category', label: 'Category' }, { key: 'vendor', label: 'Vendor' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount' }, { key: 'status', label: 'Status' }]} />
        </Toolbar>
        <DataTable loading={loading} rows={data?.rows} columns={[
          { key: 'expense_no', label: 'No.', render: (r) => <div><div className="font-semibold">{r.expense_no}</div><When d={r.expense_date} /></div> },
          { key: 'category', label: 'Category', render: (r) => <Badge>{r.category}</Badge> }, { key: 'branch_name', label: 'Branch' },
          { key: 'vendor', label: 'Vendor / description', render: (r) => <div><div>{r.vendor}</div><div className="text-[11px] text-slate-400 truncate max-w-xs">{r.description}</div></div> },
          { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.amount} kind={r.status === 'Approved' ? 'out' : r.status === 'Pending' ? 'due' : 'muted'} bold /> },
          { key: 'created_by_name', label: 'Entered by', render: (r) => <div className="text-[12px]"><div>{r.created_by_name}</div>{r.approved_by_name && <div className="text-slate-400">✓ {r.approved_by_name}</div>}</div> },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
        ]} />
        <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
      </Card>
      <NewExpenseModal open={add} onClose={() => setAdd(false)} onCreated={() => { reload(true); reloadSum(true); }} />
      <Modal open={!!bud} onClose={() => setBud(null)} title="Set monthly branch budget" size="sm"
        footer={<><Button onClick={() => setBud(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run(() => api('/expenses/budgets', { method: 'PUT', body: bud }), 'Budget saved').then(() => { setBud(null); reloadSum(true); })}>Save</Button></>}>
        {bud && <Field label="Budget (PKR)"><Input type="number" value={bud.amount} onChange={(e) => setBud({ ...bud, amount: e.target.value })} /></Field>}
      </Modal>
    </div>
  );
}

// ======================== ACCOUNTS & LEDGER ==============================
export function Accounts() {
  const meta = useMeta();
  const { user, can } = useAuth();
  const [tab, setTab] = useState('ledger');
  const [branch, setBranch] = useState('');
  const [lf, lset] = useList({ pageSize: 50 });
  const [pf, pset] = useList({ pageSize: 50 });
  const [inf, iset] = useList({ pageSize: 50 });
  const { data: sum } = useApi('/accounts/summary', { branch_id: branch }, { topics: ['accounts'] });
  const { data: ledger, loading: ll } = useApi(tab === 'ledger' ? '/ledger' : null, { ...lf, branch_id: branch }, { topics: ['accounts'], skip: tab !== 'ledger' });
  const { data: pays, loading: pl } = useApi(tab === 'payments' ? '/payments' : null, { ...pf, branch_id: branch }, { topics: ['accounts'], skip: tab !== 'payments' });
  const { data: invs, loading: il } = useApi(tab === 'invoices' ? '/invoices' : null, { ...inf, branch_id: branch }, { topics: ['accounts'], skip: tab !== 'invoices' });
  const tin = (sum?.byCategory || []).filter((c) => c.direction === 'In').reduce((s, c) => s + Number(c.total), 0);
  const tout = (sum?.byCategory || []).filter((c) => c.direction === 'Out').reduce((s, c) => s + Number(c.total), 0);
  return (
    <div>
      <PageHeader title="Accounts & Ledger" subtitle="Append-only general ledger — posted by triggers from payments, expenses, refunds and commissions; edits are blocked (trg_ledger_immutable)"
        actions={!user.branch_id && <Select className="w-48" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" options={meta.branches.map((b) => ({ value: b.id, label: b.name }))} />} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat perm="accounts.summary" label="Inflow · 6 months" value={<Money v={tin} kind="in" compact />} icon={ArrowDownLeft} tone="green" />
        <Stat perm="accounts.summary" label="Outflow · 6 months" value={<Money v={tout} kind="out" compact />} icon={ArrowUpRight} tone="rose" />
        <Stat perm="accounts.summary" label="Net" value={<Money v={tin - tout} kind={tin - tout >= 0 ? 'total' : 'out'} compact />} icon={PiggyBank} tone={tin - tout >= 0 ? 'blue' : 'rose'} />
        <Stat perm="accounts.summary" label="Booking receivables" value={<Money v={sum?.receivables?.booking_receivable} kind="due" compact />} sub={`${sum?.receivables?.open_bookings || 0} open bookings`} icon={Wallet} tone="amber" />
      </div>
      {sum && can('accounts.summary') && (
        <div className="grid xl:grid-cols-3 gap-4 mb-5">
          <Card title="Monthly cash flow" className="xl:col-span-2"><Bars data={sum.monthly} x="label" isMoney height={250} series={[{ key: 'inflow', label: 'Inflow', color: '#059669' }, { key: 'outflow', label: 'Outflow', color: '#e11d48' }]} /></Card>
          <Card title="Transaction categories"><Donut data={sum.byCategory.map((c) => ({ name: `${c.category} (${c.direction})`, total: Number(c.total) }))} nameKey="name" valueKey="total" isMoney height={190} /></Card>
        </div>
      )}
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'ledger', label: 'General ledger', perm: 'accounts.ledger' }, { value: 'payments', label: 'Payments & receipts', perm: 'accounts.payments' }, { value: 'invoices', label: 'Invoices', perm: 'accounts.invoices' }]} />
        {tab === 'ledger' && <>
          <Toolbar>
            <SearchInput value={lf.q} onChange={(v) => lset('q', v)} placeholder="TXN no or description" />
            <Select className="w-36" value={lf.category || ''} onChange={(e) => lset('category', e.target.value)} placeholder="Category" options={['Sale', 'Advance', 'Installment', 'Lease', 'Service', 'Expense', 'Procurement', 'Refund', 'Commission']} />
            <Select className="w-28" value={lf.direction || ''} onChange={(e) => lset('direction', e.target.value)} placeholder="In/Out" options={['In', 'Out']} />
            <Input type="date" className="w-40" value={lf.from || ''} onChange={(e) => lset('from', e.target.value)} /><Input type="date" className="w-40" value={lf.to || ''} onChange={(e) => lset('to', e.target.value)} />
            <SortToggle value={lf.order || 'desc'} onChange={(v) => lset('order', v)} />
            <span className="ml-auto text-[12px] text-slate-500"><Lock className="inline h-3 w-3" /> immutable · In <Money v={ledger?.totalIn} kind="in" compact bold /> · Out <Money v={ledger?.totalOut} kind="out" compact bold /></span>
            <ExportButton path="/ledger" query={{ ...lf, branch_id: branch }} name="ledger" perm="accounts.export" columns={[{ key: 'txn_no', label: 'TXN' }, { key: 'created_at', label: 'Date' }, { key: 'branch_name', label: 'Branch' }, { key: 'category', label: 'Category' }, { key: 'direction', label: 'Direction' }, { key: 'amount', label: 'Amount' }, { key: 'description', label: 'Description' }]} />
          </Toolbar>
          <DataTable dense loading={ll} rows={ledger?.rows} columns={[
            { key: 'txn_no', label: 'TXN', render: (r) => <span className="font-mono text-[12px]">{r.txn_no}</span> }, { key: 'created_at', label: 'Date', render: (r) => <When d={r.created_at} /> },
            { key: 'branch_name', label: 'Branch' }, { key: 'category', label: 'Category', render: (r) => <Badge>{r.category}</Badge> },
            { key: 'description', label: 'Description', render: (r) => <span className="text-[12px] text-slate-600">{r.description}</span> },
            { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.amount} kind={r.direction === 'In' ? 'in' : 'out'} sign bold /> },
            { key: 'user_name', label: 'By', render: (r) => <span className="text-[12px]">{r.user_name || 'system'}</span> },
          ]} />
          <Pagination page={lf.page} pageSize={lf.pageSize} total={ledger?.total} onPage={(p) => lset('page', p)} />
        </>}
        {tab === 'payments' && <>
          <Toolbar>
            <SearchInput value={pf.q} onChange={(v) => pset('q', v)} placeholder="Receipt, customer, booking" />
            <Select className="w-40" value={pf.purpose || ''} onChange={(e) => pset('purpose', e.target.value)} placeholder="Purpose" options={['Booking Advance', 'Part Payment', 'Full Payment', 'Lease Disbursement', 'Installment', 'Service']} />
            <Select className="w-36" value={pf.method || ''} onChange={(e) => pset('method', e.target.value)} placeholder="Method" options={meta.enums.paymentMethods} />
            <span className="ml-auto text-[12.5px] text-slate-500">Total <b>{pkr(pays?.amount)}</b></span>
          </Toolbar>
          <DataTable dense loading={pl} rows={pays?.rows} columns={[
            { key: 'receipt_no', label: 'Receipt', render: (r) => <span className="font-semibold">{r.receipt_no}</span> }, { key: 'received_at', label: 'Date', render: (r) => <When d={r.received_at} /> },
            { key: 'customer_name', label: 'Customer' }, { key: 'ref', label: 'Against', render: (r) => r.booking_no || r.job_no }, { key: 'purpose', label: 'Purpose' }, { key: 'method', label: 'Method' },
            { key: 'branch_name', label: 'Branch' }, { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.amount} kind="in" sign bold /> },
          ]} />
          <Pagination page={pf.page} pageSize={pf.pageSize} total={pays?.total} onPage={(p) => pset('page', p)} />
        </>}
        {tab === 'invoices' && <>
          <Toolbar>
            <SearchInput value={inf.q} onChange={(v) => iset('q', v)} placeholder="Invoice no or customer" />
            <Select className="w-36" value={inf.type || ''} onChange={(e) => iset('type', e.target.value)} placeholder="Type" options={['Vehicle Sale', 'Service']} />
          </Toolbar>
          <DataTable dense loading={il} rows={invs?.rows} onRowClick={(r) => window.open(`/invoice/${r.id}`, '_blank')} columns={[
            { key: 'invoice_no', label: 'Invoice', render: (r) => <span className="font-semibold">{r.invoice_no}</span> }, { key: 'issued_at', label: 'Date', render: (r) => <When d={r.issued_at} /> },
            { key: 'invoice_type', label: 'Type', render: (r) => <Badge tone={r.invoice_type === 'Service' ? 'violet' : 'blue'}>{r.invoice_type}</Badge> }, { key: 'customer_name', label: 'Customer' },
            { key: 'ref', label: 'Ref', render: (r) => r.booking_no || r.job_no }, { key: 'branch_name', label: 'Branch' },
            { key: 'tax_amount', label: 'GST 18%', align: 'right', render: (r) => pkr(r.tax_amount) }, { key: 'total', label: 'Total', align: 'right', render: (r) => <b>{pkr(r.total)}</b> },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> }, { key: 'p', label: '', render: () => <Printer className="h-4 w-4 text-slate-400" /> },
          ]} />
          <Pagination page={inf.page} pageSize={inf.pageSize} total={invs?.total} onPage={(p) => iset('page', p)} />
        </>}
      </Card>
    </div>
  );
}

// ======================== PRINTABLE INVOICE ==============================
export function InvoicePrint() {
  const { id } = useParams();
  const brand = useBrand();
  const { data: inv, error } = useApi(`/invoices/${id}`);
  if (error) return <div className="p-10 text-rose-600">{error}</div>;
  if (!inv) return <Loading />;
  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0">
      <div className="no-print max-w-3xl mx-auto mb-4 flex justify-end gap-2"><Button icon={Printer} variant="primary" onClick={() => window.print()}>Print / Save PDF</Button></div>
      <div className="max-w-3xl mx-auto bg-white shadow-xl print:shadow-none p-10 text-[13px] text-slate-800">
        <div className="flex justify-between items-start">
          <div className="flex items-center gap-3">{brand.logo_data ? <img src={brand.logo_data} className="h-12 w-12 rounded-xl object-cover" alt="" /> : <div className="h-12 w-12 rounded-xl bg-brand-600 text-white flex items-center justify-center font-extrabold">{brand.logo_text || 'SC'}</div>}
            <div><div className="text-xl font-extrabold">{brand.company_name || 'SMART CAR'}</div><div className="text-[12px] text-slate-500">{inv.branch_name}<br />{inv.branch_address} · {inv.branch_phone}</div></div></div>
          <div className="text-right"><div className="text-[22px] font-extrabold text-brand-700">SALES TAX INVOICE</div><div className="font-mono font-bold">{inv.invoice_no}</div><div className="text-slate-500">{dt(inv.issued_at)}</div><div className="text-[11px] text-slate-400 mt-1">NTN {brand.ntn} · STRN {brand.strn}</div></div>
        </div>
        <div className="grid grid-cols-2 gap-6 mt-8">
          <div><div className="text-[11px] uppercase font-bold text-slate-400">Bill to</div><div className="font-bold text-[15px]">{inv.customer_name}</div><div>{inv.phone}</div><div>CNIC {inv.cnic_masked || '—'}</div><div>{inv.customer_city}</div></div>
          <div><div className="text-[11px] uppercase font-bold text-slate-400">{inv.invoice_type === 'Service' ? 'Job card' : 'Booking'}</div>
            {inv.invoice_type === 'Service' ? <><div className="font-bold">{inv.job_no}</div><div>{inv.service_type}</div><div>{inv.make} {inv.model} · {inv.reg_no}</div></>
              : <><div className="font-bold">{inv.booking_no}</div><div>{inv.payment_mode}{inv.financier ? ` · ${inv.financier}` : ''}</div></>}
          </div>
        </div>
        <table className="w-full mt-8 border-t-2 border-slate-800">
          <thead><tr className="text-left text-[11px] uppercase text-slate-500 border-b"><th className="py-2">Description</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Amount (PKR)</th></tr></thead>
          <tbody>
            {inv.invoice_type === 'Vehicle Sale' ? <>
              <tr className="border-b"><td className="py-2"><b>{inv.make} {inv.model} {inv.variant}</b><div className="text-[12px] text-slate-500">Chassis {inv.vin} · Engine {inv.engine_no} · {inv.color} · {inv.model_year}</div></td><td className="text-right">1</td><td className="text-right">{Number(inv.price).toLocaleString()}</td></tr>
              {inv.discount > 0 && <tr className="border-b"><td className="py-2">Approved discount</td><td /><td className="text-right">−{Number(inv.discount).toLocaleString()}</td></tr>}
              {inv.trade_in_credit > 0 && <tr className="border-b"><td className="py-2">Trade-in credit note</td><td /><td className="text-right">−{Number(inv.trade_in_credit).toLocaleString()}</td></tr>}
            </> : <>
              <tr className="border-b"><td className="py-2">Labour charges</td><td className="text-right">1</td><td className="text-right">{Number(inv.labour_charges).toLocaleString()}</td></tr>
              {inv.lines.map((l, i) => <tr key={i} className="border-b"><td className="py-2">{l.name} <span className="text-slate-400 font-mono text-[11px]">{l.sku}</span></td><td className="text-right">{l.quantity}</td><td className="text-right">{(l.quantity * l.unit_price).toLocaleString()}</td></tr>)}
            </>}
          </tbody>
        </table>
        <div className="flex justify-end mt-4"><div className="w-72 space-y-1">
          <div className="flex justify-between"><span>Value excl. tax</span><span>{Number(inv.subtotal).toLocaleString()}</span></div>
          <div className="flex justify-between"><span>Sales tax @ {inv.tax_rate}%</span><span>{Number(inv.tax_amount).toLocaleString()}</span></div>
          <div className="flex justify-between border-t-2 border-slate-800 pt-1 text-[16px] font-extrabold"><span>Total</span><span>{pkr(inv.total)}</span></div>
        </div></div>
        <div className="mt-8"><div className="text-[11px] uppercase font-bold text-slate-400 mb-1">Payments received</div>
          {inv.payments.map((p) => <div key={p.receipt_no} className="flex justify-between text-[12px] border-b border-dashed py-1"><span>{p.receipt_no} · {p.purpose} · {p.method}</span><span>{date(p.received_at)} · {pkr(p.amount)}</span></div>)}
        </div>
        <div className="mt-12 grid grid-cols-2 gap-10 text-[12px] text-slate-500"><div className="border-t pt-2">Customer signature</div><div className="border-t pt-2 text-right">Authorised by {inv.issued_by_name || 'Smart Car'}</div></div>
        <p className="mt-8 text-[10.5px] text-slate-400 text-center">{brand.invoice_footer} · Computer-generated invoice · UAN {brand.uan} · {brand.website}</p>
      </div>
    </div>
  );
}
