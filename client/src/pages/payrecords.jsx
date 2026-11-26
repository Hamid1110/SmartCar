import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Printer, Receipt, FileText, Wallet, CalendarDays, CalendarRange, AlertCircle } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { useAuth, useMeta, useBrand } from '../lib/auth.jsx';
import { pkr, num, dt, date } from '../lib/format.js';
import { PageHeader, Button, Card, DataTable, Pagination, StatusBadge, Badge, Toolbar, SearchInput, Select, Input, Stat, Loading, Tabs, Progress,
  Money, When, Term, ExportButton, cx } from '../components/ui.jsx';
import { useList } from './crm.jsx';

const PURPOSES = ['Booking Advance', 'Part Payment', 'Full Payment', 'Lease Disbursement', 'Installment', 'Service'];
const METHODS = ['Cash', 'Bank Transfer', 'POS', 'Cheque', 'Bank Lease'];
const PURPOSE_TONE = { 'Booking Advance': 'blue', 'Part Payment': 'sky', 'Full Payment': 'green', 'Lease Disbursement': 'violet', Installment: 'amber', Service: 'slate' };
const openReceipt = (id) => window.open(`/receipt/${id}`, '_blank');
const openInvoice = (id) => window.open(`/invoice/${id}`, '_blank');

function DateRange({ f, set }) {
  return (
    <>
      <Input type="date" className="w-36" value={f.from || ''} onChange={(e) => set('from', e.target.value)} title="From" />
      <Input type="date" className="w-36" value={f.to || ''} onChange={(e) => set('to', e.target.value)} title="To" />
    </>
  );
}
const OrderSelect = ({ f, set, big = 'Biggest amount first' }) => (
  <Select className="w-44" value={f.order || 'desc'} onChange={(e) => set('order', e.target.value)}
    options={[{ value: 'desc', label: 'Latest first' }, { value: 'asc', label: 'Oldest first' }, { value: 'amount', label: big }]} />
);

// ======================== PAYMENTS =======================================
function Payments({ branch }) {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const [f, set] = useList({ pageSize: 50 });
  const q = { ...f, branch_id: branch };
  const { data, loading } = useApi('/crm/payments', q, { topics: ['crm', 'accounts', 'installments'] });
  const cols = [
    { key: 'receipt_no', label: 'Receipt', render: (r) => <div><div className="font-semibold font-mono text-[12.5px]">{r.receipt_no}</div><When d={r.received_at} /></div>, csv: (r) => r.receipt_no },
    { key: 'received_at', label: 'Date', csv: (r) => r.received_at, render: null, perm: '__never__' },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone}</div></div> },
    { key: 'ref', label: 'Against', render: (r) => r.booking_no
      ? <button className="text-left hover:text-brand-700" onClick={(e) => { e.stopPropagation(); nav(`/crm/bookings?open=${r.booking_id}`); }}><div className="font-semibold">{r.booking_no}</div><div className="text-[11px] text-slate-400">{r.make} {r.model}</div></button>
      : <div><div className="font-semibold">{r.job_no}</div><div className="text-[11px] text-slate-400">Workshop service</div></div>, csv: (r) => r.booking_no || r.job_no },
    { key: 'purpose', label: 'Purpose', render: (r) => <Badge tone={PURPOSE_TONE[r.purpose]}>{r.purpose}</Badge> },
    { key: 'method', label: 'Method', render: (r) => <div><div>{r.method}</div>{r.reference_no && <div className="text-[11px] text-slate-400 font-mono">{r.reference_no}</div>}</div>, csv: (r) => `${r.method} ${r.reference_no || ''}` },
    { key: 'branch_name', label: 'Branch' },
    { key: 'received_by_name', label: 'Received by', render: (r) => r.received_by_name || <span className="text-slate-400">System</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money v={r.amount} kind="in" sign bold /> },
    { key: 'p', label: '', csv: false, render: (r) => <Button perm="crm.payments.receipt" size="xs" icon={Printer} onClick={(e) => { e.stopPropagation(); openReceipt(r.id); }}>Receipt</Button> },
  ].filter((c) => c.perm !== '__never__');
  const csvCols = [...cols.slice(0, 1), { key: 'received_at', label: 'Date' }, ...cols.slice(1)];
  return (
    <>
      {can('crm.payments.summary') && data && (
        <div className="p-3 border-b border-slate-100 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Collected today" value={<Money v={data.today} kind="in" />} icon={CalendarDays} tone="green" />
          <Stat label="Collected this month" value={<Money v={data.month} kind="in" compact />} icon={CalendarRange} tone="green" />
          <Stat label="Total in this list" value={<Money v={data.amount} kind="total" compact />} sub={`${num(data.total)} payment(s)`} icon={Wallet} tone="blue" />
          <div className="bg-white border border-slate-200/80 rounded-xl p-3 shadow-card">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">By purpose</div>
            <div className="space-y-1 max-h-[74px] overflow-y-auto">
              {data.byPurpose.map((p) => (
                <button key={p.purpose} onClick={() => set('purpose', f.purpose === p.purpose ? '' : p.purpose)} className={cx('w-full flex items-center justify-between text-[12px] rounded px-1', f.purpose === p.purpose && 'bg-brand-50')}>
                  <span className="text-slate-600">{p.purpose} <span className="text-slate-400">({p.count})</span></span><Money v={p.amount} kind="in" compact />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Receipt, customer, phone, booking, bank ref" />
        <Select className="w-44" value={f.purpose || ''} onChange={(e) => set('purpose', e.target.value)} placeholder="All purposes" options={user.role_code === 'sales' ? PURPOSES.filter((p) => p !== 'Service') : PURPOSES} />
        <Select className="w-36" value={f.method || ''} onChange={(e) => set('method', e.target.value)} placeholder="All methods" options={METHODS} />
        {user.role_code !== 'sales' && <Select className="w-36" value={f.kind || ''} onChange={(e) => set('kind', e.target.value)} placeholder="Vehicle + service" options={[{ value: 'vehicle', label: 'Vehicle sales only' }, { value: 'service', label: 'Workshop only' }]} />}
        <DateRange f={f} set={set} />
        <OrderSelect f={f} set={set} />
        <div className="ml-auto"><ExportButton path="/crm/payments" query={q} columns={csvCols} name="payment-records" perm="crm.payments.export" /></div>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} columns={cols} onRowClick={can('crm.payments.receipt') ? (r) => openReceipt(r.id) : undefined} empty="No payments match these filters" />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
    </>
  );
}

// ======================== INVOICES =======================================
function Invoices({ branch }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [f, set] = useList({ pageSize: 50 });
  const q = { ...f, branch_id: branch };
  const { data, loading } = useApi('/crm/invoices', q, { topics: ['crm', 'accounts', 'workshop'] });
  const cols = [
    { key: 'invoice_no', label: 'Invoice', render: (r) => <div><div className="font-semibold font-mono text-[12.5px]">{r.invoice_no}</div><When d={r.issued_at} /></div> },
    { key: 'invoice_type', label: 'Type', render: (r) => <Badge tone={r.invoice_type === 'Service' ? 'violet' : 'blue'}>{r.invoice_type}</Badge> },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone}</div></div> },
    { key: 'ref', label: 'For', render: (r) => r.booking_no
      ? <button className="text-left hover:text-brand-700" onClick={(e) => { e.stopPropagation(); nav(`/crm/bookings?open=${r.booking_id}`); }}><div className="font-semibold">{r.booking_no}</div><div className="text-[11px] text-slate-400">{r.make} {r.model}</div></button>
      : <div className="font-semibold">{r.job_no}</div>, csv: (r) => r.booking_no || r.job_no },
    { key: 'branch_name', label: 'Branch' },
    { key: 'subtotal', label: 'Value excl. tax', align: 'right', render: (r) => <Money v={r.subtotal} /> },
    { key: 'tax_amount', label: <Term k="GST">GST 18%</Term>, align: 'right', render: (r) => <Money v={r.tax_amount} kind="muted" />, csv: (r) => r.tax_amount },
    { key: 'total', label: 'Total', align: 'right', render: (r) => <Money v={r.total} kind="total" bold /> },
    { key: 'paid', label: 'Paid', render: (r) => { const pct = Math.min(100, (r.paid / r.total) * 100); return <div className="w-24"><Progress value={pct} tone={pct >= 100 ? 'green' : 'amber'} /><div className="text-[10.5px] text-slate-400 mt-0.5">{Math.round(pct)}%</div></div>; }, csv: (r) => r.paid },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'p', label: '', csv: false, render: (r) => <Button size="xs" icon={Printer} onClick={(e) => { e.stopPropagation(); openInvoice(r.id); }}>Print</Button> },
  ];
  return (
    <>
      {data && (
        <div className="p-3 border-b border-slate-100 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Invoices" value={num(data.total)} icon={FileText} tone="blue" />
          <Stat label="Invoiced value" value={<Money v={data.amount} kind="total" compact />} />
          <Stat label={<Term k="GST">Sales tax (GST)</Term>} value={<Money v={data.tax} kind="muted" compact />} />
          <Stat label="Fully paid / awaiting" value={<span><span className="text-emerald-700">{num(data.paid_count)}</span> / <span className="text-amber-600">{num(data.unpaid_count)}</span></span>} />
        </div>
      )}
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Invoice no, customer, booking, job" />
        {user.role_code !== 'sales' && <Select className="w-36" value={f.type || ''} onChange={(e) => set('type', e.target.value)} placeholder="All types" options={['Vehicle Sale', 'Service']} />}
        <Select className="w-32" value={f.status || ''} onChange={(e) => set('status', e.target.value)} placeholder="Any status" options={['Issued', 'Paid', 'Cancelled']} />
        <DateRange f={f} set={set} />
        <OrderSelect f={f} set={set} big="Biggest invoice first" />
        <div className="ml-auto"><ExportButton path="/crm/invoices" query={q} columns={[...cols.slice(0, 1), { key: 'issued_at', label: 'Date' }, ...cols.slice(1)]} name="invoices" perm="crm.payments.export" /></div>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} columns={cols} onRowClick={(r) => openInvoice(r.id)} empty="No invoices match these filters" />
      <Pagination page={f.page} pageSize={f.pageSize} total={data?.total} onPage={(p) => set('page', p)} />
    </>
  );
}

// ======================== OUTSTANDING ====================================
function Outstanding({ branch }) {
  const nav = useNavigate();
  const [f, set] = useList({ order: 'amount' });
  const q = { ...f, branch_id: branch };
  const { data, loading } = useApi('/crm/outstanding', q, { topics: ['crm', 'accounts'] });
  const cols = [
    { key: 'booking_no', label: 'Booking', render: (r) => <div><div className="font-semibold">{r.booking_no}</div><When d={r.booked_at} /></div> },
    { key: 'customer_name', label: 'Customer', render: (r) => <div><div className="font-medium">{r.customer_name}</div><div className="text-[11px] text-slate-400">{r.phone}</div></div> },
    { key: 'v', label: 'Vehicle', render: (r) => `${r.make} ${r.model}`, csv: (r) => `${r.make} ${r.model} ${r.variant}` },
    { key: 'payment_mode', label: 'Mode', render: (r) => <div><Badge>{r.payment_mode}</Badge>{r.payment_mode === 'Installments' && !r.has_plan && <div className="text-[10.5px] text-rose-600 mt-0.5">no plan yet</div>}</div> },
    { key: 'consultant_name', label: 'Consultant' },
    { key: 'net_price', label: <Term k="Net price">Net price</Term>, align: 'right', render: (r) => <Money v={r.net_price} kind="total" />, csv: (r) => r.net_price },
    { key: 'amount_paid', label: 'Paid', align: 'right', render: (r) => <Money v={r.amount_paid} kind="in" /> },
    { key: 'balance', label: <Term k="Balance">Balance due</Term>, align: 'right', render: (r) => <Money v={r.balance} kind="due" bold />, csv: (r) => r.balance },
    { key: 'last_payment_at', label: 'Last payment', render: (r) => <When d={r.last_payment_at} /> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <>
      <div className="p-3 border-b border-slate-100 flex items-center gap-3 text-[13px] text-slate-600">
        <AlertCircle className="h-4 w-4 text-amber-500" />
        {data ? <span><b>{num(data.total)}</b> open booking(s) still owe <Money v={data.amount} kind="due" bold /> — collect before completing the sale.</span> : 'Loading…'}
      </div>
      <Toolbar>
        <SearchInput value={f.q} onChange={(v) => set('q', v)} placeholder="Booking, customer, phone" />
        <OrderSelect f={f} set={set} big="Biggest balance first" />
        <div className="ml-auto"><ExportButton path="/crm/outstanding" query={q} columns={cols} name="outstanding-balances" perm="crm.payments.export" /></div>
      </Toolbar>
      <DataTable loading={loading} rows={data?.rows} columns={cols} onRowClick={(r) => nav(`/crm/bookings?open=${r.id}`)} empty="Nothing outstanding 🎉" />
    </>
  );
}

export default function PaymentRecords() {
  const meta = useMeta();
  const { user } = useAuth();
  const [tab, setTab] = useState('payments');
  const [branch, setBranch] = useState('');
  return (
    <div>
      <PageHeader title="Payments & Invoices" subtitle={user.role_code === 'sales' ? 'Every payment received and invoice issued on your bookings' : 'Every payment received and invoice issued — vehicle sales, installments and workshop'}
        actions={!user.branch_id && <Select className="w-52" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="All branches" options={meta.branches.filter((b) => b.has_showroom).map((b) => ({ value: b.id, label: b.name }))} />} />
      <Card pad={false}>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'payments', label: 'Payment records' }, { value: 'invoices', label: 'Invoices', perm: 'crm.invoices.view' }, { value: 'outstanding', label: 'Outstanding balances', perm: 'crm.payments.outstanding' }]} />
        {tab === 'payments' && <Payments branch={branch} />}
        {tab === 'invoices' && <Invoices branch={branch} />}
        {tab === 'outstanding' && <Outstanding branch={branch} />}
      </Card>
    </div>
  );
}

// ======================== PRINTABLE RECEIPT ==============================
export function ReceiptPrint() {
  const { id } = useParams();
  const brand = useBrand();
  const { data: p, error } = useApi(`/payments/${id}/receipt`);
  if (error) return <div className="p-10 text-rose-600">{error}</div>;
  if (!p) return <Loading />;
  const balance = p.net_price ? Number(p.net_price) - Number(p.paid_to_date) : null;
  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0">
      <div className="no-print max-w-xl mx-auto mb-4 flex justify-end"><Button icon={Printer} variant="primary" onClick={() => window.print()}>Print / Save PDF</Button></div>
      <div className="max-w-xl mx-auto bg-white shadow-xl print:shadow-none p-8 text-[13px] text-slate-800">
        <div className="flex justify-between items-start border-b-2 border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            {brand.logo_data ? <img src={brand.logo_data} className="h-11 w-11 rounded-xl object-cover" alt="" /> : <div className="h-11 w-11 rounded-xl bg-brand-600 text-white flex items-center justify-center font-extrabold">{brand.logo_text || 'SC'}</div>}
            <div><div className="text-lg font-extrabold">{brand.company_name}</div><div className="text-[11.5px] text-slate-500">{p.branch_name} · {p.branch_phone}</div></div>
          </div>
          <div className="text-right"><div className="text-[18px] font-extrabold text-emerald-700 flex items-center gap-1.5 justify-end"><Receipt className="h-5 w-5" />PAYMENT RECEIPT</div><div className="font-mono font-bold">{p.receipt_no}</div><div className="text-slate-500">{dt(p.received_at)}</div></div>
        </div>
        <div className="text-center my-6">
          <div className="text-[11px] uppercase font-bold text-slate-400">Amount received</div>
          <div className="text-[34px] font-extrabold text-emerald-700">{pkr(p.amount)}</div>
          <div className="text-slate-500">{p.purpose}{p.installment_no ? ` · installment #${p.installment_no}` : ''}</div>
        </div>
        <table className="w-full text-[13px]"><tbody>
          {[['Received from', `${p.customer_name} · ${p.phone}`], ['CNIC', p.cnic_masked || '—'],
            p.booking_no && ['Booking (PBO)', p.booking_no], p.vin && ['Vehicle', `${p.make} ${p.model} ${p.variant || ''} · ${p.vin}`],
            p.job_no && ['Job card', `${p.job_no}${p.reg_no ? ` · ${p.reg_no}` : ''}`],
            ['Payment method', p.method], p.reference_no && ['Bank / POS reference', p.reference_no], ['Received by', p.received_by_name || 'System'],
            p.net_price && ['Total paid to date', pkr(p.paid_to_date)], balance !== null && ['Balance remaining', balance > 0 ? pkr(balance) : 'Fully paid ✓'],
          ].filter(Boolean).map(([k, v]) => <tr key={k} className="border-b border-dashed border-slate-200"><td className="py-1.5 text-slate-500 w-44">{k}</td><td className="py-1.5 font-semibold">{v}</td></tr>)}
        </tbody></table>
        <div className="mt-10 grid grid-cols-2 gap-10 text-[12px] text-slate-500"><div className="border-t pt-2">Customer signature</div><div className="border-t pt-2 text-right">Cashier / authorised signatory</div></div>
        <p className="mt-6 text-[10.5px] text-slate-400 text-center">NTN {brand.ntn} · UAN {brand.uan} · {brand.website}<br />Computer-generated receipt, posted to the company ledger at the time of payment.</p>
      </div>
    </div>
  );
}
